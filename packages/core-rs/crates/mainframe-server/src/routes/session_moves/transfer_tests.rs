use super::*;
use crate::chat_test_support::LiveStub;
use rand::Rng as _;
use std::sync::Arc;

/// Replaces the destination's provider with one whose messages a test can read.
fn listen(dest: &RouteClient) -> Arc<LiveStub> {
    let adapter = StubAdapter::live("claude");
    let live = adapter.live.clone().unwrap();
    dest.ctx.core.adapter_registry.register(adapter);
    live
}

fn metadata(pair: &Pair) -> Value {
    let mut staged = pair.staged.clone();
    staged["branch"] = json!("feat/review");
    staged["nextStep"] = json!("Run the tests");
    staged
}

/// Reviews the source again after a test changed it.
async fn review_again(pair: &mut Pair) {
    let review = format!("POST {}/review", pair.origin);
    let review = pair.source.data(&review, &pair.check["advert"]).await;
    pair.check["fingerprint"] = review["git"]["manifest"]["fingerprint"].clone();
    pair.staged["manifest"] = review["git"]["manifest"].clone();
}

#[tokio::test]
async fn a_large_move_streams_and_every_step_can_be_retried() {
    let mut pair = Pair::start().await;
    let mut large = vec![0_u8; crate::http::BODY_LIMIT_BYTES + 1024];
    rand::rng().fill_bytes(&mut large);
    std::fs::write(pair.mac.join("large.dat"), &large).unwrap();
    review_again(&mut pair).await;
    git(&pair.server, &["branch", "feat/review"]);
    let live = listen(&pair.dest);
    let staged = metadata(&pair);
    let stage = format!("POST {}/stage", pair.target);
    let (status, refusal) = pair.dest.send(&stage, &staged).await;
    assert_eq!(status, StatusCode::CONFLICT, "{refusal}");

    let bytes = download(&pair).await;
    assert_eq!(download(&pair).await.len(), bytes.len());
    let (_, first) = upload(&pair, bytes.clone()).await;
    assert_eq!(first["data"]["fingerprint"], pair.check["fingerprint"]);
    assert_eq!(upload(&pair, bytes).await, (StatusCode::OK, first));
    let receipt = pair.dest.data(&stage, &staged).await;
    assert_eq!(pair.dest.data(&stage, &staged).await, receipt);
    let inbox = pair.dest.ctx.core.data_dir.join("move-uploads");
    assert_eq!(std::fs::read_dir(inbox).unwrap().count(), 0);
    let commit = format!("POST {}/commit", pair.origin);
    let body = json!({"check":pair.check,"link":pair.link()});
    for _ in 0..2 {
        assert_eq!(pair.source.data(&commit, &body).await, pair.link());
    }

    let activate = format!("POST {}/activate", pair.target);
    let chat = pair.dest.data(&activate, &receipt).await;
    assert_eq!(chat["branchName"], "feat/review-2");
    assert_eq!(chat["nextStep"], json!({"status":"sent"}));
    let again = pair.dest.data(&activate, &receipt).await;
    assert_eq!(again["id"], chat["id"]);
    assert!(again.get("nextStep").is_none());
    let sent = live.sent();
    assert_eq!(sent.len(), 1, "{sent:?}");
    assert!(sent[0].1.contains("Run the tests"));
    assert!(std::fs::read(pair.moved().join("large.dat")).unwrap() == large);
}

#[tokio::test]
async fn a_moved_chat_says_where_it_came_from_and_shows_its_steps() {
    let worker = json!({"worker":"worker:abc","branch":"feat/review-2"});
    let person = json!({"person":"Olivia"});
    for (from, staged_with, opened_with) in [
        (&worker, json!({"source":"worker:abc"}), json!({})),
        (&person, json!({}), json!({"person":"Olivia"})),
    ] {
        let pair = Pair::start().await;
        if from["branch"].is_string() {
            git(&pair.server, &["branch", "feat/review"]);
        }
        listen(&pair.dest);
        upload(&pair, download(&pair).await).await;
        let mut staged = merged(metadata(&pair), staged_with);
        staged["rows"] = json!([
            {"role":"user","text":"Review the update","complete":true},
            {"role":"tool","text":"Edit\n1 line changed","complete":true},
            {"role":"assistant","text":"All clear","complete":true}
        ]);
        let stage = format!("POST {}/stage", pair.target);
        let receipt = merged(pair.dest.data(&stage, &staged).await, opened_with);
        let activate = format!("POST {}/activate", pair.target);
        let chat = pair.dest.data(&activate, &receipt).await;
        let read = format!("GET /api/chats/{}/messages", chat["id"].as_str().unwrap());
        let history = pair.dest.data(&read, "").await.to_string();
        let moved = merged(
            json!({"commits":1,"files":["file.txt"],"fileCount":1}),
            from.clone(),
        );
        assert!(history.contains(&format!("\"moved\":{moved}")), "{history}");
        assert!(
            history.contains(r#""input":{"tool":"Edit"},"name":"imported_step""#),
            "{history}"
        );
        assert!(history.contains("1 line changed"), "{history}");
    }
}

fn merged(mut into: Value, more: Value) -> Value {
    let more = more.as_object().unwrap().clone();
    into.as_object_mut().unwrap().extend(more);
    into
}

#[tokio::test]
async fn a_restarted_worker_does_not_send_the_next_step_again() {
    let pair = Pair::start().await;
    let live = listen(&pair.dest);
    upload(&pair, download(&pair).await).await;
    let stage = format!("POST {}/stage", pair.target);
    let receipt = pair.dest.data(&stage, metadata(&pair)).await;
    let activate = format!("POST {}/activate", pair.target);
    let (first, second) = tokio::join!(
        pair.dest.data(&activate, &receipt),
        pair.dest.data(&activate, &receipt)
    );
    assert_eq!(first["id"], second["id"]);
    assert_eq!(live.sent().len(), 1);
    let (restarted, _) = worker(&pair.server).await;
    let live = listen(&restarted);
    let chat = restarted.data(&activate, &receipt).await;
    assert_eq!(chat["id"], first["id"]);
    assert!(live.sent().is_empty());
}

#[tokio::test]
async fn a_next_step_that_never_reached_the_agent_goes_out_on_a_retry() {
    let pair = Pair::start().await;
    upload(&pair, download(&pair).await).await;
    let stage = format!("POST {}/stage", pair.target);
    let receipt = pair.dest.data(&stage, metadata(&pair)).await;
    pair.dest
        .ctx
        .core
        .adapter_registry
        .register(StubAdapter::new("claude", false));
    let activate = format!("POST {}/activate", pair.target);
    let chat = pair.dest.data(&activate, &receipt).await;
    assert_eq!(chat["nextStep"]["status"], "failed", "{chat}");
    let live = listen(&pair.dest);
    let again = pair.dest.data(&activate, &receipt).await;
    assert_eq!(again["nextStep"]["status"], "sent", "{again}");
    assert_eq!(live.sent().len(), 1);
}

#[tokio::test]
async fn a_damaged_upload_is_refused_and_stages_nothing() {
    let pair = Pair::start().await;
    let mut bytes = download(&pair).await;
    *bytes.last_mut().unwrap() ^= 1;
    let (status, refusal) = upload(&pair, bytes).await;
    assert_eq!(status, StatusCode::CONFLICT, "{refusal}");
    let stage = format!("POST {}/stage", pair.target);
    assert_eq!(pair.dest.send(&stage, metadata(&pair)).await.0, 409);
    assert!(!pair.moved().exists());
    let mut bad = metadata(&pair);
    bad["branch"] = json!("-b");
    assert_eq!(pair.dest.send(&stage, bad).await.0, 400);
}

#[tokio::test]
async fn the_destination_fetches_before_it_says_what_it_has() {
    let pair = Pair::start().await;
    let advertise = format!("GET {}", pair.target);
    let advert = pair.dest.data(&advertise, "").await;
    assert_eq!(advert["fetch"], json!({"status":"updated","reason":null}));
    let review = format!("POST {}/review", pair.origin);
    let reviewed = pair.source.data(&review, &advert).await;
    assert_eq!(reviewed["git"]["commits"]["total"], 1);
    let origin = pair.server.with_file_name("origin.git");
    git(
        &pair.mac,
        &["push", "-q", origin.to_str().unwrap(), "HEAD:published"],
    );
    let advert = pair.dest.data(&advertise, "").await;
    let reviewed = pair.source.data(&review, &advert).await;
    assert_eq!(reviewed["git"]["commits"]["total"], 0);
    let gone = ["remote", "set-url", "origin", "/nowhere"];
    git(&pair.server, &gone);
    let advert = pair.dest.data(&advertise, "").await;
    assert_eq!(advert["fetch"]["status"], "failed");
    pair.source.data(&review, &advert).await;
}

#[tokio::test]
async fn files_left_out_stay_on_the_source_and_both_sides_name_them() {
    let mut pair = Pair::start().await;
    std::fs::write(pair.mac.join(".env"), "TOKEN=1").unwrap();
    std::fs::write(pair.mac.join("notes.txt"), "ordinary").unwrap();
    let leave_out = json!({"leaveOut":[".env"]});
    let review = format!("POST {}/review", pair.origin);
    let choice = merged(pair.check["advert"].clone(), leave_out.clone());
    let review = pair.source.data(&review, choice).await;
    assert_eq!(
        review["git"]["leftOut"],
        json!({"items":[".env"],"total":1})
    );
    pair.check["fingerprint"] = review["git"]["manifest"]["fingerprint"].clone();
    pair.staged["manifest"] = review["git"]["manifest"].clone();

    let commit = format!("POST {}/commit", pair.origin);
    let body = json!({"check":pair.check,"link":pair.link()});
    let (status, _) = pair.source.send(&commit, body).await;
    assert_eq!(
        status,
        StatusCode::CONFLICT,
        "with everything it is another checkout"
    );

    pair.check = merged(pair.check.take(), leave_out);
    pair.staged["leftOut"] = json!([".env"]);
    let receipt = pair.stage().await;
    assert!(pair.moved().join("notes.txt").exists());
    assert!(!pair.moved().join(".env").exists());
    let link = merged(pair.link(), json!({"leftOut":[".env"]}));
    let body = json!({"check":pair.check,"link":pair.link()});
    for _ in 0..2 {
        assert_eq!(pair.source.data(&commit, &body).await, link);
    }
    let stored = format!("GET {}", pair.origin);
    assert_eq!(pair.source.data(&stored, "").await, link);
    assert!(pair.mac.join(".env").exists());

    let activate = format!("POST {}/activate", pair.target);
    let chat = pair.dest.data(&activate, &receipt).await;
    let read = format!("GET /api/chats/{}/messages", chat["id"].as_str().unwrap());
    let history = pair.dest.data(&read, "").await.to_string();
    assert!(history.contains(r#""leftOut":[".env"]"#), "{history}");
}

#[tokio::test]
async fn a_review_refuses_to_leave_out_a_file_that_travels_with_its_commit() {
    let pair = Pair::start().await;
    let review = format!("POST {}/review", pair.origin);
    let choice = |path: &str| merged(pair.check["advert"].clone(), json!({"leaveOut":[path]}));
    let (status, refusal) = pair.source.send(&review, choice("file.txt")).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(refusal["code"], "move_leave_out", "{refusal}");
    let (status, _) = pair.source.send(&review, choice("")).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}
