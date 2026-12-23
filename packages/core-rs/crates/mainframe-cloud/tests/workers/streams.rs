use std::time::Duration;

use axum::http::StatusCode;
use serde_json::{Value, json};

use super::{WORKERS, grant, registration};
use crate::support::{Client, Harness, NORTHWIND, Team, person, team};

/// How often the gateway asks about an open stream.
const RECHECK: Duration = Duration::from_secs(15);

struct Setup {
    h: Harness,
    t: Team,
    callback: Client,
    worker: String,
}

/// Olivia works on James's worker.
async fn setup() -> Setup {
    let h = Harness::new();
    let t = team(&h).await;
    let worker = t.james.post(WORKERS, registration()).await.str("id");
    grant(&t.james, &worker, &t.olivia_membership, 1, true)
        .await
        .data();
    Setup {
        callback: h.anonymous(),
        h,
        t,
        worker,
    }
}

impl Setup {
    async fn issue(&self, member: &Client, renews: Option<&Value>) -> Value {
        let body = renews.map_or(json!({}), |old| json!({"renews":old["ticket"]}));
        let path = format!("{WORKERS}/{}/access", self.worker);
        let reply = member.post(&path, body).await;
        json!({"projectId":"northwind", "workerId":self.worker,
            "workspaceId":reply.str("workspaceId"), "ticket":reply.str("ticket")})
    }

    async fn release(&self, member: &Client, ticket: &Value, renewed: bool) {
        let path = format!("{WORKERS}/{}/access/release", self.worker);
        let body = json!({"ticket":ticket["ticket"], "renewed":renewed});
        member.post(&path, body).await.data();
    }

    async fn admit(&self, ticket: &Value) -> Option<Value> {
        let reply = self
            .callback
            .post("/v1/worker-access/check", ticket.clone())
            .await;
        let mut stream = ticket.clone();
        stream.as_object_mut().unwrap().remove("ticket");
        stream["stream"] = reply.data().get("stream")?.clone();
        Some(stream)
    }

    async fn open(&self, stream: &Value) -> bool {
        let reply = self
            .callback
            .post("/v1/worker-access/stream", stream.clone())
            .await;
        reply.data()["active"].as_bool().unwrap()
    }

    async fn stays_open(&self, stream: &Value, time: Duration) {
        for _ in 0..time.as_secs() / RECHECK.as_secs() {
            tokio::time::advance(RECHECK).await;
            assert!(self.open(stream).await);
        }
    }
}

#[tokio::test(start_paused = true)]
async fn a_stream_outlives_its_ticket_until_the_person_leaves() {
    let s = setup().await;
    let olivia = &s.t.olivia;
    let ticket = s.issue(olivia, None).await;
    let stream = s.admit(&ticket).await.unwrap();
    s.stays_open(&stream, Duration::from_secs(600)).await;
    assert!(s.admit(&ticket).await.is_none());

    let next = s.issue(olivia, Some(&ticket)).await;
    s.release(olivia, &ticket, true).await;
    assert_eq!(s.admit(&next).await.unwrap(), stream);
    s.stays_open(&stream, Duration::from_secs(600)).await;
    s.release(&s.t.james, &next, false).await;
    assert!(s.open(&stream).await);
    s.release(olivia, &next, false).await;
    assert!(!s.open(&stream).await);
}

#[tokio::test]
async fn leaving_ends_a_renewal_whose_answer_got_lost() {
    let s = setup().await;
    let ticket = s.issue(&s.t.olivia, None).await;
    let stream = s.admit(&ticket).await.unwrap();
    let lost = s.issue(&s.t.olivia, Some(&ticket)).await;
    s.release(&s.t.olivia, &ticket, false).await;
    assert!(!s.open(&stream).await);
    assert!(s.admit(&lost).await.is_none());
}

#[tokio::test]
async fn losing_access_ends_a_renewed_stream_and_restoring_it_never_revives_one() {
    let s = setup().await;
    let (olivia, id) = (&s.t.olivia, &s.t.olivia_membership);
    let ticket = s.issue(olivia, None).await;
    let stream = s.admit(&ticket).await.unwrap();
    let next = s.issue(olivia, Some(&ticket)).await;
    grant(&s.t.james, &s.worker, id, 2, false).await.data();
    grant(&s.t.james, &s.worker, id, 3, true).await.data();
    let after = s.issue(olivia, Some(&next)).await;
    let fresh = s.admit(&after).await.unwrap();
    assert_ne!(fresh, stream);
    assert!(!s.open(&stream).await);

    assert!(s.open(&fresh).await);
    let member = format!("{NORTHWIND}/members/{id}");
    olivia.delete(&member).await.data();
    assert!(!s.open(&fresh).await);

    let own = s.issue(&s.t.james, None).await;
    let own = s.admit(&own).await.unwrap();
    s.t.james.delete(NORTHWIND).await.data();
    assert!(!s.open(&own).await);
}

#[tokio::test]
async fn only_the_same_sign_in_continues_a_stream() {
    let s = setup().await;
    let grant = s.h.store.sign_in(person("Olivia")).await.unwrap();
    let mut session = person("Olivia");
    session.session_id = Some(grant.session().to_owned());
    let phone = s.h.client(&session);
    let ticket = s.issue(&phone, None).await;
    let stream = s.admit(&ticket).await.unwrap();
    for other in [&s.t.olivia, &s.t.james] {
        let taken = s.issue(other, Some(&ticket)).await;
        assert_ne!(s.admit(&taken).await.unwrap()["stream"], stream["stream"]);
    }
    for field in ["projectId", "workerId", "workspaceId", "stream"] {
        let mut wrong = stream.clone();
        wrong[field] = json!("other");
        assert!(!s.open(&wrong).await, "{field}");
    }
    assert!(s.open(&stream).await);
    let next = s.issue(&phone, Some(&ticket)).await;
    assert_eq!(s.admit(&next).await.unwrap(), stream);
    s.h.store.sign_out(session, false).await.unwrap();
    assert!(!s.open(&stream).await);
}

#[tokio::test(start_paused = true)]
async fn open_streams_count_as_connections_until_the_gateway_stops_asking() {
    let s = setup().await;
    let mut streams = Vec::new();
    for _ in 0..32 {
        let ticket = s.issue(&s.t.olivia, None).await;
        streams.push(s.admit(&ticket).await.unwrap());
        s.release(&s.t.olivia, &ticket, true).await;
    }
    let path = format!("{WORKERS}/{}/access", s.worker);
    let refused = s.t.olivia.post(&path, json!({})).await;
    refused.fails(StatusCode::TOO_MANY_REQUESTS, "ticket_limit");
    tokio::time::advance(Duration::from_secs(60)).await;
    assert!(!s.open(&streams[0]).await);
    s.issue(&s.t.olivia, None).await;
}
