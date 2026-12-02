use super::tests::{msg, reply, user};
use super::*;
use serde_json::json;

const DELIVERED: &str = "<mainframe-task-result task=\"task_1\" chat=\"chat_2\" status=\"completed\">done</mainframe-task-result>";

#[test]
fn a_delivered_result_opens_a_turn_of_its_own() {
    let messages = [
        user("old"),
        user("current"),
        reply("work"),
        user(DELIVERED),
        reply("more"),
    ];
    let index = TurnIndex::new(&messages);
    assert_eq!(index.count(), 3);
    assert_eq!(index.start_before(messages.len(), 1), 3);
    assert_eq!(index.start_before(messages.len(), 2), 1);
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

#[test]
fn delivered_task_result_matches_desktop_text_and_whitespace_rules() {
    let fixtures = [
        (
            format!("\u{feff}{DELIVERED}\u{feff}"),
            UserContainer::TaskResult,
        ),
        (
            format!("\u{a0}{DELIVERED}\u{a0}"),
            UserContainer::TaskResult,
        ),
        (
            format!("{DELIVERED}\u{feff}{DELIVERED}"),
            UserContainer::TaskResult,
        ),
        (format!("Question: {DELIVERED}"), UserContainer::Prompt),
        (format!("{DELIVERED}\u{85}"), UserContainer::Prompt),
    ];
    let (head, tail) = DELIVERED.split_at(20);
    let mut with_image = user(head);
    with_image.content.insert(
        0,
        serde_json::from_value(json!({
            "type": "image", "mediaType": "image/png", "data": "AA=="
        }))
        .unwrap(),
    );
    with_image.content.extend(user(tail).content);
    assert_eq!(user_container(&with_image), Some(UserContainer::TaskResult));
    for (text, expected) in fixtures {
        assert_eq!(user_container(&user(&text)), Some(expected), "{text:?}");
    }
}
