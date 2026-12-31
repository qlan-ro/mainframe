//! Who gets a value, for which request, and for how long.

use mainframe_automations::credentials::KeychainState;
use mainframe_types::credential::{CredentialAccess, CredentialPurpose, GrantDuration, Grantee};
use reqwest::{Method, Url};

use super::test_support::{HOST, SECRET, World, bot, create, project};
use super::*;

impl World {
    pub(super) fn lookup(&self, chat: &str, bot: Option<&str>) -> Lookup {
        Lookup {
            credential: "example".into(),
            chat_id: chat.into(),
            bot_id: bot.map(str::to_string),
            project_id: self.project.clone(),
            url: url(&format!("https://{HOST}/v1/items")),
            method: Method::GET,
            target: None,
        }
    }

    pub(super) fn by_finch(&self) -> Lookup {
        self.lookup(&self.finch.1, Some(&self.finch.0))
    }

    /// The value the lookup got, or why it got none.
    pub(super) async fn get(&self, lookup: Lookup) -> Result<String, Refusal> {
        let value = self.service.resolve(lookup).await?;
        Ok(value.expose().to_string())
    }

    pub(super) async fn grant(
        &self,
        id: &str,
        grantee: Grantee,
        duration: GrantDuration,
        chat: Option<&str>,
    ) {
        let change = Change::Grant {
            credential_id: id.into(),
            grantee,
            access: CredentialAccess::Read,
            duration,
            chat_id: chat.map(str::to_string),
        };
        self.approved(change, None).await.unwrap();
    }
}

pub(super) fn url(raw: &str) -> Url {
    Url::parse(raw).unwrap()
}

fn secret() -> Result<String, Refusal> {
    Ok(SECRET.to_string())
}

#[tokio::test]
async fn a_bots_grant_is_for_that_bot_and_not_for_its_coordinator_or_children() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    assert_eq!(
        world.get(world.by_finch()).await,
        Err(Refusal::NeedsApproval)
    );
    world
        .grant(&id, bot(&world.finch.0), GrantDuration::Always, None)
        .await;
    let (parent, child) = (world.finch.1.clone(), world.chat.clone());
    world.delegate(parent, child).await;

    let (finch, coordinator) = (&world.finch.0, &world.coordinator);
    for (lookup, expected) in [
        (world.by_finch(), secret()),
        (
            world.lookup(&coordinator.1, Some(&coordinator.0)),
            Err(Refusal::NeedsApproval),
        ),
        (
            world.lookup(&coordinator.1, Some(finch)),
            Err(Refusal::NoGrant),
        ),
        (
            world.lookup(&world.chat, Some(finch)),
            Err(Refusal::NoGrant),
        ),
        (world.lookup(&world.chat, None), Err(Refusal::NeedsApproval)),
        (world.lookup("unknown", Some(finch)), Err(Refusal::NoGrant)),
        (
            Lookup {
                project_id: "other".into(),
                ..world.by_finch()
            },
            Err(Refusal::NoGrant),
        ),
    ] {
        assert_eq!(world.get(lookup.clone()).await, expected, "{lookup:?}");
    }
}

#[tokio::test]
async fn a_grant_holds_only_for_its_hosts_and_methods() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    world
        .grant(&id, bot(&world.finch.0), GrantDuration::Always, None)
        .await;
    let with = |change: fn(&mut Lookup)| {
        let mut lookup = world.by_finch();
        change(&mut lookup);
        lookup
    };
    for (lookup, expected) in [
        (
            with(|l| l.url = url("https://API.example.com:443/")),
            secret(),
        ),
        (with(|l| l.method = Method::HEAD), secret()),
        (
            with(|l| l.method = Method::POST),
            Err(Refusal::NeedsApproval),
        ),
        (
            with(|l| l.url = url("https://evil.example.com/")),
            Err(Refusal::WrongHost),
        ),
        (
            with(|l| l.url = url("https://api.example.com:8443/")),
            Err(Refusal::WrongHost),
        ),
        (
            with(|l| l.url = url("http://api.example.com/")),
            Err(Refusal::WrongHost),
        ),
        (
            with(|l| l.url = url("http://api.example.com:443/")),
            Err(Refusal::WrongHost),
        ),
        (
            with(|l| l.url = url("https://api.example.com.evil.test/")),
            Err(Refusal::WrongHost),
        ),
        (
            with(|l| l.credential = "other".into()),
            Err(Refusal::Missing),
        ),
    ] {
        assert_eq!(world.get(lookup.clone()).await, expected, "{lookup:?}");
    }
    let used = world.service.list().await.unwrap().remove(0).last_used_at;
    assert!(used.is_some());
}

#[tokio::test]
async fn another_port_needs_its_own_place_among_the_hosts() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    let finch = bot(&world.finch.0);
    world.grant(&id, finch, GrantDuration::Always, None).await;
    let rules = Change::ChangeRules {
        credential_id: id.clone(),
        hosts: vec!["API.example.com:8443".into()],
        access: CredentialAccess::Read,
    };
    let applied = world.approved(rules, None).await.unwrap();
    let hosts = applied.credential.unwrap().hosts;
    assert_eq!(hosts, ["api.example.com:8443"]);
    let at = |port: u16| Lookup {
        url: url(&format!("https://api.example.com:{port}/")),
        ..world.by_finch()
    };
    assert_eq!(world.get(at(8443)).await, Err(Refusal::NeedsApproval));
    world
        .grant(&id, bot(&world.finch.0), GrantDuration::Always, None)
        .await;
    assert_eq!(world.get(at(8443)).await, secret());
    assert_eq!(world.get(at(443)).await, Err(Refusal::WrongHost));
}

#[tokio::test]
async fn a_single_use_is_spent_only_by_a_value_that_was_handed_out() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    let grantee = project(&world.project);
    let chat = Some(world.chat.as_str());
    world.grant(&id, grantee, GrantDuration::Once, chat).await;
    let lookup = || world.lookup(&world.chat, None);

    world.keychain.set_state(KeychainState::Locked);
    assert_eq!(world.get(lookup()).await, Err(Refusal::Locked));
    world.keychain.set_state(KeychainState::Unavailable);
    assert_eq!(world.get(lookup()).await, Err(Refusal::Unavailable));
    world.keychain.set_state(KeychainState::Available);

    let (one, two) = tokio::join!(world.get(lookup()), world.get(lookup()));
    let mut both = [one, two];
    both.sort_by_key(Result::is_err);
    assert_eq!(both, [secret(), Err(Refusal::NeedsApproval)]);
}

#[tokio::test]
async fn a_new_value_keeps_the_grants_and_a_removal_ends_them_at_once() {
    let world = World::new().await;
    let id = world.credential("Example").await;
    world
        .grant(&id, bot(&world.finch.0), GrantDuration::Always, None)
        .await;
    let replace = Change::ReplaceValue {
        credential_id: id.clone(),
    };
    world.approved(replace, Some("sk-new")).await.unwrap();
    assert_eq!(world.get(world.by_finch()).await, Ok("sk-new".into()));

    let grant = world.service.grants(&id).await.unwrap().remove(0).id;
    world.service.remove_grant(&id, &grant).await.unwrap();
    assert_eq!(
        world.get(world.by_finch()).await,
        Err(Refusal::NeedsApproval)
    );
    world.service.delete(&id).await.unwrap();
    assert_eq!(world.get(world.by_finch()).await, Err(Refusal::Missing));
}

#[tokio::test]
async fn voice_and_agent_values_do_not_exist_outside_their_purpose() {
    let world = World::new().await;
    let id = world.credential("Agent key").await;
    let voice = create("Example", CredentialPurpose::Voice);
    let applied = world
        .approved(voice, Some("sk-voice-0123456789abcdef"))
        .await
        .unwrap();
    let voice_id = applied.credential.unwrap().id;

    assert_eq!(world.get(world.by_finch()).await, Err(Refusal::Missing));
    let by_id = Lookup {
        credential: voice_id.clone(),
        ..world.by_finch()
    };
    assert_eq!(world.get(by_id).await, Err(Refusal::Missing));
    let for_agents = world.service.usable_in(&world.chat).await.unwrap();
    let names: Vec<_> = for_agents.iter().map(|c| c.name.as_str()).collect();
    assert_eq!(names, ["Agent key"]);

    let automations = world.service.for_automations();
    assert!(automations.labels().await.is_empty());
    for id in [&id, &voice_id] {
        let label = format!("credential:{id}");
        assert_eq!(automations.get(&label).await.unwrap(), None);
        assert!(automations.delete(&label).await.is_err());
    }

    let voice_url = url(&format!("https://{HOST}/speech"));
    let key = world.service.voice_key(&voice_url).await.unwrap();
    assert_eq!(key.expose(), "sk-voice-0123456789abcdef");
    for elsewhere in ["https://evil.example.com/", "https://api.example.com:8443/"] {
        let refused = world.service.voice_key(&url(elsewhere)).await;
        assert_eq!(refused.unwrap_err(), Refusal::WrongHost, "{elsewhere}");
    }
}

#[tokio::test]
async fn existing_automation_labels_join_with_their_purpose_and_stay_in_step() {
    let world = World::new().await;
    let token = |value: &str| mainframe_automations::credentials::Credentials::token(value.into());
    // Written below the service, as a daemon from before the migration did.
    world
        .service
        .store
        .set("github", token("ghp"))
        .await
        .unwrap();
    world
        .service
        .store
        .set("webhook:h1", token("hook"))
        .await
        .unwrap();
    let service = world.restarted().await;
    let listed = service.list().await.unwrap();
    let rows: Vec<_> = listed
        .iter()
        .map(|c| (c.name.as_str(), c.purpose))
        .collect();
    assert_eq!(rows, [("github", CredentialPurpose::Automation)]);
    assert!(service.usable_in(&world.chat).await.unwrap().is_empty());

    let automations = service.for_automations();
    assert_eq!(automations.get("github").await.unwrap(), Some(token("ghp")));
    automations.set("ado", token("pat")).await.unwrap();
    automations.note_used("ado").await;
    automations.delete("github").await.unwrap();
    let listed = service.list().await.unwrap();
    let rows: Vec<_> = listed
        .iter()
        .map(|c| (c.name.as_str(), c.last_used_at.is_some()))
        .collect();
    assert_eq!(rows, [("ado", true)]);
}
