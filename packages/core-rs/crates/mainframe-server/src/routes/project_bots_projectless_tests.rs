//! A bot without a project: one bot with one chat and one folder, which any
//! chat can ask, and which no project lists as its own.

use super::edits::{edit, named};
use super::*;
use mainframe_types::chat::NewChat;

const NO_PROJECT: &str = "/api/projects/mainframe-no-project/bots";

impl Bots {
    async fn create(&self, base: &str, name: &str) -> (StatusCode, Value) {
        let body =
            json!({ "name": name, "instructions": "Review designs.", "adapterId": "claude" });
        self.client.send(&format!("POST {base}"), body).await
    }

    async fn projectless(&self, name: &str) -> String {
        let (status, created) = self.create(NO_PROJECT, name).await;
        assert_eq!(status, StatusCode::OK, "{created}");
        created["data"]["id"].as_str().unwrap().to_owned()
    }

    async fn open_in(&self, base: &str, bot: &str) -> Value {
        let route = format!("POST {base}/{bot}/conversation");
        self.client.data(&route, json!({})).await
    }

    pub(super) async fn assistant_home(&self) -> String {
        let listed = self.client.data(&format!("GET {NO_PROJECT}"), "").await;
        let assistant = listed["bots"][0]["id"].as_str().unwrap();
        let chat = self.open_in(NO_PROJECT, assistant).await;
        chat["id"].as_str().unwrap().to_owned()
    }

    async fn asks(&self, base: &str, bot: &str, home: &str, request: &str) -> String {
        let body =
            json!({ "homeChatId": home, "requestId": request, "question": "Does it read well?" });
        let route = format!("POST {base}/{bot}/consult");
        let asked = self.client.data(&route, body).await;
        asked["chatId"].as_str().unwrap().to_owned()
    }

    async fn chat(&self, id: &str) -> Value {
        self.client.data(&format!("GET /api/chats/{id}"), "").await
    }
}

fn names(directory: &Value) -> Vec<&str> {
    let bots = directory["bots"].as_array().unwrap();
    bots.iter().map(|b| b["name"].as_str().unwrap()).collect()
}

#[tokio::test]
async fn a_bot_without_a_project_is_one_bot_with_one_chat_that_no_project_lists() {
    let bots = Bots::start("projectless-one").await;
    let finch = bots.projectless("Finch").await;
    let chat = bots.open_in(NO_PROJECT, &finch).await;
    assert_eq!(chat["noProject"], true);
    let folder = chat["scratchPath"].as_str().unwrap();
    assert!(folder.ends_with(&format!("scratch/{finch}")), "{folder}");
    assert_eq!(bots.open_in(NO_PROJECT, &finch).await["id"], chat["id"]);

    let listed = bots.client.data(&format!("GET {NO_PROJECT}"), "").await;
    assert_eq!(names(&listed), ["Personal assistant", "Finch"]);
    assert_eq!(names(&bots.directory().await), ["Coordinator"]);
    let cross = format!("POST {}/{finch}/conversation", bots.base);
    bots.client
        .assert_refused(404, &format!("{cross} | | Bot not found"))
        .await;
}

#[tokio::test]
async fn a_question_reaches_a_bot_without_a_project_in_its_own_folder_with_where_it_was_asked() {
    let bots = Bots::start("projectless-asked").await;
    let studio = create_project(&bots.client.ctx, "projectless-studio").await;
    let studio_base = format!("/api/projects/{}/bots", studio.id);
    for (base, rules) in [
        (&bots.base, "Northwind rules."),
        (&studio_base, "Studio rules."),
    ] {
        let body = json!({ "revision": 0, "projectInstructions": rules, "myInstructions": "" });
        let route = format!("PUT {base}/instructions");
        bots.client.data(&route, body).await;
    }
    let finch = bots.projectless("Finch").await;
    let folder = bots.open_in(NO_PROJECT, &finch).await["scratchPath"].take();
    let worktree = tempfile::tempdir().unwrap();
    std::fs::write(worktree.path().join(".git"), "gitdir: elsewhere").unwrap();
    let path = worktree.path().to_str().unwrap().to_owned();
    let session = NewChat {
        permission_mode: Some("yolo".into()),
        ..new_chat(&studio.id)
    };
    let manager = &bots.client.ctx.chat.chat_manager;
    let made = manager.create_chat_with_defaults(session, Some(&path), Some("retries"));
    let session = made.await.unwrap().id;

    let child = bots.asks(&studio_base, &finch, &session, "r1").await;
    let chat = bots.chat(&child).await;
    assert_eq!(chat["scratchPath"], folder);
    assert_eq!(
        (&chat["worktreePath"], &chat["noProject"]),
        (&Value::Null, &json!(true))
    );
    assert_eq!(chat["permissionMode"], "default");
    assert_eq!(chat["askedByChatId"], json!(session));
    let [sent] = &bots.sent_to(&child)[..] else {
        panic!("{:?}", bots.live.sent())
    };
    for part in [
        &studio.name,
        &path,
        "Studio rules.",
        "Review designs.",
        "Does it read well?",
    ] {
        assert!(sent.contains(part), "{part}: {sent}");
    }
    assert!(!sent.contains("Northwind"), "{sent}");
    let route = format!("GET {studio_base}/consults?homeChatId={session}");
    let answers = bots.client.data(&route, "").await;
    assert_eq!(answers[0]["chatId"], json!(child));

    drop(worktree);
    let after = bots.asks(&studio_base, &finch, &session, "r2").await;
    assert_eq!(
        bots.sent_to(&after).len(),
        1,
        "a gone folder doesn’t block it"
    );

    let home = bots.assistant_home().await;
    let from_home = bots.asks(NO_PROJECT, &finch, &home, "r3").await;
    assert_eq!(bots.chat(&from_home).await["scratchPath"], folder);
    let [sent] = &bots.sent_to(&from_home)[..] else {
        panic!("{:?}", bots.live.sent())
    };
    assert!(
        !sent.contains("The project") && !sent.contains("rules."),
        "{sent}"
    );

    let direct = bots.open_in(NO_PROJECT, &finch).await["id"].take();
    let direct = direct.as_str().unwrap();
    manager
        .send_message(direct, "Hello", None, None)
        .await
        .unwrap();
    let [sent] = &bots.sent_to(direct)[..] else {
        panic!("{:?}", bots.live.sent())
    };
    assert!(
        !sent.contains("Asked from") && !sent.contains("rules."),
        "{sent}"
    );
}

#[tokio::test]
async fn a_coordinator_proposes_a_bot_without_a_project() {
    let bots = Bots::start("projectless-proposed").await;
    let finch = bots.projectless("Finch").await;
    let lead = bots.coordinator().await;
    let (home, token) = bots.working(&lead).await;
    let proposed = bots.propose(&token, "Finch", "Check the dates").await;
    assert_ne!(proposed["isError"], true, "{proposed}");
    let waiting = bots.handoffs(&home).await;
    assert_eq!(waiting[0]["botId"], json!(finch), "{waiting}");
    let id = waiting[0]["id"].as_str().unwrap();
    let (status, approved) = bots.decide(&home, id, "approve").await;
    assert_eq!(status, StatusCode::OK, "{approved}");
    let child = approved["data"]["chatId"].as_str().unwrap();
    assert_eq!(bots.chat(child).await["noProject"], true);
}

#[tokio::test]
async fn a_bot_without_a_project_is_edited_and_removed_once() {
    let bots = Bots::start("projectless-edited").await;
    let finch = bots.projectless("Finch").await;
    assert_eq!(bots.create(&bots.base, "Robin").await.0, StatusCode::OK);
    let route = format!("PUT {NO_PROJECT}/{finch}");
    let read = edit("Review designs.", &[], "");
    let save = async |next: Value| {
        let body = json!({ "previous": read, "next": next });
        bots.client.send(&route, body).await.0
    };
    assert_eq!(
        save(named("robin", read.clone())).await,
        StatusCode::CONFLICT
    );
    let next = named("Wren", edit("Review copy.", &[], "Prefers navy."));
    assert_eq!(save(next).await, StatusCode::OK);
    let home = bots.home().await;
    let child = bots.asks(&bots.base, &finch, &home, "r1").await;
    let sent = bots.sent_to(&child).remove(0);
    assert!(
        sent.contains("Review copy.") && sent.contains("Prefers navy."),
        "{sent}"
    );

    let remove = format!("DELETE {NO_PROJECT}/{finch}");
    bots.client.data(&remove, "").await;
    assert_eq!(
        bots.consult(&finch, &home, "r2", "Still there?").await.0,
        StatusCode::CONFLICT
    );
    bots.projectless("Wren").await;
}

#[tokio::test]
async fn a_bot_without_a_project_never_shares_a_name_with_another_bot() {
    let bots = Bots::start("projectless-names").await;
    let base = bots.base.clone();
    assert_eq!(bots.create(&base, "Finch").await.0, StatusCode::OK);
    bots.projectless("Wren").await;
    let taken = "You already have a bot named WREN without a project. Choose another name.";
    let refusals = [
        (
            NO_PROJECT,
            "finch",
            "mf-route-project-projectless-names already has a bot named finch. Choose another name.",
        ),
        (&base, "WREN", taken),
        (NO_PROJECT, "WREN", taken),
        (
            NO_PROJECT,
            "coordinator",
            "Every project already has a coordinator. Choose another name.",
        ),
    ];
    for (base, name, error) in refusals {
        let (status, body) = bots.create(base, name).await;
        assert_eq!(
            (status, &body["error"]),
            (StatusCode::CONFLICT, &json!(error)),
            "{name}"
        );
    }
}

/// A daemon on a worker other people use, with the stub provider.
pub(super) async fn project_worker() -> RouteClient {
    let db = mainframe_db_handle();
    let ctx = AppCtx::test_builder(
        db,
        std::env::temp_dir().join(format!("mf-personal-{}", nanoid::nanoid!())),
    )
    .personal_worker(false)
    .build()
    .unwrap();
    let client = RouteClient::start(Arc::new(ctx)).await;
    client
        .ctx
        .core
        .adapter_registry
        .register(StubAdapter::live("claude"));
    client
}

#[tokio::test]
async fn a_project_worker_has_no_bots_without_a_project() {
    let client = project_worker().await;
    let body = json!({ "name": "Finch", "instructions": "", "adapterId": "claude" });
    for request in [
        format!("GET {NO_PROJECT} |"),
        format!("POST {NO_PROJECT} | {body}"),
    ] {
        client
            .assert_refused(404, &format!("{request} | Project not found"))
            .await;
    }
}

fn mainframe_db_handle() -> crate::Db {
    crate::Db::spawn(|| mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:")))
        .expect("in-memory database")
}
