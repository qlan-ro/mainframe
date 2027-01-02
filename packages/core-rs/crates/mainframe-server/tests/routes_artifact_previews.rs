use crate::routes_artifact_drafts::{data, project};
use crate::support::{TestServer, spawn_test_server};
use reqwest::{Client, StatusCode};
use serde_json::{Value, json};
use std::fs;

fn allow(network: bool, saved_data: bool, actions: bool) -> Value {
    json!({"network":network,"savedData":saved_data,"actions":actions})
}

fn bundle() -> Value {
    json!({"bundle":{"entrypoint":"site/index.html","files":[
        {"path":"site/index.html","contentBase64":"PHA+aGk8L3A+"},
        {"path":"site/app.js","contentBase64":"MQ=="}
    ]}})
}

struct Previews {
    server: TestServer,
    dir: tempfile::TempDir,
    drafts: String,
    client: Client,
}

impl Previews {
    async fn new() -> Self {
        let server = spawn_test_server(None).await;
        let (dir, drafts) = project(&server).await;
        Self {
            server,
            dir,
            drafts,
            client: Client::new(),
        }
    }

    fn version(&self, target: &str) -> String {
        let root = self.drafts.replace("artifact-drafts", "artifact-previews");
        format!("{root}/{target}")
    }

    async fn allow(&self, target: &str, permissions: &Value) {
        let url = format!("{}/permissions", self.version(target));
        let saved = data(self.client.put(url).json(permissions)).await;
        assert_eq!(&saved, permissions);
    }

    async fn allowed(&self, target: &str) -> Value {
        data(
            self.client
                .get(format!("{}/permissions", self.version(target))),
        )
        .await
    }

    async fn load(&self, ticket: &Value) -> reqwest::Response {
        let path = "/api/html-preview-document/artifact/page?ticket=";
        let url = self.server.http_url(path) + ticket.as_str().unwrap();
        self.client.get(url).send().await.unwrap()
    }

    async fn draft(&self) -> (String, String) {
        fs::write(self.dir.path().join("index.html"), "<p>one</p>").unwrap();
        let body = json!({"title":"Page","entrypoint":"index.html"});
        let draft = data(self.client.post(&self.drafts).json(&body)).await;
        let id = draft["id"].as_str().unwrap().to_owned();
        (format!("{}/{id}", self.drafts), id)
    }

    async fn status(&self, request: reqwest::RequestBuilder) -> u16 {
        request.send().await.unwrap().status().as_u16()
    }
}

fn policy(response: &reqwest::Response) -> String {
    let header = &response.headers()["content-security-policy"];
    header.to_str().unwrap().to_owned()
}

#[tokio::test]
async fn a_preview_starts_closed_and_its_policy_follows_the_permissions_at_load() {
    let previews = Previews::new().await;
    let version = previews.version("published/a/1");
    assert_eq!(
        previews.allowed("published/a/1").await,
        allow(false, false, false)
    );
    let open = || previews.client.post(&version).json(&bundle()).send();
    let opened: Value = open().await.unwrap().json().await.unwrap();
    assert_eq!(opened["data"]["sandbox"], "allow-scripts");
    let page = previews.load(&opened["data"]["ticket"]).await;
    assert_eq!(page.status(), StatusCode::OK);
    assert_eq!(page.headers()["cache-control"], "no-store");
    assert_eq!(page.headers()["x-content-type-options"], "nosniff");
    assert_eq!(page.headers()["referrer-policy"], "no-referrer");
    let closed = policy(&page);
    assert!(closed.contains("connect-src 'none'"), "{closed}");
    assert!(!closed.contains("https:"), "{closed}");
    let html = page.text().await.unwrap();
    assert!(html.contains(r#""site/app.js":"data:text/javascript;base64,MQ==""#));
    let again = previews.load(&opened["data"]["ticket"]).await;
    assert_eq!(again.status(), StatusCode::NOT_FOUND);

    previews
        .allow("published/a/1", &allow(true, false, true))
        .await;
    let granted: Value = open().await.unwrap().json().await.unwrap();
    assert!(
        granted["data"]["sandbox"]
            .as_str()
            .unwrap()
            .contains("allow-forms")
    );
    let withdrawn: Value = open().await.unwrap().json().await.unwrap();
    let page = policy(&previews.load(&granted["data"]["ticket"]).await);
    assert!(page.contains("connect-src https: wss:"), "{page}");
    assert!(!page.contains("allow-same-origin"), "{page}");
    previews
        .allow("published/a/1", &allow(false, false, false))
        .await;
    assert_eq!(
        policy(&previews.load(&withdrawn["data"]["ticket"]).await),
        closed
    );
}

#[tokio::test]
async fn permissions_stay_with_one_version_on_one_worker_and_out_of_the_draft() {
    let previews = Previews::new().await;
    let all = allow(true, true, true);
    previews.allow("published/a/1", &all).await;
    for other in ["published/a/2", "published/b/1"] {
        assert_eq!(previews.allowed(other).await, allow(false, false, false));
    }
    let (_other, elsewhere) = project(&previews.server).await;
    let elsewhere = elsewhere.replace("artifact-drafts", "artifact-previews");
    let url = format!("{elsewhere}/published/a/1/permissions");
    assert_eq!(
        data(previews.client.get(url)).await,
        allow(false, false, false)
    );

    let (item, id) = previews.draft().await;
    let before = data(previews.client.get(&item)).await;
    previews.allow(&format!("draft/{id}/1"), &all).await;
    assert_eq!(data(previews.client.get(&item)).await, before);
    let edit = json!({"expectedRevision":1,
        "files":[{"path":"index.html","contentBase64":"dHdv"}]});
    data(previews.client.patch(&item).json(&edit)).await;
    assert_eq!(
        previews.allowed(&format!("draft/{id}/2")).await,
        allow(false, false, false)
    );
    let old = previews.version(&format!("draft/{id}/1"));
    let put = previews.client.put(format!("{old}/permissions"));
    assert_eq!(previews.status(put.json(&all)).await, 409);
    let open = previews.client.post(&old).json(&json!({}));
    assert_eq!(previews.status(open).await, 409);
}

#[tokio::test]
async fn saved_data_needs_its_permission_and_goes_when_it_is_withdrawn() {
    let previews = Previews::new().await;
    let version = previews.version("published/a/1");
    let save = |value: &str| {
        let body = json!({"data":{"score":value}});
        previews.client.put(format!("{version}/data")).json(&body)
    };
    let html = || async {
        let opened = data(previews.client.post(&version).json(&bundle())).await;
        previews.load(&opened["ticket"]).await.text().await.unwrap()
    };
    previews
        .allow("published/a/1", &allow(true, false, true))
        .await;
    assert_eq!(previews.status(save("7")).await, 403);
    assert!(html().await.contains(r#""saved":null"#));

    let saving = allow(false, true, false);
    previews.allow("published/a/1", &saving).await;
    assert_eq!(previews.status(save("7")).await, 200);
    previews
        .allow("published/a/1", &allow(true, true, false))
        .await;
    assert!(html().await.contains(r#""saved":{"score":"7"}"#));
    assert_eq!(previews.status(save(&"x".repeat(1024 * 1024))).await, 413);

    previews
        .allow("published/a/1", &allow(false, false, false))
        .await;
    previews.allow("published/a/1", &saving).await;
    assert!(html().await.contains(r#""saved":{}"#));
}

#[tokio::test]
async fn invalid_previews_are_refused_and_remote_callers_need_a_device() {
    let previews = Previews::new().await;
    let version = previews.version("published/a/1");
    let mut escaping = bundle();
    escaping["bundle"]["files"][1]["path"] = json!("../app.js");
    let mut script = bundle();
    script["path"] = json!("site/app.js");
    let mut missing = bundle();
    missing["path"] = json!("other.html");
    for (body, expected) in [
        (escaping, 400),
        (script, 400),
        (missing, 404),
        (json!({}), 400),
    ] {
        let request = previews.client.post(&version).json(&body);
        assert_eq!(previews.status(request).await, expected, "{body}");
    }
    let (_, id) = previews.draft().await;
    let draft = previews.version(&format!("draft/{id}/1"));
    let request = previews.client.post(&draft).json(&bundle());
    assert_eq!(previews.status(request).await, 400);
    for target in ["published/a/0", "other/a/1"] {
        let url = format!("{}/permissions", previews.version(target));
        assert_eq!(previews.status(previews.client.get(url)).await, 400);
    }
    let partial = previews.client.put(format!("{version}/permissions"));
    let partial = partial.json(&json!({"network":true}));
    assert_eq!(previews.status(partial).await, 422);

    let forwarded = |request: reqwest::RequestBuilder| {
        request
            .header("X-Forwarded-For", "203.0.113.1")
            .header("Origin", "tauri://localhost")
            .json(&json!({}))
    };
    for request in [
        previews.client.post(&version),
        previews.client.get(format!("{version}/permissions")),
        previews.client.put(format!("{version}/permissions")),
        previews.client.put(format!("{version}/data")),
    ] {
        assert_eq!(previews.status(forwarded(request)).await, 401);
    }
}

#[tokio::test]
async fn windows_save_and_remove_individual_keys_within_one_shared_limit() {
    let previews = Previews::new().await;
    let version = previews.version("published/a/1");
    previews
        .allow("published/a/1", &allow(false, true, false))
        .await;
    let patch = |changes: Value| {
        previews
            .client
            .put(format!("{version}/data"))
            .json(&json!({"data": changes}))
    };
    let html = || async {
        let opened = data(previews.client.post(&version).json(&bundle())).await;
        previews.load(&opened["ticket"]).await.text().await.unwrap()
    };
    assert_eq!(previews.status(patch(json!({"score":"7"}))).await, 200);
    assert_eq!(previews.status(patch(json!({"level":"2"}))).await, 200);
    let both = html().await;
    assert!(both.contains(r#""score":"7""#) && both.contains(r#""level":"2""#));
    assert_eq!(previews.status(patch(json!({"level":null}))).await, 200);
    assert!(html().await.contains(r#""saved":{"score":"7"}"#));
    let large = "x".repeat(600_000);
    assert_eq!(previews.status(patch(json!({"a":large}))).await, 200);
    assert_eq!(previews.status(patch(json!({"b":large}))).await, 400);
    assert!(!html().await.contains(r#""b":"xxx"#));
    let key = "k".repeat(600_000);
    let replace = patch(json!({"a":null, (key.clone()):"v"}));
    assert_eq!(previews.status(replace).await, 200);
    let refill = patch(json!({(key):null, "b":large}));
    assert_eq!(previews.status(refill).await, 200);
    assert!(html().await.contains(r#""b":"xxx"#));
}
