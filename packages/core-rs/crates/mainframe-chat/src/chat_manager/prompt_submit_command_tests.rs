//! Prompts that run a built-in or select a skill: a held one keeps its typed
//! blocks, none joins a running turn, and an edit runs what its new text
//! names, never what the old text did.

use super::tests::{busy, codex, held, phase, prompt, settle};
use super::*;
use crate::chat_manager::idle_compaction_tests::fixture;
use crate::chat_manager::idle_test_session::IdleTestSession;
use crate::chat_manager::maintenance_queue::wait_tests::finish_turn;
use crate::test_support::FakeDeps;
use mainframe_types::skill::SkillInvocation;

fn launch_config_with_link() -> PromptSubmission {
    let leaf = |value| serde_json::from_value::<LeafContent>(value).unwrap();
    let content = vec![
        leaf(serde_json::json!({"type": "text", "text": "/launch-config for"})),
        leaf(
            serde_json::json!({"type": "resource_link", "uri": "file:///w/api.md", "name": "api.md"}),
        ),
    ];
    PromptSubmission {
        text: "/launch-config for [api.md](file:///w/api.md)".into(),
        content,
        attachment_ids: None,
        invocation: Some(Invocation::Builtin(CommandMeta {
            name: "launch-config".into(),
            args: Some("for [api.md](file:///w/api.md)".into()),
        })),
        route: PromptRoute::Hold,
        message_id: Some("m1".into()),
        turn_context: None,
        read_only: false,
    }
}

/// What `text` names in these tests: `/launch-config` is the built-in, and
/// any other `/name` a skill.
fn named(text: &str) -> Option<Invocation> {
    let command = text.strip_prefix('/')?;
    let (name, input) = match command.split_once(' ') {
        Some((name, input)) => (name, Some(input.to_owned())),
        None => (command, None),
    };
    let path = format!("/w/.agents/skills/{name}/SKILL.md");
    Some(match name {
        "launch-config" => Invocation::Builtin(CommandMeta {
            name: name.into(),
            args: input,
        }),
        _ => Invocation::Skill(SkillInvocation {
            name: name.into(),
            path,
        }),
    })
}

/// `text` as message `id`, running what it names.
fn running(text: &str, id: &str) -> PromptSubmission {
    PromptSubmission {
        invocation: named(text),
        ..prompt(text, PromptRoute::Hold, Some(id))
    }
}

/// Holds `submission` behind the running turn.
async fn hold(manager: &ChatManager, submission: PromptSubmission) -> (String, PromptWatch) {
    held(manager.submit_prompt("c", submission).await.unwrap())
}

/// The input a sent built-in carries; `None` when it carries none.
fn built_in_input(read: &str) -> Option<&str> {
    let built_in = "<mainframe-command name=\"launch-config\"";
    assert!(read.contains(built_in), "{read}");
    let (_, added) = read.split_once("The user added:\n")?;
    added.lines().next()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_held_built_in_keeps_its_typed_link_and_its_turn_sends_the_built_in() {
    let submission = launch_config_with_link();
    let typed: Vec<MessageContent> = (submission.content.iter().cloned())
        .map(MessageContent::Leaf)
        .collect();
    let (manager, session) = busy(IdleTestSession::new()).await;
    let (id, watch) = held(manager.submit_prompt("c", submission).await.unwrap());
    let rows = manager.shared.deps.idle_queue_list("c").unwrap();
    assert_eq!(rows[0].message.content, typed, "the queued row");

    finish_turn(&session, false);
    assert_eq!(settle(watch).await, PromptPhase::Inserted);
    let messages = manager.shared.messages.lock_recover().get("c").cloned();
    let shown = messages.unwrap().into_iter().find(|m| m.id == id).unwrap();
    assert_eq!(shown.content, typed, "the message");
    let (read, uuid) = session.sent.lock_recover()[1].clone();
    assert_eq!(uuid.as_deref(), Some("m1"));
    let input = built_in_input(&read);
    assert_eq!(input, Some("for [api.md](file:///w/api.md)"));
}

/// `SteerOnly` refuses a built-in or a skill selection, with or without a
/// running turn, before anything is stored or sent. `Steer` holds one for
/// a turn of its own.
#[tokio::test(flavor = "multi_thread")]
async fn a_built_in_or_skill_never_joins_a_running_turn() {
    for text in ["/launch-config now", "/review the diff"] {
        for working in [false, true] {
            let case = format!("{text}, turn running: {working}");
            let (manager, session) = if working {
                busy(codex()).await
            } else {
                let (manager, _, session) = fixture(codex()).await;
                (manager, session)
            };
            let mut steer_only = running(text, "m2");
            steer_only.route = PromptRoute::SteerOnly;
            let refused = manager.submit_prompt("c", steer_only).await.err();
            let never_delivered = refused.as_ref().map(SendError::never_delivered);
            assert!(
                matches!(refused, Some(SendError::CommandNotSteerable)),
                "{case}"
            );
            assert_eq!(never_delivered, Some(true), "{case}");
            assert_eq!(phase(&manager, "m2"), None, "{case}: nothing stored");
            let sent = session.sent.lock_recover().len();
            assert_eq!(sent, usize::from(working), "{case}: no turn");
            let steered = session.steered.lock_recover().len();
            assert_eq!(steered, 0, "{case}: no steer");
        }
        let (manager, session) = busy(codex()).await;
        let mut steer = running(text, "m2");
        steer.route = PromptRoute::Steer;
        let (_, watch) = hold(&manager, steer).await;
        finish_turn(&session, false);
        assert_eq!(settle(watch).await, PromptPhase::Inserted, "{text}");
        assert!(session.steered.lock_recover().is_empty(), "{text}: held");
        let uuid = session.sent.lock_recover()[1].1.clone();
        assert_eq!(uuid.as_deref(), Some("m2"), "{text}: its own turn");
    }
}

/// What the agent gets for a held prompt once edited.
enum Runs {
    Text,
    BuiltIn(Option<&'static str>),
    Skill(&'static str),
}

/// Asserts the turn after the running one ran `edited` as `expected`.
fn assert_ran(session: &IdleTestSession, edited: &str, expected: Runs) {
    let (read, uuid) = session.sent.lock_recover()[1].clone();
    assert_eq!(uuid.as_deref(), Some("m2"), "{edited}: under its id");
    let skills = session.skills.lock_recover().clone();
    let selected: Vec<&str> = skills.iter().map(|(_, s)| s.name.as_str()).collect();
    match expected {
        Runs::Text => assert_eq!((read.as_str(), selected), (edited, vec![]), "{edited}"),
        Runs::Skill(name) => {
            assert_eq!((read.as_str(), selected), (edited, vec![name]), "{edited}")
        }
        Runs::BuiltIn(input) => {
            assert_eq!(
                (built_in_input(&read), selected),
                (input, vec![]),
                "{edited}"
            )
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn an_edit_runs_what_its_new_text_names_and_nothing_the_old_text_did() {
    use Runs::{BuiltIn, Skill, Text};
    let rows = [
        (
            "/launch-config api",
            "/launch-config web",
            BuiltIn(Some("web")),
        ),
        ("/launch-config api", "look around", Text),
        ("look around", "/launch-config", BuiltIn(None)),
        ("/review the diff", "/lint now", Skill("lint")),
        ("/review the diff", "review it", Text),
        ("look around", "/review it", Skill("review")),
    ];
    for (text, edited, expected) in rows {
        let (manager, session) = busy(codex()).await;
        let (id, watch) = hold(&manager, running(text, "m2")).await;
        let edit = manager.edit_queued_message("c", &id, edited, named(edited));
        edit.await.unwrap();
        finish_turn(&session, false);
        assert_eq!(settle(watch).await, PromptPhase::Inserted, "{edited}");
        assert_ran(&session, edited, expected);
    }
}

/// Holds `submission` as if its attachments read `file`.
async fn hold_attached(
    manager: &ChatManager,
    deps: &FakeDeps,
    file: &str,
    submission: PromptSubmission,
) -> (String, PromptWatch) {
    let text_prefix = vec![file.to_owned()];
    let attachments = ProcessedAttachments {
        text_prefix,
        ..Default::default()
    };
    *deps.workspace.attachments.lock_recover() = Some(attachments);
    let admitted = hold(manager, submission).await;
    *deps.workspace.attachments.lock_recover() = None;
    admitted
}

/// The runtime runs `/name` only at the start of the message, and reads the
/// name up to the first space.
#[tokio::test(flavor = "multi_thread")]
async fn a_provider_command_goes_ahead_of_its_attached_file() {
    let mut session = IdleTestSession::new();
    session.reads_slash = true;
    let (manager, deps, session) = fixture(session).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    let file = "<attached_file_path name=\"api.md\"/>";
    *deps.workspace.attachments.lock_recover() = Some(ProcessedAttachments {
        text_prefix: vec![file.to_owned()],
        ..Default::default()
    });
    let attached = |text: &str, id: &str| PromptSubmission {
        attachment_ids: Some(vec!["a1".into()]),
        ..prompt(text, PromptRoute::Hold, Some(id))
    };
    let direct = manager.submit_prompt("c", attached("/review\n", "m1"));
    direct.await.unwrap();
    let (id, watch) = hold(&manager, attached("look around", "m2")).await;
    let edit = manager.edit_queued_message("c", &id, "/review it", None);
    edit.await.unwrap();
    finish_turn(&session, false);
    assert_eq!(settle(watch).await, PromptPhase::Inserted);
    let sent = session.sent.lock_recover().clone();
    let texts: Vec<_> = sent.into_iter().map(|(text, _)| text).collect();
    assert_eq!(
        texts,
        [format!("/review {file}"), format!("/review it {file}")]
    );
}

/// Chat "c"'s queue in order: each row's id, why it is parked, and its text.
fn queue(manager: &ChatManager) -> Vec<String> {
    let rows = manager.get_queued_for_chat("c").into_iter();
    rows.map(|row| match row.pause_reason {
        Some(reason) => format!("{} ({reason}): {}", row.message_id, row.content),
        None => format!("{}: {}", row.message_id, row.content),
    })
    .collect()
}

/// An edit keeps the row's place, its attachments' text and a Stop's parking;
/// only the typed text and what it runs change.
#[tokio::test(flavor = "multi_thread")]
async fn an_edit_keeps_its_place_attachment_and_parking() {
    let (manager, deps, session) = fixture(codex()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    let send = manager.send_message("c", "initial", None, None);
    send.await.unwrap();
    let file = "<file name=\"api.md\">GET /v1</file>";
    let attached = PromptSubmission {
        attachment_ids: Some(vec!["a1".into()]),
        ..running("/launch-config for the api", "m2")
    };
    let (first, first_watch) = hold_attached(&manager, &deps, file, attached).await;
    let (parked, _) = hold(&manager, running("/review the diff", "m3")).await;
    let (_, last_watch) = hold(&manager, running("last", "m4")).await;
    manager.park_prompt("c", &parked).await.unwrap();
    let edits = [
        (first, "/launch-config for the web"),
        (parked, "look around"),
    ];
    for (id, edited) in edits {
        let edit = manager.edit_queued_message("c", &id, edited, named(edited));
        edit.await.unwrap();
    }
    let edited = [
        "m2: /launch-config for the web",
        "m3 (Stopped): look around",
    ];
    assert_eq!(queue(&manager), [edited[0], edited[1], "m4: last"]);

    finish_turn(&session, false);
    assert_eq!(settle(first_watch).await, PromptPhase::Inserted);
    finish_turn(&session, false);
    assert_eq!(settle(last_watch).await, PromptPhase::Inserted);
    let sent = session.sent.lock_recover().clone();
    assert_eq!(sent.len(), 3, "the parked prompt stays: {sent:?}");
    let (read, uuid) = &sent[1];
    let built_in = format!("{file}\n\n<mainframe-command");
    assert!(read.starts_with(&built_in), "{read}");
    let ran = (built_in_input(read), uuid.as_deref());
    assert_eq!(ran, (Some("for the web"), Some("m2")));
    assert_eq!(sent[2], ("last".into(), Some("m4".into())));
    assert_eq!(queue(&manager), [edited[1]]);
}
