//! `credential_request` over the agent's own connection, while the person
//! decides in the app.

use std::time::Duration;

use mainframe_runtime::test_support::poll_until;
use mainframe_types::chat::ProcessState;
use mainframe_types::chat_patch::ChatPatch;
use reqwest::RequestBuilder;
use serde_json::{Value, json};

use super::waiting_tests::Desk;
use crate::credentials::test_support::HOST;

impl Desk {
    /// The token of an agent in a running turn of `chat`.
    pub(super) async fn works(&self, chat: &str) -> String {
        let id = chat.to_owned();
        let working = ChatPatch {
            process_state: Some(Some(ProcessState::Working)),
            ..Default::default()
        };
        let stored = self.world.db.call(move |db| db.chats.update(&id, &working));
        stored.await.unwrap();
        let orchestration = &self.ctx.chat.orchestration;
        let session = format!("sess-{chat}");
        let launch = orchestration.issue_launch(chat, &session).await;
        launch.token.expose().to_owned()
    }

    fn tool(&self, token: &str, name: &str, args: Value) -> RequestBuilder {
        self.client.request("POST /mcp").bearer_auth(token).json(
            &json!({ "jsonrpc": "2.0", "id": nanoid::nanoid!(), "method": "tools/call",
                "params": { "name": name, "arguments": args } }),
        )
    }

    /// What the tool answers.
    pub(super) async fn calls(&self, token: &str, name: &str, args: Value) -> String {
        said(self.tool(token, name, args)).await
    }

    /// A call that waits for an approval of `path` while the test goes on.
    pub(super) fn waits_for(
        &self,
        token: &str,
        path: &str,
        timeout_ms: u64,
    ) -> tokio::task::JoinHandle<String> {
        tokio::spawn(said(self.tool(
            token,
            "credential_request",
            get(path, timeout_ms),
        )))
    }

    pub(super) async fn until_waiting(&self, count: usize) {
        let asked = async || self.world.service.requests().len() == count;
        poll_until(Duration::from_secs(10), Duration::from_millis(10), asked)
            .await
            .unwrap_or_else(|_| panic!("{count} requests never waited"));
    }
}

async fn said(call: RequestBuilder) -> String {
    let answer: Value = call.send().await.unwrap().json().await.unwrap();
    answer["result"]["structuredContent"].to_string()
}

pub(super) fn get(path: &str, timeout_ms: u64) -> Value {
    json!({ "credential": "Example", "url": format!("https://{HOST}/{path}"), "timeoutMs": timeout_ms })
}

const LONG: u64 = 15_000;

#[tokio::test]
async fn a_decline_reaches_every_call_that_waited_for_it() {
    let desk = Desk::new().await;
    let token = desk.works(&desk.world.chat).await;
    let first = desk.waits_for(&token, "items", LONG);
    desk.until_waiting(1).await;
    let second = desk.waits_for(&token, "items", LONG);
    // A whole call that started later: by its end the second one waits, too.
    desk.waits_for(&token, "items", 1000).await.unwrap();
    desk.decide(false).await;
    for call in [first, second] {
        let answer = call.await.unwrap();
        assert!(answer.contains("The user declined this"), "{answer}");
    }
    assert!(
        desk.world.service.requests().is_empty(),
        "nobody asks again"
    );
}

/// An agent is told to repeat a call that nobody answered yet.
#[tokio::test]
async fn a_decline_between_two_calls_reaches_each_repeated_one_and_no_later_one() {
    let desk = Desk::new().await;
    let token = desk.works(&desk.world.chat).await;
    let pair = || [0, 1].map(|_| desk.waits_for(&token, "items", 1000));
    for call in pair() {
        let answer = call.await.unwrap();
        assert!(answer.contains("waiting_for_approval"), "{answer}");
    }
    desk.decide(false).await;
    for call in pair() {
        let answer = call.await.unwrap();
        assert!(answer.contains("The user declined this"), "{answer}");
    }
    assert!(desk.world.service.requests().is_empty());
    let later = desk.waits_for(&token, "items", 1000).await.unwrap();
    assert!(later.contains("waiting_for_approval"), "{later}");
}

#[tokio::test]
async fn a_decline_leaves_a_call_for_something_else_waiting() {
    let desk = Desk::new().await;
    let token = desk.works(&desk.world.chat).await;
    let first = desk.waits_for(&token, "items", LONG);
    desk.until_waiting(1).await;
    let declined = desk.world.service.requests()[0].id.clone();
    let other = desk.waits_for(&token, "others", 3000);
    desk.until_waiting(2).await;
    desk.world.service.decline(&declined).unwrap();
    assert!(first.await.unwrap().contains("The user declined this"));
    let answer = other.await.unwrap();
    assert!(answer.contains("waiting_for_approval"), "{answer}");
    assert_eq!(desk.world.service.requests().len(), 1);
}

#[tokio::test]
async fn a_decline_outweighs_a_wider_approval_when_the_call_is_repeated() {
    let desk = Desk::new().await;
    let token = desk.works(&desk.world.chat).await;
    desk.waits_for(&token, "items", 1000).await.unwrap();
    desk.decide(false).await;
    desk.agent_asks(&desk.world.coordinator.1).await;
    let request = desk.world.service.requests().remove(0);
    let every = desk.world.app.sign_scope(&request, None, true);
    let approved = desk.world.service.approve(&request.id, every).await;
    approved.unwrap();
    let answer = desk.waits_for(&token, "items", 1000).await.unwrap();
    assert!(answer.contains("The user declined this"), "{answer}");
}
