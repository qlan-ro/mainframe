use super::*;

#[tokio::test]
async fn a_removed_grant_ends_with_the_next_request() {
    let agent = Agent::new().await;
    let chat = agent.world.chat.clone();
    agent.asks(&chat, "GET").await;
    agent.choose(true).await;
    assert!(agent.sends(&chat, "GET").await);
    let service = &agent.world.service;
    let id = service.list().await.unwrap()[0].id.clone();
    let grant = service.grants(&id).await.unwrap()[0].id.clone();
    service.remove_grant(&id, &grant).await.unwrap();
    assert!(!agent.sends(&chat, "GET").await);
    assert_eq!(agent.server.got().len(), 1);
}

#[tokio::test]
async fn one_send_cannot_be_widened_or_spent_on_a_different_address() {
    let agent = Agent::new().await;
    let world = &agent.world;
    agent.asks(&world.chat, "DELETE").await;
    let request = world.service.requests().remove(0);
    let send = request
        .fields
        .grant
        .as_ref()
        .unwrap()
        .send
        .as_deref()
        .unwrap();
    assert_eq!(send, format!("DELETE https://{HOST}/v1/items"));
    let mut forged = world.app.sign(&request, None);
    forged.every_session = true;
    assert!(matches!(
        world.service.approve(&request.id, forged).await,
        Err(CredentialFailure::SignatureInvalid)
    ));
    agent.approve().await;
    assert!(!agent.sends(&world.chat, "GET").await);
    let mut other = Agent::call("DELETE");
    other.url.push_str("/other");
    assert_eq!(
        agent.tools.send(&world.chat, other).await.unwrap(),
        Sent::NeedsApproval
    );
    assert!(agent.sends(&world.chat, "DELETE").await);
    assert!(!agent.sends(&world.chat, "DELETE").await);
}

#[tokio::test]
async fn every_session_survives_restart_but_not_changed_rules_or_deletion() {
    let agent = Agent::new().await;
    let w = &agent.world;
    let id = w.service.list().await.unwrap()[0].id.clone();
    for access in [CredentialAccess::Read, CredentialAccess::ReadWrite] {
        agent.asks(&w.chat, "GET").await;
        agent.choose(true).await;
        assert_eq!(agent.asks(&w.chat, "GET").await, Approval::Approved);
        assert!(agent.sends(&w.finch.1, "GET").await);
        assert!(w.restarted().await.resolve(w.by_finch()).await.is_ok());
        if access == CredentialAccess::Read {
            assert!(!agent.sends(&w.finch.1, "DELETE").await);
        }
        w.approved(
            Change::ChangeRules {
                credential_id: id.clone(),
                hosts: vec![HOST.into()],
                access,
            },
            None,
        )
        .await
        .unwrap();
        assert!(!agent.sends(&w.finch.1, "GET").await);
    }
    agent.asks(&w.chat, "GET").await;
    agent.choose(true).await;
    assert_eq!(agent.asks(&w.chat, "GET").await, Approval::Approved);
    w.approved(
        Change::ChangeRules {
            credential_id: id.clone(),
            hosts: vec![HOST.into(), "other.example.com".into()],
            access: CredentialAccess::ReadWrite,
        },
        None,
    )
    .await
    .unwrap();
    assert!(!agent.sends(&w.finch.1, "GET").await);
    agent.asks(&w.chat, "GET").await;
    agent.choose(true).await;
    w.service.delete(&id).await.unwrap();
    w.credential("Example").await;
    assert!(!agent.sends(&w.finch.1, "GET").await);
}

#[tokio::test]
async fn parallel_requests_only_consume_their_own_decisions() {
    let agent = Agent::new().await;
    let w = &agent.world;
    let first = Agent::call("GET");
    let mut second = first.clone();
    second.url.push_str("/two");
    let ask = async |call: &CredentialCall| agent.tools.ask_once(&w.chat, call).await;
    assert_eq!(ask(&first).await.unwrap(), Approval::Waiting);
    let request = w.service.requests().remove(0);
    assert_eq!(ask(&second).await.unwrap(), Approval::Waiting);
    assert_eq!(agent.asks(&w.chat, "HEAD").await, Approval::Waiting);
    let signed = w.app.sign(&request, None);
    w.service.approve(&request.id, signed).await.unwrap();
    assert_eq!(ask(&second).await.unwrap(), Approval::Waiting);
    assert_eq!(ask(&first).await.unwrap(), Approval::Approved);
    assert!(agent.sends(&w.chat, "GET").await);
    assert!(!agent.sends(&w.chat, "GET").await);
    assert_eq!(w.service.requests().len(), 2);
}

#[tokio::test]
async fn retry_after_the_wait_consumes_the_approval_with_the_send() {
    let agent = Agent::new().await;
    let chat = &agent.world.chat;
    agent.asks(chat, "DELETE").await;
    tokio::time::pause();
    tokio::time::advance(Duration::from_secs(21)).await;
    tokio::time::resume();
    agent.approve().await;
    assert!(agent.sends(chat, "DELETE").await);
    assert!(!agent.sends(chat, "DELETE").await);
    assert_eq!(agent.asks(chat, "DELETE").await, Approval::Waiting);
    assert_eq!(agent.world.service.requests().len(), 1);
}

#[tokio::test]
async fn changed_payload_requires_fresh_approval() {
    use mainframe_orchestration::ports::CredentialAuth;
    let agent = Agent::new().await;
    let chat = &agent.world.chat;
    let original = Agent::call("POST");
    agent.tools.ask_once(chat, &original).await.unwrap();
    agent.approve().await;
    let mut headers = original.clone();
    headers.headers.insert("x-action".into(), "publish".into());
    let mut body = original.clone();
    body.body = Some("different".into());
    let mut auth = original.clone();
    auth.auth = CredentialAuth::Basic { username: None };
    for changed in [headers, body, auth] {
        assert_eq!(
            agent.tools.send(chat, changed.clone()).await.unwrap(),
            Sent::NeedsApproval
        );
        assert_eq!(
            agent.tools.ask_once(chat, &changed).await.unwrap(),
            Approval::Waiting
        );
    }
    assert!(agent.sends(chat, "POST").await);
    assert_eq!(agent.world.service.requests().len(), 3);
}

#[tokio::test]
async fn two_approved_methods_can_both_send_once() {
    let agent = Agent::new().await;
    let chat = &agent.world.chat;
    agent.asks(chat, "GET").await;
    agent.approve().await;
    assert_eq!(agent.asks(chat, "HEAD").await, Approval::Waiting);
    agent.approve().await;
    assert!(agent.sends(chat, "GET").await);
    assert!(agent.sends(chat, "HEAD").await);
    assert!(!agent.sends(chat, "HEAD").await);
    assert!(!agent.sends(chat, "GET").await);
}

#[tokio::test]
async fn an_every_session_grant_settles_other_waiting_chats() {
    let agent = Agent::new().await;
    let w = &agent.world;
    agent.asks(&w.chat, "GET").await;
    let request = w.service.requests().remove(0);
    agent.asks(&w.finch.1, "HEAD").await;
    agent.asks(&w.coordinator.1, "DELETE").await;
    let approval = w.app.sign_scope(&request, None, true);
    w.service.approve(&request.id, approval).await.unwrap();
    assert_eq!(agent.asks(&w.finch.1, "HEAD").await, Approval::Approved);
    assert!(agent.sends(&w.finch.1, "HEAD").await);
    assert_eq!(
        w.service.waiting_chats(),
        HashSet::from([w.coordinator.1.clone()])
    );
}

#[tokio::test]
async fn preview_keeps_only_query_names_and_never_query_values() {
    let agent = Agent::new().await;
    let mut call = Agent::call("POST");
    call.url
        .push_str("?delete&_method=delete&arg=a%26b&arg=two#ignored");
    agent
        .tools
        .ask_once(&agent.world.chat, &call)
        .await
        .unwrap();
    let grant = agent.approve().await;
    assert_eq!(
        grant.send,
        Some(format!(
            "POST https://{HOST}/v1/items?delete&_method=***&arg=***&arg=***"
        ))
    );
}

#[tokio::test]
async fn an_unused_one_time_grant_stops_counting_after_an_hour() {
    let agent = Agent::new().await;
    let w = &agent.world;
    let id = w.service.list().await.unwrap()[0].id.clone();
    for (minutes, counts) in [(59, true), (61, false)] {
        agent.asks(&w.chat, "GET").await;
        agent.approve().await;
        assert_eq!(agent.asks(&w.chat, "GET").await, Approval::Approved);
        let aged = move |db: &DatabaseManager| {
            let sql = "UPDATE credential_approvals SET created_at =
                 strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?1)";
            Ok(db
                .connection()
                .execute(sql, [format!("-{minutes} minutes")])?)
        };
        assert_eq!(w.db.call(aged).await.unwrap(), 1);
        assert_eq!(!w.service.grants(&id).await.unwrap().is_empty(), counts);
        assert_eq!(agent.sends(&w.chat, "GET").await, counts, "{minutes} min");
    }
    assert_eq!(agent.asks(&w.chat, "GET").await, Approval::Waiting);
}

#[tokio::test]
async fn one_chat_waits_for_five_requests_and_leaves_room_for_others() {
    let agent = Agent::new().await;
    let w = &agent.world;
    let call = |item: usize| {
        let mut call = Agent::call("DELETE");
        call.url.push_str(&format!("/{item}"));
        call
    };
    for item in 0..5 {
        let asked = agent.tools.ask_once(&w.chat, &call(item)).await;
        assert_eq!(asked.unwrap(), Approval::Waiting);
    }
    let sixth = agent.tools.ask_once(&w.chat, &call(5)).await.unwrap_err();
    assert!(matches!(sixth, PortError::Public(err) if err.code == ErrorCode::RateLimited));
    let again = agent.tools.ask_once(&w.chat, &call(0)).await;
    assert_eq!(again.unwrap(), Approval::Waiting);
    assert_eq!(agent.asks(&w.finch.1, "DELETE").await, Approval::Waiting);

    let first = w.service.requests().remove(0).id;
    w.service.decline(&first).unwrap();
    let freed = agent.tools.ask_once(&w.chat, &call(5)).await;
    assert_eq!(freed.unwrap(), Approval::Waiting);
}
