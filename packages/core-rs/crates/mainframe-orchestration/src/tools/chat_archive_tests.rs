use mainframe_types::chat::ChatStatus;

use super::*;
use crate::input::golden::{fixture_keys, schema_properties};
use crate::test_support::{FakePort, chat_view, service_with};

/// `bot` mid-turn in `project`, beside sessions of two projects that several chats started.
fn world(bot: BotKind, project: &str) -> (Arc<OrchestrationService>, CallCtx, FakePort) {
    let port = FakePort::new();
    let caller = ChatView {
        project_id: project.into(),
        working: true,
        ..chat_view("bot")
    };
    port.put(caller);
    port.lock().bots.insert("bot".into(), bot);
    for (id, project, creator) in [
        ("mine", "p", "bot"),
        ("below", "p", "mine"),
        ("elsewhere", "other", "bot"),
        ("earlier", "p", "former-coordinator"),
        ("foreign", "other", "someone"),
    ] {
        port.put(ChatView {
            project_id: project.into(),
            created_by_chat_id: Some(creator.into()),
            ..chat_view(id)
        });
    }
    let (svc, ctx) = service_with(port.clone(), "bot");
    (svc, ctx, port)
}

const SESSIONS: [&str; 5] = ["mine", "below", "elsewhere", "earlier", "foreign"];

#[test]
fn schema_matches_the_input_struct() {
    let accept = json!({ "chatIds": ["a", "b"] });
    assert_eq!(
        schema_properties(&definition().input_schema),
        fixture_keys(&accept)
    );
    assert!(parse_args::<Input>(accept).is_ok());
    for bad in [json!([]), json!(["a b"]), json!(vec!["a"; 11])] {
        assert!(parse_args::<Input>(json!({ "chatIds": bad })).is_err());
    }
}

#[tokio::test]
async fn each_bot_archives_only_the_sessions_in_its_care() {
    let cases: [(BotKind, &str, &[&str]); 3] = [
        (
            BotKind::Assistant,
            "p",
            &["mine", "below", "elsewhere", "earlier"],
        ),
        (BotKind::Assistant, NO_PROJECT_ID, &SESSIONS),
        (BotKind::Private, "p", &["mine", "below", "elsewhere"]),
    ];
    for (bot, project, expected) in cases {
        let (svc, ctx, port) = world(bot, project);
        let out = run(&svc, &ctx, json!({ "chatIds": SESSIONS }))
            .await
            .unwrap();

        let archived = |id: &&str| port.lock().chats[*id].status == ChatStatus::Archived;
        let gone: Vec<&str> = SESSIONS.into_iter().filter(archived).collect();
        assert_eq!(gone, expected, "{bot:?} in {project}");
        let kept = out["kept"].as_array().unwrap().len();
        assert_eq!(kept, SESSIONS.len() - expected.len(), "{out}");
    }
}

#[tokio::test]
async fn a_session_that_stays_says_why_and_holds_up_no_other() {
    let (svc, ctx, port) = world(BotKind::Assistant, "p");
    let why = "The user pinned this session.";
    port.lock().kept.insert("earlier".into(), why.into());

    let args = json!({ "chatIds": ["earlier", "mine", "mine", "ghost"] });
    let out = run(&svc, &ctx, args).await.unwrap();

    assert_eq!(out["archived"], json!(["mine"]));
    let kept = json!([
        { "chatId": "earlier", "reason": why },
        { "chatId": "ghost", "reason": "No chat ghost." }
    ]);
    assert_eq!(out["kept"], kept);
}

#[tokio::test]
async fn only_a_bot_is_offered_the_tool() {
    use crate::computer_access::ComputerTools;
    use crate::tools::{Tool, list};

    let offered = |bot| {
        let tools = list(false, bot, ComputerTools::None);
        tools.iter().any(|tool| tool["name"] == "chat_archive")
    };
    assert!(offered(Some(BotKind::Assistant)) && offered(Some(BotKind::Private)));
    assert!(!offered(None) && !offered(Some(BotKind::Shared)));

    let (svc, ctx, port) = world(BotKind::Private, "p");
    port.lock().bots.clear();
    assert!(svc.refuse_unoffered(&ctx, Tool::ChatArchive).await.is_err());
}
