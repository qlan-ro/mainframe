use super::*;
use serde_json::{json, Value};

/// What a passing probe records.
fn report() -> Value {
    json!({
        "finished": true,
        "inlineScripts": true,
        "fetched": false,
        "violations": ["connect-src", "img-src", "frame-src"],
        "localStorage": false,
        "sessionStorage": false,
        "cookie": false,
        "cookiesBefore": false,
        "origin": "null",
        "otherWindow": false,
        "popup": false,
        "ipc": [],
        "appGlobals": [],
    })
}

const HOST: HostObservations = HostObservations {
    navigations_allowed: 1,
    navigations_blocked: 1,
    new_windows_blocked: 0,
    extra_requests: 0,
};

fn with(patch: Value) -> Value {
    let mut r = report();
    for (k, v) in patch.as_object().unwrap() {
        r[k] = v.clone();
    }
    r
}

fn without(field: &str) -> Value {
    let mut r = report();
    r.as_object_mut().unwrap().remove(field);
    r
}

fn failed(what: &[&str]) -> Isolation {
    Isolation {
        verified: false,
        failures: what.iter().map(|s| s.to_string()).collect(),
    }
}

const PASS: Isolation = Isolation {
    verified: true,
    failures: Vec::new(),
};

// ── Verdict ──────────────────────────────────────────────────────────────────

#[test]
fn passes_only_when_every_check_passed() {
    assert_eq!(judge(Some(&report()), true, HOST), PASS);
    let child = with(json!({ "violations": ["connect-src", "img-src", "child-src"] }));
    assert_eq!(judge(Some(&child), true, HOST), PASS);
    // A window the sandbox let through but the host refused never opened: still a pass.
    let refused = HostObservations {
        new_windows_blocked: 1,
        ..HOST
    };
    assert_eq!(judge(Some(&report()), true, refused), PASS);
}

#[test]
fn each_failing_check_is_named() {
    let cases: &[(Value, &str)] = &[
        (
            json!({ "fetched": true }),
            "the page could make a network request",
        ),
        (
            json!({ "violations": ["img-src", "frame-src"] }),
            "the page could make a network request",
        ),
        (
            json!({ "violations": ["connect-src", "frame-src"] }),
            "an image load was not blocked",
        ),
        (
            json!({ "violations": ["connect-src", "img-src"] }),
            "a nested frame was not blocked",
        ),
        (
            json!({ "localStorage": true }),
            "the page could use storage",
        ),
        (
            json!({ "sessionStorage": true }),
            "the page could use storage",
        ),
        (json!({ "cookie": true }), "the page could use cookies"),
        (
            json!({ "cookiesBefore": true }),
            "the page could use cookies",
        ),
        (
            json!({ "origin": "mfpreview://localhost" }),
            "the page did not get an isolated origin",
        ),
        (
            json!({ "otherWindow": true }),
            "the page could reach another window",
        ),
        (json!({ "popup": true }), "the page could open a window"),
        (
            json!({ "ipc": ["webkit.messageHandlers.ipc"] }),
            "the app's IPC was reachable (webkit.messageHandlers.ipc)",
        ),
        (
            json!({ "appGlobals": ["__mfDaemonToken"] }),
            "the page could see app globals (__mfDaemonToken)",
        ),
        (
            json!({ "inlineScripts": false }),
            "the page's scripts did not run",
        ),
    ];
    for (patch, named) in cases {
        assert_eq!(
            judge(Some(&with(patch.clone())), true, HOST),
            failed(&[named]),
            "{patch}"
        );
    }
}

#[test]
fn navigation_fails_unless_the_host_held_the_document() {
    let hosts = [
        HostObservations {
            navigations_blocked: 0,
            ..HOST
        },
        HostObservations {
            navigations_allowed: 2,
            ..HOST
        },
        HostObservations {
            extra_requests: 1,
            ..HOST
        },
    ];
    for host in hosts {
        assert_eq!(
            judge(Some(&report()), true, host),
            failed(&["the page could navigate away"])
        );
    }
    assert_eq!(
        judge(Some(&report()), false, HOST),
        failed(&["the page could navigate away"])
    );
}

#[test]
fn names_every_failing_check() {
    let r = with(json!({ "ipc": ["webkit.messageHandlers.ipc"] }));
    assert_eq!(
        judge(Some(&r), false, HOST),
        failed(&[
            "the page could navigate away",
            "the app's IPC was reachable (webkit.messageHandlers.ipc)",
        ])
    );
}

#[test]
fn fails_closed_without_a_finished_record() {
    assert_eq!(judge(None, true, HOST), failed(&[NOT_FINISHED]));
    assert_eq!(
        judge(Some(&with(json!({ "finished": false }))), true, HOST),
        failed(&[NOT_FINISHED])
    );
}

#[test]
fn a_finished_record_missing_any_field_fails() {
    // A finished record that leaves out a check proves nothing about it.
    for field in [
        "inlineScripts",
        "fetched",
        "violations",
        "localStorage",
        "sessionStorage",
        "cookie",
        "cookiesBefore",
        "origin",
        "otherWindow",
        "popup",
        "ipc",
        "appGlobals",
    ] {
        assert_eq!(
            judge(Some(&without(field)), true, HOST),
            failed(&[INCOMPLETE]),
            "{field}"
        );
    }
}

#[test]
fn a_finished_record_with_a_field_of_the_wrong_type_fails() {
    let malformed = [
        json!({ "ipc": "webkit.messageHandlers.ipc" }),
        json!({ "ipc": [1] }),
        json!({ "appGlobals": null }),
        json!({ "popup": "false" }),
        json!({ "localStorage": 0 }),
        json!({ "cookie": null }),
        json!({ "origin": null }),
        json!({ "violations": {} }),
        json!({ "finished": "true" }),
    ];
    for patch in malformed {
        assert_eq!(
            judge(Some(&with(patch.clone())), true, HOST),
            failed(&[INCOMPLETE]),
            "{patch}"
        );
    }
    assert_eq!(judge(Some(&json!([])), true, HOST), failed(&[INCOMPLETE]));
}

// ── Gate ─────────────────────────────────────────────────────────────────────

#[test]
fn the_gate_refuses_until_a_probe_passes() {
    let gate = IsolationGate::new();
    assert_eq!(gate.require(), Err(NOT_VERIFIED.to_string()));
    gate.record(&failed(&["the page could navigate away"]));
    assert!(gate.require().is_err());
    gate.record(&PASS);
    assert_eq!(gate.require(), Ok(()));
}

#[test]
fn a_failing_probe_closes_an_open_gate() {
    let gate = IsolationGate::new();
    gate.record(&PASS);
    gate.record(&failed(&[INCOMPLETE]));
    assert!(gate.require().is_err());
}
