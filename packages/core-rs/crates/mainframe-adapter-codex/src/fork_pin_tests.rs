use super::*;
use serde_json::json;

/// `(turn id, status, the id of its user message)`
type Turn = (&'static str, &'static str, &'static str);

#[test]
fn a_fork_pins_the_last_settled_turn_or_the_one_before_its_cut() {
    let [one, two, three]: [Turn; 3] = [
        ("t1", "completed", "m1"),
        ("t2", "completed", "m2"),
        ("t3", "inProgress", "m3"),
    ];
    let live: Turn = ("t1", "inProgress", "m1");
    let pinned = |id: &str| Ok(Some(id.to_string()));
    let not_found = |reason: &str| Err(ForkPinError::PointNotFound(reason.into()));
    let no_such_point = not_found(FORK_CUT_NOT_FOUND_REASON);
    let cases: [(&str, &[Turn], Option<&str>, _); 10] = [
        ("all settled", &[one, two], None, pinned("t2")),
        (
            "a live tail is skipped",
            &[one, two, three],
            None,
            pinned("t2"),
        ),
        ("nothing settled", &[live], None, Ok(None)),
        ("no turns", &[], None, Ok(None)),
        (
            "cut at the last turn",
            &[one, two, three],
            Some("m3"),
            pinned("t2"),
        ),
        (
            "a later live turn is no obstacle",
            &[one, two, three],
            Some("m2"),
            pinned("t1"),
        ),
        (
            "cut at the first turn",
            &[one, two],
            Some("m1"),
            not_found("Nothing before this message to fork"),
        ),
        (
            "unknown message",
            &[one],
            Some("nope"),
            no_such_point.clone(),
        ),
        (
            "unknown message, no turns",
            &[],
            Some("nope"),
            no_such_point.clone(),
        ),
        (
            "a live turn before the cut",
            &[live, two],
            Some("m2"),
            no_such_point,
        ),
    ];
    for (name, turns, cut, expected) in cases {
        let turns: Vec<ThreadReadTurn> = turns
            .iter()
            .map(|(id, status, message)| {
                let prompt = json!({"type":"userMessage","id":message,"text":"hi"});
                let turn = json!({"id":id,"status":status,"items":[prompt]});
                serde_json::from_value(turn).unwrap()
            })
            .collect();
        let cut = cut.map(|id| ForkCut {
            vendor_message_id: id.into(),
        });
        let pin = pinned_turn_id(Some(&turns), cut.as_ref());
        assert_eq!(pin, expected, "{name}");
    }
}

#[test]
fn a_thread_codex_cannot_find_has_no_transcript_to_pin() {
    let missing = ForkPinError::TranscriptMissing;
    for (message, expected) in [
        ("thread not loaded: abc-123", missing.clone()),
        ("no rollout found for thread id abc-123", missing),
        ("boom", ForkPinError::Failed("boom".into())),
    ] {
        assert_eq!(map_pin_error(message), expected, "{message}");
    }
}
