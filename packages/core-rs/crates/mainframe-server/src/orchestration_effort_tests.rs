//! The reasoning effort of a delegated Codex child, from the MCP call to the
//! `turn/start` a stub app-server receives.

use mainframe_types::adapter::EffortLevel::{self, High, Low, Medium};
use serde_json::{Value, json};

use super::support::Handoff;

/// An app-server whose config holds `effort` (`"fail"`: the read fails).
/// Its catalog offers one model, default effort `low`.
struct CodexStub(tempfile::TempDir);

impl CodexStub {
    fn new(effort: Option<&str>) -> Self {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("effort"), json!(effort).to_string()).unwrap();
        let script = r#"import json, os
here = os.path.dirname(os.path.abspath(__file__))
effort = json.load(open(here + '/effort'))
model = {'id': 'gpt-x', 'model': 'gpt-x', 'isDefault': True, 'defaultReasoningEffort': 'low',
         'supportedReasoningEfforts': [
             {'reasoningEffort': e, 'description': e} for e in ('low', 'medium', 'high')]}
results = {
    'model/list': {'data': [model]},
    'config/read': {'config': {'model': 'gpt-x', 'model_reasoning_effort': effort}},
    'thread/start': {'thread': {'id': 'thread-1'}, 'model': 'gpt-x'},
    'turn/start': {'turn': {'id': 'turn-1', 'status': 'inProgress'}},
}
for line in sys.stdin:
    req = json.loads(line)
    if 'id' not in req: continue
    if req['method'] == 'turn/start':
        with open(here + '/turns', 'a') as turns: turns.write(line)
    if req['method'] == 'config/read' and effort == 'fail':
        reply = {'id': req['id'], 'error': {'message': 'unreadable'}}
    else:
        reply = {'id': req['id'], 'result': results.get(req['method'], {})}
    print(json.dumps(reply), flush=True)
"#;
        let exe = dir.path().join("codex");
        mainframe_runtime::test_support::write_python_script(&exe, script).unwrap();
        Self(dir)
    }

    fn executable(&self) -> String {
        self.0.path().join("codex").to_string_lossy().into_owned()
    }

    /// The effort each turn was started with.
    fn turn_efforts(&self) -> Vec<Value> {
        std::fs::read_to_string(self.0.path().join("turns"))
            .unwrap()
            .lines()
            .map(|line| {
                let turn: Value = serde_json::from_str(line).unwrap();
                turn["params"]["collaborationMode"]["settings"]["reasoning_effort"].clone()
            })
            .collect()
    }
}

struct Case {
    name: &'static str,
    asked: Option<EffortLevel>,
    provider: Option<&'static str>,
    codex_config: Option<&'static str>,
    sent: Option<EffortLevel>,
}

const CASES: [Case; 5] = [
    Case {
        name: "nothing chosen: the Codex config, not the catalog's low",
        asked: None,
        provider: None,
        codex_config: Some("high"),
        sent: Some(High),
    },
    Case {
        name: "the effort asked for",
        asked: Some(Low),
        provider: Some("medium"),
        codex_config: Some("high"),
        sent: Some(Low),
    },
    Case {
        name: "the provider setting",
        asked: None,
        provider: Some("medium"),
        codex_config: Some("high"),
        sent: Some(Medium),
    },
    Case {
        name: "configured nowhere: the catalog default",
        asked: None,
        provider: None,
        codex_config: None,
        sent: Some(Low),
    },
    Case {
        name: "unreadable Codex config: left to Codex, reported as unknown",
        asked: None,
        provider: None,
        codex_config: Some("fail"),
        sent: None,
    },
];

#[tokio::test(flavor = "multi_thread")]
async fn a_codex_child_runs_at_the_first_effort_anyone_chose_and_reports_it() {
    for case in CASES {
        let codex = CodexStub::new(case.codex_config);
        let h = Handoff::parent(false, Some(codex.executable())).await;
        if let Some(level) = case.provider {
            let db = &h.ctx.core.db;
            db.call(move |d| d.settings.set("provider", "codex.defaultEffort", level))
                .await
                .unwrap();
        }
        let mut args = json!({ "task": "Review the change", "adapterId": "codex" });
        if let Some(level) = case.asked {
            args["effort"] = json!(level);
        }
        let out = h.call(&h.parent, "delegate_task", args).await;

        let name = case.name;
        assert_eq!(codex.turn_efforts(), [json!(case.sent)], "{name}");
        assert_eq!(out["effort"], json!(case.sent), "{name}");
        let child = out["childChatId"].as_str().unwrap().to_string();
        let stored = h.ctx.core.db.call(move |d| d.chats.get(&child)).await;
        let stored = stored.unwrap().unwrap().tuning.effort.flatten();
        assert_eq!(stored, case.asked, "{name}");
        let status = json!({ "taskId": out["taskId"] });
        let status = h.call(&h.parent, "task_status", status).await;
        assert_eq!(status["effort"], json!(case.sent), "{name}");
        h.ctx.core.adapter_registry.kill_all();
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
