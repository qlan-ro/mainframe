use axum::http::StatusCode;
use serde_json::json;

use super::{FOLDERS, LIBRARY, publish, update};
use crate::support::{Client, Harness, ISSUES, NORTHWIND, team};

async fn link_issue(client: &Client, v2: &str) -> String {
    let issue = client
        .post(ISSUES, json!({"title":"Revise","requestId":"issue"}))
        .await
        .str("id");
    for _ in 0..2 {
        client
            .post(&format!("{v2}/issues"), json!({"issueId":issue}))
            .await
            .data();
    }
    issue
}

async fn first(client: &Client) -> String {
    client.post(LIBRARY, publish("one")).await.str("artifactId")
}

#[tokio::test]
async fn publishing_during_review_leaves_request_and_issue_on_the_selected_version() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let id = first(&t.james).await;
    let second = t.olivia.post(LIBRARY, update(&id, "two", 1, "YQ==")).await;
    let path = format!("{LIBRARY}/{id}");
    let v2 = format!("{path}/versions/2");
    let issue = link_issue(&t.james, &v2).await;
    let input = json!({"reviewerId": t.olivia_membership, "note":"Check this", "requestId":"r"});
    let requests = format!("{v2}/reviews");
    let review = t.james.post(&requests, input.clone()).await;
    assert_eq!(review.data(), t.james.post(&requests, input).await.data());
    let complete = format!("{requests}/{}/complete", review.str("id"));
    t.james
        .post(&complete, json!({}))
        .await
        .fails(StatusCode::FORBIDDEN, "reviewer_required");
    let mut restore = publish("three");
    restore["artifactId"] = json!(id);
    restore["expectedVersion"] = json!(2);
    t.james.post(LIBRARY, restore).await.data();
    t.olivia
        .post(&complete.replace("/versions/2/", "/versions/3/"), json!({}))
        .await
        .fails(StatusCode::NOT_FOUND, "review_not_found");
    let done = t.olivia.post(&complete, json!({})).await;
    assert!(done.data()["reviewedAt"].is_string());
    assert_eq!(
        t.james.get(&v2).await.data()["reviews"],
        json!([done.data()])
    );
    assert_eq!(t.james.get(&v2).await.data()["issueIds"], json!([issue]));
    assert_eq!(
        json!(t.james.list(&format!("{LIBRARY}/linked/{issue}")).await),
        json!([second.data()])
    );
    assert_eq!(
        json!(t.olivia.list(&format!("{LIBRARY}/reviews")).await),
        json!([done.data()])
    );
    let latest = t.olivia.get(&path).await;
    assert_eq!(latest.data()["bundle"], publish("one")["bundle"]);
    assert_eq!(latest.data()["reviews"], json!([]));
    assert_eq!(latest.data()["issueIds"], json!([]));
}

#[tokio::test]
async fn resolution_and_retries_keep_the_original_comment_and_resolver() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let id = first(&t.james).await;
    let path = format!("{LIBRARY}/{id}/versions");
    let comments = format!("{path}/1/comments");
    let body = json!({"requestId":"comment","body":"Please check."});
    let comment = t.olivia.post(&comments, body.clone()).await;
    assert_eq!(comment.data()["authorId"], t.olivia_membership);
    assert_eq!(
        t.olivia.post(&comments, body.clone()).await.data(),
        comment.data()
    );
    t.olivia
        .post(&comments, json!({"requestId":"comment","body":"changed"}))
        .await
        .fails(StatusCode::CONFLICT, "request_id_reused");
    t.olivia
        .post(LIBRARY, update(&id, "two", 1, "Yg=="))
        .await
        .data();
    let resolve = format!("{comments}/{}/resolve", comment.str("id"));
    t.james
        .post(&resolve.replace("/1/", "/2/"), json!({}))
        .await
        .fails(StatusCode::NOT_FOUND, "comment_not_found");
    let resolved = t.james.post(&resolve, json!({})).await;
    assert_eq!(resolved.data()["resolvedBy"], t.james_membership);
    assert!(resolved.data()["resolvedAt"].is_string());
    assert_eq!(
        t.olivia.post(&resolve, json!({})).await.data(),
        resolved.data()
    );
    assert_eq!(
        t.olivia.get(&format!("{path}/1")).await.data()["comments"],
        json!([resolved.data()])
    );
    assert_eq!(
        t.olivia.get(&format!("{path}/2")).await.data()["comments"],
        json!([])
    );
    check_deleted_version(&harness, &t.james, &path).await;
}

#[tokio::test]
async fn any_member_can_reopen_a_comment_and_resolve_it_again() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let id = first(&t.james).await;
    let path = format!("{LIBRARY}/{id}/versions");
    let comments = format!("{path}/1/comments");
    let body = json!({"requestId":"comment","body":"Please check."});
    let comment = t.olivia.post(&comments, body).await;
    let item = format!("{comments}/{}", comment.str("id"));
    let (resolve, reopen) = (format!("{item}/resolve"), format!("{item}/reopen"));
    t.james.post(&resolve, json!({})).await.data();
    t.james
        .post(LIBRARY, update(&id, "two", 1, "Yg=="))
        .await
        .data();
    t.olivia
        .post(&reopen.replace("/1/", "/2/"), json!({}))
        .await
        .fails(StatusCode::NOT_FOUND, "comment_not_found");
    for _retry in 0..2 {
        let reopened = t.olivia.post(&reopen, json!({})).await;
        assert_eq!(reopened.data(), comment.data());
    }
    assert_eq!(
        t.james.get(&format!("{path}/1")).await.data()["comments"],
        json!([comment.data()])
    );
    let again = t.olivia.post(&resolve, json!({})).await;
    assert_eq!(again.data()["resolvedBy"], t.olivia_membership);
}

async fn check_deleted_version(harness: &Harness, james: &crate::support::Client, path: &str) {
    james.delete(NORTHWIND).await.data();
    james
        .create_northwind()
        .await
        .fails(StatusCode::CONFLICT, "project_retired");
    james
        .get(&format!("{path}/1"))
        .await
        .fails(StatusCode::NOT_FOUND, "project_not_found");
    assert_eq!(
        rusqlite::Connection::open(harness.db_path())
            .unwrap()
            .query_row("SELECT COUNT(*) FROM artifacts", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        0
    );
}

#[tokio::test]
async fn membership_in_both_projects_does_not_allow_cross_project_references() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let other = t
        .james
        .post("/v1/projects", json!({"id":"other","name":"Other"}))
        .await;
    let issue = t
        .james
        .post(
            "/v1/projects/other/issues",
            json!({"requestId":"issue","title":"Other"}),
        )
        .await;
    let folder = t
        .james
        .post(FOLDERS, json!({"name":"Private launch"}))
        .await;
    let mut input = publish("other");
    input["folderId"] = json!(folder.str("id"));
    t.james
        .post("/v1/projects/other/artifacts", input)
        .await
        .fails(StatusCode::NOT_FOUND, "folder_not_found");
    let id = first(&t.james).await;
    let version = format!("{LIBRARY}/{id}/versions/1");
    t.james
        .get(&version.replace("northwind", "other"))
        .await
        .fails(StatusCode::NOT_FOUND, "artifact_not_found");
    t.james
        .post(
            &format!("{version}/issues"),
            json!({"issueId":issue.str("id")}),
        )
        .await
        .fails(StatusCode::NOT_FOUND, "issue_not_found");
    let request = json!({"requestId":"review","reviewerId":other.str("membershipId")});
    t.james
        .post(&format!("{version}/reviews"), request)
        .await
        .fails(StatusCode::BAD_REQUEST, "invalid_reviewer");
}

#[tokio::test]
async fn a_fresh_membership_cannot_complete_an_old_review_request() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let id = first(&t.james).await;
    let reviews = format!("{LIBRARY}/{id}/versions/1/reviews");
    let input = json!({"reviewerId": t.olivia_membership, "requestId":"r"});
    let review = t.james.post(&reviews, input).await;
    let complete = format!("{reviews}/{}/complete", review.str("id"));
    t.james
        .delete(&format!("{NORTHWIND}/members/{}", t.olivia_membership))
        .await
        .data();
    t.olivia
        .post(&complete, json!({}))
        .await
        .fails(StatusCode::NOT_FOUND, "project_not_found");
    let invite = t.james.invite().await;
    t.olivia.accept(&invite).await.data();
    t.olivia
        .post(&complete, json!({}))
        .await
        .fails(StatusCode::FORBIDDEN, "reviewer_required");
    let input = json!({"reviewerId": t.olivia_membership, "requestId":"r2"});
    t.james
        .post(&reviews, input)
        .await
        .fails(StatusCode::BAD_REQUEST, "invalid_reviewer");
}

#[tokio::test]
async fn a_version_counts_the_comments_on_the_versions_before_it() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let id = first(&t.james).await;
    let path = format!("{LIBRARY}/{id}");
    for (n, request) in [(1, "two"), (2, "three")] {
        t.james
            .post(LIBRARY, update(&id, request, n, "YQ=="))
            .await
            .data();
    }
    for (version, request) in [(1, "a"), (1, "b"), (2, "c"), (3, "d")] {
        let comments = format!("{path}/versions/{version}/comments");
        let body = json!({"requestId": request, "body": "Please check."});
        t.olivia.post(&comments, body).await.data();
    }
    let earlier = async |path: String| t.olivia.get(&path).await.data()["earlierComments"].clone();
    assert_eq!(
        earlier(path.clone()).await,
        json!([{"version": 2, "count": 1}, {"version": 1, "count": 2}])
    );
    assert_eq!(earlier(format!("{path}/versions/1")).await, json!([]));
}
