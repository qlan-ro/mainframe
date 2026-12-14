use mainframe_background_tasks::kill::{KillError, KillOutcome, StopRefused, Via};
use serde_json::{Value, json};

use super::*;

fn stopped(warning: Option<&str>) -> Result<KillOutcome, KillError> {
    Ok(KillOutcome {
        via: Via::Signal,
        warning: warning.map(str::to_string),
    })
}

/// The reply a request gets: its result, or its error code and message.
fn reply(outcome: Outcome) -> Value {
    match reply_of(outcome) {
        Ok(result) => result,
        Err(error) => json!({ "code": error.code, "message": error.message }),
    }
}

fn notice(outcome: Outcome, replied: bool) -> Value {
    serde_json::to_value(notice_of(outcome, replied)).unwrap()
}

#[test]
fn a_stop_is_told_as_it_went_and_never_with_its_details() {
    let refused = KillError::Unreachable {
        stop_error: Some(StopRefused("pid 4242 refused".into())),
    };
    let survivors = KillError::Survivors { pids: vec![4242] };
    let rows = [
        // name, kill result, task still running, reply, notice to a request, notice to a child's cancel
        ("asked", stopped(None), true, json!({}), None, None),
        (
            "left processes",
            stopped(Some("pid 4242: EPERM")),
            true,
            json!({}),
            Some("warning"),
            Some("warning"),
        ),
        (
            "ended first",
            Err(KillError::NotFound),
            true,
            json!(-32602),
            None,
            None,
        ),
        (
            "recovered",
            Err(KillError::Recovered),
            true,
            json!(-32602),
            None,
            None,
        ),
        (
            "ended meanwhile",
            Err(survivors.clone()),
            false,
            json!(-32602),
            None,
            None,
        ),
        (
            "survived",
            Err(survivors),
            true,
            json!(-32603),
            None,
            Some("error"),
        ),
        (
            "refused",
            Err(refused),
            true,
            json!(-32603),
            None,
            Some("error"),
        ),
    ];
    for (name, result, running, code, to_request, to_child) in rows {
        let outcome = outcome(result, || running);
        let told = reply(outcome);
        assert_eq!(told.get("code").unwrap_or(&told), &code, "{name}");
        assert_eq!(
            notice(outcome, true)["severity"],
            json!(to_request),
            "{name}"
        );
        assert_eq!(
            notice(outcome, false)["severity"],
            json!(to_child),
            "{name}"
        );
        let everything = format!(
            "{told} {} {}",
            notice(outcome, true),
            notice(outcome, false)
        );
        for detail in ["4242", "EPERM", "refused"] {
            assert!(!everything.contains(detail), "{name}: {everything}");
        }
    }
}
