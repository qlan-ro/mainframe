//! The `run_once` baseline: a stale slot is made up only when it came due
//! after the automation's last save (create, edit or enable). A removed project
//! pauses its automations.

use chrono::{DateTime, Duration, Utc};
use chrono_tz::{America::New_York, UTC};

use crate::domain::OnMissed;

use super::sweep_tests::{
    SweepHarness, at, create, daily_definition, harness, harness_in, input, saved_at,
};

#[tokio::test]
async fn run_once_does_not_fire_a_slot_that_passed_before_the_automation_existed() {
    let h = harness().await;
    // Created at 15:00; today's 09:00 slot predates it.
    let id = create(&h, "a", daily_definition("t1", "09:00", OnMissed::RunOnce)).await;
    saved_at(&h, &id, at("2026-07-12T15:00:00+02:00")).await;

    h.sweeper.sweep(at("2026-07-12T15:00:30+02:00")).await;

    assert!(
        h.runs.list_runs(&id, 10).await.unwrap().is_empty(),
        "a slot from before the automation existed is not a missed run"
    );
}

#[tokio::test]
async fn run_once_makes_up_a_slot_missed_while_the_daemon_was_off() {
    let h = harness().await;
    let id = create(&h, "a", daily_definition("t1", "09:00", OnMissed::RunOnce)).await;
    // Swept the day before, then off over today's 09:00.
    h.sweeper.sweep(at("2026-07-11T09:00:30+02:00")).await;
    h.sweeper.sweep(at("2026-07-12T08:59:30+02:00")).await;

    h.sweeper.sweep(at("2026-07-12T15:00:30+02:00")).await;

    let runs = h.runs.list_runs(&id, 10).await.unwrap();
    assert_eq!(runs.len(), 2);
    assert!(
        runs.iter()
            .any(|r| r.checkpoint.trigger.scheduled_for.as_deref() == Some("2026-07-12T09:00:00"))
    );
}

fn two_hours_ago_utc() -> String {
    (Utc::now() - Duration::hours(2))
        .format("%H:%M")
        .to_string()
}

/// Sweeps 30 s after a real save stamp, then a day later: only the second
/// sweep finds a missed slot that came due after the save.
async fn assert_made_up_only_after_save(h: &SweepHarness, id: &str, saved_ms: i64) {
    let saved = DateTime::from_timestamp_millis(saved_ms)
        .unwrap()
        .fixed_offset();
    h.sweeper.sweep(saved + Duration::seconds(30)).await;
    assert!(
        h.runs.list_runs(id, 10).await.unwrap().is_empty(),
        "the slot came due before the save"
    );
    h.sweeper.sweep(saved + Duration::days(1)).await;
    assert_eq!(h.runs.list_runs(id, 10).await.unwrap().len(), 1);
}

#[tokio::test]
async fn run_once_ignores_a_slot_that_passed_while_disabled() {
    let h = harness_in(UTC).await;
    let definition = daily_definition("t1", &two_hours_ago_utc(), OnMissed::RunOnce);
    let id = h
        .automations
        .create(input("a", definition))
        .await
        .unwrap()
        .id;
    saved_at(&h, &id, (Utc::now() - Duration::days(10)).fixed_offset()).await;
    h.automations.set_enabled(&id, false).await.unwrap();

    let saved = h
        .automations
        .set_enabled(&id, true)
        .await
        .unwrap()
        .updated_at;

    assert_made_up_only_after_save(&h, &id, saved).await;
}

#[tokio::test]
async fn run_once_ignores_a_slot_that_passed_before_the_schedule_was_edited() {
    let h = harness_in(UTC).await;
    let definition = daily_definition("t1", "00:00", OnMissed::RunOnce);
    let id = h
        .automations
        .create(input("a", definition))
        .await
        .unwrap()
        .id;
    saved_at(&h, &id, (Utc::now() - Duration::days(10)).fixed_offset()).await;

    let base = h.automations.get(&id).await.unwrap().unwrap().updated_at;
    let edited = daily_definition("t1", &two_hours_ago_utc(), OnMissed::RunOnce);
    let saved = h.automations.update(&id, base, input("a", edited)).await;

    assert_made_up_only_after_save(&h, &id, saved.unwrap().updated_at).await;
}

fn utc_minute(ms: i64) -> String {
    DateTime::from_timestamp_millis(ms)
        .unwrap()
        .format("%H:%M")
        .to_string()
}

/// Sweeps 30 s after the save, which keeps a slot one minute before it fresh.
async fn assert_fresh_pre_save_slot_skipped(h: &SweepHarness, id: &str, saved_ms: i64) {
    let saved = DateTime::from_timestamp_millis(saved_ms)
        .unwrap()
        .fixed_offset();
    h.sweeper.sweep(saved + Duration::seconds(30)).await;
    assert!(
        h.runs.list_runs(id, 10).await.unwrap().is_empty(),
        "a slot from before the save fired inside the fresh window"
    );
}

#[tokio::test]
async fn a_fresh_slot_follows_the_last_save() {
    let h = harness().await;
    for (on_missed, saved, fires) in [
        (OnMissed::Skip, "2026-07-12T21:01:00+02:00", false),
        (OnMissed::RunOnce, "2026-07-12T21:01:00+02:00", false),
        (OnMissed::Skip, "2026-07-12T20:59:00+02:00", true),
        (OnMissed::RunOnce, "2026-07-12T20:59:00+02:00", true),
    ] {
        let id = create(&h, "a", daily_definition("t1", "21:00", on_missed)).await;
        saved_at(&h, &id, at(saved)).await;

        h.sweeper.sweep(at("2026-07-12T21:01:30+02:00")).await;

        let runs = h.runs.list_runs(&id, 10).await.unwrap().len();
        assert_eq!(runs, usize::from(fires), "{on_missed:?} saved at {saved}");
    }
}

#[tokio::test]
async fn a_fresh_slot_before_a_re_enable_does_not_fire() {
    let h = harness_in(UTC).await;
    let now = Utc::now().timestamp_millis();
    let definition = daily_definition("t1", &utc_minute(now - 60_000), OnMissed::RunOnce);
    let id = h
        .automations
        .create(input("a", definition))
        .await
        .unwrap()
        .id;
    h.automations.set_enabled(&id, false).await.unwrap();

    let saved = h
        .automations
        .set_enabled(&id, true)
        .await
        .unwrap()
        .updated_at;

    assert_fresh_pre_save_slot_skipped(&h, &id, saved).await;
}

#[tokio::test]
async fn a_fresh_slot_before_an_edit_does_not_fire() {
    let h = harness_in(UTC).await;
    let definition = daily_definition("t1", "00:00", OnMissed::RunOnce);
    let id = h
        .automations
        .create(input("a", definition))
        .await
        .unwrap()
        .id;
    let now = Utc::now().timestamp_millis();

    let base = h.automations.get(&id).await.unwrap().unwrap().updated_at;
    let edited = daily_definition("t1", &utc_minute(now - 60_000), OnMissed::RunOnce);
    let saved = h
        .automations
        .update(&id, base, input("a", edited))
        .await
        .unwrap()
        .updated_at;

    assert_fresh_pre_save_slot_skipped(&h, &id, saved).await;
}

#[tokio::test]
async fn a_removed_project_pauses_its_automation_until_it_is_added_again() {
    let h = harness().await;
    let id = create(&h, "a", daily_definition("t1", "21:00", OnMissed::Skip)).await;
    let write = async |sql: &'static str| {
        let written = h.db.call(move |conn| Ok(conn.execute_batch(sql)?));
        written.await.unwrap();
    };
    write("UPDATE automations SET project_id = 'p1'").await;

    h.sweeper.sweep(at("2026-07-12T21:01:00+02:00")).await;
    assert!(h.runs.list_runs(&id, 10).await.unwrap().is_empty());

    write(
        "INSERT INTO projects (id, name, path, created_at, last_opened_at)
         VALUES ('p1', 'p', '/p', 't', 't')",
    )
    .await;
    h.sweeper.sweep(at("2026-07-12T21:02:00+02:00")).await;
    assert_eq!(h.runs.list_runs(&id, 10).await.unwrap().len(), 1);
}

#[tokio::test]
async fn a_slot_in_the_hour_the_clock_skips_fires_when_that_hour_ends() {
    // New York goes from 02:00 to 03:00 on 8 March 2026.
    let h = harness_in(New_York).await;
    let id = create(&h, "a", daily_definition("t1", "02:30", OnMissed::Skip)).await;
    saved_at(&h, &id, at("2026-03-07T12:00:00-05:00")).await;

    h.sweeper.sweep(at("2026-03-08T03:01:00-04:00")).await;

    let runs = h.runs.list_runs(&id, 10).await.unwrap();
    assert_eq!(runs.len(), 1);
    assert_eq!(
        runs[0].checkpoint.trigger.scheduled_for.as_deref(),
        Some("2026-03-08T03:00:00")
    );
}
