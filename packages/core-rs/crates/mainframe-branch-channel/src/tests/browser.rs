//! A str0m offerer standing in for the Chromium viewer in `connection.ts`:
//! one negotiated, ordered channel with id 0 and host candidates only.
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::{Duration, Instant};

use str0m::change::{SdpAnswer, SdpPendingOffer};
use str0m::channel::{ChannelConfig, ChannelId};
use str0m::net::{Protocol, Receive};
use str0m::{Candidate, Event, Input, Output, Rtc};
use tokio::net::UdpSocket;

pub(super) enum Message {
    Binary(Vec<u8>),
    Text(String),
}

pub(super) struct Browser {
    rtc: Rtc,
    socket: UdpSocket,
    local: SocketAddr,
    pub(super) channel: ChannelId,
    pending: Option<SdpPendingOffer>,
    pub(super) open: bool,
    pub(super) closed: bool,
    pub(super) received: Vec<Message>,
}

impl Browser {
    pub(super) async fn offer() -> (Self, String) {
        let socket = UdpSocket::bind("127.0.0.1:0").await.unwrap();
        let local = socket.local_addr().unwrap();
        let mut rtc = Rtc::builder()
            .set_crypto_provider(Arc::new(str0m::crypto::from_feature_flags()))
            .build(Instant::now());
        rtc.add_local_candidate(Candidate::host(local, "udp").unwrap());
        let mut change = rtc.sdp_api();
        let channel = change.add_channel_with_config(ChannelConfig {
            label: "view".into(),
            negotiated: Some(0),
            ..ChannelConfig::default()
        });
        let (offer, pending) = change.apply().unwrap();
        let browser = Self {
            rtc,
            socket,
            local,
            channel,
            pending: Some(pending),
            open: false,
            closed: false,
            received: Vec::new(),
        };
        (browser, offer.to_sdp_string())
    }

    pub(super) fn accept(&mut self, answer: &str) {
        let answer = SdpAnswer::from_sdp_string(answer).unwrap();
        let pending = self.pending.take().unwrap();
        self.rtc.sdp_api().accept_answer(pending, answer).unwrap();
    }

    pub(super) fn write(&mut self, text: &str) {
        let mut channel = self.rtc.channel(self.channel).unwrap();
        assert!(channel.write(false, text.as_bytes()).unwrap());
    }

    /// Runs the peer until `done` holds or the time is up; returns whether it held.
    pub(super) async fn run_until(
        &mut self,
        limit: Duration,
        done: impl Fn(&Self) -> bool,
    ) -> bool {
        let stop = Instant::now() + limit;
        let mut buf = vec![0; 2048];
        while !done(self) {
            let wake = self.drain().min(stop);
            if Instant::now() >= stop || self.closed && !self.rtc.is_alive() {
                return done(self);
            }
            let sleep = tokio::time::sleep_until(wake.into());
            tokio::select! {
                Ok((n, source)) = self.socket.recv_from(&mut buf) => {
                    let receive = Receive {
                        proto: Protocol::Udp,
                        source,
                        destination: self.local,
                        contents: buf[..n].try_into().unwrap(),
                    };
                    let _ = self.rtc.handle_input(Input::Receive(Instant::now(), receive));
                }
                () = sleep => {
                    let _ = self.rtc.handle_input(Input::Timeout(Instant::now()));
                }
            }
        }
        true
    }

    fn drain(&mut self) -> Instant {
        loop {
            if !self.rtc.is_alive() {
                self.closed = true;
                return Instant::now() + Duration::from_millis(10);
            }
            match self.rtc.poll_output() {
                Ok(Output::Timeout(at)) => return at,
                Ok(Output::Transmit(t)) => {
                    let _ = self.socket.try_send_to(&t.contents, t.destination);
                }
                Ok(Output::Event(event)) => self.event(event),
                Err(_) => {
                    self.closed = true;
                    return Instant::now() + Duration::from_millis(10);
                }
            }
        }
    }

    fn event(&mut self, event: Event) {
        match event {
            Event::ChannelOpen(id, _) if id == self.channel => self.open = true,
            Event::ChannelData(data) if data.binary => {
                self.received.push(Message::Binary(data.data))
            }
            Event::ChannelData(data) => {
                self.received
                    .push(Message::Text(String::from_utf8(data.data).unwrap()));
            }
            Event::ChannelClose(_) | Event::Closed => self.closed = true,
            _ => {}
        }
    }
}

/// Mirrors `decoder` in `frames.ts`: binary parts of 1..=16 KiB, then `"end"`.
pub(super) fn decode(messages: &[Message]) -> Vec<Vec<u8>> {
    let mut frames = Vec::new();
    let mut parts = Vec::new();
    for message in messages {
        match message {
            Message::Text(text) => {
                assert_eq!(text, "end");
                frames.push(std::mem::take(&mut parts));
            }
            Message::Binary(bytes) => {
                assert!((1..=crate::CHUNK).contains(&bytes.len()));
                parts.extend_from_slice(bytes);
                assert!(parts.len() <= crate::FRAME_LIMIT);
            }
        }
    }
    assert!(parts.is_empty(), "a frame was left without its end marker");
    frames
}
