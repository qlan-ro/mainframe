use super::*;

#[test]
fn clamp_matches_ts_logic() {
    use EffortLevel as E;
    for (case, requested, supported, default, expected) in [
        (
            "supported",
            E::High,
            &[E::Low, E::Medium, E::High][..],
            None,
            Some(E::High),
        ),
        (
            "default",
            E::Max,
            &[E::Low, E::Medium, E::High],
            Some(E::Medium),
            Some(E::Medium),
        ),
        (
            "highest below",
            E::High,
            &[E::Low, E::Medium],
            None,
            Some(E::Medium),
        ),
        (
            "lowest above",
            E::None,
            &[E::Medium, E::High],
            None,
            Some(E::Medium),
        ),
        ("empty", E::High, &[], None, None),
    ] {
        assert_eq!(
            clamp_effort_to_supported(requested, supported, default),
            expected,
            "{case}"
        );
    }
}
