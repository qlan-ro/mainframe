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
