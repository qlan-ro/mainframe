# Google Antigravity

On the daemon host, Mainframe uses the configured executable first, then a working `agy` on PATH. On macOS it also checks `/Applications` and `~/Applications`, in that order, for `Gemini.app/Contents/Helpers/agy`. Mainframe verifies the helper’s Google signature and checks its version before selecting it. Antigravity 2.40.0 for Mac did not include that CLI.

Run the selected executable in Terminal to sign in. For example, run `/Applications/Gemini.app/Contents/Helpers/agy` if you use the system-wide Gemini app. If you have no compatible copy, install the [Antigravity CLI](https://antigravity.google/docs/ide/extensions/acp/) and run `agy`.

Select Google Antigravity and choose a model from your account. The agent checks your account's model access when the chat starts. Mainframe never substitutes a different model.

| ID | Surface | Upstream artifact | Mainframe consumer | Coverage | Verified | Breakage symptom |
|---|---|---|---|---|---|---|
| AGY-FILE-01 | macOS bundled CLI | `Gemini.app/Contents/Helpers/agy` | `packages/core-rs/crates/mainframe-adapter-api/src/resolve_executable/gemini.rs::bundled` | a_working_path_wins_but_a_missing_or_broken_agy_uses_gemini | Gemini 1.153.4.1690, agy 1.5.5 | Missing provider without a standalone CLI |
| AGY-FLAG-01 | CLI detection and stdio | `agy --version`, `agy acp` | `src/google.rs::google` | isolated CLI handshake | 1.5.29 | Provider unavailable |
| AGY-FLAG-02 | Account models and effort variants | `agy models` | `src/google.rs::models` | google_lists_the_account_models_and_groups_their_efforts | 1.5.29 | Missing or duplicated models |
| AGY-FLAG-03 | Plan limits | `agy usage --json` | `src/google/quota.rs::parse` | google_pulls_both_quota_groups_with_each_reset_window | live CLI and fixture | Missing Google usage |
| AGY-RPC-01 | Negotiation, sign-in required | `initialize`, error -32000 | `src/setup.rs::open`, `src/connection.rs::response` | isolated CLI handshake | 1.5.29 | Cannot start a chat |
| AGY-RPC-02 | Model and mode | `session/set_config_option`, `session/set_mode` | `src/setup.rs::configure` | google_turn_streams_and_round_trips_permissions_and_typed_answers | scripted peer | Wrong model or permission mode |
| AGY-RPC-05 | Model and thinking level | `model`, `thought_level` | `src/setup.rs::select` | a_grouped_model_uses_its_wire_value_and_confirms_each_thinking_level | 1.5.29 | Wrong model or effort |
| AGY-RPC-03 | History and cancellation | `session/load`, `session/resume`, `session/cancel` | `src/setup.rs::open`, `src/connection.rs::cancel` | load_replays_history_and_resume_does_not_repeat_it | scripted peer | Duplicated history or a stuck prompt |
| AGY-FILE-01 | History cache validation | `~/.gemini/antigravity-cli/conversations/<uuid>.db` and its optional SQLite WAL | `src/google/history.rs::sources` | a_google_conversation_tracks_pending_sqlite_writes_and_refuses_ambiguous_sources | Local file metadata and fixture | Stale history or a full reload |
| AGY-RPC-04 | Turns, permissions and questions | `session/prompt`, `session/update`, `session/request_permission`, `elicitation/create` | `src/stream.rs::update`, `src/gates.rs::request` | google_turn_streams_and_round_trips_permissions_and_typed_answers, google_unattended_approves_tools_and_keeps_forms_and_plan_gated | scripted peer | Missing output or unanswered requests |
| AGY-RPC-07 | Appended instructions | `initialize` → `agentCapabilities._meta.antigravity.systemPrompt.append`; `session/new` and `session/resume` → `_meta.antigravity.systemPrompt.append` | `src/setup.rs::open` | an_agent_that_appends_to_its_system_prompt_is_told_how_to_link_files | T3 Code's adapter and the schema names in agy 1.6.7; scripted peer, no live session | Replies link files by relative path |
| AGY-RPC-06 | Tool calls | `tool_call`/`tool_call_update` `name` and `args` (`run_command`, `read_file`, `edit_file`, `write_file`, `call_mcp_tool`, `search_web`), `rawOutput.exit_code`, `diff` content | `src/tool/google.rs::shape`, `src/tool/output.rs::shell`, `src/tool/diff.rs::change` | google_tools_use_the_shared_cards_and_keep_each_outcome, reloaded_google_history_draws_the_same_cards | 1.5.31 | Generic "Called …" rows instead of command, file, diff, web and MCP cards |

## Scope

At startup and on catalog refresh, Mainframe reads the tab-separated IDs and labels from `agy models`. The picker lists models in CLI order and groups recognized effort variants under their model. It uses the first model and the first listed effort per model as picker defaults. A chat with no explicit model follows the current ACP session model and its thinking level. A thinking level chosen for such a chat is fitted to what that model offers. The adapter checks each choice against the session options and requires confirmation when changing a setting.

A live CLI 1.5.29 session confirmed Hydrogen at Low, Extra, Medium and High, then streamed a complete reply at High. Availability varies by account.

Interactive, Auto-Edits, Plan and Auto use the agent's modes. Auto depends on local support. Choose Interactive if the agent declines Auto. Unattended selects the agent's Auto mode. For each new tool permission request outside Plan, Mainframe selects the first `allow_once` option, or the first `allow_always` option if the request has no `allow_once`. Requests with only reject options and form questions still ask. Changing execution modes keeps any open card pending.

Antigravity names each tool call in `name` and `args`, beside the ACP fields. Mainframe maps its commands, file reads, edits, new files, web searches and MCP calls to the shared tool cards, computes an edit's hunks from the diff's before and after text, and keeps every field an update leaves out. A call it does not recognise keeps its title, arguments and output. History replays each call as one `tool_call` in its final state. A refusal and a stop show as such only in the session that made them: history replays both as `failed`.

[Permissions](https://agentclientprotocol.com/protocol/v1/tool-calls) carry the agent's own option IDs. [Form questions](https://agentclientprotocol.com/protocol/v1/elicitation) use Mainframe's question card. The client does not advertise URL elicitation, file access or client-run terminals. The CLI runs its own tools with the user's permissions.

## Not consumed

Fork, steering, instructions other than the file-link rule, nonpersistent chats and orchestration MCP are outside this integration. Replayed messages use the read time when the protocol supplies no timestamp.
