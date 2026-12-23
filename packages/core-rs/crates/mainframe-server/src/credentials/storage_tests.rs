//! What saving a value does while the keychain is locked or missing.

use mainframe_automations::credentials::KeychainState;
use mainframe_types::credential::{CredentialPurpose, StorageState};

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
