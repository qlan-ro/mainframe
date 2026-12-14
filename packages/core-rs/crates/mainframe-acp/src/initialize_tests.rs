use super::*;
use serde_json::json;

fn daemon(scratch_root: Option<&str>) -> DaemonInfo {
    DaemonInfo {
        version: "1.0.0".into(),
        heartbeat_interval_ms: 15_000,
        scratch_root: scratch_root.map(str::to_string),
    }
}

fn initialize(params: Value) -> Value {
    let response = handle(Some(RequestId::Number(1)), Some(params), &daemon(None));
    serde_json::to_value(response).unwrap()
}

fn info() -> Value {
    json!({ "name": "client", "version": "1" })
}

#[test]
fn a_malformed_version_is_invalid_params_whatever_else_the_request_holds() {
    for (name, version) in [
        ("missing", None),
        ("string", Some(json!("2"))),
        ("fraction", Some(json!(2.5))),
        ("negative", Some(json!(-1))),
        ("too large", Some(json!(65_536))),
    ] {
        let mut params = json!({ "info": "not an object" });
        if let Some(version) = version {
            params["protocolVersion"] = version;
        }
        let reply = initialize(params);
        assert_eq!(reply["error"]["code"], json!(-32602), "{name}");
    }
}

#[test]
fn a_version_below_every_supported_one_is_unsupported_with_both_values() {
    let reply = initialize(json!({ "protocolVersion": 1, "info": info() }));
    assert_eq!(reply["error"]["code"], json!(-32022));
    assert_eq!(
        reply["error"]["data"],
        json!({ "requested": 1, "supported": [2] })
    );
}

#[test]
fn a_newer_version_selects_ours_and_ignores_what_it_cannot_parse() {
    let reply = initialize(json!({ "protocolVersion": 7, "info": 42, "capabilities": [] }));
    assert_eq!(reply["result"]["protocolVersion"], json!(2));
}

#[test]
fn the_selected_version_validates_the_rest_of_the_request() {
    let reply = initialize(json!({ "protocolVersion": 2, "info": { "name": "client" } }));
    assert_eq!(reply["error"]["code"], json!(-32602));
}

#[test]
fn extensions_ride_the_capability_objects_they_extend() {
    let response = handle(
        Some(RequestId::Number(1)),
        Some(json!({ "protocolVersion": 2, "info": info() })),
        &daemon(Some("/data/scratch")),
    );
    let reply = serde_json::to_value(response).unwrap();
    let result = &reply["result"];
    assert!(result.get("_meta").is_none(), "{result}");
    assert_eq!(
        result["capabilities"]["_meta"]["_mainframe.dev"]["richPermissionAnswers"],
        true
    );
    assert_eq!(
        result["capabilities"]["session"],
        json!({
            "title": {},
            "delete": {},
            "prompt": crate::prompt::prompt_capabilities(),
            "_meta": { "_mainframe.dev": { "scratchRoot": "/data/scratch" } }
        })
    );
}

#[test]
fn a_daemon_without_a_scratch_root_still_advertises_titles_and_deletion() {
    let reply = initialize(json!({ "protocolVersion": 2, "info": info() }));
    let session = &reply["result"]["capabilities"]["session"];
    assert_eq!(
        session,
        &json!({ "title": {}, "delete": {}, "prompt": crate::prompt::prompt_capabilities() })
    );
}

/// A client learns the delivery modes from the standard prompt capability,
/// and the shape is the one the TypeScript client pins.
#[test]
fn the_delivery_modes_ride_the_standard_prompt_capability() {
    let reply = initialize(json!({ "protocolVersion": 2, "info": info() }));
    let prompt = &reply["result"]["capabilities"]["session"]["prompt"];
    let mut pinned: Value = serde_json::from_str(include_str!(
        "../../mainframe-types/tests/fixtures/acp/extensions.prompt-capabilities.json"
    ))
    .unwrap();
    pinned.as_object_mut().unwrap().remove("_provenance");
    assert_eq!(prompt, &json!({ "_meta": { "_mainframe.dev": pinned } }));
}

/// `turnRows` is advertised only to a client that asked for it.
#[test]
fn turn_rows_is_advertised_only_when_the_client_asks() {
    let asking = json!({ "_meta": { "_mainframe.dev": { "turnRows": true } } });
    for (capabilities, advertised) in [(json!({}), None), (asking, Some(&json!(true)))] {
        let reply = initialize(
            json!({ "protocolVersion": 2, "info": info(), "capabilities": capabilities }),
        );
        let extensions = &reply["result"]["capabilities"]["_meta"]["_mainframe.dev"];
        assert_eq!(extensions["retryMarkers"], true);
        assert_eq!(extensions.get("turnRows"), advertised);
    }
}
