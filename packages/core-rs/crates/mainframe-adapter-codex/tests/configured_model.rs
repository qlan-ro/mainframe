#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::model_support;

use mainframe_adapter_api::{Adapter, AdapterSession};
use mainframe_adapter_codex::CodexAdapter;
use mainframe_types::adapter::EffortLevel;
use mainframe_types::model_choice::CliDefaults;
use model_support::{Fixture, Start};
use serde_json::Value;

#[tokio::test]
async fn configured_model_uses_the_selected_cli_configuration() {
    let fixture = Fixture::new();
    let model = CodexAdapter::default()
        .configured_model(fixture.project(), Some(fixture.executable()))
        .await;
    assert_eq!(model.as_deref(), Some("cli-configured"));
    assert!(
        !fixture
            .requests()
            .iter()
            .any(|v| v["method"] == "turn/start")
    );
}

fn sent<'a>(requests: &'a [Value], method: &str) -> Vec<&'a Value> {
    requests.iter().filter(|v| v["method"] == method).collect()
}

#[tokio::test]
async fn inherited_resume_replaces_the_saved_thread_model_with_cli_configuration() {
    for (name, start) in [
        ("first prompt resumes", Start::Resume),
        ("eager open resumes", Start::Open { saved: true }),
    ] {
        let fixture = Fixture::new();
        let session = fixture.start("default", start, None).await.unwrap();
        session
            .send_message("hello".into(), vec![], None)
            .await
            .unwrap();
        let requests = fixture.requests();
        let resumes = sent(&requests, "thread/resume");
        assert_eq!(resumes.len(), 1, "{name}");
        assert_eq!(resumes[0]["params"]["model"], "cli-configured", "{name}");
        assert_eq!(
            sent(&requests, "turn/start")[0]["params"]["collaborationMode"]["settings"]["model"],
            "cli-configured",
            "{name}"
        );
        session.kill().await.unwrap();
    }
}

#[tokio::test]
async fn eager_open_probes_the_cli_only_for_an_inherited_resume() {
    for (name, model, saved, resumed_with) in [
        (
            "named choice",
            "saved-chat-model",
            true,
            Some("saved-chat-model"),
        ),
        ("no saved thread", "default", false, None),
    ] {
        let fixture = Fixture::new();
        let session = fixture
            .start(model, Start::Open { saved }, None)
            .await
            .unwrap();
        let requests = fixture.requests();
        assert!(sent(&requests, "config/read").is_empty(), "{name}");
        let resumes = sent(&requests, "thread/resume");
        assert_eq!(
            resumes
                .first()
                .map(|r| r["params"]["model"].as_str().unwrap()),
            resumed_with,
            "{name}"
        );
        session.kill().await.unwrap();
    }
}

#[tokio::test]
async fn eager_open_fails_without_resuming_when_the_cli_model_is_unknown() {
    let fixture = Fixture::new();
    fixture.flag("no-config");
    fixture.flag("missing-model");
    let opened = fixture
        .start("default", Start::Open { saved: true }, None)
        .await;
    assert!(opened.is_err());
    assert!(sent(&fixture.requests(), "thread/resume").is_empty());
}

#[tokio::test]
async fn pending_switch_reports_the_live_model_until_the_next_turn() {
    let fixture = Fixture::new();
    let session = fixture.session("chat-selected", false).await;
    assert_eq!(session.effective_model().await, None);
    session
        .send_message("hello".into(), vec![], None)
        .await
        .unwrap();
    assert_eq!(
        session.effective_model().await.as_deref(),
        Some("chat-selected")
    );
    session.set_model("other-model".into()).await.unwrap();
    assert_eq!(
        session.effective_model().await.as_deref(),
        Some("chat-selected")
    );
    session
        .send_message("next".into(), vec![], None)
        .await
        .unwrap();
    assert_eq!(
        session.effective_model().await.as_deref(),
        Some("other-model")
    );
    session.set_model("default".into()).await.unwrap();
    assert_eq!(
        session.effective_model().await.as_deref(),
        Some("other-model")
    );
    session
        .send_message("inherited".into(), vec![], None)
        .await
        .unwrap();
    assert_eq!(
        session.effective_model().await.as_deref(),
        Some("cli-configured")
    );
    session.kill().await.unwrap();
}

#[tokio::test]
async fn no_configured_model_is_resolved_by_the_cli_without_starting_a_turn() {
    let fixture = Fixture::new();
    fixture.flag("no-config");
    let model = CodexAdapter::default()
        .configured_model(fixture.project(), Some(fixture.executable()))
        .await;
    assert_eq!(model.as_deref(), Some("cli-native"));
    let requests = fixture.requests();
    let start = requests
        .iter()
        .find(|v| v["method"] == "thread/start")
        .unwrap();
    assert_eq!(start["params"]["ephemeral"], true);
    assert!(start["params"].get("model").is_none());
    assert!(!requests.iter().any(|v| v["method"] == "turn/start"));
}

#[tokio::test]
async fn explicit_model_survives_switch_stop_and_resume() {
    let fixture = Fixture::new();
    let first = fixture.session("first-model", false).await;
    first
        .send_message("hello".into(), vec![], None)
        .await
        .unwrap();
    first.set_model("saved-chat-model".into()).await.unwrap();
    first.kill().await.unwrap();
    let resumed = fixture.session("saved-chat-model", true).await;
    resumed
        .send_message("resume".into(), vec![], None)
        .await
        .unwrap();
    assert_eq!(
        resumed.effective_model().await.as_deref(),
        Some("saved-chat-model")
    );
    let requests = fixture.requests();
    let resume = requests
        .iter()
        .find(|v| v["method"] == "thread/resume")
        .unwrap();
    assert_eq!(resume["params"]["model"], "saved-chat-model");
    resumed.kill().await.unwrap();
}

#[tokio::test]
async fn inherited_new_session_never_sends_the_default_sentinel_to_codex() {
    let fixture = Fixture::new();
    let session = fixture.session("default", false).await;
    session
        .send_message("hello".into(), vec![], None)
        .await
        .unwrap();
    let requests = fixture.requests();
    let start = requests
        .iter()
        .find(|v| v["method"] == "thread/start")
        .unwrap();
    assert!(start["params"].get("model").is_none());
    assert_eq!(
        session.effective_model().await.as_deref(),
        Some("cli-configured")
    );
    session.kill().await.unwrap();
}

#[tokio::test]
async fn inherited_fork_keeps_the_cli_configuration_on_later_turns() {
    let fixture = Fixture::new();
    let session = fixture.fork_session("default").await;
    session
        .send_message("first".into(), vec![], None)
        .await
        .unwrap();
    assert_eq!(
        session.effective_model().await.as_deref(),
        Some("cli-configured")
    );
    session
        .send_message("second".into(), vec![], None)
        .await
        .unwrap();
    assert_eq!(
        session.effective_model().await.as_deref(),
        Some("cli-configured")
    );
    session.kill().await.unwrap();
}

#[tokio::test]
async fn inherited_model_without_a_cli_report_never_uses_a_provider_catalog_hint() {
    let fixture = Fixture::new();
    fixture.flag("missing-model");
    let session = fixture.session_with_hint("default", "provider-hint").await;
    assert!(
        session
            .send_message("hello".into(), vec![], None)
            .await
            .is_err()
    );
    assert!(
        !fixture
            .requests()
            .iter()
            .any(|v| v["method"] == "turn/start")
    );
    session.kill().await.unwrap();
}

#[tokio::test]
async fn cli_defaults_name_the_model_codex_runs_and_fail_when_it_cannot_tell() {
    let read = async |fixture: &Fixture| {
        CodexAdapter::default()
            .cli_defaults(fixture.project(), Some(fixture.executable()))
            .await
    };
    let fixture = Fixture::new();
    let configured = CliDefaults {
        model: Some("cli-configured".into()),
        effort: Some(EffortLevel::High),
    };
    assert_eq!(read(&fixture).await.unwrap(), configured);
    fixture.flag("unknown-effort");
    let unknown_effort = CliDefaults {
        effort: None,
        ..configured
    };
    assert_eq!(read(&fixture).await.unwrap(), unknown_effort);
    fixture.flag("no-config");
    let native = CliDefaults {
        model: Some("cli-native".into()),
        effort: None,
    };
    assert_eq!(read(&fixture).await.unwrap(), native);
    for failure in ["missing-model", "handshake-error"] {
        fixture.flag(failure);
        assert!(read(&fixture).await.is_err(), "{failure}");
    }
}
