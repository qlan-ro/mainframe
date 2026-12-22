use super::*;

async fn rejected(request: RequestBuilder) {
    error(request, 401, "unauthenticated").await;
}

#[tokio::test]
async fn concurrent_refresh_reuse_revokes_only_that_session_even_during_an_outage() {
    let s = Service::new().await;
    let (device, other) = (s.login().await, s.login().await);
    s.github.abort();
    error(s.post("/auth/device"), 503, "identity_unavailable").await;
    let rotated = data(s.refresh(&device)).await;
    assert_ne!(rotated["refreshToken"], device["refreshToken"]);
    rejected(s.me(&device)).await;
    data(s.me(&rotated)).await;
    let (a, b) = tokio::join!(send(s.refresh(&rotated)), send(s.refresh(&rotated)));
    let (winner, loser) = if a.status().is_success() {
        (a, b)
    } else {
        (b, a)
    };
    assert_eq!(loser.status(), 401);
    let winner = &winner.json::<Value>().await.unwrap()["data"];
    rejected(s.me(winner)).await;
    rejected(s.refresh(winner)).await;
    data(s.me(&other)).await;
}

#[tokio::test]
async fn local_and_global_logout_invalidate_both_credentials() {
    let s = Service::new().await;
    let (a, b, c) = (s.login().await, s.login().await, s.login().await);
    data(s.post("/auth/sign-out").bearer_auth(access(&a))).await;
    rejected(s.me(&a)).await;
    rejected(s.refresh(&a)).await;
    data(s.me(&b)).await;
    data(s.post("/auth/sign-out-everywhere").bearer_auth(access(&c))).await;
    for grant in [&b, &c] {
        rejected(s.me(grant)).await;
        rejected(s.refresh(grant)).await;
    }
}

#[tokio::test]
async fn access_expiry_allows_refresh_but_the_session_deadline_never_moves() {
    let s = Service::new().await;
    let original = s.login().await;
    s.store
        .transact(|tx| {
            tx.execute(
                "UPDATE sessions SET access_until=0,expires=unixepoch()+60",
                [],
            )?;
            Ok(())
        })
        .await
        .unwrap();
    rejected(s.me(&original)).await;
    let next = data(s.refresh(&original)).await;
    assert!(next["expiresIn"].as_i64().unwrap() <= 60);
    assert_eq!(next["expiresIn"], next["refreshExpiresIn"]);
    s.store
        .transact(|tx| {
            tx.execute("UPDATE sessions SET expires=unixepoch()", [])?;
            Ok(())
        })
        .await
        .unwrap();
    rejected(s.refresh(&next)).await;
    rejected(s.me(&next)).await;
}

#[tokio::test]
async fn only_worker_callback_accepts_the_ticket_and_logout_ends_it() {
    let s = Service::new().await;
    let grant = s.login().await;
    let auth = |path: &str| s.post(path).bearer_auth(access(&grant));
    data(auth("/projects").json(&json!({"id":"p","name":"Work"}))).await;
    let worker = data(
        auth("/projects/p/workers")
            .json(&json!({"requestId":"studio","name":"Studio","publicId":"studio"})),
    )
    .await;
    let path = format!(
        "/projects/p/workers/{}/access",
        worker["id"].as_str().unwrap()
    );
    rejected(s.post(&path).json(&json!({}))).await;
    let ticket = data(auth(&path).json(&json!({}))).await;
    let check = || {
        s.post("/worker-access/check")
            .header(header::ORIGIN, "https://desktop.example")
            .json(&json!({"ticket":ticket["ticket"],"projectId":"p",
          "workerId":worker["id"], "workspaceId":worker["workspaceId"]}))
    };
    let response = send(check()).await;
    assert!(
        !response
            .headers()
            .contains_key(header::ACCESS_CONTROL_ALLOW_ORIGIN)
    );
    assert_eq!(
        response.json::<Value>().await.unwrap(),
        json!({"data":{"active":true}})
    );
    data(auth("/auth/sign-out")).await;
    assert_eq!(data(check()).await, json!({"active":false}));
}
