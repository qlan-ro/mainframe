use super::*;
use crate::chat_test_support::StubHistory;
use std::sync::atomic::Ordering;

#[tokio::test]
async fn conversation_search_returns_the_last_visible_match_and_elapsed_time() {
    let rows: Vec<ChatMessage> = serde_json::from_value(json!([
        {"id":"a","chatId":"chat","type":"user","timestamp":"now",
         "content":[{"type":"text","text":"first attempt"}]},
        {"id":"b","chatId":"chat","type":"assistant","timestamp":"now",
         "content":[{"type":"text","text":"Last Attempt"}]}
    ]))
    .unwrap();
    let (client, id) = tool_client(StubAdapter::paged("claude", vec![rows])).await;
    let route = "POST /api/chats/search/text";
    let query = json!({"ids":[id, "missing"], "query":"ATTEMPT"});
    let answer = client.data(route, query).await;
    assert_eq!(
        answer["hits"],
        json!([{"id":id,"snippet":"Last Attempt","role":"assistant"}])
    );
    assert!(answer["elapsedMs"].is_u64());
    assert_eq!(answer["skipped"], 0);
}

#[tokio::test]
async fn one_conversation_search_lists_a_folder_once_for_all_its_sessions() {
    let history = Arc::new(StubHistory::default());
    let adapter = StubAdapter::with_history("claude", history.clone());
    let (client, first) = tool_client(adapter).await;
    let ids = client.ctx.core.db.call(move |db| {
        let project = db.chats.get(&first)?.unwrap().project_id;
        let mut ids = vec![first];
        for session in ["session-2", "session-3"] {
            let chat = db.chats.create(&new_chat(&project))?;
            let patch = ChatPatch {
                vendor_session_id: Some(session.into()),
                ..Default::default()
            };
            db.chats.update(&chat.id, &patch)?;
            ids.push(chat.id);
        }
        Ok(ids)
    });
    let ids = ids.await.unwrap();
    for listings in 1..=2 {
        let query = json!({"ids":ids, "query":"anything"});
        client.data("POST /api/chats/search/text", query).await;
        assert_eq!(history.listings.load(Ordering::SeqCst), listings);
    }
}
