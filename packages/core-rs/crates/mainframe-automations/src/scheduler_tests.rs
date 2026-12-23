//! Pure schedule computation: SchedulePattern → cron (local time),
//! latest-at-or-before across day and DST edges. Tests
//! pin a named tz (America/New_York; DST 2026: Mar 8 spring-forward, Nov 1
//! fall-back) because prod runs in the machine's local tz.

use chrono::{DateTime, TimeZone, Timelike};
use chrono_tz::America::New_York;
use chrono_tz::Tz;

use crate::domain::{
    DailySchedule, EveryNHoursSchedule, OnceSchedule, SchedulePattern, WeekdaysSchedule,
    WeeklySchedule,
};
use crate::scheduler::{compile_schedule, latest_occurrence_at_or_before, scheduled_for_string};

fn daily(at: &str) -> SchedulePattern {
    SchedulePattern::Daily(DailySchedule { at: at.to_string() })
}

fn weekdays(at: &str) -> SchedulePattern {
    SchedulePattern::Weekdays(WeekdaysSchedule { at: at.to_string() })
}

fn weekly(days: Vec<u8>, at: &str) -> SchedulePattern {
    SchedulePattern::Weekly(WeeklySchedule {
        days,
        at: at.to_string(),
    })
}

fn every(n: u32) -> SchedulePattern {
    SchedulePattern::EveryNHours(EveryNHoursSchedule { n })
}

fn once(at: &str) -> SchedulePattern {
    SchedulePattern::Once(OnceSchedule { at: at.to_string() })
}

fn ny(y: i32, m: u32, d: u32, h: u32, min: u32) -> DateTime<Tz> {
    New_York
        .with_ymd_and_hms(y, m, d, h, min, 0)
        .single()
        .unwrap()
}

#[test]
fn compiles_patterns_to_local_cron_expressions() {
    assert_eq!(compile_schedule(&daily("21:00")).unwrap(), "0 21 * * *");
    assert_eq!(
        compile_schedule(&weekdays("06:30")).unwrap(),
        "30 6 * * 1-5"
    );
    assert_eq!(
        compile_schedule(&weekly(vec![1, 3], "09:15")).unwrap(),
        "15 9 * * 1,3"
    );
    assert_eq!(compile_schedule(&every(6)).unwrap(), "0 */6 * * *");
}

#[test]
fn every_n_hours_must_evenly_divide_24() {
    let err = compile_schedule(&every(5)).unwrap_err();
    assert_eq!(
        err.to_string(),
        "every_n_hours 'n' (5) must evenly divide 24"
    );
    assert!(compile_schedule(&every(0)).is_err());
    for n in [1, 2, 3, 4, 6, 8, 12, 24] {
        assert!(compile_schedule(&every(n)).is_ok(), "n={n} is a divisor");
    }
}

#[test]
fn malformed_at_times_are_errors_not_panics() {
    for bad in ["25:00", "07:61", "seven", "", "7", "07:0x"] {
        assert!(
            compile_schedule(&daily(bad)).is_err(),
            "'{bad}' should be rejected"
        );
    }
}

#[test]
fn the_latest_slot_is_on_the_wall_clock_across_day_and_dst_edges() {
    // 2026-07-12 is a Sunday; the clocks change on 2026-03-08 and 2026-11-01.
    for (name, pattern, now, expected) in [
        (
            "before today's slot",
            daily("21:00"),
            ny(2026, 7, 12, 10, 0),
            ny(2026, 7, 11, 21, 0),
        ),
        (
            "exactly on the slot",
            daily("21:00"),
            ny(2026, 7, 12, 21, 0),
            ny(2026, 7, 12, 21, 0),
        ),
        (
            "a 23 h day",
            daily("21:00"),
            ny(2026, 3, 8, 22, 0),
            ny(2026, 3, 8, 21, 0),
        ),
        (
            "a 25 h day",
            daily("21:00"),
            ny(2026, 11, 1, 22, 0),
            ny(2026, 11, 1, 21, 0),
        ),
        (
            "a time the clocks skip",
            daily("02:30"),
            ny(2026, 3, 8, 3, 15),
            ny(2026, 3, 8, 3, 0),
        ),
        (
            "weekdays on a Sunday",
            weekdays("06:00"),
            ny(2026, 7, 12, 12, 0),
            ny(2026, 7, 10, 6, 0),
        ),
        (
            "weekly the day before",
            weekly(vec![3], "09:30"),
            ny(2026, 7, 14, 23, 0),
            ny(2026, 7, 8, 9, 30),
        ),
        (
            "every 6 h past midnight",
            every(6),
            ny(2026, 7, 13, 0, 30),
            ny(2026, 7, 13, 0, 0),
        ),
        (
            "every 6 h after fall-back",
            every(6),
            ny(2026, 11, 1, 6, 30),
            ny(2026, 11, 1, 6, 0),
        ),
    ] {
        let latest = latest_occurrence_at_or_before(&pattern, &now).unwrap();
        assert_eq!(latest, Some(expected), "{name}");
    }
}

#[test]
fn once_offers_one_frozen_slot_from_its_instant_onwards() {
    let at = "2026-08-14T09:00";
    assert!(
        latest_occurrence_at_or_before(&once(at), &ny(2026, 8, 14, 8, 59))
            .unwrap()
            .is_none(),
        "nothing to offer before the instant"
    );
    let on_time = latest_occurrence_at_or_before(&once(at), &ny(2026, 8, 14, 9, 0))
        .unwrap()
        .unwrap();
    let much_later = latest_occurrence_at_or_before(&once(at), &ny(2026, 9, 1, 0, 0))
        .unwrap()
        .unwrap();
    assert_eq!(on_time, ny(2026, 8, 14, 9, 0));
    assert_eq!(much_later, on_time, "the slot never moves");
    // Every later sweep derives the same dedup key, so the run row rejects the re-offer.
    assert_eq!(scheduled_for_string(&much_later), "2026-08-14T09:00:00");
}

#[test]
fn once_in_the_spring_forward_gap_snaps_like_the_repeating_patterns() {
    let latest = latest_occurrence_at_or_before(&once("2026-03-08T02:30"), &ny(2026, 3, 9, 0, 0))
        .unwrap()
        .unwrap();
    assert_eq!(latest.hour(), 3, "gap time snaps forward to 03:00 EDT");
    assert_eq!(latest.minute(), 0);
}

#[test]
fn once_has_no_cron_form_and_rejects_malformed_timestamps() {
    assert!(compile_schedule(&once("2026-08-14T09:00")).is_err());
    for bad in [
        "2026-08-14",
        "2026-08-14 09:00",
        "not-a-time",
        "",
        "2026-13-01T09:00",
    ] {
        assert!(
            latest_occurrence_at_or_before(&once(bad), &ny(2026, 8, 14, 9, 0)).is_err(),
            "'{bad}' should be rejected"
        );
    }
}

#[test]
fn scheduled_for_uses_the_naive_local_form() {
    // `YYYY-MM-DDTHH:mm:ss`, no timezone suffix — the dedup key
    // `<triggerId>|<scheduledFor>` must match keys already persisted.
    assert_eq!(
        scheduled_for_string(&ny(2026, 7, 12, 21, 0)),
        "2026-07-12T21:00:00"
    );
    assert_eq!(
        scheduled_for_string(&ny(2026, 1, 2, 3, 4)),
        "2026-01-02T03:04:00"
    );
}
