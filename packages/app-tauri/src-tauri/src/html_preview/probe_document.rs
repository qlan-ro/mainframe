//! The isolation probe's document (todo #437), built here and nowhere else.
//!
//! The probe's verdict sets the process-wide gate that every page open
//! checks, so the document it judges must be the host's own. The UI sends
//! only the URL the probe tries to reach (the daemon's health check), which
//! must parse as a plain `http(s)` health URL. The script (`probe.js`), the
//! policy the document carries and the URL it tries to navigate to are all
//! fixed in this binary.

use super::policy::{DOCUMENT_CSP, DOCUMENT_URL};

/// The probe's in-page script. `__MF_PROBE_TARGET__` and `__MF_PROBE_NAVIGATION__` are filled in below.
const PROBE_SCRIPT: &str = include_str!("probe.js");

/// Where the probe tries to navigate. The renderer serves nothing there; the
/// navigation handler refuses it and the host counts the refusal.
pub const PROBE_NAVIGATION_URL: &str = "mfpreview://localhost/probe-navigation";

/// The path the probe's target must end with: the daemon's health check.
const HEALTH_PATH: &str = "/health";

/// A URL the probe may try to reach: `http(s)`, a host, no credentials, query
/// or fragment, and a path ending in `/health`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProbeTarget(url::Url);

impl ProbeTarget {
    pub fn parse(raw: &str) -> Result<Self, String> {
        let invalid = || "invalid html preview probe target".to_string();
        let url = url::Url::parse(raw).map_err(|_| invalid())?;
        let plain = matches!(url.scheme(), "http" | "https")
            && url.host_str().is_some_and(|h| !h.is_empty())
            && url.username().is_empty()
            && url.password().is_none()
            && url.query().is_none()
            && url.fragment().is_none()
            && url.path().ends_with(HEALTH_PATH);
        if plain {
            Ok(ProbeTarget(url))
        } else {
            Err(invalid())
        }
    }
}

/// A string as a JavaScript literal that cannot end the inline `<script>` it sits in.
fn script_literal(value: &str) -> String {
    serde_json::Value::String(value.to_string())
        .to_string()
        .replace('<', "\\u003c")
}

/// The policy as a meta tag: the header's, without the sandbox only a header can carry.
fn meta_policy() -> &'static str {
    DOCUMENT_CSP
        .strip_suffix("; sandbox allow-scripts")
        .unwrap_or(DOCUMENT_CSP)
}

/// The probe document for `target`: the preview's policy, a flag an inline
/// script sets, and the probe script, inline like any page's.
pub fn probe_document(target: &ProbeTarget) -> String {
    debug_assert!(PROBE_NAVIGATION_URL.starts_with(DOCUMENT_URL));
    let script = PROBE_SCRIPT
        .replacen("__MF_PROBE_TARGET__", &script_literal(target.0.as_str()), 1)
        .replacen(
            "__MF_PROBE_NAVIGATION__",
            &script_literal(PROBE_NAVIGATION_URL),
            1,
        );
    format!(
        "<!doctype html><html><head><meta charset=\"utf-8\">\
<meta http-equiv=\"Content-Security-Policy\" content=\"{}\">\
<meta name=\"referrer\" content=\"no-referrer\">\
<style>html{{background:#fff;color:#111;color-scheme:light}}</style></head>\
<body><script>window.__mfInlineScripts=true</script><script>{script}</script></body></html>",
        meta_policy()
    )
}

#[cfg(test)]
#[path = "probe_document_tests.rs"]
mod tests;
