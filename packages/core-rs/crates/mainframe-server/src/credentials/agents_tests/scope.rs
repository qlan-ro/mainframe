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
