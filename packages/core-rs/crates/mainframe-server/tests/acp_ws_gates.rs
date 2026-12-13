//! A gate the agent raises, seen by two clients: the first answer settles it
//! for both, an answer that approves nothing is one deny, a Stop is never an
//! answer, and the gate outlives a failed Stop and a reconnect.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::sync::atomic::Ordering;
use std::time::Duration;

use mainframe_types::adapter::ControlBehavior;
use serde_json::{Value, json};

use crate::gate_support::{
    Turn, allow_once, answer, answers_for, bash, behaviors, choose, initialize, is_permission,
    is_withdrawal, quiet, running, state,
};
use crate::support::facade::{interrupted, read_until};

fn stop(session: &str) -> Value {
    json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": session } })
}

#[tokio::test]
async fn the_first_answer_settles_the_gate_for_every_client_and_later_ones_are_ignored() {
    let Turn {
        adapter,
        mut owner,
        mut peer,
        ..
    } = running(json!({})).await;
    let dismissed = json!({ "outcome": { "outcome": "cancelled" } });
    let unoffered = json!({ "outcome": { "outcome": "selected", "optionId": "allow-all" } });
    let rows = [
        ("an offered allow", None, ControlBehavior::Allow),
        ("a dismissal", Some(dismissed), ControlBehavior::Deny),
        (
            "an option never offered",
            Some(unoffered),
            ControlBehavior::Deny,
        ),
    ];
    for (index, (case, result, behavior)) in rows.into_iter().enumerate() {
        let id = format!("perm-{index}");
        adapter.sink().on_permission(bash(&id));
        let gate = read_until(&mut owner, is_permission).await;
        let copy = read_until(&mut peer, is_permission).await;
        assert_eq!(gate, copy, "{case}");
        assert_eq!(
            gate["params"]["subject"]["toolCall"]["toolCallId"],
            "tool:toolu_1"
        );
        read_until(&mut owner, |f| state(f) == Some("requires_action")).await;

        let first = result.map_or_else(|| choose(&gate, allow_once), |r| answer(&gate, r));
        owner.send_json(&first).await;
        let withdrawn = read_until(&mut peer, is_withdrawal).await;
        assert_eq!(
            withdrawn["params"],
            json!({ "requestId": gate["id"] }),
            "{case}"
        );
        read_until(&mut owner, |f| state(f) == Some("running")).await;
        owner.send_json(&choose(&gate, allow_once)).await;
        peer.send_json(&choose(&copy, allow_once)).await;
        quiet(&mut peer).await;
        assert_eq!(behaviors(&answers_for(&adapter, &id)), [behavior], "{case}");
    }
}

#[tokio::test]
async fn a_stop_withdraws_the_gate_everywhere_and_no_answer_reaches_the_agent() {
    let Turn {
        facade,
        adapter,
        mut owner,
        mut peer,
    } = running(json!({})).await;
    adapter.sink().on_permission(bash("perm-1"));
    let gate = read_until(&mut owner, is_permission).await;
    let copy = read_until(&mut peer, is_permission).await;

    owner.send_json(&stop(&facade.chat_id)).await;
    for ws in [&mut owner, &mut peer] {
        let withdrawn = read_until(ws, is_withdrawal).await;
        assert_eq!(withdrawn["params"], json!({ "requestId": gate["id"] }));
    }
    owner.send_json(&choose(&gate, allow_once)).await;
    peer.send_json(&choose(&copy, allow_once)).await;
    adapter.sink().on_result(interrupted());
    let mut resumed = false;
    read_until(&mut owner, |f| {
        resumed |= state(f) == Some("running");
        state(f) == Some("idle")
    })
    .await;
    quiet(&mut peer).await;
    assert!(!resumed, "a stopped turn never reads as running again");
    assert!(adapter.responses.lock().unwrap().is_empty());
}

#[tokio::test]
async fn a_failed_stop_leaves_the_gate_open_and_answerable() {
    let Turn {
        facade,
        adapter,
        mut owner,
        mut peer,
    } = running(json!({})).await;
    adapter.sink().on_permission(bash("perm-1"));
    let gate = read_until(&mut owner, is_permission).await;
    read_until(&mut peer, is_permission).await;
    adapter.fail_stop.store(true, Ordering::SeqCst);

    owner.send_json(&stop(&facade.chat_id)).await;
    let during = quiet(&mut peer).await;
    assert!(!during.iter().any(is_withdrawal), "{during:?}");
    owner.send_json(&choose(&gate, allow_once)).await;
    read_until(&mut peer, is_withdrawal).await;
    assert_eq!(
        behaviors(&answers_for(&adapter, "perm-1")),
        [ControlBehavior::Allow]
    );
}

#[tokio::test]
async fn a_client_that_reconnects_gets_the_open_gate_and_the_waiting_turn_back() {
    let Turn {
        facade,
        adapter,
        mut owner,
        peer,
    } = running(json!({})).await;
    drop(peer);
    adapter.sink().on_permission(bash("perm-1"));
    let gate = read_until(&mut owner, is_permission).await;
    drop(owner);

    let mut back = initialize(&facade, json!({})).await;
    let resume = json!({ "jsonrpc": "2.0", "id": 1, "method": "session/resume",
        "params": { "sessionId": facade.chat_id, "cwd": facade.cwd() } });
    back.send_json(&resume).await;
    let (mut redelivered, mut waiting) = (None, false);
    tokio::time::timeout(Duration::from_secs(5), async {
        while redelivered.is_none() || !waiting {
            let frame = back.read_event().await;
            waiting |= state(&frame) == Some("requires_action");
            if is_permission(&frame) {
                redelivered = Some(frame);
            }
        }
    })
    .await
    .expect("the gate and the turn's state arrive");
    let redelivered = redelivered.unwrap();
    assert_eq!(redelivered["id"], gate["id"]);

    back.send_json(&choose(&redelivered, allow_once)).await;
    read_until(&mut back, |f| state(f) == Some("running")).await;
    assert_eq!(
        behaviors(&answers_for(&adapter, "perm-1")),
        [ControlBehavior::Allow]
    );
}
