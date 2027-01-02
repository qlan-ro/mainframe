use mainframe_db::NewNamedProject;
use mainframe_types::chat::{Chat, NewChat};
use serde_json::json;

use crate::git_test_support::{git, repository};

use super::super::support::Handoff;
use super::{LaunchWorkspace, OrchestrationPort, request, setup};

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
        folders: None,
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
        folders: None,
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
    repository(&root, "main");
    let wt = format!("{root}-detached");
    git(&root, &["worktree", "add", "-q", "--detach", &wt]);
    let canonical = std::fs::canonicalize(&wt)
        .unwrap()
        .to_string_lossy()
        .into_owned();
    let existing = LaunchWorkspace::ExistingWorktree {
        worktree_path: wt,
        folders: None,
    };
    bound(
        port.launch_chat(request(&project_id, &caller, existing))
            .await,
        &canonical,
    );
}

/// A working chat of a project with the linked `folders`, in the second one with the third added.
async fn caller_in_the_second_folder(h: &Handoff, folders: &[String; 3]) -> String {
    let linked = folders.to_vec();
    let create = move |d: &mainframe_db::DatabaseManager| {
        d.projects.create_named(&NewNamedProject {
            request_id: None,
            id: "several",
            name: "Several",
            managed_path: "/managed/several",
            folders: &linked,
        })
    };
    let project = h.ctx.core.db.call(create).await.unwrap();
    let chats = &h.ctx.chat.chat_manager;
    let new_chat = NewChat {
        project_id: project.id,
        adapter_id: "claude".into(),
        bound_project_path: Some(folders[1].clone()),
        input_folders: vec![folders[2].clone()],
        ..Default::default()
    };
    let caller = chats.create_chat(new_chat).await.unwrap().id;
    let sent = chats.send_message(&caller, "work", None, None).await;
    sent.unwrap();
    caller
}

#[tokio::test(flavor = "multi_thread")]
async fn a_task_works_in_its_callers_folder_when_the_project_has_several() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let folders = ["first", "second", "third"].map(|name| {
        let path = root.join(name);
        std::fs::create_dir(&path).unwrap();
        path.to_string_lossy().into_owned()
    });
    repository(&folders[0], "main");
    repository(&folders[1], "only-in-second");
    let worktree = |of: &str, name: &str| {
        let path = root.join(name).to_string_lossy().into_owned();
        git(of, &["worktree", "add", "-q", "-b", name, &path]);
        path
    };
    let (first_tree, second_tree) = (
        worktree(&folders[0], "of-first"),
        worktree(&folders[1], "of-second"),
    );
    let h = Handoff::parent(false, None).await;
    let caller = caller_in_the_second_folder(&h, &folders).await;
    let chats = &h.ctx.chat.chat_manager;
    let existing = |path: &str| json!({ "mode": "existing_worktree", "worktreePath": path });
    let new = json!({
        "mode": "new_worktree", "baseBranch": "only-in-second", "branchName": "fix"
    });
    let made = format!("{}/.worktrees/fix", folders[1]);
    let mode = |mode: &str| json!({ "mode": mode });
    let own = Some(&folders[1]);
    for (tool, workspace, runs_in, bound_to) in [
        ("delegate_task", mode("inherit"), &folders[1], own),
        ("delegate_task", new, &made, own),
        ("chat_launch", mode("inherit"), &folders[1], own),
        ("chat_launch", existing(&second_tree), &second_tree, own),
        ("chat_launch", existing(&first_tree), &first_tree, None),
        ("chat_launch", mode("project_root"), &folders[0], None),
    ] {
        let case = format!("{tool} {workspace}");
        let mut launch = json!({ "workspace": workspace });
        if tool == "delegate_task" {
            launch["task"] = json!("t");
        }
        let out = h.call(&caller, tool, launch).await;
        let child = out.get("chatId").or(out.get("childChatId")).unwrap();
        let child = child.as_str().unwrap();
        let path = chats.get_effective_path(child);
        assert_eq!(path.as_ref(), Some(runs_in), "{case}");
        let chat: Chat = chats.get_chat(child).unwrap();
        assert_eq!(chat.bound_project_path.as_ref(), bound_to, "{case}");
        let added = bound_to.map(|_| &folders[2..]);
        assert_eq!(chat.input_folders.as_deref(), added, "{case}");
    }
}

#[tokio::test]
async fn a_launch_that_failed_still_says_who_started_it() {
    let (ctx, port, project_id, caller) = setup().await;
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let root = root.to_string_lossy().into_owned();
    repository(&root, "main");
    git(&root, &["branch", "taken"]);
    let (id, path) = (project_id.clone(), root.clone());
    let place = move |db: &mainframe_db::DatabaseManager| {
        let set = "UPDATE projects SET path = ?1 WHERE id = ?2";
        Ok::<_, mainframe_db::DbError>(db.connection().execute(set, [path, id])?)
    };
    assert_eq!(ctx.core.db.call(place).await.unwrap(), 1);
    let taken = LaunchWorkspace::NewWorktree {
        base_branch: "main".into(),
        branch_name: "taken".into(),
        folders: None,
    };
    let failed = port.launch_chat(request(&project_id, &caller, taken)).await;
    assert!(failed.is_err());
    let creators = ctx.core.db.call(|db| {
        let mut rows = db
            .connection()
            .prepare("SELECT created_by_chat_id FROM chats WHERE status = 'archived'")?;
        let rows = rows.query_map([], |row| row.get::<_, Option<String>>(0))?;
        Ok::<_, mainframe_db::DbError>(rows.collect::<Result<Vec<_>, _>>()?)
    });
    assert_eq!(creators.await.unwrap(), [Some(caller)]);
}
