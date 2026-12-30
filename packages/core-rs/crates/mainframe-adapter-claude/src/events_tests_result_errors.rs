use super::*;

#[test]
fn a_failed_result_leads_with_its_last_error_and_lists_them_all() {
    let unchecked = "Auto mode could not check some actions Claude tried, so they did not run: Bash. To run them, try again or use another permission mode. [auto_mode_unchecked]";
    for (errors, detail) in [
        (json!([unchecked]), json!(unchecked)),
        (json!(["first", "last"]), json!("last\n\n- first\n- last")),
        (json!([]), Value::Null),
        (Value::Null, Value::Null),
    ] {
        let event =
            json!({"type": "result", "subtype": "success", "is_error": true, "errors": errors});
        let result = run([event]).all("on_result").remove(0);
        assert_eq!(result["subtype"], "success", "{errors}");
        assert_eq!(result["is_error"], true, "{errors}");
        assert_eq!(result["result"], detail, "{errors}");
    }
}

#[test]
fn a_turn_the_provider_cut_off_says_by_what_and_keeps_the_provider_s_words() {
    let limit = "You've hit your limit \u{b7} resets 3pm";
    let rejected = json!({"type": "rate_limit_event", "rate_limit_info":
        {"status": "rejected", "rateLimitType": "five_hour", "resetsAt": 1_789_999_999i64}});
    let signed_out = "Not logged in \u{b7} Please run /login";
    for (first, text, cut_off, detail) in [
        (
            Some(rejected),
            limit,
            json!({"by": "limit", "resetsAt": 1_789_999_999_000i64}),
            json!(limit),
        ),
        (
            None,
            signed_out,
            json!({"by": "signedOut"}),
            json!(signed_out),
        ),
        (None, "API Error: 500", Value::Null, Value::Null),
    ] {
        let answer = json!({"type": "assistant", "isApiErrorMessage": true, "message":
            {"id": "m", "role": "assistant", "content": [{"type": "text", "text": text}]}});
        let ended =
            json!({"type": "result", "subtype": "success", "is_error": true, "result": text});
        let events = first.into_iter().chain([answer, ended]);
        let result = run(events).all("on_result").remove(0);
        assert_eq!(result["cut_off"], cut_off, "{text}");
        assert_eq!(result["result"], detail, "{text}");
    }
}
