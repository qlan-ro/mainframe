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

#[tokio::test]
async fn deleting_the_project_keeps_the_answer_about_a_chat_that_may_have_arrived() {
    let h = Harness::new();
    let t = team(&h).await;
    let (done, open) = (accepted(&t, "done").await, accepted(&t, "open").await);
    let complete = format!("{done}/complete");
    let completed = t.olivia.post(&complete, worker(1)).await.data().clone();
    let pending =
        json!({"requestId":"p","sourceId":"p","recipientId":t.olivia_membership,"title":"Fix"});
    let pending = format!("{OFFERS}/{}", t.james.post(OFFERS, pending).await.str("id"));

    t.james.delete(NORTHWIND).await.data();
    for person in [&t.james, &t.olivia] {
        let mut kept = completed.clone();
        kept["title"] = json!("");
        assert_eq!(person.get(&done).await.data(), &kept, "without its title");
        assert_eq!(person.get(&open).await.str("status"), "withdrawn");
        let gone = person.get(&pending).await;
        gone.fails(StatusCode::GONE, "project_deleted");
    }
    let stranger = h.client(&person("Third")).get(&done).await;
    stranger.fails(StatusCode::GONE, "project_deleted");
}

#[tokio::test]
async fn an_offer_makes_way_for_another_only_while_nobody_accepted_it() {
    let h = Harness::new();
    let t = team(&h).await;
    let open = json!({"requestId":"r","sourceId":"pending","recipientId":t.olivia_membership,"title":"Fix"});
    let pending = format!("{OFFERS}/{}", t.james.post(OFFERS, open).await.str("id"));
    let supersede = format!("{pending}/supersede");
    let stranger = t.olivia.post(&supersede, json!({})).await;
    stranger.fails(StatusCode::NOT_FOUND, "handoff_not_found");
    for _ in ["first", "a lost reply"] {
        let ended = t.james.post(&supersede, json!({})).await;
        assert_eq!(ended.str("status"), "withdrawn");
    }
    let late = t.olivia.post(&format!("{pending}/accept"), json!({})).await;
    late.fails(StatusCode::CONFLICT, "handoff_decided");
    assert_eq!(t.olivia.get(&pending).await.str("status"), "withdrawn");

    let path = accepted(&t, "accepted").await;
    let late = t.james.post(&format!("{path}/supersede"), json!({})).await;
    late.fails(StatusCode::CONFLICT, "handoff_accepted");
    assert_eq!(t.olivia.get(&path).await.str("status"), "accepted");
}

#[tokio::test]
async fn accepting_and_superseding_at_once_has_one_winner() {
    let h = Harness::new();
    let t = team(&h).await;
    for round in 0..8 {
        let source = format!("chat-{round}");
        let body = json!({"requestId":source,"sourceId":source,"recipientId":t.olivia_membership,"title":"Fix"});
        let path = format!("{OFFERS}/{}", t.james.post(OFFERS, body).await.str("id"));
        let (accept, supersede) = (format!("{path}/accept"), format!("{path}/supersede"));
        let (accept, supersede) = tokio::join!(
            t.olivia.post(&accept, json!({})),
            t.james.post(&supersede, json!({}))
        );
        assert_ne!(accept.status.is_success(), supersede.status.is_success());
        let winner = match accept.status.is_success() {
            true => "accepted",
            false => "withdrawn",
        };
        assert_eq!(t.james.get(&path).await.str("status"), winner);
    }
}
