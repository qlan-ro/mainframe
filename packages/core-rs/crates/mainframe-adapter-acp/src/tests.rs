#![cfg(unix)]
use super::*;
use mainframe_adapter_api::{
    ControlRequest, ControlResponse, ImageInput, SessionSink, forward_session_sink,
};
use mainframe_types::{
    adapter::{MessageMetadata, SessionResult},
    chat::{ChatMessageType, MessageContent},
};
use serde_json::{Value, json};
use std::time::Duration;
use tokio::sync::mpsc::{self, UnboundedReceiver, UnboundedSender};

struct Sink(UnboundedSender<Value>);
impl SessionSink for Sink {
    forward_session_sink!(
        on_compact,
        on_compact_start,
        on_context_usage,
        on_plan_file,
        on_skill_file,
        on_queued_processed,
        on_cli_message,
        on_skill_loaded,
        on_subagent_child,
        on_pr_detected
    );
    fn on_init(&self, id: &str) {
        let _ = self.0.send(json!(id));
    }
    fn on_todo_update(&self, todos: Vec<mainframe_types::chat::TodoItem>) {
        let _ = self.0.send(json!({ "todos": todos }));
    }
    fn on_result(&self, r: SessionResult) {
        let _ = self.0.send(json!(r.subtype));
    }
    fn on_message(&self, c: Vec<MessageContent>, _: Option<MessageMetadata>) {
        let _ = self.0.send(json!(c)[0].clone());
    }
    fn on_message_partial(&self, _: &str, c: Vec<MessageContent>) {
        let _ = self.0.send(json!({"partial":json!(c)[0]["text"]}));
    }
    fn on_tool_result(&self, c: Vec<MessageContent>, _: Option<String>) {
        let _ = self.0.send(json!(c)[0].clone());
    }
    fn on_permission(&self, r: ControlRequest) {
        let _ = self.0.send(json!(r));
    }
    fn on_permission_cancelled(&self, id: &str) {
        let _ = self.0.send(json!({"cancel":id}));
    }
    fn on_exit(&self, code: Option<i32>) {
        let _ = self.0.send(json!({"exit":code}));
    }
    fn on_error(&self, e: AdapterError) {
        let _ = self.0.send(json!({"error":e.to_string()}));
    }
    fn on_available_commands(&self, c: Vec<mainframe_types::command::ProviderCommand>) {
        let c: Vec<_> = c
            .iter()
            .map(|c| json!([c.name, c.description, c.hint]))
            .collect();
        let _ = self.0.send(json!({"commands":c}));
    }
}

struct Fixture {
    root: tempfile::TempDir,
    adapter: AcpAdapter,
}
impl Fixture {
    fn new() -> Self {
        use std::os::unix::fs::PermissionsExt;
        let root = tempfile::tempdir().unwrap();
        let exe = root.path().join("agy");
        std::fs::write(
            &exe,
            concat!(
                "#!/usr/bin/env python3\n",
                include_str!("fake_google.py"),
                include_str!("fake_agent.py")
            ),
        )
        .unwrap();
        std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o700)).unwrap();
        let adapter = google(ResolvedPath::from_value(format!(
            "{}:/usr/bin:/bin",
            root.path().display()
        )));
        Self { root, adapter }
    }
    fn session(&self, resume: bool) -> Arc<dyn AdapterSession> {
        self.adapter.create_session(SessionOptions {
            mainframe_chat_id: "chat".into(),
            project_path: self.root.path().display().to_string(),
            chat_id: resume.then(|| "session-one".into()),
            ..Default::default()
        })
    }
}

async fn event(rx: &mut UnboundedReceiver<Value>) -> Value {
    tokio::time::timeout(Duration::from_secs(5), rx.recv())
        .await
        .unwrap()
        .unwrap()
}
async fn start(s: &dyn AdapterSession) -> UnboundedReceiver<Value> {
    let (tx, mut rx) = mpsc::unbounded_channel();
    let info = s.spawn(None, Some(Arc::new(Sink(tx)))).await.unwrap();
    assert_eq!(info.model.as_deref(), Some("gemini-4-neon"));
    assert_eq!(event(&mut rx).await, "session-one");
    rx
}
fn answer(request: &Value, input: Value) -> ControlResponse {
    serde_json::from_value(
        json!({"requestId":request["requestId"],"toolUseId":request["toolUseId"],
        "behavior":"allow","updatedInput":input}),
    )
    .unwrap()
}

/// The fake agent's `plan`: a custom priority is dropped, an unknown status skips its entry.
fn v1_plan_steps() -> Value {
    json!([
        {"content":"Read","status":"completed","activeForm":"Read","priority":"high"},
        {"content":"Edit","status":"in_progress","activeForm":"Edit"}
    ])
}

#[tokio::test]
async fn google_turn_streams_and_round_trips_permissions_and_typed_answers() {
    let fixture = Fixture::new();
    let s = fixture.session(false);
    let mut rx = start(s.as_ref()).await;
    s.set_permission_mode(ExecutionMode::AcceptEdits)
        .await
        .unwrap();
    s.set_plan_mode(true).await.unwrap();
    s.set_plan_mode(false).await.unwrap();
    s.send_message(
        "hello".into(),
        vec![ImageInput {
            media_type: "image/png".into(),
            data: "AQ==".into(),
            path: None,
        }],
        None,
    )
    .await
    .unwrap();
    assert_eq!(event(&mut rx).await["todos"], v1_plan_steps());
    assert_eq!(event(&mut rx).await["partial"], "One");
    assert_eq!(event(&mut rx).await["partial"], "One two");
    assert_eq!(event(&mut rx).await["text"], "One two");
    assert_eq!(event(&mut rx).await["name"], "List files");
    let gate = event(&mut rx).await;
    assert_eq!(gate["options"][1]["name"], "Second");
    assert_eq!(gate["input"]["command"], "ls");
    let choice = answer(&gate, json!({"acpOptionId":"second"}));
    s.respond_to_permission(choice.clone()).await.unwrap();
    assert!(s.respond_to_permission(choice).await.is_err());
    assert_eq!(event(&mut rx).await["content"], "file");
    let form = event(&mut rx).await;
    assert_eq!(form["toolName"], "AskUserQuestion");
    answer_form(s.as_ref(), &form).await;
    assert_eq!(event(&mut rx).await["partial"], "Done");
    assert_eq!(event(&mut rx).await["text"], "Done");
    assert_eq!(event(&mut rx).await, "success");
    s.kill().await.unwrap();
    assert!(!s.is_spawned());
}

async fn answer_form(s: &dyn AdapterSession, form: &Value) {
    let mut answers = json!({});
    for q in form["input"]["questions"].as_array().unwrap() {
        answers[q["id"].as_str().unwrap()] = if q["question"] == "Debug?" {
            json!("No")
        } else {
            json!("Small")
        };
    }
    s.respond_to_permission(answer(form, json!({"answers":answers})))
        .await
        .unwrap();
}

#[tokio::test]
async fn load_replays_history_and_resume_does_not_repeat_it() {
    let fixture = Fixture::new();
    let s = fixture.session(true);
    let history = s.load_history().await.unwrap();
    assert_eq!(history.len(), 2);
    assert_eq!(history[0].r#type, ChatMessageType::User);
    assert_eq!(json!(history[1].content)[0]["text"], "Welcome");
    let mut rx = start(s.as_ref()).await;
    s.send_message("stop".into(), vec![], None).await.unwrap();
    let form = event(&mut rx).await;
    assert_eq!(form["toolName"], "AskUserQuestion");
    assert!(s.send_message("second".into(), vec![], None).await.is_err());
    s.interrupt().await.unwrap();
    assert_eq!(event(&mut rx).await["cancel"], form["requestId"]);
    assert_eq!(event(&mut rx).await, "interrupted");
    s.send_message("exit".into(), vec![], None).await.unwrap();
    assert_eq!(event(&mut rx).await["exit"], 7);
    assert!(!s.is_spawned());
}

#[tokio::test]
async fn commands_advertised_during_setup_reach_the_session() {
    let fixture = Fixture::new();
    std::fs::write(fixture.root.path().join("commands"), "").unwrap();
    let s = fixture.session(false);
    let (tx, mut rx) = mpsc::unbounded_channel();
    s.spawn(None, Some(Arc::new(Sink(tx)))).await.unwrap();
    let commands = json!({"commands": [
        ["memory", "Manage memory", "show | add"],
        ["about", "Version info", null]]});
    assert_eq!(event(&mut rx).await, commands);
    assert_eq!(event(&mut rx).await, "session-one");
    s.kill().await.unwrap();
}

#[tokio::test]
#[ignore = "requires an isolated, signed-out agy executable on MF_TEST_AGY_PATH"]
async fn signed_out_google_reports_login_required() {
    let root = tempfile::tempdir().unwrap();
    let path = std::env::var("MF_TEST_AGY_PATH").unwrap();
    let adapter = google(ResolvedPath::from_value(path));
    assert!(adapter.is_installed().await.unwrap());
    let session = adapter.create_session(SessionOptions {
        project_path: root.path().display().to_string(),
        mainframe_chat_id: "smoke".into(),
        ..Default::default()
    });
    let error = session.spawn(None, None).await.unwrap_err();
    assert!(error.to_string().contains("Sign in with agy"), "{error}");
    assert!(!session.is_spawned());
}

#[tokio::test]
async fn a_plain_agent_needs_no_google_model_or_session_mode() {
    let fixture = Fixture::new();
    let adapter = AcpAdapter::new(
        Provider {
            id: "plain",
            name: "Test peer",
            args: &["serve"],
            catalog: None,
            quota: None,
            mode: None,
            capabilities: AdapterCapabilities::default(),
            login_hint: "Sign in.",
        },
        fixture.adapter.path.clone(),
    );
    let path = fixture.root.path().join("agy").display().to_string();
    adapter.refresh_catalog(Some(path)).await.unwrap();
    let session = adapter.create_session(SessionOptions {
        project_path: fixture.root.path().display().to_string(),
        mainframe_chat_id: "plain".into(),
        ..Default::default()
    });
    let info = session.spawn(None, None).await.unwrap();
    assert_eq!(info.adapter_id, "plain");
    assert_eq!(info.model, None);
    assert!(session.set_plan_mode(true).await.is_err());
    session.kill().await.unwrap();
}

#[tokio::test]
async fn a_peer_ignoring_cancel_does_not_hold_input_forever() {
    let fixture = Fixture::new();
    let s = fixture.session(false);
    let mut rx = start(s.as_ref()).await;
    s.send_message("stuck".into(), vec![], None).await.unwrap();
    let form = event(&mut rx).await;
    assert_eq!(form["toolName"], "AskUserQuestion");
    s.interrupt().await.unwrap();
    assert_eq!(event(&mut rx).await["cancel"], form["requestId"]);
    let exit = tokio::time::timeout(Duration::from_secs(15), rx.recv())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(exit, json!({"exit":null}));
    assert!(!s.is_spawned());
}

#[path = "catalog_tests.rs"]
mod catalog_tests;

#[path = "quota_tests.rs"]
mod quota_tests;

#[path = "google_tools_tests.rs"]
mod google_tools_tests;

#[path = "unattended_tests.rs"]
mod unattended_tests;
