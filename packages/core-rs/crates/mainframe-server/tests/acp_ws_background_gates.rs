//! A background child's permission request belongs to work that keeps
//! running. A root `session/cancel`, a cancel the agent refuses and its
//! retry, and the end of the root's turn all leave it open and answerable
//! from any connection. It never puts the root in `requires_action`: the
//! child reports the wait, and goes on once a peer answers.

use std::sync::atomic::Ordering;

use mainframe_types::adapter::ControlBehavior;
use serde_json::{Value, json};

use crate::background_support::{background_child, child_gate, has_state, kind, reporting, update};
use crate::gate_support::{
    Turn, allow_once, answers_for, bash, behaviors, choose, frames_until, is_permission,
    is_withdrawal, position, quiet,
};
use crate::support::facade::{completed, interrupted, read_until};

fn session(frame: &Value) -> &str {
    frame["params"]["sessionId"].as_str().unwrap_or_default()
}

/// A `state_update` reporting `state` on session `id`.
fn state_of<'a>(id: &'a str, state: &'static str) -> impl Fn(&Value) -> bool + 'a {
    move |frame| session(frame) == id && has_state(state)(frame)
}

fn withdraws(gate: &Value) -> impl Fn(&Value) -> bool + '_ {
    move |frame| is_withdrawal(frame) && frame["params"]["requestId"] == gate["id"]
}

fn cancel(turn: &Turn) -> Value {
    json!({ "jsonrpc": "2.0", "method": "session/cancel",
        "params": { "sessionId": turn.facade.chat_id } })
}

/// The peer answers the child's `gate`: the agent gets the answer, the
/// owner's copy is withdrawn and the child goes on with its work.
async fn peer_allows(turn: &mut Turn, child: &str, gate: &Value, request_id: &str) {
    quiet(&mut turn.owner).await;
    quiet(&mut turn.peer).await;
    turn.peer.send_json(&choose(gate, allow_once)).await;
    frames_until(&mut turn.peer, state_of(child, "running")).await;
    frames_until(&mut turn.owner, withdraws(gate)).await;
    let answers = answers_for(&turn.adapter, request_id);
    assert_eq!(behaviors(&answers), [ControlBehavior::Allow]);
}

/// The turn waits on its own gate, the child's queued behind it. The cancel
/// withdraws the turn's gate and raises the child's in its place, which the
/// peer answers once the turn ended `cancelled`.
#[tokio::test]
async fn a_cancel_withdraws_the_turn_s_gate_and_raises_the_background_child_s() {
    let mut turn = reporting().await;
    let child = background_child(&turn);
    let root = turn.facade.chat_id.clone();
    turn.adapter.sink().on_permission(bash("perm-fg"));
    let own = read_until(&mut turn.peer, is_permission).await;
    turn.adapter.sink().on_permission(child_gate("perm-bg"));
    turn.owner.send_json(&cancel(&turn)).await;
    let frames = frames_until(&mut turn.peer, is_permission).await;
    let gate = frames.last().unwrap().clone();
    assert_eq!(session(&gate), child);
    assert!(position(&frames, withdraws(&own)) < frames.len() - 1);
    assert!(frames.iter().any(state_of(&child, "requires_action")));
    assert_eq!(*turn.adapter.interrupts.lock().unwrap(), ["turn"]);
    turn.owner.send_json(&choose(&own, allow_once)).await;
    turn.adapter.sink().on_result(interrupted());
    let idle = read_until(&mut turn.peer, state_of(&root, "idle")).await;
    assert_eq!(update(&idle)["stopReason"], "cancelled", "{idle}");
    peer_allows(&mut turn, &child, &gate, "perm-bg").await;
    assert!(answers_for(&turn.adapter, "perm-fg").is_empty());
}

/// The child's gate waits in front, the turn's own behind it. A cancel the
/// agent refuses and its retry both leave the child's gate with the peers,
/// and the root never waits on it.
#[tokio::test]
async fn a_refused_cancel_and_its_retry_leave_the_background_child_s_gate_open() {
    let mut turn = reporting().await;
    let child = background_child(&turn);
    let root = turn.facade.chat_id.clone();
    turn.adapter.sink().on_permission(child_gate("perm-bg"));
    let mut seen = frames_until(&mut turn.peer, is_permission).await;
    let gate = seen.last().unwrap().clone();
    assert!(seen.iter().any(state_of(&child, "requires_action")));
    turn.adapter.sink().on_permission(bash("perm-fg"));
    turn.adapter.fail_stop.store(true, Ordering::SeqCst);
    turn.owner.send_json(&cancel(&turn)).await;
    seen.extend(quiet(&mut turn.peer).await);
    turn.adapter.fail_stop.store(false, Ordering::SeqCst);
    turn.owner.send_json(&cancel(&turn)).await;
    seen.extend(quiet(&mut turn.peer).await);
    assert!(!seen.iter().any(is_withdrawal), "{seen:?}");
    assert_eq!(*turn.adapter.interrupts.lock().unwrap(), ["turn", "turn"]);
    turn.adapter.sink().on_result(interrupted());
    seen.extend(frames_until(&mut turn.peer, state_of(&root, "idle")).await);
    let waited = seen.iter().any(state_of(&root, "requires_action"));
    assert!(!waited, "the root waited on the child's gate: {seen:?}");
    peer_allows(&mut turn, &child, &gate, "perm-bg").await;
    assert!(answers_for(&turn.adapter, "perm-fg").is_empty());
}

/// The turn ends while the child waits on its gate: the gate stays open
/// and the child keeps waiting, with the root idle, until a peer answers.
#[tokio::test]
async fn the_turn_s_end_leaves_the_background_child_s_gate_open() {
    let mut turn = reporting().await;
    let child = background_child(&turn);
    let root = turn.facade.chat_id.clone();
    turn.adapter.sink().on_permission(child_gate("perm-bg"));
    let gate = read_until(&mut turn.peer, is_permission).await;
    turn.adapter.sink().on_result(completed());
    let mut ended = frames_until(&mut turn.peer, state_of(&root, "idle")).await;
    assert_eq!(update(ended.last().unwrap())["stopReason"], "end_turn");
    ended.extend(quiet(&mut turn.peer).await);
    assert!(!ended.iter().any(is_withdrawal), "{ended:?}");
    let moved = |f: &Value| session(f) == child && kind(f) == "state_update";
    assert!(!ended.iter().any(moved), "{ended:?}");
    peer_allows(&mut turn, &child, &gate, "perm-bg").await;
}
