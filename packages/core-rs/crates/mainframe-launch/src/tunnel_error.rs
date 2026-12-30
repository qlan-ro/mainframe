//! Why a tunnel start failed. The text is broadcast as the tunnel's error
//! status and returned by the tunnel routes verbatim, so it is wire contract.

use std::sync::Arc;

/// A failed `TunnelManager::start` or `PortTunnelRegistry::start`. Clone so
/// every waiter joining an in-flight start sees the same outcome.
#[derive(Debug, Clone, thiserror::Error)]
pub enum TunnelStartError {
    #[error("Mainframe is shutting down")]
    ShuttingDown,
    #[error(
        "cloudflared not found. Install it from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"
    )]
    CloudflaredMissing,
    #[error(transparent)]
    Spawn(Arc<std::io::Error>),
    #[error("Tunnel \"{label}\" timed out after {ms}ms")]
    Timeout { label: String, ms: u128 },
    /// `code` is `None` when a signal ended the process; the text then reads
    /// `code null`.
    #[error(
        "Tunnel \"{label}\" process exited before ready (code {})",
        .code.map_or_else(|| "null".to_string(), |code| code.to_string())
    )]
    ExitedEarly { label: String, code: Option<i32> },
    #[error("Tunnel start cancelled")]
    Cancelled,
    /// The start the caller joined ended without publishing an outcome.
    #[error("Tunnel start abandoned")]
    Abandoned,
    /// The port already has a tunnel to an origin of the other scheme. Joining
    /// it would forward an HTTPS URL over plain HTTP (or the reverse).
    #[error(
        "Port {port} is already tunnelled over {}; stop that tunnel to open it over {}",
        .running.as_str().to_uppercase(),
        .requested.as_str().to_uppercase()
    )]
    SchemeMismatch {
        port: u16,
        running: mainframe_types::events::OriginScheme,
        requested: mainframe_types::events::OriginScheme,
    },
    /// An HTTPS dev server the tunnel could not verify, refused before launch.
    /// Certificate checks stay on, so tunnelling it would only fail later.
    #[error("{reason}")]
    OriginRejected { port: u16, reason: String },
    /// The port's tunnel already has `MAX_PORT_TUNNEL_HOLDERS` holders.
    #[error("Port {port}'s tunnel already has the most viewers it keeps; close some of its tabs")]
    TooManyHolders { port: u16 },
}

impl TunnelStartError {
    pub(crate) fn spawn(error: std::io::Error) -> Self {
        if error.kind() == std::io::ErrorKind::NotFound {
            Self::CloudflaredMissing
        } else {
            Self::Spawn(Arc::new(error))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn texts_are_the_broadcast_and_route_strings() {
        let cases = [
            (TunnelStartError::ShuttingDown, "Mainframe is shutting down"),
            (
                TunnelStartError::spawn(std::io::Error::from(std::io::ErrorKind::NotFound)),
                "cloudflared not found. Install it from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/",
            ),
            (
                TunnelStartError::spawn(std::io::Error::other("EACCES")),
                "EACCES",
            ),
            (
                TunnelStartError::Timeout {
                    label: "daemon".into(),
                    ms: 15_000,
                },
                "Tunnel \"daemon\" timed out after 15000ms",
            ),
            (
                TunnelStartError::ExitedEarly {
                    label: "daemon".into(),
                    code: None,
                },
                "Tunnel \"daemon\" process exited before ready (code null)",
            ),
            (
                TunnelStartError::ExitedEarly {
                    label: "daemon".into(),
                    code: Some(1),
                },
                "Tunnel \"daemon\" process exited before ready (code 1)",
            ),
            (TunnelStartError::Cancelled, "Tunnel start cancelled"),
            (TunnelStartError::Abandoned, "Tunnel start abandoned"),
        ];
        for (error, text) in cases {
            assert_eq!(error.to_string(), text);
        }
    }
}
