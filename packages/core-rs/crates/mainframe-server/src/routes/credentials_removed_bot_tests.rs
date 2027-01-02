//! A bot that was removed: no chat of it may ask for a credential or use one.

use std::time::Duration;

use mainframe_db::ConsultQuestion;
use mainframe_runtime::test_support::poll_until;
use mainframe_types::credential::{CredentialAccess, GrantDuration, Grantee};
use serde_json::{Value, json};

use super::call_tests::get;
use super::waiting_tests::Desk;
use crate::credentials::test_support::{World, bot, code, project};
use crate::credentials::{Change, CredentialFailure, EnvKeyFailure};

impl Desk {
    async fn removes_finch(&self) {
        let World { project, finch, .. } = &self.world;
        let route = format!("DELETE /api/projects/{project}/bots/{}", finch.0);
        self.client.data(&route, "").await;
    }

    /// A chat in which the coordinator asked Finch something.
    async fn consult(&self) -> String {
        let (chat, finch) = (self.another_chat().await, self.world.finch.0.clone());
        let (home, consult) = (self.world.coordinator.1.clone(), chat.clone());
        let bound = self.world.db.call(move |db| {
            let question = ConsultQuestion {
                home: &home,
                message_id: None,
                question: "Check it",
                draft: None,
            };
            db.project_bots.reserve_consult(&finch, "r1", &question)?;
            db.project_bots.bind_consult(&finch, "r1", &consult)
        });
        bound.await.unwrap();
        chat
    }

    async fn change(
        &self,
        grantee: Grantee,
        duration: GrantDuration,
        chat: Option<&str>,
    ) -> Change {
        Change::Grant {
            credential_id: self.world.service.list().await.unwrap()[0].id.clone(),
            grantee,
            access: CredentialAccess::Read,
            duration,
            chat_id: chat.map(str::to_owned),
        }
    }

    fn asking(&self) -> Vec<String> {
        let requests = self.world.service.requests();
        let chats = requests
            .into_iter()
            .map(|one| one.fields.grant.unwrap().chat_id.unwrap());
        chats.collect()
    }
}

fn refused(answer: &str) -> bool {
    answer.contains("was removed") && answer.contains("credential_refused")
}

#[tokio::test]
async fn a_removed_bot_stops_asking_and_cannot_ask_again() {
    let desk = Desk::new().await;
    let direct = desk.world.finch.1.clone();
    let consult = desk.consult().await;
    let task = desk.another_chat().await;
    desk.world.delegate(direct.clone(), task.clone()).await;
    let mut agents = Vec::new();
    for (asked, chat) in [&direct, &consult, &task].into_iter().enumerate() {
        let token = desk.works(chat).await;
        agents.push((token.clone(), desk.waits_for(&token, "items", 15_000)));
        desk.until_waiting(asked + 1).await;
    }
    desk.agent_asks(&desk.world.chat).await;
    desk.agent_asks(&desk.world.coordinator.1).await;

    desk.removes_finch().await;
    let others = [&desk.world.chat, &desk.world.coordinator.1];
    assert_eq!(
        desk.asking(),
        others.map(String::clone),
        "only theirs are left"
    );
    assert_eq!(desk.row(&direct).await["displayStatus"], "working");
    for (token, call) in agents {
        let answer = call.await.unwrap();
        assert!(refused(&answer), "the call that waited: {answer}");
        for args in [get("items", 1000), get("more", 1000)] {
            let answer = desk.calls(&token, "credential_request", args).await;
            assert!(refused(&answer), "a new call: {answer}");
        }
        let list = desk.calls(&token, "credential_list", json!({})).await;
        assert_eq!(list, r#"{"credentials":[]}"#);
        let name = json!({ "name": "POSTBOX_KEY" });
        let answer = desk.calls(&token, "env_key_request", name).await;
        assert!(refused(&answer), "a key for a program: {answer}");
    }
    assert_eq!(desk.asking().len(), 2);
    for request in desk.world.service.requests() {
        let approval = desk.world.app.sign(&request, None);
        let approved = desk.world.service.approve(&request.id, approval).await;
        assert!(approved.unwrap().grant.is_some());
    }
}

#[tokio::test]
async fn an_older_client_cannot_name_a_removed_bots_chat() {
    use GrantDuration::{Always, Chat, Once};
    let desk = Desk::new().await;
    let (finch, direct) = desk.world.finch.clone();
    let consult = desk.consult().await;
    let home = project(&desk.world.project);
    desk.removes_finch().await;
    for (grantee, duration, chat) in [
        (&home, Once, Some(&direct)),
        (&home, Chat, Some(&direct)),
        (&home, Chat, Some(&consult)),
        (&bot(&finch), Chat, Some(&direct)),
        (&bot(&finch), Always, None),
    ] {
        let chat = chat.map(String::as_str);
        let change = desk.change(grantee.clone(), duration, chat).await;
        let asked = desk.world.service.ask(change.clone(), None).await;
        assert_eq!(code(asked), "invalid_grant", "{change:?}");
    }
}

#[tokio::test]
async fn an_approval_signed_before_the_removal_is_worth_nothing_after_it() {
    let desk = Desk::new().await;
    let (finch, direct) = desk.world.finch.clone();
    let lasting = desk.change(bot(&finch), GrantDuration::Always, None).await;
    let lasting = desk.world.service.ask(lasting, None).await.unwrap();
    desk.agent_asks(&direct).await;
    let service = &desk.world.service;
    let signed: Vec<_> = service.requests().into_iter().collect();
    assert_eq!(signed.len(), 2);
    desk.removes_finch().await;
    for request in signed {
        for every in [false, request.id != lasting.id] {
            let approval = desk.world.app.sign_scope(&request, None, every);
            let refused = service.approve(&request.id, approval).await;
            assert!(matches!(refused, Err(CredentialFailure::RequestUsed)));
        }
    }
    let id = service.list().await.unwrap()[0].id.clone();
    assert!(service.grants(&id).await.unwrap().is_empty());
}

#[tokio::test]
async fn grants_given_before_the_removal_end_with_it() {
    let desk = Desk::new().await;
    let (finch, direct) = desk.world.finch.clone();
    let token = desk.works(&direct).await;
    let plain = desk.works(&desk.world.chat).await;
    let lasting = desk.change(bot(&finch), GrantDuration::Always, None).await;
    desk.world.approved(lasting, None).await.unwrap();
    desk.agent_asks(&desk.world.chat).await;
    let [request] = &desk.world.service.requests()[..] else {
        panic!("one request waits")
    };
    let every = desk.world.app.sign_scope(request, None, true);
    desk.world
        .service
        .approve(&request.id, every)
        .await
        .unwrap();
    let approved = async |token: &str| {
        let list = desk.calls(token, "credential_list", json!({})).await;
        let list: Value = serde_json::from_str(&list).unwrap();
        list["credentials"][0]["approved"].clone()
    };
    assert_eq!(approved(&token).await, "read");
    desk.removes_finch().await;
    assert_eq!(approved(&token).await, Value::Null);
    let answer = desk
        .calls(&token, "credential_request", get("items", 1000))
        .await;
    assert!(refused(&answer), "{answer}");
    assert_eq!(
        approved(&plain).await,
        "read",
        "every other session keeps it"
    );
}

#[tokio::test]
async fn a_request_for_a_coordinator_ends_when_it_is_replaced() {
    let desk = Desk::new().await;
    let (id, finch) = (desk.world.coordinator.0.clone(), &desk.world.finch.0);
    for holder in [&id, finch] {
        let lasting = desk.change(bot(holder), GrantDuration::Always, None).await;
        desk.world.service.ask(lasting, None).await.unwrap();
    }
    let route = format!("/api/projects/{}/bots/coordinator", desk.world.project);
    let next = json!({ "previousId": id, "name": "Wren" }).to_string();
    desk.client.send(&format!("POST {route}"), &next).await;
    let left = desk.world.service.requests();
    let left: Vec<_> = left
        .into_iter()
        .map(|one| one.fields.grant.unwrap())
        .collect();
    assert_eq!(left.len(), 1);
    assert_eq!(left[0].grantee, bot(finch));
}

#[tokio::test]
async fn a_removal_waits_its_turn_and_a_key_filled_in_after_it_goes_nowhere() {
    let desk = Desk::new().await;
    let (world, service) = (&desk.world, &desk.world.service);
    let (finch, direct) = world.finch.clone();
    let folder = tempfile::tempdir().unwrap();
    let place = [
        folder.path().to_str().unwrap().into(),
        world.project.clone(),
    ];
    let set = "UPDATE projects SET path = ?1 WHERE id = ?2";
    let moved = world
        .db
        .call(move |db| Ok::<_, mainframe_db::DbError>(db.connection().execute(set, place)?));
    assert_eq!(moved.await.unwrap(), 1);
    service.ask_env_key(&direct, "POSTBOX_KEY").await.unwrap();
    let key = service.env_keys(&direct).remove(0).id;
    let removed = async || {
        let (project, finch) = (world.project.clone(), finch.clone());
        let bot = world
            .db
            .call(move |db| db.project_bots.get(&project, &finch));
        bot.await.unwrap().unwrap().removed_at.is_some()
    };

    let deciding = world.deciding().await;
    let ((), (early, answered)) = tokio::join!(desk.removes_finch(), async {
        let (most, step) = (Duration::from_millis(300), Duration::from_millis(10));
        let early = poll_until(most, step, &removed).await.is_ok();
        drop(deciding);
        (
            early,
            service.answer_env_key(&key, Some("made-up-value")).await,
        )
    });
    assert!(!early, "a grant being stored would outlive the bot");
    assert!(removed().await);
    assert!(matches!(answered, Err(EnvKeyFailure::NotFound)));
    assert!(!folder.path().join(".env.local").exists());
}
