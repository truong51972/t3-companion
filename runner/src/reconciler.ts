import { readRuntime, readTasks, isActiveExecution, type RuntimeDocument, type RuntimeRecord } from './storage.ts';
import type { ThreadInspection } from './workflow.ts';

export type InspectThread = (project: string, threadId: string) => Promise<ThreadInspection | null>;
export const INSPECT_INTERVAL_MS = 30_000;
const ACTIVE_INSPECT_INTERVAL_MS = 3_000;

export function applyInspection(record: RuntimeRecord, observed: ThreadInspection | null, at: string) {
  record.lastInspectedAt = at; // attempt, not success
  if (!observed) {
    record.inspectionError = 'T3 thread unavailable or unexpected metadata; last known state retained.';
    return;
  }
  record.lastSuccessfulInspectionAt = at;
  record.inspectionError = null;
  record.pendingRequestCount = observed.pendingRequestCount;
  record.changeRequests = observed.changeRequests;
  record.workflowStage = observed.stage;
  if (observed.sourceStatus) record.sourceStatus = observed.sourceStatus;
  if (observed.worktreePath !== undefined) {
    record.actualWorktreePath = observed.worktreePath;
    // During preparation a new checkout may not yet be assigned.
    if (record.expectedWorkspace === 'root' && observed.worktreePath !== null) {
      record.workspaceMismatch = true;
      record.error = 'Requested Current checkout but T3 bound a new worktree. Inspect the linked thread before retrying.';
    }
  }
  if (observed.stage === 'in_progress') {
    record.status = 'running';
    delete record.finishedAt;
  } else if (observed.pendingRequestCount > 0 || ['waiting','waiting_for_input','blocked'].includes(observed.sourceStatus || '')) {
    record.status = 'blocked';
    delete record.finishedAt;
  } else {
    const terminal = observed.sourceStatus;
    if (terminal === 'failed' || terminal === 'interrupted' || terminal === 'cancelled' || terminal === 'rolled_back') {
      record.status = terminal;
      if (!record.workspaceMismatch) record.error = observed.error || record.error || null;
    } else if (terminal === 'completed' || terminal === 'idle' ||
      (!terminal && ['running','dispatching','blocked','needs_reconciliation'].includes(record.status))) {
      record.status = 'completed';
    }
    if (!isActiveExecution(record)) record.finishedAt ||= at;
  }
}

/** Inspect active executions first, then rotate through review/merge records. */
export async function reconcileProject(
  project: string,
  inspectThread: InspectThread,
  updateRuntime: (project: string, mutate: (doc: RuntimeDocument) => boolean | void) => Promise<unknown>
) {
  const snapshot = await readRuntime(project);
  const tasks = await readTasks(project);
  const currentRequestIds = new Set(tasks.tasks.map(task => [...(task.executionRequests || [])].reverse()
    .find(request => !snapshot.requests[request.requestId]?.duplicateSuppressed)?.requestId).filter(Boolean));
  const now = Date.now();
  const items = Object.entries(snapshot.requests)
    .filter(([id, entry]) => (isActiveExecution(entry) || currentRequestIds.has(id)) && Boolean(entry.threadId) &&
      entry.workflowStage !== 'done' &&
      (!entry.lastInspectedAt || now - Date.parse(entry.lastInspectedAt) >=
        (isActiveExecution(entry) ? ACTIVE_INSPECT_INTERVAL_MS : INSPECT_INTERVAL_MS)))
    .sort((a, b) => Number(isActiveExecution(b[1])) - Number(isActiveExecution(a[1])) ||
      (Date.parse(a[1].lastInspectedAt || '') || 0) - (Date.parse(b[1].lastInspectedAt || '') || 0))
    .slice(0, 4);

  await Promise.allSettled(items.map(async ([id, entry]) => {
    const observed = await inspectThread(project, entry.threadId!).catch(() => null);
    const at = new Date().toISOString();
    await updateRuntime(project, current => {
      const record = current.requests[id];
      if (!record || record.threadId !== entry.threadId) return false;
      applyInspection(record, observed, at);
    });
  }));
}
