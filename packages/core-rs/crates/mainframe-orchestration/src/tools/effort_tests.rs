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
    let configured = |model: &str| {
        Some(CliDefaults {
            model: Some(model.into()),
            effort: None,
        })
    };
    for (model, provider, cli, effort, message) in [
        (
            Some("default"),
            None,
            None,
            "max",
            "Model default does not support effort max. Supported: low, high.",
        ),
        (
            Some("plain"),
            None,
            None,
            "low",
            "Model plain has no reasoning effort setting. Omit effort.",
        ),
        (
            None,
            Some("plain"),
            None,
            "low",
            "Model plain has no reasoning effort setting. Omit effort.",
        ),
        (
            None,
            None,
            configured("configured"),
            "low",
            "Model configured does not support effort low. Supported: medium.",
        ),
        (
            None,
            None,
            configured("private"),
            "low",
            "The efforts of model private on adapter claude are unknown. Omit effort or name a model from capabilities.",
        ),
        (
            None,
            None,
            None,
            "low",
            "The model adapter claude is configured for could not be read, so effort low cannot be checked. Omit effort or name a model from capabilities.",
        ),
    ] {
        let f = fixture();
        with_models(&f.port);
        f.port.update("parent", |c| c.model = None);
        let defaults = LaunchDefaults {
            model: provider.map(str::to_string),
            ..Default::default()
        };
        f.port.lock().defaults.insert("claude".into(), defaults);
        f.port.lock().cli.insert("claude".into(), cli);
        let args = json!({ "task": "t", "model": model, "effort": effort });
        let err = Tool::DelegateTask.run(&f.svc, &f.ctx, args).await;
        let err = err.unwrap_err();
        assert_eq!(err.code, ErrorCode::EffortUnsupported, "{message}");
        assert_eq!(err.message, message);
        assert!(f.port.lock().launched.is_empty(), "{message}");
        assert!(f.tasks.all().is_empty(), "{message}");
    }
}

#[tokio::test]
async fn the_child_is_fixed_to_the_model_its_effort_was_checked_against() {
    for (case, provider, cli, effort, expected) in [
        (
            "the provider setting",
            Some("configured"),
            None,
            Medium,
            Some("configured"),
        ),
        (
            "the CLI's model",
            None,
            Some("configured"),
            Medium,
            Some("configured"),
        ),
        ("a CLI that reports none", None, None, High, None),
    ] {
        let f = fixture();
        with_models(&f.port);
        f.port.lock().adapters[0].models[0].is_default = Some(true);
        f.port.update("parent", |c| c.model = None);
        let defaults = LaunchDefaults {
            model: provider.map(str::to_string),
            ..Default::default()
        };
        let cli = CliDefaults {
            model: cli.map(str::to_string),
            effort: None,
        };
        f.port.lock().defaults.insert("claude".into(), defaults);
        f.port.lock().cli.insert("claude".into(), Some(cli));
        let args = json!({ "task": "t", "effort": effort });
        Tool::DelegateTask.run(&f.svc, &f.ctx, args).await.unwrap();
        let launched = f.port.lock().launched[0].clone();
        assert_eq!(launched.model.as_deref(), expected, "{case}");
        assert_eq!(launched.effort, Some(effort), "{case}");
    }
}

#[tokio::test]
async fn a_task_keeps_the_last_effort_its_child_was_known_to_run_at() {
    // Each step is what the child's session reports after another turn.
    for (case, reports, expected) in [
        ("as asked", vec![Some(Some(Low))], Some(Low)),
        ("raised by ultracode", vec![Some(Some(Xhigh))], Some(Xhigh)),
        ("unknown", vec![Some(None)], None),
        (
            "a later turn at an unknown effort",
            vec![Some(Some(Low)), Some(None)],
            None,
        ),
        ("offloaded since", vec![Some(Some(Low)), None], Some(Low)),
    ] {
        let f = fixture();
        f.port.lock().send_runs_at = reports[0];
        let args = json!({ "task": "t", "effort": "low" });
        let out = Tool::DelegateTask.run(&f.svc, &f.ctx, args).await.unwrap();
        assert_eq!(f.port.lock().launched[0].effort, Some(Low), "{case}");
        assert_eq!(out["effort"], json!(reports[0].flatten()), "{case}");

        let child = out["childChatId"].as_str().unwrap();
        for report in reports {
            f.port.update(child, |c| c.effort = report);
            announce(&f.svc, child).await;
        }
        finish(&f, child, "done").await;
        let args = json!({ "taskId": out["taskId"] });
        let status = Tool::TaskStatus.run(&f.svc, &f.ctx, args).await.unwrap();
        assert_eq!(status["effort"], json!(expected), "{case}");
    }
}

#[tokio::test]
async fn a_delivered_result_carries_the_effort_when_it_is_known() {
    for (ran_at, tag) in [
        (Some(Xhigh), "status=\"completed\" effort=\"xhigh\">"),
        (None, "status=\"completed\">"),
    ] {
        let f = fixture();
        f.port.lock().send_runs_at = Some(ran_at);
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
