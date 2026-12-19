//! Whether this daemon is someone's personal worker rather than a project
//! workspace or a dedicated shared bot, both configured from the environment.

const PROJECT_WORKER_VARS: [&str; 6] = [
    "MAINFRAME_WORKSPACE_ID",
    "MAINFRAME_QUEUE_CLOUD_URL",
    "MAINFRAME_WORKER_PROJECT_ID",
    "MAINFRAME_WORKER_ID",
    "MAINFRAME_SHARED_BOT_ID",
    "MAINFRAME_SHARED_PROJECT_ID",
];

/// `true` only when no project worker variable is set, even a partial one.
pub fn is_personal_worker(get: impl Fn(&str) -> Option<String>) -> bool {
    PROJECT_WORKER_VARS
        .iter()
        .all(|name| get(name).is_none_or(|value| value.trim().is_empty()))
}

#[must_use]
pub fn personal_worker_from_env() -> bool {
    is_personal_worker(|name| std::env::var(name).ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn any_project_worker_variable_makes_the_daemon_a_project_worker() {
        assert!(is_personal_worker(|_| None));
        assert!(is_personal_worker(|_| Some(" ".into())));
        for var in PROJECT_WORKER_VARS {
            let set = |name: &str| (name == var).then(|| "w1".to_owned());
            assert!(!is_personal_worker(set), "{var}");
        }
    }
}
