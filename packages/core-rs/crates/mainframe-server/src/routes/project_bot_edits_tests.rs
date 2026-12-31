//! One save of a bot's name, instructions, skills and memory. The memory reaches
//! that bot's own turns only, and never a worker other people use.

use super::*;

fn edit(instructions: &str, skills: &[&str], memory: &str) -> Value {
    json!({ "name": "Finch", "instructions": instructions, "skills": skills, "memory": memory })
}

fn named(name: &str, mut edit: Value) -> Value {
    edit["name"] = json!(name);
    edit
}

impl Bots {
    pub(super) async fn save(
        &self,
        bot: &str,
        previous: Value,
        next: Value,
    ) -> (StatusCode, Value) {
        let body = json!({ "previous": previous, "next": next });
        self.client
            .send(&format!("PUT {}/{bot}", self.base), body)
            .await
    }

    pub(super) async fn coordinator(&self) -> String {
        let directory = self.directory().await;
        directory["bots"][0]["id"].as_str().unwrap().to_owned()
    }

    async fn say(&self, chat: &str, text: &str) -> String {
        let manager = &self.client.ctx.chat.chat_manager;
        manager.send_message(chat, text, None, None).await.unwrap();
        self.sent_to(chat).pop().unwrap()
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn one_save_reaches_the_bots_next_turn_and_a_stale_one_changes_nothing() {
    let adapter = StubAdapter::live("claude").with_skills(&["design-review"]);
    let bots = Bots::with_adapter("bot-edit", adapter).await;
    let finch = bots.finch().await;
    let chat = bots.open(&finch).await;
    let read = edit("Review designs.", &[], "");
    let next = edit("Review copy.", &["design-review"], "Prefers navy.");

    let (status, error) = bots
        .save(&finch, read.clone(), edit("Review copy.", &["missing"], ""))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{error}");
    let (status, saved) = bots.save(&finch, read.clone(), next.clone()).await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(saved["data"]["chatId"], json!(chat));
    let sent = bots.say(&chat, "Hello").await;
    for part in [
        "Bot instructions:\nReview copy.",
        "- design-review",
        "Bot memory:\nPrefers navy.",
    ] {
        assert!(sent.contains(part), "{part}: {sent}");
    }

    for stale in [
        read,
        edit("Review copy.", &[], "Prefers navy."),
        edit("Review copy.", &["design-review"], ""),
    ] {
        let (status, error) = bots.save(&finch, stale, edit("Lost", &[], "Lost")).await;
        assert_eq!(status, StatusCode::CONFLICT, "{error}");
    }
    let kept = &bots.directory().await["bots"][1];
    for field in ["instructions", "skills", "memory"] {
        assert_eq!(kept[field], next[field], "{field}");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_bots_memory_never_reaches_another_bots_turn() {
    let bots = Bots::start("bot-memory").await;
    let (finch, coordinator) = (bots.finch().await, bots.coordinator().await);
    let body = json!({ "name": "Wren", "instructions": "Write copy.", "adapterId": "claude" });
    let wren = bots.client.data(&format!("POST {}", bots.base), body).await;
    let wren = wren["id"].as_str().unwrap().to_owned();
    let home = bots.open(&coordinator).await;
    let given = bots.directory().await["bots"][0]["instructions"].clone();
    let given = given.as_str().unwrap();
    for (bot, name, instructions, memory) in [
        (&finch, "Finch", "Review designs.", "Finch-secret"),
        (&wren, "Wren", "Write copy.", "Wren-secret"),
        (&coordinator, "Coordinator", given, "Coordinator-secret"),
    ] {
        let [read, next] = ["", memory].map(|memory| named(name, edit(instructions, &[], memory)));
        let (status, error) = bots.save(bot, read, next).await;
        assert_eq!(status, StatusCode::OK, "{error}");
    }

    let direct = bots.say(&bots.open(&wren).await, "Hi").await;
    let (_, asked) = bots.consult(&finch, &home, "r1", "Is it right?").await;
    let consult = bots.sent_to(asked["data"]["chatId"].as_str().unwrap());
    let ordinary = bots.session().await;
    for (sent, own) in [
        (direct, "Wren"),
        (consult[0].clone(), "Finch"),
        (bots.say(&home, "Plan").await, "Coordinator"),
        (bots.say(&ordinary, "Build").await, "none"),
    ] {
        for bot in ["Finch", "Wren", "Coordinator"] {
            let carried = sent.contains(&format!("{bot}-secret"));
            assert_eq!(carried, bot == own, "{bot} in {own}: {sent}");
        }
    }
}

#[tokio::test]
async fn the_coordinator_takes_its_instructions_from_the_project_and_its_name_from_a_replacement() {
    let bots = Bots::start("bot-edit-coordinator").await;
    let coordinator = bots.coordinator().await;
    let read = bots.directory().await["bots"][0]["instructions"].clone();
    let read = named("Coordinator", edit(read.as_str().unwrap(), &[], ""));
    for (next, message) in [
        (
            named("Coordinator", edit("Do as I say.", &[], "")),
            "The coordinator follows the project instructions. Edit those instead.",
        ),
        (
            named("Nova", read.clone()),
            "Replace the coordinator to give it another name.",
        ),
    ] {
        let (status, error) = bots.save(&coordinator, read.clone(), next).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(error["error"], message);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_renamed_bot_answers_to_its_new_name_and_its_chat_follows_until_the_person_names_it() {
    let bots = Bots::start("bot-rename").await;
    let finch = bots.finch().await;
    let chat = bots.open(&finch).await;
    let title = || {
        let manager = &bots.client.ctx.chat.chat_manager;
        manager.get_chat(&chat).unwrap().title.unwrap()
    };
    let read = edit("Review designs.", &[], "");
    let wren = named("Wren", read.clone());
    let (status, saved) = bots
        .save(&finch, read.clone(), named("  Wren ", read.clone()))
        .await;
    assert_eq!(
        (status, &saved["data"]["name"]),
        (StatusCode::OK, &json!("Wren"))
    );
    assert_eq!(title(), "Wren");
    assert!(bots.say(&chat, "Hello").await.contains("bot=\"Wren\""));

    let manager = &bots.client.ctx.chat.chat_manager;
    manager.rename_chat(&chat, "Hero review").unwrap();
    let (status, error) = bots
        .save(&finch, wren.clone(), named(" ", read.clone()))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{error}");
    let (status, _) = bots.save(&finch, wren, named("Robin", read)).await;
    assert_eq!((status, title().as_str()), (StatusCode::OK, "Hero review"));
}

#[tokio::test]
async fn a_worker_other_people_use_keeps_no_bot_memory() {
    let client = personal::project_worker().await;
    let project = create_project(&client.ctx, "bot-memory-worker").await;
    let base = format!("/api/projects/{}/bots", project.id);
    let body = json!({ "name": "Finch", "instructions": "Review.", "adapterId": "claude" });
    let finch = client.data(&format!("POST {base}"), body).await;
    let route = format!("PUT {base}/{}", finch["id"].as_str().unwrap());
    let save = |instructions, memory| json!({ "previous": edit("Review.", &[], ""), "next": edit(instructions, &[], memory) });
    let refused = save("Review.", "Prefers navy.");
    let error = "A bot’s memory stays on your own workers. Clear it to save here.";
    client
        .assert_refused(400, &format!("{route} | {refused} | {error}"))
        .await;
    let saved = client.data(&route, save("Review copy.", "")).await;
    assert_eq!(saved["instructions"], "Review copy.");
}

#[tokio::test]
async fn a_personal_specialists_edit_reaches_every_project_it_is_listed_in() {
    let bots = Bots::start("bot-edit-personal").await;
    let body = json!({ "name": "Finch", "instructions": "Review.", "adapterId": "claude", "personal": true });
    let finch = bots.client.data(&format!("POST {}", bots.base), body).await;
    let before = create_project(&bots.client.ctx, "bot-edit-personal-before").await;
    let list = |id: String| format!("GET /api/projects/{id}/bots");
    bots.client.data(&list(before.id.clone()), "").await;
    let next = named("Wren", edit("Review copy.", &[], "Prefers navy."));
    let id = finch["id"].as_str().unwrap();
    let read = edit("Review.", &[], "");
    let taken = json!({ "name": "Robin", "instructions": "", "adapterId": "claude" });
    bots.client
        .data(&format!("POST /api/projects/{}/bots", before.id), taken)
        .await;
    let (status, error) = bots
        .save(id, read.clone(), named("robin", read.clone()))
        .await;
    assert_eq!(status, StatusCode::CONFLICT, "{error}");
    let (status, _) = bots.save(id, read, next).await;
    assert_eq!(status, StatusCode::OK);
    let after = create_project(&bots.client.ctx, "bot-edit-personal-after").await;
    for project in [before.id, after.id] {
        let listed = bots.client.data(&list(project), "").await;
        let listed = listed["bots"].as_array().unwrap();
        let shown = |bot: &&Value| bot["name"] == "Wren" && bot["memory"] == "Prefers navy.";
        assert_eq!(listed.iter().filter(shown).count(), 1, "{listed:?}");
    }
}
