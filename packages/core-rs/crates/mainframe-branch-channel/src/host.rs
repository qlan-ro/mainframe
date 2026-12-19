use std::net::{IpAddr, SocketAddr};

use tokio::net::UdpSocket;

use crate::ChannelError;

const MAX_ADDRESSES: usize = 8;

/// Interface addresses a peer on the same network can reach without STUN.
/// IPv6 link-local addresses are left out because an SDP candidate cannot carry a scope.
pub(crate) fn addresses() -> Result<Vec<IpAddr>, ChannelError> {
    let mut found: Vec<IpAddr> = Vec::new();
    for interface in if_addrs::get_if_addrs().map_err(ChannelError::Network)? {
        let ip = interface.ip();
        if usable(ip) && !found.contains(&ip) && found.len() < MAX_ADDRESSES {
            found.push(ip);
        }
    }
    if found.is_empty() {
        return Err(ChannelError::NoHostAddress);
    }
    Ok(found)
}

fn usable(ip: IpAddr) -> bool {
    if ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() {
        return false;
    }
    match ip {
        IpAddr::V4(_) => true,
        IpAddr::V6(v6) => !v6.is_unicast_link_local(),
    }
}

pub(crate) async fn bind(addresses: &[IpAddr]) -> Result<Vec<UdpSocket>, ChannelError> {
    let mut sockets = Vec::with_capacity(addresses.len());
    for ip in addresses {
        let socket = UdpSocket::bind(SocketAddr::new(*ip, 0))
            .await
            .map_err(ChannelError::Network)?;
        sockets.push(socket);
    }
    if sockets.is_empty() {
        return Err(ChannelError::NoHostAddress);
    }
    Ok(sockets)
}

#[cfg(test)]
mod tests {
    use super::usable;

    #[test]
    fn only_addresses_a_peer_can_dial_become_candidates() {
        for (ip, expected) in [
            ("192.168.1.20", true),
            ("10.0.0.7", true),
            ("2001:db8::7", true),
            ("127.0.0.1", false),
            ("::1", false),
            ("0.0.0.0", false),
            ("fe80::1", false),
            ("224.0.0.1", false),
        ] {
            assert_eq!(usable(ip.parse().unwrap()), expected, "{ip}");
        }
    }
}
