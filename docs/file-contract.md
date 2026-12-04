# File contract v1

The Board and optional project Agent Skill can edit task definitions; the Runner alone owns execution metadata. All use the T3 environment's **project filesystem**, not a central server.

## Registry — `~/t3-companion/.data/runner/projects.json`

`{"projects":["/absolute/project/path"]}`. No per-project registry files. `T3_COMPANION_HOME` explicitly overrides the default Companion runtime home.

## Tasks — `project/.t3/tasks.json`

```json
{
  "version": 1,
  "tasks": [{
    "id": "task-uuid", "title": "Investigate failing tests", "description": "optional",
    "prompt": "Find root cause and fix tests", "status": "todo", "priority": 2, "statusOverride": false,
    "execution": { "workspace": "worktree", "baseRef": "origin/main", "modelSelection": { "instanceId": "codex", "model": "gpt-6.1-sol" } },
    "executionRequests": [{ "requestId": "request-uuid", "execution": { "workspace": "worktree", "baseRef": "origin/main", "modelSelection": { "instanceId": "codex", "model": "gpt-6.1-sol" } } }]
  }]
}
```

Task title and agent prompt are distinct; Runner sends the prompt as stdin and the task title through T3's `--title` argument. `status` is independent of execution: `todo | in_progress | review | awaiting_merge | done`. The five visible lanes are **To Do**, **In Progress**, **Human Review**, **Awaiting Merge**, and **Done**. Runner uses `t3 thread show --json` to inspect the thread's server-owned `pendingRequestCount` and linked PR/MR states, without extracting or interpreting chat text. Any pending input goes to Human Review. A finished thread with an open or not-yet-verified linked PR/MR goes to Awaiting Merge. A finished thread with **all** linked requests verifiably merged goes to Done. No linked PR or a closed-unmerged PR/MR stays in Human Review; linked PR/MR with unknown merge state stays Awaiting Merge (unverified), never Done. Runtime takes precedence for managed executions; manual Done is human acceptance after a terminal outcome. Task Editor exposes Automatic mode. Unmanaged tasks retain manual moves. Runner never edits `tasks.json`. New tasks may store `execution` with `workspace` (`auto|worktree|root`), optional `baseRef`, optional `branch`, optional `modelSelection: {instanceId, model}`, and optional `notBefore`. Task Editor owns these settings; **Run / Queue** copies the entire configuration into `executionRequests[].execution`, with `notBefore` stored only inside that snapshot. Runner executes the frozen snapshot, not the current task settings. T3 CLI supports provider/model, title, new worktree base and branch; it cannot override reasoning effort/access or bind an existing worktree yet. Each request ID must be unique. A task can accumulate execution requests; append a new `requestId` for an intentional rerun. `notBefore` is an optional ISO 8601 timestamp. `workspace` is `auto | worktree | root`: auto creates isolated T3 worktrees for Git projects (based on their current branch), falling back to serial root execution for non-Git projects. `baseRef` optionally selects a base ref. Requests must carry a valid `execution` snapshot. No shell commands are allowed.

## Runtime — `project/.t3/runtime.json`

```json
{
  "version": 1,
  "requests": {
    "request-uuid": {
      "taskId": "task-uuid", "status": "dispatching",
      "startedAt": "2026-11-10T09:00:00.000Z", "threadId": null
    }
  }
}
```

Runtime statuses: `dispatching | running | completed | blocked | failed | interrupted | cancelled | rolled_back | needs_reconciliation`. Runner stores execution metadata (including thread/run IDs, bounded PR/MR snapshots, pending input count and errors), **not the full agent reply**, to keep the frequently-read runtime document small; full output remains available in the T3 thread. Runner persists `dispatching` **before** calling T3. On restart, it transitions stranded `dispatching` requests to `needs_reconciliation` and does not automatically relaunch them because the T3 thread might still be running. The Runner launches with `t3 thread start --json` (without `--wait`), records the returned identity before inspection, and reserves capacity from durable active records. An ambiguous crash before identity persistence still requires manual reconciliation; no automatic replay. Current checkout uses the upstream CLI default because no explicit root flag is exposed; mismatch with observed worktree is surfaced, not silently accepted. Unknown inspections retain last known state and expose attempt/success timestamps.

## Consistency

Runner writes with sibling temporary file plus atomic rename (same filesystem). It skips invalid JSON without resetting it. Neither the Board nor the Agent Skill may write `runtime.json`; Runner must never rewrite `tasks.json`. **Verified upstream limitation:** T3's current `projects.writeFile` truncates the target in place (`O_TRUNC`) and is not an atomic replace. The MVP enables Board CRUD with a read-before-write comparison and the skill script uses read-compare + temporary-file rename, but neither provides **atomic cross-writer compare-and-swap**: concurrent panels or an interrupted write can still lose or corrupt task changes. Keep one active writer per project for this MVP; cross-panel CAS or atomic server-side writes remain future work. The Runner is the only writer to runtime per registered project; the runtime must not be modified by other processes.

## Browser preferences and cache

Companion stores page, lane expansion, explicit environment/project selection and project-scoped workspace defaults in `chrome.storage.local`; ephemeral tab choice is in `chrome.storage.session`. Runner and Agent Skill status caches are environment/project-scoped with verification timestamps. The cache is for display only: live actions still go through T3 RPC. No T3 credentials or cookies are copied into extension storage.

Clear Browser Data in Overview clears Companion-owned local and session storage, not project task/runtime files, T3 sign-in, installed Runner/Skill or Git worktrees. Custom T3 hosts may need browser recognition again.

## Upgrade lifecycle

The Runner's source is a Git checkout in `~/t3-companion`. An update checks for a clean working tree and trusted origin, drains any running jobs, performs `git pull --ff-only`, then restarts if needed. No remote JavaScript downloader or forced Git reset is used. Registry, task history and worktrees are preserved. Agent Skill Update uses `npx skills update t3-companion -p -y`; Re-install uses project-scoped `npx skills add`.

## Runner settings

Runner settings are durable at `~/t3-companion/.data/runner/config.json` (or the configured runner home):
```json
{"maxConcurrent":3,"scanIntervalMs":10000}
```

The global worker limit is 1–3; the scan interval is validated between 1000–60000 ms. Both are reloaded each dispatch loop, so changing the limit does not interrupt active workers. The Overview controls Max Concurrent through the existing terminal bridge; it is **not** a browser-only preference. Runner separately re-inspects at most four relevant threads per project pass, with a 30-second per-thread throttle; failures do not infer a PR merge or completion.

The `runtime.json` entries may include `workflowStage` (`in_progress | human_review | awaiting_merge | done`), `pendingRequestCount`, `changeRequests` (`url` and `state`) and `lastInspectedAt`. Merge detection only trusts T3's linked PR/MR metadata; it never scans assistant replies, project branches or arbitrary PR mentions. Thread state may be temporarily stale while T3's PR metadata is being refreshed. Managed agents receive an execution context envelope and report progress, blockers and test results in T3. Runner alone owns runtime; agents do not set their own Board status.

## Runner health — `~/t3-companion/.data/runner/health.json`

The Runner writes one atomic heartbeat after each scheduler pass:
`{ "pid": 1234, "lastScanAt": "ISO", "scannedProjects": 2, "activeExecutions": 1, "scanErrors": 0 }`.
The CLI ignores a heartbeat whose PID does not match the live Runner lock.
`t3-runner status` also reports built-in adapter capabilities and the registered project count.
This file is diagnostics-only and must never be treated as authority for task completion.

## Git checkout and runtime home

Runner source is Git-managed in `~/t3-companion`. Updates use `git pull --ff-only`
after stopping and draining active tasks. All mutable Runner files live in
`~/t3-companion/.data/runner/`, which is excluded by `.gitignore`.
`T3_COMPANION_HOME` may override this location.

The controller does **not** discover or import previous `~/.t3/runner`
directories. Before switching from an old installation, stop the previous
Runner and manually copy the needed `projects.json` and `config.json`
into the new data directory without overwriting newer state. Project-local
`.t3/tasks.json` and `.t3/runtime.json` are unaffected. Older requests
without an `execution` snapshot must be migrated before dispatch; they
are rejected by the current v1 validator instead of being executed under
ambiguous workspace defaults.

## Task deletion and runtime garbage collection

Board and Agent Skill reject deleting a task with an outstanding queued, running, blocked, dispatching or ambiguous execution. Deleting a terminal task removes the task definition; on the next Runner scan, Runner deletes its terminal runtime records atomically. T3 threads and Git worktrees are never deleted. External edits that remove live task definitions leave active/unknown runtime reservations intact until reconciled; invalid or missing tasks.json is never treated as authorization to purge runtime. Cleanup requires a running Runner and a registered project.
