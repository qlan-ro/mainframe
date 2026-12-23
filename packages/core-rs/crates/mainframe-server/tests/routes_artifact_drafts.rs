use crate::support::{TestServer, spawn_test_server};
use reqwest::{Client, StatusCode};
use serde_json::{Value, json};
use std::fs;

pub(crate) async fn project(server: &TestServer) -> (tempfile::TempDir, String) {
    let dir = tempfile::tempdir().unwrap();
    let id = server.create_project(&dir.path().to_string_lossy()).await;
    (
        dir,
        server.http_url(&format!("/api/projects/{id}/artifact-drafts")),
    )
}

pub(crate) async fn data(request: reqwest::RequestBuilder) -> Value {
    let response = request.send().await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let envelope = response.json::<Value>().await.unwrap();
    assert_eq!(envelope["success"], true);
    envelope["data"].clone()
}

#[tokio::test]
async fn draft_survives_source_replacement_and_removal() {
    let server = spawn_test_server(None).await;
    let (dir, url) = project(&server).await;
    let source = dir.path().join("launch.md");
    fs::write(&source, "a").unwrap();
    let client = Client::new();
    let capture = json!({"title":"Launch","entrypoint":"launch.md"});
    let created = data(client.post(&url).json(&capture)).await;
    let item = format!("{url}/{}", created["id"].as_str().unwrap());
    assert_eq!(created["revision"], 1);
    assert_eq!(created["files"][0]["contentBase64"], "YQ==");
    let edit = json!({"expectedRevision":1,"files":[{"path":"launch.md","contentBase64":"Yg=="}]});
    let saved = data(client.patch(&item).json(&edit)).await;
    assert_eq!(saved["revision"], 2);
    assert_eq!(fs::read(&source).unwrap(), b"a");
    fs::write(&source, "internal").unwrap();
    assert_eq!(data(client.get(&item)).await, saved);
    drop(dir);
    let other = Client::new();
    let reopened = data(other.get(&item)).await;
    assert_eq!(reopened["files"][0]["contentBase64"], "Yg==");
    let list = data(other.get(&url)).await;
    assert_eq!(list[0]["id"], created["id"]);
    assert_eq!(list[0]["title"], "Launch");
    assert_eq!(list[0]["revision"], 2);
    assert!(list[0].get("files").is_none());
}

fn edit(path: &str, content: &str) -> Value {
    json!({"expectedRevision":1,"files":[{"path":path,"contentBase64":content}]})
}

#[tokio::test]
async fn bundle_keeps_binary_assets_and_only_one_concurrent_save_wins() {
    let server = spawn_test_server(None).await;
    let (dir, url) = project(&server).await;
    fs::create_dir(dir.path().join("assets")).unwrap();
    fs::write(dir.path().join("assets/logo.png"), [255, 0, 254]).unwrap();
    fs::write(dir.path().join("style.css"), "a").unwrap();
    fs::write(dir.path().join("index.html"), "b").unwrap();
    let client = Client::new();
    let capture = json!({"title":"Site","entrypoint":"index.html",
        "paths":["index.html","style.css","assets/logo.png"]});
    let created = data(client.post(&url).json(&capture)).await;
    let item = format!("{url}/{}", created["id"].as_str().unwrap());
    drop(dir);
    let initial = data(client.get(&item)).await;
    assert_eq!(initial["entrypoint"], "index.html");
    assert_eq!(
        initial["files"],
        json!([
            {"path":"assets/logo.png","contentBase64":"/wD+"},
            {"path":"index.html","contentBase64":"Yg=="},
            {"path":"style.css","contentBase64":"YQ=="}
        ])
    );
    let first = client.patch(&item).json(&edit("index.html", "Yw=="));
    let second = Client::new().patch(&item).json(&edit("style.css", "ZA=="));
    let (a, b) = tokio::join!(first.send(), second.send());
    let (a, b) = (a.unwrap(), b.unwrap());
    let mut expected = initial["files"].clone();
    let (winner, loser) = if a.status().is_success() {
        expected[1]["contentBase64"] = json!("Yw==");
        (a, b)
    } else {
        expected[2]["contentBase64"] = json!("ZA==");
        (b, a)
    };
    assert_eq!(winner.status(), StatusCode::OK);
    assert_eq!(loser.status(), StatusCode::CONFLICT);
    assert_eq!(
        loser.json::<Value>().await.unwrap()["code"],
        "stale_draft_revision"
    );
    let latest = data(client.get(&item)).await;
    assert_eq!(latest["revision"], 2);
    assert_eq!(latest["files"], expected);
}

#[tokio::test]
async fn invalid_capture_never_creates_a_partial_draft() {
    let server = spawn_test_server(None).await;
    let (dir, url) = project(&server).await;
    let other = tempfile::tempdir().unwrap();
    fs::write(other.path().join("private"), "outside").unwrap();
    std::os::unix::fs::symlink(other.path(), dir.path().join("alias")).unwrap();
    fs::write(dir.path().join("ok"), "a").unwrap();
    fs::File::create(dir.path().join("huge"))
        .unwrap()
        .set_len(10 * 1024 * 1024)
        .unwrap();
    let client = Client::new();
    for (path, status) in [
        ("ok", 400),
        ("x/../ok", 400),
        ("x//y", 400),
        ("./ok", 400),
        ("C:\\ok", 400),
        ("/ok", 400),
        ("alias/private", 403),
        ("absent", 404),
        ("huge", 413),
    ] {
        let body = json!({"title":"Test","entrypoint":"ok","paths":["ok",path]});
        let response = client.post(&url).json(&body).send().await.unwrap();
        assert_eq!(response.status().as_u16(), status, "{path}");
    }
    for body in [
        json!({"title":"Test","entrypoint":"other","paths":["ok"]}),
        json!({"title":"  ","entrypoint":"ok"}),
        json!({"title":"Test","entrypoint":"ok","paths":vec!["ok";129]}),
        json!({"title":"Test","entrypoint":"ok","projectId":"other"}),
    ] {
        assert_eq!(
            client.post(&url).json(&body).send().await.unwrap().status(),
            400
        );
    }
    assert_eq!(data(client.get(&url)).await, json!([]));
}

#[tokio::test]
async fn edit_rolls_back_the_whole_revision_on_invalid_files_or_total_size() {
    let server = spawn_test_server(None).await;
    let (dir, url) = project(&server).await;
    fs::write(dir.path().join("a"), "x").unwrap();
    fs::File::create(dir.path().join("b"))
        .unwrap()
        .set_len(10 * 1024 * 1024 - 1)
        .unwrap();
    let client = Client::new();
    let capture = json!({"title":"Pair","entrypoint":"a","paths":["a","b"]});
    let draft = data(client.post(&url).json(&capture)).await;
    let item = format!("{url}/{}", draft["id"].as_str().unwrap());
    let mut partial = edit("a", "eQ==");
    partial["files"]
        .as_array_mut()
        .unwrap()
        .push(json!({"path":"missing","contentBase64":""}));
    for (request, status) in [
        (partial, 400),
        (edit("a", "bad!"), 400),
        (edit("../a", ""), 400),
        (edit("a", "eHk="), 413),
    ] {
        let response = client.patch(&item).json(&request).send().await.unwrap();
        assert_eq!(response.status().as_u16(), status);
    }
    let unchanged = data(client.get(&item)).await;
    assert_eq!(unchanged["revision"], 1);
    assert_eq!(unchanged["files"][0]["contentBase64"], "eA==");
}

mod manage;
mod published;
mod scope;
