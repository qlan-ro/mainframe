//! Model changes that need a new endpoint or context window must preserve live work.

use crate::segments::switch_rules::{SwitchError, is_default_model};

/// Whether moving from `current` to `requested` changes the stored model. The
/// default aliases name one choice, but an explicit one replaces an absent model.
pub(crate) fn model_changed(current: Option<&str>, requested: Option<&str>) -> bool {
    match requested {
        Some(m) => {
            current != Some(m)
                && !(is_default_model(Some(m)) && current.is_some() && is_default_model(current))
        }
        None => false,
    }
}

/// A requested model with every default alias spelled `"default"`.
pub(crate) fn canonical_model(model: String) -> String {
    if is_default_model(Some(&model)) {
        "default".into()
    } else {
        model
    }
}

/// The refusal when a respawn would end the session's `live_tasks`.
pub(crate) fn respawn_refusal(
    session_spawned: bool,
    live_tasks: usize,
    adapter_name: &str,
) -> Option<String> {
    (session_spawned && live_tasks > 0)
        .then(|| SwitchError::BackgroundWork(adapter_name.to_string()).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_aliases_against_the_stored_model() {
        assert!(model_changed(None, Some("default")));
        assert!(model_changed(None, Some("")));
        assert!(!model_changed(Some("default"), Some("default")));
        assert!(!model_changed(Some("default"), Some("")));
        assert!(!model_changed(Some("m1"), None));
        assert!(!model_changed(None, None));
        assert!(model_changed(Some("m1"), Some("m2")));
        assert!(model_changed(None, Some("m2")));
        assert!(model_changed(Some("m1"), Some("default")));
    }

    #[test]
    fn a_spawned_session_with_live_tasks_refuses_the_respawn() {
        assert_eq!(respawn_refusal(false, 3, "Claude"), None);
        assert_eq!(respawn_refusal(true, 0, "Claude"), None);
        let refusal = respawn_refusal(true, 1, "Claude").unwrap();
        assert!(refusal.starts_with("Claude is still running background agents or commands"));
    }
}
