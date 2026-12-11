//! Model probing through a fake newline-JSON-RPC app-server at the configured executable
//! path: the configured binary is spawned, hidden models are filtered, and effort names
//! Mainframe does not know are skipped without dropping the catalog.
#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_adapter_api::Adapter;
use mainframe_adapter_codex::CodexAdapter;
use mainframe_runtime::log_capture::LogCapture;
use mainframe_types::adapter::{AdapterModel, EffortLevel};
use serde_json::{Value, json};
use tempfile::tempdir;

/// A fake `codex` that answers `initialize` (id 1) then `model/list` (id 2) over
/// newline-delimited JSON-RPC, replying to `model/list` with the file `model-list.json`
/// beside it.
const FAKE_APP_SERVER: &str = r#"#!/bin/sh
IFS= read -r _initialize
printf '{"id":1,"result":{"userAgent":"codex/0.144.1","codexHome":"/tmp/.codex"}}\n'
IFS= read -r _initialized
IFS= read -r _model_list
cat "$(dirname "$0")/model-list.json"
cat >/dev/null
"#;

const MODEL_LIST: &str = r#"{"id":2,"result":{"data":[{"id":"gpt-5.6-sol","displayName":"GPT-5.6-Sol","hidden":false,"isDefault":true},{"id":"gpt-6.1-terra","model":"gpt-6.1-terra","displayName":"GPT-6.1 Terra","hidden":false,"isDefault":false},{"id":"hidden-model","displayName":"Hidden","hidden":true,"isDefault":false}],"nextCursor":null}}"#;

/// Lists models through a fake app-server answering `response`, counting unknown-effort warnings.
async fn list_with(response: &Value) -> (Vec<AdapterModel>, usize) {
    let dir = tempdir().unwrap();
    let body = format!("{}\n", serde_json::to_string(response).unwrap());
    std::fs::write(dir.path().join("model-list.json"), body).unwrap();
    let fake = dir.path().join("codex");
    mainframe_runtime::test_support::write_shell_script(&fake, FAKE_APP_SERVER).unwrap();
    let (subscriber, events) = LogCapture::install();
    let _guard = tracing::subscriber::set_default(subscriber);
    let models = CodexAdapter::default()
        .refresh_catalog(Some(fake.to_str().unwrap().to_string()))
        .await
        .unwrap()
        .expect("probe returns a catalog");
    let warnings = LogCapture::events_with_reason(&events)
        .iter()
        .filter(|event| *event == &(tracing::Level::WARN, "unknown_effort".to_owned()))
        .count();
    (models, warnings)
}

#[tokio::test]
async fn probes_models_with_the_configured_executable_path() {
    let (models, _) = list_with(&serde_json::from_str(MODEL_LIST).unwrap()).await;

    assert_eq!(models.len(), 2);
    assert_eq!(models[0].id, "gpt-5.6-sol");
    assert_eq!(models[0].label, "GPT-5.6-Sol");
    assert_eq!(models[0].is_default, Some(true));
    assert_eq!(models[1].id, "gpt-6.1-terra");
    assert_eq!(models[1].label, "GPT-6.1 Terra");
    assert_eq!(models[1].context_window, Some(500_000));
}

/// `model/list` as codex-cli 0.177.1's app-server answered it, from an isolated home whose
/// `model_catalog_json` was the release's bundled catalog cut to two models, with
/// `persistent` and `future-effort` added to GPT-6.2-Sol.
const RECORDED_MODEL_LIST: &str = include_str!("fixtures/model-list-0.177.1.json");

#[tokio::test]
async fn unknown_efforts_keep_the_model_and_its_known_efforts() {
    use EffortLevel::{High, Low, Max, Medium, Ultra, Xhigh};
    let known = vec![Low, Medium, High, Xhigh, Max, Ultra];
    let recorded: Value = serde_json::from_str(RECORDED_MODEL_LIST).unwrap();
    let mut unknown_default = recorded.clone();
    unknown_default["result"]["data"][0]["defaultReasoningEffort"] = "persistent".into();
    let mut empty_list = recorded.clone();
    empty_list["result"]["data"][1]["supportedReasoningEfforts"] = json!([]);
    let mut only_unknown = recorded.clone();
    only_unknown["result"]["data"][1]["supportedReasoningEfforts"] =
        json!([{ "reasoningEffort": "persistent", "description": "" }]);
    let cases = [
        (
            "recorded 0.177.1",
            recorded,
            Some(Low),
            Some(known.clone()),
            2,
        ),
        (
            "unknown default",
            unknown_default,
            None,
            Some(known.clone()),
            2,
        ),
        ("empty list", empty_list, Some(Low), None, 2),
        ("only unknown", only_unknown, Some(Low), Some(vec![]), 3),
    ];
    for (name, response, sol_default, astra_efforts, warnings) in cases {
        let (models, warned) = list_with(&response).await;
        let ids: Vec<&str> = models.iter().map(|m| m.id.as_str()).collect();
        assert_eq!(ids, ["gpt-6.2-sol", "gpt-6.2-astra"], "{name}");
        assert_eq!(models[0].supported_efforts, Some(known.clone()), "{name}");
        assert_eq!(models[0].default_effort, sol_default, "{name}");
        assert_eq!(models[1].supported_efforts, astra_efforts, "{name}");
        assert_eq!(warned, warnings, "{name}");
    }
}
