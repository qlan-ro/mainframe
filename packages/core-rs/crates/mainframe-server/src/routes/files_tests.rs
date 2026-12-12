use super::*;

#[test]
fn fuzzy_match_is_a_subsequence() {
    for (query, name, matches) in [
        ("hlo", "hello", true),
        ("abc", "aXbXc", true),
        ("xyz", "hello", false),
    ] {
        assert_eq!(
            search::fuzzy_match(query, name),
            matches,
            "{query} in {name}"
        );
    }
}

#[test]
fn a_limit_outside_its_range_is_clamped_or_defaulted() {
    for (raw, limit) in [
        (None, 50),
        (Some("30"), 30),
        (Some("0"), 50),
        (Some("9999"), 200),
        (Some("junk"), 50),
    ] {
        assert_eq!(parse_limit(raw, 50, 200), limit, "{raw:?}");
    }
}

#[test]
fn external_reads_are_blocked_from_secrets_only() {
    for path in [
        "/etc/shadow",
        "/etc/sudoers/extra",
        "/home/u/.ssh/id_rsa",
        "/home/u/.aws/credentials",
        "/home/u/.netrc",
        "/home/u/.gnupg/secring.gpg",
    ] {
        assert!(is_blocked_external(path), "{path}");
    }
    for path in ["/home/u/.aws/config", "/home/u/project/file.txt"] {
        assert!(!is_blocked_external(path), "{path}");
    }
}
