use super::*;
use crate::chat_test_support::StubHistory;
use crate::routes::branch_sources::Cloud;
use crate::routes::session_moves::{Services, router_with};
use axum::{Json, Router, http::StatusCode, routing::post};
use mainframe_db::branch_sources::{Source, active, register};
use mainframe_types::chat::ChatMessage;
use mainframe_types::chat_patch::ChatPatch;
use std::sync::Arc;
use std::sync::atomic::{AtomicU16, Ordering};

/// A Cloud whose answer to every request is the status it holds.
async fn cloud(status: Arc<AtomicU16>) -> (String, Cloud) {
    let reply = move |Json(body): Json<Value>| async move {
        assert_eq!(body["action"], "end");
        let status = StatusCode::from_u16(status.load(Ordering::SeqCst)).unwrap();
        (status, Json(json!({"data":null})))
    };
    let app = Router::new().route("/v1/branch-source", post(reply));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let cloud = Cloud::new(&address).unwrap();
    (format!("{address}/v1/branch-source"), cloud)
}

async fn share(client: &RouteClient, chat_id: String, endpoint: String) {
    let source = Source {
        chat_id,
        source_id: "branch_for_review".into(),
        title: "Launch".into(),
        endpoint,
        ticket: "test credential".into(),
        prefix: "reviewed".into(),
        count: 2,
    };
    let db = &client.ctx.core.db;
    db.call(move |db| register(db.connection(), &source))
        .await
        .unwrap();
}

#[tokio::test]
async fn a_shared_session_moves_only_after_its_share_ended() {
    let pair = Pair::start().await;
    let status = Arc::new(AtomicU16::new(503));
    let (endpoint, cloud) = cloud(status.clone()).await;
    share(&pair.source, pair.id.clone(), endpoint).await;
    let services = Services {
        cloud: Some(cloud),
        ..Services::default()
    };
    let app = router_with(services).with_state(pair.source.ctx.clone());
    let source = RouteClient::serve(pair.source.ctx.clone(), app).await;
    let review = format!("POST {}/review", pair.origin);
    let review = source.data(&review, &pair.check["advert"]).await;
    assert_eq!(review["shared"], true);
    let receipt = pair.stage().await;
    let commit = format!("POST {}/commit", pair.origin);
    let link = |id: &str| {
        let mut link = pair.link();
        link["moveId"] = json!(id);
        json!({"check":pair.check,"link":link})
    };
    let shared = async || {
        let id = pair.id.clone();
        let db = &source.ctx.core.db;
        db.call(move |db| active(db.connection(), &id))
            .await
            .unwrap()
    };
    let stored = format!("GET {}", pair.origin);

    let (code, refusal) = source.send(&commit, link(MOVE_ID)).await;
    assert_eq!(code, 503, "{refusal}");
    assert!(refusal["error"].as_str().unwrap().contains("nothing moved"));
    assert!(source.data(&stored, "").await.is_null());
    assert!(shared().await);

    status.store(200, Ordering::SeqCst);
    let resolve = format!("POST {}/resolve", pair.origin);
    source.data(&resolve, &receipt).await;
    assert_eq!(source.send(&commit, link(MOVE_ID)).await.0, 409);
    assert!(shared().await, "a cancelled move leaves the share alone");

    source
        .data(&commit, link("retry_123456789012345678901"))
        .await;
    assert!(!shared().await);
}

async fn sql(client: &RouteClient, statement: &'static str, values: Vec<String>) {
    let db = &client.ctx.core.db;
    db.call(move |db| {
        let values = rusqlite::params_from_iter(values);
        Ok(db.connection().execute(statement, values)?)
    })
    .await
    .unwrap();
}

/// The source worker after a restart, so it reads what a test stored.
async fn reopened(pair: &Pair) -> RouteClient {
    worker(&pair.mac).await.0
}

#[tokio::test]
async fn forks_and_finished_delegated_sessions_can_move() {
    let pair = Pair::start().await;
    let review = format!("POST {}/review", pair.origin);
    let advert = &pair.check["advert"];
    let id = pair.id.clone();
    let fork = "UPDATE chats SET parent_chat_id='parent' WHERE id=?";
    sql(&pair.source, fork, vec![id.clone()]).await;
    let source = reopened(&pair).await;
    let forked = source.data(&review, advert).await;
    assert_eq!(forked["shared"], false);
    let task = "INSERT INTO delegated_tasks
        (id,parent_chat_id,child_chat_id,status,depth,created_at,updated_at)
        VALUES ('task','parent',?,'running',1,'now','now')";
    sql(&source, task, vec![id.clone()]).await;
    let source = reopened(&pair).await;
    let (code, refusal) = source.send(&review, advert).await;
    assert_eq!(code, 409);
    let reason = refusal["error"].as_str().unwrap();
    assert!(reason.contains("hasn’t finished"), "{reason}");
    sql(
        &source,
        "UPDATE delegated_tasks SET status='completed'",
        vec![],
    )
    .await;
    let source = reopened(&pair).await;
    let updated = source.data(&review, advert).await["updatedAt"].clone();
    let mut check = pair.check.clone();
    check["updatedAt"] = updated;
    pair.stage().await;
    let commit = format!("POST {}/commit", pair.origin);
    let body = json!({"check":check,"link":pair.link()});
    assert_eq!(source.data(&commit, body).await, pair.link());
}

#[tokio::test]
async fn a_bot_conversation_stays_on_its_worker() {
    let pair = Pair::start().await;
    let id = pair.id.clone();
    let db = &pair.source.ctx.core.db;
    db.call(move |db| {
        let chat = db.chats.get(&id)?.unwrap();
        let bot = db.project_bots.directory(&chat.project_id)?.bots.remove(0);
        db.project_bots.bind_conversation(&bot.id, &id)
    })
    .await
    .unwrap();
    let source = reopened(&pair).await;
    let advert = &pair.check["advert"];
    let review = format!("POST {}/review", pair.origin);
    let (code, refusal) = source.send(&review, advert).await;
    assert_eq!(code, 409);
    let reason = refusal["error"].as_str().unwrap();
    assert!(reason.contains("Bot chats stay"), "{reason}");
}

fn said(id: &str, role: &str, text: &str) -> ChatMessage {
    serde_json::from_value(json!({"id":id,"chatId":"c","type":role,
        "content":[{"type":"text","text":text}],"timestamp":"now"}))
    .unwrap()
}

#[tokio::test]
async fn the_source_reads_the_whole_conversation_itself() {
    let pair = Pair::start().await;
    let newest = vec![
        said("3", "user", "And now?"),
        said("4", "assistant", "Done"),
    ];
    let oldest = vec![
        said("1", "user", "Start"),
        said("2", "assistant", "Started"),
    ];
    let history = Arc::new(StubHistory::new(vec![newest, oldest]));
    let registry = &pair.source.ctx.core.adapter_registry;
    registry.register(StubAdapter::with_history("claude", history));
    let id = pair.id.clone();
    let db = &pair.source.ctx.core.db;
    db.call(move |db| {
        let patch = ChatPatch {
            vendor_session_id: Some("native".into()),
            ..Default::default()
        };
        db.chats.update(&id, &patch)
    })
    .await
    .unwrap();
    let source = {
        let (source, _) = worker(&pair.mac).await;
        let history = pair.source.ctx.core.adapter_registry.get("claude").unwrap();
        source.ctx.core.adapter_registry.register(history);
        source
    };
    let read = source
        .data(&format!("GET {}/conversation", pair.origin), "")
        .await;
    let texts: Vec<&str> = read["rows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["text"].as_str().unwrap())
        .collect();
    assert_eq!(texts, ["Start", "Started", "And now?", "Done"]);
    assert_eq!(read["adapterId"], "claude");
    let review = format!("POST {}/review", pair.origin);
    let review = source.data(&review, &pair.check["advert"]).await;
    assert_eq!(review["updatedAt"], read["updatedAt"]);
}

/// Puts a live provider session behind the source chat, and reviews it again.
async fn live_source(pair: &Pair) -> (Arc<StubAdapter>, Value) {
    let adapter = StubAdapter::live("claude");
    let ctx = &pair.source.ctx;
    ctx.core.adapter_registry.register(adapter.clone());
    ctx.chat.chat_manager.start_chat(&pair.id).await;
    let review = format!("POST {}/review", pair.origin);
    let mut check = pair.check.clone();
    let reviewed = pair.source.data(&review, &check["advert"]).await;
    check["updatedAt"] = reviewed["updatedAt"].clone();
    (adapter, check)
}

#[tokio::test]
async fn committing_a_move_ends_the_source_session_also_on_a_later_try() {
    let pair = Pair::start().await;
    let (adapter, check) = live_source(&pair).await;
    let live = adapter.live.as_ref().unwrap();
    pair.stage().await;
    let commit = format!("POST {}/commit", pair.origin);
    let body = json!({"check":check,"link":pair.link()});

    let says_moved = async || {
        let one = format!("GET /api/chats/{}", pair.id);
        let one = pair.source.data(&one, "").await["moved"].clone();
        let all = pair.source.data("GET /api/chats", "").await[0]["moved"].clone();
        [one, all]
    };
    assert_eq!(says_moved().await, [Value::Null, Value::Null]);

    live.refuse_kill.store(true, Ordering::SeqCst);
    assert_eq!(pair.source.data(&commit, &body).await, pair.link());
    assert_eq!(adapter.kills.load(Ordering::SeqCst), 1);
    assert_eq!(
        says_moved().await,
        [json!({"to":"server"}), json!({"to":"server"})]
    );
    live.refuse_kill.store(false, Ordering::SeqCst);
    assert_eq!(pair.source.data(&commit, &body).await, pair.link());
    assert_eq!(adapter.kills.load(Ordering::SeqCst), 2);
    pair.source.data(&commit, &body).await;
    assert_eq!(adapter.kills.load(Ordering::SeqCst), 2, "nothing is left");

    let arrived = format!("POST {}/arrived", pair.origin);
    let mut said = json!({"moveId":MOVE_ID,"fingerprint":check["fingerprint"],"chatId":"new"});
    pair.source.data(&arrived, &said).await;
    let there = json!({"to":"server","chatId":"new"});
    assert_eq!(says_moved().await, [there.clone(), there]);
    let recent = "GET /api/chats?recent=10";
    assert_eq!(pair.source.data(recent, "").await, json!([]));
    let open = format!("{recent}&keep={}", pair.id);
    assert_eq!(pair.source.data(&open, "").await[0]["id"], pair.id);
    said["chatId"] = json!("other");
    assert_eq!(pair.source.send(&arrived, &said).await.0, 409);
}

#[tokio::test]
async fn a_review_names_the_scheduled_work_that_ends() {
    let pair = Pair::start().await;
    let manager = &pair.source.ctx.chat.chat_manager;
    let (adapter, check) = live_source(&pair).await;
    let live = adapter.live.as_ref().unwrap();
    let side_chat = manager.open_side_chat(&pair.id).await.unwrap().id;
    manager.start_chat(&side_chat).await;
    for (chat, prompt) in [(&pair.id, "Watch the queue"), (&side_chat, "Ask again")] {
        let sink = live.sink(chat);
        let call = json!([{"type":"tool_use","id":prompt,"name":"CronCreate",
            "input":{"cron":"*/5 * * * *","prompt":prompt}}]);
        let answer =
            json!([{"type":"tool_result","toolUseId":prompt,"content":"Job","isError":false}]);
        sink.on_message(serde_json::from_value(call).unwrap(), None);
        sink.on_tool_result(serde_json::from_value(answer).unwrap(), None);
        live.end_turn(chat, "success");
        assert!(!manager.is_chat_working(chat));
    }

    let review = format!("POST {}/review", pair.origin);
    let reviewed = pair.source.data(&review, &check["advert"]).await;
    assert_eq!(
        reviewed["scheduled"],
        json!(["Watch the queue", "Ask again"])
    );
}
