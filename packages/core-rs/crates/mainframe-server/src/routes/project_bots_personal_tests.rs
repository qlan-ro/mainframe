//! J07 with a personal specialist (D55): one definition listed in every
//! regular project on a personal worker, with each project's conversation,
//! instructions and access kept apart.

use super::*;

impl Bots {
    async fn second_project(&self, name: &str) -> String {
        let project = create_project(&self.client.ctx, name).await;
        format!("/api/projects/{}/bots", project.id)
    }

    async fn create(&self, base: &str, name: &str, personal: bool) -> (StatusCode, Value) {
        let body = json!({ "name": name, "instructions": "Review designs.", "adapterId": "claude", "personal": personal });
        self.client.send(&format!("POST {base}"), body).await
    }
}

fn personal(directory: &Value) -> Vec<Value> {
    let bots = directory["bots"].as_array().unwrap();
    bots.iter()
        .filter(|b| b["personal"] == true)
        .cloned()
        .collect()
}

async fn listed(bots: &Bots, base: &str) -> Value {
    let directory = bots.client.data(&format!("GET {base}"), "").await;
    let [finch] = &personal(&directory)[..] else {
        panic!("{directory}")
    };
    finch.clone()
}

#[tokio::test]
async fn a_personal_specialist_keeps_a_separate_conversation_in_each_project() {
    let bots = Bots::start("personal-northwind").await;
    let studio = bots.second_project("personal-studio").await;
    for (base, rules) in [(&bots.base, "Northwind rules."), (&studio, "Studio rules.")] {
        let body = json!({ "revision": 0, "projectInstructions": rules, "myInstructions": "" });
        bots.client
            .data(&format!("PUT {base}/instructions"), body)
            .await;
    }
    let (status, created) = bots.create(&bots.base.clone(), "Finch", true).await;
    assert_eq!(status, StatusCode::OK, "{created}");
    let northwind_finch = created["data"]["id"].as_str().unwrap().to_owned();
    assert_eq!(created["data"]["personal"], true);
    let later = bots.second_project("personal-later").await;

    let studio_finch = listed(&bots, &studio).await;
    let later_finch = listed(&bots, &later).await;
    let ids = [
        &northwind_finch,
        studio_finch["id"].as_str().unwrap(),
        later_finch["id"].as_str().unwrap(),
    ];
    assert!(
        ids[0] != ids[1] && ids[1] != ids[2] && ids[0] != ids[2],
        "{ids:?}"
    );
    assert_eq!(
        (&studio_finch["name"], &studio_finch["chatId"]),
        (&json!("Finch"), &Value::Null)
    );
    let my_work = bots.client.data("GET /api/my-work", "").await;
    assert!(
        personal(&my_work).is_empty() && !my_work.to_string().contains("Finch"),
        "{my_work}"
    );

    let northwind_chat = bots.open(&northwind_finch).await;
    let route = format!("POST {studio}/{}/conversation", ids[1]);
    let studio_chat = bots.client.data(&route, "").await["id"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_ne!(northwind_chat, studio_chat);
    let cross = format!("POST {studio}/{northwind_finch}/conversation");
    bots.client
        .assert_refused(404, &format!("{cross} | | Bot not found"))
        .await;

    let manager = &bots.client.ctx.chat.chat_manager;
    manager
        .send_message(&studio_chat, "Which details are missing?", None, None)
        .await
        .unwrap();
    let [sent] = bots.sent_to(&studio_chat).try_into().unwrap();
    assert!(
        sent.contains("Studio rules.") && sent.contains("Review designs."),
        "{sent}"
    );
    assert!(!sent.contains("Northwind"), "{sent}");
    assert!(bots.sent_to(&northwind_chat).is_empty());
    assert_eq!(bots.open(&northwind_finch).await, northwind_chat);
}

#[tokio::test]
async fn editing_a_personal_specialist_in_one_project_changes_it_everywhere() {
    let bots = Bots::start("personal-edit").await;
    let studio = bots.second_project("personal-edit-studio").await;
    let (_, created) = bots.create(&bots.base.clone(), "Finch", true).await;
    let northwind_finch = created["data"]["id"].as_str().unwrap().to_owned();
    let studio_finch = listed(&bots, &studio).await["id"]
        .as_str()
        .unwrap()
        .to_owned();

    let body = json!({
        "previous": { "instructions": "Review designs.", "delegation": "ask" },
        "instructions": "Review copy.",
        "delegation": "manual",
    });
    bots.client
        .data(&format!("PUT {studio}/{studio_finch}/settings"), &body)
        .await;
    let later = bots.second_project("personal-edit-later").await;
    for base in [&bots.base, &studio, &later] {
        let finch = listed(&bots, base).await;
        assert_eq!(
            (&finch["instructions"], &finch["delegation"]),
            (&json!("Review copy."), &json!("manual")),
            "{base}"
        );
    }
    let stale = format!("PUT {}/{northwind_finch}/settings", bots.base);
    assert_eq!(
        bots.client.send(&stale, &body).await.0,
        StatusCode::CONFLICT
    );
}

#[tokio::test]
async fn a_personal_specialist_never_shares_a_name_with_another_bot() {
    let bots = Bots::start("personal-names").await;
    let studio = bots.second_project("personal-names-studio").await;
    assert_eq!(bots.create(&studio, "Finch", false).await.0, StatusCode::OK);
    assert_eq!(
        bots.create(&bots.base.clone(), "Wren", true).await.0,
        StatusCode::OK
    );

    let refusals = [
        (
            &bots.base,
            "finch",
            true,
            "mf-route-project-personal-names-studio already has a bot named finch. Choose another name.",
        ),
        (
            &studio,
            "WREN",
            false,
            "WREN is already one of your personal specialists. Choose another name.",
        ),
        (
            &studio,
            "Wren",
            true,
            "Wren is already one of your personal specialists. Choose another name.",
        ),
        (
            &studio,
            "atlas",
            true,
            "atlas is every project's coordinator. Choose another name.",
        ),
    ];
    for (base, name, personal, error) in refusals {
        let (status, body) = bots.create(base, name, personal).await;
        assert_eq!(
            (status, &body["error"]),
            (StatusCode::CONFLICT, &json!(error)),
            "{name}"
        );
    }
    let listed = bots.client.data(&format!("GET {studio}"), "").await;
    let names: Vec<&str> = listed["bots"]
        .as_array()
        .unwrap()
        .iter()
        .map(|b| b["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["Atlas", "Finch", "Wren"]);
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
async fn project_workspace_and_shared_bot_daemons_refuse_personal_specialists() {
    let client = project_worker().await;
    let project = create_project(&client.ctx, "personal-workspace").await;
    let base = format!("/api/projects/{}/bots", project.id);
    let body =
        json!({ "name": "Finch", "instructions": "", "adapterId": "claude", "personal": true });
    client
        .assert_refused(
            400,
            &format!("POST {base} | {body} | Personal specialists run only on a personal worker. Create a project bot here."),
        )
        .await;
    let body = json!({ "name": "Finch", "instructions": "", "adapterId": "claude" });
    assert_eq!(
        client.data(&format!("POST {base}"), body).await["personal"],
        false
    );
}

fn mainframe_db_handle() -> crate::Db {
    crate::Db::spawn(|| mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:")))
        .expect("in-memory database")
}
