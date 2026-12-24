use super::*;
use crate::{Binding, Grant, Kind, Side};
use std::path::PathBuf;

struct Person {
    home: tempfile::TempDir,
    device: Device,
    ids: PeerIds,
}

impl Person {
    async fn new(name: &str) -> Self {
        let home = tempfile::tempdir().unwrap();
        let device = Device::load(home.path()).await.unwrap();
        let ids = PeerIds {
            user_id: format!("user-{name}"),
            membership_id: format!("member-{name}"),
        };
        Self { home, device, ids }
    }

    fn peer(&self) -> Peer {
        self.device.end(self.ids.clone()).unwrap()
    }

    fn invitations(&self) -> Vec<PathBuf> {
        records(&self.home.path().join("relay/invitations")).unwrap()
    }
}

/// A stream from `owner` to `viewer`, as Cloud would describe it.
fn grant(owner: Peer, viewer: Peer, introduction: Option<String>) -> Grant {
    Grant {
        connection_id: "connection".into(),
        ticket: "ticket".into(),
        binding: Binding {
            kind: Kind::Share,
            project_id: "north".into(),
            resource_id: "share".into(),
            source_id: "source".into(),
            revision: "1".into(),
            owner,
            viewer,
        },
        introduction,
    }
}

fn open(invited: &Invited, inviter: Peer, invitee: PeerIds) -> Invitation {
    Invitation {
        project_id: "north".into(),
        secret: invited.secret.clone(),
        proof: invited.proof.clone(),
        inviter,
        invitee,
    }
}

type Change = fn(&mut Peer, &Peer);
const CHANGES: [(&str, Change); 3] = [
    ("user", |peer, other| {
        peer.user_id.clone_from(&other.user_id)
    }),
    ("membership", |peer, other| {
        peer.membership_id.clone_from(&other.membership_id);
    }),
    ("key", |peer, other| {
        peer.public_key.clone_from(&other.public_key)
    }),
];

#[tokio::test]
async fn an_invitation_proves_both_people_and_refuses_every_substitution() {
    let (owner, guest) = (Person::new("owner").await, Person::new("guest").await);
    let stranger = Person::new("stranger").await.peer();
    let invited = owner
        .device
        .invite("north".into(), owner.ids.clone())
        .await
        .unwrap();
    for (field, change) in CHANGES {
        let mut inviter = owner.peer();
        change(&mut inviter, &stranger);
        let forged = open(&invited, inviter, guest.ids.clone());
        let result = guest.device.accept(forged).await;
        assert!(matches!(result, Err(Error::Invitation)), "{field}");
    }
    let genuine = open(&invited, owner.peer(), guest.ids.clone());
    let reply = guest.device.accept(genuine).await.unwrap();
    for (field, change) in CHANGES {
        let mut viewer = guest.peer();
        change(&mut viewer, &stranger);
        let forged = grant(owner.peer(), viewer, Some(reply.proof.clone()));
        let result = owner.device.authorize(&forged, Side::Owner).await;
        assert!(matches!(result, Err(Error::Unverified(_))), "{field}");
    }
    let own_proof = grant(owner.peer(), stranger.clone(), Some(invited.proof.clone()));
    let result = owner.device.authorize(&own_proof, Side::Owner).await;
    assert!(matches!(result, Err(Error::Unverified(_))));

    let honest = grant(owner.peer(), guest.peer(), Some(reply.proof));
    owner.device.authorize(&honest, Side::Owner).await.unwrap();
    guest.device.authorize(&honest, Side::Viewer).await.unwrap();
    assert!(owner.invitations().is_empty(), "one device per invitation");
}

#[tokio::test]
async fn a_withdrawn_or_stale_invitation_proves_nothing() {
    for case in ["withdrawn", "stale"] {
        let (owner, guest) = (Person::new("owner").await, Person::new("guest").await);
        let invited = owner
            .device
            .invite("north".into(), owner.ids.clone())
            .await
            .unwrap();
        let link = open(&invited, owner.peer(), guest.ids.clone());
        let reply = guest.device.accept(link).await.unwrap();
        if case == "withdrawn" {
            owner.device.forget(invited.proof).await.unwrap();
        } else {
            let path = owner.invitations().remove(0);
            let mut pending: Pending =
                serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
            pending.created -= KEEP_SECONDS + 1;
            save(&path, &pending).unwrap();
        }
        let late = grant(owner.peer(), guest.peer(), Some(reply.proof));
        let result = owner.device.authorize(&late, Side::Owner).await;
        assert!(matches!(result, Err(Error::Unverified(_))), "{case}");
    }
}

#[tokio::test]
async fn confirming_a_second_device_keeps_the_first_and_both_screens_show_one_code() {
    let (owner, guest) = (Person::new("owner").await, Person::new("guest").await);
    let mut laptop = Person::new("guest").await;
    laptop.ids = guest.ids.clone();
    for person in [&guest, &laptop] {
        let stream = grant(owner.peer(), person.peer(), None);
        let Err(Error::Unverified(here)) = owner.device.authorize(&stream, Side::Owner).await
        else {
            panic!("the owner must confirm this device");
        };
        let Err(Error::Unverified(there)) = person.device.authorize(&stream, Side::Viewer).await
        else {
            panic!("the viewer must confirm this device");
        };
        assert_eq!(here.code, there.code);
        assert_eq!(here.peer, person.peer());
        let groups: Vec<_> = here.code.split(' ').collect();
        assert_eq!(groups.len(), 12);
        assert!(
            groups
                .iter()
                .all(|g| g.len() == 5 && g.bytes().all(|b| b.is_ascii_digit()))
        );
        let listed = owner.device.unverified().await.unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!((&listed[0].peer, &listed[0].code), (&here.peer, &here.code));
        assert_eq!(listed[0].role, Side::Viewer);
        assert_eq!(
            person.device.unverified().await.unwrap()[0].role,
            Side::Owner
        );
        owner.device.trust(person.peer()).await.unwrap();
        assert!(owner.device.unverified().await.unwrap().is_empty());
    }
    for person in [&guest, &laptop] {
        let stream = grant(owner.peer(), person.peer(), None);
        owner.device.authorize(&stream, Side::Owner).await.unwrap();
    }
    let unseen = Person::new("unseen").await.peer();
    let result = owner.device.trust(unseen).await;
    assert!(matches!(result, Err(Error::NotWaiting)));
}

#[tokio::test]
async fn a_substituted_key_or_id_changes_the_code() {
    let (owner, guest) = (Person::new("owner").await, Person::new("guest").await);
    let stranger = Person::new("stranger").await.peer();
    let honest = trust::code(&owner.peer(), &guest.peer()).unwrap();
    for (field, change) in CHANGES {
        let mut fake = guest.peer();
        change(&mut fake, &stranger);
        assert_ne!(
            trust::code(&owner.peer(), &fake).unwrap(),
            honest,
            "{field}"
        );
    }
}

#[tokio::test]
async fn invented_viewers_cannot_fill_the_disk() {
    let owner = Person::new("owner").await;
    for n in 0..105 {
        let mut viewer = owner.peer();
        viewer.user_id = n.to_string();
        let stream = grant(owner.peer(), viewer, None);
        assert!(owner.device.authorize(&stream, Side::Owner).await.is_err());
    }
    let listed = owner.device.unverified().await.unwrap();
    assert_eq!(listed.len(), 100);
    assert!(listed.iter().any(|item| item.peer.user_id == "104"));
}

#[tokio::test]
async fn an_unused_invitation_cannot_bring_a_removed_device_back() {
    let (owner, guest) = (Person::new("owner").await, Person::new("guest").await);
    let device = &owner.device;
    let invited = device.invite("north".into(), owner.ids.clone());
    let link = open(&invited.await.unwrap(), owner.peer(), guest.ids.clone());
    let proof = guest.device.accept(link).await.unwrap().proof;
    let plain = grant(owner.peer(), guest.peer(), None);
    assert!(device.authorize(&plain, Side::Owner).await.is_err());
    device.trust(guest.peer()).await.unwrap();
    assert_eq!(device.trusted().await.unwrap()[0].peer, guest.peer());
    assert!(device.distrust(guest.peer()).await.unwrap());

    let introduced = grant(owner.peer(), guest.peer(), Some(proof));
    let result = device.authorize(&introduced, Side::Owner).await;
    assert!(matches!(result, Err(Error::Unverified(_))));
    device.trust(guest.peer()).await.unwrap();
    device.authorize(&introduced, Side::Owner).await.unwrap();
}
