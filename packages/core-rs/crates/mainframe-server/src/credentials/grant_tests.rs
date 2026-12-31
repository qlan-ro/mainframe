//! Who a grant may name for a chat, and what the approval shows about it.

use mainframe_types::credential::{CredentialAccess, GrantDuration};

use super::test_support::{World, bot, code, project};
use super::*;

impl World {
    pub(crate) async fn delegate(&self, parent: String, child: String) {
        let delegated = self.db.call(move |db| {
            db.connection().execute(
                "INSERT INTO delegated_tasks (id, parent_chat_id, child_chat_id, status, depth,
                 created_at, updated_at) VALUES ('t', ?1, ?2, 'running', 1, 'now', 'now')",
                [&parent, &child],
            )?;
            Ok(())
        });
        delegated.await.unwrap();
    }
}

fn for_project(world: &World, credential: &str, chat: &str) -> Change {
    Change::Grant {
        credential_id: credential.into(),
        grantee: project(&world.project),
        access: CredentialAccess::Read,
        duration: GrantDuration::Chat,
        chat_id: Some(chat.into()),
    }
}

#[tokio::test]
async fn a_project_grant_for_a_bots_chat_is_refused_and_names_the_way_out() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    for chat in [&world.finch.1, &world.coordinator.1] {
        let refused = world
            .service
            .ask(for_project(&world, &id, chat), None)
            .await;
        let error = refused.unwrap_err();
        assert_eq!(error.code(), "invalid_grant");
        assert!(error.to_string().contains("grant the bot"), "{error}");
    }
    let finch = bot(&world.finch.0);
    let chat = Some(world.finch.1.as_str());
    world.grant(&id, finch, GrantDuration::Chat, chat).await;
}

#[tokio::test]
async fn a_chat_that_became_a_bots_ends_the_request_and_the_grant() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    let change = for_project(&world, &id, &world.chat);
    let mut wider = change.clone();
    if let Change::Grant { access, .. } = &mut wider {
        *access = CredentialAccess::ReadWrite;
    }
    let request = world.service.ask(wider, None).await.unwrap();
    world.approved(change, None).await.unwrap();
    let (finch, chat) = (world.finch.0.clone(), world.chat.clone());
    let moved = world.db.call(move |db| {
        let sql = "UPDATE project_bots SET chat_id = ?2 WHERE id = ?1";
        Ok(db.connection().execute(sql, [&finch, &chat])?)
    });
    moved.await.unwrap();

    let approval = world.app.sign(&request, None);
    let refused = world.service.approve(&request.id, approval).await;
    assert_eq!(code(refused), "invalid_grant");
    let by_bot = world.lookup(&world.chat, Some(&world.finch.0));
    assert_eq!(world.get(by_bot).await, Err(Refusal::NeedsApproval));
}

#[tokio::test]
async fn a_grant_for_a_delegated_chat_says_so_in_what_is_signed() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    let change = for_project(&world, &id, &world.chat);
    let plain = world.service.ask(change.clone(), None).await.unwrap();
    assert!(!plain.fields.grant.as_ref().unwrap().delegated);

    let (parent, child) = (world.finch.1.clone(), world.chat.clone());
    world.delegate(parent, child).await;
    let approval = world.app.sign(&plain, None);
    let refused = world.service.approve(&plain.id, approval).await;
    assert_eq!(code(refused), "request_stale");

    let request = world.service.ask(change, None).await.unwrap();
    assert!(request.fields.grant.as_ref().unwrap().delegated);
    let mut hidden = request.clone();
    hidden.fields.grant.as_mut().unwrap().delegated = false;
    let approval = world.app.sign(&hidden, None);
    let refused = world.service.approve(&request.id, approval).await;
    assert_eq!(code(refused), "signature_invalid");
    let approval = world.app.sign(&request, None);
    world.service.approve(&request.id, approval).await.unwrap();
}

#[tokio::test]
async fn a_grant_is_signed_with_its_project_and_worker() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    let worker = world.service.status().await.unwrap().worker_id;
    for (grantee, duration, chat_id) in [
        (bot(&world.finch.0), GrantDuration::Always, None),
        (
            project(&world.project),
            GrantDuration::Chat,
            Some(world.chat.clone()),
        ),
    ] {
        let change = Change::Grant {
            credential_id: id.clone(),
            grantee,
            access: CredentialAccess::Read,
            duration,
            chat_id,
        };
        let request = world.service.ask(change, None).await.unwrap();
        let grant = request.fields.grant.clone().unwrap();
        assert_eq!(request.fields.worker_id, worker);
        assert_eq!(grant.project_id, world.project);
        assert_eq!(grant.project_name, "project");

        let altered = |change: fn(&mut CheckedFields)| {
            let mut request = request.clone();
            change(&mut request.fields);
            world.app.sign(&request, None)
        };
        for approval in [
            altered(|fields| fields.worker_id = "other".into()),
            altered(|fields| fields.grant.as_mut().unwrap().project_id = "other".into()),
            altered(|fields| fields.grant.as_mut().unwrap().project_name = "Other".into()),
        ] {
            let refused = world.service.approve(&request.id, approval).await;
            assert_eq!(code(refused), "signature_invalid");
        }
        let approval = world.app.sign(&request, None);
        world.service.approve(&request.id, approval).await.unwrap();
    }
}
