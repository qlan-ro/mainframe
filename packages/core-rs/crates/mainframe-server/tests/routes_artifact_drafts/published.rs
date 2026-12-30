use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};

pub(super) fn base(artifact: &str, version: i64) -> Value {
    json!({"cloudProjectId":"cp","membershipId":"m","artifactId":artifact,"version":version})
}

pub(super) fn bundle(base: Value) -> Value {
    json!({"title":"Brief","entrypoint":"index.html","base":base,"sameFiles":true,"files":[
        {"path":"index.html","contentBase64":"aGk="},
        {"path":"assets/logo.png","contentBase64":"/wD+"}
    ]})
}

pub(super) async fn status(request: reqwest::RequestBuilder) -> (u16, Value) {
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

#[tokio::test]
async fn each_import_is_a_separate_private_draft_whose_edits_keep_the_base() {
    let server = spawn_test_server(None).await;
    let (dir, url) = project(&server).await;
    let client = Client::new();
    let first = data(
        client
            .post(format!("{url}/import"))
            .json(&bundle(base("a", 2))),
    )
    .await;
    assert_eq!(first["base"], base("a", 2));
    assert_eq!(first["locallyCreated"], false);
    assert_eq!(first["revision"], 1);
    assert_eq!(first["files"][0]["path"], "assets/logo.png");
    assert_eq!(first["files"][0]["contentBase64"], "/wD+");
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    let second = data(
        client
            .post(format!("{url}/import"))
            .json(&bundle(base("a", 2))),
    )
    .await;
    assert_ne!(first["id"], second["id"]);
    let item = format!("{url}/{}", first["id"].as_str().unwrap());
    let saved = data(client.patch(&item).json(&edit("index.html", "eQ=="))).await;
    assert_eq!(saved["revision"], 2);
    assert_eq!(saved["base"], base("a", 2));
    let id = first["id"].as_str().unwrap();
    let republished = data(mark(&url, id, 2, base("a", 3))).await;
    assert_eq!(republished["locallyCreated"], false);
    let list = data(client.get(&url)).await;
    assert_eq!(list.as_array().unwrap().len(), 2);
    assert!(
        list.as_array()
            .unwrap()
            .iter()
            .all(|d| d["locallyCreated"] == false)
    );
}

async fn local_draft(server: &TestServer) -> (tempfile::TempDir, String, String) {
    let (dir, url) = project(server).await;
    fs::write(dir.path().join("note"), "a").unwrap();
    let body = json!({"title":"Note","entrypoint":"note"});
    let draft = data(Client::new().post(&url).json(&body)).await;
    assert!(draft.get("base").is_none());
    assert_eq!(draft["locallyCreated"], true);
    let id = draft["id"].as_str().unwrap().to_owned();
    (dir, url, id)
}

fn mark(url: &str, id: &str, revision: i64, base: Value) -> reqwest::RequestBuilder {
    Client::new()
        .post(format!("{url}/{id}/published"))
        .json(&json!({"expectedRevision":revision,"publishedRevision":revision,"base":base}))
}

#[tokio::test]
async fn a_draft_says_which_of_its_revisions_is_published() {
    let server = spawn_test_server(None).await;
    let (_dir, url, id) = local_draft(&server).await;
    let client = Client::new();
    let item = format!("{url}/{id}");
    let revision = async || {
        let listed = data(client.get(&url)).await[0]["publishedRevision"].clone();
        assert_eq!(data(client.get(&item)).await["publishedRevision"], listed);
        listed
    };
    let publish = async |expected: i64, published: i64, version: i64| {
        let body = json!({"expectedRevision":expected,"publishedRevision":published,"base":base("a", version)});
        status(client.post(format!("{item}/published")).json(&body))
            .await
            .0
    };
    assert_eq!(revision().await, Value::Null);
    assert_eq!(publish(1, 2, 1).await, 400);
    assert_eq!(publish(1, 0, 1).await, 400);
    assert_eq!(publish(1, 1, 1).await, 200);
    assert_eq!(revision().await, 1);
    data(client.patch(&item).json(&edit("note", "Yg=="))).await;
    assert_eq!(revision().await, 1);
    // Revision 2 went out, and an edit landed before the worker heard of it.
    let mut later = edit("note", "Yw==");
    later["expectedRevision"] = json!(2);
    data(client.patch(&item).json(&later)).await;
    assert_eq!(publish(3, 2, 2).await, 200);
    assert_eq!(revision().await, 2);
}

#[tokio::test]
async fn an_import_counts_as_published_unless_it_restores_an_older_version() {
    let server = spawn_test_server(None).await;
    let (_dir, url) = project(&server).await;
    for (same, expected) in [(true, json!(1)), (false, Value::Null)] {
        let mut body = bundle(base("a", 2));
        body["sameFiles"] = json!(same);
        let draft = data(Client::new().post(format!("{url}/import")).json(&body)).await;
        assert_eq!(draft["publishedRevision"], expected, "same files: {same}");
    }
}

async fn conflict(request: reqwest::RequestBuilder) -> Option<String> {
    let (code, body) = status(request).await;
    assert_eq!(code, 409);
    body["code"].as_str().map(str::to_owned)
}

#[tokio::test]
async fn publishing_a_current_revision_sets_then_advances_the_base() {
    let server = spawn_test_server(None).await;
    let (_dir, url, id) = local_draft(&server).await;
    let (_other, other_url) = project(&server).await;
    let stale = conflict(mark(&url, &id, 2, base("a", 1))).await;
    assert_eq!(stale.as_deref(), Some("stale_draft_revision"));
    assert_eq!(status(mark(&other_url, &id, 1, base("a", 1))).await.0, 404);
    let first = data(mark(&url, &id, 1, base("a", 1))).await;
    assert_eq!(first["base"], base("a", 1));
    for _retry in 0..2 {
        let advanced = data(mark(&url, &id, 1, base("a", 3))).await;
        assert_eq!(advanced["base"], base("a", 3));
        assert_eq!(advanced["revision"], 1);
        assert_eq!(advanced["locallyCreated"], true);
    }
    let saved = data(
        Client::new()
            .patch(format!("{url}/{id}"))
            .json(&edit("note", "Yg==")),
    )
    .await;
    assert_eq!(saved["locallyCreated"], true);
    assert_eq!(
        data(Client::new().get(&url)).await[0]["locallyCreated"],
        true
    );
}

#[tokio::test]
async fn publishing_never_retargets_or_rewinds_an_existing_base() {
    let server = spawn_test_server(None).await;
    let (_dir, url, id) = local_draft(&server).await;
    data(mark(&url, &id, 1, base("a", 3))).await;
    let mut other_member = base("a", 4);
    other_member["membershipId"] = json!("m2");
    let mut other_project = base("a", 4);
    other_project["cloudProjectId"] = json!("cp2");
    for (name, target) in [
        ("artifact", base("b", 4)),
        ("member", other_member),
        ("project", other_project),
        ("older version", base("a", 2)),
    ] {
        let code = conflict(mark(&url, &id, 1, target)).await;
        assert_eq!(
            code.as_deref(),
            Some("artifact_draft_base_conflict"),
            "{name}"
        );
    }
    let saved = data(Client::new().get(format!("{url}/{id}"))).await;
    assert_eq!(saved["base"], base("a", 3));
}

#[tokio::test]
async fn invalid_imports_and_bases_create_or_change_nothing() {
    let server = spawn_test_server(None).await;
    let (_dir, url) = project(&server).await;
    let client = Client::new();
    let mut cases = Vec::new();
    for (name, pointer, value) in [
        ("missing entrypoint", "/entrypoint", json!("other.html")),
        ("bad path", "/files/0/path", json!("../index.html")),
        ("duplicate path", "/files/1/path", json!("index.html")),
        ("bad base64", "/files/0/contentBase64", json!("bad!")),
        ("blank title", "/title", json!(" ")),
        ("version zero", "/base/version", json!(0)),
        ("empty artifact", "/base/artifactId", json!("")),
        ("padded member", "/base/membershipId", json!(" m")),
        ("missing base", "/base", Value::Null),
    ] {
        let mut body = bundle(base("a", 1));
        *body.pointer_mut(pointer).unwrap() = value;
        cases.push((name, body, 400));
    }
    let mut extra = bundle(base("a", 1));
    extra["base"]["access"] = json!("grant");
    cases.push(("unknown base field", extra, 400));
    let mut claimed = bundle(base("a", 1));
    claimed["locallyCreated"] = json!(true);
    cases.push(("client-set origin", claimed, 400));
    let mut huge = bundle(base("a", 1));
    huge["files"][1]["contentBase64"] = json!(STANDARD.encode(vec![0u8; 10 * 1024 * 1024]));
    cases.push(("oversize", huge, 413));
    for (name, body, expected) in cases {
        let (code, _) = status(client.post(format!("{url}/import")).json(&body)).await;
        assert_eq!(code, expected, "{name}");
    }
    assert_eq!(data(client.get(&url)).await, json!([]));
    let draft = data(
        client
            .post(format!("{url}/import"))
            .json(&bundle(base("a", 1))),
    )
    .await;
    let published = format!("{url}/{}/published", draft["id"].as_str().unwrap());
    let invalid = json!({"expectedRevision":1,"publishedRevision":1,"base":base("", 2)});
    assert_eq!(status(client.post(&published).json(&invalid)).await.0, 400);
    assert_eq!(data(client.get(&url)).await[0]["base"], base("a", 1));
}
