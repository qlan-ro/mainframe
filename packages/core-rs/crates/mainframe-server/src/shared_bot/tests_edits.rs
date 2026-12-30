use super::sessions::id;
use super::*;

fn edited(change: impl Fn(&mut Value)) -> Value {
    let mut answer = grant("m-a");
    change(&mut answer["data"]["bot"]);
    answer
}

impl Worker {
    async fn model(&self, chat: &str) -> Option<String> {
        self.client.ctx.chat.chat_manager.get_chat(chat)?.model
    }
}

#[tokio::test]
async fn the_next_turn_of_an_open_conversation_uses_the_edited_bot() {
    let worker = Worker::start("shared-bot-edited").await;
    worker.answer("t-1", 200, grant("m-a")).await;
    let edit = edited(|bot| {
        bot["name"] = json!("Brand Designer");
        bot["instructions"] = json!("Check the logo first.");
        bot["model"] = json!("opus");
    });
    worker.answer("t-2", 200, edit).await;
    let session = id(worker.ask("t-1", "direct", "r1", "Draft a hero").await);
    let [(chat, _)] = worker.wait_for_sends(1).await.try_into().unwrap();
    assert_eq!(worker.model(&chat).await, None);
    let (status, _) = worker.ask("t-2", "direct", "r2", "Too early").await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(
        worker.model(&chat).await,
        None,
        "a running turn keeps its model"
    );

    worker.live.end_turn(&chat, "success");
    let next = id(worker.ask("t-2", "direct", "r3", "Add a footer").await);
    assert_eq!(next, session);
    let sent = worker.wait_for_sends(2).await.pop().unwrap();
    assert_eq!(sent.0, chat);
    assert!(sent.1.contains("Check the logo first."), "{}", sent.1);
    assert!(!sent.1.contains("Design landing pages."), "{}", sent.1);
    assert_eq!(worker.model(&chat).await.as_deref(), Some("opus"));

    worker.live.end_turn(&chat, "success");
    id(worker.ask("t-1", "direct", "r4", "And a header").await);
    worker.wait_for_sends(3).await;
    assert_eq!(worker.model(&chat).await.as_deref(), Some("default"));
}

#[tokio::test]
async fn a_removed_bots_conversations_are_readable_and_take_no_message() {
    let worker = Worker::start("shared-bot-removed").await;
    worker.answer("t-1", 200, grant("m-a")).await;
    let removed = edited(|bot| bot["removed"] = json!(true));
    worker.answer("t-2", 200, removed).await;
    let session = id(worker.ask("t-1", "direct", "r1", "Draft a hero").await);
    let [(chat, _)] = worker.wait_for_sends(1).await.try_into().unwrap();
    for (kind, request) in [("direct", "r2"), ("consult", "r3"), ("direct", "r1")] {
        let (status, error) = worker.ask("t-2", kind, request, "Draft a hero").await;
        assert_eq!(status, StatusCode::CONFLICT, "{kind} {request}");
        assert!(error["error"].as_str().unwrap().contains("was removed"));
    }
    let running = worker
        .read_until("t-2", &session, |data| data["rows"][0].is_object())
        .await;
    assert_eq!(running["running"], true, "the open turn finishes");
    let stop = format!("POST /shared-bot/sessions/{session}/stop");
    let (status, _) = worker.call(Some("t-2"), &stop, Value::Null).await;
    assert_eq!(status, StatusCode::OK);
    worker.live.end_turn(&chat, "success");
    let route = "GET /shared-bot/sessions";
    let (_, listed) = worker.call(Some("t-2"), route, Value::Null).await;
    assert_eq!(listed["data"][0]["id"], json!(session));
    assert_eq!(
        (worker.chat_count().await, worker.live.sent().len()),
        (1, 1)
    );
}
