use super::*;
use serde_json::json;

#[test]
fn reads_the_plan_and_its_end_from_the_id_token_or_says_why_not() {
    let login = |auth: serde_json::Value| {
        let claims = URL_SAFE_NO_PAD.encode(json!({ AUTH_CLAIMS: auth }).to_string());
        json!({ "tokens": { "id_token": format!("header.{claims}.signature") } }).to_string()
    };
    let end = "2026-09-07T10:11:11+00:00";
    for (raw, expected) in [
        (
            login(
                json!({ "chatgpt_plan_type": "prolite", "chatgpt_subscription_active_until": end }),
            ),
            Ok((Some("prolite"), Some(end))),
        ),
        (
            login(json!({ "chatgpt_plan_type": "plus" })),
            Ok((Some("plus"), None)),
        ),
        (
            r#"{"auth_mode":"apikey","OPENAI_API_KEY":"sk-test","tokens":null}"#.into(),
            Err("auth.json has no id_token"),
        ),
        (
            r#"{"tokens":{"id_token":"not-a-jwt"}}"#.into(),
            Err("id_token is not a JWT"),
        ),
    ] {
        let read = parse_auth_file(&raw).map(|s| (s.plan_type, s.active_until));
        let expected = expected.map(|(plan, end)| {
            (
                plan.map(str::to_owned),
                end.map(|end| end.parse::<DateTime<Utc>>().unwrap()),
            )
        });
        assert_eq!(read, expected, "{raw}");
    }
}
