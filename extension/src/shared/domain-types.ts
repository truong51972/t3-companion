/**
 * Shared domain contracts and schemas for Tasks, Runtime, and Runner state.
 */

export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'awaiting_merge' | 'done';

export type ExecutionStatus = 'dispatching' | 'running' | 'completed' | 'blocked' | 'failed' | 'interrupted' | 'cancelled' | 'rolled_back' | 'needs_reconciliation';

export type WorkflowStage = 'in_progress' | 'human_review' | 'awaiting_merge' | 'done';

export type ChangeRequestState = 'open' | 'closed' | 'merged' | 'unknown';

export interface ChangeRequest {
  url: string;
  state: ChangeRequestState;
}

export type WorkspaceMode = 'auto' | 'root' | 'worktree';

export interface TaskModelSelection { instanceId: string; model: string }
export interface TaskExecutionSettings {
  workspace: WorkspaceMode;
  baseRef?: string;
  branch?: string;
  modelSelection?: TaskModelSelection;
  notBefore?: string;
}

export interface ExecutionRequest {
  requestId: string;
  execution: TaskExecutionSettings;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  prompt: string;
  status: TaskStatus;
  statusOverride?: boolean;
  priority?: number;
  execution?: TaskExecutionSettings;
  executionRequests?: ExecutionRequest[];
}

export interface TasksDocument {
  version: 1;
  tasks: Task[];
}

export interface RuntimeRecord {
  taskId: string;
  status: string;
  threadId?: string | null;
  runId?: string | null;
  error?: string | null;
  startedAt?: string;
  finishedAt?: string;
  workflowStage?: WorkflowStage;
  pendingRequestCount?: number;
  changeRequests?: ChangeRequest[];
  lastInspectedAt?: string;
  lastSuccessfulInspectionAt?: string;
  inspectionError?: string | null;
  expectedWorkspace?: 'root' | 'worktree';
  actualWorktreePath?: string | null;
  workspaceMismatch?: boolean;
  sourceStatus?: string;
  duplicateSuppressed?: boolean;
}

export interface RuntimeDocument {
  version: 1;
  requests: Record<string, RuntimeRecord>;
}

export const BOARD_COLUMNS: { key: TaskStatus; name: string }[] = [
  { key: 'todo', name: 'To Do' },
  { key: 'in_progress', name: 'In Progress' },
  { key: 'review', name: 'Human Review' },
  { key: 'awaiting_merge', name: 'Awaiting Merge' },
  { key: 'done', name: 'Done' },
];

export const emptyTasks = (): TasksDocument => ({ version: 1, tasks: [] });
export const emptyRuntime = (): RuntimeDocument => ({ version: 1, requests: {} });
export const blankTask = (): Task => ({
  id: crypto.randomUUID(),
  title: '',
  description: '',
  prompt: '',
  status: 'todo',
  priority: 2,
  execution: { workspace: 'auto' },
});

export function validExecutionSettings(value: unknown): value is TaskExecutionSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Partial<TaskExecutionSettings>;
  if (!['auto', 'root', 'worktree'].includes(v.workspace || '') ||
      (v.baseRef !== undefined && (typeof v.baseRef !== 'string' || !v.baseRef.trim())) ||
      (v.branch !== undefined && (typeof v.branch !== 'string' || !v.branch.trim())) ||
      (v.notBefore !== undefined && (typeof v.notBefore !== 'string' || Number.isNaN(Date.parse(v.notBefore)))) ||
      (v.modelSelection !== undefined &&
        (!v.modelSelection || typeof v.modelSelection.instanceId !== 'string' ||
         !v.modelSelection.instanceId.trim() || typeof v.modelSelection.model !== 'string' ||
         !v.modelSelection.model.trim()))) return false;
  if (v.workspace === 'root' && (v.baseRef || v.branch)) return false;
  if (v.branch && !v.baseRef && v.workspace !== 'auto') return false;
  return true;
}

export function validateTasks(data: unknown): TasksDocument {
  const doc = data as TasksDocument;
  if (
    doc?.version !== 1 ||
    !Array.isArray(doc.tasks) ||
    !doc.tasks.every(
      t =>
        t &&
        typeof t.id === 'string' &&
        typeof t.title === 'string' &&
        typeof t.prompt === 'string' &&
        (t.execution === undefined || validExecutionSettings(t.execution)) &&
        (t.executionRequests === undefined || (Array.isArray(t.executionRequests) &&
          t.executionRequests.every((r: ExecutionRequest) =>
            r && typeof r.requestId === 'string' &&
            validExecutionSettings(r.execution)))) &&
        BOARD_COLUMNS.some(c => c.key === t.status)
    )
  ) {
    throw new Error('Invalid tasks.json; refusing to overwrite.');
  }
  return doc;
}

export function validateRuntime(data: unknown): RuntimeDocument {
  const doc = data as RuntimeDocument;
  if (
    doc?.version !== 1 ||
    !doc.requests ||
    typeof doc.requests !== 'object' ||
    Array.isArray(doc.requests)
  ) {
    throw new Error('Invalid runtime.json; refusing to show corrupted data');
  }
  return doc;
}

export function getTaskExecution(task: Task, runtime: RuntimeDocument): RuntimeRecord | null {
  const requests = [...(task.executionRequests || [])].reverse();
  const entries = requests.map(req => runtime.requests[req.requestId]);
  const active = entries.find(entry => entry && (['dispatching','running','blocked','needs_reconciliation'].includes(entry.status) ||
    entry.workflowStage === 'in_progress'));
  if (active) return active;
  // A rejected duplicate is historical diagnostics, not the effective execution.
  const effective = requests.find(req => !runtime.requests[req.requestId]?.duplicateSuppressed);
  return effective ? runtime.requests[effective.requestId] || null : null;
}

export function hasOutstandingExecution(task: Task, runtime: RuntimeDocument): boolean {
  return (task.executionRequests || []).some(request => {
    const entry = runtime.requests[request.requestId];
    return !entry || ['dispatching', 'running', 'blocked', 'needs_reconciliation'].includes(entry.status) ||
      entry.workflowStage === 'in_progress';
  });
}

export function getTaskColumn(task: Task, runtime: RuntimeDocument): TaskStatus {
  const execution = getTaskExecution(task, runtime);
  if (!execution) return task.statusOverride ? task.status : (task.executionRequests?.length ? 'todo' : task.status);
  if (execution.workspaceMismatch) return 'review';
  // Runtime owns an active managed task, regardless of an earlier manual move.
  if (execution.workflowStage === 'in_progress') return 'in_progress';
  if (execution.workflowStage === 'human_review' && execution.status === 'blocked') return 'review';
  if (execution.status === 'dispatching' || execution.status === 'running') return 'in_progress';
  // A manual Done is explicit human acceptance, but may not hide an active run.
  if (task.statusOverride && task.status === 'done' && execution.status !== 'needs_reconciliation') return 'done';
  if (execution.workflowStage === 'done') return 'done';
  if (execution.workflowStage === 'awaiting_merge') return 'awaiting_merge';
  if (execution.workflowStage === 'human_review') return 'review';
  return 'review';
}

export interface ParsedRunnerState {
  raw: string;
  installed: boolean;
  running: boolean;
  pid: number | null;
  starting: boolean;
  stopping: boolean;
  error: string;
  version: string | null;
  maxConcurrent: number;
  scanIntervalMs: number | null;
  upgradeRequired: boolean;
  cliAvailable: boolean;
  cliCommand: string | null;
  requiresCli: boolean;
  registeredProjects: number | null;
  lastScanAt: string | null;
  activeExecutions: number | null;
  scanErrors: number | null;
  label: 'Needs session' | 'Error' | 'Starting' | 'Not installed' | 'CLI unavailable' | 'Stopping' | 'Running' | 'Stopped' | 'Checking';
}

export function parseRunnerState(raw: string, hostAvailable: boolean): ParsedRunnerState {
  let parsed: Record<string, unknown> | null = null;
  let errorMsg = '';

  if (raw.startsWith('Runner check failed: ')) {
    errorMsg = raw.slice('Runner check failed: '.length);
  } else if (raw.startsWith('{')) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      errorMsg = 'Invalid runner JSON response';
    }
  }

  const running = parsed?.running === true;
  const installed = parsed?.installed === true;
  const starting = parsed?.starting === true;
  const stopRequested = parsed?.stopRequested === true;
  const stopping = stopRequested && running;
  const pid = typeof parsed?.pid === 'number' ? parsed.pid : null;
  const version = typeof parsed?.version === 'string' ? parsed.version : null;
  // Runner CLI reports scheduler settings within the settings envelope.
  const settings = parsed?.settings && typeof parsed.settings === 'object' &&
    !Array.isArray(parsed.settings) ? parsed.settings as Record<string, unknown> : null;
  const rawInterval = settings?.scanIntervalMs;
  const scanIntervalMs = typeof rawInterval === 'number' && Number.isInteger(rawInterval) &&
    rawInterval >= 1000 && rawInterval <= 60000 ? rawInterval : null;
  const upgradeRequired = parsed?.upgradeRequired === true;
  const requiresCli = parsed?.requiresCli === true;

  const cliObj = parsed?.cli as { available?: boolean; command?: string | null } | undefined;
  const cliAvailable = cliObj ? cliObj.available !== false : true;
  const cliCommand = typeof cliObj?.command === 'string' ? cliObj.command : null;

  const rawConcurrent = settings?.maxConcurrent;
  const maxConcurrent = typeof rawConcurrent === 'number' && Number.isInteger(rawConcurrent) &&
    rawConcurrent >= 1 && rawConcurrent <= 3 ? rawConcurrent : 3;
  const rawProjects = parsed?.registeredProjects;
  const registeredProjects = typeof rawProjects === 'number' && Number.isSafeInteger(rawProjects)
    ? rawProjects : null;
  const health = parsed?.health && typeof parsed.health === 'object' &&
    !Array.isArray(parsed.health) ? parsed.health as Record<string, unknown> : null;
  const lastScanAt = typeof health?.lastScanAt === 'string' ? health.lastScanAt : null;
  const activeExecutions = typeof health?.activeExecutions === 'number' ? health.activeExecutions : null;
  const scanErrors = typeof health?.scanErrors === 'number' ? health.scanErrors : null;

  let label: ParsedRunnerState['label'] = 'Checking';
  if (!hostAvailable) {
    label = 'Needs session';
  } else if (errorMsg) {
    label = 'Error';
  } else if (starting) {
    label = 'Starting';
  } else if (!installed && raw !== 'Not checked') {
    label = 'Not installed';
  } else if (!cliAvailable || requiresCli) {
    label = 'CLI unavailable';
  } else if (stopping) {
    label = 'Stopping';
  } else if (running) {
    label = 'Running';
  } else if (parsed && !running) {
    label = 'Stopped';
  } else {
    label = 'Checking';
  }

  return {
    raw,
    installed,
    running,
    pid,
    starting,
    stopping,
    error: errorMsg,
    version,
    maxConcurrent,
    scanIntervalMs,
    upgradeRequired,
    cliAvailable,
    cliCommand,
    requiresCli,
    registeredProjects,
    lastScanAt,
    activeExecutions,
    scanErrors,
    label,
  };
}
