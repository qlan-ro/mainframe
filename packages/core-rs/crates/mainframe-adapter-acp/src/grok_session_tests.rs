//! Grok through the adapter's own contract, against `fake_grok.py`.
use super::*;
use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_types::adapter::{EffortLevel, SessionSpawnOptions};

struct Grok {
    root: tempfile::TempDir,
    adapter: AcpAdapter,
}

impl Grok {
    fn new(state: Value) -> Self {
        use std::os::unix::fs::PermissionsExt;
        let root = tempfile::tempdir().unwrap();
        let exe = root.path().join("grok");
        let script = concat!(
            "#!/usr/bin/env python3\n",
            include_str!("fake_grok_turns.py"),
            include_str!("fake_grok.py")
        );
        std::fs::write(&exe, script).unwrap();
        std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o700)).unwrap();
        std::fs::write(root.path().join("state.json"), state.to_string()).unwrap();
        std::fs::create_dir(root.path().join("project")).unwrap();
        let path = format!("{}:/usr/bin:/bin", root.path().display());
        let adapter = grok(ResolvedPath::from_value(path));
        Self { root, adapter }
    }
    fn session(&self, resume: bool) -> Arc<dyn AdapterSession> {
        self.adapter.create_session(SessionOptions {
            mainframe_chat_id: "chat".into(),
            project_path: self.root.path().join("project").display().to_string(),
            chat_id: resume.then(|| "grok-session".into()),
            ..Default::default()
        })
    }
    async fn start(&self, options: Value) -> (Arc<dyn AdapterSession>, UnboundedReceiver<Value>) {
        let session = self.session(false);
        let rx = spawn(session.as_ref(), options).await.unwrap();
        (session, rx)
    }
    /// What the client asked for with `method`, in order.
    fn asked(&self, method: &str) -> Vec<Value> {
        let log = std::fs::read_to_string(self.root.path().join("calls.json")).unwrap();
        log.lines()
            .map(|line| serde_json::from_str::<Value>(line).unwrap())
            .filter(|call| call["method"] == method)
            .collect()
    }
}

async fn spawn(s: &dyn AdapterSession, options: Value) -> Result<UnboundedReceiver<Value>> {
    let (tx, mut rx) = mpsc::unbounded_channel();
    let options = serde_json::from_value::<SessionSpawnOptions>(options).unwrap();
    s.spawn(Some(options), Some(Arc::new(Sink(tx, false))))
        .await?;
    assert_eq!(event(&mut rx).await, "grok-session");
    Ok(rx)
}

async fn say(s: &dyn AdapterSession, text: &str) {
    s.send_message(text.into(), vec![], None).await.unwrap();
}

/// Everything up to the turn's result; requests are answered by `reply`.
async fn turn(
    s: &dyn AdapterSession,
    rx: &mut UnboundedReceiver<Value>,
    text: &str,
    reply: impl Fn(&Value) -> ControlResponse,
) -> Vec<Value> {
    say(s, text).await;
    let mut seen = vec![];
    loop {
        let next = event(rx).await;
        if next["requestId"].is_string() {
            s.respond_to_permission(reply(&next)).await.unwrap();
        }
        let done = next.is_string();
        seen.push(next);
        if done {
            return seen;
        }
    }
}

fn allow(gate: &Value) -> ControlResponse {
    answer(gate, gate["input"].clone())
}
fn result<'a>(seen: &'a [Value], id: &str) -> &'a Value {
    let found = seen
        .iter()
        .find(|e| e["toolUseId"] == id && e["requestId"].is_null());
    found.unwrap_or_else(|| panic!("no result of {id} in {seen:#?}"))
}
fn call<'a>(seen: &'a [Value], id: &str) -> &'a Value {
    let found = seen
        .iter()
        .find(|e| e["type"] == "tool_use" && e["id"] == id);
    found.unwrap_or_else(|| panic!("no call {id} in {seen:#?}"))
}
/// The calls Grok had to ask the user about.
fn gates(seen: &[Value]) -> Vec<&str> {
    let asked = seen.iter().filter(|e| e["requestId"].is_string());
    asked.map(|e| e["toolUseId"].as_str().unwrap()).collect()
}
/// `id` as the fake names it in a session's `turn`th turn.
fn nth(id: &str, turn: usize) -> String {
    match turn {
        0 => id.into(),
        _ => format!("{id}-{turn}"),
    }
}

#[tokio::test]
async fn the_picker_offers_grok_5_with_the_levels_its_account_reports() {
    let grok = Grok::new(json!({}));
    assert_eq!(grok.adapter.get_version().await.unwrap().unwrap(), "2.0.31");
    let models = grok.adapter.refresh_catalog(None).await.unwrap().unwrap();
    let ids: Vec<_> = models.iter().map(|m| m.id.as_str()).collect();
    assert_eq!(ids, ["grok-5-beta", "grok-4.7", "plain"]);
    let five = json!(models[0]);
    assert_eq!(five["label"], "Grok 5 Beta");
    assert_eq!(five["isDefault"], true);
    assert_eq!(five["contextWindow"], 256_000);
    assert_eq!(
        five["supportedEfforts"],
        json!(["low", "medium", "high", "max"])
    );
    assert_eq!(five["defaultEffort"], "medium");
    assert_eq!(json!(models[1])["supportedEfforts"], json!(["low", "high"]));
    assert!(models[2].supported_efforts.is_none());

    let (s, _rx) = grok
        .start(json!({"model":"grok-5-beta","tuning":{"effort":"max","fast":false,"ultracode":false,"adaptiveThinking":false}}))
        .await;
    assert_eq!(s.effort().applied, Some(Some(EffortLevel::Max)));
    s.set_model("plain".into()).await.unwrap();
    assert_eq!(s.effort().applied, Some(None));
    let set: Vec<_> = grok
        .asked("session/set_config_option")
        .iter()
        .map(|c| json!([c["configId"], c["value"]]))
        .collect();
    assert_eq!(
        set,
        [
            json!(["reasoning_effort", "max"]),
            json!(["model", "plain"])
        ]
    );
    let rules = &grok.asked("session/new")[0]["_meta"]["rules"];
    assert!(rules.as_str().unwrap().contains("absolute path"));
    s.kill().await.unwrap();
}

#[tokio::test]
async fn an_account_or_version_that_cannot_work_says_what_to_do() {
    for (state, models, told) in [
        (json!({"signedOut":true}), Ok(None), "grok login"),
        (
            json!({"version":"1.0.124"}),
            Err(()),
            "grok update --channel unified",
        ),
    ] {
        let grok = Grok::new(state);
        assert!(grok.adapter.is_installed().await.unwrap());
        let listed = grok.adapter.refresh_catalog(None).await.map_err(|_| ());
        assert_eq!(listed, models, "{told}");
        let error = spawn(grok.session(false).as_ref(), json!({}))
            .await
            .unwrap_err();
        assert!(error.to_string().contains(told), "{error}");
    }
    let grok = Grok::new(json!({"limit":true}));
    let (s, mut rx) = grok.start(json!({})).await;
    assert_eq!(
        turn(s.as_ref(), &mut rx, "tools", allow).await,
        [json!("error")]
    );
    s.kill().await.unwrap();
}

#[tokio::test]
async fn each_kind_of_call_gets_its_own_card() {
    let grok = Grok::new(json!({}));
    let (s, mut rx) = grok.start(json!({})).await;
    let seen = turn(s.as_ref(), &mut rx, "tools", allow).await;
    assert!(seen.iter().any(|e| e["thinking"] == "Thinking"));
    assert_eq!(gates(&seen), ["cmd", "other"]);
    for (id, name, input) in [
        (
            "cmd",
            "Bash",
            json!({"command":"printf 'é\\n'","description":"Say it"}),
        ),
        ("mcp", "mcp__fruit__lookup", json!({"name":"kiwi"})),
        ("list", "LS", json!({"path":"src"})),
        ("todo", "TodoWrite", json!({"todos":[{"content":"Ship"}]})),
        ("other", "Subagent", json!({"description":"Look around"})),
    ] {
        assert_eq!(call(&seen, id)["name"], name);
        assert_eq!(call(&seen, id)["input"], input, "{name}");
    }
    for (id, name) in [("read", "Read"), ("edit", "Edit"), ("write", "Write")] {
        assert_eq!(call(&seen, id)["name"], name);
        let path = call(&seen, id)["input"]["file_path"].as_str().unwrap();
        assert!(path.ends_with(if id == "write" {
            "hello.txt"
        } else {
            "notes.txt"
        }));
    }
    for (id, content, failed) in [
        ("cmd", "é\n", false),
        ("fail", "Exit code 1\nno\n", true),
        ("read", "1\tfirst\n2\tsecond", false),
        ("mcp", "green", false),
        ("other", "Started", false),
    ] {
        assert_eq!(result(&seen, id)["content"], content);
        assert_eq!(result(&seen, id)["isError"], failed, "{id}");
    }
    shows_changes(&seen);
    assert!(seen.iter().any(|e| e["todos"][0]["content"] == "Ship"));
    assert!(seen.contains(&json!({"context":[64_000, 256_000]})));
    assert_eq!(seen.last().unwrap(), "success");
    s.kill().await.unwrap();
}

fn shows_changes(seen: &[Value]) {
    let hunk = &result(seen, "edit")["structuredPatch"][0];
    assert_eq!(
        (&hunk["oldStart"], &hunk["newStart"]),
        (&json!(7), &json!(7))
    );
    assert_eq!(hunk["lines"], json!(["-  old", "+  new"]));
    assert_eq!(
        result(seen, "write")["structuredPatch"][0]["lines"],
        json!(["+hi"])
    );
}

#[tokio::test]
async fn stop_ends_a_running_command() {
    let grok = Grok::new(json!({}));
    let (s, mut rx) = grok.start(json!({})).await;
    say(s.as_ref(), "wait").await;
    assert_eq!(event(&mut rx).await["name"], "Bash");
    assert_eq!(s.input_quiescence(), InputQuiescence::Busy);
    s.interrupt().await.unwrap();
    assert_eq!(event(&mut rx).await, "interrupted");
    s.kill().await.unwrap();
}

#[tokio::test]
async fn a_reopened_chat_has_its_history_and_the_plan_left_unanswered() {
    let grok = Grok::new(json!({"reissue":true}));
    let s = grok.session(true);
    let history = s.load_history().await.unwrap();
    let blocks: Vec<_> = history
        .iter()
        .map(|m| json!(m.content)[0].clone())
        .collect();
    assert_eq!(blocks.len(), 8, "{blocks:#?}");
    let times = [&history[0], &history[1], &history[7]]
        .into_iter()
        .map(|m| m.timestamp.as_str());
    assert!(times.eq(["40", "41", "43"].map(|m| format!("2027-01-01T10:{m}:00+00:00"))));
    assert_eq!(
        (&blocks[0]["text"], &blocks[1]["text"]),
        (&json!("Hi"), &json!("Hello"))
    );
    assert_eq!(blocks[2]["text"], "The agent is done");
    let turn = |i: usize| json!(history[i].metadata)["turnGroup"].clone();
    assert_eq!(turn(0), turn(1));
    assert_ne!(turn(1), turn(2));
    assert_eq!(blocks[3]["name"], "Bash");
    assert_eq!(blocks[4]["content"], "old\n");
    assert_eq!(blocks[5]["name"], "ExitPlanMode");
    assert_eq!(blocks[5]["input"]["plan"], "# Plan");

    let mut rx = spawn(s.as_ref(), json!({})).await.unwrap();
    assert_eq!(event(&mut rx).await["name"], "ExitPlanMode");
    let gate = event(&mut rx).await;
    assert_eq!(gate["input"]["plan"], "# Old plan");
    s.respond_to_permission(allow(&gate)).await.unwrap();
    assert_eq!(event(&mut rx).await["partial"], "approved");
    assert_eq!(event(&mut rx).await["text"], "approved");
    assert_eq!(event(&mut rx).await, "success");
    s.kill().await.unwrap();
}

#[path = "grok_gate_tests.rs"]
mod gate_tests;

#[path = "grok_background_tests.rs"]
mod background_tests;
