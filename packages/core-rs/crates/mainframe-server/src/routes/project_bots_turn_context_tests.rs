//! A desktop prompt's private context reaches the bot's provider for one turn
//! only: never the transcript, the stored settings or a consult.

use mainframe_chat::chat_manager::{PromptRoute, PromptSubmission};
use mainframe_types::content::LeafContent;
use mainframe_types::turn_context::TurnContext;
use serde_json::json;

use super::Bots;

fn submission(text: &str, context: Option<TurnContext>) -> PromptSubmission {
    PromptSubmission {
        text: text.to_owned(),
        content: vec![LeafContent::Text {
            text: text.to_owned(),
            parent_tool_use_id: None,
        }],
        attachment_ids: None,
        invocation: None,
        route: PromptRoute::Hold,
        message_id: None,
        turn_context: context,
    }
}

fn context() -> TurnContext {
    TurnContext {
        global_memory: Some("Prefers metric units.".into()),
        project_memory: Some("Northwind launches in May.".into()),
        project_knowledge: Some(vec!["Use navy for launch buttons.".into()]),
        project_instructions: Some("Use American English.".into()),
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn private_context_reaches_one_provider_turn_and_nothing_else() {
    let bots = Bots::start("bots-turn-context").await;
    let route = format!("PUT {}/instructions", bots.base);
    let body = json!({ "revision": 0, "projectInstructions": "Use British English.", "myInstructions": "Be brief." });
    bots.client.data(&route, &body).await;
    let atlas = bots.directory().await["bots"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let home = bots.open(&atlas).await;
    let manager = &bots.client.ctx.chat.chat_manager;

    let turn = submission("Plan the week", Some(context()));
    manager.submit_prompt(&home, turn).await.unwrap();
    let [sent] = bots.sent_to(&home).try_into().unwrap();
    for part in [
        "Project instructions:\nUse American English.",
        "My instructions:\nBe brief.",
        "</mainframe-bot-instructions>\n\n<mainframe-private-context>",
        "Project knowledge:\n- Use navy for launch buttons.",
        "Global memory:\nPrefers metric units.",
    ] {
        assert!(sent.contains(part), "{part}: {sent}");
    }
    assert!(!sent.contains("British"), "{sent}");
    assert!(
        sent.ends_with("</mainframe-private-context>\n\nPlan the week"),
        "{sent}"
    );

    let shown = serde_json::to_string(&manager.get_messages(&home).await).unwrap();
    for private in ["metric", "navy", "Northwind", "American"] {
        assert!(!shown.contains(private), "{private}: {shown}");
    }
    let directory = bots.directory().await;
    assert_eq!(
        (&directory["revision"], &directory["projectInstructions"]),
        (&json!(1), &json!("Use British English."))
    );

    bots.live.end_turn(&home, "success");
    manager
        .submit_prompt(&home, submission("Next", None))
        .await
        .unwrap();
    let next = bots.sent_to(&home).pop().unwrap();
    assert!(next.ends_with("\n\nNext"), "{next}");
    assert!(
        next.contains("Use British English.") && !next.contains("metric"),
        "{next}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_consult_never_takes_private_context() {
    let bots = Bots::start("bots-turn-context-consult").await;
    let finch = bots.finch().await;
    let (_, asked) = bots
        .consult(&finch, &bots.home().await, "r1", "Is the grid right?")
        .await;
    let chat = asked["data"]["chatId"].as_str().unwrap().to_owned();
    let manager = &bots.client.ctx.chat.chat_manager;

    bots.live.end_turn(&chat, "success");
    let turn = submission("And the colours?", Some(context()));
    manager.submit_prompt(&chat, turn).await.unwrap();
    let sent = bots.sent_to(&chat).pop().unwrap();
    assert!(sent.ends_with("\n\nAnd the colours?"), "{sent}");
    assert!(
        sent.contains("Bot instructions:\nReview designs."),
        "{sent}"
    );
    assert!(
        !sent.contains("mainframe-private-context") && !sent.contains("metric"),
        "{sent}"
    );
}
