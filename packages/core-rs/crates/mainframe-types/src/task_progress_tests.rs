use super::*;
use serde_json::json;

#[test]
fn task_result_text_reads_bare_string_and_content_field() {
    assert_eq!(
        task_result_text(&json!("Task #9 created successfully: Ship it")),
        Some("Task #9 created successfully: Ship it")
    );
    assert_eq!(
        task_result_text(&json!({"content": "Task #9 created", "isError": false})),
        Some("Task #9 created")
    );
}

#[test]
fn task_result_text_none_without_text() {
    assert_eq!(task_result_text(&json!({"isError": false})), None);
    assert_eq!(task_result_text(&Value::Null), None);
    assert_eq!(task_result_text(&json!(42)), None);
}

#[test]
fn extract_task_id_from_bare_string() {
    assert_eq!(
        extract_task_id(&json!("Task #9 created successfully: Ship it")).as_deref(),
        Some("9")
    );
}

#[test]
fn extract_task_id_from_content_object() {
    assert_eq!(
        extract_task_id(
            &json!({"content": "Task #10 created successfully: Ship it", "isError": false})
        )
        .as_deref(),
        Some("10")
    );
}

#[test]
fn extract_task_id_none_when_absent() {
    assert_eq!(extract_task_id(&Value::Null), None);
    assert_eq!(
        extract_task_id(&json!({"content": "no id here", "isError": false})),
        None
    );
}

#[test]
fn task_id_in_skips_a_prefix_without_digits() {
    assert_eq!(task_id_in("Task #x failed, Task #7 created"), Some("7"));
    assert_eq!(task_id_in("Task #"), None);
    assert_eq!(task_id_in("Task #42"), Some("42"));
}
