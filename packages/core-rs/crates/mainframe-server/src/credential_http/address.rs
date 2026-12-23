//! Which computers a stored credential may be sent to: public ones. A name
//! that points into the local network would let an approved host reach it.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};

use mainframe_orchestration::errors::{ErrorCode, PortError, ToolError};
use reqwest::Url;

fn refused() -> PortError {
    PortError::Public(ToolError::new(
        ErrorCode::CredentialRefused,
        "This address is private or on this computer. A credential is only sent to public ones.",
    ))
}

fn unknown_host() -> PortError {
    PortError::Public(ToolError::new(
        ErrorCode::RequestFailed,
        "The host name could not be found.",
    ))
}

/// The host without the brackets of an IPv6 address.
fn host(url: &Url) -> &str {
    let host = url.host_str().unwrap_or_default();
    host.trim_start_matches('[').trim_end_matches(']')
}

/// Refuses what is private by its spelling, before anybody is asked.
pub(super) fn check_literal(url: &Url) -> Result<(), PortError> {
    let name = host(url).trim_end_matches('.');
    let public = match name.parse() {
        Ok(ip) => is_public(ip),
        Err(_) => !name.is_empty() && name != "localhost" && !name.ends_with(".localhost"),
    };
    if public { Ok(()) } else { Err(refused()) }
}

/// The addresses of `url`'s host. All have to be public, and the request goes
/// to one of these: a second lookup could answer something else.
pub(super) async fn locate(url: &Url) -> Result<Vec<SocketAddr>, PortError> {
    check_literal(url)?;
    let port = url.port_or_known_default().unwrap_or(443);
    let found: Vec<SocketAddr> = tokio::net::lookup_host((host(url), port))
        .await
        .map_err(|_| unknown_host())?
        .collect();
    if found.is_empty() {
        return Err(unknown_host());
    }
    all_public(&found)?;
    Ok(found)
}

fn all_public(found: &[SocketAddr]) -> Result<(), PortError> {
    if found.iter().all(|address| is_public(address.ip())) {
        Ok(())
    } else {
        Err(refused())
    }
}

fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => is_public_v4(ip),
        IpAddr::V6(ip) => is_public_v6(ip),
    }
}

fn is_public_v4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    let shared = a == 100 && (64..128).contains(&b);
    let protocol = a == 192 && b == 0 && c == 0;
    let benchmark = a == 198 && (b == 18 || b == 19);
    !(a == 0
        || a >= 224
        || shared
        || protocol
        || benchmark
        || ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        || ip.is_documentation())
}

/// Only global unicast, without the ranges that carry an IPv4 address or a
/// tunnel inside. A network without IPv4 reaches those hosts under
/// `64:ff9b::/96`, so there the address inside counts.
fn is_public_v6(ip: Ipv6Addr) -> bool {
    if let Some(ip) = ip.to_ipv4_mapped() {
        return is_public_v4(ip);
    }
    if let [0x64, 0xff9b, 0, 0, 0, 0, ..] = ip.segments() {
        let [.., a, b, c, d] = ip.octets();
        return is_public_v4(Ipv4Addr::new(a, b, c, d));
    }
    let [first, second, ..] = ip.segments();
    let global = first & 0xe000 == 0x2000;
    let special = first == 0x2001 && (second < 0x0200 || second == 0x0db8);
    let six_to_four = first == 0x2002;
    let documentation = first == 0x3fff && second < 0x1000;
    global && !special && !six_to_four && !documentation
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_public_addresses_pass() {
        for (ip, public) in [
            ("93.184.215.14", true),
            ("100.63.0.1", true),
            ("172.32.0.1", true),
            ("0.0.0.0", false),
            ("10.1.2.3", false),
            ("100.64.0.1", false),
            ("127.0.0.1", false),
            ("169.254.169.254", false),
            ("172.16.0.1", false),
            ("192.0.0.8", false),
            ("192.168.1.4", false),
            ("198.18.0.1", false),
            ("224.0.0.1", false),
            ("255.255.255.255", false),
            ("2606:4700::1111", true),
            ("::", false),
            ("::1", false),
            ("::ffff:127.0.0.1", false),
            ("::ffff:93.184.215.14", true),
            ("::127.0.0.1", false),
            ("64:ff9b::5db8:d70e", true),
            ("64:ff9b::7f00:1", false),
            ("64:ff9b::a01:203", false),
            ("64:ff9b:1::5db8:d70e", false),
            ("2002:7f00:1::", false),
            ("2001:0:1::", false),
            ("2001:db8::1", false),
            ("fc00::1", false),
            ("fd12::1", false),
            ("fe80::1", false),
            ("ff02::1", false),
        ] {
            assert_eq!(is_public(ip.parse().unwrap()), public, "{ip}");
        }
    }

    #[test]
    fn one_private_address_among_public_ones_is_enough_to_refuse() {
        let public: SocketAddr = "93.184.215.14:443".parse().unwrap();
        let private: SocketAddr = "192.168.1.4:443".parse().unwrap();
        assert!(all_public(&[public]).is_ok());
        assert!(all_public(&[public, private]).is_err());
    }

    #[tokio::test]
    async fn a_local_name_or_address_is_never_located() {
        for url in [
            "https://localhost/",
            "https://LOCALHOST./",
            "https://api.localhost/",
            "https://127.1/",
            "https://2130706433/",
            "https://[::1]:8443/",
            "https://192.168.1.4/",
        ] {
            let url = Url::parse(url).unwrap();
            assert!(check_literal(&url).is_err(), "{url}");
            assert!(locate(&url).await.is_err(), "{url}");
        }
    }
}
