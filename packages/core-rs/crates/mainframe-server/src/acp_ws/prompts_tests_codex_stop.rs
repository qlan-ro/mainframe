//! `session/cancel` on a Codex session, whose Stop waits up to five seconds
//! for the turn to end and then closes the provider. The socket keeps
//! dispatching meanwhile, and each cancel withdraws the prompts received
//! before it. The cancelled turn's last updates and its `idle` come before
//! the next prompt's turn. A forced Stop withdraws the open request and
//! warns that it closed the provider, and the next prompt restarts it.

use std::sync::atomic::Ordering;
use std::time::Duration;

use mainframe_types::chat::MessageContent;
use serde_json::{Value, json};

use super::cancel_tests::{cancel, withdrawn};
use super::interaction_tests::{PERMISSION, bash, forms_client, method, select, withdraws};
use super::stop_tests::{ended, idle, in_state, notice, stop_failed, without_errors};
use super::tests::{Client, Session, answered_with, prompt};
use crate::chat_test_support::CODEX_STOP_WAIT;

/// Feeds `frame`; the socket loop must be free again at once.
async fn dispatch(session: &Session, client: &Client, frame: Value) {
    let sent = tokio::time::timeout(Duration::from_millis(500), session.send(client, frame));
    assert_eq!(sent.await.expect("the socket loop is blocked"), None);
}

fn said(text: &str) -> MessageContent {
    serde_json::from_value(json!({ "type": "text", "text": text })).unwrap()
}

fn compaction(status: &str) -> impl Fn(&Value) -> bool + '_ {
    move |frame: &Value| {
        let update = &frame["params"]["update"];
        update["sessionUpdate"] == "compaction_update" && update["status"] == status
    }
}

/// Lets Codex's wait for the cancelled turn to end run out.
async fn outwait_codex() {
    tokio::time::pause();
    tokio::time::advance(CODEX_STOP_WAIT).await;
    tokio::time::resume();
}

/// A prompt held from one device; the other cancels. While Codex waits for
/// the turn to end, both keep sending, and a second cancel withdraws the
/// prompt received between the two. The turn's last words, then its one
/// `idle(cancelled)`, come before the turn of the prompt sent after both.
#[tokio::test]
async fn a_codex_cancel_frees_the_socket_and_its_idle_precedes_the_next_turn() {
    let session = Session::codex().await;
    let (mut owner, mut peer) = (session.client(), session.client());
    let mut events = session.ctx.core.broadcast.subscribe();
    session.busy().await;
    session.send(&peer, prompt(2, &session.chat, "held")).await;
    session.wait_until_queued(1).await;

    session.send(&owner, cancel(&session.chat)).await;
    session.live.stop_waits.notified().await;
    let cancelled = (json!(-32800), json!("session_cancel"));
    assert_eq!(withdrawn(&peer.reply(2).await), cancelled);
    dispatch(&session, &peer, prompt(3, &session.chat, "between")).await;
    dispatch(&session, &peer, cancel(&session.chat)).await;
    dispatch(&session, &owner, prompt(4, &session.chat, "after")).await;

    let sink = session.live.sink(&session.chat);
    sink.on_message(vec![said("last words")], None);
    session.live.end_turn(&session.chat, "interrupted");
    let after = owner.reply(4).await;
    assert_eq!(
        after["result"],
        answered_with(&session.inserted("after").await[0])
    );
    assert_eq!(withdrawn(&peer.reply(3).await), cancelled);
    let ends = owner.arrivals(idle);
    assert_eq!(
        owner.arrivals(ended("cancelled")),
        ends,
        "one cancelled turn"
    );
    assert_eq!(ends.len(), 1);
    let words = owner.arrivals(|frame| frame.to_string().contains("last words"));
    assert!(!words.is_empty() && words.iter().all(|&at| at < ends[0]));
    assert!(owner.arrivals(in_state("running")).last() > Some(&ends[0]));
    assert_eq!(session.agent_got(), ["work", "after"]);
    assert!(
        !owner.got(notice) && !peer.got(notice),
        "a normal Stop raised a notice"
    );
    without_errors(&mut events, &session.chat);
}

/// A turn Codex does not end within five seconds, cancelled twice: the
/// provider is closed, the open request withdrawn and the turn ends
/// `cancelled` once. The next prompt restarts the provider with no resume,
/// and a late answer to the old request does not touch the new turn's.
#[tokio::test]
async fn a_codex_stop_that_times_out_closes_the_provider_and_the_next_prompt_restarts_it() {
    let session = Session::codex().await;
    let mut owner = session.client();
    let mut events = session.ctx.core.broadcast.subscribe();
    session.busy().await;
    let sink = session.live.sink(&session.chat);
    sink.on_permission(bash("perm-1"));
    let gate = owner.take(method(PERMISSION)).await;

    session.send(&owner, cancel(&session.chat)).await;
    session.live.stop_waits.notified().await;
    dispatch(&session, &owner, cancel(&session.chat)).await;
    outwait_codex().await;
    withdraws(&mut owner, &gate).await;
    session
        .send(&owner, prompt(2, &session.chat, "again"))
        .await;
    let again = owner.reply(2).await;
    assert_eq!(
        again["result"],
        answered_with(&session.inserted("again").await[0])
    );
    assert_eq!(owner.arrivals(ended("cancelled")), owner.arrivals(idle));
    assert_eq!(owner.arrivals(idle).len(), 1);

    session
        .live
        .sink(&session.chat)
        .on_permission(bash("perm-2"));
    let next = owner.take(method(PERMISSION)).await;
    session.send(&owner, select(&gate, |_| true)).await;
    assert!(session.live.answers().is_empty());
    session.send(&owner, select(&next, |_| true)).await;
    let answered: Vec<_> = session
        .live
        .answers()
        .into_iter()
        .map(|a| a.request_id)
        .collect();
    assert_eq!(answered, ["perm-2"]);
    assert_eq!(session.agent_got(), ["work", "again"]);
    assert!(session.live.turn_running(&session.chat));
    without_errors(&mut events, &session.chat);
}

/// A run the daemon still counts as working after Codex ended it unseen: a
/// cancel finds nothing to stop and reconciles the run with an `idle` that
/// claims no stop reason, and the next turn ends with its own.
#[tokio::test]
async fn a_cancel_on_a_stale_codex_run_reports_idle_without_a_stop_reason() {
    let session = Session::codex().await;
    let mut owner = session.client();
    session.busy().await;
    session.live.lose_turn(&session.chat);

    session.send(&owner, cancel(&session.chat)).await;
    let reconciled = owner.take(idle).await;
    assert_eq!(reconciled["params"]["update"].get("stopReason"), None);
    assert!(!owner.got(notice), "nothing to stop raised a notice");
    session.send(&owner, prompt(2, &session.chat, "next")).await;
    owner.reply(2).await;
    session.finish_turn();
    owner.take(ended("end_turn")).await;
    assert_eq!(session.agent_got(), ["work", "next"]);
}

/// A Codex Stop that has to close the provider while it compacts: each
/// device, plain or enhanced, is warned once that the provider process was
/// stopped, and sees the compaction and the turn each end `cancelled` once.
#[tokio::test]
async fn a_forced_codex_stop_while_compacting_ends_each_once_and_warns_once() {
    let session = Session::codex().await;
    let (mut plain, mut enhanced) = (session.client(), forms_client(&session));
    let mut events = session.ctx.core.broadcast.subscribe();
    session.busy().await;
    session.live.sink(&session.chat).on_compact_start();
    plain.take(compaction("in_progress")).await;

    session.send(&plain, cancel(&session.chat)).await;
    session.live.stop_waits.notified().await;
    outwait_codex().await;
    session
        .send(&plain, prompt(2, &session.chat, "again"))
        .await;
    plain.reply(2).await;
    for client in [&mut plain, &mut enhanced] {
        let warning = client.take(notice).await;
        assert_eq!(warning["params"]["update"]["severity"], "warning");
        assert_eq!(client.arrivals(notice).len(), 1, "one warning");
        assert_eq!(client.arrivals(compaction("cancelled")).len(), 1);
        assert_eq!(client.arrivals(compaction("failed")).len(), 0);
        assert_eq!(client.arrivals(ended("cancelled")), client.arrivals(idle));
        assert_eq!(client.arrivals(idle).len(), 1);
    }
    without_errors(&mut events, &session.chat);
}

/// A Codex Stop that closes the provider but cannot confirm it exited is not
/// reported as a stop: the warning gives the reason and the turn stays
/// running, with no idle. When the process does exit, the turn ends
/// `cancelled` once and nothing more is raised.
#[tokio::test]
async fn an_unconfirmed_codex_stop_reports_the_turn_running_until_it_exits() {
    let session = Session::codex().await;
    let mut owner = session.client();
    let mut events = session.ctx.core.broadcast.subscribe();
    session.busy().await;
    session.live.refuse_interrupt.store(true, Ordering::SeqCst);

    session.send(&owner, cancel(&session.chat)).await;
    session.live.stop_waits.notified().await;
    outwait_codex().await;
    let warning = stop_failed(&mut owner, "running").await;
    let reason = warning["params"]["update"]["description"].as_str().unwrap();
    assert!(reason.contains("not confirmed"), "{reason}");
    without_errors(&mut events, &session.chat);

    session.live.lose_turn(&session.chat);
    session.live.sink(&session.chat).on_exit(None);
    owner.take(ended("cancelled")).await;
    assert_eq!(owner.arrivals(idle).len(), 1);
    assert_eq!(owner.arrivals(notice).len(), 1);
}
