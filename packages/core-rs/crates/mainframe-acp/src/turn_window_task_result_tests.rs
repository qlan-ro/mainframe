use super::tests::{msg, reply, user};
use super::*;
use serde_json::json;

const DELIVERED: &str = "<mainframe-task-result task=\"task_1\" chat=\"chat_2\" status=\"completed\">done</mainframe-task-result>";

#[test]
fn a_turn_window_keeps_a_delivered_result_with_its_prompt() {
    let messages = [
        user("old"),
        user("current"),
        reply("work"),
        user(DELIVERED),
        reply("more"),
    ];
    assert_eq!(TurnIndex::new(&messages).start_before(messages.len(), 1), 1);
}

#[test]
fn classifies_user_containers() {
    for (message, expected) in [
        (user("prompt"), Some(UserContainer::Prompt)),
        (
            msg("steer", "user", json!({"steered": true})),
            Some(UserContainer::Steered),
        ),
        (
            msg("queue", "user", json!({"queued": true})),
            Some(UserContainer::Queued),
        ),
        (user(DELIVERED), Some(UserContainer::TaskResult)),
        (
            user(&format!("{DELIVERED}\n{DELIVERED}")),
            Some(UserContainer::TaskResult),
        ),
        (
            user(&format!("{DELIVERED}\nA question")),
            Some(UserContainer::Prompt),
        ),
        (reply(DELIVERED), None),
    ] {
        assert_eq!(user_container(&message), expected);
    }
}
