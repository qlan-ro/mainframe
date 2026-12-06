use super::*;

#[test]
fn scalar_headers_and_trailing_newlines_round_trip() {
    for value in ["|", ">-", "a\n", "a\n\n", "plain"] {
        let parsed = parse_frontmatter(&build_frontmatter(&[("description", value)], "body"));
        assert_eq!(parsed.attributes["description"], value);
    }
}
