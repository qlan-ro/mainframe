use super::*;

fn shape(diff: &str) -> Vec<(i64, i64, i64, i64, Vec<String>)> {
    parse_unified_diff(diff)
        .into_iter()
        .map(|h| (h.old_start, h.old_lines, h.new_start, h.new_lines, h.lines))
        .collect()
}

#[test]
fn parses_hunks() {
    let lines = |l: &[&str]| l.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    let cases = [
        ("empty diff has no hunks", "", vec![]),
        ("whitespace-only diff has no hunks", "   \n  ", vec![]),
        (
            "headerless diff is one default hunk",
            "+foo\n-bar",
            vec![(1, 0, 1, 0, lines(&["+foo", "-bar"]))],
        ),
        (
            "one header with counts",
            "@@ -1,3 +2,4 @@\n context\n+added",
            vec![(1, 3, 2, 4, lines(&[" context", "+added"]))],
        ),
        (
            "header without counts defaults them to one",
            "@@ -5 +6 @@\n-x",
            vec![(5, 1, 6, 1, lines(&["-x"]))],
        ),
        (
            "section text after the header is ignored",
            "@@ -1,1 +1,1 @@ fn foo() {\n-a\n+b",
            vec![(1, 1, 1, 1, lines(&["-a", "+b"]))],
        ),
        (
            "each header starts a hunk",
            "@@ -1,1 +1,1 @@\n-a\n@@ -10,2 +10,3 @@\n+b\n+c",
            vec![
                (1, 1, 1, 1, lines(&["-a"])),
                (10, 2, 10, 3, lines(&["+b", "+c"])),
            ],
        ),
    ];
    for (name, diff, expected) in cases {
        assert_eq!(shape(diff), expected, "{name}");
    }
}
