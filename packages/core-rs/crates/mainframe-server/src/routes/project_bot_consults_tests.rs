use super::*;
use mainframe_db::artifact_drafts::{self, Base, DraftFile};
use mainframe_types::chat::NewChat;

#[tokio::test]
async fn home_recovers_its_consults_without_replaying_or_including_direct_chats() {
    let bots = Bots::start("bots-home").await;
    let home = bots.home().await;
    let finch = bots.finch().await;
    let direct = bots.open(&finch).await;
    let (_, reply) = bots.consult(&finch, &home, "r1", "Check dates").await;
    let child = &reply["data"]["chatId"];
    assert_ne!(child, &json!(direct));
    let list = format!("GET {}/consults?homeChatId={home}", bots.base);
    let expected = json!([{"botId":finch,"name":"Finch","question":"Check dates","chatId":child,"requestId":"r1"}]);
    assert_eq!(bots.client.data(&list, "").await, expected);
    assert_eq!(bots.client.data(&list, "").await, expected);
    bots.client
        .ctx
        .chat
        .chat_manager
        .archive_chat(&home, false)
        .await;
    let next = bots.home().await;
    assert_ne!(next, home);
    let new_list = format!("GET {}/consults?homeChatId={next}", bots.base);
    assert_eq!(bots.client.data(&new_list, "").await, json!([]));
    assert_eq!(
        bots.consult(&finch, &home, "r3", "Stale").await.0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        bots.consult(&finch, &next, "r1", "Check dates").await.0,
        StatusCode::CONFLICT
    );
    assert_eq!(bots.live.sent().len(), 1);
}

#[tokio::test]
async fn any_open_chat_of_the_project_asks_and_gets_the_answer_under_its_message() {
    let bots = Bots::start("bots-session-consult").await;
    let finch = bots.finch().await;
    let session = bots.session().await;
    let ask = |chat: &str, request: &str| json!({ "homeChatId": chat, "requestId": request, "messageId": "m7", "question": "Check dates" });
    let route = format!("POST {}/{finch}/consult", bots.base);
    let child = bots.client.data(&route, ask(&session, "r1")).await["chatId"].take();
    let list = |chat: &str| format!("GET {}/consults?homeChatId={chat}", bots.base);
    let expected = json!([{"botId":finch,"name":"Finch","question":"Check dates","chatId":child,"messageId":"m7","requestId":"r1"}]);
    assert_eq!(bots.client.data(&list(&session), "").await, expected);

    let ctx = &bots.client.ctx;
    let other = create_project(ctx, "bots-session-consult-other").await;
    let elsewhere = create_chat(ctx, new_chat(&other.id)).await.id;
    let temporary = NewChat {
        temporary: true,
        ..new_chat(&bots.project)
    };
    let temporary = create_chat(ctx, temporary).await.id;
    ctx.chat.chat_manager.archive_chat(&session, false).await;
    let body = json!({ "name": "Wren", "instructions": "", "adapterId": "claude" });
    let bot = bots.client.data(&format!("POST {}", bots.base), body).await;
    let bot = bot["id"].as_str().unwrap().to_owned();
    let removed_chat = bots.open(&bot).await;
    let remove = format!("DELETE {}/{bot}", bots.base);
    bots.client.data(&remove, "").await;
    let before = bots.chat_count().await;
    for (name, chat) in [
        ("another project", &elsewhere),
        ("temporary", &temporary),
        ("archived", &session),
        ("a removed bot's", &removed_chat),
    ] {
        let (status, error) = bots.client.send(&route, ask(chat, "r2")).await;
        assert_eq!(status, StatusCode::CONFLICT, "{name}: {error}");
        let reason = "An archived, temporary or moved chat can’t ask a bot. Ask from another chat in this project.";
        assert_eq!(error["error"], reason, "{name}");
    }
    assert_eq!(
        (bots.chat_count().await, bots.live.sent().len()),
        (before, 1)
    );
    assert_eq!(bots.client.data(&list(&session), "").await, expected);
    let (status, error) = bots.client.send(&list(&elsewhere), "").await;
    assert_eq!(status, StatusCode::CONFLICT, "another project's list");
    let neutral = "This isn’t available from this chat. Reopen the project’s Home.";
    assert_eq!(error["error"], neutral);
}

#[tokio::test]
async fn an_answering_chat_names_the_chat_that_asked_while_it_can_be_opened() {
    let bots = Bots::start("bots-asked-by").await;
    let finch = bots.finch().await;
    let (session, direct) = (bots.session().await, bots.open(&finch).await);
    let (_, asked) = bots.consult(&finch, &session, "r1", "Check dates").await;
    let child = asked["data"]["chatId"].as_str().unwrap().to_owned();
    let asker = async |chat: &str| {
        let shown = bots
            .client
            .data(&format!("GET /api/chats/{chat}"), "")
            .await;
        shown["askedByChatId"].clone()
    };
    assert_eq!(asker(&child).await, json!(session));
    assert_eq!(asker(&direct).await, Value::Null);
    assert_eq!(asker(&session).await, Value::Null);

    let db = &bots.client.ctx.core.db;
    let stored = async || {
        let id = child.clone();
        let row = db.call(move |db| db.chats.get(&id)).await.unwrap().unwrap();
        row.orchestration.asked_by_chat_id
    };
    assert_eq!(stored().await, Some(session.clone()));
    let elsewhere = create_project(&bots.client.ctx, "bots-asked-by-other")
        .await
        .id;
    let move_to = async |project: String| {
        let id = session.clone();
        let sql = "UPDATE chats SET project_id = ?1 WHERE id = ?2";
        let moved = db.call(move |db| Ok(db.connection().execute(sql, [project, id])?));
        moved.await.unwrap();
    };
    move_to(elsewhere).await;
    assert_eq!(stored().await, None, "another project's chat");
    move_to(bots.project.clone()).await;
    assert_eq!(stored().await, Some(session.clone()));
    let id = session.clone();
    db.call(move |db| db.chats.mark_deleted(&id)).await.unwrap();
    assert_eq!(stored().await, None, "a deleted chat");
}

#[tokio::test]
async fn a_session_on_one_worker_asks_a_bot_on_another_through_that_workers_home() {
    let here = Bots::start("bots-asking-worker").await;
    let session = here.session().await;
    let there = Bots::start("bots-answering-worker").await;
    let (finch, home) = (there.finch().await, there.home().await);
    let (status, error) = there.consult(&finch, &session, "r1", "Check dates").await;
    assert_eq!(status, StatusCode::CONFLICT, "{error}");
    let (status, asked) = there.consult(&finch, &home, "r1", "Check dates").await;
    assert_eq!(status, StatusCode::OK, "{asked}");
    let child = asked["data"]["chatId"].as_str().unwrap();
    let [sent] = there.sent_to(child).try_into().unwrap();
    assert!(sent.ends_with("\n\nCheck dates"), "{sent}");
    assert!(here.live.sent().is_empty());
}

impl Bots {
    async fn draft(&self, files: Vec<Vec<u8>>, cloud: bool) -> String {
        let project = self.project.clone();
        let base = cloud.then(|| Base {
            cloud_project_id: "published".into(),
            artifact_id: "design".into(),
            version: 1,
            membership_id: "member".into(),
        });
        let files = files
            .into_iter()
            .enumerate()
            .map(|(i, content)| DraftFile {
                path: format!("private/source-{i}.txt"),
                content,
            })
            .collect();
        self.client
            .ctx
            .core
            .db
            .call(move |db| {
                let draft = artifact_drafts::create(
                    db,
                    &project,
                    "Brief",
                    "private/source-0.txt",
                    files,
                    base.as_ref(),
                )?;
                Ok(draft.summary.id)
            })
            .await
            .unwrap()
    }

    async fn edit_draft(&self, id: &str) {
        let (project, id) = (self.project.clone(), id.to_owned());
        let edited = self.client.ctx.core.db.call(move |db| {
            let files = vec![DraftFile {
                path: "private/source-0.txt".into(),
                content: b"Launch in May".to_vec(),
            }];
            artifact_drafts::edit(db, &project, &id, 1, files)
        });
        edited.await.unwrap();
    }

    async fn choice(&self, home: &str, id: &str) -> Value {
        let route = format!("GET {}/consult-drafts?homeChatId={home}", self.base);
        let rows = self.client.data(&route, "").await;
        let item = rows
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["id"] == id)
            .unwrap();
        json!({"projectId":item["projectId"], "origin":item["origin"], "id":id, "revision":item["revision"]})
    }
}

#[tokio::test]
async fn only_the_selected_draft_and_question_reach_the_child_once() {
    let bots = Bots::start("bots-draft").await;
    let home = bots.home().await;
    let finch = bots.finch().await;
    let manager = &bots.client.ctx.chat.chat_manager;
    manager
        .send_message(&home, "Other Home history", None, None)
        .await
        .unwrap();
    let id = bots
        .draft(
            vec![b"Launch in April".to_vec(), b"Thursday".to_vec()],
            false,
        )
        .await;
    bots.draft(vec![b"Not selected".to_vec()], false).await;
    let reference = bots.choice(&home, &id).await;
    let body =
        json!({"homeChatId":home, "question":"Which day?", "requestId":"r1", "draft":reference});
    let route = format!("POST {}/{finch}/consult", bots.base);
    let response = bots.client.data(&route, &body).await;
    let child = response["chatId"].as_str().unwrap();
    assert_eq!(bots.client.data(&route, &body).await, response);
    assert_eq!(
        bots.consult(&finch, &home, "r1", "Which day?").await.0,
        StatusCode::CONFLICT
    );
    bots.edit_draft(&id).await;
    assert_eq!(bots.client.data(&route, &body).await, response);
    let [sent] = bots.sent_to(child).try_into().unwrap();
    let named = format!("artifactId {id}, revision 1");
    for included in ["Launch in April", "Thursday", "Which day?", &named] {
        assert!(sent.contains(included), "{sent}");
    }
    for excluded in ["Other Home history", "Not selected", "private/source"] {
        assert!(!sent.contains(excluded), "{sent}");
    }
    let list = format!("GET {}/consults?homeChatId={home}", bots.base);
    let rows = bots.client.data(&list, "").await;
    assert_eq!(rows[0]["question"], "Which day?");
    assert!(!rows.to_string().contains("April"));
}

#[tokio::test]
async fn private_consult_picker_omits_cloud_draft_metadata() {
    let bots = Bots::start("bots-private-picker").await;
    let home = bots.home().await;
    let private = bots.draft(vec![b"Original".to_vec()], false).await;
    bots.draft(vec![b"Team draft".to_vec()], true).await;
    let route = format!("GET {}/consult-drafts?homeChatId={home}", bots.base);
    let rows = bots.client.data(&route, "").await;
    assert_eq!(rows.as_array().unwrap().len(), 1);
    assert_eq!(rows[0]["id"], private);
}

#[tokio::test]
async fn refuses_ineligible_references_before_creating_a_child() {
    let bots = Bots::start("bots-invalid-drafts").await;
    let home = bots.home().await;
    let finch = bots.finch().await;
    let route = format!("POST {}/{finch}/consult", bots.base);
    let id = bots.draft(vec![b"Text".to_vec()], false).await;
    let reference = bots.choice(&home, &id).await;
    let cloud = bots.draft(vec![b"from Cloud".to_vec()], true).await;
    let binary = bots.draft(vec![vec![0, 1]], false).await;
    let invalid = bots.draft(vec![vec![255]], false).await;
    let large = bots
        .draft(vec![vec![97; 128 * 1024], vec![98]], false)
        .await;
    for (field, value, code, message) in [
        ("revision", json!(2), 409, "changed"),
        ("projectId", json!("other"), 400, "this project"),
        ("origin", json!("elsewhere"), 400, "this worker"),
        ("id", json!("missing"), 409, "unavailable"),
        ("id", json!(cloud), 400, "Cloud"),
        ("id", json!(binary), 400, "UTF-8"),
        ("id", json!(invalid), 400, "UTF-8"),
        ("id", json!(large), 413, "128 KiB"),
    ] {
        let mut draft = reference.clone();
        draft[field] = value;
        let body = json!({"homeChatId":home,"requestId":"r","question":"Check", "draft":draft});
        let (status, error) = bots.client.send(&route, body).await;
        assert_eq!(status.as_u16(), code, "{field} {error}");
        assert!(
            error["error"].as_str().unwrap().contains(message),
            "{error}"
        );
    }
    assert_eq!((bots.chat_count().await, bots.live.sent().len()), (1, 0));
}
