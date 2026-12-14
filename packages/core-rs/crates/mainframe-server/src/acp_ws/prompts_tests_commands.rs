//! Slash commands named at the start of a prompt: the daemon runs its
//! built-ins and passes every other name to the agent as typed. Only the
//! text decides, also for a queued prompt's edit; prompt metadata never
//! names a command, and a built-in never joins a running turn.

use std::time::Duration;

use mainframe_services::commands::{find_mainframe_command, wrap_mainframe_command};
use mainframe_types::acp::prompt::PROMPT_REFUSED;
use mainframe_types::chat::ProcessState;
use reqwest::StatusCode;
use serde_json::json;

use super::tests::{Session, answered_with, keyed, prompt};
use crate::routes::route_test_support::RouteClient;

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

fn delivered(id: i64, session: &str, text: &str, delivery: &str) -> serde_json::Value {
    let mut request = prompt(id, session, text);
    request["params"]["_meta"] = json!({ "_mainframe.dev": { "delivery": delivery } });
    request
}

/// `steer_only` refuses a built-in, with or without a running turn, as one
/// the agent certainly never got, so a client can queue it instead. `steer`
/// holds it for a turn of its own.
#[tokio::test]
async fn a_built_in_is_refused_under_steer_only_and_held_under_steer() {
    let text = "/launch-config only the api";
    for working in [false, true] {
        let session = Session::new().await;
        let mut client = session.client();
        if working {
            session.busy().await;
        }
        let refusal = delivered(1, &session.chat, text, "steer_only");
        session.send(&client, refusal).await;
        let error = client.reply(1).await["error"].clone();
        assert_eq!(error["code"], json!(PROMPT_REFUSED), "running: {working}");
        let never = &error["data"]["_mainframe.dev"]["neverDelivered"];
        assert_eq!(never, &json!(true), "running: {working}");
        assert!(
            session.inserted(text).await.is_empty(),
            "running: {working}"
        );
        let work: &[&str] = if working { &["work"] } else { &[] };
        assert_eq!(agent_got(&session), work, "running: {working}");
        assert!(session.live.steered().is_empty(), "running: {working}");
    }

    let session = Session::new().await;
    let mut client = session.client();
    session.busy().await;
    session
        .send(&client, delivered(1, &session.chat, text, "steer"))
        .await;
    session.wait_until_queued(1).await;
    session.finish_turn();
    let reply = client.reply(1).await;
    assert_eq!(
        reply["result"],
        answered_with(&session.inserted(text).await[0])
    );
    let built_in = launch_config(Some("only the api"));
    assert_eq!(agent_got(&session), ["work".to_owned(), built_in]);
    assert!(session.live.steered().is_empty());
}

/// A queued prompt edited over REST runs what its new text names, as a new
/// prompt of that text would, and never what its old text named.
#[tokio::test]
async fn a_queue_edit_runs_what_its_new_text_names() {
    let api = "/launch-config api";
    let rows = [
        (api, "/launch-config web", Some(launch_config(Some("web")))),
        (api, "look around", None),
        ("look around", "/launch-config", Some(launch_config(None))),
        (api, "/launch-configx now", None),
    ];
    for (text, edited, built_in) in rows {
        let session = Session::new().await;
        let mut client = session.client();
        session.busy().await;
        session.send(&client, prompt(1, &session.chat, text)).await;
        session.wait_until_queued(1).await;
        let manager = &session.ctx.chat.chat_manager;
        let held = manager.get_queued_for_chat(&session.chat).remove(0);
        let rest = RouteClient::start(session.ctx.clone()).await;
        let (chat, id) = (&session.chat, &held.message_id);
        let route = format!("PATCH /api/chats/{chat}/queue/{id}");
        let (status, _) = rest.send(&route, json!({ "content": edited })).await;
        assert_eq!(status, StatusCode::OK, "{edited}");

        session.finish_turn();
        let reply = client.reply(1).await;
        assert_eq!(reply["result"], answered_with(id), "{edited}");
        let expected = built_in.unwrap_or_else(|| edited.to_owned());
        assert_eq!(
            agent_got(&session),
            ["work".to_owned(), expected],
            "{edited}"
        );
    }
}
