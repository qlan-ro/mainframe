use super::*;

fn delay(ago: Duration, took: Duration) -> Duration {
    let now = Instant::now();
    let started = now - ago;
    refresh_delay(Some(LastRefresh { started, took }), now)
}

#[test]
fn a_turn_soon_after_a_refresh_waits_out_the_interval() {
    assert_eq!(refresh_delay(None, Instant::now()), REFRESH_DELAY);
    let quick = MIN_REFRESH_INTERVAL / (2 * COST_SPACING);
    assert_eq!(
        delay(MIN_REFRESH_INTERVAL / 4, quick),
        MIN_REFRESH_INTERVAL - MIN_REFRESH_INTERVAL / 4
    );
    assert_eq!(delay(MIN_REFRESH_INTERVAL * 2, quick), REFRESH_DELAY);
}

#[test]
fn a_chat_slow_to_refresh_waits_longer_up_to_the_cap() {
    let slow = MIN_REFRESH_INTERVAL / COST_SPACING * 3;
    let spaced = delay(MIN_REFRESH_INTERVAL, slow);
    assert_eq!(spaced, slow * COST_SPACING - MIN_REFRESH_INTERVAL);
    let endless = delay(Duration::ZERO, Duration::from_secs(3600));
    assert_eq!(endless, MAX_REFRESH_INTERVAL);
}
