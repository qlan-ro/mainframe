//! `artifact_read` and `artifact_update` over `/mcp`, and what the person does with the change.

use mainframe_db::artifact_drafts::{self as drafts, Base, DraftFile, Origin};
use serde_json::{Value, json};

use super::artifact_capture_tests::{Caller, call_tool, caller};
use super::{Server, StatusCode};

const LOGO: &[u8] = &[0, 255, 10, 13];

async fn draft(server: &Server, project: &str, base: Option<Base>) -> String {
    let project = project.to_owned();
    let file = |path: &str, content: &[u8]| DraftFile {
        path: path.into(),
        content: content.to_vec(),
    };
    let files = vec![file("page.html", b"<p>old</p>\r\n"), file("logo.png", LOGO)];
    let origin = base.map(|base| Origin {
        base,
        same_files: true,
    });
    server
        .ctx
        .core
        .db
        .call(move |db| drafts::create(db, &project, "Report", "page.html", files, origin.as_ref()))
        .await
        .unwrap()
        .summary
        .id
}

fn write(id: &str, revision: i64, text: &str) -> Value {
    json!({ "artifactId": id, "revision": revision,
        "files": [{ "path": "page.html", "text": text }] })
}

struct Person<'a> {
    server: &'a Server,
    item: String,
}

impl<'a> Person<'a> {
    fn new(server: &'a Server, project: &str, id: &str) -> Self {
        let root = server.base.trim_end_matches("/mcp");
        let item = format!("{root}/api/projects/{project}/artifact-drafts/{id}");
        Self { server, item }
    }

    async fn send(&self, request: reqwest::RequestBuilder) -> (StatusCode, Value) {
        let response = request.send().await.unwrap();
        let status = response.status();
        let body: Value = response.json().await.unwrap();
        (status, body.get("data").unwrap_or(&body).clone())
    }

    async fn read(&self) -> Value {
        self.send(reqwest::Client::new().get(&self.item)).await.1
    }

    async fn previous(&self) -> (StatusCode, Value) {
        let url = format!("{}/previous", self.item);
        self.send(reqwest::Client::new().get(url)).await
    }

    async fn decide(&self, action: &str, revision: i64) -> (StatusCode, Value) {
        let request = reqwest::Client::new()
            .post(format!("{}/{action}", self.item))
            .json(&json!({ "expectedRevision": revision }));
        self.send(request).await
    }

    async fn edit(&self, revision: i64) -> (StatusCode, Value) {
        let body = json!({ "expectedRevision": revision,
            "files": [{ "path": "page.html", "contentBase64": "bWluZQ==" }] });
        self.send(reqwest::Client::new().patch(&self.item).json(&body))
            .await
    }

    async fn agent(&self, caller: &Caller, args: Value) -> Value {
        call_tool(self.server, caller, "artifact_update", args).await
    }
}

#[tokio::test]
async fn undo_restores_the_exact_bytes_from_before_any_unreviewed_change() {
    let server = Server::start().await;
    let caller = caller(&server, true).await;
    let id = draft(&server, &caller.project, None).await;
    let person = Person::new(&server, &caller.project, &id);
    let original = person.read().await;

    let mut args = write(&id, 1, "<p>new</p>");
    args["paths"] = json!(["index.html"]);
    args["remove"] = json!(["logo.png"]);
    let first = person.agent(&caller, args).await;
    assert_eq!(first["structuredContent"]["revision"], 2, "{first}");
    let changed = person.read().await;
    assert_eq!(changed["agentChange"]["previousRevision"], 1);
    assert_eq!(changed["files"][0]["path"], "index.html");
    assert_eq!(changed["files"][0]["contentBase64"], "PHA+bWluZTwvcD4=");
    assert_eq!(changed["files"].as_array().unwrap().len(), 2);
    let second = person.agent(&caller, write(&id, 2, "again")).await;
    assert_eq!(second["structuredContent"]["revision"], 3);

    let (status, stale) = person.decide("undo", 2).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(stale["code"], "stale_draft_revision");
    let (status, restored) = person.decide("undo", 3).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(restored["files"], original["files"]);
    assert_eq!(restored["revision"], 4);
    assert!(restored.get("agentChange").is_none());
    let (status, body) = person.decide("undo", 4).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], "no_agent_change");
}

#[tokio::test]
async fn only_keeping_the_change_ends_the_undo() {
    let server = Server::start().await;
    let caller = caller(&server, true).await;
    let id = draft(&server, &caller.project, None).await;
    let person = Person::new(&server, &caller.project, &id);
    person.agent(&caller, write(&id, 1, "new")).await;
    assert_eq!(person.decide("keep", 1).await.0, StatusCode::CONFLICT);
    for _retry in 0..2 {
        let (status, kept) = person.decide("keep", 2).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(kept["revision"], 2);
        assert_eq!(kept["files"][1]["contentBase64"], "bmV3");
        assert!(kept.get("agentChange").is_none());
    }
    assert_eq!(person.decide("undo", 2).await.1["code"], "no_agent_change");

    assert_eq!(person.previous().await.1["code"], "no_agent_change");
}

#[tokio::test]
async fn an_edit_of_your_own_leaves_what_the_agent_replaced_to_compare_and_restore() {
    let server = Server::start().await;
    let caller = caller(&server, true).await;
    let id = draft(&server, &caller.project, None).await;
    let person = Person::new(&server, &caller.project, &id);
    let original = person.read().await;
    person.agent(&caller, write(&id, 1, "new")).await;
    assert_eq!(person.read().await["agentChange"]["editedSince"], false);

    let (status, edited) = person.edit(2).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(edited["agentChange"]["editedSince"], true);
    person.agent(&caller, write(&id, 3, "newer")).await;
    let changed = person.read().await;
    assert_eq!(changed["agentChange"]["editedSince"], true);

    let (status, previous) = person.previous().await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(previous["revision"], 1);
    assert_eq!(previous["files"], original["files"]);
    let (status, restored) = person.decide("undo", 4).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(restored["files"], original["files"]);
}

#[tokio::test]
async fn an_agent_cannot_write_over_a_change_it_has_not_read() {
    let server = Server::start().await;
    let caller = caller(&server, true).await;
    let id = draft(&server, &caller.project, None).await;
    let person = Person::new(&server, &caller.project, &id);
    let (_, edited) = person.edit(1).await;
    let refused = person.agent(&caller, write(&id, 1, "mine")).await;
    assert_eq!(refused["isError"], true);
    assert_eq!(
        refused["structuredContent"]["error"]["code"],
        "stale_draft_revision"
    );
    assert_eq!(person.read().await, edited);

    let args = json!({ "artifactId": id, "path": "page.html" });
    let read = call_tool(&server, &caller, "artifact_read", args).await;
    assert_eq!(read["structuredContent"]["text"], "mine");
    let revision = read["structuredContent"]["revision"].as_i64().unwrap();
    let written = person.agent(&caller, write(&id, revision, "ours")).await;
    assert_eq!(written["isError"], false);
}

#[tokio::test]
async fn refused_writes_change_nothing() {
    let server = Server::start().await;
    let caller = caller(&server, true).await;
    let id = draft(&server, &caller.project, None).await;
    let person = Person::new(&server, &caller.project, &id);
    let before = person.read().await;
    let project = std::path::PathBuf::from(
        server
            .ctx
            .effective_path(&caller.project, None)
            .await
            .unwrap(),
    );
    std::fs::File::create(project.join("huge"))
        .unwrap()
        .set_len(10 * 1024 * 1024)
        .unwrap();
    let with = |field: &str, value: Value| {
        let mut args = json!({ "artifactId": id, "revision": 1 });
        args[field] = value;
        args
    };
    let mut twice = write(&id, 1, "x");
    twice["remove"] = json!(["page.html"]);
    let many: Vec<_> = (0..127)
        .map(|n| json!({ "path": format!("f{n}"), "text": "" }))
        .collect();
    for (name, args) in [
        ("outside", with("paths", json!(["../secret"]))),
        ("too large", with("paths", json!(["huge"]))),
        ("too many", with("files", json!(many))),
        ("entrypoint", with("remove", json!(["page.html"]))),
        ("not in draft", with("remove", json!(["gone"]))),
        ("named twice", twice),
        ("another draft", write("other", 1, "x")),
    ] {
        let result = person.agent(&caller, args).await;
        assert_eq!(result["isError"], true, "{name}: {result}");
        assert_eq!(person.read().await, before, "{name}");
    }
}

#[tokio::test]
async fn agents_reach_only_local_drafts_of_their_own_project() {
    let server = Server::start().await;
    let caller = caller(&server, true).await;
    let base = Base {
        cloud_project_id: "cp".into(),
        membership_id: "m".into(),
        artifact_id: "a".into(),
        version: 1,
    };
    let imported = draft(&server, &caller.project, Some(base)).await;
    let elsewhere = draft(&server, &caller.other_project, None).await;
    for id in [&imported, &elsewhere] {
        for (tool, args) in [
            ("artifact_read", json!({ "artifactId": id })),
            ("artifact_update", write(id, 1, "x")),
        ] {
            let result = call_tool(&server, &caller, tool, args).await;
            assert_eq!(result["isError"], true, "{tool}: {result}");
            assert!(!result.to_string().contains("Report"), "{result}");
        }
    }
}
