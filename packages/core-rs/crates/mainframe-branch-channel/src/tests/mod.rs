mod browser;

use std::net::{IpAddr, Ipv4Addr};
use std::time::Duration;

use browser::{Browser, Message, decode};

use crate::{CHUNK, Channel, ChannelError, FRAME_LIMIT, answer_on};

const LOOPBACK: IpAddr = IpAddr::V4(Ipv4Addr::LOCALHOST);
const WAIT: Duration = Duration::from_secs(5);

async fn answered(offer: &str) -> (String, Channel) {
    answer_on(offer, vec![LOOPBACK]).await.unwrap()
}

async fn connected() -> (Browser, Channel) {
    let (mut browser, offer) = Browser::offer().await;
    let (answer, channel) = answered(&offer).await;
    browser.accept(&answer);
    assert!(
        browser.run_until(WAIT, |b| b.open).await,
        "the channel never opened"
    );
    (browser, channel)
}

fn pattern(len: usize) -> Vec<u8> {
    (0..len).map(|i| (i % 251) as u8).collect()
}

fn ends(browser: &Browser) -> usize {
    browser
        .received
        .iter()
        .filter(|m| matches!(m, Message::Text(_)))
        .count()
}

#[tokio::test]
async fn frames_reach_the_viewer_as_chunks_and_an_end_marker() {
    let (mut browser, offer) = Browser::offer().await;
    let (answer, channel) = answered(&offer).await;
    browser.accept(&answer);
    let frames: Vec<Vec<u8>> = [CHUNK * 2 + 5, 1, CHUNK, FRAME_LIMIT].map(pattern).into();
    let send = async {
        for frame in &frames {
            channel.send(frame).await.unwrap();
        }
    };
    let (_, arrived) = tokio::join!(send, browser.run_until(WAIT, |b| ends(b) == frames.len()));
    assert!(arrived);
    assert_eq!(decode(&browser.received), frames);
    assert!(!channel.is_closed());
}

#[tokio::test]
async fn any_message_from_the_viewer_closes_the_channel() {
    let (mut browser, channel) = connected().await;
    browser.write("hello");
    assert!(browser.run_until(WAIT, |_| channel.is_closed()).await);
    assert!(matches!(
        channel.send(b"{}").await,
        Err(ChannelError::Closed)
    ));
}

#[tokio::test]
async fn closing_ends_the_viewer_connection() {
    let (mut browser, channel) = connected().await;
    channel.close().await;
    assert!(channel.is_closed());
    assert!(browser.run_until(WAIT, |b| b.closed).await);
    assert!(matches!(
        channel.send(b"{}").await,
        Err(ChannelError::Closed)
    ));
}

#[tokio::test]
async fn a_viewer_behind_mdns_names_connects_through_its_checks() {
    let (mut browser, offer) = Browser::offer().await;
    let hidden: String = offer
        .lines()
        .map(|line| match line.starts_with("a=candidate:") {
            true => "a=candidate:1 1 udp 2122260223 3f0c5a6e-8f1d.local 50000 typ host\r\n".into(),
            false => format!("{line}\r\n"),
        })
        .collect();
    let (answer, channel) = answered(&hidden).await;
    browser.accept(&answer);
    let send = async { channel.send(b"{}").await.unwrap() };
    let (_, arrived) = tokio::join!(send, browser.run_until(WAIT, |b| ends(b) == 1));
    assert!(arrived);
    assert_eq!(decode(&browser.received), [b"{}".to_vec()]);
}

#[tokio::test]
async fn the_answer_is_complete_and_host_only() {
    let (_, offer) = Browser::offer().await;
    let (answer, _channel) = answered(&offer).await;
    let lines: Vec<&str> = answer.split("\r\n").collect();
    assert_eq!(lines[..4][0], "v=0");
    assert!(lines[1].starts_with("o=- "), "{}", lines[1]);
    assert_eq!(lines.last(), Some(&""));
    let candidates: Vec<&&str> = lines
        .iter()
        .filter(|l| l.starts_with("a=candidate:"))
        .collect();
    assert_eq!(candidates.len(), 1);
    assert!(candidates[0].contains(" 127.0.0.1 ") && candidates[0].contains(" typ host"));
    assert!(lines.contains(&"a=setup:passive"));
    assert!(lines.contains(&"m=application 9 UDP/DTLS/SCTP webrtc-datachannel"));
}

#[tokio::test]
async fn offers_that_are_not_one_data_channel_are_refused() {
    let (_, offer) = Browser::offer().await;
    let media = offer.replace(
        "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
        "m=audio 9 UDP/TLS/RTP/SAVPF 111",
    );
    let section = offer.lines().find(|l| l.starts_with("m=")).unwrap();
    let doubled = format!("{offer}{section}\r\n");
    let oversized = format!("{offer}{}", "a=x\r\n".repeat(4000));
    for (name, sdp) in [
        ("media", media),
        ("two sections", doubled),
        ("oversized", oversized),
        ("garbage", "hello".into()),
    ] {
        let result = answer_on(&sdp, vec![LOOPBACK]).await;
        assert!(matches!(result, Err(ChannelError::InvalidOffer)), "{name}");
    }
}

#[tokio::test]
async fn frames_outside_the_viewer_limit_are_refused() {
    let (_, offer) = Browser::offer().await;
    let (_, channel) = answered(&offer).await;
    for frame in [Vec::new(), pattern(FRAME_LIMIT + 1)] {
        assert!(matches!(
            channel.send(&frame).await,
            Err(ChannelError::FrameSize)
        ));
    }
}
