//! An answer naming a request the CLI already cancelled must never reach a
//! session or restart a chat (D4) — `was_cancelled` guards `respond_to_permission`
//! before it even looks for an active session.

use std::collections::HashMap;
use std::sync::OnceLock;

use mainframe_types::adapter::ControlBehavior;

use super::*;
use crate::chat_manager::construct::Collaborators;
use crate::permission_manager::{PermissionManager, Withdrawal};
use crate::test_support::{FakeDeps, FakeSession, test_chat};

/// A permission handler over the shared fake with "chat-1" stored but not
/// yet active, so an answer that starts the chat is visible as its cell.
struct Harness {
    deps: Arc<FakeDeps>,
    shared: Arc<ChatShared>,
    handler: ChatPermissionHandler,
}

impl Harness {
    fn new() -> Self {
        let deps = FakeDeps::with_chats(vec![test_chat("chat-1")]);
        deps.set_project_path("/tmp");
        deps.set_spawn_ok(true);
        deps.set_history(Vec::new());
        let shared = ChatShared::new(deps.clone());
        let collab = Collaborators::build(&shared, &Arc::new(OnceLock::new()));
        Self {
            deps,
            shared,
            handler: collab.permission_handler,
        }
    }

    /// Queue a request as the session sink does, raising it when it heads
    /// its lane.
    fn enqueue(&self, request_id: &str) {
        self.shared
            .permissions
            .lock_recover()
            .enqueue("chat-1", request(request_id));
        self.shared.raise_due("chat-1");
    }

    fn cancel(&self, request_id: &str) {
        self.shared
            .permissions
            .lock_recover()
            .cancel("chat-1", request_id);
        self.shared.raise_due("chat-1");
    }

    /// Whether the answer started the chat: `start_chat` loads it into the
    /// registry, so an answer that was dropped leaves no cell behind.
    fn chat_started(&self) -> bool {
        self.shared.active("chat-1").is_some()
    }
}

fn request(request_id: &str) -> ControlRequest {
    ControlRequest {
        request_id: request_id.to_string(),
        tool_name: "Bash".to_string(),
        tool_use_id: format!("tu-{request_id}"),
        input: HashMap::new(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

fn allow(request_id: &str) -> ControlResponse {
    ControlResponse {
        request_id: request_id.to_string(),
        tool_use_id: format!("tu-{request_id}"),
        tool_name: None,
        behavior: ControlBehavior::Allow,
        updated_input: None,
        question_answers: None,
        updated_permissions: None,
        message: None,
        execution_mode: None,
        clear_context: None,
        scope: None,
    }
}

#[tokio::test]
async fn only_an_answer_to_a_live_request_starts_the_chat() {
    for (case, cancelled, cleared, pending) in [
        ("cancelled", true, false, Some(request("r2"))),
        ("cancelled, then cleared", true, true, None),
        ("live", false, false, None),
    ] {
        let h = Harness::new();
        h.enqueue("r1");
        h.enqueue("r2");
        if cancelled {
            h.cancel("r1");
        }
        if cleared {
            h.shared.permissions.lock_recover().clear("chat-1");
        }

        let result = h.handler.respond_to_permission("chat-1", allow("r1")).await;

        assert!(result.is_ok(), "{case}");
        assert_eq!(h.chat_started(), !cancelled, "{case}");
        let left = h.handler.get_pending_permission("chat-1").await;
        assert_eq!(left, pending, "{case}");
    }
}

/// A Stop takes the requests before it interrupts the CLI. An answer in that
/// window is refused, so the client keeps its gate, and the Stop's outcome
/// decides whether the next answer counts.
#[tokio::test]
async fn a_stop_in_flight_refuses_an_answer_and_its_outcome_decides_the_next() {
    type Outcome = fn(&mut PermissionManager, Withdrawal);
    let worked: Outcome = |perms, taken| {
        perms.settle("chat-1", taken);
    };
    let failed: Outcome = |perms, taken| {
        perms.restore("chat-1", taken);
    };
    let failed_after_a_cli_cancel: Outcome = |perms, taken| {
        perms.cancel("chat-1", "r1");
        perms.restore("chat-1", taken);
    };
    for (case, outcome, counts) in [
        ("the stop works", worked, false),
        ("the stop fails", failed, true),
        (
            "the CLI cancels during a failed stop",
            failed_after_a_cli_cancel,
            false,
        ),
    ] {
        let h = Harness::new();
        h.enqueue("r1");
        let taken = h
            .shared
            .permissions
            .lock_recover()
            .withdraw("chat-1", |_| true);

        let early = h.handler.respond_to_permission("chat-1", allow("r1")).await;
        assert!(matches!(early, Err(PermissionError::Stopping(_))), "{case}");
        assert!(!h.chat_started(), "{case}");

        outcome(&mut h.shared.permissions.lock_recover(), taken);
        let late = h.handler.respond_to_permission("chat-1", allow("r1")).await;
        assert!(late.is_ok(), "{case}");
        assert_eq!(h.chat_started(), counts, "{case}");
    }
}

#[tokio::test]
async fn failed_restart_rejects_recovered_permission_answer() {
    let h = Harness::new();
    h.deps.set_session_to_return(Arc::new(FakeSession {
        spawn_errno: Some(24),
        ..FakeSession::default()
    }));
    h.enqueue("r1");
    let result = h.handler.respond_to_permission("chat-1", allow("r1")).await;
    assert!(matches!(result, Err(PermissionError::Restart(_))));
}

/// Pins the interleaving from #284's review: queue [r1, r2, r3]; the client
/// answers r1; while `session.respond_to_permission` is in flight, a
/// `control_cancel_request(r1)` lands and removes r1. The answer must take
/// nothing else: r2, now first, is shown once and r3 still waits behind it.
#[tokio::test]
async fn a_cancel_landing_mid_response_shows_the_next_request_once() {
    let h = Harness::new();
    h.enqueue("r1");
    h.enqueue("r2");
    h.enqueue("r3");
    let permissions = h.shared.permissions.clone();

    let cancel_permissions = permissions.clone();
    let session = Arc::new(FakeSession {
        spawned: true,
        on_respond_to_permission: Some(Arc::new(move || {
            cancel_permissions.lock().unwrap().cancel("chat-1", "r1");
        })),
        ..FakeSession::default()
    });
    let cell = Arc::new(Mutex::new(ActiveChat::new(
        test_chat("chat-1"),
        Some(session),
    )));
    h.shared.active_chats.insert("chat-1".to_string(), cell);
    let surface = Arc::new(GateCapture::default());
    h.handler.event_handler.set_chat_surface(surface.clone());

    let result = h.handler.respond_to_permission("chat-1", allow("r1")).await;

    assert!(result.is_ok());
    let permissions = permissions.lock().unwrap();
    assert_eq!(
        permissions.pending("chat-1"),
        [request("r2"), request("r3")]
    );
    assert_eq!(permissions.raised("chat-1"), [request("r2")]);
    assert_eq!(*surface.0.lock().unwrap(), ["r2"]);
}

/// Captures `GateRaised` request ids off the chat-surface seam — the only
/// place a promotion is announced now that the legacy `permission.requested`
/// frame is retired.
#[derive(Default)]
struct GateCapture(Mutex<Vec<String>>);

impl crate::chat_surface::ChatSurface for GateCapture {
    fn on_chat_surface_event(&self, event: crate::chat_surface::ChatSurfaceEvent) {
        if let crate::chat_surface::ChatSurfaceEvent::GateRaised { request, .. } = event {
            self.0.lock_recover().push(request.request_id);
        }
    }
}

/// Another client's answer is on its way to the CLI: this one is not used, and
/// its sender must hear so rather than believe it was.
#[tokio::test]
async fn an_answer_behind_one_in_flight_is_refused() {
    let h = Harness::new();
    h.enqueue("r1");
    let in_flight = h.handler.answers.get("chat-1/r1");
    let _guard = in_flight.lock().await;

    assert!(
        h.handler
            .respond_to_permission("chat-1", allow("r1"))
            .await
            .is_err()
    );
    assert!(!h.chat_started());
    assert!(h.handler.has_pending("chat-1"));
}
