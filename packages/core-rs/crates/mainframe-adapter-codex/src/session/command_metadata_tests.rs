use super::test_support::session;
use super::*;
use crate::item_types::CommandExecutionItem;

fn item(actions: Value) -> CommandExecutionItem {
    serde_json::from_value(json!({
        "id": "same", "command": "ls", "status": "completed", "commandActions": actions,
    }))
    .unwrap()
}

#[tokio::test]
async fn a_stopped_turns_command_metadata_reaches_no_later_command() {
    for kill in [false, true] {
        let session = session();
        {
            let mut state = session.state.lock().unwrap();
            state.thread_id = Some("parent".into());
            state.current_turn_id = Some("turn".into());
            for thread in ["parent", "child"] {
                let commands = &mut state.command_state;
                commands.start_turn(thread, "turn");
                commands.started(thread, Some("turn"), &item(json!([])));
            }
        }
        if kill {
            session.kill().await.unwrap();
        } else {
            session.interrupt().await.unwrap();
        }
        let commands = &mut session.state.lock().unwrap().command_state;
        for thread in ["parent", "child"] {
            commands.started(thread, Some("turn"), &item(json!([])));
            let mut completed = item(Value::Null);
            commands.complete(thread, Some("turn"), &mut completed);
            assert_eq!(completed.command_actions, None, "{thread}, kill {kill}");
            commands.start_turn(thread, "next");
            commands.complete(thread, Some("next"), &mut completed);
            assert_eq!(completed.command_actions, None, "{thread}, kill {kill}");
        }
    }
}
