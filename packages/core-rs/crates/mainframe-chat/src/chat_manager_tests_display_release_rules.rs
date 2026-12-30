//! The idle display release's skip rules (a chat that is busy, waiting, queued,
//! delegating, running background work or viewed keeps its display state) and
//! its idle clock.

use super::*;

#[tokio::test]
async fn a_working_chat_or_a_running_turn_keeps_its_display() {
    let working = fixture_with(60 * MINUTE, false, |chat| {
        chat.process_state = Some(Some(ProcessState::Working));
    });
    scan(&working.mgr).await;
    assert!(projected(&working.mgr), "working");

    let turn = fixture();
    turn.mgr
        .shared
        .active("c1")
        .unwrap()
        .lock()
        .unwrap()
        .running_since_ms = Some(now_ms());
    scan(&turn.mgr).await;
    assert!(projected(&turn.mgr), "a turn is running");

    let accepted = fixture();
    accepted
        .mgr
        .shared
        .active("c1")
        .unwrap()
        .lock()
        .unwrap()
        .turn_started_at = Some(now_ms());
    scan(&accepted.mgr).await;
    assert!(projected(&accepted.mgr), "a prompt was accepted");
}

#[tokio::test]
async fn a_pending_permission_keeps_the_display() {
    let f = fixture();
    let sink = f.mgr.event_handler.build_sink("c1", None);
    sink.on_permission(mainframe_types::adapter::ControlRequest {
        request_id: "req_1".to_string(),
        tool_name: "Bash".to_string(),
        tool_use_id: "toolu_1".to_string(),
        input: HashMap::new(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    });

    scan(&f.mgr).await;

    assert!(projected(&f.mgr));
}

#[tokio::test]
async fn a_queued_message_keeps_the_display() {
    let f = fixture();
    f.mgr
        .shared
        .queued_refs
        .lock()
        .unwrap()
        .push(QueuedMessageRef {
            attempt: None,
            delivery: None,
            pause_reason: None,
            held_by_work: None,
            message_id: "q1".to_string(),
            chat_id: "c1".to_string(),
            uuid: "u1".to_string(),
            content: "later".to_string(),
            attachment_ids: None,
            timestamp: mainframe_types::time::now_iso8601(),
            steered: None,
        });

    scan(&f.mgr).await;

    assert!(projected(&f.mgr));
}

#[tokio::test]
async fn delegated_work_or_an_agent_outbox_keeps_the_display() {
    let delegating = fixture_with(60 * MINUTE, false, |chat| {
        chat.orchestration.has_running_delegated_task = true;
    });
    scan(&delegating.mgr).await;
    assert!(projected(&delegating.mgr), "a delegated task is running");

    let parent = fixture_with(60 * MINUTE, false, |chat| {
        chat.orchestration
            .active_child_ids
            .push("child".to_string());
    });
    scan(&parent.mgr).await;
    assert!(projected(&parent.mgr), "a child chat is active");

    let outbox = fixture();
    outbox
        .mgr
        .lifecycle
        .orchestration()
        .attach(Arc::new(Outbox));
    scan(&outbox.mgr).await;
    assert!(
        projected(&outbox.mgr),
        "an agent message waits in its outbox"
    );
}

/// Orchestration hooks whose chat has one agent message waiting.
struct Outbox;

impl crate::orchestration_hooks::OrchestrationHooks for Outbox {
    fn issue_credential<'a>(
        &'a self,
        _chat_id: &'a str,
        _session_id: &'a str,
    ) -> BoxFuture<'a, Option<mainframe_types::orchestration::OrchestrationMcpLaunch>> {
        Box::pin(async { None })
    }
    fn revoke_credential(&self, _chat_id: &str) {}
    fn on_chat_stopping<'a>(&'a self, _chat_id: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(async {})
    }
    fn agent_outbox(
        &self,
        _chat_id: &str,
    ) -> Vec<mainframe_types::orchestration::AgentOutboxEntry> {
        vec![mainframe_types::orchestration::AgentOutboxEntry {
            system_originated: false,
            delivery: None,
            entry_id: "ob1".into(),
            from_chat_id: "sender".into(),
            preview: "synthetic".into(),
        }]
    }
}

#[tokio::test]
async fn a_live_background_task_keeps_the_display() {
    use mainframe_types::background_task::*;
    let f = fixture();
    *f.deps.emitter.live_tasks.lock().unwrap() = vec![BackgroundTask {
        id: "task".into(),
        kind: BackgroundWorkKind::Bash,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: "tool".into(),
        command: "cmd".into(),
        description: "Running".into(),
        output_path: None,
        started_at: 1,
        ended_at: None,
        status: BackgroundTaskStatus::Running,
        last_output_line: None,
        summary: None,
        usage: None,
        recovered: None,
        foreground: false,
        workflow_name: None,
        run_id: None,
        port: None,
    }];

    scan(&f.mgr).await;

    assert!(projected(&f.mgr));

    f.deps.emitter.live_tasks.lock().unwrap()[0].recovered = Some(true);
    scan(&f.mgr).await;
    assert!(!projected(&f.mgr), "a command from before a restart");
}

#[tokio::test]
async fn a_viewed_chat_keeps_the_display() {
    let f = fixture();
    f.viewers.0.lock().unwrap().insert("c1".to_string());

    scan(&f.mgr).await;
    assert!(projected(&f.mgr), "the scan never selects it");

    releaser(&f.mgr).release("c1", now_ms() - 10 * MINUTE).await;
    assert!(projected(&f.mgr), "nor does the re-check release it");
}

#[tokio::test]
async fn a_chat_used_since_its_selection_keeps_the_display() {
    let f = fixture();
    f.mgr.lifecycle.touch("c1");

    releaser(&f.mgr).release("c1", now_ms() - 10 * MINUTE).await;

    assert!(projected(&f.mgr));
}

/// The release reads the chat's state, then asks who is viewing it. A view
/// that starts and ends between the two leaves no viewer and an old clock in
/// that state, so only the activity check at the release can see it.
#[tokio::test]
async fn a_view_that_falls_entirely_between_the_release_checks_keeps_the_display() {
    let f = fixture();
    let lifecycle = f.mgr.lifecycle.clone();
    f.viewers.at_check(0, move || lifecycle.touch("c1"));

    releaser(&f.mgr).release("c1", now_ms() - 10 * MINUTE).await;

    assert!(projected(&f.mgr));
    releaser(&f.mgr).release("c1", now_ms() + MINUTE).await;
    assert!(
        !projected(&f.mgr),
        "with no use since, the next pass releases it"
    );
}

#[tokio::test]
async fn a_cached_history_read_counts_as_use() {
    let f = fixture();

    f.mgr.get_messages("c1").await;
    assert!(f.mgr.last_used_at("c1").unwrap() > now_ms() - MINUTE);

    f.mgr.set_last_used_at_for_test("c1", 1);
    f.mgr.get_resume_snapshot("c1").await;
    assert!(
        f.mgr.last_used_at("c1").unwrap() > 1,
        "a resume answered from memory"
    );
}

#[tokio::test]
async fn the_idle_offload_drops_the_revision_log_under_its_claim() {
    let f = fixture_with(IDLE_THRESHOLD_MS + 5 * MINUTE, false, |_| {});
    assert!(f.surface.probe.set(f.mgr.lifecycle.clone()).is_ok());

    f.mgr.scan_idle_sessions().await;

    assert!(f.mgr.shared.active("c1").is_none(), "offloaded");
    assert_eq!(f.surface.released(), 1);
    assert_eq!(
        *f.surface.claim_free_at_notice.lock().unwrap(),
        [false],
        "a resume that follows sees the hub's decision"
    );
}
