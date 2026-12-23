use super::*;
use mainframe_branch_channel::Peer;

fn viewer(live: &Live, trusted: &[mainframe_branch_channel::Trusted]) -> Peer {
    let key = live.viewer.public_key();
    let found = trusted.iter().find(|item| item.peer.public_key == key);
    found.unwrap().peer.clone()
}

#[tokio::test]
async fn removing_a_device_ends_its_stream_at_once_and_asks_for_a_new_confirmation() {
    let live = Live::new().await;
    let (mut a, mut b) = live.pair().await;
    frame(&mut a, &mut b).await;
    let peer = viewer(&live, &live.owner.trusted().await.unwrap());

    let waiting = tokio::spawn(async move { a.request().await.is_err() });
    tokio::task::yield_now().await;
    assert!(live.owner.distrust(peer.clone()).await.unwrap());
    timeout(Duration::from_secs(1), async {
        assert!(waiting.await.unwrap(), "a blocked read ends");
        assert!(b.next_frame(&mut Snapshot::default()).await.is_err());
    })
    .await
    .unwrap();
    assert!(live.owner.trusted().await.unwrap().is_empty());
    assert!(!live.owner.distrust(peer.clone()).await.unwrap());

    let (owner, viewer) = live.connect(live.grant().await).await;
    assert!(matches!(owner, Err(Error::Unverified(_))));
    assert!(viewer.is_err());
    live.owner.trust(peer).await.unwrap();
    let (mut a, mut b) = live.pair().await;
    frame(&mut a, &mut b).await;
}

#[tokio::test]
async fn removing_one_device_leaves_the_streams_of_others_open() {
    let live = Live::new().await;
    let (mut a, mut b) = live.pair().await;
    let mut other = viewer(&live, &live.owner.trusted().await.unwrap());
    other.membership_id = "another".into();
    assert!(!live.owner.distrust(other).await.unwrap());
    frame(&mut a, &mut b).await;
}

#[tokio::test]
async fn an_idle_stream_sends_nothing_more_after_the_removal() {
    let live = Live::new().await;
    let (mut a, _b) = live.pair().await;
    let peer = viewer(&live, &live.owner.trusted().await.unwrap());
    live.owner.distrust(peer).await.unwrap();
    for _ in 0..2 {
        let request = Default::default();
        let sent = a
            .respond(
                &mut Snapshot::default(),
                request,
                b"{\"revision\":\"v\",\"title\":\"t\",\"rows\":[]}",
            )
            .await;
        assert!(sent.is_err());
    }
}
