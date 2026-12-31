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

#[test]
fn the_file_links_rule_shows_a_path_with_a_space_in_angle_brackets() {
    let example = FILE_LINKS_PROMPT.split_once("](<").expect("an example").1;
    let (target, _) = example.split_once(">)").expect("a closed example");
    assert!(target.starts_with('/') && target.contains(' '), "{target}");
}
