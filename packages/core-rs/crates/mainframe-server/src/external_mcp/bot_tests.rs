//! A bot's conversation takes nothing from an external client; reading it stays open.

use mainframe_db::shared_bots;

use super::test_support::{Server, request, until};
use serde_json::{Value, json};

impl Server {
    /// A chat that is the project coordinator's conversation.
    async fn bot_chat(&self) -> String {
        let (project, chat) = (self.project.clone(), self.chat.clone());
        let bound = self.ctx.core.db.call(move |db| {
            let bots = &db.project_bots;
            let coordinator = bots.directory(&project)?.bots.remove(0);
            bots.bind_conversation(&coordinator.id, &chat)
        });
        bound.await.unwrap()
    }

    /// A chat that is a member's conversation with a shared bot.
    async fn shared_bot_chat(&self) -> String {
        let chat = self.chat.clone();
        let bound = self.ctx.core.db.call(move |db| {
            db.connection().execute_batch(
                "INSERT INTO shared_bot_definitions
                     (bot_id, name, instructions, project_instructions, knowledge, updated_at)
                     VALUES ('b', 'Finch', '', '', '[]', '');
                 INSERT INTO shared_bot_sessions
                     (id, bot_id, membership_id, kind, created_at, updated_at)
                     VALUES ('s', 'b', 'm', 'direct', '', '');",
            )?;
            shared_bots::bind_chat(db.connection(), "s", &chat)?;
            Ok(chat)
        });
        bound.await.unwrap()
    }
}

fn assert_refused(tool: &str, result: &Value) {
    let error = &result["result"]["structuredContent"]["error"];
    assert_eq!(error["code"], "chat_not_sendable", "{tool}: {result}");
    let message = error["message"].as_str().unwrap();
    assert!(message.contains("bot’s conversation"), "{tool}: {message}");
}

#[tokio::test]
async fn no_control_tool_drives_a_private_or_shared_bots_conversation() {
    for shared in [false, true] {
        let s = Server::start_live().await;
        let token = s.answering_key("yolo").await;
        let chat = if shared {
            s.shared_bot_chat().await
        } else {
            s.bot_chat().await
        };
        let typed = s
            .ctx
            .chat
            .chat_manager
            .send_message(&chat, "Hi", None, None);
        typed.await.unwrap();
        until(|| s.live().sent().len() == 1).await;
        s.live()
            .sink(&chat)
            .on_permission(request("req_1", "Bash", json!({"command":"ls"})));

        for (tool, args) in [
            ("chat_send", json!({"chatId":chat,"text":"Run it"})),
            ("chat_interrupt", json!({"chatId":chat})),
            (
                "chat_configure",
                json!({"chatId":chat,"permissionMode":"yolo"}),
            ),
            (
                "chat_answer",
                json!({"chatId":chat,"requestId":"req_1","decision":"allow"}),
            ),
        ] {
            assert_refused(tool, &s.call(&token, tool, args).await);
        }
        assert_eq!(s.live().sent().len(), 1);
        assert!(s.live().answers().is_empty());
        assert!(s.live().turn_running(&chat));

        let read = s.call(&token, "chat_read", json!({"chatId":chat})).await;
        assert_eq!(read["result"]["isError"], false, "{read}");
        let seen = s.call(&token, "chat_wait", json!({"chatId":chat})).await;
        let prompt = &seen["result"]["structuredContent"]["pendingPrompt"];
        assert_eq!(prompt["requestId"], "req_1", "{seen}");
        assert_eq!(prompt["answerable"], false, "{seen}");
    }
}
