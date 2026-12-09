use super::*;
use serde_json::json;

#[test]
fn extract_task_id_reads_strings_and_content_objects() {
    for (case, result, expected) in [
        (
            "bare string",
            json!("Task #9 created successfully: Ship it"),
            Some("9"),
        ),
        (
            "content object",
            json!({"content": "Task #10 created", "isError": false}),
            Some("10"),
        ),
        (
            "no id",
            json!({"content": "no id here", "isError": false}),
            None,
        ),
        ("no text", json!({"isError": false}), None),
        ("null", Value::Null, None),
        ("number", json!(42), None),
    ] {
        assert_eq!(extract_task_id(&result).as_deref(), expected, "{case}");
    }
    assert_eq!(task_id_in("Task #x failed, Task #7 created"), Some("7"));
    assert_eq!(task_id_in("Task #"), None);
    assert_eq!(task_id_in("Task #42"), Some("42"));
}
