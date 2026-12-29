//! The sink handler drives the chat-surface
//! observer through the turn lifecycle the legacy `DaemonEvent` stream cannot
//! express — turn accepted/started/finished with stop reason, gate
//! raised/resolved, retry, compaction, usage, and a display revision carrying
//! the same snapshot the legacy emitter computed.

use super::tests::Harness;
use super::*;
use crate::chat_surface::{ChatSurface, ChatSurfaceEvent, TurnStopReason};
use crate::test_support::test_chat;
use mainframe_types::adapter::{ContextUsage, ControlRequest, MessageUsage, SessionResult};

#[derive(Default)]
struct RecordingSurface {
    events: Mutex<Vec<ChatSurfaceEvent>>,
}

impl RecordingSurface {
    fn arc() -> Arc<Self> {
        Arc::new(Self::default())
    }
    fn events(&self) -> Vec<ChatSurfaceEvent> {
        self.events.lock_recover().clone()
    }
}

impl ChatSurface for RecordingSurface {
    fn on_chat_surface_event(&self, event: ChatSurfaceEvent) {
        self.events.lock_recover().push(event);
    }
}

fn sink_with_surface(process_state: ProcessState) -> (Arc<dyn SessionSink>, Arc<RecordingSurface>) {
    let (h, surface) = harness_with_surface(process_state);
    (h.sink("chat-surface"), surface)
}

fn harness_with_surface(process_state: ProcessState) -> (Harness, Arc<RecordingSurface>) {
    let mut chat = test_chat("chat-surface");
    chat.process_state = Some(Some(process_state));
    let h = Harness::new(Arc::new(Mutex::new(ActiveChat::new(chat, None))));
    let surface = RecordingSurface::arc();
    h.handler.set_chat_surface(surface.clone());
    (h, surface)
}

fn result(is_error: Option<bool>, subtype: Option<&str>) -> SessionResult {
    SessionResult {
        cut_off: None,
        total_cost_usd: Some(0.0),
        usage: Some(MessageUsage {
            input_tokens: Some(0),
            output_tokens: Some(0),
            cache_creation_input_tokens: None,
            cache_read_input_tokens: None,
        }),
        context_tokens: None,
        subtype: subtype.map(str::to_string),
        result: None,
        is_error,
    }
}

#[test]
fn on_result_notifies_turn_finished_completed() {
    let (sink, surface) = sink_with_surface(ProcessState::Working);
    sink.on_result(result(None, None));

    assert!(surface.events().iter().any(|e| matches!(
        e,
        ChatSurfaceEvent::TurnFinished {
            stop_reason: TurnStopReason::Completed,
            ..
        }
    )));
}

#[test]
fn on_result_notifies_turn_finished_error_for_error_during_execution() {
    let (sink, surface) = sink_with_surface(ProcessState::Working);
    sink.on_result(result(Some(true), Some("error_during_execution")));

    assert!(surface.events().iter().any(|e| matches!(
        e,
        ChatSurfaceEvent::TurnFinished {
            stop_reason: TurnStopReason::Error,
            ..
        }
    )));
}

#[test]
fn on_exit_while_working_notifies_turn_finished_error_adapter_death_mid_turn() {
    let (sink, surface) = sink_with_surface(ProcessState::Working);
    sink.on_exit(Some(1));

    assert!(surface.events().iter().any(|e| matches!(
        e,
        ChatSurfaceEvent::TurnFinished {
            stop_reason: TurnStopReason::Error,
            ..
        }
    )));
}

#[test]
fn force_stopped_process_exit_cancels_the_turn() {
    let (h, surface) = harness_with_surface(ProcessState::Working);
    let sink = h.sink("chat-surface");
    sink.on_force_stopping();
    sink.on_exit(None);

    assert!(surface.events().iter().any(|event| matches!(
        event,
        ChatSurfaceEvent::TurnFinished {
            stop_reason: TurnStopReason::Cancelled,
            ..
        }
    )));
}

#[test]
fn claude_exit_while_working_after_interrupt_reports_error() {
    let (h, surface) = harness_with_surface(ProcessState::Working);
    h.permissions()
        .lock_recover()
        .mark_interrupted("chat-surface");
    h.sink("chat-surface").on_exit(None);

    assert!(surface.events().iter().any(|event| matches!(
        event,
        ChatSurfaceEvent::TurnFinished {
            stop_reason: TurnStopReason::Error,
            ..
        }
    )));
}

#[test]
fn on_exit_while_idle_does_not_notify_turn_finished() {
    let (sink, surface) = sink_with_surface(ProcessState::Idle);
    sink.on_exit(Some(0));

    assert!(
        !surface
            .events()
            .iter()
            .any(|e| matches!(e, ChatSurfaceEvent::TurnFinished { .. }))
    );
}

#[test]
fn on_permission_notifies_gate_raised_then_cancel_notifies_gate_resolved() {
    let (sink, surface) = sink_with_surface(ProcessState::Idle);
    let request = ControlRequest {
        request_id: "req_1".to_string(),
        tool_name: "Bash".to_string(),
        tool_use_id: "toolu_1".to_string(),
        input: HashMap::new(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    };
    sink.on_permission(request.clone());
    sink.on_permission_cancelled("req_1");

    let events = surface.events();
    assert!(events.iter().any(
        |e| matches!(e, ChatSurfaceEvent::GateRaised { request: r, .. } if r.request_id == "req_1")
    ));
    assert!(events.iter().any(
        |e| matches!(e, ChatSurfaceEvent::GateResolved { request_id, .. } if request_id == "req_1")
    ));
}

#[test]
fn on_compact_notifies_compaction() {
    let (sink, surface) = sink_with_surface(ProcessState::Idle);
    sink.on_compact(Some("entry-uuid-1"));

    assert!(
        surface
            .events()
            .iter()
            .any(|e| matches!(e, ChatSurfaceEvent::Compaction { .. }))
    );
}

#[test]
fn a_notice_reaches_the_surface_unless_its_title_is_blank() {
    use mainframe_types::acp::update::{Notice, NoticeSeverity};
    let (sink, surface) = sink_with_surface(ProcessState::Idle);
    let notice = Notice::new(NoticeSeverity::Warning, "Two config files");
    sink.on_notice(Notice::new(NoticeSeverity::Info, "  "));
    sink.on_notice(notice.clone());
    let notices = surface.events().into_iter().filter_map(|e| match e {
        ChatSurfaceEvent::Notice { notice, .. } => Some(notice),
        _ => None,
    });
    assert_eq!(notices.collect::<Vec<_>>(), [notice]);
}

#[test]
fn on_context_usage_notifies_usage() {
    let (sink, surface) = sink_with_surface(ProcessState::Idle);
    sink.on_context_usage(ContextUsage {
        percentage: 42.0,
        total_tokens: 4200,
        max_tokens: 10000,
        ..Default::default()
    });

    assert!(
        surface.events().iter().any(
            |e| matches!(e, ChatSurfaceEvent::Usage { usage, .. } if usage.total_tokens == 4200)
        )
    );
}

#[test]
fn on_api_retry_notifies_retry() {
    let (sink, surface) = sink_with_surface(ProcessState::Working);
    sink.on_api_retry(2, Some("overloaded_error".to_string()));

    assert!(surface.events().iter().any(|e| matches!(
        e,
        ChatSurfaceEvent::Retry { attempt: 2, reason: Some(r), .. } if r == "overloaded_error"
    )));
}

/// The breakdown stays in the chat's cell for the card to fetch; the usage
/// frame every subscriber gets carries totals only, and the next report
/// without a breakdown clears it.
#[test]
fn a_context_breakdown_is_kept_on_the_cell_and_off_the_usage_frame() {
    use mainframe_types::adapter::{ContextBreakdown, ContextCategory, ContextCategoryKind};
    let (h, surface) = harness_with_surface(ProcessState::Idle);
    let sink = h.sink("chat-surface");
    let messages = ContextCategory {
        id: "messages".into(),
        label: "Messages".into(),
        tokens: 4200,
        kind: ContextCategoryKind::Used,
    };
    sink.on_context_usage(ContextUsage {
        percentage: 42.0,
        total_tokens: 4200,
        max_tokens: 10000,
        breakdown: Some(vec![messages.clone()]),
        auto_compact_tokens: Some(9000),
    });
    let kept = || {
        h.shared
            .active("chat-surface")
            .unwrap()
            .lock_recover()
            .context_breakdown
            .clone()
    };
    assert_eq!(
        kept(),
        Some(ContextBreakdown {
            total_tokens: 4200,
            max_tokens: 10000,
            categories: vec![messages],
            auto_compact_tokens: Some(9000),
        })
    );
    assert!(surface.events().iter().any(|e| matches!(
        e,
        ChatSurfaceEvent::Usage { usage, .. } if usage.total_tokens == 4200 && usage.breakdown.is_none()
    )));

    sink.on_context_usage(ContextUsage {
        percentage: 50.0,
        total_tokens: 5000,
        max_tokens: 10000,
        ..Default::default()
    });
    assert_eq!(kept(), None);
}

#[path = "chat_surface_stop_hook_tests.rs"]
mod stop_hook;

#[path = "result_gate_tests.rs"]
mod result_gate_tests;

#[path = "claude_compaction_tests.rs"]
mod claude_compaction;
