use super::*;
use mainframe_adapter_claude::{events::handle_stdout, session::ClaudeSession};
use mainframe_types::adapter::SessionOptions;
use serde_json::{Value, json};

const CHAT: &str = "chat-surface";

fn stream(sink: Arc<dyn SessionSink>) -> impl Fn(Value) {
    let session = ClaudeSession::new(
        SessionOptions {
            project_path: "/fixture".into(),
            mainframe_chat_id: CHAT.into(),
            ..Default::default()
        },
        None,
        Arc::default(),
        Arc::default(),
        mainframe_runtime::ResolvedPath::from_value("/usr/bin:/bin"),
    );
    move |event| handle_stdout(&session, format!("{event}\n").as_bytes(), sink.as_ref())
}

/// Each phase with its compaction numbered by first appearance.
fn phases(surface: &RecordingSurface) -> Vec<String> {
    let mut ids = Vec::new();
    let mut number = move |id: String| {
        assert!(id.starts_with("cmp_"), "{id}");
        let n = ids.iter().position(|seen| *seen == id).unwrap_or(ids.len());
        if n == ids.len() {
            ids.push(id);
        }
        n
    };
    let phases = surface
        .events()
        .into_iter()
        .filter_map(|event| match event {
            ChatSurfaceEvent::Compaction { phase, .. } => Some(phase),
            _ => None,
        });
    phases
        .map(|phase| match phase {
            CompactionPhase::Started { id } => format!("started {}", number(id)),
            CompactionPhase::Completed { id: Some(id) } => format!("completed {}", number(id)),
            CompactionPhase::Completed { id: None } => "completed".to_string(),
            CompactionPhase::Ended { id, end } => format!("{end:?} {}", number(id)),
        })
        .collect()
}

fn start() -> Value {
    json!({"type":"system","subtype":"status","status":"compacting"})
}

fn reset() -> Value {
    json!({"type":"system","subtype":"status","status":null})
}

fn work() -> Value {
    json!({"type":"assistant","uuid":"work","message":{"content":[
        {"type":"tool_use","id":"read","name":"Read","input":{"file_path":"note.txt"}}
    ]}})
}

#[test]
fn claude_reset_clears_progress_before_work_resumes_without_a_boundary() {
    let (h, surface) = harness_with_surface(ProcessState::Working);
    let send = stream(h.sink(CHAT));
    send(start());
    send(reset());
    assert_eq!(phases(&surface), ["started 0"]);
    assert!(
        h.messages()
            .lock_recover()
            .get(CHAT)
            .is_none_or(Vec::is_empty)
    );
    send(work());
    assert_eq!(phases(&surface), ["started 0", "Failed 0"]);
    assert_eq!(h.messages().lock_recover().get(CHAT).unwrap()[0].id, "work");
}

#[test]
fn a_boundary_publishes_one_marker_before_the_tool_and_keeps_stopped_input() {
    for trigger in ["auto", "manual"] {
        let (h, surface) = harness_with_surface(ProcessState::Working);
        let send = stream(h.sink(CHAT));
        h.shared.queued_refs.lock_recover().push(serde_json::from_value(json!({
            "chatId": CHAT, "messageId":"held", "uuid":"prompt", "content":"later","timestamp":"t"
        })).unwrap());
        h.shared.pause_maintenance_queue(CHAT, "Stopped");
        send(start());
        send(reset());
        send(
            json!({"type":"system","subtype":"compact_boundary","uuid":"boundary",
            "compact_metadata":{"trigger":trigger,"post_tokens":757}}),
        );
        assert_eq!(phases(&surface), ["started 0", "completed 0"], "{trigger}");
        send(work());
        let cache = h.messages();
        let messages = cache.lock_recover();
        let rows = messages.get(CHAT).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].id, "boundary");
        let live_id = surface.events().into_iter().find_map(|event| match event {
            ChatSurfaceEvent::Compaction {
                phase: CompactionPhase::Started { id },
                ..
            } => Some(id),
            _ => None,
        });
        let metadata = rows[0].metadata.as_ref().unwrap();
        assert_eq!(metadata["compactionId"].as_str(), live_id.as_deref());
        assert!(matches!(
            rows[0].content.as_slice(),
            [MessageContent::Node(MessageContentNode::Compaction { .. })]
        ));
        assert_eq!(rows[1].id, "work");
        drop(messages);
        assert_eq!(
            h.shared.queued_for_chat(CHAT)[0].pause_reason.as_deref(),
            Some("Stopped")
        );
        check_next_usage(&h, &surface, send);
    }
}

fn check_next_usage(h: &Harness, surface: &RecordingSurface, send: impl Fn(Value)) {
    assert!(
        !surface
            .events()
            .iter()
            .any(|e| matches!(e, ChatSurfaceEvent::Usage { .. }))
    );
    send(
        json!({"type":"control_response","response":{"subtype":"success",
            "response":{"totalTokens":12000,"maxTokens":200000,"percentage":6.0}}}),
    );
    assert_eq!(
        h.shared
            .active(CHAT)
            .unwrap()
            .lock_recover()
            .chat
            .last_context_total_tokens,
        Some(12000)
    );
}

#[test]
fn a_second_compaction_ignores_permission_changes_and_child_status() {
    let (sink, surface) = sink_with_surface(ProcessState::Working);
    let send = stream(sink);
    send(start());
    send(json!({"type":"system","subtype":"compact_boundary","uuid":"first"}));
    send(reset());
    send(start());
    send(start());
    send(json!({"type":"system","subtype":"status","permissionMode":"plan","status":null}));
    send(json!({"type":"system","subtype":"status","parent_tool_use_id":"child","status":null}));
    send(json!({"type":"system","subtype":"status"}));
    send(json!({"type":"result","parent_tool_use_id":"child","is_error":true}));
    assert_eq!(phases(&surface), ["started 0", "completed 0", "started 1"]);
    send(reset());
    send(reset());
    send(work());
    assert_eq!(
        phases(&surface),
        ["started 0", "completed 0", "started 1", "Failed 1"]
    );
}

#[test]
fn terminal_results_retire_progress_even_if_the_reset_was_missing() {
    for reason in [
        TurnStopReason::Completed,
        TurnStopReason::Error,
        TurnStopReason::Cancelled,
    ] {
        let (h, surface) = harness_with_surface(ProcessState::Working);
        let send = stream(h.sink(CHAT));
        send(start());
        if reason == TurnStopReason::Cancelled {
            h.permissions().lock_recover().mark_interrupted(CHAT);
        }
        let failed = reason != TurnStopReason::Completed;
        let subtype = if failed {
            "error_during_execution"
        } else {
            "success"
        };
        send(json!({"type":"result","subtype":subtype,"is_error":failed}));
        let end = if reason == TurnStopReason::Cancelled {
            "Cancelled 0"
        } else {
            "Failed 0"
        };
        assert_eq!(phases(&surface), ["started 0", end], "{reason:?}");
        assert!(surface.events().iter().any(|e| matches!(
            e,
            ChatSurfaceEvent::TurnFinished { stop_reason, .. } if *stop_reason == reason
        )));
        send(reset());
        send(start());
        assert_eq!(
            phases(&surface),
            ["started 0", end, "started 1"],
            "{reason:?}"
        );
    }
}
