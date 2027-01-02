use super::test_support::{handlers, session};
use super::*;
use mainframe_adapter_api::idle_compaction::{CompactionOrigin, NativeCompactionRequest};
use mainframe_adapter_api::test_support::RecordingSink;
use mainframe_background_tasks::tracker::TaskSeed;
use mainframe_types::background_task::{BackgroundTaskToolName, BackgroundWorkKind};

type Step<'a> = &'a dyn Fn();

fn request_approval(handlers: &JsonRpcHandlers) {
    (handlers.on_request)(
        "item/fileChange/requestApproval".into(),
        json!({"itemId":"file"}),
        crate::types::RequestId::Number(7),
    );
}

#[test]
fn codex_idle_clock_tracks_work_without_counting_status_pings() {
    let session = session();
    let handlers = handlers(&session);
    for (method, is_work) in [
        ("thread/started", true),
        ("turn/started", true),
        ("turn/completed", true),
        ("item/started", true),
        ("item/agentMessage/delta", true),
        ("item/completed", true),
        ("thread/compacted", true),
        ("serverRequest/resolved", true),
        ("thread/status/changed", false),
        ("account/rateLimits/updated", false),
        ("thread/tokenUsage/updated", false),
    ] {
        session.last_activity_ms.store(42, Ordering::SeqCst);
        (handlers.on_notification)(method.into(), Value::Null);
        assert_eq!(session.last_activity_at() > Some(42), is_work, "{method}");
    }
    session.last_activity_ms.store(42, Ordering::SeqCst);
    request_approval(&handlers);
    assert!(session.last_activity_at() > Some(42));
}

#[test]
fn every_kind_of_live_work_blocks_idle_release_until_it_ends() {
    let session = session();
    let sink = Arc::new(RecordingSink::default());
    *session.sink.lock_recover() = sink.clone();
    let handlers = handlers(&session);
    let state = || session.state.lock_recover();
    let maintenance = state().maintenance.clone();
    let tracker = state().background_tasks.clone().unwrap();
    let cases: [(&str, Step, Step); 8] = [
        ("approval", &|| request_approval(&handlers), &|| {
            for params in [
                json!({"threadId":"t1","requestId":7}),
                json!({"requestId":7}),
            ] {
                (handlers.on_notification)("serverRequest/resolved".into(), params);
            }
        }),
        (
            "turn",
            &|| state().current_turn_id = Some("turn".into()),
            &|| state().current_turn_id = None,
        ),
        (
            "child",
            &|| drop(state().agent_task_ids.insert("child".into(), "task".into())),
            &|| state().agent_task_ids.clear(),
        ),
        (
            "command left running",
            &|| assert!(state().live_terminals.insert("item".into())),
            &|| state().live_terminals.clear(),
        ),
        (
            "child past the turn",
            &|| assert!(state().busy_children.insert("thread".into())),
            &|| state().busy_children.clear(),
        ),
        (
            "native compaction",
            &|| {
                let request = NativeCompactionRequest {
                    id: "compact".into(),
                    session_generation: session.id.clone(),
                    origin: CompactionOrigin::Idle,
                    command_uuid: "command".into(),
                };
                drop(maintenance.begin(request).unwrap());
            },
            &|| maintenance.finish(false),
        ),
        (
            "background work",
            &|| {
                let seed = TaskSeed {
                    id: "task".into(),
                    kind: BackgroundWorkKind::Bash,
                    tool_name: BackgroundTaskToolName::Bash,
                    tool_use_id: "tool".into(),
                    command: "".into(),
                    description: "".into(),
                    workflow_name: None,
                };
                tracker.start("chat", seed, "/tmp/test-only-output".into());
            },
            &|| tracker.end_all_running("chat"),
        ),
        (
            "ephemeral thread, which cannot be resumed",
            &|| session.config.lock_recover().no_persistence = true,
            &|| session.config.lock_recover().no_persistence = false,
        ),
    ];
    for (name, begin, end) in cases {
        assert!(!session.blocks_idle_offload(), "before: {name}");
        begin();
        assert!(session.blocks_idle_offload(), "{name}");
        end();
        assert!(!session.blocks_idle_offload(), "after: {name}");
    }
    assert_eq!(sink.cancelled.lock_recover().len(), 1);
}

#[test]
fn a_command_from_before_a_restart_is_not_the_sessions_work() {
    let session = session();
    let tracker = session.state.lock_recover().background_tasks.clone();
    let recovered = json!({
        "id": "b-1", "kind": "bash", "toolName": "Bash", "toolUseId": "tu-1",
        "command": "pnpm dev", "description": "dev server", "startedAt": 1000,
        "status": "running", "recovered": true,
    });
    let chat = session.state.lock_recover().mainframe_chat_id.clone();
    let tracker = tracker.unwrap();
    tracker.adopt(&chat, serde_json::from_value(recovered).unwrap());
    assert_eq!(tracker.list_live(&chat).len(), 1);

    assert!(!session.blocks_idle_offload());
    session.state.lock_recover().current_turn_id = Some("turn".into());
    session.last_activity_ms.store(0, Ordering::SeqCst);
    assert!(session.silent_for(600_000, 600_000));
}

#[test]
fn idle_close_loses_to_reader_work_after_the_initial_check() {
    let session = session();
    let handlers = handlers(&session);
    session.last_activity_ms.store(42, Ordering::SeqCst);
    let intake = session.idle_intake.lock_recover().clone();
    let entered = intake.enter().unwrap();
    assert!(
        !session.try_reserve_idle_close(43),
        "a reader that has not stamped activity still wins"
    );
    drop(entered);

    (handlers.on_notification)("item/started".into(), Value::Null);
    assert!(
        !session.try_reserve_idle_close(43),
        "reader work after the check wins"
    );

    session.last_activity_ms.store(42, Ordering::SeqCst);
    assert!(session.try_reserve_idle_close(43));
    request_approval(&handlers);
    assert_eq!(session.last_activity_at(), Some(42));
    assert!(
        !session.blocks_idle_offload(),
        "a reader arriving after reservation cannot register an approval"
    );
}
