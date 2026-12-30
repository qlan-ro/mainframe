//! The files a chat links to that only the worktree has, when the worktree goes.
use super::*;
use mainframe_services::workspace::{forget_files, kept_copies};
use std::path::{Path, PathBuf};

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

/// Where the file `link` led to is now, for a chat with its copies in `kept`.
async fn copy_of(kept: &Path, link: impl AsRef<Path>) -> Option<PathBuf> {
    let copies = kept_copies(kept, link.as_ref()).await.into_iter();
    copies
        .map(|copy| kept.join(copy))
        .find(|copy| copy.is_file())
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

    let real = dir.path().canonicalize().unwrap();
    let blocked = kept
        .join(real.strip_prefix("/").unwrap())
        .join("report.html");
    std::fs::create_dir_all(blocked).unwrap();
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
    let copy = copy_of(&kept, "report.html").await;
    let copy = copy.map(|copy| std::fs::read_to_string(copy).unwrap());
    let by_path = copy_of(&kept, &report).await.is_some();
    forget_files(&kept).await.unwrap();
    assert_eq!(copy.as_deref(), Some("<p>12 cases"));
    assert!(by_path);
    assert!(!kept.exists());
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
        let copy = async |file: &str| copy_of(&kept, dir.path().join(file)).await.is_some();
        let found = (copy("report.html").await, copy("notes.txt").await);
        forget_files(&kept).await.unwrap();
        assert_eq!(found, (report, notes), "{name}");
    }
    let own = mgr.shared.deps.kept_files_dir(&named("helper"));
    let found = copy_of(&own, "report.html").await.is_some()
        && copy_of(&own, "notes.txt").await.is_some();
    forget_files(&own).await.unwrap();
    assert!(found);
}

#[tokio::test]
async fn a_session_above_many_worktrees_is_read_once_until_it_says_more() {
    let trees = [repository(), repository(), repository()];
    let transcript = tempfile::NamedTempFile::new().unwrap();
    std::fs::write(transcript.path(), "1").unwrap();
    let mut lead = worktree_chat("lead", "");
    lead.worktree_path = None;
    lead.vendor_session_id = Some("lead".into());
    let mut chats = vec![lead];
    let mut links = String::new();
    for (n, (dir, wt)) in trees.iter().enumerate() {
        std::fs::write(dir.path().join("report.html"), "<p>12 cases").unwrap();
        links += &format!("{wt}/report.html ");
        let mut helper = worktree_chat(&format!("helper-{n}"), wt);
        helper.vendor_session_id = Some(helper.id.clone());
        helper.orchestration.created_by_chat_id = Some("lead".into());
        chats.push(helper);
    }
    let deps = FakeDeps::with_chats(chats);
    deps.set_history_sources(vec![transcript.path().into()]);
    deps.set_history(vec![says(&links)]);
    let mgr = ChatManager::new(deps.clone());
    let loads = || {
        let loads = &deps.adapters.history_loads;
        loads.load(std::sync::atomic::Ordering::SeqCst)
    };

    // At the same time, as when Settings measures them.
    let [a, b, c] = trees.each_ref().map(|(_, wt)| mgr.linked_files_in(wt));
    let (a, b, c) = tokio::join!(a, b, c);
    for found in [a, b, c] {
        assert_eq!(found.unwrap().kept.len(), 1);
    }
    assert_eq!(loads(), 4);

    std::fs::write(trees[0].0.path().join("later.html"), "<p>13 cases").unwrap();
    deps.set_history(vec![says("See later.html")]);
    std::fs::write(transcript.path(), "1 and more").unwrap();
    let found = mgr.linked_files_in(&trees[0].1).await.unwrap();
    assert_eq!(found.kept[0].path, "later.html");
}
