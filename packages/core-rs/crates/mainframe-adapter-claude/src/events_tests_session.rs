//! `system`, control, `result` and rate-limit events: what the CLI reports
//! about the turn and the process.

use super::*;
use mainframe_adapter_api::AdapterSession;
use mainframe_adapter_api::adapter::InputQuiescence::{Busy, Quiet};
use mainframe_types::settings::PermissionMode::{Auto, Default as Ask, Plan};

const ABORTED: &str = "error_during_execution";

fn system(subtype: &str, fields: Value) -> Value {
    with(json!({"type": "system", "subtype": subtype}), fields)
}

fn state(state: &str) -> Value {
    system("session_state_changed", json!({"state": state}))
}

#[test]
fn session_and_control_events_reach_only_their_callbacks() {
    let usage = json!({"totalTokens": 380_000, "maxTokens": 400_000, "percentage": 95.0});
    let mut no_categories = usage.clone();
    no_categories["categories"] = json!([]);
    let reply = |response| json!({"type": "control_response", "response": {"subtype": "success", "request_id": "unknown", "response": response}});
    let cancel = |id: Value| json!({"type": "control_cancel_request", "request_id": id});
    let no_window = json!({"type": "rate_limit_event", "rate_limit_info": {"status": "allowed", "rateLimitType": "five_hour"}});
    let child_result = json!({"type": "result", "subtype": "success", "total_cost_usd": 0.001, "parent_tool_use_id": "toolu_1"});
    #[rustfmt::skip]
    let cases = [
        ("init", system("init", json!({"session_id": "s1"})), vec![("on_init", json!("s1"))]),
        ("init with its commands", system("init", json!({"session_id": "s1", "slash_commands": ["review"]})), vec![("on_init", json!("s1")), ("on_available_commands", json!(["review"]))]),
        ("api error", system("api_error", json!({"error": "{status: 529}", "retryAttempt": 1, "maxRetries": 10})), vec![("on_api_retry", json!([1, "{status: 529}"]))]),
        ("compacting", system("status", json!({"status": "compacting"})), vec![("on_compact_start", Value::Null)]),
        ("compacted", system("compact_boundary", json!({"uuid": "compact"})), vec![("on_compact", json!("compact"))]),
        ("cancelled prompt", cancel(json!("req_7")), vec![("on_permission_cancelled", json!("req_7"))]),
        ("cancel without an id", cancel(Value::Null), vec![]),
        ("cancel with an empty id", cancel(json!("")), vec![]),
        ("context usage", reply(usage.clone()), vec![("on_context_usage", usage.clone())]),
        ("context usage without categories", reply(no_categories), vec![("on_context_usage", usage)]),
        ("reply to an unknown request", reply(Value::Null), vec![]),
        ("rate limit without a utilization", no_window, vec![]),
        ("sub-agent result", child_result, vec![]),
        ("unknown type", json!({"type": "stream_event"}), vec![]),
    ];
    for (case, event, expected) in cases {
        assert_eq!(reached(event), expected, "{case}");
    }
}

/// Claude clears `compacting` before it streams the boundary; `None` is an exit.
#[test]
fn a_compaction_ends_without_a_boundary_only_once_the_stream_moves_on() {
    let start = Some(system("status", json!({"status": "compacting"})));
    let reset = Some(system("status", json!({"status": null})));
    let boundary = Some(system("compact_boundary", json!({"uuid": "boundary"})));
    let hook = Some(system(
        "hook_response",
        json!({"hook_event": "SessionStart"}),
    ));
    let output = Some(json!({"type": "stream_event"}));
    let started = ("on_compact_start", Value::Null);
    let cleared = ("on_compact_reset", Value::Null);
    let done = ("on_compact", json!("boundary"));
    #[rustfmt::skip]
    let cases = [
        ("exit while active", vec![None], vec![cleared.clone()]),
        ("exit after the status cleared", vec![reset.clone(), None], vec![cleared.clone()]),
        ("boundary after the status cleared", vec![reset.clone(), hook, boundary.clone(), None], vec![done.clone()]),
        ("boundary while active", vec![boundary, None], vec![done]),
        ("output after the status cleared", vec![reset.clone(), output.clone(), output, None], vec![cleared.clone()]),
        ("a new start after the status cleared", vec![reset, start.clone(), None], vec![cleared.clone(), started.clone(), cleared]),
    ];
    for (case, events, expected) in cases {
        let (session, sink) = (session(), RecordingSink::default());
        for event in [start.clone()]
            .into_iter()
            .chain(events)
            .chain([start.clone()])
        {
            match event {
                Some(event) => feed(&session, &sink, event),
                None => session.process_exited(&sink),
            }
        }
        let expected: Vec<_> = [started.clone()]
            .into_iter()
            .chain(expected)
            .chain([started.clone()])
            .collect();
        assert_eq!(sink.0.into_inner().unwrap(), expected, "{case}");
    }
}

#[test]
fn every_suggestion_is_kept_and_only_the_readable_ones_can_be_granted() {
    let rule = json!({
        "type": "addRules", "rules": [{"toolName": "Bash", "ruleContent": "ls *"}],
        "behavior": "allow", "destination": "localSettings"
    });
    let bypass = json!({"type": "setMode", "mode": "bypassPermissions", "destination": "session"});
    let unreadable = json!({"type": "addRules"});
    for (sent, kept, grantable) in [
        (
            json!([bypass, rule]),
            json!([bypass, rule]),
            vec![false, true],
        ),
        (Value::Null, json!([]), vec![]),
        (unreadable.clone(), json!([unreadable]), vec![false]),
    ] {
        let request = json!({
            "subtype": "can_use_tool", "tool_name": "Bash", "tool_use_id": "tu_8",
            "input": {}, "permission_suggestions": sent
        });
        let event = json!({"type": "control_request", "request_id": "req_8", "request": request});
        let asked = run([event]).all("on_permission");
        assert_eq!(asked[0]["request"]["suggestions"], kept, "{sent}");
        assert_eq!(asked[0]["grantable"], json!(grantable), "{sent}");
    }
}

#[test]
fn a_result_carries_its_totals_and_the_parents_context_size() {
    let finished = |usage| json!({"type": "result", "subtype": "success", "total_cost_usd": 0.002, "usage": usage});
    let frame = |parent, tokens| {
        json!({"type": "assistant", "parent_tool_use_id": parent,
            "message": {"content": [], "usage": {"input_tokens": tokens, "cache_read_input_tokens": 1}}})
    };
    let reported = json!({"input_tokens": 200, "output_tokens": 80});
    #[rustfmt::skip]
    let cases = [
        ("its own usage", vec![finished(reported)], (200, 80), Value::Null),
        ("the parent's last frame", vec![frame(Value::Null, 80_000), frame(json!("child"), 2000), finished(Value::Null)], (80_001, 0), json!(80_001)),
        ("saturated", vec![frame(Value::Null, i64::MAX), finished(Value::Null)], (i64::MAX, 0), json!(i64::MAX)),
        ("saturated in the result", vec![finished(json!({"input_tokens": i64::MAX, "cache_read_input_tokens": 1}))], (i64::MAX, 0), Value::Null),
    ];
    for (case, events, (input, output), context) in cases {
        let result = run(events).all("on_result").remove(0);
        assert_eq!(result["total_cost_usd"], 0.002, "{case}");
        assert_eq!(result["subtype"], "success", "{case}");
        assert_eq!(result["usage"]["input_tokens"], input, "{case}");
        assert_eq!(result["usage"]["output_tokens"], output, "{case}");
        assert_eq!(result["contextTokens"], context, "{case}");
    }
}

#[test]
fn missing_or_invalid_cost_is_distinct_from_zero() {
    for (case, value, expected) in [
        ("missing", None, Value::Null),
        ("negative", Some(json!(-1)), Value::Null),
        ("invalid", Some(json!("unknown")), Value::Null),
        ("reset", Some(json!(0)), json!(0.0)),
    ] {
        let mut event = json!({"type": "result", "subtype": "success"});
        if let Some(value) = value {
            event["total_cost_usd"] = value;
        }
        let result = run(vec![event]).all("on_result").remove(0);
        assert_eq!(result["total_cost_usd"], expected, "{case}");
    }
}

#[test]
fn a_result_acknowledges_every_input_uuid_with_any_origin() {
    let sink = run([json!({
        "type": "result", "subtype": "success", "origin": {"kind": "task-notification"},
        "user_message_uuid": "between-turn", "user_message_uuids": ["between-turn", "batched"]
    })]);
    assert_eq!(sink.all("on_queued_processed"), ["between-turn", "batched"]);
}

#[test]
fn only_the_abort_that_follows_a_rejection_is_an_interruption() {
    let denial = json!({
        "type": "user", "tool_result_meta": [{"id": "edit", "non_execution_kind": "user-rejected"}],
        "message": {"content": [{"type": "tool_result", "tool_use_id": "edit", "is_error": true, "content": "Leave it."}]}
    });
    let notice = json!({"type": "user", "uuid": "stop", "message": {"content": "[Request interrupted by user for tool use]  "}});
    let reply = assistant(json!([{"type": "text", "text": "Understood."}]));
    let end = |reason| json!({"type": "result", "subtype": ABORTED, "is_error": true, "terminal_reason": reason});
    let abort = end("aborted_tools");
    for (case, events, expected) in [
        (
            "denied, then a later abort",
            vec![denial.clone(), notice, abort.clone(), abort.clone()],
            vec!["interrupted", ABORTED],
        ),
        (
            "answered after the denial",
            vec![denial.clone(), reply, abort],
            vec![ABORTED],
        ),
        (
            "failed after the denial",
            vec![denial, end("api_error")],
            vec![ABORTED],
        ),
    ] {
        let results = run(events).all("on_result");
        let subtypes: Vec<_> = results.iter().map(|result| &result["subtype"]).collect();
        assert_eq!(subtypes, expected, "{case}");
    }
}

/// The first `init` of a spawn answers the requested mode. A later one, or a
/// `status`, only updates the mode in effect.
#[test]
fn each_spawn_reports_a_refused_auto_mode_once() {
    let (session, sink) = (session(), RecordingSink::default());
    let mut reported = 0;
    for (mode, spawn, effective) in [
        ("default", [("status", 0), ("init", 1), ("init", 1)], Ask),
        ("plan", [("init", 1), ("init", 1), ("status", 1)], Plan),
        ("auto", [("init", 0), ("init", 0), ("status", 0)], Auto),
    ] {
        session.reset_permission_report("auto", false);
        let before = reported;
        for (subtype, refusals) in spawn {
            let fields = json!({"session_id": "s1", "permissionMode": mode});
            feed(&session, &sink, system(subtype, fields));
            reported = sink.auto_refusals();
            assert_eq!(reported - before, refusals, "{subtype} {mode}");
        }
        let report = session.permission_report.lock_recover().effective;
        assert_eq!(report, Some(effective));
    }
    // The granted spawn request is spent, so a later change is not a refusal.
    let fields = json!({"session_id": "s1", "permissionMode": "default"});
    feed(&session, &sink, system("init", fields));
    assert_eq!(sink.auto_refusals(), reported);
    let report = session.permission_report.lock_recover().effective;
    assert_eq!(report, Some(Ask));
}

#[test]
fn a_stop_hook_shows_until_it_ends_and_never_releases_input() {
    let hook = |id, subtype, fields: Value| {
        let stop = json!({"hook_event": "Stop", "hook_id": id, "hook_name": "Tests"});
        with(system(subtype, fields), stop)
    };
    let started = |id| hook(id, "hook_started", json!({}));
    let running = ("on_stop_hook_status", json!("Running Stop hook Tests…"));
    let cleared = ("on_stop_hook_status", Value::Null);
    let failed = ("on_cli_message", json!("Stop hook Tests failed."));
    let error = json!({"outcome": "error", "stderr": "private hook output"});
    let blocked = json!({"outcome": "error", "exit_code": 2});
    let shown = vec![running, cleared];
    #[rustfmt::skip]
    let cases = [
        ("failed", hook("1", "hook_response", error), Busy, [shown.clone(), vec![failed]].concat()),
        ("blocked the stop", hook("1", "hook_response", blocked), Busy, shown.clone()),
        ("never answered", state("idle"), Quiet, shown.clone()),
    ];
    for (case, end, input, expected) in cases {
        let (session, sink) = (session(), RecordingSink::default());
        for (event, input) in [(state("running"), Busy), (started("1"), Busy), (end, input)] {
            feed(&session, &sink, event);
            assert_eq!(session.input_quiescence(), input, "{case}");
        }
        feed(&session, &sink, state("idle"));
        assert_eq!(session.input_quiescence(), Quiet, "{case}");
        assert_eq!(sink.0.into_inner().unwrap(), expected, "{case}");
    }

    let session = session();
    feed(&session, &RecordingSink::default(), started("1"));
    session.process_exited(&RecordingSink::default());
    let sink = RecordingSink::default();
    feed(&session, &sink, started("2"));
    let passed = json!({"outcome": "success", "exit_code": 0});
    feed(&session, &sink, hook("2", "hook_response", passed));
    let log = sink.0.into_inner().unwrap();
    assert_eq!(log, shown, "an exited process leaves no hook behind");
}

#[test]
fn a_rate_limit_is_claude_quota_unless_a_proxy_answered() {
    let event = json!({
        "type": "rate_limit_event",
        "rate_limit_info": {"rateLimitType": "five_hour", "utilization": 0.42, "resetsAt": 1_789_999_999}
    });
    let sink = run([event.clone()]);
    let [reported] = &sink.all("on_provider_quota")[..] else {
        panic!("one quota report");
    };
    assert_eq!(reported["adapter"], "claude");
    let window = &reported["quota"]["session"];
    assert_eq!(window["kind"], "session");
    assert_eq!(window["usedPercent"], 42.0);
    assert_eq!(window["resetsAt"], 1_789_999_999_000_i64);
    assert_eq!(window["label"], Value::Null);
    assert!(window["observedAt"].is_number());

    let (proxied, sink) = (session(), RecordingSink::default());
    proxied.set_endpoint_for_test();
    feed(&proxied, &sink, event);
    assert!(sink.all("on_provider_quota").is_empty());
}
