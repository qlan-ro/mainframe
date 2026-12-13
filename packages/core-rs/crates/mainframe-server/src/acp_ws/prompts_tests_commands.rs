//! Slash commands named at the start of a prompt: the daemon runs its
//! built-ins and passes every other name to the agent as typed. Only the
//! text decides; prompt metadata never names a command.

use std::time::Duration;

use mainframe_services::commands::{find_mainframe_command, wrap_mainframe_command};
use mainframe_types::chat::ProcessState;

use super::tests::{Session, answered_with, keyed, prompt};

fn launch_config(input: Option<&str>) -> String {
    let template = find_mainframe_command("launch-config")
        .and_then(|command| command.prompt_template)
        .unwrap();
    let body = match input {
        Some(input) => format!("{template}\n\nThe user added:\n{input}"),
        None => template,
    };
    without_ids(&wrap_mainframe_command("launch-config", Some(&body)))
}

/// A wrapped command with its random `cmd_` ids blanked.
fn without_ids(text: &str) -> String {
    let mut parts = text.split("cmd_");
    let mut out = parts.next().unwrap_or_default().to_owned();
    for part in parts {
        out.push_str("cmd_");
        out.push_str(part.get(8..).unwrap_or(part));
    }
    out
}

fn agent_got(session: &Session) -> Vec<String> {
    session
        .agent_got()
        .iter()
        .map(|text| without_ids(text))
        .collect()
}

fn working(session: &Session) -> bool {
    let chat = session
        .ctx
        .chat
        .chat_manager
        .get_chat(&session.chat)
        .unwrap();
    chat.process_state == Some(Some(ProcessState::Working))
}

#[tokio::test]
async fn a_prompt_runs_the_built_in_its_first_word_names_and_nothing_else() {
    let cases = [
        ("the name alone", "/launch-config", launch_config(None)),
        (
            "the name and input",
            "/launch-config  only the api",
            launch_config(Some("only the api")),
        ),
        ("a longer name", "/launch-configx", "/launch-configx".into()),
        ("an unlisted name", "/deploy now", "/deploy now".into()),
        (
            "a name not at the start",
            "run /launch-config",
            "run /launch-config".into(),
        ),
    ];
    for (name, text, expected) in cases {
        let session = Session::new().await;
        let mut client = session.client();
        session.send(&client, prompt(1, &session.chat, text)).await;
        let reply = client.reply(1).await;
        let inserted = session.inserted(text).await;
        assert_eq!(
            inserted.len(),
            1,
            "{name}: the typed text is the user message"
        );
        assert_eq!(reply["result"], answered_with(&inserted[0]), "{name}");
        assert_eq!(agent_got(&session), [expected], "{name}");
    }
}

#[tokio::test]
async fn command_metadata_an_older_client_sends_changes_nothing() {
    let cases = [
        ("plain text", "hello", "hello".to_owned()),
        (
            "a built-in's text",
            "/launch-config only the api",
            launch_config(Some("only the api")),
        ),
    ];
    for (name, text, expected) in cases {
        let session = Session::new().await;
        let mut client = session.client();
        let mut request = prompt(1, &session.chat, text);
        request["params"]["_meta"] = serde_json::json!({ "_mainframe.dev": {
            "command": { "name": "launch-config", "source": "mainframe", "args": "all" }
        } });
        session.send(&client, request).await;
        assert!(client.reply(1).await.get("result").is_some(), "{name}");
        assert_eq!(agent_got(&session), [expected], "{name}");
    }
}

#[tokio::test]
async fn a_built_in_holds_the_foreground_until_its_turn_ends_and_runs_once_per_key() {
    let session = Session::new().await;
    let (mut phone, mut desktop) = (session.client(), session.client());
    let text = "/launch-config only the api";
    session
        .send(&phone, keyed(1, &session.chat, text, "k1"))
        .await;
    let first = phone.reply(1).await;
    assert!(working(&session), "the command's turn is running");
    session
        .send(&desktop, keyed(2, &session.chat, text, "k1"))
        .await;
    assert_eq!(desktop.reply(2).await["result"], first["result"]);

    session.finish_turn();
    let idle = async || !working(&session);
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(5),
        Duration::from_millis(5),
        idle,
    )
    .await
    .expect("the turn ends");
    session
        .send(&phone, keyed(3, &session.chat, text, "k1"))
        .await;
    assert_eq!(phone.reply(3).await["result"], first["result"]);
    assert_eq!(agent_got(&session), [launch_config(Some("only the api"))]);
    assert_eq!(session.inserted(text).await.len(), 1);
}
