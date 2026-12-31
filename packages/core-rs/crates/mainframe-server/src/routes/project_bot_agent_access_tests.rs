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
