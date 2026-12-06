use super::*;

#[test]
fn malformed_task_ids_do_not_mutate_tasks() {
    let s = crate::events::tests::session();
    for id in [Value::Null, serde_json::json!(""), serde_json::json!(42)] {
        let event = serde_json::json!({"task_id": id});
        handle_task_started(&s, &event, &crate::session::NullSink);
        assert!(s.state.lock_recover().active_tasks.is_empty());
    }
}

#[test]
fn malformed_task_notification_cannot_finish_an_empty_key() {
    let s = crate::events::tests::session();
    let started = serde_json::json!({"task_id": "valid", "task_type": "local_bash"});
    handle_task_started(&s, &started, &crate::session::NullSink);
    {
        let mut state = s.state.lock_recover();
        let task = state.active_tasks.remove("valid").unwrap();
        state.active_tasks.insert(String::new(), task);
    }
    let completed = serde_json::json!({"status": "completed"});
    handle_task_notification(&s, &completed);
    assert!(s.state.lock_recover().active_tasks.contains_key(""));
}
