use mainframe_types::adapter::EffortLevel;
use serde_json::json;

use super::*;
use crate::errors::ErrorCode;
use crate::input::golden::{fixture_keys, schema_properties};
use crate::policy::{CREATION_LIMIT, MAX_DEPTH};
use crate::ports::LaunchWorkspace;
use crate::test_support::{FakePort, service_with};

fn working_caller(port: &FakePort, mode: ExecutionMode) {
    let mut caller = port.add_chat("caller");
    caller.working = true;
    caller.permission_mode = mode;
    caller.worktree_path = Some("/wt".into());
    port.put(caller);
}

#[test]
fn schema_matches_the_input_struct() {
    let accept = json!({
        "projectId": "p", "prompt": "go", "title": "t", "adapterId": "claude",
        "model": "default", "effort": "low", "permissionMode": "default", "planMode": false,
        "workspace": { "mode": "new_worktree", "baseBranch": "main", "branchName": "feat/x" },
        "reportBack": false
    });
    assert_eq!(
        schema_properties(&definition().input_schema),
        fixture_keys(&accept)
    );
    assert!(parse_args::<Input>(accept).is_ok());
    assert!(parse_args::<Input>(json!({ "prompt": "" })).is_err());
    assert!(parse_args::<Input>(json!({ "permissionMode": "root" })).is_err());
    assert!(parse_args::<Input>(json!({ "workspace": { "mode": "x" } })).is_err());
    assert!(parse_args::<Input>(json!({ "workspace": { "mode": "inherit", "y": 1 } })).is_err());
}

#[tokio::test]
async fn launches_with_caller_defaults_and_wraps_the_prompt() {
    let port = FakePort::new();
    working_caller(&port, ExecutionMode::AcceptEdits);
    let (svc, ctx) = service_with(port.clone(), "caller");
    port.lock().send_runs_at = Some(Some(EffortLevel::Low));
    let cli = ("claude".into(), "default".into());
    port.lock().cli_models.extend([cli]);
    let args = json!({ "prompt": "review it", "effort": "low" });
    let out = run(&svc, &ctx, args).await.unwrap();
    assert_eq!(out["effort"], "low");
    assert_eq!(out["promptDelivery"], "started");
    assert_eq!(out["permissionMode"], "acceptEdits");
    let state = port.lock();
    let request = &state.launched[0];
    assert_eq!(request.created_by_chat_id, "caller");
    assert_eq!(request.workspace, LaunchWorkspace::ProjectRoot);
    assert_eq!(request.effort, Some(EffortLevel::Low));
    let (target, body) = &state.sent[0];
    assert_eq!(target, out["chatId"].as_str().unwrap());
    assert!(body.starts_with("<mainframe-agent-message from=\"caller\" kind=\"launch\">"));
}

#[tokio::test]
async fn refuses_escalation_idle_callers_and_bad_adapters() {
    let port = FakePort::new();
    working_caller(&port, ExecutionMode::Default);
    let (svc, ctx) = service_with(port.clone(), "caller");
    let err = run(&svc, &ctx, json!({ "permissionMode": "yolo" }))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::PermissionModeEscalationDenied);
    let err = run(&svc, &ctx, json!({ "adapterId": "nope" }))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::AdapterUnavailable);
    let err = run(&svc, &ctx, json!({ "model": "huge" }))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::ModelUnavailable);
    let err = run(&svc, &ctx, json!({ "effort": "max" }))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::EffortUnsupported);
    port.update("caller", |c| c.working = false);
    let err = run(&svc, &ctx, json!({})).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::CallerNotActive);
    assert!(port.lock().launched.is_empty());
}

#[tokio::test]
async fn inherit_shares_the_callers_worktree_and_bad_paths_are_rejected() {
    let port = FakePort::new();
    working_caller(&port, ExecutionMode::Default);
    let (svc, ctx) = service_with(port.clone(), "caller");
    run(&svc, &ctx, json!({ "workspace": { "mode": "inherit" } }))
        .await
        .unwrap();
    let shared = port.lock().launched[0].workspace.clone();
    assert_eq!(
        shared,
        LaunchWorkspace::Shared {
            worktree_path: Some("/wt".into()),
            branch_name: None,
            folders: None,
        }
    );
    let bad = json!({ "workspace": { "mode": "existing_worktree", "worktreePath": "/bad" } });
    let err = run(&svc, &ctx, bad).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::WorkspaceInvalid);
    let missing = json!({ "workspace": { "mode": "new_worktree", "branchName": "x" } });
    let err = run(&svc, &ctx, missing).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::WorkspaceInvalid);
}

#[tokio::test]
async fn depth_and_rate_limits_hold() {
    let port = FakePort::new();
    working_caller(&port, ExecutionMode::Default);
    let mut previous = "caller".to_string();
    for i in 0..MAX_DEPTH {
        let id = format!("deep{i}");
        let mut chat = port.add_chat(&id);
        chat.created_by_chat_id = Some(previous.clone());
        chat.working = true;
        port.put(chat);
        previous = id;
    }
    let (svc, ctx) = service_with(port.clone(), &previous);
    let err = run(&svc, &ctx, json!({})).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::DepthLimitExceeded);

    let (svc, ctx) = service_with(port, "caller");
    for _ in 0..CREATION_LIMIT {
        run(&svc, &ctx, json!({})).await.unwrap();
    }
    let err = run(&svc, &ctx, json!({})).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::RateLimited);
}

#[tokio::test]
async fn a_stop_during_launch_retires_the_chat_before_the_first_prompt() {
    let port = FakePort::new();
    working_caller(&port, ExecutionMode::Default);
    let (svc, ctx) = service_with(port.clone(), "caller");
    let caller = svc.clone();
    port.lock().after_launch = Some(std::sync::Arc::new(move || caller.mark_stopping("caller")));

    let err = run(&svc, &ctx, json!({ "prompt": "go" }))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::CallerNotActive);
    assert!(port.lock().sent.is_empty());
    assert_eq!(port.lock().retired, [("launched1".into(), false)]);
}

#[tokio::test]
async fn failed_first_prompt_retires_only_the_new_worktree() {
    for (mode, delete) in [
        (json!({ "mode": "inherit" }), false),
        (
            json!({ "mode": "new_worktree", "baseBranch": "main", "branchName": "x" }),
            true,
        ),
    ] {
        let port = FakePort::new();
        working_caller(&port, ExecutionMode::Default);
        let (svc, ctx) = service_with(port.clone(), "caller");
        port.lock().send_fails.insert("launched1".into());
        let args = json!({ "prompt": "go", "workspace": mode });
        let err = run(&svc, &ctx, args).await.unwrap_err();
        assert_eq!(err.code, ErrorCode::OrchestrationError);
        assert_eq!(port.lock().retired, [("launched1".into(), delete)]);
    }
}

#[tokio::test]
async fn messages_to_a_chat_whose_worktree_is_being_set_up_wait_in_order() {
    let port = FakePort::new();
    working_caller(&port, ExecutionMode::Default);
    let (svc, ctx) = service_with(port.clone(), "caller");
    let (done, setup) = tokio::sync::watch::channel(false);
    port.lock().setup = Some(setup);
    let out = run(&svc, &ctx, json!({ "prompt": "first" })).await.unwrap();
    assert_eq!(out["promptDelivery"], "queued");
    let args = json!({ "chatId": out["chatId"], "message": "second" });
    let send = crate::tools::Tool::ChatSend.run(&svc, &ctx, args);
    assert_eq!(send.await.unwrap()["delivery"], "queued");
    svc.try_flush(out["chatId"].as_str().unwrap()).await;
    assert!(port.lock().sent.is_empty());

    done.send_replace(true);
    let sent = tokio::time::timeout(std::time::Duration::from_secs(5), async {
        while port.lock().sent.is_empty() {
            tokio::task::yield_now().await;
        }
    });
    sent.await.expect("nothing was sent");
    let state = port.lock();
    let body = &state.sent[0].1;
    let order = [body.find("first"), body.find("second")];
    assert!(order[0].is_some() && order[0] < order[1], "{body}");
}
