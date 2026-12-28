//! What a chat keeps on another of its owner's own workers. Every destination
//! here starts new chats Unattended, planning and on another model.
use super::bot_exchanges::{ask, history, said, source};
use super::*;
use crate::chat_test_support::StubHistory;
use mainframe_types::adapter::{DetectedPr, DetectedPrSource};
use mainframe_types::settings::PermissionMode;

async fn unattended(pair: &Pair, provider: &str) -> std::sync::Arc<StubAdapter> {
    let adapter = StubAdapter::live(provider);
    let registry = &pair.dest.ctx.core.adapter_registry;
    registry.register(adapter.clone());
    let defaults = json!({"defaultModel":"sonnet","defaultMode":"yolo",
        "defaultPlanMode":"true","defaultEffort":"max"});
    let route = format!("PUT /api/settings/providers/{provider}");
    pair.dest.data(&route, defaults).await;
    adapter
}

/// Reads and reviews the chat on `source` as the app does, and stages it for `provider`.
async fn staged(pair: &mut Pair, source: &RouteClient, provider: &str) -> Value {
    let read = format!("GET {}/conversation", pair.origin);
    let read = source.data(&read, "").await;
    let review = format!("POST {}/review", pair.origin);
    let review = source.data(&review, &pair.check["advert"]).await;
    pair.check["updatedAt"] = review["updatedAt"].clone();
    pair.staged = json!({"manifest":review["git"]["manifest"],"moveId":MOVE_ID,
        "adapterId":provider,"title":read["title"],"rows":read["rows"],
        "state":read["state"],"source":"worker:mac","nextStep":"Run the tests"});
    pair.stage().await
}

async fn arrived(pair: &Pair, receipt: &Value) -> Value {
    let activate = format!("POST {}/activate", pair.target);
    let chat = pair.dest.data(&activate, receipt).await;
    assert_eq!(chat["nextStep"], json!({"status":"sent"}));
    let shown = format!("GET /api/chats/{}", chat["id"].as_str().unwrap());
    pair.dest.data(&shown, "").await
}

#[tokio::test]
async fn a_moved_chat_never_takes_the_destinations_looser_defaults() {
    // The stub has neither Auto nor plan mode, like a provider that lacks them.
    let cases = [
        ("claude", "default", Some("opus"), json!("high"), "default"),
        ("codex", "acceptEdits", None, Value::Null, "acceptEdits"),
        ("codex", "auto", None, Value::Null, "default"),
    ];
    for (provider, mode, model, effort, kept) in cases {
        let case = format!("{mode} on {provider}");
        let mut pair = Pair::start().await;
        let chat = format!("PATCH /api/chats/{}", pair.id);
        let chosen = json!({"model":"opus","permissionMode":mode,"planMode":true});
        pair.source.data(&format!("{chat}/config"), chosen).await;
        let tuning = json!({"effort":"high","fast":true});
        pair.source.data(&format!("{chat}/tuning"), tuning).await;
        let source = source(&pair, vec![]).await;
        let adapter = unattended(&pair, provider).await;
        let receipt = staged(&mut pair, &source, provider).await;
        let moved = arrived(&pair, &receipt).await;
        assert_eq!(moved["permissionMode"], kept, "{case}");
        assert_eq!(moved["planMode"], false, "{case}");
        assert_eq!(moved["model"], model.unwrap_or("sonnet"), "{case}");
        assert_eq!(moved["effort"], effort, "{case}");
        let live = adapter.live.as_ref().unwrap();
        let [(_, ran)] = live.modes().try_into().unwrap();
        assert_eq!(json!(ran), kept, "{case}: the next step");
        assert!(live.sent()[0].1.contains("Run the tests"));
    }
}

#[tokio::test]
async fn a_worker_that_does_not_say_how_a_chat_ran_leaves_one_that_asks_first() {
    let mut pair = Pair::start().await;
    let adapter = unattended(&pair, "claude").await;
    pair.staged["source"] = json!("worker:mac");
    pair.staged["nextStep"] = json!("Run the tests");
    let receipt = pair.stage().await;
    let moved = arrived(&pair, &receipt).await;
    assert_eq!(moved["permissionMode"], "default");
    assert_eq!(moved["planMode"], false);
    let ran = adapter.live.as_ref().unwrap().modes();
    assert_eq!(json!(ran[0].1), "default");
}

#[tokio::test]
async fn settings_changed_after_the_review_stop_the_move() {
    let mut pair = Pair::start().await;
    let config = format!("PATCH /api/chats/{}/config", pair.id);
    let loose = json!({"permissionMode":"yolo"});
    pair.source.data(&config, loose).await;
    let source = source(&pair, vec![]).await;
    staged(&mut pair, &source, "claude").await;
    let settings = pair.staged["state"]["settings"].clone();
    let commit = format!("POST {}/commit", pair.origin);
    let body = json!({"check":pair.check,"link":pair.link(),"settings":settings});
    let strict = json!({"permissionMode":"default"});
    source.data(&config, strict).await;
    let (status, refusal) = source.send(&commit, &body).await;
    assert_eq!(status, 409);
    let reason = refusal["error"].as_str().unwrap();
    assert!(reason.contains("permissions changed"), "{reason}");
    source.data(&config, json!({"permissionMode":"yolo"})).await;
    assert_eq!(source.data(&commit, body).await, pair.link());
}

#[tokio::test]
async fn an_auto_the_source_turned_down_moves_as_interactive() {
    use PermissionMode::{Auto, Default, Plan};
    let mut pair = Pair::start().await;
    let config = format!("PATCH /api/chats/{}/config", pair.id);
    let auto = json!({"permissionMode":"auto","planMode":true});
    pair.source.data(&config, auto).await;
    let source = source(&pair, vec![]).await;
    let mut adapter = StubAdapter::live("claude");
    let pages = StubHistory::new(vec![conversation()]);
    std::sync::Arc::get_mut(&mut adapter).unwrap().pager = Some(pages.into());
    let live = adapter.live.clone().unwrap();
    source.ctx.core.adapter_registry.register(adapter);
    source.ctx.chat.chat_manager.start_chat(&pair.id).await;

    let read = format!("GET {}/conversation", pair.origin);
    for (runs, turned_down, moves) in [
        (None, false, "auto"),
        (Some(Auto), false, "auto"),
        (Some(Plan), false, "auto"),
        (Some(Default), true, "default"),
        (Some(Plan), true, "default"),
    ] {
        *live.effective.lock().unwrap() = runs;
        let turned = &live.auto_turned_down;
        turned.store(turned_down, std::sync::atomic::Ordering::SeqCst);
        let settings = &source.data(&read, "").await["state"]["settings"];
        assert_eq!(settings["permissionMode"], moves, "{runs:?}, {turned_down}");
    }

    staged(&mut pair, &source, "claude").await;
    let settings = &pair.staged["state"]["settings"];
    let commit = format!("POST {}/commit", pair.origin);
    let body = json!({"check":pair.check,"link":pair.link(),"settings":settings});
    assert_eq!(source.data(&commit, body).await, pair.link());
}

/// Pins, tags and bookmarks the pair's chat, and gives it a pull request.
async fn file_away(pair: &Pair, pull_request: DetectedPr) {
    let (source, chat) = (&pair.source, format!("/api/chats/{}", pair.id));
    for (name, color) in [("release", "teal"), ("urgent", "pink")] {
        let tag = json!({"name":name,"color":color});
        assert_eq!(source.send("POST /api/tags", tag).await.0, 201);
    }
    let pin = format!("PATCH {chat}/pinned");
    source.data(&pin, json!({"pinned":true})).await;
    let tags = format!("PUT {chat}/tags");
    source
        .data(&tags, json!({"tags":["release","urgent"]}))
        .await;
    for id in ["q1", "q2", "gone"] {
        let mark = json!({"messageId":id,"excerpt":id,"turnTime":7});
        let route = format!("PUT {chat}/bookmarks");
        assert_eq!(source.send(&route, mark).await.0, 200);
    }
    let id = pair.id.clone();
    let add =
        move |db: &mainframe_db::DatabaseManager| db.chats.add_detected_prs(&id, &[pull_request]);
    source.ctx.core.db.call(add).await.unwrap();
}

/// The dropped suggestion moves the later rows up, the bot's exchange moves them down.
fn conversation() -> Vec<mainframe_types::chat::ChatMessage> {
    let mut suggests = said("a1", "assistant", "Started");
    let part =
        json!({"type":"tool_use","id":"t","name":"mcp__mainframe__chat_move_propose","input":{}});
    suggests.content.push(serde_json::from_value(part).unwrap());
    vec![
        said("q1", "user", "Start"),
        suggests,
        said("q2", "user", "And now?"),
        said("a2", "assistant", "Done"),
    ]
}

#[tokio::test]
async fn a_moved_chat_keeps_its_pin_tags_pull_requests_and_bookmarks() {
    let mut pair = Pair::start().await;
    let pull_request = DetectedPr {
        url: "https://github.com/acme/shop/pull/12".into(),
        owner: "acme".into(),
        repo: "shop".into(),
        number: 12,
        source: DetectedPrSource::Created,
    };
    file_away(&pair, pull_request.clone()).await;
    let link = [(pair.id.clone(), "todo:t1".to_owned())];
    let db = &pair.source.ctx.core.db;
    let linked = db.call(move |db| db.chats.import_task_keys(&link));
    assert_eq!(linked.await.unwrap(), [pair.id.clone()]);
    let asked = vec![ask("Is it live?", Some("a1"), "answered")];
    let source = source(&pair, asked).await;
    history(&source, "claude", conversation());
    let own = json!({"name":"urgent","color":"red"});
    assert_eq!(pair.dest.send("POST /api/tags", own).await.0, 201);

    let receipt = staged(&mut pair, &source, "claude").await;
    let moved = arrived(&pair, &receipt).await;
    assert_eq!(moved["pinned"], true);
    assert_eq!(moved["taskKey"], "todo:t1");
    assert_eq!(moved["tags"], json!(["release", "urgent"]));
    assert_eq!(moved["detectedPrs"], json!([pull_request]));
    let tags = pair.dest.data("GET /api/tags", "").await;
    let tags = tags.as_array().unwrap().iter();
    let colors: Vec<_> = tags.map(|tag| (&tag["name"], &tag["color"])).collect();
    assert_eq!(
        json!(colors),
        json!([["release", "teal"], ["urgent", "red"]])
    );

    let chat = format!("GET /api/chats/{}", moved["id"].as_str().unwrap());
    let marks = pair.dest.data(&format!("{chat}/bookmarks"), "").await;
    let messages = pair.dest.data(&format!("{chat}/messages"), "").await;
    let text = |mark: &Value| {
        let mut all = messages["messages"].as_array().unwrap().iter();
        let marked = all.find(|m| m["id"] == mark["messageId"]).unwrap();
        json!([
            mark["excerpt"],
            marked["content"][0]["text"],
            mark["turnTime"]
        ])
    };
    let mut marked: Vec<Value> = marks.as_array().unwrap().iter().map(text).collect();
    marked.sort_by_key(Value::to_string);
    let expected = [json!(["q1", "Start", 7]), json!(["q2", "And now?", 7])];
    assert_eq!(marked, expected, "the one whose turn is gone is dropped");
}

#[tokio::test]
async fn staging_refuses_a_state_it_cannot_use_and_one_that_changed() {
    let mut pair = Pair::start().await;
    let settings =
        json!({"adapterId":"claude","model":"opus","permissionMode":"default","planMode":false});
    let state =
        json!({"settings":settings,"pinned":false,"tags":[],"pullRequests":[],"bookmarks":[]});
    pair.staged["state"] = state;
    let stage = format!("POST {}/stage", pair.target);
    let pull_request =
        json!({"url":"javascript:alert(1)","owner":"a","repo":"b","number":1,"source":"created"});
    let refused = [
        ("/settings/permissionMode", json!("anything")),
        ("/settings/model", json!(" ")),
        ("/settings/adapterId", json!("")),
        ("/tags", json!([{"name":"has-pr","color":"red"}])),
        ("/pullRequests", json!([pull_request])),
        ("/bookmarks", json!([{"row":2,"excerpt":"","turnTime":0}])),
    ];
    for (at, value) in refused {
        let mut altered = pair.staged.clone();
        *altered["state"].pointer_mut(at).unwrap() = value;
        assert_eq!(pair.dest.send(&stage, altered).await.0, 400, "{at}");
    }
    let receipt = pair.stage().await;
    let changed = [
        ("/state/settings/permissionMode", json!("yolo")),
        ("/state/pinned", json!(true)),
        ("/state", Value::Null),
    ];
    for (at, value) in changed {
        let mut altered = pair.staged.clone();
        *altered.pointer_mut(at).unwrap() = value;
        assert_eq!(pair.dest.send(&stage, altered).await.0, 409, "{at}");
    }
    assert_eq!(pair.stage().await, receipt);
}
