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
    let (a, b) = tokio::join!(data(s.refresh(&rotated)), data(s.refresh(&rotated)));
    rejected(s.refresh(&rotated)).await;
    for grant in [&a, &b] {
        rejected(s.me(grant)).await;
        rejected(s.refresh(grant)).await;
    }
    data(s.me(&other)).await;
}

async fn age_rotations(s: &Service, seconds: i64) {
    s.store
        .transact(move |tx| {
            tx.execute("UPDATE refresh_tokens SET used_at=used_at-?1", [seconds])?;
            Ok(())
        })
        .await
        .unwrap();
}

#[tokio::test]
async fn a_lost_refresh_answer_can_be_asked_for_once_more() {
    let s = Service::new().await;
    let device = s.login().await;
    data(s.me(&device)).await;
    let lost = data(s.refresh(&device)).await;
    age_rotations(&s, 50).await;
    let answer = data(s.refresh(&device)).await;
    assert_ne!(answer["refreshToken"], lost["refreshToken"]);
    rejected(s.me(&lost)).await;
    data(s.me(&answer)).await;
    data(s.refresh(&answer)).await;
}

#[tokio::test]
async fn refresh_reuse_after_the_grace_period_revokes_the_session() {
    let s = Service::new().await;
    let device = s.login().await;
    let next = data(s.refresh(&device)).await;
    age_rotations(&s, 61).await;
    rejected(s.refresh(&device)).await;
    rejected(s.me(&next)).await;
    rejected(s.refresh(&next)).await;
}

#[tokio::test]
async fn refresh_reuse_within_the_grace_period_revokes_once_the_successor_was_used() {
    let s = Service::new().await;
    let by_access = s.login().await;
    let next = data(s.refresh(&by_access)).await;
    data(s.me(&next)).await;
    rejected(s.refresh(&by_access)).await;
    rejected(s.me(&next)).await;

    let by_refresh = s.login().await;
    let next = data(s.refresh(&by_refresh)).await;
    let latest = data(s.refresh(&next)).await;
    rejected(s.refresh(&by_refresh)).await;
    rejected(s.me(&latest)).await;
}

#[tokio::test]
async fn a_replaced_answer_turning_up_later_revokes_the_session() {
    let s = Service::new().await;
    let device = s.login().await;
    let intercepted = data(s.refresh(&device)).await;
    let answer = data(s.refresh(&device)).await;
    rejected(s.refresh(&intercepted)).await;
    rejected(s.me(&answer)).await;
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

async fn shared_bot_ticket(s: &Service, grant: &Value, worker: &Value) -> Value {
    let auth = |path: &str| s.post(path).bearer_auth(access(grant));
    let template = data(
        auth("/projects/p/bot-templates").json(&json!({"name":"Designer",
        "instructions":"Review contrast.", "skills":[], "adapterId":"claude", "model":"sonnet",
        "delegation":"ask", "requestId":"designer"})),
    )
    .await;
    let bot = data(
        auth("/projects/p/shared-bots").json(&json!({"workerId":worker["id"],
        "templateId":template["id"], "templateRevision":1, "name":"Designer", "requestId":"bot"})),
    )
    .await;
    let path = format!(
        "/projects/p/shared-bots/{}/access",
        bot["id"].as_str().unwrap()
    );
    let ticket = data(auth(&path).json(&json!({}))).await;
    json!({"projectId":"p", "workerId":worker["id"], "botId":bot["id"], "ticket":ticket["ticket"]})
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
    let answer = response.json::<Value>().await.unwrap();
    assert_eq!(answer["data"]["active"], true);
    let open = s
        .post("/worker-access/stream")
        .json(&json!({"stream":answer["data"]["stream"],
        "projectId":"p", "workerId":worker["id"], "workspaceId":worker["workspaceId"]}));
    let check_open = || open.try_clone().unwrap();
    assert_eq!(data(check_open()).await, json!({"active":true}));
    let bot = shared_bot_ticket(&s, &grant, &worker).await;
    let check_bot = || s.post("/bot-access/check").json(&bot);
    assert_eq!(data(check_bot()).await["active"], true);
    data(auth("/auth/sign-out")).await;
    assert_eq!(data(check()).await, json!({"active":false}));
    assert_eq!(data(check_open()).await, json!({"active":false}));
    assert_eq!(data(check_bot()).await, json!({"active":false}));
}

#[tokio::test]
async fn a_rename_preserves_membership_and_a_recycled_login_cannot_inherit_it() {
    let s = Service::new().await;
    let first = s.login().await;
    let me = data(s.me(&first)).await;
    assert_eq!(me["name"], "first");
    data(
        s.post("/projects")
            .bearer_auth(access(&first))
            .json(&json!({"id":"p","name":"Work"})),
    )
    .await;
    s.fake.lock().unwrap().profile = json!({"id":123,"login":"renamed","name":"New name"});
    let renamed = s.login().await;
    let updated = data(s.me(&renamed)).await;
    assert_eq!(updated["id"], me["id"]);
    assert_eq!(updated["name"], "New name");
    s.fake.lock().unwrap().profile = json!({"id":456,"login":"first"});
    let other = s.login().await;
    assert_ne!(data(s.me(&other)).await["id"], me["id"]);
    let projects = |grant: &Value| {
        s.client
            .get(format!("{}/projects", s.base))
            .bearer_auth(access(grant))
    };
    assert_eq!(data(projects(&renamed)).await[0]["id"], "p");
    assert_eq!(data(projects(&other)).await, json!([]));
}
