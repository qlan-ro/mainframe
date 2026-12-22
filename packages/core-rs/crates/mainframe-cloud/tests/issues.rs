use axum::http::StatusCode;
use serde_json::{Value, json};

use crate::support::{Client, Harness, ISSUES, NORTHWIND, person, team};

const BAD: StatusCode = StatusCode::BAD_REQUEST;

fn issue_path(issue: &Value) -> String {
    format!("{ISSUES}/{}", issue["id"].as_str().unwrap())
}

async fn create(client: &Client, body: Value) -> Value {
    client.post(ISSUES, body).await.data().clone()
}

#[tokio::test]
async fn issue_authorship_comes_from_the_caller_not_the_body() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let spoofed = json!({
        "title": "Launch copy", "requestId": "r1", "assigneeId": team.olivia_membership,
        "authorId": team.olivia_membership, "status": "done", "revision": 9,
    });
    let issue = create(&team.james, spoofed.clone()).await;
    let seen = (&issue["authorId"], &issue["status"], &issue["revision"]);
    assert_eq!(
        seen,
        (&json!(team.james_membership), &json!("open"), &json!(1))
    );
    assert_eq!(issue["description"], "");
    assert_eq!(
        create(&team.james, spoofed).await,
        issue,
        "retry returns the original"
    );
    assert_eq!(team.olivia.list(ISSUES).await, [issue]);

    let outsider = harness.client(&person("Mallory"));
    let reply = outsider
        .post(ISSUES, json!({"title": "x", "requestId": "m1"}))
        .await;
    reply.fails(StatusCode::NOT_FOUND, "project_not_found");
}

#[tokio::test]
async fn comments_are_attributed_and_retried_once() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let issue = create(&team.james, json!({"title": "Brief", "requestId": "r1"})).await;
    let comments = format!("{}/comments", issue_path(&issue));
    let body = json!({"body": "On it", "requestId": "c1", "authorId": team.james_membership});
    let comment = team
        .olivia
        .post(&comments, body.clone())
        .await
        .data()
        .clone();
    assert_eq!(comment["authorId"], json!(team.olivia_membership));
    assert_eq!(team.olivia.post(&comments, body).await.data(), &comment);
    let reused = json!({"body": "Different", "requestId": "c1"});
    let reply = team.olivia.post(&comments, reused).await;
    reply.fails(StatusCode::CONFLICT, "request_id_reused");
    assert_eq!(team.james.list(&comments).await, [comment]);
    let outsider = harness.client(&person("Mallory"));
    outsider
        .get(&comments)
        .await
        .fails(StatusCode::NOT_FOUND, "project_not_found");
}

#[tokio::test]
async fn edits_require_the_current_revision() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let issue = create(&team.james, json!({"title": "Brief", "requestId": "r1"})).await;
    let path = issue_path(&issue);
    let moved = team
        .olivia
        .patch(&path, json!({"revision": 1, "status": "in_progress"}))
        .await;
    assert_eq!(moved.data()["revision"], 2);
    let reply = team
        .james
        .patch(&path, json!({"revision": 1, "title": "Stale"}))
        .await;
    reply.fails(StatusCode::CONFLICT, "stale_revision");
    let reply = team
        .james
        .patch(&path, json!({"title": "No revision"}))
        .await;
    reply.fails(StatusCode::UNPROCESSABLE_ENTITY, "invalid_body");
    let rejected = [
        (
            json!({"revision": 2, "status": "closed"}),
            "invalid_request",
        ),
        (json!({"revision": 2, "title": " "}), "invalid_request"),
        (
            json!({"revision": 2, "assigneeId": "nobody"}),
            "invalid_assignee",
        ),
    ];
    for (body, code) in rejected {
        team.james.patch(&path, body).await.fails(BAD, code);
    }
    assert_eq!(team.james.get(&path).await.data(), moved.data());
}

#[tokio::test]
async fn an_omitted_assignee_is_kept_and_null_clears_it() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let body = json!({"title": "Brief", "assigneeId": team.olivia_membership, "requestId": "r1"});
    let path = issue_path(&create(&team.james, body).await);
    let titled = team
        .james
        .patch(&path, json!({"revision": 1, "title": "Brief v2"}))
        .await;
    assert_eq!(titled.data()["assigneeId"], json!(team.olivia_membership));
    let cleared = team
        .james
        .patch(&path, json!({"revision": 2, "assigneeId": null}))
        .await;
    assert_eq!(cleared.data()["assigneeId"], Value::Null);
    assert_eq!(cleared.data()["title"], "Brief v2");
    assert_eq!(team.olivia.get(&path).await.data(), cleared.data());
}

#[tokio::test]
async fn removal_unassigns_unfinished_issues_and_keeps_attribution() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let assigned = |title: &str| json!({"title": title, "assigneeId": team.olivia_membership, "requestId": title});
    let open = issue_path(&create(&team.james, assigned("Open")).await);
    let done = issue_path(&create(&team.james, assigned("Done")).await);
    team.james
        .patch(&done, json!({"revision": 1, "status": "done"}))
        .await
        .data();
    let hers = issue_path(&create(&team.olivia, json!({"title": "Hers", "requestId": "r3"})).await);

    team.james
        .delete(&format!("{NORTHWIND}/members/{}", team.olivia_membership))
        .await
        .data();
    let unassigned = team.james.get(&open).await.data().clone();
    assert_eq!(
        (&unassigned["assigneeId"], &unassigned["revision"]),
        (&Value::Null, &json!(2))
    );
    let done_issue = team.james.get(&done).await.data().clone();
    assert_eq!(done_issue["assigneeId"], json!(team.olivia_membership));
    let edit =
        json!({"revision": 2, "assigneeId": team.olivia_membership, "description": "Edited"});
    assert_eq!(
        team.james.patch(&done, edit).await.str("assigneeId"),
        team.olivia_membership
    );
    let reopened = team
        .james
        .patch(&done, json!({"revision": 3, "status": "open"}))
        .await;
    assert_eq!(reopened.data()["assigneeId"], Value::Null);
    let authored = team.james.get(&hers).await.data().clone();
    assert_eq!(authored["authorId"], json!(team.olivia_membership));
    let stale = json!({"revision": 2, "assigneeId": team.olivia_membership});
    team.james
        .patch(&open, stale)
        .await
        .fails(BAD, "invalid_assignee");
}

#[tokio::test]
async fn a_rejoined_member_gets_no_assignment_back() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let body = json!({"title": "Open", "assigneeId": team.olivia_membership, "requestId": "r1"});
    let open = issue_path(&create(&team.james, body).await);
    team.james
        .delete(&format!("{NORTHWIND}/members/{}", team.olivia_membership))
        .await
        .data();
    let invitation = team.james.invite("olivia@example.test").await;
    let membership = team.olivia.accept(&invitation).await.str("membershipId");

    assert_eq!(
        team.olivia.get(&open).await.data()["assigneeId"],
        Value::Null
    );
    let reassign = json!({"revision": 2, "assigneeId": membership});
    let reassigned = team.james.patch(&open, reassign).await;
    assert_eq!(reassigned.data()["assigneeId"], json!(membership));
}

#[tokio::test]
async fn deleting_a_project_removes_its_shared_records() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let issue = create(&team.james, json!({"title": "Brief", "requestId": "r1"})).await;
    let comments = format!("{}/comments", issue_path(&issue));
    team.olivia
        .post(&comments, json!({"body": "Hi", "requestId": "c1"}))
        .await
        .data();
    team.james.delete(NORTHWIND).await.data();
    let conn = rusqlite::Connection::open(harness.db_path()).unwrap();
    let sql = "SELECT (SELECT count(*) FROM issues) + (SELECT count(*) FROM comments)
        + (SELECT count(*) FROM memberships) + (SELECT count(*) FROM invitations)";
    let left: i64 = conn.query_row(sql, [], |row| row.get(0)).unwrap();
    assert_eq!(left, 0);
}
