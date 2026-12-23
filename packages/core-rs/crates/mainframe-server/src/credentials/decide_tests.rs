//! What an approval has to be before anything changes, and what it changes.

use mainframe_automations::credentials::{KeychainState, SecretValue};
use mainframe_types::credential::{CredentialAccess, CredentialPurpose, GrantDuration};

use super::test_support::{
    HOST, SECRET, Signer, World, bot, code, create, files_containing, project,
};
use super::*;

fn rules(id: &str, hosts: &[&str]) -> Change {
    Change::ChangeRules {
        credential_id: id.into(),
        hosts: hosts.iter().map(|host| (*host).into()).collect(),
        access: CredentialAccess::Read,
    }
}

#[tokio::test]
async fn an_approved_value_is_in_the_keychain_and_nowhere_else() {
    let world = World::new().await;
    let id = world.credential("Example").await;

    let label = format!("credential:{id}");
    assert_eq!(world.keychain.labels(), [label.as_str()]);
    let stored = world.service.store.get_value(&label).await.unwrap();
    assert_eq!(stored.unwrap().expose(), SECRET);
    assert_eq!(
        files_containing(world.dir.path(), SECRET),
        Vec::<String>::new()
    );

    let listed = world.service.list().await.unwrap();
    let shown = (&*listed[0].name, &listed[0].hosts[..], listed[0].stored_in);
    let hosts = [HOST.to_string()];
    assert_eq!(shown, ("Example", &hosts[..], CredentialStorage::Keychain));
    assert!(world.service.grants(&id).await.unwrap().is_empty());
}

#[tokio::test]
async fn only_the_registered_keys_signature_over_these_fields_is_accepted() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    let change = rules(&id, &["one.example.com"]);
    let request = world.service.ask(change.clone(), None).await.unwrap();
    let other = world
        .service
        .ask(rules(&id, &["two.example.com"]), None)
        .await
        .unwrap();
    let signed = |request: &PendingRequest| world.app.sign(request, None);
    let stranger = Signer::new([9; 32]);

    let mut moved_deadline = request.clone();
    moved_deadline.expires_at += 1;
    let mut widened = request.clone();
    widened.fields.credential.as_mut().unwrap().access = CredentialAccess::ReadWrite;
    let unsigned = |key_id, signature| Approval {
        key_id,
        signature,
        value: None,
    };
    let borrowed = Approval {
        key_id: signed(&request).key_id,
        ..stranger.sign(&request, None)
    };
    for (approval, expected) in [
        (unsigned(None, None), "signature_missing"),
        (unsigned(signed(&request).key_id, None), "signature_missing"),
        (stranger.sign(&request, None), "signing_key_unknown"),
        (borrowed, "signature_invalid"),
        (signed(&other), "signature_invalid"),
        (signed(&moved_deadline), "signature_invalid"),
        (signed(&widened), "signature_invalid"),
    ] {
        let refused = world.service.approve(&request.id, approval).await;
        assert_eq!(code(refused), expected);
    }
    let before = world.service.list().await.unwrap();
    assert_eq!(
        before[0].hosts,
        [HOST],
        "a refused approval changes nothing"
    );

    let approval = signed(&request);
    let applied = world.service.approve(&request.id, approval).await.unwrap();
    assert_eq!(applied.credential.unwrap().hosts, ["one.example.com"]);
    let replayed = world.service.approve(&request.id, signed(&request)).await;
    assert_eq!(code(replayed), "request_used");
    assert_eq!(
        code(
            world
                .restarted()
                .await
                .approve(&request.id, signed(&request))
                .await
        ),
        "request_not_found"
    );
}

#[tokio::test]
async fn the_signature_covers_the_value_it_arrives_with() {
    let world = World::new().await;
    let change = create("Example", CredentialPurpose::Agent);
    let request = world.service.ask(change.clone(), None).await.unwrap();
    let approve = |approval| world.service.approve(&request.id, approval);

    let mut swapped = world.app.sign(&request, Some(SECRET));
    swapped.value = Some(SecretValue::new("sk-other".into()));
    assert_eq!(code(approve(swapped).await), "signature_invalid");
    let without = world.app.sign(&request, None);
    assert_eq!(code(approve(without).await), "value_missing");
    approve(world.app.sign(&request, Some(SECRET)))
        .await
        .unwrap();

    // The phone sends the value first; the Mac approves without seeing it.
    let id = world.service.list().await.unwrap()[0].id.clone();
    let replace = Change::ReplaceValue {
        credential_id: id.clone(),
    };
    let value = Some(SecretValue::new("sk-from-phone".into()));
    let held = world.service.ask(replace, value).await.unwrap();
    assert_eq!(held.fields.value, ValueSource::Held);
    let json = serde_json::to_string(&world.service.requests()).unwrap();
    assert!(!json.contains("sk-from-phone"), "{json}");
    let extra = world.app.sign(&held, Some("sk-other"));
    assert_eq!(
        code(world.service.approve(&held.id, extra).await),
        "value_unexpected"
    );
    let approval = world.app.sign(&held, None);
    world.service.approve(&held.id, approval).await.unwrap();
    let label = format!("credential:{id}");
    let stored = world.service.store.get_value(&label).await.unwrap();
    assert_eq!(stored.unwrap().expose(), "sk-from-phone");
}

#[tokio::test]
async fn an_approval_for_something_that_changed_meanwhile_is_refused() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    let grant = Change::Grant {
        credential_id: id.clone(),
        grantee: bot(&world.finch.0),
        access: CredentialAccess::Read,
        duration: GrantDuration::Always,
        chat_id: None,
    };
    let request = world.service.ask(grant.clone(), None).await.unwrap();
    world.service.rename(&id, "Harmless").await.unwrap();
    let approval = world.app.sign(&request, None);
    let refused = world.service.approve(&request.id, approval).await;
    assert_eq!(code(refused), "request_stale");

    let request = world.service.ask(grant, None).await.unwrap();
    world.service.delete(&id).await.unwrap();
    assert!(world.keychain.labels().is_empty());
    let approval = world.app.sign(&request, None);
    let refused = world.service.approve(&request.id, approval).await;
    assert_eq!(code(refused), "credential_not_found");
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

#[tokio::test]
async fn a_change_that_breaks_a_rule_never_becomes_a_request() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    let voice = create("Voice", CredentialPurpose::Voice);
    let applied = world.approved(voice.clone(), Some(SECRET)).await.unwrap();
    let voice_id = applied.credential.unwrap().id;
    let grant = |credential: &str, grantee, duration, chat: Option<&String>| Change::Grant {
        credential_id: credential.into(),
        grantee,
        access: CredentialAccess::Read,
        duration,
        chat_id: chat.cloned(),
    };
    let (finch, finch_chat) = &world.finch;
    use GrantDuration::{Always, Chat, Once};
    for (change, expected) in [
        (create("example", CredentialPurpose::Agent), "name_taken"),
        (create(" ", CredentialPurpose::Agent), "invalid_name"),
        (
            create("gh", CredentialPurpose::Automation),
            "automation_managed",
        ),
        (voice, "voice_key_exists"),
        (rules(&id, &["https://x.com/path"]), "invalid_hosts"),
        (rules("nope", &[HOST]), "credential_not_found"),
        (grant(&voice_id, bot(finch), Always, None), "invalid_grant"),
        (grant(&id, bot("nobody"), Always, None), "invalid_grant"),
        (
            grant(&id, project(&world.project), Always, None),
            "invalid_grant",
        ),
        (grant(&id, bot(finch), Once, None), "invalid_grant"),
        (
            grant(&id, bot(finch), Chat, Some(&world.atlas.1)),
            "invalid_grant",
        ),
        (
            grant(&id, bot(finch), Always, Some(finch_chat)),
            "invalid_grant",
        ),
    ] {
        let refused = world.service.ask(change.clone(), None).await;
        assert_eq!(code(refused), expected, "{change:?}");
    }
    assert!(world.service.requests().is_empty());
}
