//! What changes while a value is read from the keychain counts.

use mainframe_types::credential::{CredentialAccess, CredentialPurpose, GrantDuration};

use super::lookup_tests::url;
use super::test_support::{HOST, World, bot, create};
use super::*;

/// Moves the name to another credential the same bot may use, while the value
/// of the first is read.
#[tokio::test]
async fn a_name_that_moves_during_the_read_does_not_carry_the_grant_along() {
    let world = World::new().await;
    let first = world.credential("Example").await;
    let second = world.credential("Spare").await;
    for id in [&first, &second] {
        let finch = bot(&world.finch.0);
        world.grant(id, finch, GrantDuration::Always, None).await;
    }
    let grant = world.service.grants(&first).await.unwrap().remove(0).id;
    world.during_next_read(move |db| {
        let db = db.connection();
        records::rename(db, &first, "Moved").unwrap();
        records::rename(db, &second, "Example").unwrap();
        assert!(credential_grants::delete(db, &first, &grant).unwrap());
    });
    assert_eq!(
        world.get(world.by_finch()).await,
        Err(Refusal::NeedsApproval)
    );
}

#[tokio::test]
async fn a_voice_key_moved_to_another_host_during_the_read_is_not_handed_out() {
    let world = World::new().await;
    let voice = create("Voice", CredentialPurpose::Voice);
    let applied = world
        .approved(voice, Some("sk-voice-0123456789abcdef"))
        .await
        .unwrap();
    let id = applied.credential.unwrap().id;
    world.during_next_read(move |db| {
        let hosts = ["other.example.com".to_string()];
        records::set_rules(db.connection(), &id, &hosts, CredentialAccess::Read).unwrap();
    });
    let asked = url(&format!("https://{HOST}/"));
    let refused = world.service.voice_key(&asked).await;
    assert_eq!(refused.unwrap_err(), Refusal::WrongHost);
}
