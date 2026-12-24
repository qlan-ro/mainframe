use super::sessions::id;
use super::*;

#[tokio::test]
async fn a_known_revision_answers_unchanged_until_something_the_reader_sees_changes() {
    let worker = Worker::start("shared-bot-revisions").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    let session = id(worker
        .ask("t-a", "direct", "r1", &"Draft a hero. ".repeat(200))
        .await);
    let [(chat, _)] = worker.wait_for_sends(1).await.try_into().unwrap();
    let running = |data: &Value| data["running"] == true && data["rows"][0].is_object();
    let known = worker.read_until("t-a", &session, running).await;
    let revision = known["revision"].as_str().unwrap();
    let route = format!("GET /shared-bot/sessions/{session}?revision={revision}");
    let (_, same) = worker.call(Some("t-a"), &route, Value::Null).await;
    assert_eq!(same["data"], json!({"unchanged":true, "revision":revision}));

    worker.live.end_turn(&chat, "success");
    let ended = worker
        .read_until("t-a", &session, |data| data["running"] == false)
        .await;
    assert_ne!(ended["revision"], known["revision"]);
    let (_, changed) = worker.call(Some("t-a"), &route, Value::Null).await;
    assert_eq!(changed["data"], ended);

    let request = worker
        .client
        .request(&format!("GET /shared-bot/sessions/{session}"));
    let packed = request
        .bearer_auth("t-a")
        .header("accept-encoding", "gzip")
        .send()
        .await
        .unwrap();
    assert_eq!(packed.headers()["content-encoding"], "gzip");
    assert_eq!(packed.headers()["cache-control"], "no-store");
}
