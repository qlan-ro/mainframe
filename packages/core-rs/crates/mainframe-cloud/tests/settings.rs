use axum::http::StatusCode;
use serde_json::json;

use crate::support::{Harness, NORTHWIND, person, team};

#[tokio::test]
async fn voice_with_shared_bots_is_off_until_the_owner_allows_it() {
    let h = Harness::new();
    let t = team(&h).await;
    let url = format!("{NORTHWIND}/settings");
    let off = json!({"sharedBotVoice":false, "revision":0});
    assert_eq!(t.olivia.get(&url).await.data(), &off);
    let allow = json!({"sharedBotVoice":true, "revision":0});
    let on = json!({"sharedBotVoice":true, "revision":1});
    assert_eq!(t.james.put(&url, allow.clone()).await.data(), &on);
    t.james
        .put(&url, allow.clone())
        .await
        .fails(StatusCode::CONFLICT, "stale_revision");
    let partial = json!({"revision":1});
    t.james
        .put(&url, partial)
        .await
        .fails(StatusCode::UNPROCESSABLE_ENTITY, "invalid_body");
    let h = h.reopen();
    let olivia = h.client(&person("Olivia"));
    assert_eq!(olivia.get(&url).await.data(), &on);
}

#[tokio::test]
async fn members_read_the_setting_and_only_the_current_owner_changes_it() {
    let h = Harness::new();
    let t = team(&h).await;
    let url = format!("{NORTHWIND}/settings");
    let allow = json!({"sharedBotVoice":true, "revision":0});
    let refused = (StatusCode::FORBIDDEN, "owner_required");
    let hidden = (StatusCode::NOT_FOUND, "project_not_found");
    let olivia = t.olivia.put(&url, allow.clone()).await;
    olivia.fails(refused.0, refused.1);
    let transfer = json!({"membershipId":t.olivia_membership});
    let to = format!("{NORTHWIND}/transfer");
    t.james.post(&to, transfer).await.data();
    let former_owner = t.james.put(&url, allow.clone()).await;
    former_owner.fails(refused.0, refused.1);
    let leave = format!("{NORTHWIND}/members/{}", t.james_membership);
    t.james.delete(&leave).await.data();
    for outsider in [&t.james, &h.client(&person("Mallory"))] {
        outsider.get(&url).await.fails(hidden.0, hidden.1);
        let write = outsider.put(&url, allow.clone()).await;
        write.fails(hidden.0, hidden.1);
    }
    h.anonymous()
        .get(&url)
        .await
        .fails(StatusCode::UNAUTHORIZED, "unauthenticated");
    t.olivia.put(&url, allow).await.data();
}
