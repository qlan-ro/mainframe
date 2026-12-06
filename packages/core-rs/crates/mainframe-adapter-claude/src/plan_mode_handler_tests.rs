use super::*;
use std::sync::Mutex;

#[derive(Default)]
struct Recorded {
    updates: Vec<PlanChatUpdate>,
    chat_updated: usize,
    events: Vec<DaemonEvent>,
    set_permission_mode: Vec<ExecutionMode>,
    responded: Vec<ControlResponse>,
    kills: usize,
    cleared_active: usize,
    shifts: usize,
    cleared_messages: usize,
    cleared_display: usize,
    transcript_cleared: usize,
    started: usize,
    sent: Vec<String>,
}

struct MockCtx {
    has_session: bool,
    reject_mode: bool,
    rec: Mutex<Recorded>,
}

impl MockCtx {
    fn new(has_session: bool) -> Self {
        Self {
            has_session,
            reject_mode: false,
            rec: Mutex::new(Recorded::default()),
        }
    }
    fn rec(&self) -> std::sync::MutexGuard<'_, Recorded> {
        self.rec.lock().unwrap()
    }
}

impl PlanActionContext for MockCtx {
    fn chat_id(&self) -> String {
        "c1".to_string()
    }
    fn update_chat(&self, patch: PlanChatUpdate) -> Result<(), AdapterError> {
        self.rec().updates.push(patch);
        self.rec().chat_updated += 1;
        Ok(())
    }
    fn emit_event(&self, event: DaemonEvent) {
        self.rec().events.push(event);
    }
    fn session_is_spawned(&self) -> bool {
        self.has_session
    }
    fn session_set_permission_mode(
        &self,
        mode: ExecutionMode,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.rec().set_permission_mode.push(mode);
        if self.reject_mode {
            return Box::pin(async { Err(AdapterError::StdinFull("c1".into())) });
        }
        Box::pin(async { Ok(()) })
    }
    fn session_respond_to_permission(
        &self,
        response: ControlResponse,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.rec().responded.push(response);
        Box::pin(async { Ok(()) })
    }
    fn session_kill(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.rec().kills += 1;
        Box::pin(async { Ok(()) })
    }
    fn clear_active_session(&self) {
        self.rec().cleared_active += 1;
    }
    fn permissions_shift(&self) {
        self.rec().shifts += 1;
    }
    fn recover_latest_plan_file(&self) -> Option<String> {
        None
    }
    fn add_plan_file(&self, _path: String) -> bool {
        false
    }
    fn clear_messages(&self) {
        self.rec().cleared_messages += 1;
    }
    fn clear_display_state(&self) {
        self.rec().cleared_display += 1;
    }
    fn notify_transcript_cleared(&self) {
        self.rec().transcript_cleared += 1;
    }
    fn start_chat(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.rec().started += 1;
        Box::pin(async { Ok(()) })
    }
    fn send_message(&self, content: String) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.rec().sent.push(content);
        Box::pin(async { Ok(()) })
    }
}

fn base_response() -> ControlResponse {
    ControlResponse {
        request_id: "r1".to_string(),
        tool_use_id: "t1".to_string(),
        tool_name: Some("ExitPlanMode".to_string()),
        behavior: ControlBehavior::Allow,
        updated_input: None,
        question_answers: None,
        updated_permissions: None,
        message: None,
        execution_mode: Some(ExecutionMode::AcceptEdits),
        clear_context: None,
        scope: None,
    }
}

#[tokio::test]
async fn on_approve_clears_plan_mode_and_calls_set_permission_mode_with_base_mode() {
    let ctx = MockCtx::new(true);
    let handler = ClaudePlanModeHandler;
    handler.on_approve(base_response(), &ctx).await.unwrap();

    let rec = ctx.rec();
    assert_eq!(
        rec.updates,
        vec![PlanChatUpdate {
            plan_mode: Some(false),
            permission_mode: Some(ExecutionMode::AcceptEdits),
            clear_vendor_session_id: false,
        }]
    );
    assert_eq!(rec.set_permission_mode, vec![ExecutionMode::AcceptEdits]);
    assert_eq!(rec.chat_updated, 1);
}

#[tokio::test]
async fn on_approve_with_auto_sets_auto_base_mode() {
    let ctx = MockCtx::new(true);
    let handler = ClaudePlanModeHandler;
    let mut resp = base_response();
    resp.execution_mode = Some(ExecutionMode::Auto);
    handler.on_approve(resp, &ctx).await.unwrap();

    let rec = ctx.rec();
    assert_eq!(rec.set_permission_mode, vec![ExecutionMode::Auto]);
    assert_eq!(
        rec.updates,
        vec![PlanChatUpdate {
            plan_mode: Some(false),
            permission_mode: Some(ExecutionMode::Auto),
            clear_vendor_session_id: false,
        }]
    );
}

#[tokio::test]
async fn on_reject_forwards_the_deny_response_to_respond_to_permission() {
    let ctx = MockCtx::new(true);
    let handler = ClaudePlanModeHandler;
    let mut deny = base_response();
    deny.behavior = ControlBehavior::Deny;
    deny.message = Some("needs more work".to_string());
    handler.on_reject(deny.clone(), &ctx).await.unwrap();
    assert_eq!(ctx.rec().responded, vec![deny]);
}

#[tokio::test]
async fn on_approve_and_clear_context_kills_resets_clears_and_starts() {
    let ctx = MockCtx::new(true);
    let handler = ClaudePlanModeHandler;
    handler
        .on_approve_and_clear_context(base_response(), &ctx)
        .await
        .unwrap();

    let rec = ctx.rec();
    assert_eq!(rec.kills, 1);
    assert!(rec.updates.iter().any(|u| {
        u.clear_vendor_session_id
            && u.plan_mode == Some(false)
            && u.permission_mode == Some(ExecutionMode::AcceptEdits)
    }));
    assert_eq!(rec.transcript_cleared, 1);
    assert_eq!(rec.started, 1);
    assert_eq!(rec.cleared_messages, 1);
    assert_eq!(rec.cleared_display, 1);
}

#[tokio::test]
async fn on_approve_and_clear_context_sends_follow_up_when_plan_present() {
    let ctx = MockCtx::new(true);
    let handler = ClaudePlanModeHandler;
    let mut resp = base_response();
    let mut input = std::collections::HashMap::new();
    input.insert(
        "plan".to_string(),
        serde_json::Value::String("Step 1: do the thing.".to_string()),
    );
    resp.updated_input = Some(input);
    handler
        .on_approve_and_clear_context(resp, &ctx)
        .await
        .unwrap();

    assert!(
        ctx.rec()
            .sent
            .iter()
            .any(|s| s.contains("Step 1: do the thing."))
    );
}

#[tokio::test]
async fn on_approve_and_clear_context_works_when_session_null() {
    let ctx = MockCtx::new(false);
    let handler = ClaudePlanModeHandler;
    handler
        .on_approve_and_clear_context(base_response(), &ctx)
        .await
        .unwrap();

    let rec = ctx.rec();
    assert_eq!(rec.shifts, 1);
    assert_eq!(rec.started, 1);
    assert_eq!(rec.kills, 0);
}

#[path = "plan_mode_handler_tests_delivery.rs"]
mod delivery_tests;
