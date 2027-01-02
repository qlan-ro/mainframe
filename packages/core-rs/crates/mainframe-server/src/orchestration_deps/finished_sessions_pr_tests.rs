//! What GitHub says of a session's pull requests, and what changes while it answers.
use std::sync::atomic::{AtomicBool, Ordering};

use mainframe_chat::chat_viewers::ChatViewers;

use super::*;

#[tokio::test(flavor = "multi_thread")]
async fn an_open_or_unreadable_pull_request_keeps_its_session() {
    let h = Handoff::parent(false, None).await;
    let cases = [
        (r#"echo '{"state":"OPEN"}'"#, Some("is still open")),
        (r#"echo '{"state":"MERGED"}'"#, None),
        (r#"echo '{"state":"CLOSED"}'"#, None),
        ("echo 'not signed in' >&2; exit 4", Some("couldn’t check")),
        ("echo surprise", Some("couldn’t check")),
    ];
    for (gh, kept) in cases {
        let session = idle_session(&h, Utc::now(), true).await;
        let result = archive_with_gh(&h, &session, gh).await;
        let why = result.err().map(|why| why.to_string());
        match kept {
            Some(expected) => assert!(why.unwrap().contains(expected), "{gh}"),
            None => assert_eq!(why, None, "{gh}"),
        }
        let archived = status(&h, &session) == ChatStatus::Archived;
        assert_eq!(archived, kept.is_none(), "{gh}");
    }
}

#[derive(Default)]
struct OnScreen(AtomicBool);

impl ChatViewers for OnScreen {
    fn is_viewed(&self, _: &str) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn what_happens_while_github_answers_still_keeps_a_session() {
    let h = Handoff::parent(false, None).await;
    let screen = Arc::new(OnScreen::default());
    h.ctx.chat.chat_manager.attach_viewers(screen.clone());
    for expected in ["created a pull request", "has it open"] {
        let session = idle_session(&h, Utc::now(), true).await;
        let bin = tempfile::tempdir().unwrap();
        let (asked, go) = (bin.path().join("asked"), bin.path().join("go"));
        let script = format!(
            "touch '{}'; while [ ! -e '{}' ]; do sleep 0.05; done; echo '{{\"state\":\"MERGED\"}}'",
            asked.display(),
            go.display()
        );
        let sessions = with_gh(&h, &bin, &script);
        let meanwhile = async {
            until(|| asked.exists()).await;
            if expected == "has it open" {
                screen.0.store(true, Ordering::SeqCst);
            } else {
                let id = session.clone();
                let add = h
                    .ctx
                    .core
                    .db
                    .call(move |db| Ok(db.chats.add_detected_prs(&id, &[created_pr(8)])?));
                add.await.unwrap();
            }
            std::fs::write(&go, "").unwrap();
        };
        let (result, ()) = tokio::join!(sessions.archive_left_alone(&session), meanwhile);
        let why = result.unwrap_err().to_string();
        assert!(why.contains(expected), "{expected}: {why}");
        assert_ne!(status(&h, &session), ChatStatus::Archived, "{expected}");
    }
}
