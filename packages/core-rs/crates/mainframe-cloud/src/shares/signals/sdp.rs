use std::collections::HashSet;
use std::net::IpAddr;

use serde::Deserialize;

use crate::ApiError;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Description {
    sdp: String,
}

impl Description {
    pub(super) fn offer(self) -> Result<String, ApiError> {
        self.validate(&["actpass"])
    }

    pub(super) fn answer(self) -> Result<String, ApiError> {
        self.validate(&["active", "passive"])
    }

    fn validate(self, roles: &[&str]) -> Result<String, ApiError> {
        if self.sdp.len() > 16 * 1024 || !valid(&self.sdp, roles) {
            return Err(ApiError::bad_request(
                "invalid_sdp",
                "Expected a WebRTC data channel with local candidates.",
            ));
        }
        Ok(self.sdp)
    }
}

fn valid(sdp: &str, roles: &[&str]) -> bool {
    let mut lines = sdp.lines();
    if lines.next() != Some("v=0")
        || !lines.next().is_some_and(origin)
        || lines.next() != Some("s=-")
        || lines.next() != Some("t=0 0")
    {
        return false;
    }
    let mut seen = HashSet::new();
    for line in lines {
        if !line.bytes().all(|b| b.is_ascii_graphic() || b == b' ') {
            return false;
        }
        let (key, value) = field(line);
        if !seen.insert(key) && key != "a=candidate" {
            return false;
        }
        let ok = match key {
            "m" => data_channel(line),
            "c" => address(line),
            "a=candidate" => seen.contains("m") && host_candidate(value),
            "a=setup" => roles.contains(&value),
            "a=sctp-port" => seen.contains("m") && port(value),
            "a=ice-ufrag" => ice(value, 4),
            "a=ice-pwd" => ice(value, 22),
            "a=fingerprint" => fingerprint(value),
            _ => optional(line),
        };
        if !ok {
            return false;
        }
    }
    [
        "m",
        "c",
        "a=candidate",
        "a=setup",
        "a=sctp-port",
        "a=ice-ufrag",
        "a=ice-pwd",
        "a=fingerprint",
    ]
    .iter()
    .all(|key| seen.contains(key))
}

fn field(line: &str) -> (&str, &str) {
    if line.starts_with("m=") {
        ("m", "")
    } else if line.starts_with("c=") {
        ("c", "")
    } else {
        line.split_once(':').unwrap_or((line, ""))
    }
}

fn optional(line: &str) -> bool {
    match line.trim_end() {
        "a=extmap-allow-mixed"
        | "a=msid-semantic: WMS"
        | "a=msid-semantic:WMS *"
        | "a=end-of-candidates"
        | "a=sendrecv"
        | "a=ice-options:trickle"
        | "a=ice-options:trickle renomination" => true,
        _ => match line.split_once(':') {
            Some(("a=group", value)) => value.strip_prefix("BUNDLE ").is_some_and(mid),
            Some(("a=mid", value)) => mid(value),
            Some(("a=max-message-size", value)) => value.parse::<u64>().is_ok(),
            _ => false,
        },
    }
}

fn mid(value: &str) -> bool {
    value == "data" || value.parse::<u16>().is_ok()
}

fn origin(line: &str) -> bool {
    matches!(line.split(' ').collect::<Vec<_>>().as_slice(),
        ["o=-", id, version, "IN", "IP4" | "IP6", ip]
        if id.parse::<u64>().is_ok() && version.parse::<u64>().is_ok() && ip.parse::<IpAddr>().is_ok())
}

fn address(line: &str) -> bool {
    matches!(line.split(' ').collect::<Vec<_>>().as_slice(),
        ["c=IN", "IP4" | "IP6", ip] if ip.parse::<IpAddr>().is_ok())
}

fn port(value: &str) -> bool {
    value.parse::<u16>().is_ok_and(|n| n != 0)
}

fn data_channel(line: &str) -> bool {
    matches!(line.split(' ').collect::<Vec<_>>().as_slice(),
        ["m=application", p, "UDP/DTLS/SCTP", "webrtc-datachannel"] if port(p))
}

fn ice(value: &str, min: usize) -> bool {
    (min..=256).contains(&value.len())
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/'))
}

fn fingerprint(value: &str) -> bool {
    let Some(hash) = value.strip_prefix("sha-256 ") else {
        return false;
    };
    let mut bytes = hash.split(':');
    (0..32).all(|_| {
        bytes
            .next()
            .is_some_and(|byte| byte.len() == 2 && byte.bytes().all(|b| b.is_ascii_hexdigit()))
    }) && bytes.next().is_none()
}

fn host_candidate(value: &str) -> bool {
    let fields = value.split(' ').collect::<Vec<_>>();
    let [
        foundation,
        "1",
        protocol,
        priority,
        host,
        p,
        "typ",
        "host",
        attrs @ ..,
    ] = fields.as_slice()
    else {
        return false;
    };
    let local = host.strip_suffix(".local").is_some_and(|name| {
        (1..=63).contains(&name.len())
            && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    });
    ice(foundation, 1)
        && foundation.len() <= 32
        && matches!(*protocol, "udp" | "UDP" | "tcp" | "TCP")
        && priority.parse::<u32>().is_ok()
        && (local || host.parse::<IpAddr>().is_ok())
        && port(p)
        && attrs.chunks(2).all(|pair| match pair {
            ["generation" | "network-id" | "network-cost", n] => n.parse::<u32>().is_ok(),
            ["ufrag", ufrag] => ice(ufrag, 4),
            ["tcptype", "active" | "passive" | "so"] => true,
            _ => false,
        })
}
