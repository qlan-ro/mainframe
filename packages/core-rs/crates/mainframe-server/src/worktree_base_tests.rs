use std::sync::Arc;

use mainframe_orchestration::ports::{LaunchRequest, LaunchWorkspace, OrchestrationPort};
use mainframe_types::chat::{Chat, NewChat};
use mainframe_types::settings::ExecutionMode;

use crate::automations_deps::{AgentChatPort, ChatManagerPort};
use crate::chat_test_support::StubAdapter;
use crate::ctx::AppCtx;
use crate::orchestration_deps::DaemonOrchestrationPort;

pub(crate) async fn project() -> (Arc<AppCtx>, String, tempfile::TempDir) {
    let repo = tempfile::tempdir().unwrap();
    for args in [
        &["init", "-b", "release"][..],
        &[
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.invalid",
            // Hermetic against a global `commit.gpgsign`, which shells out to gpg.
            "-c",
            "commit.gpgsign=false",
            "commit",
            "--allow-empty",
            "-m",
            "initial",
        ],
    ] {
        let output = std::process::Command::new("git")
            .args(args)
            .current_dir(repo.path())
            .output()
            .unwrap();
        assert!(output.status.success(), "{output:?}");
    }
    std::fs::write(repo.path().join(".git/info/exclude"), ".worktrees/\n").unwrap();
    let ctx = AppCtx::test_ctx();
    ctx.core
        .adapter_registry
        .register(StubAdapter::new("claude", false));
    let path = repo.path().to_str().unwrap().to_owned();
    let id = ctx
        .core
        .db
        .call(move |d| d.projects.create(&path, None))
        .await
        .unwrap()
        .id;
    (ctx, id, repo)
}

pub(crate) async fn stored_chat(ctx: &AppCtx, id: &str) -> Chat {
    let id = id.to_string();
    ctx.core
        .db
        .call(move |d| d.chats.get(&id))
        .await
        .unwrap()
        .unwrap()
}

#[tokio::test]
async fn orchestration_launch_persists_the_creation_base() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "orchestration_launch_persists_the_creation_base",
    ) {
        return;
    }
    let (ctx, project_id, repo) = project().await;
    let caller = NewChat {
        project_id: project_id.clone(),
        adapter_id: "claude".into(),
        ..Default::default()
    };
    let caller = ctx.core.db.call(move |db| db.chats.create(&caller)).await;
    let caller = caller.unwrap().id;
    let unusual = "fix/#123+@types-căutare";
    let created = std::process::Command::new("git")
        .args(["branch", unusual])
        .current_dir(repo.path())
        .status();
    assert!(created.unwrap().success());
    let port = DaemonOrchestrationPort::new(
        ctx.chat.chat_manager.clone(),
        ctx.core.db.clone(),
        ctx.core.adapter_registry.clone(),
        ctx.core.broadcast.clone(),
    );
    let launch = |base: &str, branch: &str| {
        port.launch_chat(LaunchRequest {
            project_id: project_id.clone(),
            adapter_id: "claude".into(),
            model: None,
            effort: None,
            fast: None,
            permission_mode: ExecutionMode::Default,
            plan_mode: false,
            title: None,
            workspace: LaunchWorkspace::NewWorktree {
                base_branch: base.into(),
                branch_name: branch.into(),
                folders: None,
            },
            created_by_chat_id: caller.clone(),
            parent_chat_id: None,
        })
    };
    for (base, branch) in [("release", "launch/review"), (unusual, "launch/unusual")] {
        let launched = launch(base, branch).await.unwrap();
        let chat = stored_chat(&ctx, &launched.id).await;
        assert_eq!(chat.branch_name.as_deref(), Some(branch));
        assert_eq!(chat.base_branch.as_deref(), Some(base));
    }
    let missing = launch("fix/#124", "launch/missing").await.unwrap_err();
    assert!(missing.to_string().contains("does not exist"), "{missing}");
}

#[tokio::test]
async fn automation_records_the_creation_base_and_omits_it_on_reuse() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "automation_records_the_creation_base_and_omits_it_on_reuse",
    ) {
        return;
    }
    let (ctx, project_id, _repo) = project().await;
    let port = ChatManagerPort::new(
        ctx.chat.chat_manager.clone(),
        ctx.core.adapter_registry.clone(),
    );
    for (run_id, expected_base) in [("run-1", Some("release")), ("run-2", None)] {
        let id = port
            .create_chat(
                &project_id,
                "claude",
                None,
                None,
                Some("auto/review"),
                run_id,
            )
            .await
            .unwrap();
        port.enable_or_reuse_worktree(&id, "release", "auto/review")
            .await
            .unwrap();
        let chat = stored_chat(&ctx, &id).await;
        assert_eq!(chat.branch_name.as_deref(), Some("auto/review"));
        assert_eq!(chat.base_branch.as_deref(), expected_base);
    }
}

#[tokio::test]
async fn runs_that_start_together_share_a_new_branch() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "runs_that_start_together_share_a_new_branch",
    ) {
        return;
    }
    let (ctx, project_id, _repo) = project().await;
    let port = ChatManagerPort::new(
        ctx.chat.chat_manager.clone(),
        ctx.core.adapter_registry.clone(),
    );
    let start = async |run_id: &str| {
        let branch = Some("auto/review");
        let created = port.create_chat(&project_id, "claude", None, None, branch, run_id);
        let id = created.await.unwrap();
        let enabled = port.enable_or_reuse_worktree(&id, "release", "auto/review");
        enabled.await.unwrap();
        stored_chat(&ctx, &id).await.worktree_path.unwrap()
    };

    let (first, second) = tokio::join!(start("run-1"), start("run-2"));

    let canonical = |path| std::fs::canonicalize(path).unwrap();
    assert_eq!(canonical(first), canonical(second));
}
