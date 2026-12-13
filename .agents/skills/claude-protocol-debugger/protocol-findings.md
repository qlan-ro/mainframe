# Claude protocol findings

These observations describe specific probes. Use the [debugger](SKILL.md) to check the target build before relying on them.

## Live events and history

A live tool result can use `tool_use_result` while the saved JSONL entry uses `toolUseResult`. Nested keys such as `oldString` can stay identical. Compare the actual fields before converting names.

## Queued messages (CLI 2.1.198, 2026-07-04)

A stream-json probe with `--replay-user-messages` observed the following.

- The first stdin write preceded `system:init`. Waiting for init before writing could stall the probe. A second init could arrive in the same session.
- The CLI drained messages mid-turn, acknowledged individual UUIDs with `isReplay` and accepted `cancel_async_message` while a message was still queued.
- A drained message appeared in JSONL as an `attachment` with `attachment.type` set to `queued_command`, plus `prompt` and `source_uuid`. Reading only user and assistant entries missed it. The model-facing reminder text differed from the saved representation.

Check enqueue, acknowledgement, cancellation and reload separately. An enqueue record alone does not establish that a message survived a restart.

## Configured model resolution (CLI 2.1.266, 2.1.277, 2.1.280)

Before initialization or a user turn, `get_settings` returned the effective model in `response.response.applied.model`. A process-local Fable setting resolved to `claude-fable-5-1` on all three versions.

- On 2.1.280 a fresh session without `--model` kept the configured model. Passing `--model default` selected the recommended Opus instead.
- On all three versions, `--resume` without `--model` kept the transcript's last model (Opus) despite that setting. Passing the resolved model explicitly resumed on Fable.

## Model aliases and context variants (CLI 2.1.280)

The `initialize` catalog mapped both `opus[1m]` and `default` to `claude-opus-5-5[1m]`. The aliases carried distinct metadata for saved selections.

`get_settings` resolved `opus` to `claude-opus-5-5` and `opus[1m]` to `claude-opus-5-5[1m]`. The bundled registry listed `context.window: 1e6` and `native_1m: true` for Opus 5.5. The missing suffix alone did not imply a smaller window.
