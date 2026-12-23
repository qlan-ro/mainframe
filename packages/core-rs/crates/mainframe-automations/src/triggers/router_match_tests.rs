//! `match_event_triggers` on its own: which bindings one curated event fires.

use crate::domain::AutomationEventName;
use crate::ports::{CompletedStatus, CuratedEvent};

use super::router::{EventTriggerBinding, match_event_triggers};

#[test]
fn an_automation_runs_once_per_chain() {
    let binding = |automation_id: &str, filter: Option<&str>| EventTriggerBinding {
        automation_id: automation_id.to_string(),
        trigger_id: "t".to_string(),
        event: AutomationEventName::AutomationFinished,
        automation_filter: filter.map(str::to_string),
    };
    let bindings = [
        binding("loop", None),
        binding("self-named", Some("self-named")),
        binding("watcher", Some("loop")),
        binding("watcher", None),
    ];
    for (earlier, source, expected) in [
        (vec![], "loop", vec!["watcher"]),
        (vec![], "self-named", vec!["loop", "watcher"]),
        (vec!["watcher"], "loop", vec![]),
        (vec!["loop", "watcher"], "self-named", vec![]),
    ] {
        let event = CuratedEvent::AutomationCompleted {
            automation_id: source.to_string(),
            run_id: format!("{source}-run"),
            status: CompletedStatus::Succeeded,
            result: String::new(),
            chain: earlier.iter().map(ToString::to_string).collect(),
        };
        let fired: Vec<String> = match_event_triggers(&bindings, &event)
            .into_iter()
            .map(|m| m.automation_id)
            .collect();
        assert_eq!(fired, expected, "{earlier:?} then {source}");
    }
}
