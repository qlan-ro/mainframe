//! How an accepted offer ends, and who can still ask about it.
use crate::support::{Harness, NORTHWIND, Team, person, team};
use axum::http::StatusCode;
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use serde_json::{Value, json};

const OFFERS: &str = "/v1/projects/northwind/handoffs";

fn worker(byte: u8) -> Value {
    json!({"publicKey": URL_SAFE_NO_PAD.encode([byte; 32])})
}

async fn accepted(t: &Team, source: &str) -> String {
    let body = json!({"requestId":source,"sourceId":source,
        "recipientId":t.olivia_membership,"title":"Fix sign-in"});
    let path = format!("{OFFERS}/{}", t.james.post(OFFERS, body).await.str("id"));
    let accepted = t.olivia.post(&format!("{path}/accept"), json!({})).await;
    assert_eq!(accepted.str("status"), "accepted");
    path
}

#[tokio::test]
async fn the_recipient_can_give_up_a_chat_they_accepted_until_it_is_theirs() {
    let h = Harness::new();
    let t = team(&h).await;
    let path = accepted(&t, "lost").await;
    let decline = format!("{path}/decline");
    let declined = t.olivia.post(&decline, json!({})).await;
    assert_eq!(declined.str("status"), "declined");
    let late = t.olivia.post(&format!("{path}/accept"), json!({})).await;
    late.fails(StatusCode::CONFLICT, "handoff_decided");
    let late = t.olivia.post(&format!("{path}/complete"), worker(1)).await;
    late.fails(StatusCode::CONFLICT, "handoff_decided");

    let path = accepted(&t, "found").await;
    let complete = format!("{path}/complete");
    t.olivia.post(&complete, worker(1)).await.data();
    let late = t.olivia.post(&format!("{path}/decline"), json!({})).await;
    late.fails(StatusCode::CONFLICT, "handoff_decided");
}

#[tokio::test]
async fn one_worker_completes_an_offer_and_everyone_sees_which() {
    let h = Harness::new();
    let t = team(&h).await;
    let complete = format!("{}/complete", accepted(&t, "chat").await);
    t.olivia
        .post(&complete, json!({"publicKey":"nonsense"}))
        .await
        .fails(StatusCode::BAD_REQUEST, "invalid_key");
    let done = t.olivia.post(&complete, worker(1)).await;
    assert_eq!(done.str("completedKey"), worker(1)["publicKey"]);
    let again = t.olivia.post(&complete, worker(1)).await;
    assert_eq!(again.data(), done.data(), "a lost reply");
    let other = t.olivia.post(&complete, worker(2)).await;
    other.fails(StatusCode::CONFLICT, "handoff_taken");
    assert_eq!(t.james.list(OFFERS).await, [done.data().clone()]);
}

#[tokio::test]
async fn both_people_learn_how_an_offer_ended_after_they_lost_the_project() {
    let h = Harness::new();
    let t = team(&h).await;
    let third = h.client(&person("Third"));
    third.accept(&t.james.invite().await).await.data();
    let done = accepted(&t, "done").await;
    t.olivia
        .post(&format!("{done}/complete"), worker(1))
        .await
        .data();
    let open = accepted(&t, "open").await;
    assert_eq!(t.olivia.get(&open).await.str("status"), "accepted");
    let member = format!("{NORTHWIND}/members/{}", t.olivia_membership);
    t.james.delete(&member).await.data();
    let rejoin = async || {
        t.olivia
            .accept(&t.james.invite().await)
            .await
            .data()
            .clone()
    };
    for rejoined in [false, true] {
        if rejoined {
            rejoin().await;
        }
        assert_eq!(t.olivia.get(&open).await.str("status"), "withdrawn");
        assert_eq!(t.olivia.get(&done).await.str("status"), "completed");
    }
    let private = third.get(&open).await;
    private.fails(StatusCode::NOT_FOUND, "handoff_not_found");

    t.james.delete(NORTHWIND).await.data();
    for person in [&t.james, &t.olivia] {
        let gone = person.get(&open).await;
        gone.fails(StatusCode::GONE, "project_deleted");
    }
    let unknown = "/v1/projects/elsewhere/handoffs/unknown";
    let unknown = t.james.get(unknown).await;
    unknown.fails(StatusCode::NOT_FOUND, "handoff_not_found");
}
