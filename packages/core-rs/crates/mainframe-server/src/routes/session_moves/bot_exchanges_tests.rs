//! What a chat asked the project's bots goes along as text, at its place, and
//! an answer that can't is named in the review.
use super::*;
use crate::chat_test_support::StubHistory;
use mainframe_db::ConsultQuestion;
use mainframe_types::chat::{ChatMessage, NewChat};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::project_bots::NewProjectBot;
use std::sync::Arc;

pub(super) fn said(id: &str, role: &str, text: &str) -> ChatMessage {
    serde_json::from_value(json!({"id":id,"chatId":"c","type":role,
        "content":[{"type":"text","text":text}],"timestamp":"now"}))
    .unwrap()
}

/// Gives every chat of `adapter` this history.
pub(super) fn history(client: &RouteClient, adapter: &str, messages: Vec<ChatMessage>) {
    let pages = Arc::new(StubHistory::new(vec![messages]));
    let stub = StubAdapter::with_history(adapter, pages);
    client.ctx.core.adapter_registry.register(stub);
}

pub(in crate::routes::session_moves) struct Asked {
    question: &'static str,
    under: Option<&'static str>,
    /// Its history is the consult's.
    adapter: &'static str,
    deleted: bool,
}

pub(super) fn ask(
    question: &'static str,
    under: Option<&'static str>,
    adapter: &'static str,
) -> Asked {
    Asked {
        question,
        under,
        adapter,
        deleted: false,
    }
}

/// A question whose answer was deleted since.
pub(in crate::routes::session_moves) fn deleted(
    question: &'static str,
    under: Option<&'static str>,
) -> Asked {
    Asked {
        deleted: true,
        ..ask(question, under, "answered")
    }
}

/// Records what `home` asked Finch, as the consult route does.
pub(in crate::routes::session_moves) async fn record(
    client: &RouteClient,
    home: &str,
    asked: Vec<Asked>,
) {
    let home = home.to_owned();
    let store = move |db: &mainframe_db::DatabaseManager| {
        let native = ChatPatch {
            vendor_session_id: Some("native".into()),
            ..Default::default()
        };
        db.chats.update(&home, &native)?;
        let project_id = db.chats.get(&home)?.unwrap().project_id;
        let finch = NewProjectBot {
            name: "Finch".into(),
            adapter_id: "claude".into(),
            ..Default::default()
        };
        db.project_bots.create(&project_id, &finch)?;
        let bots = db.project_bots.directory(&project_id)?.bots;
        let finch = &bots.iter().find(|bot| bot.name == "Finch").unwrap().id;
        for asked in asked {
            let chat = db.chats.create(&NewChat {
                project_id: project_id.clone(),
                adapter_id: asked.adapter.into(),
                ..Default::default()
            })?;
            db.chats.update(&chat.id, &native)?;
            let consult = ConsultQuestion {
                home: &home,
                message_id: asked.under,
                question: asked.question,
                draft: None,
            };
            let request = asked.question;
            db.project_bots.reserve_consult(finch, request, &consult)?;
            db.project_bots.bind_consult(finch, request, &chat.id)?;
            db.project_bots.accept_consult(&chat.id)?;
            if asked.deleted {
                db.chats.mark_deleted(&chat.id)?;
            }
        }
        Ok(())
    };
    client.ctx.core.db.call(store).await.unwrap();
}

fn conversation() -> Vec<ChatMessage> {
    vec![
        said("q1", "user", "Start"),
        said("a1", "assistant", "Started"),
        said("q2", "user", "And now?"),
        said("a2", "assistant", "Done"),
    ]
}

/// The pair's source after a restart, once `asked` was recorded.
pub(super) async fn source(pair: &Pair, asked: Vec<Asked>) -> RouteClient {
    record(&pair.source, &pair.id, asked).await;
    let (source, _) = worker(&pair.mac).await;
    history(&source, "claude", conversation());
    let answered = vec![
        said("1", "user", "Is the grid right?"),
        said("2", "assistant", "Checking."),
        said("3", "assistant", "Use 12 columns."),
        said("4", "user", "Between us, why?"),
        said("5", "assistant", "It is wider."),
    ];
    history(&source, "answered", answered);
    history(&source, "silent", vec![said("1", "user", "Which font?")]);
    source
}

fn texts(rows: &Value) -> Vec<(&str, &str)> {
    let rows = rows.as_array().unwrap().iter();
    rows.map(|row| (row["role"].as_str().unwrap(), row["text"].as_str().unwrap()))
        .collect()
}

const ANSWER: &str = "Finch (project bot) answered:\n\nChecking.\n\nUse 12 columns.";

#[tokio::test]
async fn bot_exchanges_move_as_text_and_reach_the_other_workers_agent() {
    let pair = Pair::start().await;
    let asked = vec![
        ask("Under the first reply?", Some("a1"), "answered"),
        ask("Under the second prompt?", Some("q2"), "answered"),
        ask("Before anything?", None, "answered"),
        ask("Under a message that is gone?", Some("old"), "answered"),
    ];
    let source = source(&pair, asked).await;
    let read = source
        .data(&format!("GET {}/conversation", pair.origin), "")
        .await;
    assert_eq!(
        texts(&read["rows"]),
        [
            ("user", "@Finch Before anything?"),
            ("assistant", ANSWER),
            ("user", "Start"),
            ("assistant", "Started"),
            ("user", "@Finch Under the first reply?"),
            ("assistant", ANSWER),
            ("user", "And now?"),
            ("assistant", "Done"),
            ("user", "@Finch Under the second prompt?"),
            ("assistant", ANSWER),
            ("user", "@Finch Under a message that is gone?"),
            ("assistant", ANSWER),
        ]
    );
    let review = format!("POST {}/review", pair.origin);
    let review = source.data(&review, &pair.check["advert"]).await;
    assert_eq!(review["losses"], json!([]));
    assert_eq!(review["updatedAt"], read["updatedAt"]);

    let live = StubAdapter::live("claude");
    pair.dest.ctx.core.adapter_registry.register(live.clone());
    let mut staged = pair.staged.clone();
    staged["rows"] = read["rows"].clone();
    staged["nextStep"] = json!("Carry on");
    let stage = format!("POST {}/stage", pair.target);
    pair.send_files().await;
    let receipt = pair.dest.data(&stage, staged).await;
    let activate = format!("POST {}/activate", pair.target);
    pair.dest.data(&activate, &receipt).await;
    let [(_, sent)] = live.live.as_ref().unwrap().sent().try_into().unwrap();
    let order = [
        "@Finch Before anything?",
        "@Finch Under the first reply?",
        "Use 12 columns.",
        "And now?",
        "Carry on",
    ];
    let mut rest = sent.as_str();
    for part in order {
        rest = rest
            .split_once(part)
            .unwrap_or_else(|| panic!("{part}: {sent}"))
            .1;
    }
    assert!(!sent.contains("Between us"), "{sent}");
}

#[tokio::test]
async fn an_answer_that_cannot_move_is_named_in_the_review_and_in_its_place() {
    let pair = Pair::start().await;
    let gone = deleted("Is it live?", Some("a2"));
    let asked = vec![ask("Which font?", Some("a1"), "silent"), gone];
    let source = source(&pair, asked).await;
    let review = format!("POST {}/review", pair.origin);
    let review = source.data(&review, &pair.check["advert"]).await;
    assert_eq!(
        review["losses"],
        json!([
            {"kind":"botAnswer","bot":"Finch","question":"Which font?","reason":"unfinished"},
            {"kind":"botAnswer","bot":"Finch","question":"Is it live?","reason":"unavailable"}
        ])
    );
    let read = source
        .data(&format!("GET {}/conversation", pair.origin), "")
        .await;
    let rows = texts(&read["rows"]);
    assert_eq!(rows[2], ("user", "@Finch Which font?"));
    assert!(rows[3].1.contains("had not finished answering"));
    assert_eq!(rows[6], ("user", "@Finch Is it live?"));
    assert!(rows[7].1.contains("no longer available"));
}

fn said_at(id: &str, role: &str, timestamp: &str) -> ChatMessage {
    let message = said(id, role, id);
    ChatMessage {
        timestamp: timestamp.into(),
        ..message
    }
}

#[tokio::test]
async fn copied_messages_keep_the_time_they_were_said() {
    let pair = Pair::start().await;
    let source = source(&pair, vec![ask("Is it live?", Some("a1"), "answered")]).await;
    let (start, end) = ("2026-09-25T08:00:00.000Z", "2026-09-25T08:01:30.000Z");
    let answered = "2026-09-25T09:00:00.000Z";
    let talk = vec![
        said_at("q1", "user", start),
        said_at("a1", "assistant", end),
    ];
    history(&source, "claude", talk);
    let reply = vec![
        said_at("1", "user", answered),
        said_at("2", "assistant", answered),
    ];
    history(&source, "answered", reply);
    let conversation = format!("GET {}/conversation", pair.origin);
    let mut staged = pair.staged.clone();
    staged["rows"] = source.data(&conversation, "").await["rows"].clone();
    pair.send_files().await;
    let stage = format!("POST {}/stage", pair.target);
    let receipt = pair.dest.data(&stage, staged).await;
    let activate = format!("POST {}/activate", pair.target);
    let chat = pair.dest.data(&activate, receipt).await;
    let messages = format!("GET /api/chats/{}/messages", chat["id"].as_str().unwrap());
    let messages = pair.dest.data(&messages, "").await;
    let times: Vec<&str> = messages["messages"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|m| m["type"] != "system")
        .map(|m| m["timestamp"].as_str().unwrap())
        .collect();
    let [first, second, asked, reply] = times[..] else {
        panic!("{messages}")
    };
    assert_eq!([first, second, reply], [start, end, answered]);
    assert!(asked > answered, "a question keeps the time it was asked");
}
