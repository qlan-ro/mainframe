//! Agents may not drive a bot's conversation over `/mcp`; the person may.

use super::*;

impl Bots {
    /// The credential of an ordinary session's agent, mid-turn.
    async fn agent(&self) -> String {
        let chat = new_chat(&self.project);
        let made = self.client.ctx.core.db.call(move |db| {
            let chat = db.chats.create(&chat)?;
            let working = ChatPatch {
                process_state: Some(Some(ProcessState::Working)),
                ..Default::default()
            };
            db.chats.update(&chat.id, &working)?;
            Ok(chat.id)
        });
        let chat = made.await.unwrap();
        let launch = self
            .client
            .ctx
            .chat
            .orchestration
            .issue_launch(&chat, "s")
            .await;
        launch.token.expose().to_string()
    }

    async fn drive(&self, token: &str, tool: &str, chat: &str) -> Value {
        let mut arguments = json!({ "chatId": chat });
        if tool == "chat_send" {
            arguments["message"] = json!("Run it anyway");
        }
        let params = json!({ "name": tool, "arguments": arguments });
        self.mcp(token, "tools/call", params).await
    }
}

#[tokio::test]
async fn no_agent_writes_into_or_interrupts_a_bots_conversation() {
    let bots = Bots::start("bot-agent-access").await;
    let (coordinator, finch) = (bots.coordinator().await, bots.finch().await);
    let (home, home_token) = bots.working(&coordinator).await;
    let direct = bots.open(&finch).await;
    let (status, asked) = bots.consult(&finch, &home, "r1", "Check the dates").await;
    assert_eq!(status, StatusCode::OK, "{asked}");
    let consult = asked["data"]["chatId"].as_str().unwrap().to_owned();
    let session = bots.session().await;
    let agent_token = bots.agent().await;

    for delegation in ["ask", "manual"] {
        if delegation == "manual" {
            assert_eq!(bots.delegate("ask", "manual").await.0, StatusCode::OK);
        }
        for (token, target) in [
            (&home_token, &direct),
            (&home_token, &consult),
            (&agent_token, &home),
            (&agent_token, &consult),
        ] {
            for tool in ["chat_send", "chat_interrupt"] {
                let answer = bots.drive(token, tool, target).await;
                refused(&answer, "handoff_propose");
            }
        }
    }
    assert_eq!(bots.sent_to(&direct).len(), 0);
    assert_eq!(bots.sent_to(&consult).len(), 1);
    assert!(bots.live.turn_running(&consult));

    let sent = bots.drive(&home_token, "chat_send", &session).await;
    assert_eq!(sent["structuredContent"]["delivery"], "started", "{sent}");
    let manager = &bots.client.ctx.chat.chat_manager;
    let typed = manager.send_message(&direct, "Hello Finch", None, None);
    typed.await.unwrap();
    assert_eq!(bots.sent_to(&direct).len(), 1);
}

#[tokio::test]
async fn an_assistant_shows_a_sessions_pictures_and_they_outlive_its_folder() {
    let bots = Bots::start("bot-result-show").await;
    let (home, token) = bots.working(&bots.coordinator().await).await;
    let session = bots.session().await;
    let folder = std::env::temp_dir().join("mf-route-project-bot-result-show");
    for name in ["before.png", "after.png"] {
        std::fs::write(folder.join(name), "GIF89a").unwrap();
    }

    let arguments = json!({ "kind": "change", "chatId": session, "before": "before.png", "after": "after.png" });
    let call = json!({ "name": "result_show", "arguments": arguments });
    let answer = bots.mcp(&token, "tools/call", call).await;
    std::fs::remove_dir_all(&folder).unwrap();

    let pictures = &answer["structuredContent"]["pictures"];
    assert_eq!(pictures["chatId"], home, "{answer}");
    let route = format!(
        "GET /api/chats/{home}/attachments/{}",
        pictures["after"].as_str().unwrap()
    );
    let picture = bots.client.data(&route, "").await;
    assert_eq!(picture["mediaType"], "image/gif", "{picture}");
}

#[tokio::test]
async fn only_an_assistant_in_its_own_conversation_shows_results() {
    let bots = Bots::start("bot-result-show-who").await;
    let (home, home_token) = bots.working(&bots.coordinator().await).await;
    let finch = bots.finch().await;
    let (_, direct_token) = bots.working(&finch).await;
    let (_, asked) = bots.consult(&finch, &home, "r1", "Check the dates").await;
    let consult = asked["data"]["chatId"].as_str().unwrap();
    let orchestration = &bots.client.ctx.chat.orchestration;
    let consult = orchestration.issue_launch(consult, "s").await;
    let chart = json!({ "kind": "chart", "title": "Test time",
        "points": [{ "label": "Mon", "value": 1 }, { "label": "Tue", "value": 2 }] });
    for (who, token, shows) in [
        ("the coordinator", home_token.as_str(), true),
        ("a specialist", &direct_token, false),
        ("a consult", consult.token.expose(), false),
        ("a session", &bots.agent().await, false),
    ] {
        let tools = bots.mcp(token, "tools/list", json!({})).await;
        let mut tools = tools["tools"].as_array().unwrap().iter();
        assert_eq!(tools.any(|t| t["name"] == "result_show"), shows, "{who}");
        let call = json!({ "name": "result_show", "arguments": chart });
        let answer = bots.mcp(token, "tools/call", call).await;
        if shows {
            assert_eq!(answer["structuredContent"]["shown"], "chart", "{answer}");
        } else {
            refused(&answer, "Only a coordinator or the personal assistant");
        }
    }
}
