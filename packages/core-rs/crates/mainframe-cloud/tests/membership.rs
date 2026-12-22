use axum::http::{Method, StatusCode};
use mainframe_cloud::VerifiedMember;
use serde_json::json;

use crate::support::{Harness, ISSUES, NORTHWIND, person, team};

const NOT_FOUND: StatusCode = StatusCode::NOT_FOUND;

#[tokio::test]
async fn every_route_fails_closed_without_a_verified_member() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let anonymous = harness.anonymous();
    let spoof = [
        ("x-forwarded-email", "james@example.test"),
        ("x-forwarded-user", "idp|james"),
    ];
    let routes = [
        (Method::GET, "/v1/me".to_owned()),
        (Method::GET, "/v1/projects".to_owned()),
        (Method::GET, format!("{NORTHWIND}?subject=idp%7Cjames")),
        (Method::POST, ISSUES.to_owned()),
        (Method::DELETE, NORTHWIND.to_owned()),
    ];
    for (method, uri) in routes {
        let body = Some(json!({"subject": "idp|james", "email": "james@example.test"}));
        let reply = anonymous.send(method, &uri, body, &spoof).await;
        reply.fails(StatusCode::UNAUTHORIZED, "unauthenticated");
    }
    let blank = VerifiedMember {
        subject: " ".into(),
        email: "james@example.test".into(),
        name: "James".into(),
    };
    let reply = harness.client(&blank).get("/v1/projects").await;
    reply.fails(StatusCode::UNAUTHORIZED, "unauthenticated");
    assert_eq!(team.james.get(NORTHWIND).await.str("role"), "owner");
}

#[tokio::test]
async fn a_removed_member_loses_access_and_rejoins_with_a_fresh_membership() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let profile = team.olivia.get("/v1/me").await.data().clone();
    let first_invitation = accepted_invitation_ids(&harness).remove(0);
    let olivia_path = format!("{NORTHWIND}/members/{}", team.olivia_membership);
    let james_path = format!("{NORTHWIND}/members/{}", team.james_membership);
    let reply = team.olivia.delete(&james_path).await;
    reply.fails(StatusCode::FORBIDDEN, "owner_required");

    team.james.delete(&olivia_path).await.data();
    team.james.delete(&olivia_path).await.data();
    assert!(team.olivia.list("/v1/projects").await.is_empty());
    team.olivia
        .get(ISSUES)
        .await
        .fails(NOT_FOUND, "project_not_found");
    let reply = team.olivia.accept(&first_invitation).await;
    reply.fails(StatusCode::GONE, "invitation_used");

    let invitation = team.james.invite("olivia@example.test").await;
    let rejoined = team.olivia.accept(&invitation).await;
    assert_ne!(rejoined.str("membershipId"), team.olivia_membership);
    assert_eq!(team.olivia.get("/v1/me").await.data(), &profile);
}

fn accepted_invitation_ids(harness: &Harness) -> Vec<String> {
    let conn = rusqlite::Connection::open(harness.db_path()).unwrap();
    let sql = "SELECT id FROM invitations WHERE status = 'accepted'";
    let mut stmt = conn.prepare(sql).unwrap();
    let rows = stmt.query_map([], |row| row.get(0)).unwrap();
    rows.collect::<Result<_, _>>().unwrap()
}

#[tokio::test]
async fn every_member_reads_the_replaced_coordinator_name() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let project = team.james.get(NORTHWIND).await;
    assert_eq!(project.data()["coordinatorName"], json!(null));
    assert_eq!(project.data()["coordinatorRevision"], 0);
    harness.sql(
        "UPDATE projects SET coordinator_name = ?1, coordinator_revision = 1",
        &["Scout"],
    );
    let invitation = team.james.invite("erin@example.test").await;
    let erin = harness.client(&person("Erin"));
    let joined = erin.accept(&invitation).await;
    let listed = team.olivia.list("/v1/projects").await;
    for seen in [joined.data(), &listed[0]] {
        assert_eq!(seen["coordinatorName"], "Scout");
        assert_eq!(seen["coordinatorRevision"], 1);
    }
}

#[tokio::test]
async fn ownership_transfers_before_the_owner_leaves() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let leave = format!("{NORTHWIND}/members/{}", team.james_membership);
    let reply = team.james.delete(&leave).await;
    reply.fails(StatusCode::CONFLICT, "owner_must_transfer");

    let uri = format!("{NORTHWIND}/transfer");
    let transfer = json!({"membershipId": team.olivia_membership});
    let after = team.james.post(&uri, transfer.clone()).await;
    assert_eq!(after.str("role"), "member");
    assert_eq!(team.james.post(&uri, transfer).await.data(), after.data());
    assert_eq!(team.olivia.get(NORTHWIND).await.str("role"), "owner");
    team.james.delete(&leave).await.data();
    assert!(team.james.list("/v1/projects").await.is_empty());
}

#[tokio::test]
async fn only_the_owner_deletes_and_deletion_hides_the_project() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let reply = team.olivia.delete(NORTHWIND).await;
    reply.fails(StatusCode::FORBIDDEN, "owner_required");
    team.james.delete(NORTHWIND).await.data();
    team.olivia
        .get(NORTHWIND)
        .await
        .fails(NOT_FOUND, "project_not_found");
    assert!(team.olivia.list("/v1/projects").await.is_empty());
    assert!(team.james.list("/v1/projects").await.is_empty());
    let stranger = harness.client(&person("Erin"));
    stranger
        .create_northwind()
        .await
        .fails(StatusCode::CONFLICT, "project_retired");
}

#[tokio::test]
async fn records_survive_reopening_the_store() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let issue =
        json!({"title": "Launch copy", "assigneeId": team.olivia_membership, "requestId": "r1"});
    let created = team.james.post(ISSUES, issue).await.data().clone();
    drop(team);
    let harness = harness.reopen();
    let olivia = harness.client(&person("Olivia"));
    let path = format!("{ISSUES}/{}", created["id"].as_str().unwrap());
    assert_eq!(olivia.get(&path).await.data(), &created);
    assert_eq!(olivia.list("/v1/projects").await[0]["role"], "member");
}
