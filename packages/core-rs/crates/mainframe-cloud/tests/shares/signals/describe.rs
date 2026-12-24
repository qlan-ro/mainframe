use super::*;

async fn describe(live: &Live, source: &str, ticket: &str) -> crate::support::Reply {
    let body = json!({"ticket":ticket,"sourceId":source,"action":"describe"});
    live.h.anonymous().post("/v1/branch-source", body).await
}

#[tokio::test]
async fn a_worker_reads_the_audience_of_its_own_share_until_the_owner_loses_access() {
    let live = Live::new().await;
    let share = describe(&live, SOURCE, &live.ticket).await;
    assert!(live.base.ends_with(&share.str("id")));
    assert_eq!(share.data()["audience"], "project");
    let olivia = &live.team.olivia_membership;
    let selected = json!({"revision":1,"audience":"selected","membershipIds":[olivia]});
    live.team.james.patch(&live.base, selected).await.data();
    let share = describe(&live, SOURCE, &live.ticket).await;
    assert_eq!(share.data()["audience"], "selected");
    assert_eq!(share.data()["membershipIds"], json!([olivia]));
    for (source, ticket) in [(SOURCE, "guess"), ("branch_other", live.ticket.as_str())] {
        describe(&live, source, ticket)
            .await
            .fails(StatusCode::NOT_FOUND, "share_not_found");
    }
    let transfer = json!({"membershipId":olivia});
    let path = format!("{NORTHWIND}/transfer");
    live.team.james.post(&path, transfer).await.data();
    let leave = format!("{NORTHWIND}/members/{}", live.team.james_membership);
    live.team.james.delete(&leave).await.data();
    describe(&live, SOURCE, &live.ticket)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
}

#[tokio::test]
async fn only_the_audience_learns_that_a_session_became_another_conversation() {
    let live = Live::new().await;
    let sam = live.h.client(&crate::support::person("Sam"));
    let link = live.team.james.invite().await;
    sam.accept(&link).await.data();
    let olivia = &live.team.olivia_membership;
    let selected = json!({"revision":1,"audience":"selected","membershipIds":[olivia]});
    live.team.james.patch(&live.base, selected).await.data();
    let end = |reason: &str| json!({"ticket":live.ticket,"sourceId":SOURCE,"action":"end","reason":reason});
    let signal = "/v1/branch-source";
    let unknown = live.h.anonymous().post(signal, end("bored")).await;
    assert!(unknown.status.is_client_error());
    let worker = live.h.anonymous();
    worker.post(signal, end("history_changed")).await.data();
    let read = live.team.olivia.get(&live.base).await;
    read.fails(StatusCode::GONE, "share_history_changed");
    let outsider = sam.get(&live.base).await;
    outsider.fails(StatusCode::NOT_FOUND, "share_not_found");
    let leave = format!("{NORTHWIND}/members/{olivia}");
    live.team.james.delete(&leave).await.data();
    let gone = live.team.olivia.get(&live.base).await;
    assert_eq!(gone.status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_share_its_owner_stopped_stays_plainly_unavailable() {
    let live = Live::new().await;
    live.team.james.delete(&live.base).await.data();
    let read = live.team.olivia.get(&live.base).await;
    read.fails(StatusCode::NOT_FOUND, "share_not_found");
}
