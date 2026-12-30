//! The files a chat links to that only the worktree has, when the worktree goes.
use super::*;
use mainframe_services::workspace::{forget_files, noted_worktree, passed_on_from};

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

fn repository() -> (tempfile::TempDir, String) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().to_str().unwrap().to_owned();
    let init = std::process::Command::new("git")
        .args(["init", "-q", &path])
        .status();
    assert!(init.unwrap().success());
    (dir, path)
}

#[tokio::test]
async fn a_linked_report_git_ignores_outlives_the_worktree_and_one_that_cannot_be_read_keeps_it() {
    let (dir, wt) = repository();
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

#[tokio::test]
async fn a_report_whose_link_was_passed_on_stays_with_every_session_above_the_one_that_wrote_it() {
    let (dir, wt) = repository();
    std::fs::write(dir.path().join("report.html"), "<p>12 cases").unwrap();
    std::fs::write(dir.path().join("notes.txt"), "mine").unwrap();
    let named = |name: &str| format!("{name}-{}", std::process::id());
    let session = |name: &str, asked_by: Option<&str>| {
        let mut chat = worktree_chat(&named(name), &wt);
        chat.vendor_session_id = Some(named(name));
        chat.orchestration.created_by_chat_id = asked_by.map(named);
        chat
    };
    let above = |name: &str, asked_by: Option<&str>| Chat {
        worktree_path: None,
        ..session(name, asked_by)
    };
    let deps = FakeDeps::with_chats(vec![
        above("home", None),
        above("lead", Some("home")),
        session("helper", Some("lead")),
        above("stranger", None),
    ]);
    deps.set_history(vec![says(&format!("See {wt}/report.html and notes.txt"))]);
    let mgr = ChatManager::new(deps.clone());

    mgr.keep_linked_files_of(&wt).await.unwrap();

    for (name, report, notes) in [
        ("home", true, false),
        ("lead", true, false),
        ("stranger", false, false),
    ] {
        let kept = mgr.shared.deps.kept_files_dir(&named(name));
        let copy = |file: &str| passed_on_from(&kept, &dir.path().join(file)).exists();
        let found = (copy("report.html"), copy("notes.txt"));
        forget_files(&kept).await.unwrap();
        assert_eq!(found, (report, notes), "{name}");
    }
    let own = mgr.shared.deps.kept_files_dir(&named("helper"));
    let found = own.join("report.html").exists() && own.join("notes.txt").exists();
    forget_files(&own).await.unwrap();
    assert!(found);
}
