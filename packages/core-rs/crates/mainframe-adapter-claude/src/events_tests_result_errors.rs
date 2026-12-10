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
