//! Whose signature counts, and how a lost key is replaced.

use mainframe_automations::credentials::KeychainState;
use mainframe_types::credential::{CredentialPurpose, GrantDuration};

use super::test_support::{SECRET, Signer, World, bot, code, create};
use super::*;

/// The approval waits for its turn while another one replaces the key.
#[tokio::test]
async fn an_approval_that_waited_out_a_key_replacement_changes_nothing() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    let rename = Change::Rename {
        credential_id: id,
        name: "Renamed".into(),
    };
    let request = world.service.ask(rename, None).await.unwrap();
    let turn = world.service.changes.lock().await;
    let approve = world
        .service
        .approve(&request.id, world.app.sign(&request, None));
    let mut approve = std::pin::pin!(approve);
    let verified = tokio::time::timeout(std::time::Duration::from_millis(300), &mut approve);
    assert!(verified.await.is_err(), "it waits for its turn");

    let next = Signer::new([9; 32]).public_key();
    let replaced = world
        .db
        .call(move |db| records::replace_signing_key(db.connection(), &next));
    replaced.await.unwrap();
    drop(turn);
    assert_eq!(code(approve.await), "signing_key_unknown");
    assert_eq!(world.service.list().await.unwrap()[0].name, "Example");
    assert!(
        world.service.request(&request.id).is_ok(),
        "the new key may still approve it"
    );
}

#[tokio::test]
async fn a_reset_file_in_the_data_directory_makes_room_for_a_new_key_once() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    let reset = world.dir.path().join("reset-credential-signing-key");
    std::fs::write(&reset, "").unwrap();
    let still = world.service.status().await.unwrap().signing_key;
    assert!(still.is_some(), "only a start reads the file");

    let restarted = world.restarted().await;
    assert_eq!(restarted.status().await.unwrap().signing_key, None);
    assert!(!reset.exists());
    let second = Signer::new([9; 32]).public_key();
    restarted.register_key(&second).await.unwrap();
    let again = world.restarted().await;
    assert!(again.status().await.unwrap().signing_key.is_some());
    assert_eq!(again.list().await.unwrap()[0].id, id);
}

#[tokio::test]
async fn a_reset_removes_every_grant_the_old_key_approved() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    let finch = bot(&world.finch.0);
    world.grant(&id, finch, GrantDuration::Always, None).await;
    assert!(world.get(world.by_finch()).await.is_ok());

    let reset = world.dir.path().join("reset-credential-signing-key");
    std::fs::write(&reset, "").unwrap();
    let restarted = world.restarted().await;
    assert!(restarted.grants(&id).await.unwrap().is_empty());
    assert_eq!(world.get(world.by_finch()).await, Err(Refusal::NoGrant));
    let stranger = Signer::new([9; 32]).public_key();
    restarted.register_key(&stranger).await.unwrap();
    let refused = world.get(world.by_finch()).await;
    assert_eq!(refused, Err(Refusal::NeedsApproval));
}

#[tokio::test]
async fn the_first_key_registers_once_and_only_it_can_name_the_next() {
    let world = World::unregistered(KeychainState::Available).await;
    let change = create("Example", CredentialPurpose::Agent);
    let early = world.service.ask(change, None).await;
    assert_eq!(code(early), "signing_key_missing");

    let first = world.app.public_key();
    let second = Signer::new([9; 32]);
    assert_eq!(
        code(world.service.register_key("bm90IGEga2V5").await),
        "invalid_key"
    );
    world.service.register_key(&first).await.unwrap();
    world.service.register_key(&first).await.unwrap();
    let again = world.service.register_key(&second.public_key()).await;
    assert_eq!(code(again), "signing_key_registered");

    let replace = Change::ReplaceKey {
        public_key: second.public_key(),
    };
    let request = world.service.ask(replace, None).await.unwrap();
    let by_new = second.sign(&request, None);
    assert_eq!(
        code(world.service.approve(&request.id, by_new).await),
        "signing_key_unknown"
    );
    let by_old = world.app.sign(&request, None);
    world.service.approve(&request.id, by_old).await.unwrap();
    let change = create("Example", CredentialPurpose::Agent);
    let old = world.approved(change, Some(SECRET)).await;
    assert_eq!(code(old), "signing_key_unknown");
}
