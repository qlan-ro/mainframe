use axum::http::StatusCode;
use serde_json::{Value, json};

use crate::support::{Client, Harness, ISSUES, NORTHWIND, Team, device, person, team};
use crate::workers::{WORKERS, grant, registration};

const URL: &str = "/v1/workspace";
const SHARES: &str = "/v1/projects/northwind/shares";

pub(crate) async fn cursor(client: &Client) -> i64 {
    client.get(URL).await.data()["noticesCursor"]
        .as_i64()
        .unwrap()
}

/// The caller's notices after `since` and the next cursor.
pub(crate) async fn news(client: &Client, since: i64) -> (Vec<Value>, i64) {
    let reply = client.get(&format!("{URL}?since={since}")).await;
    let data = reply.data();
    let notices = data["notices"].as_array().unwrap().clone();
    (notices, data["noticesCursor"].as_i64().unwrap())
}

pub(crate) fn kinds(notices: &[Value]) -> Vec<&str> {
    notices
        .iter()
        .map(|n| n["kind"].as_str().unwrap())
        .collect()
}

pub(crate) async fn share(t: &Team, source: char, audience: Value) -> String {
    let mut body = json!({"requestId":format!("share-{source}"),
        "sourceId":format!("branch_{}", source.to_string().repeat(21))});
    body.as_object_mut()
        .unwrap()
        .extend(audience.as_object().unwrap().clone());
    t.james.post(SHARES, body).await.str("id")
}

pub(crate) async fn publish(t: &Team, request: &str) -> String {
    let body = json!({"requestId":request, "expectedVersion":0, "note":"secret note",
        "bundle":{"title":"Launch brief", "entrypoint":"index.html",
            "files":[{"path":"index.html", "contentBase64":"PGgxPkE8L2gxPg=="}]}});
    t.james
        .post(&format!("{NORTHWIND}/artifacts"), body)
        .await
        .str("artifactId")
}

pub(crate) async fn offer(t: &Team) -> String {
    let body = json!({"requestId":"offer", "sourceId":"chat", "title":"Fix sign-in",
        "recipientId":t.olivia_membership});
    t.james
        .post(&format!("{NORTHWIND}/handoffs"), body)
        .await
        .str("id")
}

#[tokio::test]
async fn a_member_hears_who_shared_what_kind_where_and_when_but_no_titles() {
    let h = Harness::new();
    let t = team(&h).await;
    let start = cursor(&t.olivia).await;
    let session = share(&t, 'a', json!({"audience":"project"})).await;
    let artifact = publish(&t, "brief").await;
    let chat = offer(&t).await;
    let reply = t.olivia.get(&format!("{URL}?since={start}")).await;
    let notices = reply.data()["notices"].as_array().unwrap();
    for (notice, (kind, item)) in
        notices
            .iter()
            .zip([("session", session), ("artifact", artifact), ("chat", chat)])
    {
        assert_eq!(
            *notice,
            json!({"id":notice["id"], "kind":kind, "projectId":"northwind", "itemId":item,
                "from":{"membershipId":t.james_membership, "name":"James"},
                "createdAt":notice["createdAt"]})
        );
        assert!(notice["createdAt"].is_string());
    }
    assert_eq!(notices.len(), 3);
    let text = reply.data()["notices"].to_string();
    for hidden in ["Launch brief", "secret note", "Fix sign-in"] {
        assert!(!text.contains(hidden), "{hidden}");
    }
    let (own, _) = news(&t.james, 0).await;
    assert!(own.is_empty(), "nobody hears of their own work");
    let next = reply.data()["noticesCursor"].as_i64().unwrap();
    assert!(news(&t.olivia, next).await.0.is_empty());
    let first = t.olivia.get(URL).await;
    assert_eq!(first.data()["notices"], json!([]), "no cursor, no backlog");
}

#[tokio::test]
async fn an_unchanged_workspace_answers_with_its_revision_only() {
    let h = Harness::new();
    let t = team(&h).await;
    let mut known = t.olivia.get(URL).await.str("revision");
    let poll = async |known: &str| {
        let reply = t.olivia.get(&format!("{URL}?revision={known}")).await;
        let changed = reply.data().get("unchanged").is_none();
        assert_eq!(changed, reply.data().get("projects").is_some());
        (changed, reply.str("revision"))
    };
    assert_eq!(poll(&known).await, (false, known.clone()));

    let issue = t
        .james
        .post(ISSUES, json!({"title":"Review", "requestId":"r"}))
        .await
        .str("id");
    let edit = json!({"revision":1, "status":"done"});
    for step in ["issue", "edit", "coordinator", "share", "transfer"] {
        match step {
            "edit" => {
                let path = format!("{ISSUES}/{issue}");
                t.james.patch(&path, edit.clone()).await.data();
            }
            "coordinator" => {
                let body = json!({"name":"Mira", "revision":0});
                let path = format!("{NORTHWIND}/coordinator");
                t.james.put(&path, body).await.data();
            }
            "share" => drop(share(&t, 'a', json!({"audience":"project"})).await),
            "transfer" => {
                let body = json!({"membershipId":t.olivia_membership});
                let path = format!("{NORTHWIND}/transfer");
                t.james.post(&path, body).await.data();
            }
            _ => {}
        }
        let (changed, next) = poll(&known).await;
        assert!(changed && next != known, "{step}");
        assert_eq!(poll(&next).await, (false, next.clone()), "{step}");
        known = next;
    }
    let path = format!("{NORTHWIND}/members/{}", t.james_membership);
    t.olivia.delete(&path).await.data();
    let left = t.james.get(&format!("{URL}?revision={known}")).await;
    assert_eq!(left.data()["projects"], json!([]), "a former member");
}

#[tokio::test]
async fn a_known_revision_never_hides_a_notice_the_client_has_not_read() {
    let h = Harness::new();
    let t = team(&h).await;
    let start = cursor(&t.olivia).await;
    share(&t, 'a', json!({"audience":"project"})).await;
    let revision = t.olivia.get(URL).await.str("revision");
    let reply = t
        .olivia
        .get(&format!("{URL}?revision={revision}&since={start}"))
        .await;
    assert_eq!(reply.data()["notices"].as_array().unwrap().len(), 1);
    for query in ["since=x", "after=1"] {
        t.olivia
            .get(&format!("{URL}?{query}"))
            .await
            .fails(StatusCode::BAD_REQUEST, "invalid_request");
    }
    h.anonymous()
        .get(URL)
        .await
        .fails(StatusCode::UNAUTHORIZED, "unauthenticated");
}

#[tokio::test]
async fn only_people_who_gain_access_hear_of_a_changed_audience() {
    let h = Harness::new();
    let t = team(&h).await;
    let sam = h.client(&person("Sam"));
    let joined = sam.accept(&t.james.invite().await).await;
    let sam_id = joined.str("membershipId");
    let olivia = &t.olivia_membership;
    let selected = json!({"audience":"selected", "membershipIds":[olivia]});
    let id = share(&t, 'a', selected).await;
    assert_eq!(kinds(&news(&t.olivia, 0).await.0), ["session"]);
    assert!(news(&sam, 0).await.0.is_empty());

    let path = format!("{SHARES}/{id}");
    let both = json!({"revision":1, "audience":"selected", "membershipIds":[olivia, sam_id]});
    t.james.patch(&path, both).await.data();
    let everyone = json!({"revision":2, "audience":"project"});
    t.james.patch(&path, everyone).await.data();
    for member in [&t.olivia, &sam] {
        assert_eq!(kinds(&news(member, 0).await.0), ["session"]);
    }
    t.james.delete(&path).await.data();
    assert!(
        news(&sam, 0).await.0.is_empty(),
        "an ended share is no news"
    );
}

#[tokio::test]
async fn a_share_on_a_project_worker_reaches_only_members_with_access_to_it() {
    let h = Harness::new();
    let t = team(&h).await;
    let worker = t.james.post(WORKERS, registration()).await.str("id");
    let audience = json!({"audience":"project", "workerId":worker});
    share(&t, 'a', audience.clone()).await;
    assert!(news(&t.olivia, 0).await.0.is_empty());
    let olivia = &t.olivia_membership;
    grant(&t.james, &worker, olivia, 1, true).await.data();
    share(&t, 'b', audience).await;
    assert_eq!(news(&t.olivia, 0).await.0.len(), 1);
    grant(&t.james, &worker, olivia, 2, false).await.data();
    assert!(news(&t.olivia, 0).await.0.is_empty());
}

#[tokio::test]
async fn old_offers_and_old_memberships_bring_no_news() {
    let h = Harness::new();
    let t = team(&h).await;
    let id = offer(&t).await;
    assert_eq!(kinds(&news(&t.olivia, 0).await.0), ["chat"]);
    let path = format!("{NORTHWIND}/handoffs/{id}/withdraw");
    t.james.post(&path, json!({})).await.data();
    assert!(news(&t.olivia, 0).await.0.is_empty());

    publish(&t, "brief").await;
    let path = format!("{NORTHWIND}/members/{}", t.olivia_membership);
    t.james.delete(&path).await.data();
    assert!(news(&t.olivia, 0).await.0.is_empty());
    let link = t.james.invite().await;
    t.olivia.accept(&link).await.data();
    assert!(news(&t.olivia, 0).await.0.is_empty(), "a new membership");
    publish(&t, "plan").await;
    assert_eq!(kinds(&news(&t.olivia, 0).await.0), ["artifact"]);
}

#[tokio::test]
async fn a_long_backlog_arrives_in_pages_and_old_notices_go() {
    let h = Harness::new();
    let t = team(&h).await;
    for n in 0..101 {
        publish(&t, &format!("brief-{n}")).await;
    }
    let (first, next) = news(&t.olivia, 0).await;
    let (rest, last) = news(&t.olivia, next).await;
    assert_eq!((first.len(), rest.len()), (100, 1));
    assert!(news(&t.olivia, last).await.0.is_empty());
    h.sql(
        "UPDATE notices SET created_at='2020-01-01T00:00:00.000Z'",
        &[],
    );
    publish(&t, "new").await;
    assert_eq!(news(&t.olivia, 0).await.0.len(), 1);
}

#[tokio::test]
async fn the_numbers_a_person_gets_tell_nothing_about_other_peoples_projects() {
    let h = Harness::new();
    let t = team(&h).await;
    let sam = h.client(&person("Sam"));
    let project = json!({"id":"garden", "name":"Garden"});
    t.james.post("/v1/projects", project).await.data();
    let link = t.james.post("/v1/projects/garden/invitations", device());
    sam.accept(&link.await.str("link")).await.data();
    let numbers = |notices: &[Value]| -> Vec<i64> {
        notices.iter().map(|n| n["id"].as_i64().unwrap()).collect()
    };
    let elsewhere = async |n: usize| {
        let body = json!({"requestId":format!("garden-{n}"), "expectedVersion":0, "note":"",
            "bundle":{"title":"Plan", "entrypoint":"index.html",
                "files":[{"path":"index.html", "contentBase64":"PGgxPkE8L2gxPg=="}]}});
        let path = "/v1/projects/garden/artifacts";
        t.james.post(path, body).await.data();
    };
    publish(&t, "brief").await;
    let before = cursor(&t.olivia).await;
    for n in 0..3 {
        elsewhere(n).await;
    }
    assert_eq!(cursor(&t.olivia).await, before, "nothing for Olivia");
    publish(&t, "plan").await;
    let (olivia, next) = news(&t.olivia, 0).await;
    assert_eq!((numbers(&olivia), next), (vec![1, 2], 2));
    let (theirs, next) = news(&sam, 0).await;
    assert_eq!((numbers(&theirs), next), (vec![1, 2, 3], 3));
}

#[tokio::test]
async fn a_cursor_never_goes_back_when_a_project_or_its_notices_go() {
    let h = Harness::new();
    let t = team(&h).await;
    publish(&t, "brief").await;
    let known = cursor(&t.olivia).await;
    let path = format!("{NORTHWIND}/members/{}", t.olivia_membership);
    t.james.delete(&path).await.data();
    assert_eq!(cursor(&t.olivia).await, known);
    t.olivia.accept(&t.james.invite().await).await.data();
    publish(&t, "plan").await;
    assert_eq!(kinds(&news(&t.olivia, known).await.0), ["artifact"]);
}
