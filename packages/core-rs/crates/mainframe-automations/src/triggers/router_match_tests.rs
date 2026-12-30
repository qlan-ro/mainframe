//! `match_event_triggers` on its own: which bindings one curated event fires, and
//! the values it hands them.

use crate::domain::scope::trigger_tokens;
use crate::domain::{AutomationEventName, EventTrigger, Trigger};
use crate::ports::{CompletedStatus, CuratedEvent};

use super::router::{EventTriggerBinding, match_event_triggers};

#[test]
fn an_automation_runs_once_per_chain() {
    let binding = |automation_id: &str, filter: Option<&str>| EventTriggerBinding {
        project_filter: None,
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
        let fired: Vec<String> = match_event_triggers(&bindings, &event, &|_| false)
            .into_iter()
            .map(|m| m.automation_id)
            .collect();
        assert_eq!(fired, expected, "{earlier:?} then {source}");
    }
}

#[test]
fn an_event_trigger_offers_exactly_the_values_its_event_delivers() {
    let completed = |status| CuratedEvent::AutomationCompleted {
        automation_id: "source".to_string(),
        run_id: "run".to_string(),
        status,
        result: "42".to_string(),
        chain: vec![],
    };
    let finished = CuratedEvent::SessionFinished {
        project_id: "p1".into(),
        chat_id: "chat".to_string(),
        reason: "completed".to_string(),
    };
    for (name, event) in [
        (AutomationEventName::SessionFinished, finished),
        (
            AutomationEventName::AutomationFinished,
            completed(CompletedStatus::Succeeded),
        ),
        (
            AutomationEventName::AutomationFailed,
            completed(CompletedStatus::Failed),
        ),
    ] {
        let binding = EventTriggerBinding {
            automation_id: "watcher".to_string(),
            trigger_id: "t".to_string(),
            project_filter: None,
            event: name,
            automation_filter: None,
        };
        let trigger = Trigger::Event(EventTrigger {
            project_id: None,
            id: "t".to_string(),
            event: name,
            automation_id: None,
        });
        let fired = match_event_triggers(&[binding], &event, &|_| false);
        let mut delivered: Vec<String> = fired[0]
            .tokens
            .as_object()
            .unwrap()
            .keys()
            .cloned()
            .collect();
        let mut offered: Vec<String> = trigger_tokens(&[trigger])
            .into_iter()
            .map(|token| token.output)
            .collect();
        delivered.sort();
        offered.sort();
        assert_eq!(offered, delivered, "{name:?}");
    }
}

#[test]
fn scoped_sessions_keep_legacy_watchers_and_skip_other_projects() {
    let binding = |project: Option<&str>| EventTriggerBinding {
        automation_id: project.unwrap_or("any").into(),
        trigger_id: "t".into(),
        event: AutomationEventName::SessionFinished,
        automation_filter: None,
        project_filter: project.map(str::to_owned),
    };
    let event = CuratedEvent::SessionFinished {
        chat_id: "session".into(),
        project_id: "alpha".into(),
        reason: "completed".into(),
    };
    let bindings = [binding(None), binding(Some("alpha")), binding(Some("beta"))];
    let matches = match_event_triggers(&bindings, &event, &|_| false);
    assert_eq!(
        matches
            .into_iter()
            .map(|m| m.automation_id)
            .collect::<Vec<_>>(),
        ["any", "alpha"]
    );
}
