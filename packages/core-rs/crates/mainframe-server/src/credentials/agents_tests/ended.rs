//! An agent that is gone: nothing it asked for outlives it or meets its next turn.

use super::*;

#[tokio::test]
async fn a_call_still_on_its_way_when_the_agent_crashed_asks_for_nothing() {
    let agent = Agent::new().await;
    let (service, chat) = (&agent.world.service, agent.world.chat.as_str());
    let (get, turn) = (Agent::call("GET"), service.changes.lock().await);
    let (asked, ()) = tokio::join!(
        agent.tools.ask(chat, &get, service.stops(chat), None),
        async {
            service.withdraw_approvals(chat);
            drop(turn);
        }
    );
    assert!(asked.is_err());
    let late = agent.tools.ask(chat, &get, 0, None).await;
    assert!(late.is_err(), "nor does one that began before the crash");
    assert!(service.requests().is_empty());
    assert_eq!(agent.asks(chat, "GET").await, Approval::Waiting);
}

#[tokio::test]
async fn the_next_turn_asks_afresh_after_a_crash() {
    let agent = Agent::new().await;
    let (service, chat) = (&agent.world.service, agent.world.chat.as_str());
    let asked = agent.tools.ask(chat, &Agent::call("GET"), 0, None).await;
    service.withdraw_approvals(chat);
    agent.tools.stopped_waiting(&asked.unwrap().id);
    assert_eq!(agent.asks(chat, "GET").await, Approval::Waiting);
    assert_eq!(service.requests().len(), 1);
}
