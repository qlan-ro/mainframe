use super::*;
use axum::{Form, Json, routing::post};
use reqwest::Client;
use serde_json::{Value, json};
use std::collections::HashMap;
use tokio::net::TcpListener;

async fn fixture(router: Router) -> (String, tokio::task::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let task = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    (format!("http://{address}"), task)
}

async fn inspect(Form(params): Form<HashMap<String, String>>) -> Json<Value> {
    let who = params.get("token").unwrap().as_str();
    Json(
        json!({"active":who!="revoked","iss":"https://accounts.example/","aud":if who=="other"{"elsewhere"}else{"desktop"},
 "client_id":"cloud","sub":who,"name":who,"email":format!("{who}@example.com"),
 "email_verified":who!="unverified","exp":if who=="expired"{0}else{chrono::Utc::now().timestamp()+120}}),
    )
}

async fn issuer() -> (Provider, tokio::task::JoinHandle<()>) {
    let router=Router::new().route("/check",post(inspect))
 .route("/device",post(||async{Json(json!({"device_code":"one","user_code":"1234","verification_uri":"https://accounts.example/login","expires_in":120}))}))
 .route("/token",post(||async{Json(json!({"access_token":"james","token_type":"Bearer","expires_in":120}))}));
    let (url, task) = fixture(router).await;
    let provider = Provider {
        client: Client::new(),
        issuer: "https://accounts.example/".parse().unwrap(),
        client_id: "cloud".into(),
        audience: "desktop".into(),
        device: format!("{url}/device").parse().unwrap(),
        token: format!("{url}/token").parse().unwrap(),
        introspect: format!("{url}/check").parse().unwrap(),
        secret: String::new(),
    };
    (provider, task)
}

#[tokio::test]
async fn device_login_and_live_identity_checks_isolate_an_invitation() {
    let (provider, idp) = issuer().await;
    let store = CloudStore::open(Path::new(":memory:")).unwrap();
    let (origin, cloud) = fixture(app(store, provider, vec![])).await;
    let base = format!("{origin}/v1");
    let client = Client::new();
    verify_login(&base, &client).await;
    invite(&base, &client).await;
    let projects = format!("{base}/projects");
    let request = || client.get(&projects).bearer_auth("olivia");
    assert_eq!(
        request()
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap()["data"],
        json!([])
    );
    let pending = client
        .get(format!("{base}/invitations"))
        .bearer_auth("olivia")
        .send()
        .await
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    let id = pending["data"][0]["id"].as_str().unwrap();
    let join = client
        .post(format!("{base}/invitations/{id}/accept"))
        .bearer_auth("olivia")
        .send()
        .await
        .unwrap();
    assert!(join.status().is_success());
    let list = request()
        .send()
        .await
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    assert_eq!(list["data"][0]["id"], "northwind");
    cloud.abort();
    idp.abort();
}

async fn verify_login(base: &str, client: &Client) {
    let device = client
        .post(format!("{base}/auth/device"))
        .send()
        .await
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    assert_eq!(device["data"]["userCode"], "1234");
    let grant = client
        .post(format!("{base}/auth/token"))
        .json(&json!({"deviceCode":device["data"]["deviceCode"]}))
        .send()
        .await
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    assert_eq!(grant["data"]["accessToken"], "james");
    let me = format!("{base}/me");
    for invalid in ["other", "expired", "revoked", "unverified"] {
        let response = client.get(&me).bearer_auth(invalid).send().await.unwrap();
        assert_eq!(response.status(), 401, "{invalid}");
    }
}

async fn invite(base: &str, client: &Client) {
    let projects = format!("{base}/projects");
    let create = client
        .post(&projects)
        .bearer_auth("james")
        .json(&json!({"id":"northwind","name":"Northwind"}))
        .send()
        .await
        .unwrap();
    assert!(create.status().is_success());
    let invite = client
        .post(format!("{projects}/northwind/invitations"))
        .bearer_auth("james")
        .json(&json!({"email":"olivia@example.com"}))
        .send()
        .await
        .unwrap();
    assert!(invite.status().is_success());
}

#[tokio::test]
async fn only_the_worker_callback_accepts_a_ticket_without_a_member_session() {
    let (provider, idp) = issuer().await;
    let store = CloudStore::open(Path::new(":memory:")).unwrap();
    let desktop = HeaderValue::from_static("https://desktop.example");
    let (origin, cloud) = fixture(app(store, provider, vec![desktop.clone()])).await;
    let base = format!("{origin}/v1");
    let client = Client::new();
    invite(&base, &client).await;
    let workers = format!("{base}/projects/northwind/workers");
    let worker = client
        .post(&workers)
        .bearer_auth("james")
        .json(&json!({"requestId":"studio","name":"Studio","publicId":"studio"}))
        .send()
        .await
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    let id = worker["data"]["id"].as_str().unwrap();
    let path = format!("{workers}/{id}/access");
    let issue = || client.post(&path).json(&json!({}));
    assert_eq!(issue().send().await.unwrap().status(), 401);
    let response = issue().bearer_auth("james").send().await.unwrap();
    assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
    let access = response.json::<Value>().await.unwrap();
    let check = client
        .post(format!("{base}/worker-access/check"))
        .header(header::ORIGIN, desktop)
        .json(
            &json!({"ticket":access["data"]["ticket"],"projectId":"northwind",
          "workerId":id, "workspaceId":worker["data"]["workspaceId"]}),
        )
        .send()
        .await
        .unwrap();
    assert!(
        !check
            .headers()
            .contains_key(header::ACCESS_CONTROL_ALLOW_ORIGIN)
    );
    assert_eq!(
        check.json::<Value>().await.unwrap(),
        json!({"data":{"active":true}})
    );
    cloud.abort();
    idp.abort();
}
