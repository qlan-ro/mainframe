//! Which pages may call the daemon from a browser.
//!
//! The interface has an address of its own, so no page on a local port is trusted.
//! Native clients send no `Origin` and aren't checked here.

use axum::http::uri::Authority;
use axum::http::{HeaderMap, Uri};

/// The desktop interface. Without this exact address in `Access-Control-Allow-Origin`
/// the packaged app waits for its daemon forever.
pub const APP_ORIGIN: &str = "tauri://localhost";

/// The same interface in a desktop app on Windows, where Tauri can't serve its own scheme.
const WINDOWS_APP_ORIGIN: &str = "http://tauri.localhost";

/// The transcript page inside the phone app. Equals the port in
/// `packages/mobile/lib/transcript-assets.ts`.
const PHONE_PAGE_ORIGIN: &str = "http://127.0.0.1:39827";

/// The pages that may call this daemon: the interface, and what a development or test
/// run named when it started the daemon.
#[derive(Clone, Debug, Default)]
pub struct PageOrigins {
    development: Vec<String>,
}

impl PageOrigins {
    /// `list` has exact addresses such as `http://localhost:5174`, separated by commas.
    pub fn with_development(list: &str) -> Self {
        let named = list.split(',').map(str::trim).filter(|o| !o.is_empty());
        let (development, refused): (Vec<_>, Vec<_>) =
            named.map(str::to_string).partition(|o| is_local_page(o));
        if !refused.is_empty() {
            tracing::warn!(?refused, "not an address of a page on this computer");
        }
        Self { development }
    }

    pub(crate) fn is_app(&self, origin: &str) -> bool {
        origin == APP_ORIGIN || self.development.iter().any(|named| named == origin)
    }

    /// `needs_token` says that the caller is let in only with a device token. Another
    /// program on this computer could take the address of a phone's or Windows app's page.
    pub(crate) fn allows(&self, origin: &str, needs_token: bool) -> bool {
        self.is_app(origin)
            || (needs_token && [PHONE_PAGE_ORIGIN, WINDOWS_APP_ORIGIN].contains(&origin))
    }
}

/// `http(s)://localhost:<port>` or `http(s)://127.0.0.1:<port>`.
fn is_local_page(origin: &str) -> bool {
    let rest = origin
        .strip_prefix("http://")
        .or_else(|| origin.strip_prefix("https://"));
    let Some((host, port)) = rest.and_then(|rest| rest.split_once(':')) else {
        return false;
    };
    (host == "localhost" || host == "127.0.0.1")
        && port.bytes().all(|b| b.is_ascii_digit())
        && port.parse::<u16>().is_ok()
}

/// True when `origin` is the address the request was sent to. The phone app's sockets
/// send that one. A proxy that rewrites `Host` keeps the address in `X-Forwarded-Host`.
pub(crate) fn is_own_origin(origin: &str, headers: &HeaderMap) -> bool {
    let Ok(origin) = origin.parse::<Uri>() else {
        return false;
    };
    let default_port = match origin.scheme_str() {
        Some("http") => 80,
        Some("https") => 443,
        _ => return false,
    };
    let address = |authority: &Authority| {
        let port = authority.port_u16().unwrap_or(default_port);
        (authority.host().to_ascii_lowercase(), port)
    };
    let own = origin.authority().map(address);
    ["host", "x-forwarded-host"].iter().any(|name| {
        let sent_to = headers.get(*name).and_then(|value| value.to_str().ok());
        let sent_to = sent_to.and_then(|value| value.parse::<Authority>().ok());
        sent_to.is_some_and(|sent_to| own == Some(address(&sent_to)))
    })
}

#[cfg(test)]
#[path = "cors_origin_tests.rs"]
mod tests;
