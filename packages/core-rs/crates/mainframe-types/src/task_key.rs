//! The name of the task a session was started for: `todo:<id>`,
//! `issue:<cloudProjectId>:<issueId>` or `today:<id>`.

const MAX_ID_CHARS: usize = 128;

/// The key of a private task.
pub fn todo_key(id: &str) -> String {
    format!("todo:{id}")
}

/// Whether `key` names a task the way every client writes it.
pub fn is_task_key(key: &str) -> bool {
    let parts: Vec<&str> = key.split(':').collect();
    match parts[..] {
        ["todo" | "today", id] => is_id(id),
        ["issue", project, issue] => is_id(project) && is_id(issue),
        _ => false,
    }
}

/// Whether everyone in the Cloud project knows the task by this key.
pub fn is_shared_task(key: &str) -> bool {
    key.starts_with("issue:")
}

fn is_id(id: &str) -> bool {
    !id.is_empty()
        && id.chars().count() <= MAX_ID_CHARS
        && !id.contains(|c: char| c.is_whitespace() || c.is_control())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_three_task_kinds_with_whole_ids_are_keys() {
        for key in ["todo:V1St_a-8", "issue:p1:i1", "today:t1"] {
            assert!(is_task_key(key), "{key}");
        }
        let long = todo_key(&"x".repeat(MAX_ID_CHARS + 1));
        for key in [
            "",
            "todo:",
            "todo:a:b",
            "issue:p1",
            "issue:p1:",
            "chat:1",
            "todo:a b",
            &long,
        ] {
            assert!(!is_task_key(key), "{key}");
        }
    }
}
