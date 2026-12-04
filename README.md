# T3 Companion

**T3 Companion = Chromium Extension + standalone Runner + T3 Code.** Local-first and file-based, with no Companion HTTP service, database, Redis or T3 fork.

## Status (PR #1)

| Area | Status |
| --- | --- |
| P0 — Chrome/Edge popup, Side Panel, DOM detection, custom Cloudflare domain | Implemented; browser smoke test required |
| P1 — Direct, cookie-authenticated T3 WebSocket RPC | Implemented against inspected upstream contracts; live integration test required |
| P2 — Project `.t3/tasks.json` Kanban CRUD, scheduling and `runtime.json` display | Implemented; concurrent panel write limitation below |
| P3 — Runner registry, 10s polling, T3 CLI dispatch, 3 worker limit, crash recovery | Implemented; Node tests passing |
| P4 — Runner CLI management via T3 Terminal RPC | Implemented; live integration test required |
| P5 — Releases checker and offline/manual setup | Implemented |
| P6 — Multi-environment direct hosts | Implemented: explicit host selector, descriptor validation, isolation guards; live multi-host test required |
| P7 — Hosted T3 Web session authorization | Experimental session adapter implemented; **real Chrome/Edge T3 Connect testing remains unverified** |
| P8 — Overview + project Agent Skill | Board remains default; compact metrics, Runner/Skill expanders, project skill installer and task scripts; browser acceptance pending |

### Install extension

From the repository root:

```sh
npm install
npm run build:extension
```

Open `edge://extensions` or `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select **`extension/dist/`** (not the source `extension/`). Reload the extension after every rebuild. Open T3 Web (localhost or custom Cloudflare domain) and click the Companion icon. After DOM verification, open the Side Panel.

In the Side Panel, the main header now shows only **Environment** and **Project**. The extension automatically follows the active recognized T3 tab and retains the last connected tab when you browse unrelated sites. For manual tab selection, open **Connection settings (gear)** beside the connection indicator; a custom host may first need to be verified by clicking the Companion icon on its page. The Environment selector can still target another environment saved in the chosen T3 Web session. Each target descriptor is verified independently. [Architecture and acceptance matrix](docs/multi-environment.md).

Choose a T3 project, manage tasks on the default **Board** tab, and inspect **Overview** for project metrics plus **Runner** and **Agent Skill** controls. Both service sections start collapsed; expand to see one primary action (Install/Start), a consistent compact Refresh icon, and a **More** menu for Stop, Git pull, project registration and other secondary operations. Define workspace mode, base branch/ref, optional new branch, model/provider, and schedule directly in **Task Editor**. Run / Queue dispatches a snapshot of the saved task settings without asking again. Model options come from the current project's T3 default and observed sessions (manual provider/model IDs are also supported). Per-run reasoning effort/access and existing worktrees are not supported by the standalone T3 CLI; those continue to inherit T3 defaults. Control Runner in Overview. **The standalone Sessions tab is removed:** click a task card to open Task Details and execution history; use the explicit Open T3 thread action to navigate to linked sessions. A task can have multiple execution requests/threads; older linked threads are available in Task Details. Board lanes are To Do, In Progress, Human Review, Awaiting Merge and Done. Runner scans T3 thread metadata (pending input and linked PR/MR state) and derives the lane without requiring agents to update task status; user drag/drop overrides auto status.

**Link routing:** Companion selects the environment from the active T3 Web session and verifies its actual target server descriptor. It can open a linked thread from the host's home page; it never guesses the environment from a thread or moves a thread between hosts. Runner uses a non-blocking `t3 thread start --json` and persists the returned thread identity before inspecting it. The launch interval may briefly lack a link. Current checkout is verified against the thread's actual worktree metadata; explicit root selection remains dependent on upstream CLI support.

### Runner setup — Windows, WSL and Linux

Runner needs Node.js **22.16+** and a **T3 Code CLI executable on the selected execution host** (not merely an authenticated T3 Web session). T3's official installer puts the binary under `~/.local/bin`. Runner now resolves `t3` from PATH and that installation directory even when started from a non-login process; `T3_COMPANION_T3_BIN` can override it with an absolute executable path. Runner refuses to claim new requests if no CLI is found. See [T3 Code's installation instructions](https://github.com/pingdotgg/t3code/blob/main/docs/user/install.md#command-line).

1. Open a T3 thread in the environment and select the project in Companion.
2. Open **Overview → Runner** (collapsed by default). The Side Panel checks its status automatically after the initial UI render. Expand Runner for Start and Refresh; Stop and maintenance commands are under **More**.
3. If missing, click **Install & Start Runner**. Companion clones the repository into `~/t3-companion/` on the selected execution host and starts the bundled Runner. New Runner data is stored under `~/t3-companion/.data/runner/`. Existing task definitions remain in each project's `.t3/` directory. Older Runner registries must be copied manually before starting the new checkout.
4. If installed but stopped, the Side Panel attempts to start it once on connection when Auto-start is enabled. There is **no Side Panel Runner status polling**. Use the Runner expander's **Refresh Runner** button to check again. Manual **Stop** disables auto-start for that environment until **Start** is used or the toggle is re-enabled.

Runtime state lives under `~/t3-companion/.data/runner/` (Windows: `%USERPROFILE%\t3-companion\.data\runner\`). Runner continues working after closing the Side Panel/browser; **automatic restart is not provided when the browser and Side Panel are closed**. This is deliberately not a boot service. Opening the panel again detects and starts the installed Runner.

Runner control reuses the selected environment's authenticated T3 Terminal RPC, requiring at least one T3 thread on that host. The extension neither installs nor executes anything on an unselected environment. If Node or the T3 CLI is missing from that host, setup/start now reports an actionable error. Runner does not auto-download a different T3 version or silently fail queued tasks. Install the CLI on that same host, then refresh Runner and Start. If an old execution already failed with `spawn t3 ENOENT`, queue a **new** execution request; Runner does not replay historical failed requests automatically.

**Diagnose missing CLI:** On Linux/WSL check `command -v t3` and `ls -l ~/.local/bin/t3`; on Windows PowerShell check `Get-Command t3` or `Test-Path "$HOME\\.local\\bin\\t3.exe"`. The executable must exist on the environment host running Runner, not just on your browser machine. To use a nonstandard location, export `T3_COMPANION_T3_BIN=/absolute/path/to/t3` before starting Runner. A non-login PATH missing `~/.local/bin` is handled automatically by the current Runner. Update from Overview to obtain this fix. If you upgrade while the CLI is unavailable, the updated Runner stays installed but stopped until you install the CLI and start it.

**Known MVP limitation — shell history:** T3's available terminal RPC uses a PTY (`terminal.open` / `terminal.write` / `terminal.observe`), not a headless command endpoint. Companion invokes a short Node launcher for routine Runner actions and a fixed project-scoped `npx skills add` wrapper. Only target paths are encoded as inert base64url arguments; no executable JavaScript is base64-encoded or evaluated. The host shell may retain these commands in PowerShell/Bash/Zsh history; Companion never alters history.

**Side Panel lifecycle and width:** Companion now uses a **window-scoped** Side Panel instead of a tab-scoped panel. Switching to another tab should no longer trigger a tab-specific panel teardown; the UI keeps the last selected verified T3 session while browsing unrelated sites. Edge/Chromium still owns the resizable Side Panel frame; extensions cannot set its width via `chrome.sidePanel`, so actual width persistence remains browser-dependent.

Runner code is a Git checkout. **Overview → Update Runner** drains running tasks before `git pull --ff-only`, then restarts only if previously running. The checkout must be clean and its Git origin must match this repository; no forced resets or file-copy upgrades occur. **After pulling new extension changes, rebuild and reload the extension**. Registry, runtime, tasks and worktrees remain untouched. **Overview → Runner** exposes Max Concurrent (1–3) in `~/t3-companion/.data/runner/config.json`; Runner reloads it each dispatch pass. No background updates occur.

### Agent Skill — project-scoped, optional

**Overview → Agent Skill** (collapsed by default) checks whether `t3-companion` is installed in the project's canonical `.agents/skills/t3-companion/SKILL.md` path. It performs **one read-only T3 RPC** when opening Overview or switching projects; use **Refresh** after an external install. No repeated polling, directory scanning, or terminal execution is needed for status.

Click **Install Skill** to execute the standard `npx skills add` command on the selected T3 environment **with the selected project as working directory**. An existing T3 thread on that environment is needed for the terminal RPC. Or install manually in the project:

```sh
npx skills add truong51972/t3-companion --skill t3-companion -y
```

The `skills` CLI currently requires **Node.js 22.20+** (Node.js 24 works); Runner itself keeps its existing Node.js 22.16+ requirement. No custom skill registry, version manager, or always-on helper is needed. The installer fetches the skill from the repository's default branch; for a not-yet-merged PR, use the branch-specific source if you need to preview it.

The installed `SKILL.md` teaches coding agents to use its bundled `scripts/tasks.mjs` to list, add, update, remove, or queue tasks in `.t3/tasks.json`. **Adding a backlog task never queues execution**; `queue` explicitly creates an execution request. The script uses Node.js built-ins and temporary-file atomic rename. It never edits Runner-owned `.t3/runtime.json`.

**Concurrent editing limitation:** the skill script detects changed file content immediately before writing, but this is not an atomic cross-writer lock. The T3 extension's upstream `projects.writeFile` still lacks CAS/atomic replace. Avoid simultaneous edits of one project's tasks from multiple Side Panels/agents until a shared write path exists.

### One-pass browser acceptance checklist

1. Build, load `extension/dist/`, confirm popup shows version and recognizes `http://localhost:3773`.
2. Visit T3 through custom `https://<your-cloudflare-domain>/`; click the Companion icon, check **Detected** and open Side Panel. The popup must not start a new connection from an unverified site; an already-open window Side Panel remains available when switching tabs.
3. Switch between T3 chats and unrelated tabs; verify that the window Side Panel stays mounted (no reload) and the selected T3 session is retained; choose another project from the dropdown.
4. Create a task with title/description/prompt/priority; refresh; verify it persisted in `.t3/tasks.json`.
5. Edit title, change column, delete a test task; ensure the board reflects the changes. **Drag-and-drop smoke test:** on Edge/Chrome desktop drag a task from its title or grip to another lane (including an empty/collapsed lane), then reorder two cards within the same lane. Verify the drop marker, that the target lane expands on compact panels, and that changes persist after Refresh. On touch, drag from the grip (the card body remains scrollable). With keyboard focus on the grip, use Left/Right to change lane and Up/Down to reorder; the More → Move to selector remains available.
6. Queue a task using Auto Worktree (default for Git). Verify Runner creates isolated runs and respects Max Concurrent; scheduled requests wait until eligible.
7. Click any task to open Task Details; dismiss using backdrop/Escape. Use Open T3 thread to navigate. Verify Human Review for pending T3 input, Awaiting Merge for an open/unverified linked PR/MR, and Done only for verified merged PR/MRs or manual drag. A closed-unmerged PR/MR requires Human Review.
8. From Overview → Runner, check Status/Start/Stop/Register/Unregister. Requires at least one T3 thread on that environment host and the Node.js prerequisite.
9. From Overview → Agent Skill, check Not installed, use Install Skill, verify Installed for the selected project, switch projects and verify separate detection. Create a task via the bundled script (no automatic execution), then explicitly queue it. Close browser; confirm Runner continues dispatching. Reopen Side Panel: verify a one-shot Runner check and Auto-start if stopped, without repeated polling.
10. Restart the Runner after interrupted work; confirm orphan `dispatching` becomes `needs_reconciliation`, never automatically relaunched.
11. Verify Check Updates/View Releases in the popup, and test on Edge and Chrome.
12. Open two direct T3 hosts in distinct tabs; auto-select the active T3 tab, or use **Connection settings** to select another and grant scoped host permission. Switch to an unrelated website and verify the selected session stays connected. Verify disjoint projects/tasks/Runner status and safe linked-thread navigation.
13. In `app.t3.codes`, open a remote T3 Connect thread and verify its shell, tasks, Runner, and linked navigation. Repeat with a second remote environment via the selector.
14. Check expired session credentials and mismatched remote descriptors. Companion must fail without falling back to the tab host; CI cannot verify authenticated browser scenarios.

### Safety and current limits

- DOM fingerprinting is read-only *detection*, **not authentication**. Every RPC request is authorized independently by T3 Code's existing session and permission system.
- No access to private React/Zustand state or Companion REST API. The page-context adapter reads existing browser session authorization, but never returns credentials or stores them in the extension or Runner.
- Runner persists `dispatching` before launching the agent and does not retry ambiguous launch results automatically.
- The **standalone Runner** scans registered projects with the configured interval (10s default), and periodically inspects T3 thread metadata, without transcript scraping. The Side Panel refreshes `runtime.json` only while active work or review/merge tracking is outstanding; Runner/Skill status still use explicit verification and cached display.
- `projects.writeFile` in upstream T3 is **not atomic** and offers no CAS operation. Companion checks the latest task before saving, but editing one project in simultaneous Side Panels is unsafe. See [bridge notes](extension/src/bridge/README.md).
- Every request binds to the selected session environment and checks the actual target's `/.well-known/t3/environment` descriptor before sending credentials.
- Hosted T3 Connect saved authorization is reused via an internal IndexedDB/DPoP compatibility adapter, not T3's live WebSocket connection. T3 Web remains responsible for token refresh. See [multi-environment decision](docs/multi-environment.md).
- This is a beta implementation; live T3 integration and Edge/Chrome tests are to be performed on the user's host. Run local checks with `npm test`, `npm run typecheck:extension`, `npm run build:extension`.

### Responsiveness and diagnostics

The Side Panel now avoids repeated Shell RPCs when the selected tab/environment is unchanged, coalesces navigation-triggered refreshes, and updates Board state after successful task writes instead of immediately re-reading both JSON files. A window-scoped panel retains UI state while changing tabs. Its page-world adapter multiplexes requests over one reusable WebSocket per selected environment, closes failed connections, and idles out unused sockets after 90 seconds; no ticket or credential is copied into extension storage. Runner status remains a one-shot terminal operation, deferred until the initial UI has rendered.

To profile real browser behavior, open DevTools for **the Side Panel** (Edge/Chrome extensions page → inspect views). Record time from panel open to Board interaction and test switching tabs, projects, editing a task, opening Overview, and refreshing Runner. Also inspect the T3 Web tab's Network → WS to verify repeated file RPCs reuse a single connection; one new WebSocket after idle timeout or environment switch is expected. Compare localhost and remote T3 with the same task data, and check that failures/timeouts recover after the next action. Automated tests cover socket sharing and connection isolation, but CI does not measure interactive browser latency.

### Built-in Runner adapters and health

Runner includes a read-only Git adapter (no shell evaluation) for local refs and worktrees,
the T3 CLI executor, workflow reconciliation and the scheduler. These are bundled by default
whenever Runner is installed or upgraded; Agent Skill is optional.

- `t3-runner inspect /absolute/project/path` prints a JSON snapshot of Git refs and worktrees
  from the execution host. This does not create, switch or remove worktrees.
- `t3-runner status` reports capability metadata, registered project count and the last
  successful scan heartbeat. Heartbeat data is tagged with the owning PID and is ignored
  when stale. The Side Panel keeps Runner status checks explicit rather than polling PTY.
- Native T3 `vcs.listRefs` is used by the Task Editor for interactive branch discovery;
  `server.getConfig` is used only when the user chooses More → Explore models. These
  read-only calls stay inside the selected T3 Web environment's authenticated session.
- Existing worktrees can be explored but cannot be selected for Runner dispatch until
  the standalone T3 CLI exposes the equivalent native `existing_worktree` launch strategy.
  Runner never silently substitutes a different checkout or copies browser credentials.

When Runner is installed and a T3 thread is available, **Task Editor → Explore worktrees**
can call the built-in `inspect` adapter on the selected execution host. Without Runner,
the panel falls back to worktree paths attached to Git refs returned by T3. Both paths
are read-only; neither will checkout or delete a branch.

## Git-managed Runner installation

The standalone Runner code now lives in `~/t3-companion`.
Installation and updating use regular Git operations rather than downloading
individual JavaScript files.

```sh
git clone https://github.com/truong51972/t3-companion.git ~/t3-companion
git -C ~/t3-companion pull --ff-only
```

**Overview → Install & Start** clones the repository then starts the Runner.
**Overview → Update Runner** checks for local changes, gracefully stops and
drains any active workers, runs `git pull --ff-only`, then restarts the Runner
if it was previously running. No `git reset --hard` or forced overwrite.
Manual Git pulls should be performed only while Runner is stopped.

Durable state lives under `~/t3-companion/.data/runner/`: `projects.json`,
`config.json`, logs, lock and heartbeat. Project `.t3/tasks.json` and
`.t3/runtime.json` are unchanged.

Git and Node.js 22.16+ must be available on the selected T3 execution host.

**Windows note:** The extension uses T3's environment platform to choose
PowerShell-safe Git paths (`"$HOME/t3-companion"`) rather than sending
POSIX `~` paths to native Git. No browser OS inference is used.

### Companion data directory

The Runner executable stays under `~/t3-companion/runner/`. Its mutable data
(`projects.json`, `config.json`, `runner.log`, `health.json`, locks and
stop requests) lives in `~/t3-companion/.data/runner/`, ignored by Git.
There is no automatic migration from earlier `~/.t3/runner/` installations.
Before upgrading, stop the old Runner and manually copy `projects.json` and
`config.json` into the new data directory, taking care not to overwrite newer
state. Do not copy locks, stop signals or heartbeat files.
The optional `T3_COMPANION_HOME` variable overrides the default runtime home.
Per-project `.t3/tasks.json` and `.t3/runtime.json` remain unchanged.

Deleting a finished task removes its Companion runtime history on the next registered-project Runner scan, without deleting T3 threads or Git worktrees. Queued or active tasks must be resolved before deletion.
