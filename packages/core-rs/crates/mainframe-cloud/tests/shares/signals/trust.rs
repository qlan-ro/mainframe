use super::*;
use crate::support::person;
use mainframe_branch_channel::Refusal;

impl Live {
    /// What the owner's worker does with one waiting request.
    async fn answer(&self, grant: &Grant) -> Result<Channel, Error> {
        let offers: Vec<Grant> = serde_json::from_value(self.poll().await).unwrap();
        let offer = offers
            .into_iter()
            .find(|offer| offer.connection_id == grant.connection_id)
            .unwrap();
        self.owner
            .connect(&self.endpoint, &offer, Side::Owner)
            .await
    }

    async fn watch(&self, device: &Device, grant: &Grant) -> Result<Channel, Error> {
        device.connect(&self.endpoint, grant, Side::Viewer).await
    }

    async fn device(&self, name: &str) -> Device {
        Device::load(&self.h.dir.path().join(name)).await.unwrap()
    }
}

fn unverified(result: Result<Channel, Error>) -> Refusal {
    match result {
        Err(Error::Unverified(refusal)) => *refusal,
        Err(error) => panic!("unexpected {error:?}"),
        Ok(_) => panic!("a stream opened to an unknown device"),
    }
}

fn waiting(result: Result<Channel, Error>) -> Refusal {
    match result {
        Err(Error::WaitingForOwner(refusal)) => *refusal,
        Err(error) => panic!("unexpected {error:?}"),
        Ok(_) => panic!("a stream opened to an unknown device"),
    }
}

#[tokio::test]
async fn two_unknown_devices_show_one_code_and_stream_after_both_people_confirm() {
    let live = Live::new().await;
    let laptop = live.device("laptop").await;
    let olivia = &live.team.olivia;

    let grant = live.grant_for(olivia, &laptop).await;
    let there = unverified(live.watch(&laptop, &grant).await);
    let here = unverified(live.answer(&grant).await);
    assert_eq!(there.code, here.code);
    let listed = live.owner.unverified().await.unwrap();
    assert_eq!(listed.len(), 1);
    let listed = serde_json::to_value(&listed[0]).unwrap();
    assert_eq!(
        (&listed["role"], &listed["projectId"], &listed["sourceId"]),
        (&json!("viewer"), &json!("northwind"), &json!(SOURCE))
    );
    assert_eq!(
        (&listed["trusted"], &listed["code"], &listed["publicKey"]),
        (
            &json!(false),
            &json!(there.code),
            &json!(laptop.public_key())
        )
    );

    laptop.trust(there.peer.clone()).await.unwrap();
    let grant = live.grant_for(olivia, &laptop).await;
    let (viewer, owner) = tokio::join!(live.watch(&laptop, &grant), live.answer(&grant));
    assert_eq!(waiting(viewer), there);
    assert_eq!(unverified(owner), here);

    live.owner.trust(here.peer).await.unwrap();
    let grant = live.grant_for(olivia, &laptop).await;
    let (viewer, owner) = tokio::join!(live.watch(&laptop, &grant), live.answer(&grant));
    frame(&mut owner.unwrap(), &mut viewer.unwrap()).await;
    let (mut a, mut b) = live.pair().await;
    frame(&mut a, &mut b).await;
}

#[tokio::test]
async fn an_owner_who_already_trusts_the_viewer_still_sees_the_code() {
    let live = Live::new().await;
    drop(live.pair().await);
    std::fs::remove_dir_all(live.h.dir.path().join("viewer/relay/trusted")).unwrap();
    let grant = live.grant().await;
    let there = unverified(live.watch(&live.viewer, &grant).await);
    assert!(matches!(live.answer(&grant).await, Err(Error::Refused)));
    let listed = live.owner.unverified().await.unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!((listed[0].trusted, &listed[0].code), (true, &there.code));

    live.viewer.trust(there.peer).await.unwrap();
    let (mut a, mut b) = live.pair().await;
    frame(&mut a, &mut b).await;
    assert!(live.owner.unverified().await.unwrap().is_empty());
}

#[tokio::test]
async fn a_member_invented_by_cloud_gets_no_stream_even_with_a_borrowed_proof() {
    let live = Live::new().await;
    let mallory = live.device("mallory").await;
    live.h.sql(
        "INSERT INTO users(id,subject,name,updated_at) VALUES('mallory','idp|mallory','Olivia','t')",
        &[],
    );
    live.h.sql(
        "INSERT INTO memberships(id,project_id,user_id,role,created_at)
         VALUES('invented','northwind','mallory','member','t')",
        &[],
    );
    live.h.sql(
        "UPDATE invitations SET membership_id='invented',invitee_key=?1",
        &[&mallory.public_key()],
    );
    let client = live.h.client(&person("Mallory"));
    let grant = live.grant_for(&client, &mallory).await;
    let refusal = unverified(live.watch(&mallory, &grant).await);
    mallory.trust(refusal.peer).await.unwrap();

    let grant = live.grant_for(&client, &mallory).await;
    let offers = live.poll().await;
    let forged = offers.as_array().unwrap().iter();
    assert!(
        forged
            .clone()
            .all(|offer| offer["introduction"].is_string())
    );
    let (viewer, owner) = tokio::join!(live.watch(&mallory, &grant), live.answer(&grant));
    waiting(viewer);
    assert_eq!(unverified(owner).peer.public_key, mallory.public_key());
}
