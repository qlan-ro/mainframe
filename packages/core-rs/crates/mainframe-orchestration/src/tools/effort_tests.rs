use mainframe_types::adapter::EffortLevel::{High, Low, Medium, Xhigh};
use serde_json::json;

use super::*;
use crate::ports::LaunchDefaults;
use crate::test_fixture::{Fixture, finish, fixture};
use crate::test_support::{FakePort, announce, model};
use crate::tools::Tool;

/// Claude recommends `default`, which a workspace may overrule; `alias` runs `concrete`.
fn with_models(port: &FakePort) {
    let mut default = model("default", &[Low, High]);
    default.is_default = Some(true);
    let mut alias = model("alias", &[Medium]);
    alias.resolved_model = Some("concrete".into());
    port.lock().adapters[0].models = vec![default, model("plain", &[]), alias];
}

/// Who names the model of a child: the call, the provider settings, or the CLI in the workspace.
struct Choice(
    Option<&'static str>,
    Option<&'static str>,
    Option<&'static str>,
);

async fn delegate(choice: Choice, effort: &str) -> (Fixture, Result<serde_json::Value, ToolError>) {
    let Choice(asked, provider, cli) = choice;
    let f = fixture();
    with_models(&f.port);
    f.port.update("parent", |c| c.model = None);
    let defaults = LaunchDefaults {
        model: provider.map(str::to_string),
        ..Default::default()
    };
    f.port.lock().defaults.insert("claude".into(), defaults);
    if let Some(cli) = cli {
        let models = &mut f.port.lock().cli_models;
        models.insert("claude".into(), cli.into());
    }
    let args = json!({ "task": "t", "model": asked, "effort": effort });
    let out = Tool::DelegateTask.run(&f.svc, &f.ctx, args).await;
    (f, out)
}

#[tokio::test]
async fn an_effort_the_resolved_model_lacks_creates_nothing_and_names_the_choices() {
    for (choice, effort, message) in [
        (
            Choice(Some("plain"), None, None),
            "low",
            "Model plain has no reasoning effort setting. Omit effort.",
        ),
        (
            Choice(None, Some("plain"), None),
            "low",
            "Model plain has no reasoning effort setting. Omit effort.",
        ),
        (
            Choice(Some("default"), None, Some("plain")),
            "low",
            "Model plain has no reasoning effort setting. Omit effort.",
        ),
        (
            Choice(None, None, Some("concrete")),
            "low",
            "Model alias does not support effort low. Supported: medium.",
        ),
        (
            Choice(None, None, Some("private")),
            "low",
            "The efforts of model private on adapter claude are unknown. Omit effort or name a model from capabilities.",
        ),
        (
            Choice(Some("default"), None, None),
            "low",
            "The model adapter claude is configured for could not be read, so effort low cannot be checked. Omit effort or name a model from capabilities.",
        ),
    ] {
        let (f, out) = delegate(choice, effort).await;
        let err = out.unwrap_err();
        assert_eq!(err.code, ErrorCode::EffortUnsupported, "{message}");
        assert_eq!(err.message, message);
        assert!(f.port.lock().launched.is_empty(), "{message}");
        assert!(f.tasks.all().is_empty(), "{message}");
    }
}

#[tokio::test]
async fn the_child_is_fixed_to_the_model_its_effort_was_checked_against() {
    for (case, choice, expected) in [
        (
            "provider setting",
            Choice(None, Some("alias"), None),
            "alias",
        ),
        (
            "the CLI's",
            Choice(None, None, Some("concrete")),
            "concrete",
        ),
        (
            "the CLI's, for the `default` entry",
            Choice(Some("default"), None, Some("concrete[1m]")),
            "concrete[1m]",
        ),
    ] {
        let (f, out) = delegate(choice, "medium").await;
        out.unwrap();
        let launched = f.port.lock().launched[0].clone();
        assert_eq!(launched.model.as_deref(), Some(expected), "{case}");
        assert_eq!(launched.effort, Some(Medium), "{case}");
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
        let cli = ("claude".into(), "default".into());
        f.port.lock().cli_models.extend([cli]);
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
