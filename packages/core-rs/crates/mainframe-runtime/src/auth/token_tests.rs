use super::*;

const SECRET: &str = "test-secret-key-at-least-32-chars-long!!";

// --- generate/validate behaviour ---

#[test]
fn rejects_a_token_signed_with_a_different_secret() {
    let token = generate_token("other-secret-that-is-also-32-chars!!", "device", None);
    assert!(validate_token(SECRET, &token).is_none());
}

#[test]
fn generates_a_6_character_alphanumeric_pairing_code() {
    let code = generate_pairing_code();
    assert_eq!(code.len(), 6);
    assert!(
        code.chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
    );
}

// --- cross-implementation wire-compatibility vectors ---
// Minted by an earlier daemon release (HMAC-SHA256 + base64url), so these
// prove a token already held by a paired device validates byte-for-byte.

/// secret="test-secret", deviceId="mobile-1", iat=1700000000000, epoch=7
const NODE_TOKEN_A: &str = "eyJkZXZpY2VJZCI6Im1vYmlsZS0xIiwiaWF0IjoxNzAwMDAwMDAwMDAwLCJlcG9jaCI6N30.261W9M57u5JV0LARFlS3Idhv4OaQyIKWGUKR7Xx4J48";
/// secret="test-secret-key-at-least-32-chars-long!!", deviceId="mobile-device-1", iat=1700000000000
const NODE_TOKEN_B: &str = "eyJkZXZpY2VJZCI6Im1vYmlsZS1kZXZpY2UtMSIsImlhdCI6MTcwMDAwMDAwMDAwMH0.hvO3RE5FUWf8GmF4jVPpUUrd6o0vQTBAECoQzSFndAw";

#[test]
fn validates_a_node_minted_token_with_epoch() {
    let payload = validate_token("test-secret", NODE_TOKEN_A).expect("node token A must validate");
    assert_eq!(payload.device_id, "mobile-1");
    assert_eq!(payload.iat, 1700000000000);
    assert_eq!(payload.epoch, Some(7));
}

#[test]
fn validates_a_node_minted_token_without_epoch() {
    let payload = validate_token(SECRET, NODE_TOKEN_B).expect("node token B must validate");
    assert_eq!(payload.device_id, "mobile-device-1");
    assert_eq!(payload.iat, 1700000000000);
    assert_eq!(payload.epoch, None);
}

#[test]
fn payload_serialization_matches_node_json_stringify() {
    // JSON.stringify({deviceId, iat, epoch}) — exact bytes, insertion order.
    let payload = TokenPayload {
        device_id: "mobile-1".into(),
        iat: 1700000000000,
        epoch: Some(7),
        unproven: false,
    };
    assert_eq!(
        serde_json::to_string(&payload).unwrap(),
        r#"{"deviceId":"mobile-1","iat":1700000000000,"epoch":7}"#
    );
}

#[test]
fn a_token_with_a_trailing_segment_is_rejected() {
    assert!(validate_token("test-secret", &format!("{NODE_TOKEN_A}.extra")).is_none());
}

#[test]
fn a_signature_respelled_with_trailing_bits_is_rejected() {
    // The last of 43 base64 characters carries 4 bits and 2 unused ones, so
    // '8' (111100) and '9' (111101) decode to the same 32 bytes.
    let respelled = NODE_TOKEN_A.strip_suffix('8').unwrap();
    assert!(validate_token("test-secret", &format!("{respelled}9")).is_none());
}
