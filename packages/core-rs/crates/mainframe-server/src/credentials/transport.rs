use std::net::SocketAddr;

use axum::http::HeaderMap;

use crate::net::{is_localhost, is_loopback_request};

/// Whether a secret in this request crossed the network encrypted, or did not
/// cross it. The daemon itself speaks plain HTTP, so a direct network peer
/// never qualifies. A proxy on this computer, such as the tunnel, has to say
/// that its client used HTTPS.
pub(crate) fn is_private_transport(peer: SocketAddr, headers: &HeaderMap) -> bool {
    if !is_localhost(&peer.ip().to_string()) {
        return false;
    }
    let schemes: Vec<_> = headers.get_all("x-forwarded-proto").iter().collect();
    if schemes.is_empty() {
        let proxied = ["forwarded", "cf-connecting-ip"]
            .iter()
            .any(|name| headers.contains_key(*name));
        return !proxied && is_loopback_request(peer, headers);
    }
    schemes.iter().all(|value| {
        value.to_str().is_ok_and(|hops| {
            hops.split(',')
                .all(|hop| hop.trim().eq_ignore_ascii_case("https"))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_value_travels_only_over_https_or_within_this_computer() {
        const LOCAL: &str = "127.0.0.1:4000";
        const PHONE: &str = "192.168.1.20:4000";
        const REMOTE: (&str, &str) = ("x-forwarded-for", "203.0.113.7");
        type Sent = &'static [(&'static str, &'static str)];
        let cases: [(&str, Sent, bool); 9] = [
            (LOCAL, &[], true),
            ("[::1]:4000", &[], true),
            (PHONE, &[], false),
            (PHONE, &[("x-forwarded-proto", "https")], false),
            (LOCAL, &[REMOTE], false),
            (LOCAL, &[("cf-connecting-ip", "203.0.113.7")], false),
            (LOCAL, &[REMOTE, ("x-forwarded-proto", "https")], true),
            (LOCAL, &[REMOTE, ("x-forwarded-proto", "http")], false),
            (
                LOCAL,
                &[REMOTE, ("x-forwarded-proto", "https, http")],
                false,
            ),
        ];
        for (peer, sent, allowed) in cases {
            let mut headers = HeaderMap::new();
            for (name, value) in sent {
                headers.append(*name, value.parse().unwrap());
            }
            let got = is_private_transport(peer.parse().unwrap(), &headers);
            assert_eq!(got, allowed, "{peer} {sent:?}");
        }
    }
}
