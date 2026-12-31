//! A bot asked from a session works where the session works, asks before it
//! changes anything, and what it asks shows in that session.

use super::*;
use mainframe_types::adapter::ControlRequest;
use mainframe_types::chat::NewChat;
use mainframe_types::settings::ExecutionMode;

/// A session that runs everything unasked, in its own worktree.
async fn in_worktree(bots: &Bots, worktree: &std::path::Path) -> String {
    let session = NewChat {
        permission_mode: Some("yolo".into()),
        ..new_chat(&bots.project)
    };
    let path = worktree.to_str().unwrap();
    let manager = &bots.client.ctx.chat.chat_manager;
    let made = manager.create_chat_with_defaults(session, Some(path), Some("retries"));
    made.await.unwrap().id
}

pub(super) fn wants_to_run(id: &str) -> ControlRequest {
    let request = json!({
        "requestId": id, "toolName": "Bash", "toolUseId": "t1",
        "input": { "command": "pnpm test" }, "suggestions": []
    });
    serde_json::from_value(request).unwrap()
}

#[tokio::test]
async fn a_bot_works_in_the_folder_of_the_session_and_gets_its_files_but_not_its_mode() {
    let bots = Bots::start("bots-beside").await;
    let worktree = tempfile::tempdir().unwrap();
    std::fs::write(worktree.path().join(".git"), "gitdir: elsewhere").unwrap();
    let (finch, session) = (
        bots.finch().await,
        in_worktree(&bots, worktree.path()).await,
    );
    let route = format!("POST {}/{finch}/consult", bots.base);
    let brief = json!({ "name": "brief.txt", "mediaType": "text/plain", "data": "bGF1bmNo" });
    let ask = json!({
        "homeChatId": session, "requestId": "r1", "question": "Can it ship?", "attachments": [brief]
    });
    let child = bots.client.data(&route, ask.clone()).await["chatId"].take();
    let child = child.as_str().unwrap();

    let chat = bots
        .client
        .data(&format!("GET /api/chats/{child}"), "")
        .await;
    assert_eq!(chat["worktreePath"], json!(worktree.path()));
    assert_eq!(chat["branchName"], "retries");
    assert_eq!(chat["permissionMode"], "default");
    let mode = bots.live.modes().into_iter().find(|(id, _)| id == child);
    assert_eq!(mode.unwrap().1, Some(ExecutionMode::Default));
    let [sent] = &bots.sent_to(child)[..] else {
        panic!("{:?}", bots.live.sent())
    };
    assert!(sent.contains("brief.txt"), "{sent}");

    let manager = &bots.client.ctx.chat.chat_manager;
    let path = worktree.path().to_str().unwrap();
    let users = manager.worktree_users(path).await.unwrap();
    let works = users.iter().find(|user| user.chat_id == child).unwrap();
    assert!(works.helper && !works.finished_helper, "it still answers");
    bots.live.end_turn(child, "success");
    let users = manager.worktree_users(path).await.unwrap();
    let done = users.iter().find(|user| user.chat_id == child).unwrap();
    assert!(done.finished_helper, "an answer never keeps the worktree");

    drop(worktree);
    let gone = json!({ "homeChatId": session, "requestId": "r2", "question": "And now?" });
    let (status, error) = bots.client.send(&route, gone).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let reason = "This session’s folder is gone, so a bot can’t work in it.";
    assert_eq!(error["error"], reason);
}

#[tokio::test]
async fn too_many_files_are_refused_before_the_bot_gets_a_chat() {
    let bots = Bots::start("bots-too-many-files").await;
    let (finch, session) = (bots.finch().await, bots.session().await);
    let before = bots.chat_count().await;
    let route = format!("POST {}/{finch}/consult", bots.base);
    let file = json!({ "name": "brief.txt", "mediaType": "text/plain", "data": "bGF1bmNo" });
    let ask = json!({
        "homeChatId": session, "requestId": "r1", "question": "Can it ship?",
        "attachments": vec![file; 11]
    });
    let (status, error) = bots.client.send(&route, ask).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(error["error"], "Between 1 and 10 attachments required");
    assert_eq!(bots.chat_count().await, before);
}

#[tokio::test]
async fn what_a_bot_asks_waits_in_the_session_that_asked_it() {
    let bots = Bots::start("bots-ask-back").await;
    let (finch, session) = (bots.finch().await, bots.session().await);
    let (_, asked) = bots.consult(&finch, &session, "r1", "Can it ship?").await;
    let child = asked["data"]["chatId"].as_str().unwrap();
    let ctx = &bots.client.ctx;
    let mut events = ctx.core.broadcast.subscribe();
    let mut told = || {
        let row = std::iter::from_fn(|| events.try_recv().ok())
            .map(|event| serde_json::to_value(event).unwrap())
            .filter(|event| event["type"] == "chat.updated" && event["chat"]["id"] == session)
            .last();
        row.expect("nobody was told")["chat"]["delegatedWaiting"].take()
    };

    bots.live.sink(child).on_permission(wants_to_run("perm-1"));
    assert_eq!(told(), json!(true));
    let below = format!("GET /api/chats?descendants={session}");
    let below = bots.client.data(&below, "").await;
    let ids: Vec<_> = below.as_array().unwrap().iter().map(|c| &c["id"]).collect();
    assert!(ids.contains(&&json!(child)), "the phone's page finds it");
    let push = crate::orchestration_deps::push::delegated_permission_push;
    let push = push(&ctx.core.db, child, "needs permission").await.unwrap();
    assert_eq!(push.open_chat_id, session);
    assert_eq!(
        push.body,
        r#""Finch consult" (asked in "Untitled session") needs permission"#
    );
    let (_, asked) = bots
        .consult(&finch, &bots.home().await, "r2", "And now?")
        .await;
    let of_coordinator = asked["data"]["chatId"].as_str().unwrap();
    let db = &ctx.core.db;
    let push =
        crate::orchestration_deps::push::delegated_permission_push(db, of_coordinator, "asks");
    assert_eq!(
        push.await.unwrap().body,
        r#""Finch consult" (asked in "mf-route-project-bots-ask-back / Coordinator") asks"#
    );

    let answer = serde_json::from_value(json!({
        "requestId": "perm-1", "toolUseId": "", "behavior": "allow"
    }));
    let manager = &ctx.chat.chat_manager;
    manager
        .respond_to_permission(child, answer.unwrap())
        .await
        .unwrap();
    assert_eq!(told(), json!(false));
}
