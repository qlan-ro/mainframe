use mainframe_types::adapter::EffortLevel::{High, Low, Medium, Xhigh};
use mainframe_types::model_choice::CliDefaults;
use serde_json::json;

use super::*;
use crate::ports::LaunchDefaults;
use crate::test_fixture::{finish, fixture};
use crate::test_support::{FakePort, announce, model};
use crate::tools::Tool;

/// Claude offers `default`, `plain` (no efforts) and `configured`.
fn with_models(port: &FakePort) {
    port.lock().adapters[0].models = vec![
        model("default", &[Low, High]),
        model("plain", &[]),
        model("configured", &[Medium]),
    ];
}

#[tokio::test]
async fn an_effort_the_resolved_model_lacks_creates_nothing_and_names_the_choices() {
    let f = fixture();
    with_models(&f.port);
    let provider = LaunchDefaults {
        model: Some("plain".into()),
        ..Default::default()
    };
    let cli = LaunchDefaults {
        cli: Some(CliDefaults {
            model: Some("configured".into()),
            effort: None,
        }),
        ..Default::default()
    };
    for (model, defaults, effort, message) in [
        (
            Some("default"),
            LaunchDefaults::default(),
            "max",
            "Model default does not support effort max. Supported: low, high.",
        ),
        (
            Some("plain"),
            LaunchDefaults::default(),
            "low",
            "Model plain has no reasoning effort setting. Omit effort.",
        ),
        (
            None,
            provider,
            "low",
            "Model plain has no reasoning effort setting. Omit effort.",
        ),
        (
            None,
            cli,
            "low",
            "Model configured does not support effort low. Supported: medium.",
        ),
    ] {
        f.port.update("parent", |c| c.model = None);
        f.port.lock().defaults.insert("claude".into(), defaults);
        let args = json!({ "task": "t", "model": model, "effort": effort });
        let err = Tool::DelegateTask.run(&f.svc, &f.ctx, args).await;
        let err = err.unwrap_err();
        assert_eq!(err.code, ErrorCode::EffortUnsupported, "{message}");
        assert_eq!(err.message, message);
    }
    assert!(f.port.lock().launched.is_empty());
    assert!(f.tasks.all().is_empty());
}

#[tokio::test]
async fn a_task_reports_the_effort_its_child_ran_at_rather_than_the_one_asked_for() {
    // `ultracode` raises the child to xhigh whatever was asked.
    for ran_at in [Some(Low), Some(Xhigh), None] {
        let f = fixture();
        f.port.lock().send_runs_at = ran_at;
        let args = json!({ "task": "t", "effort": "low" });
        let out = Tool::DelegateTask.run(&f.svc, &f.ctx, args).await.unwrap();
        assert_eq!(f.port.lock().launched[0].effort, Some(Low));
        assert_eq!(out["effort"], json!(ran_at));

        let child = out["childChatId"].as_str().unwrap();
        finish(&f, child, "done").await;
        // The session, and with it the live answer, is gone once offloaded.
        f.port.update(child, |c| c.effort = None);
        let args = json!({ "taskId": out["taskId"] });
        let status = Tool::TaskStatus.run(&f.svc, &f.ctx, args).await.unwrap();
        assert_eq!(status["effort"], json!(ran_at));
    }
}

#[tokio::test]
async fn a_delivered_result_carries_the_effort_when_it_is_known() {
    for (ran_at, tag) in [
        (Some(Xhigh), "status=\"completed\" effort=\"xhigh\">"),
        (None, "status=\"completed\">"),
    ] {
        let f = fixture();
        f.port.lock().send_runs_at = ran_at;
        let out = crate::test_fixture::delegate(&f, &f.ctx, "t").await;
        finish(&f, out["childChatId"].as_str().unwrap(), "done").await;
        f.port.update("parent", |c| c.working = false);
        announce(&f.svc, "parent").await;
        let (_, body) = f.port.lock().sent.last().cloned().unwrap();
        assert!(body.contains(tag), "{body}");
        assert_eq!(
            mainframe_types::task_result::task_results(&body),
            [out["taskId"].as_str().unwrap()]
        );
    }
}
