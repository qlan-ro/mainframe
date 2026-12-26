use mainframe_automations::credentials::SecretValue;
use mainframe_types::credential::{
    CredentialAccess, CredentialPurpose, CredentialStorage, GrantDuration,
};

use super::test_support::{Signer, bot};
use super::*;

/// The vectors `docs/projects/CREDENTIALS.md` gives the author of the Mac app.
#[test]
fn the_documented_vectors_are_what_the_daemon_verifies() {
    let doc = include_str!("../../../../../../docs/projects/CREDENTIALS.md");
    let app = Signer::new(std::array::from_fn(|i| u8::try_from(i).unwrap()));
    let public_key = app.public_key();
    assert!(doc.contains(&public_key), "public key {public_key}");
    let key_id = canonical::key_id(&public_key).unwrap();
    assert!(doc.contains(&key_id), "key id {key_id}");

    let credential = CheckedCredential {
        id: "cred-1".into(),
        name: "Büro API".into(),
        previous_name: None,
        purpose: CredentialPurpose::Agent,
        hosts: vec!["api.example.com".into(), "files.example.com".into()],
        access: CredentialAccess::ReadWrite,
    };
    let request = |fields| PendingRequest {
        id: "req-1".into(),
        nonce: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff".into(),
        created_at: 1_766_000_000_000,
        expires_at: 1_766_000_600_000,
        fields,
    };
    let create = request(CheckedFields {
        worker_id: "worker-1".into(),
        action: Action::Create,
        credential: Some(credential.clone()),
        value: ValueSource::WithApproval,
        value_from: None,
        storage: Some(CredentialStorage::Keychain),
        grant: None,
        new_public_key: None,
    });
    let grant = request(CheckedFields {
        worker_id: "worker-1".into(),
        action: Action::Grant,
        credential: Some(credential.clone()),
        value: ValueSource::None,
        value_from: None,
        storage: None,
        grant: Some(CheckedGrant {
            send: None,
            target: None,
            grantee: bot("bot-1"),
            grantee_name: "Finch".into(),
            project_id: "project-1".into(),
            project_name: "Website".into(),
            access: CredentialAccess::Read,
            duration: GrantDuration::Chat,
            chat_id: Some("chat-1".into()),
            delegated: true,
        }),
        new_public_key: None,
    });
    let rename = request(CheckedFields {
        worker_id: "worker-1".into(),
        action: Action::Rename,
        credential: Some(CheckedCredential {
            previous_name: Some("Old API".into()),
            ..credential.clone()
        }),
        value: ValueSource::None,
        value_from: None,
        storage: None,
        grant: None,
        new_public_key: None,
    });
    let held = request(CheckedFields {
        worker_id: "worker-1".into(),
        action: Action::ReplaceValue,
        credential: Some(credential),
        value: ValueSource::Held,
        value_from: Some(ValueSender {
            device_id: "device-1".into(),
            device_name: "Phone".into(),
        }),
        storage: Some(CredentialStorage::Keychain),
        grant: None,
        new_public_key: None,
    });
    for (request, value) in [
        (create, Some("example-value")),
        (grant, None),
        (rename, None),
        (held, None),
    ] {
        let secret = value.map(|value| SecretValue::new(value.into()));
        let bytes = approval_bytes(&request, secret.as_ref());
        let approval = app.sign(&request, value);
        let signature = approval.signature.unwrap();
        canonical::verify(&public_key, &bytes, &signature).unwrap();
        let encoded = hex::encode(&bytes);
        assert!(doc.contains(&encoded), "canonical bytes {encoded}");
        assert!(doc.contains(&signature), "signature {signature}");
    }
}
