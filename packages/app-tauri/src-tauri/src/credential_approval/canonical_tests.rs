//! The vectors of `docs/projects/CREDENTIALS.md`, read from the document.

use super::canonical::approval_bytes;
use super::fakes::{create_request, grant_request, request_with, FakeKeys, PUBLIC_KEY};
use super::keys;
use super::secret::Secret;
use super::wire::Request;

const DOC: &str = include_str!("../../../../../docs/projects/CREDENTIALS.md");

fn rename_request() -> Request {
    let mut request = request_with(serde_json::json!({
        "action": "rename", "value": "none", "storage": null
    }));
    let credential = request.credential.as_mut().unwrap();
    credential.previous_name = Some("Old API".into());
    request
}

fn held_request() -> Request {
    request_with(serde_json::json!({
        "action": "replace_value",
        "value": "held",
        "valueFrom": { "deviceId": "device-1", "deviceName": "Phone" }
    }))
}

#[test]
fn every_documented_request_gives_the_documented_bytes_and_signature() {
    let key = keys::existing(&FakeKeys::documented()).unwrap().unwrap();
    assert_eq!(key.public_key(), PUBLIC_KEY);
    assert!(DOC.contains(&key.id()), "key id {}", key.id());

    let value = Secret::from("example-value".to_string());
    for (name, request, value, signature) in [
        ("create", create_request(), Some(&value), "lZ+2lhyeryaZ"),
        ("grant", grant_request(), None, "0uvMaTvpneD2"),
        ("rename", rename_request(), None, "HX20Tc6rBNBg"),
        ("replace_value", held_request(), None, "vMvY0djaDfml"),
    ] {
        assert!(request.is_showable(), "{name}");
        let bytes = approval_bytes(&request, value);
        assert!(DOC.contains(&hex::encode(&bytes)), "{name} bytes");
        let signed = key.sign(&bytes);
        assert!(signed.starts_with(signature), "{name}: {signed}");
        assert!(DOC.contains(&signed), "{name}: {signed}");
    }
}

/// Every field that is on screen is in the signature.
#[test]
fn a_change_to_any_field_changes_the_bytes() {
    let base = |request: &Request| serde_json::to_value(request).unwrap();
    let mut seen = std::collections::HashSet::new();
    let grant = grant_request();
    assert!(seen.insert(approval_bytes(&grant, None)));
    for (pointer, value) in [
        ("/id", serde_json::json!("req-2")),
        ("/nonce", serde_json::json!("ff")),
        ("/expiresAt", serde_json::json!(1)),
        ("/workerId", serde_json::json!("worker-2")),
        ("/action", serde_json::json!("change_rules")),
        ("/credential/id", serde_json::json!("cred-2")),
        ("/credential/name", serde_json::json!("Buro API")),
        ("/credential/previousName", serde_json::json!("Old")),
        ("/credential/purpose", serde_json::json!("voice")),
        ("/credential/hosts", serde_json::json!(["api.example.com"])),
        ("/credential/access", serde_json::json!("read")),
        ("/value", serde_json::json!("held")),
        (
            "/valueFrom",
            serde_json::json!({ "deviceId": "d", "deviceName": "Phone" }),
        ),
        ("/storage", serde_json::json!("plaintext")),
        ("/grant/grantee/kind", serde_json::json!("project")),
        ("/grant/grantee/id", serde_json::json!("bot-2")),
        ("/grant/granteeName", serde_json::json!("Wren")),
        ("/grant/projectId", serde_json::json!("project-2")),
        ("/grant/projectName", serde_json::json!("Shop")),
        ("/grant/access", serde_json::json!("read_write")),
        ("/grant/duration", serde_json::json!("once")),
        ("/grant/chatId", serde_json::json!("chat-2")),
        ("/grant/delegated", serde_json::json!(false)),
        ("/newPublicKey", serde_json::json!(PUBLIC_KEY)),
    ] {
        let mut changed = base(&grant);
        *changed.pointer_mut(pointer).unwrap() = value;
        let changed: Request = serde_json::from_value(changed).unwrap();
        let fresh = seen.insert(approval_bytes(&changed, None));
        assert!(fresh, "{pointer} is not signed");
    }
    let typed =
        |text: &str| approval_bytes(&create_request(), Some(&Secret::from(text.to_string())));
    assert_ne!(typed("one"), typed("two"));
}
