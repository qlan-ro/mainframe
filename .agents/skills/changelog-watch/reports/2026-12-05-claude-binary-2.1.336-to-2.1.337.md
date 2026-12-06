# Binary surface diff: claude 2.1.336 → 2.1.337

Changes: 35. Extracted from the bundle text, not run.
Each item is either announced (matches a changelog entry in the same range) or
unannounced; classify the unannounced ones per classification.md.

## CLI flags

Added (12):

- `--add-cases`
- `--compare`
- `--continue`
- `--controls-for`
- `--extras`
- `--history`
- `--limit`
- `--resolve`
- `--run`
- `--sample`
- `--trace`
- `--tree-ready-file`

## Protocol subtypes (control requests, system events)

Added (1):

- `ready_idle`

## Environment variables

Added (15):

- `CLAUDE_CODE_COWORK_GUEST_WRITES_CONFIG`
- `CLAUDE_CODE_COWORK_MARKS_DISPATCH_SENDS`
- `CLAUDE_CODE_DISABLE_ACCOUNT_DIALOG`
- `CLAUDE_CODE_DISABLE_BOOT_IDLE_REPORT`
- `CLAUDE_CODE_DISABLE_STREAM_DAMAGE_CHECK`
- `CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR`
- `CLAUDE_CODE_ENDPOINT_SERVES_WEB_SEARCH`
- `CLAUDE_CODE_HOST_HONORS_DEFAULT_TO_NO_IN_DIFF`
- `CLAUDE_CODE_RESUME_FILES_KEPT`
- `CLAUDE_CODE_SESSION_IDENTITY_TOKEN`
- `CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS`
- `CLAUDE_CODE_STARTER_SAVES_NOTHING`
- `CLAUDE_CODE_STOP_HOLD_SECONDS`
- `CLAUDE_PROJECT_RUNTIME_GLOBS`
- `CLAUDE_RUNNER_REPORT_READY_IDLE`

Removed (3):

- `CLAUDE_CODE_ARTIFACT_PREVIEW`
- `CLAUDE_CODE_ARTIFACT_PREVIEW_EMULATOR`
- `CLAUDE_CODE_ARTIFACT_ROOM`

## Described schema keys (settings and tool inputs)

Added (4):

- `agentSdkVersion`
- `cloudElicitations`
- `interactive`
- `next`
