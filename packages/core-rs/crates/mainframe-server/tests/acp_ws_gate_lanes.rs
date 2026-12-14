//! The turn's own request and a background child's are shown side by side,
//! in either order, on every connection, and a connection that resumes gets
//! each again. Each is answered or withdrawn on its own: the root waits only
//! on the turn's, and the child only on its own.

use mainframe_types::adapter::ControlBehavior;
use serde_json::{Value, json};

use crate::background_support::{
    background_child, child_gate, reporting, session, state_of, withdraws,
};
use crate::gate_support::{
    Turn, allow_once, answer, answers_for, bash, behaviors, choose, frames_until, initialize,
    is_form, is_permission, is_withdrawal, question, quiet,
};
use crate::support::WsClient;
use crate::support::tool_timing_adapter::ToolTimingAdapter;

/// The request among `frames` that `shown` accepts on session `id`.
fn request_on<'a>(frames: &'a [Value], id: &str, shown: fn(&Value) -> bool) -> &'a Value {
    let found = frames.iter().find(|f| shown(f) && session(f) == id);
    found.unwrap_or_else(|| panic!("no request is shown on {id}: {frames:?}"))
}

/// `by` allows `gate`: the agent gets that answer, and `other` loses its copy
/// of `gate` alone. Returns what `other` was sent.
async fn allow(
    agent: &ToolTimingAdapter,
    by: &mut WsClient,
    other: &mut WsClient,
    gate: &Value,
    request_id: &str,
) -> Vec<Value> {
    by.send_json(&choose(gate, allow_once)).await;
    let mut seen = frames_until(other, withdraws(gate)).await;
    seen.extend(quiet(other).await);
    quiet(by).await;
    assert_eq!(
        seen.iter().filter(|f| is_withdrawal(f)).count(),
        1,
        "{seen:?}"
    );
    let answers = answers_for(agent, request_id);
    assert_eq!(behaviors(&answers), [ControlBehavior::Allow]);
    seen
}

/// Raise the child's request and the turn's, the child's first or second:
/// both reach both connections, and the root and the child each wait. Returns
/// them as `(turn's, child's)`.
async fn raise_both(turn: &mut Turn, child: &str, child_first: bool) -> (Value, Value) {
    let root = turn.facade.chat_id.clone();
    let mut raised = [child_gate("perm-bg"), bash("perm-fg")];
    if !child_first {
        raised.reverse();
    }
    for request in raised {
        turn.adapter.sink().on_permission(request);
    }
    let held = quiet(&mut turn.owner).await;
    let shown = quiet(&mut turn.peer).await;
    let own = request_on(&held, &root, is_permission).clone();
    let theirs = request_on(&held, child, is_permission).clone();
    assert_eq!(request_on(&shown, &root, is_permission)["id"], own["id"]);
    assert_eq!(request_on(&shown, child, is_permission)["id"], theirs["id"]);
    assert!(shown.iter().any(state_of(&root, "requires_action")));
    assert!(shown.iter().any(state_of(child, "requires_action")));
    (own, theirs)
}

/// The turn's request, raised while the child's is open, is answered first:
/// the root runs again while the child still waits.
#[tokio::test]
async fn a_turn_s_request_after_a_child_s_is_shown_and_answered_first() {
    let mut turn = reporting().await;
    let child = background_child(&turn);
    let root = turn.facade.chat_id.clone();
    let (own, theirs) = raise_both(&mut turn, &child, true).await;
    let Turn {
        adapter,
        owner,
        peer,
        ..
    } = &mut turn;

    let seen = allow(adapter, owner, peer, &own, "perm-fg").await;
    assert!(seen.iter().any(state_of(&root, "running")), "{seen:?}");
    assert!(!seen.iter().any(state_of(&child, "running")), "{seen:?}");
    let seen = allow(adapter, peer, owner, &theirs, "perm-bg").await;
    assert!(seen.iter().any(state_of(&child, "running")), "{seen:?}");
}

/// The child's request, raised while the turn's is open, is answered first:
/// the child goes on while the root still waits.
#[tokio::test]
async fn a_child_s_request_after_the_turn_s_is_shown_and_answered_first() {
    let mut turn = reporting().await;
    let child = background_child(&turn);
    let root = turn.facade.chat_id.clone();
    let (own, theirs) = raise_both(&mut turn, &child, false).await;
    let Turn {
        adapter,
        owner,
        peer,
        ..
    } = &mut turn;

    let seen = allow(adapter, peer, owner, &theirs, "perm-bg").await;
    assert!(seen.iter().any(state_of(&child, "running")), "{seen:?}");
    assert!(!seen.iter().any(state_of(&root, "running")), "{seen:?}");
    let seen = allow(adapter, owner, peer, &own, "perm-fg").await;
    assert!(seen.iter().any(state_of(&root, "running")), "{seen:?}");
}

/// The agent withdrawing either request leaves the other shown and
/// answerable, and only the withdrawn one's session goes on.
#[tokio::test]
async fn an_agent_cancel_withdraws_only_its_own_request() {
    for (cancelled, kept) in [("perm-fg", "perm-bg"), ("perm-bg", "perm-fg")] {
        let mut turn = reporting().await;
        let child = background_child(&turn);
        let root = turn.facade.chat_id.clone();
        turn.adapter.sink().on_permission(child_gate("perm-bg"));
        turn.adapter.sink().on_permission(bash("perm-fg"));
        let shown = quiet(&mut turn.peer).await;
        let session_of = |id: &str| if id == "perm-fg" { &root } else { &child };
        let gone = request_on(&shown, session_of(cancelled), is_permission).clone();
        let left = request_on(&shown, session_of(kept), is_permission).clone();

        turn.adapter.sink().on_permission_cancelled(cancelled);
        let seen = quiet(&mut turn.peer).await;
        quiet(&mut turn.owner).await;
        assert!(seen.iter().any(withdraws(&gone)), "{cancelled}: {seen:?}");
        assert!(!seen.iter().any(withdraws(&left)), "{cancelled}: {seen:?}");
        let goes_on = state_of(session_of(cancelled), "running");
        assert!(seen.iter().any(goes_on), "{cancelled}: {seen:?}");
        let still_waits = state_of(session_of(kept), "running");
        assert!(!seen.iter().any(still_waits), "{cancelled}: {seen:?}");

        let Turn {
            adapter,
            owner,
            peer,
            ..
        } = &mut turn;
        allow(adapter, peer, owner, &left, kept).await;
        assert!(answers_for(adapter, cancelled).is_empty());
    }
}

/// A connection that resumes while both wait gets each request again, the
/// turn's question as the form it renders, with the root and the child each
/// waiting on its own, and its answers reach the agent.
#[tokio::test]
async fn a_resume_redelivers_every_open_request() {
    let mut turn = reporting().await;
    let child = background_child(&turn);
    let root = turn.facade.chat_id.clone();
    turn.adapter.sink().on_permission(child_gate("perm-bg"));
    turn.adapter.sink().on_permission(question("q-fg"));
    quiet(&mut turn.owner).await;

    let mut back = initialize(&turn.facade, json!({ "elicitation": { "form": {} } })).await;
    back.send_json(
        &json!({ "jsonrpc": "2.0", "id": 1, "method": "session/resume",
        "params": { "sessionId": root, "cwd": turn.facade.cwd() } }),
    )
    .await;
    let mut resumed = frames_until(&mut back, |frame| frame["id"] == 1).await;
    resumed.extend(quiet(&mut back).await);
    let form = request_on(&resumed, &root, is_form);
    let gate = request_on(&resumed, &child, is_permission);
    assert!(resumed.iter().any(state_of(&root, "requires_action")));
    assert!(resumed.iter().any(state_of(&child, "requires_action")));

    let picked = json!({ "action": "accept", "content": { "pick": "B" } });
    back.send_json(&answer(form, picked)).await;
    back.send_json(&choose(gate, allow_once)).await;
    quiet(&mut back).await;
    for request_id in ["q-fg", "perm-bg"] {
        let answers = answers_for(&turn.adapter, request_id);
        assert_eq!(
            behaviors(&answers),
            [ControlBehavior::Allow],
            "{request_id}"
        );
    }
}
