//! What saving a value does while the keychain is locked or missing.

use mainframe_automations::credentials::KeychainState;
use mainframe_types::credential::{CredentialPurpose, CredentialStatus, StorageState};

use super::test_support::{SECRET, World, code, create, files_containing};
use super::*;

#[tokio::test]
async fn a_locked_keychain_refuses_without_using_the_approval_up() {
    let world = World::new().await;
    let change = create("Example", CredentialPurpose::Agent);
    let request = world.service.ask(change, None).await.unwrap();
    let approve = || {
        let approval = world.app.sign(&request, Some(SECRET));
        world.service.approve(&request.id, approval)
    };

    world.keychain.set_state(KeychainState::Locked);
    assert_eq!(code(approve().await), "keychain_locked");
    let status = world.service.status().await.unwrap();
    assert_eq!(status.storage, StorageState::Locked);

    world.keychain.set_state(KeychainState::Available);
    approve().await.unwrap();
}

#[tokio::test]
async fn without_a_keychain_nothing_is_saved_before_the_plaintext_file_is_accepted() {
    let world = World::unregistered(KeychainState::Unavailable).await;
    let key = world.app.public_key();
    world.service.register_key(&key).await.unwrap();
    let change = create("Example", CredentialPurpose::Agent);
    let refused = world.approved(change.clone(), Some(SECRET)).await;
    assert_eq!(code(refused), "plaintext_not_accepted");
    let state = |status: CredentialStatus| (status.storage, status.plaintext_entries);
    let before = world.service.status().await.unwrap();
    assert_eq!(state(before), (StorageState::Unavailable, 0));

    world.service.accept_plaintext(true).await.unwrap();
    // The choice is recorded: a restarted daemon still knows it.
    let restarted = world.restarted().await;
    let request = restarted.ask(change, None).await.unwrap();
    let approval = world.app.sign(&request, Some(SECRET));
    restarted.approve(&request.id, approval).await.unwrap();
    let after = restarted.status().await.unwrap();
    assert_eq!(state(after), (StorageState::Plaintext, 1));
    let listed = restarted.list().await.unwrap();
    assert_eq!(listed[0].stored_in, CredentialStorage::Plaintext);
    assert_eq!(
        files_containing(world.dir.path(), SECRET),
        ["automation-credentials.json"]
    );

    world.keychain.set_state(KeychainState::Available);
    let refused = restarted.accept_plaintext(true).await;
    assert_eq!(code(refused), "keychain_present");
}

#[tokio::test]
async fn an_approval_for_the_keychain_never_saves_into_the_file() {
    let world = World::new().await;
    let change = create("Example", CredentialPurpose::Agent);
    let request = world.service.ask(change.clone(), None).await.unwrap();
    assert_eq!(request.fields.storage, Some(CredentialStorage::Keychain));

    world.keychain.set_state(KeychainState::Unavailable);
    world.service.accept_plaintext(true).await.unwrap();
    let approval = world.app.sign(&request, Some(SECRET));
    let refused = world.service.approve(&request.id, approval).await;
    assert_eq!(code(refused), "request_stale");

    let request = world.service.ask(change, None).await.unwrap();
    assert_eq!(request.fields.storage, Some(CredentialStorage::Plaintext));
    let mut shown = request.clone();
    shown.fields.storage = Some(CredentialStorage::Keychain);
    let approval = world.app.sign(&shown, Some(SECRET));
    let refused = world.service.approve(&request.id, approval).await;
    assert_eq!(code(refused), "signature_invalid");
    assert!(files_containing(world.dir.path(), SECRET).is_empty());
}

#[tokio::test]
async fn a_keychain_that_works_again_ends_the_accepted_file_for_good() {
    let world = World::unregistered(KeychainState::Unavailable).await;
    let key = world.app.public_key();
    world.service.register_key(&key).await.unwrap();
    let token = || mainframe_automations::credentials::Credentials::token(SECRET.into());
    let automations = world.service.for_automations();
    for by_saving in [false, true] {
        world.keychain.set_state(KeychainState::Unavailable);
        world.service.accept_plaintext(true).await.unwrap();
        world.keychain.set_state(KeychainState::Available);
        if by_saving {
            automations.set("github", token()).await.unwrap();
        } else {
            world.service.status().await.unwrap();
        }
        world.keychain.set_state(KeychainState::Unavailable);
        for service in [world.service.clone(), world.restarted().await] {
            let status = service.status().await.unwrap();
            assert_eq!(status.storage, StorageState::Unavailable, "{by_saving}");
        }
    }
}

#[tokio::test]
async fn a_mac_cannot_accept_the_plaintext_file() {
    let world = World::on("macos", KeychainState::Unavailable).await;
    let key = world.app.public_key();
    world.service.register_key(&key).await.unwrap();
    let refused = world.service.accept_plaintext(true).await;
    assert_eq!(code(refused), "plaintext_unsupported");
    assert!(!world.service.status().await.unwrap().plaintext_allowed);
    let change = create("Example", CredentialPurpose::Agent);
    let refused = world.approved(change, Some(SECRET)).await;
    assert_eq!(code(refused), "keychain_unavailable");
    assert!(files_containing(world.dir.path(), SECRET).is_empty());
}
