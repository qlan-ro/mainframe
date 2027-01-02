//! What happens to a member's work once Cloud says their access ended.
use std::sync::atomic::Ordering;
use std::time::Duration;

use mainframe_runtime::test_support::poll_until;

use super::sessions::id;
use super::*;

const WAIT: Duration = Duration::from_secs(5);
const STEP: Duration = Duration::from_millis(10);

/// A grant that also lets the worker ask whether the member's access lasts.
fn lasting(member: &str) -> Value {
    let mut answer = grant(member);
    answer["data"]["receipt"] = json!(format!("receipt-{member}"));
    answer
}

fn standing(active: bool, removed: bool) -> Value {
    json!({"data": {"active": active, "removed": removed}})
}

impl Worker {
    /// From now on Cloud answers `status` and `answer` about `member`'s access.
    async fn standing(&self, member: &str, status: u16, answer: Value) {
        let asked = json!({"projectId": "cloud-1", "workerId": "worker-1", "botId": "bot-1",
            "receipt": format!("receipt-{member}")});
        Mock::given(method("POST"))
            .and(path(STANDING))
            .and(body_json(asked))
            .respond_with(ResponseTemplate::new(status).set_body_json(answer))
            .with_priority(if status == 200 { 1 } else { 2 })
            .mount(&self.cloud)
            .await;
    }

    async fn wait_until_asked(&self, times: usize) {
        let asked = async || self.times_asked().await >= times;
        let enough = poll_until(WAIT, STEP, asked).await;
        assert!(enough.is_ok(), "Cloud was asked fewer than {times} times");
    }

    async fn times_asked(&self) -> usize {
        let requests = self.cloud.received_requests().await.unwrap();
        let asked = requests.iter().filter(|r| r.url.path() == STANDING);
        asked.count()
    }

    fn has_process(&self, chat: &str) -> bool {
        self.client.ctx.chat.chat_manager.is_chat_running(chat)
    }

    async fn wait_until_ended(&self, chat: &str) {
        let gone = async || !self.has_process(chat);
        let ended = poll_until(WAIT, STEP, gone).await;
        assert!(ended.is_ok(), "the provider session of {chat} still runs");
    }

    /// `ticket`'s member starts a conversation, the `nth` one on this worker.
    async fn begin(&self, ticket: &str, kind: &str, nth: usize) -> (String, String) {
        let session = id(self
            .ask(ticket, kind, &format!("r{nth}"), "Watch the build")
            .await);
        let chat = self.wait_for_sends(nth).await[nth - 1].0.clone();
        (session, chat)
    }
}

#[tokio::test]
async fn a_members_running_turn_and_idle_session_end_with_their_access_and_stay_readable() {
    let worker = Worker::start("shared-bot-ended").await;
    worker.live.exit_on_kill.store(true, Ordering::SeqCst);
    worker.answer("t-a", 200, lasting("m-a")).await;
    worker.answer("t-b", 200, lasting("m-b")).await;
    worker.standing("m-b", 200, standing(true, false)).await;
    // A provider keeps the schedules its agent set in a session like this one.
    let (idle, resting) = worker.begin("t-a", "direct", 1).await;
    worker.live.end_turn(&resting, "success");
    let (stuck, waiting) = worker.begin("t-a", "consult", 2).await;
    let request = super::control::bash("perm-1");
    worker.live.sink(&waiting).on_permission(request);
    let (_, theirs) = worker.begin("t-b", "direct", 3).await;
    assert!(worker.has_process(&resting) && worker.has_process(&waiting));

    worker.standing("m-a", 200, standing(false, false)).await;
    worker.wait_until_ended(&resting).await;
    worker.wait_until_ended(&waiting).await;

    assert!(worker.has_process(&theirs), "another member's run goes on");
    for session in [idle, stuck] {
        let read = worker
            .read_until("t-b", &session, |d| {
                d["running"] == false && d["waiting"] == false
            })
            .await;
        assert_eq!(read["rows"][0]["text"], "Watch the build", "{read}");
    }
}

#[tokio::test]
async fn only_a_clear_answer_from_cloud_ends_a_members_work() {
    for (case, status, answer) in [
        ("an older Cloud", 404, json!({"error": "not found"})),
        ("a refused question", 422, json!({"error": "invalid"})),
        ("a broken Cloud", 503, json!({})),
        ("an unreadable answer", 200, json!({"data": {}})),
        ("access goes on", 200, standing(true, false)),
    ] {
        let worker = Worker::start("shared-bot-goes-on").await;
        worker.answer("t-a", 200, lasting("m-a")).await;
        worker.standing("m-a", status, answer).await;
        let (_, chat) = worker.begin("t-a", "direct", 1).await;
        worker.wait_until_asked(3).await;
        assert!(worker.has_process(&chat), "{case}");
        assert!(worker.live.turn_running(&chat), "{case}");
    }
}

#[tokio::test]
async fn a_member_without_a_receipt_is_not_asked_about_and_keeps_working() {
    for receipt in [Value::Null, json!(""), json!("  ")] {
        let worker = Worker::start("shared-bot-no-receipt").await;
        let mut answer = grant("m-a");
        answer["data"]["receipt"] = receipt.clone();
        worker.answer("t-a", 200, answer).await;
        worker.answer("t-b", 200, lasting("m-b")).await;
        let (_, chat) = worker.begin("t-a", "direct", 1).await;
        worker.begin("t-b", "direct", 2).await;
        worker.standing("m-b", 200, standing(true, false)).await;
        worker.wait_until_asked(3).await;
        for request in worker.cloud.received_requests().await.unwrap() {
            if request.url.path() == STANDING {
                let body: Value = request.body_json().unwrap();
                assert_eq!(body["receipt"], "receipt-m-b", "{receipt:?}");
            }
        }
        assert!(worker.has_process(&chat), "{receipt:?}");
    }
}

#[tokio::test]
async fn a_run_whose_question_was_never_recorded_as_accepted_ends_too() {
    let worker = Worker::start("shared-bot-unrecorded").await;
    worker.live.exit_on_kill.store(true, Ordering::SeqCst);
    worker.answer("t-a", 200, lasting("m-a")).await;
    let broken = worker.client.ctx.core.db.call(|db| {
        let refuse = "CREATE TRIGGER refuse BEFORE UPDATE OF accepted_at ON shared_bot_requests
             BEGIN SELECT RAISE(ABORT, 'disk full'); END";
        Ok(db.connection().execute_batch(refuse)?)
    });
    broken.await.unwrap();
    let (status, _) = worker.ask("t-a", "direct", "r1", "Watch the build").await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
    let chat = worker.wait_for_sends(1).await[0].0.clone();
    assert!(worker.has_process(&chat));
    let list = "GET /shared-bot/sessions";
    let (_, listed) = worker.call(Some("t-a"), list, Value::Null).await;
    assert_eq!(listed["data"], json!([]), "members still don't see it");

    worker.standing("m-a", 200, standing(false, false)).await;
    worker.wait_until_ended(&chat).await;
}

#[tokio::test]
async fn a_removed_bot_finishes_its_running_turn_and_later_ones_are_ended() {
    let worker = Worker::start("shared-bot-removed").await;
    worker.live.exit_on_kill.store(true, Ordering::SeqCst);
    worker.answer("t-a", 200, lasting("m-a")).await;
    let (_, resting) = worker.begin("t-a", "direct", 1).await;
    worker.live.end_turn(&resting, "success");
    let (_, busy) = worker.begin("t-a", "consult", 2).await;

    worker.standing("m-a", 200, standing(true, true)).await;
    worker.wait_until_ended(&resting).await;
    worker
        .wait_until_asked(worker.times_asked().await + 3)
        .await;
    assert!(worker.has_process(&busy) && worker.live.turn_running(&busy));

    // The provider starts a turn by itself, as it does when a schedule is due.
    worker.live.end_turn(&busy, "success");
    let said = json!([{"type": "text", "text": "Checking again"}]);
    let said = serde_json::from_value(said).unwrap();
    worker.live.sink(&busy).on_message(said, None);
    assert!(worker.client.ctx.chat.chat_manager.is_chat_working(&busy));
    worker.wait_until_ended(&busy).await;
}

#[tokio::test]
async fn a_slow_answer_about_one_member_does_not_hold_up_the_others() {
    let worker = Worker::start("shared-bot-slow-cloud").await;
    for (nth, member) in ["a", "b", "c"].into_iter().enumerate() {
        let ticket = format!("t-{member}");
        let answer = lasting(&format!("m-{member}"));
        worker.answer(&ticket, 200, answer).await;
        worker.begin(&ticket, "direct", nth + 1).await;
    }
    let slow = ResponseTemplate::new(200)
        .set_body_json(standing(true, false))
        .set_delay(WAIT * 2);
    Mock::given(method("POST"))
        .and(path(STANDING))
        .respond_with(slow)
        .mount(&worker.cloud)
        .await;
    let before = worker.times_asked().await;
    worker.wait_until_asked(before + 3).await;
}
