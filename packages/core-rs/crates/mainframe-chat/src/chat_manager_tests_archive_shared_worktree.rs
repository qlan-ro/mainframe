//! Archiving with `delete_worktree` while another live chat shares the worktree.
use super::*;
use mainframe_services::workspace::{WorktreeRemoval, forget_files, noted_worktree};

#[path = "chat_manager_tests_archive_stop.rs"]
mod archive_stop;

fn worktree_chat(id: &str, wt: &str) -> Chat {
    std::fs::create_dir_all("/tmp/test").expect("create the fake project dir");
    let mut c = test_chat(id);
    c.status = ChatStatus::Active;
    c.worktree_path = Some(wt.to_string());
    c.branch_name = Some("feat/shared".to_string());
    c.base_branch = Some("main".to_string());
    c
}

fn fake_worktree() -> (tempfile::TempDir, String) {
    let dir = tempfile::TempDir::new().unwrap();
    std::fs::create_dir(dir.path().join(".git")).unwrap();
    let path = dir.path().to_string_lossy().into_owned();
    (dir, path)
}

#[tokio::test]
async fn archiving_a_fork_with_delete_keeps_a_worktree_its_parent_still_uses() {
    let (_dir, wt) = fake_worktree();
    let parent = worktree_chat("parent", &wt);
    let mut fork = worktree_chat("fork", &wt);
    fork.parent_chat_id = Some(Some("parent".to_string()));
    let deps = FakeDeps::with_chats(vec![parent, fork]);
    let mgr = ChatManager::new(deps.clone());

    mgr.archive_chat("fork", true).await;

    let removed = deps.workspace.removed_worktrees.lock().unwrap().clone();
    assert!(
        removed.is_empty(),
        "removed a worktree the active parent chat is still bound to: {removed:?}"
    );
}

#[tokio::test]
async fn archiving_the_only_chat_on_a_worktree_with_delete_removes_it() {
    let (_dir, wt) = fake_worktree();
    let deps = FakeDeps::with_chats(vec![worktree_chat("solo", &wt)]);
    let mgr = ChatManager::new(deps.clone());

    mgr.archive_chat("solo", true).await;

    let removed = deps.workspace.removed_worktrees.lock().unwrap().clone();
    assert_eq!(removed.len(), 1, "{removed:?}");
    assert_eq!(removed[0].1, wt);
    assert_eq!(removed[0].2, "feat/shared");
}

fn says(text: &str) -> ChatMessage {
    ChatMessage {
        id: "m1".into(),
        chat_id: "solo".into(),
        r#type: ChatMessageType::Assistant,
        content: vec![MessageContent::Leaf(
            mainframe_types::content::LeafContent::Text {
                text: text.into(),
                parent_tool_use_id: None,
            },
        )],
        timestamp: "2026-01-01T00:00:00Z".into(),
        metadata: None,
    }
}

#[tokio::test]
async fn a_linked_report_git_ignores_outlives_the_worktree_and_one_that_cannot_be_read_keeps_it() {
    let (dir, wt) = fake_worktree();
    std::fs::remove_dir(dir.path().join(".git")).unwrap();
    let init = std::process::Command::new("git")
        .args(["init", "-q", &wt])
        .status();
    assert!(init.unwrap().success());
    let report = dir.path().join("report.html");
    std::fs::write(&report, "<p>12 cases").unwrap();
    let mut chat = worktree_chat("solo", &wt);
    chat.id = format!("solo-{}", std::process::id());
    chat.vendor_session_id = Some("s1".into());
    let id = chat.id.clone();
    let deps = FakeDeps::with_chats(vec![chat]);
    deps.set_history(vec![says("Details are in [the report](report.html).")]);
    let mgr = ChatManager::new(deps.clone());
    let kept = mgr.shared.deps.kept_files_dir(&id);

    std::fs::create_dir_all(kept.join("report.html")).unwrap();
    assert_eq!(
        mgr.archive_chat(&id, true).await,
        Some(WorktreeRemoval::LinkedFiles)
    );
    assert!(removed(&deps).is_empty());

    std::fs::remove_dir_all(&kept).unwrap();
    mgr.unarchive_chat(&id);
    assert_eq!(
        mgr.archive_chat(&id, true).await,
        Some(WorktreeRemoval::Removed)
    );
    let copy = std::fs::read_to_string(kept.join("report.html")).unwrap();
    let from = noted_worktree(&kept).await;
    forget_files(&kept).await.unwrap();
    assert_eq!(copy, "<p>12 cases");
    assert_eq!(from, Some(wt));
    assert!(!kept.exists());
    assert_eq!(noted_worktree(&kept).await, None);
}

fn removed(deps: &FakeDeps) -> Vec<(String, String, String)> {
    deps.workspace.removed_worktrees.lock().unwrap().clone()
}

fn kills(deps: &FakeDeps) -> Vec<String> {
    let order = deps.workspace.order.lock().unwrap();
    order
        .iter()
        .filter(|e| e.starts_with("kill:"))
        .cloned()
        .collect()
}

async fn archive_beside(other: Chat, wt: &str) -> (Option<WorktreeRemoval>, Arc<FakeDeps>) {
    let deps = FakeDeps::with_chats(vec![worktree_chat("leaving", wt), other]);
    let mgr = ChatManager::new(deps.clone());
    (mgr.archive_chat("leaving", true).await, deps)
}

#[tokio::test]
async fn a_worktree_shared_with_an_open_chat_is_kept_and_its_tasks_are_not_swept() {
    let (_dir, wt) = fake_worktree();

    let (removal, deps) = archive_beside(worktree_chat("child", &wt), &wt).await;

    assert_eq!(removal, Some(WorktreeRemoval::InUse));
    assert!(removed(&deps).is_empty());
    assert_eq!(kills(&deps), ["kill:leaving:no-wt"]);
}

#[tokio::test]
async fn an_ended_chat_or_one_in_another_project_still_holds_the_worktree() {
    let (_dir, wt) = fake_worktree();
    let mut ended = worktree_chat("ended", &wt);
    ended.status = ChatStatus::Ended;
    let mut elsewhere = worktree_chat("elsewhere", &wt);
    elsewhere.project_id = "p2".to_string();

    for other in [ended, elsewhere] {
        let (removal, deps) = archive_beside(other, &wt).await;
        assert_eq!(removal, Some(WorktreeRemoval::InUse));
        assert!(removed(&deps).is_empty());
    }
}

#[tokio::test]
async fn a_chat_bound_through_another_spelling_of_the_path_still_holds_the_worktree() {
    let (dir, wt) = fake_worktree();
    let alias = format!("{}-alias", dir.path().display());
    std::os::unix::fs::symlink(dir.path(), &alias).unwrap();

    let (removal, deps) = archive_beside(worktree_chat("aliased", &alias), &wt).await;
    std::fs::remove_file(&alias).unwrap();

    assert_eq!(removal, Some(WorktreeRemoval::InUse));
    assert!(removed(&deps).is_empty());
}

#[tokio::test]
async fn an_archived_chat_does_not_hold_the_worktree() {
    let (_dir, wt) = fake_worktree();
    let mut archived = worktree_chat("archived", &wt);
    archived.status = ChatStatus::Archived;

    let (removal, deps) = archive_beside(archived, &wt).await;

    assert_eq!(removal, Some(WorktreeRemoval::Removed));
    assert_eq!(removed(&deps).len(), 1);
    assert_eq!(
        kills(&deps),
        [
            "kill:leaving:no-wt".to_string(),
            format!("kill:leaving:{wt}")
        ]
    );
}

/// The sharing check runs again after teardown, so a chat that attached meanwhile keeps the worktree.
#[tokio::test]
async fn a_chat_that_attaches_during_teardown_keeps_the_worktree() {
    let (_dir, wt) = fake_worktree();
    let deps = FakeDeps::with_chats(vec![worktree_chat("leaving", &wt)]);
    *deps.workspace.opened_during_kill.lock().unwrap() = Some(worktree_chat("late", &wt));
    let mgr = ChatManager::new(deps.clone());

    let removal = mgr.archive_chat("leaving", true).await;

    assert_eq!(removal, Some(WorktreeRemoval::InUse));
    assert!(removed(&deps).is_empty());
}

#[tokio::test]
async fn archiving_without_delete_touches_no_worktree() {
    let (_dir, wt) = fake_worktree();
    let deps = FakeDeps::with_chats(vec![worktree_chat("solo", &wt)]);
    let mgr = ChatManager::new(deps.clone());

    assert_eq!(mgr.archive_chat("solo", false).await, None);

    assert!(removed(&deps).is_empty());
    assert_eq!(kills(&deps), ["kill:solo:no-wt"]);
}

#[tokio::test]
async fn disabling_a_draft_chats_worktree_keeps_one_another_chat_uses() {
    let (_dir, wt) = fake_worktree();
    let deps = FakeDeps::with_chats(vec![worktree_chat("other", &wt)]);
    let mgr = ChatManager::new(deps.clone());
    let draft = mgr
        .create_chat(NewChat {
            project_id: "p1".into(),
            adapter_id: "claude".into(),
            ..Default::default()
        })
        .await
        .unwrap();
    mgr.attach_worktree(&draft.id, &wt, Some("feat/shared"))
        .await
        .unwrap();

    mgr.disable_worktree(&draft.id).await.unwrap();

    assert_eq!(mgr.get_chat(&draft.id).unwrap().worktree_path, None);
    assert!(removed(&deps).is_empty());
}

fn moved(mut chat: Chat, arrived: Option<&str>) -> Chat {
    chat.moved = Some(mainframe_types::session_move::MovedTo {
        to: "worker:studio".to_string(),
        chat_id: arrived.map(str::to_string),
    });
    chat
}

/// What `stop_moved_source` stops in the worktree a moved chat leaves, beside `other`.
async fn stopped_beside(other: Option<Chat>, wt: &str) -> Vec<String> {
    let mut chats = vec![moved(worktree_chat("left", wt), None)];
    chats.extend(other);
    let deps = FakeDeps::with_chats(chats);
    *deps.workspace.has_launches.lock().unwrap() = true;
    let mgr = ChatManager::new(deps.clone());
    let held = mgr.lock_moved_source("left").await;
    mgr.stop_moved_source("left", &held).await;
    let launches = deps.workspace.stop_calls.lock().unwrap().clone();
    let tunnels = deps.workspace.tunnel_stop_calls.lock().unwrap().clone();
    assert_eq!(launches, tunnels);
    assert!(removed(&deps).is_empty(), "the files stay");
    launches.into_iter().map(|(_, path)| path).collect()
}

#[tokio::test]
async fn a_moved_chat_stops_the_servers_of_its_worktree_unless_another_chat_uses_it() {
    let (_dir, wt) = fake_worktree();
    assert_eq!(stopped_beside(None, &wt).await, [wt.as_str()]);
    let gone = moved(worktree_chat("gone", &wt), Some("copy"));
    assert_eq!(stopped_beside(Some(gone), &wt).await, [wt.as_str()]);
    let open = worktree_chat("open", &wt);
    assert!(stopped_beside(Some(open), &wt).await.is_empty());
}

#[tokio::test]
async fn an_original_that_no_list_shows_keeps_no_worktree_from_being_removed() {
    let (_dir, wt) = fake_worktree();
    let gone = moved(worktree_chat("gone", &wt), Some("copy"));
    let (removal, deps) = archive_beside(gone, &wt).await;
    assert_eq!(removal, Some(WorktreeRemoval::Removed));
    assert_eq!(removed(&deps).len(), 1);
    let listed = moved(worktree_chat("listed", &wt), None);
    let (removal, _) = archive_beside(listed, &wt).await;
    assert_eq!(removal, Some(WorktreeRemoval::InUse));
}
