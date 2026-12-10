//! Round trips every captured fixture under `tests/fixtures/` (shared with the
//! TypeScript side). Failures aggregate across fixtures so one drift never
//! hides another. Numbers compare as `f64`, so a fixture's integer `0` for an
//! `f64` field matches Rust's `0.0`; all fixture numbers are below 2^53.

use std::path::{Path, PathBuf};

use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use mainframe_types::adapter::AdapterInfo;
use mainframe_types::api::{ApiResponse, ApiResponseEmpty};
use mainframe_types::chat::{Chat, ChatMessage, Project};
use mainframe_types::events::DaemonEvent;

pub fn fixture_files(dir: &str, prefix: &str) -> Vec<(String, Value)> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join(dir);
    let mut paths: Vec<PathBuf> = std::fs::read_dir(&dir)
        .unwrap_or_else(|e| panic!("read {dir:?}: {e}"))
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().and_then(|x| x.to_str()) == Some("json"))
        .filter(|p| p.file_name().unwrap().to_str().unwrap().starts_with(prefix))
        .collect();
    paths.sort();
    assert!(!paths.is_empty(), "no {prefix}*.json fixtures in {dir:?}");
    paths
        .into_iter()
        .map(|path| {
            let raw = std::fs::read_to_string(&path).unwrap();
            let mut value: Value =
                serde_json::from_str(&raw).unwrap_or_else(|e| panic!("parse {path:?}: {e}"));
            if let Some(obj) = value.as_object_mut() {
                obj.remove("_provenance");
                obj.remove("_route");
            }
            let name = path.file_name().unwrap().to_str().unwrap().to_string();
            (name, value)
        })
        .collect()
}

fn norm(v: &Value) -> Value {
    match v {
        Value::Number(n) => n.as_f64().map_or_else(|| v.clone(), |f| json!(f)),
        Value::Array(a) => Value::Array(a.iter().map(norm).collect()),
        Value::Object(o) => Value::Object(o.iter().map(|(k, x)| (k.clone(), norm(x))).collect()),
        _ => v.clone(),
    }
}

/// Deserialize into `T`, re-serialize, and compare semantically.
pub fn roundtrip_as<T: DeserializeOwned + Serialize>(v: &Value) -> Result<(), String> {
    let parsed: T =
        serde_json::from_value(v.clone()).map_err(|e| format!("deserialize failed: {e}"))?;
    let back = serde_json::to_value(&parsed).map_err(|e| format!("serialize failed: {e}"))?;
    if norm(v) != norm(&back) {
        return Err(format!(
            "round-trip mismatch:\n    in:  {v}\n    out: {back}"
        ));
    }
    Ok(())
}

pub fn assert_no_failures(kind: &str, checked: usize, failures: &[String]) {
    assert!(
        failures.is_empty(),
        "{} {kind} fixture(s) drifted (of {checked} checked):\n\n{}",
        failures.len(),
        failures.join("\n\n")
    );
}

/// Fixtures that contradict the TS contract, so the type must reject them.
/// TODO: `event.plugin-panel-registered.json` uses zone "sidebar", which is
/// not a valid `UIZone`; its owner should switch it to a real zone.
const KNOWN_CONTRACT_VIOLATIONS: &[&str] = &["event.plugin-panel-registered.json"];

#[test]
fn every_event_fixture_round_trips() {
    let mut failures = Vec::new();
    let mut checked = 0;
    for (name, root) in fixture_files("tests/fixtures", "event.") {
        let wrapped = root.get("minimal").is_some() || root.get("full").is_some();
        let payloads: Vec<(String, Value)> = if wrapped {
            ["minimal", "full"]
                .into_iter()
                .filter_map(|k| root.get(k).map(|p| (format!("[{k}]"), p.clone())))
                .collect()
        } else {
            vec![(String::new(), root)]
        };
        let violation = KNOWN_CONTRACT_VIOLATIONS.contains(&name.as_str());
        for (variant, payload) in payloads {
            checked += 1;
            match (violation, roundtrip_as::<DaemonEvent>(&payload)) {
                (false, Err(reason)) => failures.push(format!("{name}{variant}: {reason}")),
                (true, Ok(())) => failures.push(format!(
                    "{name}{variant}: expected rejection but it round-tripped"
                )),
                _ => {}
            }
        }
    }
    assert_no_failures("event", checked, &failures);
}

#[test]
fn every_route_fixture_round_trips() {
    let files = fixture_files("tests/fixtures", "route.");
    let mut failures = Vec::new();
    for (name, body) in &files {
        // GET /health has no type in this crate (it lives in mainframe-server).
        let result = match name.as_str() {
            "route.adapters-list.json" => roundtrip_as::<ApiResponse<Vec<AdapterInfo>>>(body),
            "route.chat-create.json" | "route.chat-get.json" => {
                roundtrip_as::<ApiResponse<Chat>>(body)
            }
            "route.chat-messages.json" => roundtrip_as::<ApiResponse<Vec<ChatMessage>>>(body),
            "route.chats-list.json" => roundtrip_as::<ApiResponse<Vec<Chat>>>(body),
            "route.projects-list.json" => roundtrip_as::<ApiResponse<Vec<Project>>>(body),
            "route.tags-list.json" => roundtrip_as::<ApiResponse<Vec<String>>>(body),
            "route.mutation-ok-empty.json" => roundtrip_as::<ApiResponseEmpty>(body),
            "route.error.json" => roundtrip_as::<ApiResponse<Value>>(body),
            _ => roundtrip_as::<Value>(body),
        };
        if let Err(reason) = result {
            failures.push(format!("{name}: {reason}"));
        }
    }
    assert_no_failures("route", files.len(), &failures);
}

/// A fixture that is neither `event.*` nor `route.*` would never be checked.
#[test]
fn all_fixtures_are_event_or_route() {
    let all = fixture_files("tests/fixtures", "");
    let stray: Vec<&String> = all
        .iter()
        .map(|(name, _)| name)
        .filter(|n| !n.starts_with("event.") && !n.starts_with("route."))
        .collect();
    assert!(stray.is_empty(), "unchecked fixtures: {stray:?}");
}
