//! A session is asked only while its chat is unlocked. Codex and Claude report to the chat under
//! their own lock, and opening a chat during such a report once froze the daemon.

use super::idle_compaction_tests::{compactor, fixture};
use super::idle_test_session::IdleTestSession;
use super::*;

#[tokio::test]
async fn no_question_reaches_a_session_while_its_chat_is_locked() {
    let (manager, _deps, session) = fixture(IdleTestSession::new()).await;
    let chat = manager.shared.active("c").unwrap();
    session.lock_probe.watch(&chat);
    let mut asked = Vec::new();
    let mut note = |during| {
        let questions = session.lock_probe.take_asked_under_lock();
        asked.extend(questions.into_iter().map(|question| (during, question)));
    };

    manager.start_chat("c").await;
    note("start");

    manager.running_tuning("c");
    note("tuning");

    assert!(manager.require_live_session("c").is_ok());
    note("send");

    assert!(manager.is_chat_running("c"));
    note("running");

    let answer = serde_json::json!({"requestId": "r", "toolUseId": "t", "behavior": "allow"});
    let answer = serde_json::from_value(answer).unwrap();
    manager.respond_to_permission("c", answer).await.unwrap();
    note("permission answer");

    session.finish.notify_one();
    compactor(&manager).evaluate("c").await;
    assert_eq!(session.requests.lock().unwrap().len(), 1);
    note("idle compaction");

    chat.lock().unwrap().chat.process_state = Some(Some(ProcessState::Working));
    manager.interrupt_chat("c").await.unwrap();
    // The first look at the stopping process runs in a task of its own.
    tokio::task::yield_now().await;
    note("interrupt");

    assert_eq!(asked, []);
}
