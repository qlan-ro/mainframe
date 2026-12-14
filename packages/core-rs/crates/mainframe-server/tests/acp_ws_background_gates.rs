//! A background child's permission request belongs to work that keeps
//! running. A root `session/cancel`, a cancel the agent refuses and its
//! retry, and the end of the root's turn withdraw only the turn's own
//! request: the child's stays open and answerable from any connection. It
//! never puts the root in `requires_action`: the child reports the wait, and
//! goes on once a peer answers.

use std::sync::atomic::Ordering;

use mainframe_types::adapter::ControlBehavior;
use serde_json::{Value, json};

use crate::background_support::{
    background_child, child_gate, kind, reporting, session, state_of, update, withdraws,
};
use crate::gate_support::{
    Turn, allow_once, answers_for, bash, behaviors, choose, frames_until, is_permission,
    is_withdrawal, quiet,
};
use crate::support::facade::{completed, interrupted, read_until};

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

/// The turn's request and the child's, both shown, as `(turn's, child's)`.
async fn both_raised(turn: &mut Turn, child: &str) -> (Value, Value) {
    turn.adapter.sink().on_permission(child_gate("perm-bg"));
    turn.adapter.sink().on_permission(bash("perm-fg"));
    let shown = quiet(&mut turn.peer).await;
    let on = |id: &str| shown.iter().find(|f| is_permission(f) && session(f) == id);
    let own = on(&turn.facade.chat_id).expect("the turn's request is shown");
    let theirs = on(child).expect("the child's request is shown");
    (own.clone(), theirs.clone())
}

/// The cancel withdraws the turn's request alone, and the turn ends
/// `cancelled` while the peer can still answer the child's.
#[tokio::test]
async fn a_cancel_withdraws_only_the_turn_s_gate() {
    let mut turn = reporting().await;
    let child = background_child(&turn);
    let root = turn.facade.chat_id.clone();
    let (own, gate) = both_raised(&mut turn, &child).await;
    turn.owner.send_json(&cancel(&turn)).await;
    let mut seen = frames_until(&mut turn.peer, withdraws(&own)).await;
    seen.extend(quiet(&mut turn.peer).await);
    assert!(!seen.iter().any(withdraws(&gate)), "{seen:?}");
    assert_eq!(*turn.adapter.interrupts.lock().unwrap(), ["turn"]);
    turn.owner.send_json(&choose(&own, allow_once)).await;
    turn.adapter.sink().on_result(interrupted());
    let idle = read_until(&mut turn.peer, state_of(&root, "idle")).await;
    assert_eq!(update(&idle)["stopReason"], "cancelled", "{idle}");
    peer_allows(&mut turn, &child, &gate, "perm-bg").await;
    assert!(answers_for(&turn.adapter, "perm-fg").is_empty());
}

/// A cancel the agent refuses keeps both requests with the peers. Its retry
/// withdraws the turn's alone, and only the turn's request ever put the root
/// in `requires_action`.
#[tokio::test]
async fn a_refused_cancel_keeps_both_gates_and_its_retry_withdraws_the_turn_s() {
    let mut turn = reporting().await;
    let child = background_child(&turn);
    let root = turn.facade.chat_id.clone();
    turn.adapter.sink().on_permission(child_gate("perm-bg"));
    let alone = frames_until(&mut turn.peer, is_permission).await;
    let gate = alone.last().unwrap().clone();
    let alone = [alone, quiet(&mut turn.peer).await].concat();
    assert!(alone.iter().any(state_of(&child, "requires_action")));
    assert!(!alone.iter().any(state_of(&root, "requires_action")));
    turn.adapter.sink().on_permission(bash("perm-fg"));
    let own = read_until(&mut turn.peer, is_permission).await;
    assert_eq!(session(&own), root);
    turn.adapter.fail_stop.store(true, Ordering::SeqCst);
    turn.owner.send_json(&cancel(&turn)).await;
    let refused = quiet(&mut turn.peer).await;
    assert!(!refused.iter().any(is_withdrawal), "{refused:?}");
    turn.adapter.fail_stop.store(false, Ordering::SeqCst);
    turn.owner.send_json(&cancel(&turn)).await;
    let mut retried = frames_until(&mut turn.peer, withdraws(&own)).await;
    retried.extend(quiet(&mut turn.peer).await);
    assert!(!retried.iter().any(withdraws(&gate)), "{retried:?}");
    assert_eq!(*turn.adapter.interrupts.lock().unwrap(), ["turn", "turn"]);
    turn.adapter.sink().on_result(interrupted());
    read_until(&mut turn.peer, state_of(&root, "idle")).await;
    peer_allows(&mut turn, &child, &gate, "perm-bg").await;
    assert!(answers_for(&turn.adapter, "perm-fg").is_empty());
}

/// The turn ends while both wait: its own request is withdrawn, while the
/// child's stays open and the child keeps waiting, with the root idle, until
/// a peer answers.
#[tokio::test]
async fn the_turn_s_end_leaves_the_background_child_s_gate_open() {
    let mut turn = reporting().await;
    let child = background_child(&turn);
    let root = turn.facade.chat_id.clone();
    let (own, gate) = both_raised(&mut turn, &child).await;
    turn.adapter.sink().on_result(completed());
    let mut ended = frames_until(&mut turn.peer, state_of(&root, "idle")).await;
    assert_eq!(update(ended.last().unwrap())["stopReason"], "end_turn");
    ended.extend(quiet(&mut turn.peer).await);
    assert!(ended.iter().any(withdraws(&own)), "{ended:?}");
    assert!(!ended.iter().any(withdraws(&gate)), "{ended:?}");
    let moved = |f: &Value| session(f) == child && kind(f) == "state_update";
    assert!(!ended.iter().any(moved), "{ended:?}");
    peer_allows(&mut turn, &child, &gate, "perm-bg").await;
}
