use std::process::Command;

use super::{LaunchWorkspace, OrchestrationPort, request, setup};

fn git(dir: &str, args: &[&str]) {
    let out = Command::new("git")
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
}

fn bound(
    result: Result<
        mainframe_orchestration::ports::ChatView,
        mainframe_orchestration::errors::PortError,
    >,
    want: &str,
) {
    let chat = result.unwrap();
    assert_eq!(
        chat.worktree_path.as_deref(),
        Some(want),
        "chat dropped its worktree and would run in the project root"
    );
    assert_eq!(chat.branch_name, None);
}

#[tokio::test]
async fn a_shared_launch_without_a_branch_keeps_the_worktree() {
    let (_ctx, port, project_id, caller) = setup().await;
    let wt = std::env::temp_dir().join(format!("mf-wt-{}", nanoid::nanoid!()));
    std::fs::create_dir_all(&wt).unwrap();
    let wt = wt.to_string_lossy().into_owned();
    let shared = LaunchWorkspace::Shared {
        worktree_path: Some(wt.clone()),
        branch_name: None,
    };
    bound(
        port.launch_chat(request(&project_id, &caller, shared))
            .await,
        &wt,
    );
}

#[tokio::test]
async fn a_shared_launch_with_a_branch_keeps_the_worktree() {
    let (_ctx, port, project_id, caller) = setup().await;
    let wt = std::env::temp_dir().join(format!("mf-wt-{}", nanoid::nanoid!()));
    std::fs::create_dir_all(&wt).unwrap();
    let wt = wt.to_string_lossy().into_owned();
    let shared = LaunchWorkspace::Shared {
        worktree_path: Some(wt.clone()),
        branch_name: Some("feat".into()),
    };
    let chat = port
        .launch_chat(request(&project_id, &caller, shared))
        .await
        .unwrap();
    assert_eq!(chat.worktree_path.as_deref(), Some(wt.as_str()));
}

#[tokio::test]
async fn an_existing_detached_worktree_launch_keeps_the_worktree() {
    let (ctx, port, project_id, caller) = setup().await;
    let id = project_id.clone();
    let root = ctx
        .core
        .db
        .call(move |d| d.projects.get(&id))
        .await
        .unwrap()
        .unwrap()
        .path;
    git(&root, &["init", "-q", "-b", "main"]);
    let identity = [
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@t",
        "-c",
        "commit.gpgsign=false",
    ];
    git(
        &root,
        &[
            &identity[..],
            &["commit", "-q", "--allow-empty", "-m", "init"],
        ]
        .concat(),
    );
    let wt = format!("{root}-detached");
    git(&root, &["worktree", "add", "-q", "--detach", &wt]);
    let canonical = std::fs::canonicalize(&wt)
        .unwrap()
        .to_string_lossy()
        .into_owned();
    let existing = LaunchWorkspace::ExistingWorktree { worktree_path: wt };
    bound(
        port.launch_chat(request(&project_id, &caller, existing))
            .await,
        &canonical,
    );
}
