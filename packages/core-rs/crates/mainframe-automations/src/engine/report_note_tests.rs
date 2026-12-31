use super::is_nothing_new;

#[test]
fn only_a_bare_nothing_new_is_quiet() {
    for (answer, quiet) in [
        ("Nothing new.", true),
        ("  **nothing new**\n", true),
        ("Nothing new since Monday, but one is late.", false),
        ("One new pull request.", false),
        ("", false),
    ] {
        assert_eq!(is_nothing_new(answer), quiet, "{answer}");
    }
}
