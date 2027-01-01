# Grok

Mainframe runs xAI's Grok Build CLI as `grok agent stdio`, its ACP v1 mode, and needs version 2 or newer. Grok keeps its own sign-in: Mainframe never starts one, and never reads or stores a key.

To set it up, [install the CLI](https://docs.x.ai/build/overview) with `curl -fsSL https://x.ai/cli/unified/install.sh | bash`, or move an older one over with `grok update --channel unified`. Then run `grok login` in a terminal, or `grok login --device-auth` on a computer without a browser. An `XAI_API_KEY` in the daemon's environment works too. A sign-in wins over the key. Models, context sizes and effort levels come from the signed-in account. Grok 5 Beta appears only for accounts xAI has given access.

## Sources

- A signed-in Grok 2.0.31 with Grok 4.7, run through Mainframe on 1 January 2027, marked "live" below.
- xAI's documentation for CLI 2.0.31, read on 1 January 2027: [overview](https://docs.x.ai/build/overview), [ACP](https://docs.x.ai/build/cli/headless-scripting#acp), [sign-in](https://docs.x.ai/build/enterprise#authentication) and [Grok 5 Beta](https://docs.x.ai/build/agents-window/models/grok-5-beta).
- Public recordings of ACP sessions with CLI 2.0.13 to 2.0.31, marked "recording" below.
- [xai-org/grok-build](https://github.com/xai-org/grok-build) at `2bdd1d6a6369de0e8c68132ea4539e9abd9e14a8` (Apache-2.0), marked "source 1.0.45". This is a snapshot of the older CLI and does not contain the 2.x agent. No code was copied from it.

The live run did not cover a signed-out Grok, Grok 5 Beta, Auto-Edits, Unattended, a plan that is refused or left unanswered, a refusal with a reason, an answer typed by hand, a background command, or an agent's own agents. Those rest on the documents, the recordings and the scripted peer.

"Scripted peer" means the tests in `grok_session_tests.rs`, `grok_gate_tests.rs` and `grok_background_tests.rs`, which talk to a made-up agent that sends these frames.

| ID | Surface | Upstream artifact | Mainframe consumer | Coverage | Verified | Breakage symptom |
|---|---|---|---|---|---|---|
| GROK-FLAG-01 | Start | `grok --no-auto-update --permission-mode default agent --no-leader stdio` | `src/grok.rs::grok` | the_picker_offers_grok_5_with_the_levels_its_account_reports | live 2.0.31 | Grok does not start |
| GROK-ENV-01 | Grok's own Auto mode off | `GROK_AUTO_PERMISSION_MODE=0` | `src/grok.rs::grok` | each_mode_asks_only_for_what_it_should | live 2.0.31 | Grok edits and runs commands without asking |
| GROK-FLAG-02 | Version | `grok --version`, `initialize` → `_meta.agentVersion` | `src/lib.rs::version_number`, `src/grok.rs::supported` | an_account_or_version_that_cannot_work_says_what_to_do | live 2.0.31 | An old CLI fails later with an unclear error |
| GROK-RPC-01 | Sign-in state | `initialize` → `authMethods`, error -32000 | `src/grok.rs::{models, error}`, `src/turn.rs::refusal` | an_account_or_version_that_cannot_work_says_what_to_do | recording | A signed-out person sees a raw error |
| GROK-RPC-02 | Models, context sizes, efforts | `initialize` → `_meta.modelState`, `_x.ai/models/update` | `src/grok.rs::models`, `src/stream/usage.rs::windows` | the_picker_offers_grok_5_with_the_levels_its_account_reports | live 2.0.31 | Empty picker, missing effort levels |
| GROK-RPC-03 | Model, effort and mode choice | `session/set_config_option`, `session/set_mode` (`default`, `plan`) | `src/config.rs::{set_model, set_effort, set_mode}` | the_picker_offers_grok_5_with_the_levels_its_account_reports, a_plan_waits_for_its_answer_in_every_mode | live 2.0.31 | Wrong model or mode |
| GROK-RPC-04 | Appended instructions | `session/new` and `session/load` → `_meta.rules` | `src/setup.rs::instruct` | the_picker_offers_grok_5_with_the_levels_its_account_reports | live 2.0.31 | Replies link files by relative path |
| GROK-RPC-12 | Commands | `available_commands_update`; `always-approve`, `yolo`, `auto` and `auto-review` are withheld | `src/commands.rs::allowed`, `src/stream.rs::commands` | a_command_that_ends_all_questions_is_neither_offered_nor_sent | live 2.0.31 | A command silences every question for the session |
| GROK-RPC-05 | Tool cards | `_meta["x.ai/tool"].name`, `rawInput`, `rawOutput` | `src/tool/grok.rs::{shape, card, shell, numbered, edits}` | each_kind_of_call_gets_its_own_card | live 2.0.31 | Generic rows instead of command, file and diff cards |
| GROK-RPC-06 | Permission questions | `session/request_permission`, its `sessionId`, which is the asking agent's own, its `_meta.kind` and `_meta.hookAsk`, `_meta["x.ai/requestingSessionId"]`, `_meta.followup_message` in the reply | `src/permission.rs::{build, answer, option}`, `src/grok.rs::{refuse, guarded}`, `src/turn.rs::asking` | each_mode_asks_only_for_what_it_should, a_refusal_ends_the_turn_unless_it_says_why, only_unattended_gives_lasting_permission_or_opens_a_guarded_file, an_agent_s_request_is_asked_after_the_turn_and_survives_its_end | live 2.0.31 | A chat that waits for an answer nobody can give |
| GROK-RPC-07 | Plan approval | `_x.ai/exit_plan_mode` → `approved`, `cancelled`, `abandoned`, tools `CreatePlan` and `enter_plan_mode`, `current_mode_update` | `src/grok/plan.rs::{request, answer}`, `src/gates.rs::release_parked` | a_plan_waits_for_its_answer_in_every_mode, a_reopened_chat_has_its_history_and_the_plan_left_unanswered, a_plan_grok_starts_itself_stops_unattended_until_it_is_approved | live 2.0.31 | A plan that cannot be answered |
| GROK-RPC-08 | Questions | `_x.ai/ask_user_question` | `src/grok/question.rs::{parse, answer, kept}` | answers_reach_grok_by_question_and_typed_ones_as_notes | live 2.0.31 | A question that cannot be answered |
| GROK-RPC-11 | Answers in a reopened chat | the question call's result text: `User has answered your questions: …` (live) or `User questions responses: …` (source 1.0.45), and `rawOutput.UserAnswered.answers` | `src/grok/answers.rs::{recorded, picked}` | a_reopened_chat_reads_both_of_groks_wordings, a_reopened_question_named_only_by_id_shows_what_was_picked | live 2.0.31 | An answered question reads "Answer not recorded" after a restart |
| GROK-RPC-09 | History | `session/load`, `_meta.agentTimestampMs` | `src/setup.rs::open`, `src/stream.rs::said` | a_reopened_chat_has_its_history_and_the_plan_left_unanswered | live 2.0.31 | A reopened chat is empty |
| GROK-RPC-10 | Stop | `session/cancel` | `src/turn.rs::cancel` | stop_ends_a_running_command | live 2.0.31 | Stop does nothing |
| GROK-EVT-01 | Turns Grok starts itself | `_x.ai/queue/changed`, `_x.ai/session_notification` → `turn_completed`, `user_message_chunk` with `_meta.hideFromScrollback` | `src/grok/events.rs::receive`, `src/turn.rs::{turn_runs, turn_ended}`, `src/stream.rs::update` | a_turn_grok_starts_by_itself_is_shown_and_ends, a_turn_that_starts_while_another_ends_is_not_lost | live 2.0.31 | A reply after background work is lost or never ends |
| GROK-EVT-02 | Background work | `_x.ai/task_backgrounded`, `_x.ai/task_completed`, `subagent_spawned`, `subagent_finished` | `src/grok/background.rs::{command_started, agent_started, ended}` | the_chat_hears_when_background_work_ends_even_if_no_turn_follows | live 2.0.31 | The chat is put away while work still runs |
| GROK-EVT-03 | Context use | prompt reply `_meta.totalTokens` | `src/stream/usage.rs::context` | each_kind_of_call_gets_its_own_card | live 2.0.31 | No context meter |

## What the live run corrected

- An agent's permission request carries the agent's session id. Requests are accepted from agents between their `subagent_spawned` and `subagent_finished`. Any other session's are refused.
- The question request has question ids, and its tool call does not. Answers are kept by the question's text.
- Plans come from `CreatePlan`, a call without `_meta`, and start with YAML front matter that the plan card leaves out. Grok saves the plan file under `~/.cursor/plans`.
- The permission request for `spawn_subagent` leaves out `rawInput`. The card takes it from the call.
- Grok loads the person's Claude instructions, skills and plugin hooks.

## Permission modes

Mainframe passes `--permission-mode default` and sets `GROK_AUTO_PERMISSION_MODE=0`. The argument alone is not enough. Grok also reads `~/.claude/settings.json`, and `defaultMode: auto` there starts it in its own Auto mode, which edits and runs commands without asking. `_meta.autoMode: false` on `session/new` does not change that. The variable does.

Mainframe cannot switch off two things. Grok follows allow rules from the person's Claude settings and from its own `config.toml`, and its documentation says it turns Claude's `defaultMode` values `acceptEdits` and `bypassPermissions` into such rules. What those rules allow runs without a question in every mode.

- **Interactive** shows every request Grok makes.
- **Auto-Edits** approves file edits inside the project. It follows links first, so a linked file outside the project still asks. Edits that Grok marks as protected, such as a Git hook, ask too, and so do commands and tools. It never gives lasting permission.
- **Unattended** approves every permission request outside plan mode.

A turn Grok starts itself has two names: `queue/changed` calls it `remote-turn-…`, and its `turn_completed` has another `prompt_id`. So any completion ends such a turn. Recordings show each turn's completion before the next turn's start.

Questions and plans go to the person in every mode. In plan mode, every permission request does too, also when Grok starts planning by itself.

A refusal without a reason stops the turn, which is how Grok treats it. A refusal with a reason is passed on, and Grok carries on from it.

## Not consumed: adoption candidates

- **The "Auto" model.** Grok's list has an entry with the id `default`, named "Auto", which picks a model for each request. Mainframe's own `default` means "no model chosen", so the entry is left out.
- **Auto permissions.** Grok decides this when it starts. Changing it in a running chat needs `_x.ai/yolo_mode_changed`, which xAI does not document, so the mode is hidden.
- **Plan limits.** The recordings do not show enough of xAI's usage report to rely on it.
- **The Cursor SDK.** T3 Code moved its Grok support there on 1 December 2026. It needs Node 22 and a `CURSOR_API_KEY`. Mainframe stays on xAI's documented ACP mode, which uses the person's own CLI sign-in.
- **What a subagent did.** A subagent's card shows its task and result, not its steps.
- Fork, steering, MCP servers supplied by Mainframe, and `authenticate`.
