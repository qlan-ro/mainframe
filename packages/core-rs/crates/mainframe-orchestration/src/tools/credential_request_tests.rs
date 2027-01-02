use std::sync::{Arc, Mutex};

use mainframe_types::credential::CredentialAccess;
use mainframe_types::sync::LockExt as _;

use super::*;
use crate::errors::PortError;
use crate::input::golden::{fixture_keys, schema_properties};
use crate::ports::{ApprovalRequest, BoxFuture, CredentialUse, UsableCredential};
use crate::test_support::{FakeDrafts, FakePort, FakePreviews, call_ctx, chat_view, service_parts};
use crate::tools::Tool;

/// A store whose user approves or declines when a test says so.
#[derive(Clone, Default)]
struct FakeStore(Arc<Mutex<State>>);

type OnAsk = Box<dyn Fn(&mut State) + Send>;

#[derive(Default)]
struct State {
    /// Runs at the ask of this number.
    on_ask: Option<(usize, OnAsk)>,
    approved: bool,
    end: Option<Approval>,
    env_keys: Vec<(String, String)>,
    asked: usize,
    sent: Vec<(String, CredentialCall)>,
}

impl CredentialUse for FakeStore {
    fn list(&self, _: &str) -> BoxFuture<'_, Result<Vec<UsableCredential>, PortError>> {
        Box::pin(async {
            Ok(vec![UsableCredential {
                name: "Staging API".into(),
                hosts: vec!["api.example.com".into()],
                access: CredentialAccess::ReadWrite,
                approved: None,
            }])
        })
    }

    fn send(&self, chat: &str, call: CredentialCall) -> BoxFuture<'_, Result<Sent, PortError>> {
        let mut state = self.0.lock_recover();
        let sent = if state.approved {
            state.sent.push((chat.into(), call));
            Sent::Answer(CredentialAnswer {
                http_status: 200,
                body: Some("ok".into()),
                ..Default::default()
            })
        } else {
            Sent::NeedsApproval
        };
        Box::pin(async { Ok(sent) })
    }

    fn ask(
        &self,
        _: &str,
        _: &CredentialCall,
        _: Option<&str>,
    ) -> BoxFuture<'_, Result<ApprovalRequest, PortError>> {
        let mut state = self.0.lock_recover();
        let asked = state.asked;
        state.asked += 1;
        if let Some((_, run)) = state.on_ask.take_if(|(at, _)| *at == asked + 1) {
            run(&mut state);
        }
        let approval = state.end.unwrap_or(Approval::Waiting);
        let id = "request".into();
        Box::pin(async move { Ok(ApprovalRequest { id, approval }) })
    }

    fn stopped_waiting(&self, _: &str) {}

    fn ask_env_key(&self, chat: &str, name: &str) -> BoxFuture<'_, Result<(), PortError>> {
        self.0
            .lock_recover()
            .env_keys
            .push((chat.into(), name.into()));
        Box::pin(async { Ok(()) })
    }
}

fn setup() -> (Arc<OrchestrationService>, CallCtx, FakePort, FakeStore) {
    let (port, store) = (FakePort::new(), FakeStore::default());
    let mut caller = chat_view("caller");
    caller.working = true;
    port.put(caller);
    let svc = service_parts(
        port.clone(),
        Default::default(),
        FakePreviews::default(),
        FakeDrafts::default(),
    );
    let svc = Arc::new(svc.with_stored_credentials(Arc::new(store.clone())));
    let ctx = call_ctx(&svc, "caller");
    (svc, ctx, port, store)
}

fn get(timeout_ms: u64) -> Value {
    json!({
        "credential": "Staging API",
        "url": "https://api.example.com/v1",
        "timeoutMs": timeout_ms,
    })
}

#[test]
fn schema_matches_the_input_struct() {
    let accept = json!({
        "credential": "Staging API",
        "url": "https://api.example.com/v1",
        "method": "POST",
        "headers": { "Content-Type": "application/json" },
        "body": "{}",
        "auth": { "type": "header", "name": "X-Api-Key", "prefix": "Token " },
        "timeoutMs": 1000,
    });
    assert_eq!(
        schema_properties(&definition().input_schema),
        fixture_keys(&accept)
    );
    assert!(parse_args::<Input>(accept.clone()).is_ok());
    for (name, change) in [
        ("another method", json!({ "method": "TRACE" })),
        ("lower case", json!({ "method": "get", "body": null })),
        ("a body on a read", json!({ "method": "GET" })),
        ("no url", json!({ "url": "" })),
        (
            "an unknown scheme",
            json!({ "auth": { "type": "query", "name": "key" } }),
        ),
        (
            "a header without a name",
            json!({ "auth": { "type": "header" } }),
        ),
        ("another chat", json!({ "chatId": "other" })),
        ("a bot", json!({ "botId": "finch" })),
    ] {
        let mut args = accept.clone();
        let change = change.as_object().unwrap().clone();
        args.as_object_mut().unwrap().extend(change);
        assert!(parse_args::<Input>(args).is_err(), "{name}");
    }
}

#[tokio::test]
async fn an_approved_call_answers_at_once_and_belongs_to_the_calling_chat() {
    let (svc, ctx, _port, store) = setup();
    store.0.lock_recover().approved = true;
    let out = run(&svc, &ctx, get(1000)).await.unwrap();
    assert_eq!(out["status"], "answered");
    assert_eq!(out["httpStatus"], 200);
    assert_eq!(out["body"], "ok");
    let state = store.0.lock_recover();
    assert_eq!(state.asked, 0);
    assert_eq!(state.sent[0].0, "caller");
    assert_eq!(state.sent[0].1.method, "GET");
}

#[tokio::test(start_paused = true)]
async fn a_call_is_sent_once_the_user_approved_it() {
    let (svc, ctx, _port, store) = setup();
    let start = Instant::now();
    let approve: OnAsk = Box::new(|state| {
        assert!(state.sent.is_empty());
        (state.approved, state.end) = (true, Some(Approval::Approved));
    });
    store.0.lock_recover().on_ask = Some((6, approve));
    let out = run(&svc, &ctx, get(600_000)).await.unwrap();
    assert_eq!(out["status"], "answered");
    assert_eq!(start.elapsed(), Duration::from_secs(5));
    assert_eq!(store.0.lock_recover().sent.len(), 1);
}

#[tokio::test(start_paused = true)]
async fn an_unanswered_call_returns_early_and_says_how_to_go_on() {
    let (svc, ctx, _port, store) = setup();
    let start = Instant::now();
    let first = run(&svc, &ctx, get(30_000)).await.unwrap();
    assert_eq!(first["status"], "waiting_for_approval");
    assert_eq!(first["stillWaiting"], true);
    assert_eq!(first["remainingMs"], 10_000);
    assert_eq!(start.elapsed(), Duration::from_millis(MAX_APPROVAL_WAIT_MS));
    let last = run(&svc, &ctx, get(10_000)).await.unwrap();
    assert_eq!(last["stillWaiting"], false);
    assert_eq!(last["waitTimedOut"], true);
    assert_eq!(start.elapsed(), Duration::from_secs(30));
    assert!(store.0.lock_recover().sent.is_empty());
}

#[tokio::test(start_paused = true)]
async fn a_declined_call_and_a_stopped_turn_send_nothing() {
    let (svc, ctx, _port, store) = setup();
    store.0.lock_recover().end = Some(Approval::Declined);
    let err = run(&svc, &ctx, get(60_000)).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::CredentialRefused);
    assert!(err.message.contains("declined"), "{}", err.message);

    let turn = ctx.abandoned.clone();
    let stop: OnAsk = Box::new(move |state| {
        state.approved = true;
        turn.cancel();
    });
    {
        let mut state = store.0.lock_recover();
        (state.end, state.on_ask) = (None, Some((3, stop)));
    }
    let err = run(&svc, &ctx, get(60_000)).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::CallerNotActive);
    assert!(store.0.lock_recover().sent.is_empty());
}

/// Another approval can cover the call at the moment its own request ends.
#[tokio::test]
async fn a_request_that_ended_sends_nothing_and_says_why() {
    use ErrorCode::{ApprovalExpired, CredentialRefused};
    for (end, code, says) in [
        (Approval::Declined, CredentialRefused, "declined this"),
        (Approval::Withdrawn, CredentialRefused, "ended before"),
        (Approval::Expired, ApprovalExpired, "did not decline"),
    ] {
        let (svc, ctx, _port, store) = setup();
        let ends: OnAsk = Box::new(move |state| {
            (state.approved, state.end) = (true, Some(end));
        });
        store.0.lock_recover().on_ask = Some((1, ends));
        let err = run(&svc, &ctx, get(60_000)).await.unwrap_err();
        assert_eq!(err.code, code);
        assert!(err.message.contains(says), "{}", err.message);
        assert!(store.0.lock_recover().sent.is_empty());
    }
}

#[tokio::test]
async fn only_a_running_turn_may_ask_and_a_planning_one_may_only_read() {
    let (svc, ctx, port, store) = setup();
    store.0.lock_recover().approved = true;
    port.update("caller", |chat| chat.plan_mode = true);
    run(&svc, &ctx, get(1000)).await.unwrap();
    let mut post = get(1000);
    post["method"] = json!("POST");
    let err = run(&svc, &ctx, post).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::PlanModeEscalationDenied);

    port.update("caller", |chat| chat.working = false);
    let err = run(&svc, &ctx, get(1000)).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::CallerNotActive);
    assert_eq!(store.0.lock_recover().sent.len(), 1);
}

#[tokio::test]
async fn the_list_shows_names_hosts_and_rules() {
    let (svc, ctx, _port, _store) = setup();
    let out = Tool::CredentialList.run(&svc, &ctx, json!({})).await;
    assert_eq!(
        out.unwrap(),
        json!({ "credentials": [{
            "name": "Staging API",
            "hosts": ["api.example.com"],
            "access": "read_write",
            "approved": null,
        }] })
    );
}

#[tokio::test]
async fn a_program_s_key_is_asked_for_by_name_and_the_call_does_not_wait() {
    let (svc, ctx, port, store) = setup();
    let ask = |name: &str| Tool::EnvKeyRequest.run(&svc, &ctx, json!({ "name": name }));
    assert_eq!(ask("POSTBOX_KEY").await.unwrap()["status"], "asked");
    for name in ["", "1KEY", "A=B", "A B"] {
        assert_eq!(ask(name).await.unwrap_err().code, ErrorCode::InvalidRequest);
    }
    for (whose, delegated) in [("the run's own chat", false), ("a task of the run", true)] {
        port.update("caller", |chat| {
            chat.in_automation_run = true;
            chat.automation = !delegated;
            chat.task_id = delegated.then(|| "t1".into());
        });
        let refused = ask("OTHER_KEY").await.unwrap_err();
        assert_eq!(refused.code, ErrorCode::CredentialUnavailable, "{whose}");
    }
    let asked = [("caller".to_string(), "POSTBOX_KEY".to_string())];
    assert_eq!(store.0.lock_recover().env_keys, asked);
}

#[tokio::test(start_paused = true)]
async fn a_call_whose_approval_another_one_used_asks_again() {
    let (svc, ctx, _port, store) = setup();
    let used: OnAsk = Box::new(|state| {
        state.end = Some(Approval::Approved);
        state.on_ask = Some((3, Box::new(|state| state.end = None)));
    });
    store.0.lock_recover().on_ask = Some((2, used));
    let out = run(&svc, &ctx, get(5_000)).await.unwrap();
    assert_eq!(out["status"], "waiting_for_approval");
    assert!(store.0.lock_recover().sent.is_empty());
}
