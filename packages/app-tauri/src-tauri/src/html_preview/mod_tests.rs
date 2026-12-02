use super::*;

#[test]
fn parse_report_decodes_the_stringified_record() {
    let raw = serde_json::to_string(r#"{"finished":true,"ipc":false}"#).unwrap();
    let report = parse_report(&raw).expect("report");
    assert_eq!(report["finished"], serde_json::Value::Bool(true));
}

#[test]
fn parse_report_treats_anything_but_an_object_as_no_report() {
    assert!(parse_report("").is_none());
    assert!(parse_report(&serde_json::to_string("null").unwrap()).is_none());
    assert!(parse_report(&serde_json::to_string("[1]").unwrap()).is_none());
    assert!(
        parse_report("{\"finished\":true}").is_none(),
        "an object that is not a string result"
    );
}

#[test]
fn pages_are_refused_until_a_probe_passes() {
    let gate = IsolationGate::new();
    assert_eq!(
        admit_page(&gate, "main", "preview-1", "<p>page</p>"),
        Err(verdict::NOT_VERIFIED.to_string())
    );
    gate.record(&Isolation {
        verified: true,
        failures: vec![],
    });
    assert_eq!(
        admit_page(&gate, "main", "preview-1", "<p>page</p>"),
        Ok(())
    );
    // The other checks still hold once the gate is open.
    assert!(admit_page(&gate, "settings", "preview-1", "<p>page</p>").is_err());
    assert!(admit_page(&gate, "main", "../x", "<p>page</p>").is_err());
}

#[test]
fn documents_over_the_limit_are_refused() {
    assert!(check_document(&"a".repeat(MAX_DOCUMENT_BYTES)).is_ok());
    assert!(check_document(&"a".repeat(MAX_DOCUMENT_BYTES + 1)).is_err());
}

#[test]
fn the_probe_runs_only_the_hosts_document_for_a_valid_target() {
    let target = "http://127.0.0.1:31415/health";
    assert_eq!(
        probe_request("main", target),
        Ok(probe_document(&ProbeTarget::parse(target).unwrap()))
    );
    assert!(probe_request("settings", target).is_err());
    // A caller can no longer hand the probe a document of its own.
    for raw in [
        "<p>page</p>",
        "<!doctype html><script>window.__mfProbeReport={}</script>",
    ] {
        assert!(probe_request("main", raw).is_err(), "{raw}");
    }
}
