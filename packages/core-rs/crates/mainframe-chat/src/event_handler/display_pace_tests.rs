use super::*;

const MS: Duration = Duration::from_millis(1);

#[test]
fn a_chat_rests_in_proportion_to_what_its_last_update_cost() {
    let now = Instant::now();
    for (case, cost, messages, rest) in [
        ("costly", 90 * MS, 7_000, Some(360 * MS)),
        ("cheap", 4 * MS, 7_000, None),
        ("capped", 30_000 * MS, 7_000, Some(1_000 * MS)),
        ("a short history on a busy machine", 90 * MS, 199, None),
    ] {
        let mut lane = Lane::default();
        lane.sent(now, cost, messages);
        assert_eq!(lane.rest(now), rest, "{case}");
        let later = now + rest.unwrap_or_default();
        assert_eq!(lane.rest(later), None, "{case}, later");
    }
}
