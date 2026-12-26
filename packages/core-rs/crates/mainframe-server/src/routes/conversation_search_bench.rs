use super::*;
use std::time::Instant;

async fn fixture() -> (RouteClient, Vec<String>) {
    let rows = (0..20)
        .map(|n| {
            json!({"id":n.to_string(),"chatId":"chat","type":"assistant","timestamp":"now",
        "content":[{"type":"text","text":format!("Reviewed change {n} in the settings panel.")}]})
        })
        .collect();
    let adapter = StubAdapter::paged(
        "claude",
        vec![serde_json::from_value(Value::Array(rows)).unwrap()],
    );
    let ctx = AppCtx::test_ctx();
    ctx.core.adapter_registry.register(adapter);
    let ids = ctx
        .core
        .db
        .call(|db| {
            let project = db.projects.create("/tmp/search-benchmark", None)?;
            let mut ids = Vec::new();
            for n in 0..3000 {
                let chat = db.chats.create(&NewChat {
                    adapter_id: "claude".into(),
                    ..new_chat(&project.id)
                })?;
                let patch = ChatPatch {
                    vendor_session_id: Some(format!("session-{n}")),
                    ..Default::default()
                };
                db.chats.update(&chat.id, &patch)?;
                ids.push(chat.id);
            }
            Ok(ids)
        })
        .await
        .unwrap();
    (RouteClient::start(ctx).await, ids)
}

#[tokio::test]
#[ignore = "manual timing of a worst-case search through 3,000 sessions"]
async fn time_conversation_search() {
    let (client, ids) = fixture().await;
    for label in ["cold", "warm"] {
        let start = Instant::now();
        for (page, chunk) in ids.chunks(24).enumerate() {
            let query = json!({"ids":chunk, "query":"missing phrase"});
            let result = client.data("POST /api/chats/search/text", query).await;
            assert_eq!(result["skipped"], 0);
            assert_eq!(result["hits"], json!([]));
            if page == 0 {
                eprintln!("{label} first batch {:?}", start.elapsed());
            }
        }
        eprintln!("{label} full scan {:?}", start.elapsed());
        let present = json!({"ids":[ids[0]], "query":"settings panel"});
        let hit = client.data("POST /api/chats/search/text", present).await;
        assert_eq!(hit["hits"][0]["id"], ids[0]);
    }
}
