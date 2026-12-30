use super::test_support::{Drawn, connected, handlers, next_line, open_child_card, session};
use super::*;
use mainframe_types::transcript_presentation::{PresentationState, PresentationUpdate};

fn setup() -> (CodexSession, Arc<Drawn>, JsonRpcHandlers) {
    let session = session();
    let sink = Arc::new(Drawn::default());
    *session.sink.lock().unwrap() = sink.clone();
    let handlers = handlers(&session);
    notify(
        &handlers,
        "thread/started",
        json!({"thread":{"id":"parent"}}),
    );
    (session, sink, handlers)
}
fn notify(handlers: &JsonRpcHandlers, method: &str, params: Value) {
    (handlers.on_notification)(method.into(), params);
}
/// Starts `turn` and delivers its final answer.
fn start(handlers: &JsonRpcHandlers, turn: &str) {
    let params = json!({"threadId":"parent","turn":{"id":turn}});
    notify(handlers, "turn/started", params);
    final_item(handlers, turn);
}
fn final_item(handlers: &JsonRpcHandlers, turn: &str) {
    let item = json!({"id":format!("answer-{turn}"),"type":"agentMessage","phase":"final_answer","text":"answer"});
    let params = json!({"threadId":"parent","turnId":turn,"item":item});
    notify(handlers, "item/completed", params);
}
fn complete(handlers: &JsonRpcHandlers, turn: &str) {
    let params = json!({"threadId":"parent","turn":{"id":turn,"status":"completed"}});
    notify(handlers, "turn/completed", params);
}

#[path = "stop_tests.rs"]
mod stop_tests;

/// The turn each presentation update is for, and its state.
fn updates(sink: &Drawn) -> Vec<(String, PresentationState)> {
    let updates = sink.updates.lock().unwrap();
    let presentations = updates.iter().map(|update| &update.presentation);
    presentations
        .map(|p| (p.turn_id.clone(), p.state))
        .collect()
}

#[tokio::test]
async fn kill_or_exit_invalidates_the_delivered_final_of_the_unfinished_turn_alone() {
    let closed = (
        r#"["parent","closed"]"#.to_owned(),
        PresentationState::Completed,
    );
    let pending = (
        r#"["parent","pending"]"#.to_owned(),
        PresentationState::Invalid,
    );
    for (kill, events) in [
        (true, vec!["Completed", "Invalid"]),
        (false, vec!["Completed", "Invalid", "exit"]),
    ] {
        let (session, sink, handlers) = setup();
        start(&handlers, "closed");
        complete(&handlers, "closed");
        start(&handlers, "pending");
        let delivered = sink.messages.lock().unwrap().last().cloned().unwrap();
        assert!(delivered.2.unwrap().final_eligible);
        if kill {
            session.kill().await.unwrap();
        } else {
            (handlers.on_exit)(Some(1));
        }
        assert_eq!(*sink.events.lock().unwrap(), events);
        assert_eq!(updates(&sink), [closed.clone(), pending.clone()]);

        // Nothing the gone process still reports revives the turn.
        final_item(&handlers, "pending");
        complete(&handlers, "pending");
        assert_eq!(sink.messages.lock().unwrap().len(), 2, "kill {kill}");
        let late = updates(&sink).split_off(2);
        assert!(late.iter().all(|update| *update == pending), "{late:?}");
    }
}

#[test]
fn interrupted_command_and_streaming_answer_close_with_cancelled_presentation() {
    for (item, method, begun) in [
        (
            json!({"type":"commandExecution","id":"command","command":"sleep 60","status":"inProgress"}),
            "item/started",
            json!({"item":{"type":"commandExecution","id":"command","command":"sleep 60","status":"inProgress"}}),
        ),
        (
            json!({"type":"agentMessage","id":"partial","text":"Partial answer"}),
            "item/agentMessage/delta",
            json!({"itemId":"partial","delta":"Partial answer"}),
        ),
    ] {
        let (_session, sink, handlers) = setup();
        let params = json!({"threadId":"parent","turn":{"id":"pending"}});
        notify(&handlers, "turn/started", params);
        for (method, mut params) in [(method, begun), ("item/completed", json!({"item":item}))] {
            params["threadId"] = json!("parent");
            params["turnId"] = json!("pending");
            notify(&handlers, method, params);
        }
        let turn = json!({"id":"pending","status":"interrupted","items":[item]});
        notify(
            &handlers,
            "turn/completed",
            json!({"threadId":"parent","turn":turn}),
        );
        let updates = sink.updates.lock().unwrap();
        let last = &updates.last().unwrap().presentation;
        assert_eq!(last.state, PresentationState::Cancelled, "{item}");
        assert!(updates.iter().all(|u| !u.presentation.final_eligible));
        assert_eq!(sink.messages.lock().unwrap().len(), 1, "{item}");
    }
}
