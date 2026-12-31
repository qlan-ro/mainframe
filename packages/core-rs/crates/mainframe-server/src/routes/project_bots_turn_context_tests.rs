//! A desktop prompt's private context reaches the bot's provider for one turn
//! only: never the transcript or the stored settings. A consult reads the
//! project's rules and a file the member referenced, and no memory.

use mainframe_chat::chat_manager::{PromptRoute, PromptSubmission};
use mainframe_types::content::LeafContent;
use mainframe_types::file_reference::FileReference;
use mainframe_types::turn_context::TurnContext;
use serde_json::{Value, json};

use super::Bots;

pub(super) fn submission(text: &str, context: Option<TurnContext>) -> PromptSubmission {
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
        read_only: false,
    }
}

fn context() -> TurnContext {
    TurnContext {
        global_memory: Some("Prefers metric units.".into()),
        project_memory: Some("Northwind launches in May.".into()),
        project_knowledge: Some(vec!["Use navy for launch buttons.".into()]),
        project_instructions: Some("Use American English.".into()),
        ..TurnContext::default()
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn private_context_reaches_one_provider_turn_and_nothing_else() {
    let bots = Bots::start("bots-turn-context").await;
    let route = format!("PUT {}/instructions", bots.base);
    let body = json!({ "revision": 0, "projectInstructions": "Use British English.", "myInstructions": "Be brief." });
    bots.client.data(&route, &body).await;
    let coordinator = bots.directory().await["bots"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let home = bots.open(&coordinator).await;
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

    let shown = serde_json::to_string(&*manager.get_messages(&home).await).unwrap();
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
async fn a_consult_reads_the_projects_current_rules_and_never_a_memory() {
    let bots = Bots::start("bots-turn-context-consult").await;
    let route = format!("PUT {}/instructions", bots.base);
    let old = json!({ "revision": 0, "projectInstructions": "Use British English.", "myInstructions": "" });
    bots.client.data(&route, &old).await;
    let (finch, home) = (bots.finch().await, bots.home().await);
    let ask = |(field, value): (&str, Value)| {
        let mut body = json!({ "homeChatId": home, "requestId": "r1", "question": "Is the grid right?",
            "projectInstructions": "Use American English." });
        body[field] = value;
        body
    };
    let route = format!("POST {}/{finch}/consult", bots.base);
    for (refused, reason) in [
        (("globalMemory", json!("Metric")), "Invalid request body"),
        (
            ("projectKnowledge", json!(["a".repeat(32 * 1024)])),
            "too long",
        ),
    ] {
        let (status, error) = bots.client.send(&route, ask(refused)).await;
        assert!(status.is_client_error(), "{reason}: {error}");
        assert!(error.to_string().contains(reason), "{reason}: {error}");
    }
    let known = ("projectKnowledge", json!(["Use navy."]));
    let asked = bots.client.data(&route, ask(known)).await;
    let chat = asked["chatId"].as_str().unwrap().to_owned();
    let [sent] = bots.sent_to(&chat).try_into().unwrap();
    assert!(
        sent.contains("Use American English.") && sent.contains("- Use navy."),
        "{sent}"
    );
    assert!(!sent.contains("British"), "{sent}");
    let manager = &bots.client.ctx.chat.chat_manager;

    bots.live.end_turn(&chat, "success");
    let turn = submission("And the colours?", Some(context()));
    manager.submit_prompt(&chat, turn).await.unwrap();
    let sent = bots.sent_to(&chat).pop().unwrap();
    assert!(sent.ends_with("\n\nAnd the colours?"), "{sent}");
    assert!(
        sent.contains("Bot instructions:\nReview designs.")
            && sent.contains("Use American English.")
            && sent.contains("- Use navy for launch buttons."),
        "{sent}"
    );
    assert!(
        !sent.contains("mainframe-private-context")
            && !sent.contains("metric")
            && !sent.contains("Northwind"),
        "{sent}"
    );
}

fn brief() -> FileReference {
    FileReference {
        name: "brief.md".into(),
        text: "Lauch on 20 January.".into(),
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_referenced_file_reaches_one_turn_and_never_the_transcript() {
    let bots = Bots::start("bots-file-reference").await;
    let home = bots.home().await;
    let manager = &bots.client.ctx.chat.chat_manager;
    let context = TurnContext {
        file_reference: Some(brief()),
        ..TurnContext::default()
    };

    let turn = submission("Where is the typo?", Some(context));
    manager.submit_prompt(&home, turn).await.unwrap();
    let sent = bots.sent_to(&home).pop().unwrap();
    assert!(
        sent.contains("<mainframe-private-reference>")
            && sent.contains("File: brief.md\n\nLauch on 20 January.")
            && sent.ends_with("</mainframe-private-reference>\n\nWhere is the typo?"),
        "{sent}"
    );
    let shown = serde_json::to_string(&*manager.get_messages(&home).await).unwrap();
    assert!(
        !shown.contains("Lauch") && shown.contains("Where is the typo?"),
        "{shown}"
    );

    bots.live.end_turn(&home, "success");
    let next = submission("Make a PDF of every brochure", None);
    manager.submit_prompt(&home, next).await.unwrap();
    let next = bots.sent_to(&home).pop().unwrap();
    assert!(
        !next.contains("Lauch") && !next.contains("brief.md"),
        "{next}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_private_consult_sends_only_the_selected_file_with_its_question() {
    let bots = Bots::start("bots-file-reference-consult").await;
    let (finch, home) = (bots.finch().await, bots.home().await);
    let route = format!("POST {}/{finch}/consult", bots.base);
    let ask = |request: &str, name: &str| {
        json!({ "homeChatId": home, "requestId": request, "question": "Review it",
            "fileReference": { "name": name, "text": "Lauch on 20 January." } })
    };

    let (status, refused) = bots.client.send(&route, ask("r0", "Mac/brief.md")).await;
    assert_eq!(status, 400, "{refused}");
    let (status, asked) = bots.client.send(&route, ask("r1", "brief.md")).await;
    assert_eq!(status, 200, "{asked}");
    let chat = asked["data"]["chatId"].as_str().unwrap().to_owned();
    let sent = bots.sent_to(&chat).pop().unwrap();
    assert!(
        sent.contains("File: brief.md\n\nLauch on 20 January."),
        "{sent}"
    );
    assert!(sent.trim_end().ends_with("Review it"), "{sent}");
    let manager = &bots.client.ctx.chat.chat_manager;
    let shown = serde_json::to_string(&*manager.get_messages(&chat).await).unwrap();
    assert!(!shown.contains("Lauch"), "{shown}");
    let listed = format!("GET {}/consults?homeChatId={home}", bots.base);
    let consults = serde_json::to_string(&bots.client.data(&listed, "").await).unwrap();
    assert!(!consults.contains("Lauch"), "{consults}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn team_instructions_replace_the_local_ones_on_every_turn_of_the_owners_bots() {
    let bots = Bots::start("bots-team-instructions").await;
    let route = format!("PUT {}/instructions", bots.base);
    let local = json!({ "revision": 0, "projectInstructions": "Old local rule.", "myInstructions": "Be brief." });
    bots.client.data(&route, &local).await;
    let (finch, home) = (bots.finch().await, bots.home().await);
    let manager = &bots.client.ctx.chat.chat_manager;

    let ask = format!("POST {}/{finch}/consult", bots.base);
    for (request, team, reads) in [
        ("local", None, "Old local rule."),
        ("team", Some("Team rule."), "Team rule."),
        ("none", Some(""), "Bot instructions:"),
    ] {
        let body = json!({ "homeChatId": home, "requestId": request, "question": "Check it",
            "projectInstructions": team });
        let chat = bots.client.data(&ask, body).await["chatId"].take();
        let sent = bots.sent_to(chat.as_str().unwrap()).pop().unwrap();
        assert!(sent.contains(reads), "{request}: {sent}");
        assert_eq!(sent.contains("Old local rule."), team.is_none(), "{sent}");
        assert!(!sent.contains("Be brief."), "{request}: {sent}");
    }

    let unsaved = TurnContext {
        project_instructions: Some(String::new()),
        ..TurnContext::default()
    };
    let turn = submission("Plan the week", Some(unsaved));
    manager.submit_prompt(&home, turn).await.unwrap();
    let sent = bots.sent_to(&home).pop().unwrap();
    assert!(sent.contains("My instructions:\nBe brief."), "{sent}");
    assert!(!sent.contains("Old local rule."), "{sent}");
    let long = json!({ "homeChatId": home, "requestId": "long", "question": "Check it",
        "projectInstructions": "x".repeat(20_001) });
    assert_eq!(bots.client.send(&ask, long).await.0, 400);
}
