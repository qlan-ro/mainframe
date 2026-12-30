use super::published::{base, bundle, status};
use super::*;

async fn note(server: &TestServer) -> (tempfile::TempDir, String, Value) {
    let (dir, url) = project(server).await;
    fs::write(dir.path().join("note"), "a").unwrap();
    let body = json!({"title":"Note","entrypoint":"note"});
    let draft = data(Client::new().post(&url).json(&body)).await;
    let item = format!("{url}/{}", draft["id"].as_str().unwrap());
    (dir, item, draft)
}

#[tokio::test]
async fn renaming_changes_only_the_title_and_leaves_an_open_edit_valid() {
    let server = spawn_test_server(None).await;
    let (_dir, item, draft) = note(&server).await;
    let client = Client::new();
    let renamed = data(client.patch(&item).json(&json!({"title":"  Launch note "}))).await;
    assert_eq!(renamed["title"], "Launch note");
    assert_eq!(renamed["revision"], 1);
    assert_eq!(renamed["files"], draft["files"]);
    let saved = data(client.patch(&item).json(&edit("note", "Yg=="))).await;
    assert_eq!(saved["title"], "Launch note");
    assert_eq!(saved["revision"], 2);
    for body in [
        json!({"title":" "}),
        json!({"title":"t".repeat(201)}),
        json!({"title":"a\nb"}),
        json!({"title":"New","expectedRevision":2,"files":[{"path":"note","contentBase64":""}]}),
        json!({"title":"New","expectedRevision":2}),
        json!({"files":[{"path":"note","contentBase64":""}]}),
        json!({"expectedRevision":2}),
        json!({}),
    ] {
        assert_eq!(
            status(client.patch(&item).json(&body)).await.0,
            400,
            "{body}"
        );
    }
    assert_eq!(data(client.get(&item)).await, saved);
}

#[tokio::test]
async fn deleting_a_draft_leaves_other_drafts_of_the_same_published_artifact() {
    let server = spawn_test_server(None).await;
    let (_dir, url) = project(&server).await;
    let client = Client::new();
    let import = || {
        client
            .post(format!("{url}/import"))
            .json(&bundle(base("a", 2)))
    };
    let (first, second) = (data(import()).await, data(import()).await);
    let item = format!("{url}/{}", first["id"].as_str().unwrap());
    let version = format!(
        "{}/published/a/2/permissions",
        url.replace("artifact-drafts", "artifact-previews")
    );
    let allow = json!({"network":true,"savedData":false,"actions":false});
    data(client.put(&version).json(&allow)).await;

    let (code, body) = status(client.delete(&item)).await;
    assert_eq!((code, body), (200, json!({"success":true})));
    assert_eq!(status(client.get(&item)).await.0, 404);
    assert_eq!(status(client.delete(&item)).await.0, 404);
    let left = data(client.get(&url)).await;
    assert_eq!(left.as_array().unwrap().len(), 1);
    assert_eq!(left[0]["id"], second["id"]);
    assert_eq!(left[0]["base"], base("a", 2));
    assert_eq!(data(client.get(&version)).await, allow);
}
