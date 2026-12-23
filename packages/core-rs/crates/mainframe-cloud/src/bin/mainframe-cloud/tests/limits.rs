use super::{Service, advance};
use crate::{
    client_address::{Proxies, bucket},
    limit::STARTS,
};
use axum::http::{HeaderMap, HeaderValue};
use std::net::IpAddr;

fn client(proxies: &str, peer: &str, forwarded: &[&'static str]) -> String {
    let mut headers = HeaderMap::new();
    for line in forwarded {
        headers.append("x-forwarded-for", HeaderValue::from_static(line));
    }
    Proxies::parse(proxies)
        .unwrap()
        .client(peer.parse().unwrap(), &headers)
        .to_string()
}

#[test]
fn only_the_trusted_proxy_can_name_the_client() {
    let network = "10.0.1.0/24";
    assert_eq!(
        client(network, "203.0.113.9", &["198.51.100.7"]),
        "203.0.113.9"
    );
    assert_eq!(client(network, "10.0.2.5", &["198.51.100.7"]), "10.0.2.5");
    assert_eq!(
        client(network, "10.0.1.5", &["198.51.100.7"]),
        "198.51.100.7"
    );
    assert_eq!(
        client(network, "::ffff:10.0.1.5", &["198.51.100.7"]),
        "198.51.100.7"
    );
    assert_eq!(client(network, "10.0.1.5", &[]), "10.0.1.5");
}

#[test]
fn addresses_the_client_invented_are_ignored() {
    let network = "10.0.1.0/24";
    let spoofed = ["192.0.2.1, 198.51.100.7"];
    assert_eq!(client(network, "10.0.1.5", &spoofed), "198.51.100.7");
    let lines = ["192.0.2.1", "198.51.100.7, 10.0.1.9"];
    assert_eq!(client(network, "10.0.1.5", &lines), "198.51.100.7");
    assert_eq!(
        client(network, "10.0.1.5", &["198.51.100.7, junk"]),
        "10.0.1.5"
    );
}

#[test]
fn an_ipv6_network_counts_as_one_client() {
    let address = |value: &str| bucket(value.parse::<IpAddr>().unwrap());
    assert_eq!(address("2001:db8:1:2::1"), address("2001:db8:1:2:ffff::9"));
    assert_ne!(address("2001:db8:1:2::1"), address("2001:db8:1:3::1"));
}

#[tokio::test]
async fn sign_in_is_limited_per_forwarded_client_and_recovers() {
    let service = Service::new().await;
    let start = async |client: &str| {
        let request = service
            .post("/auth/device")
            .header("x-forwarded-for", client);
        request.send().await.unwrap()
    };
    for _ in 0..STARTS {
        assert_eq!(start("198.51.100.7").await.status(), 200);
    }
    let refused = start("203.0.113.1, 198.51.100.7").await;
    assert_eq!(refused.status(), 429);
    assert_eq!(refused.headers()["retry-after"], "60");
    assert_eq!(start("198.51.100.8").await.status(), 200);
    advance(61).await;
    assert_eq!(start("198.51.100.7").await.status(), 200);
}
