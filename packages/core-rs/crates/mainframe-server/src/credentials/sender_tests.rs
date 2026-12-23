//! The device a held value came from is part of what is signed.

use mainframe_types::credential::CredentialPurpose;

use super::test_support::{SECRET, World, code, create};
use super::*;

#[tokio::test]
async fn the_sending_device_is_signed_and_has_to_stay_paired_under_its_name() {
    let world = World::new().await;
    let change = create("Example", CredentialPurpose::Agent);
    let request = world.ask_from_phone(change, SECRET).await.unwrap();
    let sender = request.fields.value_from.clone().unwrap();
    assert_eq!(
        (&*sender.device_id, &*sender.device_name),
        ("phone", "Phone")
    );

    let mut other = request.clone();
    other.fields.value_from.as_mut().unwrap().device_name = "Tablet".into();
    let approval = world.app.sign(&other, None);
    let refused = world.service.approve(&request.id, approval).await;
    assert_eq!(code(refused), "signature_invalid");

    let unpaired = world.db.call(|db| db.devices.remove("phone"));
    unpaired.await.unwrap();
    let approval = world.app.sign(&request, None);
    let refused = world.service.approve(&request.id, approval).await;
    assert_eq!(code(refused), "request_stale");
    assert!(world.keychain.labels().is_empty());
}

#[tokio::test]
async fn a_device_that_is_not_paired_sends_no_value() {
    let world = World::new().await;
    let sent = SentValue {
        value: mainframe_automations::credentials::SecretValue::new(SECRET.into()),
        device_id: "gone".into(),
    };
    let change = create("Example", CredentialPurpose::Agent);
    let refused = world.service.ask(change, Some(sent)).await;
    assert_eq!(code(refused), "device_token_required");
}
