use super::*;
use crate::test_support::event_sink;

/// A panic elsewhere while the registry was locked must not disable panels.
#[test]
fn panels_register_and_unregister_after_the_lock_was_poisoned() {
    let (events, emit) = event_sink();
    let ui = UiContextImpl::new("todos", emit, None);
    let poisoned = std::thread::scope(|scope| {
        scope
            .spawn(|| {
                let _guard = ui.active_panel_ids.lock().unwrap();
                panic!("poison the panel registry");
            })
            .join()
    });
    assert!(poisoned.is_err());

    let first = ui.add_panel(UiZone::Fullview, "Tasks", None);
    let second = ui.add_panel(UiZone::RightTop, "Sidebar", None);
    ui.remove_panel(Some(&first));
    ui.remove_panel(None);

    let events = events.lock().unwrap();
    let seen: Vec<_> = events
        .iter()
        .map(|event| (&event["type"], &event["panelId"]))
        .collect();
    let (added, removed) = ("plugin.panel.registered", "plugin.panel.unregistered");
    let expected = [
        (added, &first),
        (added, &second),
        (removed, &first),
        (removed, &second),
    ];
    assert_eq!(seen.len(), expected.len());
    for ((kind, panel), expected) in seen.into_iter().zip(expected) {
        assert_eq!(
            (kind.as_str().unwrap(), panel.as_str().unwrap()),
            (expected.0, expected.1.as_str())
        );
    }
}
