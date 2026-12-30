//! What becomes of the times a schedule missed, and what the person is told.

use crate::domain::OnMissed;
use crate::store::{AutomationLateStart, MissReason, MissedRun};

use super::sweep_tests::{SweepHarness, at, create, daily_definition, harness};

fn ms(time: &str) -> i64 {
    at(time).timestamp_millis()
}

/// Mainframe starts at 2:00, and the computer then sleeps until 10:47.
async fn sleep_through_the_night(h: &SweepHarness) {
    h.sweeper.sweep(at("2026-07-12T02:00:00+02:00")).await;
    h.sweeper.sweep(at("2026-07-12T10:47:00+02:00")).await;
    h.sweeper.sweep(at("2026-07-12T10:47:30+02:00")).await;
}

async fn late_starts(h: &SweepHarness, id: &str) -> Vec<Option<AutomationLateStart>> {
    let runs = h.runs.list_runs(id, 10).await.unwrap();
    runs.into_iter()
        .map(|run| run.checkpoint.trigger.late)
        .collect()
}

#[tokio::test]
async fn an_automation_that_missed_several_times_starts_once_and_says_why() {
    let h = harness().await;
    let mut definition = daily_definition("t1", "03:30", OnMissed::RunOnce);
    let second = daily_definition("t2", "06:00", OnMissed::RunOnce);
    definition.triggers.extend(second.triggers);
    let id = create(&h, "a", definition).await;

    sleep_through_the_night(&h).await;

    let late = |due: &str, reason| {
        let due_at = ms(due);
        Some(AutomationLateStart {
            due_at,
            reason: Some(reason),
        })
    };
    let tonight = late("2026-07-12T06:00:00+02:00", MissReason::Asleep);
    let before_the_start = late("2026-07-11T06:00:00+02:00", MissReason::Off);
    assert_eq!(late_starts(&h, &id).await, [tonight, before_the_start]);
}

#[tokio::test]
async fn a_run_on_time_makes_up_for_an_earlier_missed_one() {
    let h = harness().await;
    let mut definition = daily_definition("t1", "03:30", OnMissed::RunOnce);
    let second = daily_definition("t2", "10:45", OnMissed::RunOnce);
    definition.triggers.extend(second.triggers);
    let id = create(&h, "a", definition).await;

    sleep_through_the_night(&h).await;

    let starts = late_starts(&h, &id).await;
    assert_eq!(starts.len(), 2, "yesterday's and one this morning");
    assert_eq!(starts[0], None);
}

#[tokio::test]
async fn a_skipped_time_is_kept_with_its_reason() {
    let h = harness().await;
    let id = create(&h, "a", daily_definition("t1", "03:30", OnMissed::Skip)).await;

    sleep_through_the_night(&h).await;
    assert!(late_starts(&h, &id).await.is_empty());
    let missed = async || h.automations.get(&id).await.unwrap().unwrap().missed;
    let night = MissedRun {
        due_at: ms("2026-07-12T03:30:00+02:00"),
        reason: Some(MissReason::Asleep),
    };
    assert_eq!(missed().await, Some(night));
}

#[tokio::test]
async fn a_time_before_mainframe_started_was_missed_because_it_was_off() {
    let h = harness().await;
    let id = create(&h, "a", daily_definition("t1", "03:30", OnMissed::RunOnce)).await;
    h.sweeper.sweep(at("2026-07-12T10:47:00+02:00")).await;
    let reasons: Vec<_> = late_starts(&h, &id)
        .await
        .into_iter()
        .map(|late| late.unwrap().reason)
        .collect();
    assert_eq!(reasons, [Some(MissReason::Off)]);
}
