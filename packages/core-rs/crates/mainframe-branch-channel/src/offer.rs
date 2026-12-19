use std::net::IpAddr;
use std::sync::Arc;
use std::time::Instant;
use str0m::channel::{ChannelConfig, ChannelId};
use str0m::{Candidate, Rtc};
use tokio::net::UdpSocket;

use str0m::change::SdpOffer;

use crate::ChannelError;

const SDP_LIMIT: usize = 16 * 1024;
const DATA_SECTION: &str = "UDP/DTLS/SCTP webrtc-datachannel";

pub(crate) async fn parse(sdp: &str) -> Result<SdpOffer, ChannelError> {
    if sdp.len() > SDP_LIMIT {
        return Err(ChannelError::InvalidOffer);
    }
    let sections: Vec<&str> = sdp.lines().filter(|l| l.starts_with("m=")).collect();
    let [section] = sections.as_slice() else {
        return Err(ChannelError::InvalidOffer);
    };
    if !(section.starts_with("m=application ") && section.ends_with(DATA_SECTION)) {
        return Err(ChannelError::InvalidOffer);
    }
    let mut kept = String::new();
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_millis(650);
    for line in sdp.lines() {
        if line.starts_with("a=candidate:")
            && let Some(host) = line.split(' ').nth(4)
            && host.parse::<IpAddr>().is_err()
        {
            let Some(ip) = resolve(host, deadline).await else {
                continue;
            };
            kept.push_str(&line.replacen(&format!(" {host} "), &format!(" {ip} "), 1));
            kept.push_str("\r\n");
            continue;
        }
        kept.push_str(line);
        kept.push_str("\r\n");
    }
    SdpOffer::from_sdp_string(&kept).map_err(|_| ChannelError::InvalidOffer)
}

async fn resolve(host: &str, deadline: tokio::time::Instant) -> Option<IpAddr> {
    let name = host.strip_suffix(".local")?;
    if !(1..=63).contains(&name.len())
        || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        || tokio::time::Instant::now() >= deadline
    {
        return None;
    }
    let lookup = tokio::net::lookup_host((format!("{host}."), 0));
    let found = tokio::time::timeout_at(deadline, lookup).await.ok()?.ok()?;
    found
        .map(|a| a.ip())
        .find(|ip| !ip.is_loopback() && !ip.is_unspecified() && !ip.is_multicast())
}

/// The origin username is informational (RFC 8866 §5.2); browsers send `-`.
pub(crate) fn finish(answer: &str) -> String {
    answer
        .lines()
        .map(
            |line| match line.strip_prefix("o=").and_then(|o| o.split_once(' ')) {
                Some((_, rest)) => format!("o=- {rest}\r\n"),
                None => format!("{line}\r\n"),
            },
        )
        .collect()
}

pub(crate) fn accept(
    offer: SdpOffer,
    sockets: &[UdpSocket],
) -> Result<(Rtc, ChannelId, String), ChannelError> {
    super::driver::quiet(|| {
        let mut rtc = Rtc::builder()
            .set_crypto_provider(Arc::new(str0m::crypto::from_feature_flags()))
            .build(Instant::now());
        for socket in sockets {
            let addr = socket.local_addr().map_err(ChannelError::Network)?;
            let candidate =
                Candidate::host(addr, "udp").map_err(|_| ChannelError::NoHostAddress)?;
            rtc.add_local_candidate(candidate);
        }
        let answer = rtc
            .sdp_api()
            .accept_offer(offer)
            .map_err(|_| ChannelError::InvalidOffer)?;
        let id = rtc.direct_api().create_data_channel(ChannelConfig {
            label: "view".into(),
            negotiated: Some(0),
            ..ChannelConfig::default()
        });
        Ok((rtc, id, finish(&answer.to_sdp_string())))
    })
}
