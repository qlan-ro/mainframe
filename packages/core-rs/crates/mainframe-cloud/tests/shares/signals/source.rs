use super::{offer, sdp, share};
use crate::shares::SOURCE;
use crate::support::{Harness, team_on};
use axum::http::StatusCode;
use serde_json::json;

#[tokio::test]
async fn only_the_current_source_can_answer_and_heartbeat_for_its_share() {
    let h = Harness::new();
    let app = h.anonymous();
    let t = team_on(&app).await;
    let base = share(&t).await;
    let id = offer(&t, &base).await;
    let grant = base.trim_end_matches("/signals");
    let issue = format!("{grant}/source");
    let ticket = t.james.post(&issue, json!({})).await.str("ticket");
    t.olivia
        .post(&issue, json!({}))
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    let poll = json!({"ticket":ticket, "sourceId":SOURCE, "action":"pending"});
    let route = "/v1/branch-source";
    let offers = app.post(route, poll.clone()).await;
    assert_eq!(offers.data()[0]["connectionId"], id);
    let answer = json!({"ticket":ticket,"sourceId":SOURCE,"action":"answer",
        "connectionId":id,"description":{"sdp":sdp("active")}});
    app.post(route, answer).await.data();
    let link = format!("{base}/{id}");
    assert_eq!(t.olivia.get(&link).await.str("answer"), sdp("active"));
    let check = json!({"ticket":ticket,"sourceId":SOURCE,"action":"check","connectionId":id});
    assert_eq!(
        app.post(route, check.clone())
            .await
            .str("viewerMembershipId"),
        t.olivia_membership
    );
    let mut wrong = check.clone();
    wrong["sourceId"] = json!("branch_another_selected_chat");
    app.post(route, wrong)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    let next = t.james.post(&issue, json!({})).await.str("ticket");
    app.post(route, check)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    t.james.delete(grant).await.data();
    let after = json!({"ticket":next,"sourceId":SOURCE,"action":"pending"});
    app.post(route, after)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
}

#[tokio::test]
async fn the_author_can_follow_a_worker_hosted_share_from_another_device() {
    let h = Harness::new();
    let app = h.anonymous();
    let team = team_on(&app).await;
    let base = share(&team).await;
    let issue = format!("{}/source", base.trim_end_matches("/signals"));
    let ticket = team.james.post(&issue, json!({})).await.str("ticket");
    let id = team
        .james
        .post(&base, json!({"sdp":sdp("actpass")}))
        .await
        .str("connectionId");
    let answer = json!({"ticket":ticket,"sourceId":SOURCE,"action":"answer",
        "connectionId":id,"description":{"sdp":sdp("active")}});
    app.post("/v1/branch-source", answer).await.data();
    let link = format!("{base}/{id}");
    assert_eq!(team.james.get(&link).await.str("answer"), sdp("active"));
    team.olivia
        .get(&link)
        .await
        .fails(StatusCode::NOT_FOUND, "connection_not_found");
}
