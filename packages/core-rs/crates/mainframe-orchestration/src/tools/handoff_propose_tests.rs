use serde_json::json;

use super::*;
use crate::input::golden::{fixture_keys, schema_properties};

#[test]
fn schema_matches_the_input_struct() {
    let accept =
        json!({ "specialist": "Finch", "worker": "Studio", "question": "Check the dates" });
    assert_eq!(
        schema_properties(&definition().input_schema),
        fixture_keys(&accept)
    );
    assert!(parse_args::<Input>(accept).is_ok());
}

#[test]
fn rejects_inputs_that_choose_the_home_or_skip_review() {
    let cases = [
        (
            "home",
            json!({ "specialist": "Finch", "question": "Q", "homeChatId": "other" }),
        ),
        (
            "approve",
            json!({ "specialist": "Finch", "question": "Q", "approved": true }),
        ),
        (
            "blank question",
            json!({ "specialist": "Finch", "question": " " }),
        ),
        (
            "blank specialist",
            json!({ "specialist": "", "question": "Q" }),
        ),
        (
            "long name",
            json!({ "specialist": "n".repeat(65), "question": "Q" }),
        ),
    ];
    for (name, args) in cases {
        assert!(parse_args::<Input>(args).is_err(), "{name}");
    }
}
