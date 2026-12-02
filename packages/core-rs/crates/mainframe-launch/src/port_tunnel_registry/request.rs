//! The public inputs and outcomes of starting and releasing a port tunnel.

use mainframe_types::events::OriginScheme;

/// What a start asks for beyond the port and its chat scope.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct PortTunnelRequest {
    /// Who is showing the tunnel (a client's tab). `None` pins the tunnel.
    pub consumer: Option<String>,
    /// How cloudflared reaches the dev server. A port has one tunnel, so a
    /// start asking for the other scheme than the running one is refused.
    pub scheme: OriginScheme,
}

/// The result of releasing one consumer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PortTunnelRelease {
    /// The consumer did not hold this port's tunnel; nothing changed.
    NotHeld,
    /// The consumer let go. `stopped` when it was the last holder, so the
    /// tunnel is stopped (or, mid-start, cancelled once the start resolves).
    Released { stopped: bool },
}
