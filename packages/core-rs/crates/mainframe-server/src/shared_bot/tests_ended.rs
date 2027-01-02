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
async fn a_members_runs_and_schedules_end_with_their_access_and_stay_readable() {
    let worker = Worker::start("shared-bot-ended").await;
    worker.live.exit_on_kill.store(true, Ordering::SeqCst);
    worker.answer("t-a", 200, lasting("m-a")).await;
    worker.answer("t-b", 200, lasting("m-b")).await;
    worker
        .standing("m-b", 200, json!({"data": {"active": true}}))
        .await;
    // Between its turns a provider session holds the schedules its agent set.
    let (idle, scheduled) = worker.begin("t-a", "direct", 1).await;
    worker.live.end_turn(&scheduled, "success");
    let (stuck, waiting) = worker.begin("t-a", "consult", 2).await;
    let request = super::control::bash("perm-1");
    worker.live.sink(&waiting).on_permission(request);
    let (_, theirs) = worker.begin("t-b", "direct", 3).await;
    assert!(worker.has_process(&scheduled) && worker.has_process(&waiting));

    worker
        .standing("m-a", 200, json!({"data": {"active": false}}))
        .await;
    worker.wait_until_ended(&scheduled).await;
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
        ("access goes on", 200, json!({"data": {"active": true}})),
    ] {
        let worker = Worker::start("shared-bot-goes-on").await;
        worker.answer("t-a", 200, lasting("m-a")).await;
        worker.standing("m-a", status, answer).await;
        let (_, chat) = worker.begin("t-a", "direct", 1).await;
        let asked = async || worker.times_asked().await >= 3;
        assert!(poll_until(WAIT, STEP, asked).await.is_ok(), "{case}");
        assert!(worker.has_process(&chat), "{case}");
        assert!(worker.live.turn_running(&chat), "{case}");
    }
}

#[tokio::test]
async fn a_member_without_a_receipt_is_not_asked_about_and_keeps_working() {
    let worker = Worker::start("shared-bot-no-receipt").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    worker.answer("t-b", 200, lasting("m-b")).await;
    let (_, chat) = worker.begin("t-a", "direct", 1).await;
    worker.begin("t-b", "direct", 2).await;
    let active = json!({"data": {"active": true}});
    worker.standing("m-b", 200, active).await;
    let asked = async || worker.times_asked().await >= 3;
    assert!(poll_until(WAIT, STEP, asked).await.is_ok());
    for request in worker.cloud.received_requests().await.unwrap() {
        if request.url.path() == STANDING {
            let body: Value = request.body_json().unwrap();
            assert_eq!(body["receipt"], "receipt-m-b");
        }
    }
    assert!(worker.has_process(&chat));
}
