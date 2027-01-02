//! The reasoning effort of a delegated Codex child, from the MCP call to the
//! `turn/start` a stub app-server receives.

use mainframe_types::adapter::EffortLevel::{self, High, Low, Medium};
use mainframe_types::events::DaemonEvent;
use serde_json::{Value, json};

use super::support::{Handoff, until};
use crate::routes::route_test_support::RouteClient;

/// An app-server over a `config.json` (no file: the read fails). Codex's own
/// default is `gpt-native`; `gpt-x` is the catalog's. `hold` delays reads, `complete` ends turns.
struct CodexStub(tempfile::TempDir);

impl CodexStub {
    fn new(effort: Option<&str>) -> Self {
        let stub = Self(tempfile::tempdir().unwrap());
        stub.configure(json!({ "model": "gpt-x", "model_reasoning_effort": effort }));
        let script = r#"import json, os, time
here = os.path.dirname(os.path.abspath(__file__))
def catalog(id, default, *efforts):
    return {'id': id, 'model': id, 'isDefault': id == 'gpt-x', 'defaultReasoningEffort': default,
            'supportedReasoningEfforts': [{'reasoningEffort': e, 'description': e} for e in efforts]}
models = [catalog('gpt-x', 'low', 'low', 'medium', 'high'), catalog('gpt-native', 'high', 'high', 'xhigh')]
for line in sys.stdin:
    req = json.loads(line)
    if 'id' not in req: continue
    method, params, reply = req['method'], req.get('params') or {}, {'result': {}}
    if method == 'model/list': reply = {'result': {'data': models}}
    if method == 'config/read':
        open(here + '/reads', 'a').write('.')
        try: config = json.load(open(here + '/config.json'))
        except OSError: config = None
        while os.path.exists(here + '/hold'): time.sleep(0.01)
        reply = {'result': {'config': config}} if config is not None else {'error': {'message': 'unreadable'}}
    if method in ('thread/start', 'thread/resume'):
        reply = {'result': {'thread': {'id': 'thread-1'}, 'model': params.get('model') or 'gpt-native'}}
    if method == 'turn/start':
        with open(here + '/turns', 'a') as turns: turns.write(line)
        reply = {'result': {'turn': {'id': 'turn-1', 'status': 'inProgress'}}}
    print(json.dumps({'id': req['id'], **reply}), flush=True)
    if method == 'turn/start' and os.path.exists(here + '/complete'):
        done = {'threadId': 'thread-1', 'turn': {'id': 'turn-1', 'status': 'completed', 'items': []}}
        print(json.dumps({'method': 'turn/completed', 'params': done}), flush=True)
"#;
        let exe = stub.0.path().join("codex");
        mainframe_runtime::test_support::write_python_script(&exe, script).unwrap();
        stub
    }

    fn configure(&self, config: Value) {
        std::fs::write(self.0.path().join("config.json"), config.to_string()).unwrap();
    }

    fn break_config(&self) {
        std::fs::remove_file(self.0.path().join("config.json")).unwrap();
    }

    fn reads(&self) -> usize {
        std::fs::read(self.0.path().join("reads")).map_or(0, |reads| reads.len())
    }

    fn executable(&self) -> String {
        self.0.path().join("codex").to_string_lossy().into_owned()
    }

    /// The model and effort settings each turn was started with.
    fn turns(&self) -> Vec<Value> {
        std::fs::read_to_string(self.0.path().join("turns"))
            .unwrap()
            .lines()
            .map(|line| {
                let mut turn: Value = serde_json::from_str(line).unwrap();
                turn["params"]["collaborationMode"]["settings"].take()
            })
            .collect()
    }
}

/// The effort asked for, the provider setting, the Codex config, and what the child is sent.
type Case = (
    &'static str,
    Option<EffortLevel>,
    Option<&'static str>,
    Option<&'static str>,
    Option<EffortLevel>,
);

#[rustfmt::skip]
const CASES: [Case; 5] = [
    ("nothing chosen: the Codex config, not the catalog's low", None, None, Some("high"), Some(High)),
    ("the effort asked for", Some(Low), Some("medium"), Some("high"), Some(Low)),
    ("the provider setting", None, Some("medium"), Some("high"), Some(Medium)),
    ("configured nowhere: the catalog default", None, None, None, Some(Low)),
    ("unreadable Codex config: left to Codex, reported as unknown", None, None, Some("fail"), None),
];

#[tokio::test(flavor = "multi_thread")]
async fn a_codex_child_runs_at_the_first_effort_anyone_chose_and_reports_it() {
    for (name, asked, provider, codex_config, sent) in CASES {
        let codex = CodexStub::new(codex_config);
        if codex_config == Some("fail") {
            codex.break_config();
        }
        let h = Handoff::parent(false, Some(codex.executable())).await;
        if let Some(level) = provider {
            let db = &h.ctx.core.db;
            db.call(move |d| d.settings.set("provider", "codex.defaultEffort", level))
                .await
                .unwrap();
        }
        let mut args = json!({ "task": "Review the change", "adapterId": "codex" });
        if let Some(level) = asked {
            args["effort"] = json!(level);
        }
        let out = h.call(&h.parent, "delegate_task", args).await;

        let turns = codex.turns();
        assert_eq!(turns.len(), 1, "{name}");
        assert_eq!(turns[0]["reasoning_effort"], json!(sent), "{name}");
        assert_eq!(out["effort"], json!(sent), "{name}");
        let child = out["childChatId"].as_str().unwrap().to_string();
        let stored = h.ctx.core.db.call(move |d| d.chats.get(&child)).await;
        let stored = stored.unwrap().unwrap().tuning.effort.flatten();
        assert_eq!(stored, asked, "{name}");
        let status = json!({ "taskId": out["taskId"] });
        let status = h.call(&h.parent, "task_status", status).await;
        assert_eq!(status["effort"], json!(sent), "{name}");
        h.ctx.core.adapter_registry.stop_sessions().await;
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn capabilities_reports_the_codex_config_beside_each_models_own_efforts() {
    let codex = CodexStub::new(Some("high"));
    let h = Handoff::parent(false, Some(codex.executable())).await;
    let out = h.call(&h.parent, "capabilities", json!({})).await;
    let adapters = out["adapters"].as_array().unwrap();
    let adapter = adapters.iter().find(|a| a["id"] == "codex").unwrap();
    assert_eq!(adapter["defaultEffort"], "high");
    let model = &adapter["models"][0];
    assert_eq!(model["supportedEfforts"], json!(["low", "medium", "high"]));
    assert_eq!(model["defaultEffort"], "low");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_effort_is_checked_against_the_model_codex_runs_and_the_child_keeps_that_model() {
    let codex = CodexStub::new(None);
    codex.configure(json!({}));
    let h = Handoff::parent(false, Some(codex.executable())).await;
    let args = json!({ "task": "t", "adapterId": "codex", "effort": "xhigh" });
    let out = h.call(&h.parent, "delegate_task", args.clone()).await;
    let turn = codex.turns().remove(0);
    assert_eq!(
        (&turn["model"], &turn["reasoning_effort"]),
        (&json!("gpt-native"), &json!("xhigh"))
    );
    assert_eq!(out["model"], "gpt-native");

    let reads = codex.reads();
    let mut elsewhere = args.clone();
    elsewhere["workspace"] = json!({
        "mode": "existing_worktree", "worktreePath": codex.0.path().to_string_lossy()
    });
    let refused = h.reply(&h.parent, "delegate_task", elsewhere).await;
    assert_eq!(refused["isError"], true, "{refused}");
    assert_eq!(codex.reads(), reads, "Codex ran in an unchecked directory");

    codex.configure(json!({ "model": "gpt-private" }));
    let refused = h.reply(&h.parent, "delegate_task", args).await;
    assert!(
        refused
            .to_string()
            .contains("model gpt-private on adapter codex are unknown"),
        "{refused}"
    );
    assert_eq!(codex.turns().len(), 1);
    h.ctx.core.adapter_registry.stop_sessions().await;
}

/// A started Codex child that chose no effort, under a config of `high`.
async fn inheriting_child(codex: &CodexStub) -> (Handoff, String) {
    let h = Handoff::parent(false, Some(codex.executable())).await;
    let args = json!({ "task": "t", "adapterId": "codex", "model": "gpt-x" });
    let out = h.call(&h.parent, "delegate_task", args).await;
    assert_eq!(out["effort"], "high");
    let child = out["childChatId"].as_str().unwrap().to_string();
    (h, child)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_running_chat_shows_what_its_next_turn_runs_at_whatever_the_settings_say_since() {
    let codex = CodexStub::new(Some("high"));
    std::fs::write(codex.0.path().join("complete"), "").unwrap();
    let (h, child) = inheriting_child(&codex).await;
    let (chats, db) = (&h.ctx.chat.chat_manager, &h.ctx.core.db);
    let client = RouteClient::start(h.ctx.clone()).await;
    let route = format!("GET /api/adapters/codex/cli-defaults?chatId={child}");
    let shown = || chats.get_chat(&child).unwrap().session_effort;

    codex.configure(json!({ "model": "gpt-native", "model_reasoning_effort": "low" }));
    db.call(|d| d.settings.set("provider", "codex.defaultEffort", "medium"))
        .await
        .unwrap();
    let held = json!({ "model": "gpt-x", "effort": "high" });
    assert_eq!(client.data(&route, "").await, held);
    codex.break_config();
    assert_eq!(client.data(&route, "").await, held);
    assert_eq!(shown(), Some(Some(High)));
    send(&h, &child, &codex, 2).await;
    assert_eq!(codex.turns()[1]["reasoning_effort"], "high");

    chats.apply_tuning(&child).await;
    assert_eq!(shown(), Some(Some(Medium)));
    db.call(|d| d.settings.set("provider", "codex.defaultEffort", ""))
        .await
        .unwrap();
    chats.apply_tuning(&child).await;
    assert_eq!(shown(), Some(None));
    let unknown = json!({ "model": "gpt-x", "effort": null });
    assert_eq!(client.data(&route, "").await, unknown);

    codex.configure(json!({ "model": "gpt-native", "model_reasoning_effort": "low" }));
    let session = chats.get_session_for_chat(&child).unwrap();
    session.kill().await.unwrap();
    assert_eq!(shown(), None);
    let configured = json!({ "model": "gpt-native", "effort": "low" });
    assert_eq!(client.data(&route, "").await, configured);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_resumed_chat_is_tuned_for_the_provider_model_it_starts_on() {
    let codex = CodexStub::new(None);
    let h = Handoff::parent(false, Some(codex.executable())).await;
    let args = json!({ "task": "t", "adapterId": "codex" });
    let out = h.call(&h.parent, "delegate_task", args).await;
    let child = out["childChatId"].as_str().unwrap().to_string();
    let chats = &h.ctx.chat.chat_manager;
    let session = chats.get_session_for_chat(&child).unwrap();
    session.kill().await.unwrap();
    let client = RouteClient::start(h.ctx.clone()).await;
    let tuning = format!("PATCH /api/chats/{child}/tuning");
    client.data(&tuning, json!({ "effort": "xhigh" })).await;
    let db = &h.ctx.core.db;
    db.call(|d| {
        d.settings
            .set("provider", "codex.defaultModel", "gpt-native")
    })
    .await
    .unwrap();

    send(&h, &child, &codex, 2).await;
    let turn = &codex.turns()[1];
    assert_eq!(turn["model"], "gpt-native");
    assert_eq!(turn["reasoning_effort"], "xhigh");
    h.ctx.core.adapter_registry.stop_sessions().await;
}

/// Sends a message and waits for the app-server's `count`th turn.
async fn send(h: &Handoff, chat: &str, codex: &CodexStub, count: usize) {
    let chats = &h.ctx.chat.chat_manager;
    chats.send_message(chat, "next", None, None).await.unwrap();
    until(|| codex.turns().len() == count).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_slow_config_read_does_not_undo_an_effort_chosen_meanwhile() {
    let codex = CodexStub::new(Some("high"));
    let (h, child) = inheriting_child(&codex).await;
    let chats = h.ctx.chat.chat_manager.clone();
    let next = || chats.get_session_for_chat(&child).unwrap().effort().next;
    assert_eq!(next(), Some(Some(High)));

    let (reads, hold) = (codex.reads(), codex.0.path().join("hold"));
    std::fs::write(&hold, "").unwrap();
    let (slow, id) = (chats.clone(), child.clone());
    let slow = tokio::spawn(async move { slow.apply_tuning(&id).await });
    until(|| codex.reads() > reads).await;

    let client = RouteClient::start(h.ctx.clone()).await;
    let route = format!("PATCH /api/chats/{child}/tuning");
    let mut events = h.ctx.core.broadcast.subscribe();
    client.data(&route, json!({ "effort": "medium" })).await;
    let announced = tokio::time::timeout(std::time::Duration::from_secs(10), async {
        loop {
            if let DaemonEvent::ChatUpdated { chat, .. } = events.recv().await.unwrap()
                && chat.id == child
            {
                break chat.session_effort;
            }
        }
    })
    .await
    .expect("no chat.updated for the child");
    assert_eq!(announced, Some(Some(Medium)), "the old effort flashed");
    std::fs::remove_file(&hold).unwrap();
    slow.await.unwrap();
    assert_eq!(next(), Some(Some(Medium)));
    h.ctx.core.adapter_registry.stop_sessions().await;
}
