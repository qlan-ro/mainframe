use std::collections::BTreeSet;

use tauri::http::{header, HeaderMap, HeaderValue};
use url::{Host, Url};

use crate::commands::daemons::{read_registry, resolve_registry_path, DaemonMeta};

const PREVIEW_PATH: &str = "/api/html-preview-document/";

pub(crate) fn allow_daemon_frames(headers: &mut HeaderMap, local_port: u16) {
    let Some(policy) = headers
        .get(header::CONTENT_SECURITY_POLICY)
        .and_then(|value| value.to_str().ok())
    else {
        return;
    };
    if !policy.contains("frame-src 'none'") {
        return;
    }

    let registry = read_registry(&resolve_registry_path(None));
    let sources = frame_sources(local_port, &registry);
    let policy = policy.replace("frame-src 'none'", &format!("frame-src {sources}"));
    if let Ok(value) = HeaderValue::from_str(&policy) {
        headers.insert(header::CONTENT_SECURITY_POLICY, value);
    }
}

fn frame_sources(local_port: u16, registry: &[DaemonMeta]) -> String {
    let mut sources = BTreeSet::from([
        format!("http://127.0.0.1:{local_port}{PREVIEW_PATH}"),
        format!("http://localhost:{local_port}{PREVIEW_PATH}"),
    ]);
    sources.extend(registry.iter().filter_map(paired_source));
    sources.into_iter().collect::<Vec<_>>().join(" ")
}

fn paired_source(meta: &DaemonMeta) -> Option<String> {
    if meta.kind != "remote" {
        return None;
    }
    let scheme = meta.scheme.as_deref().unwrap_or("https");
    let url = Url::parse(&format!("{scheme}://{}", meta.host)).ok()?;
    if url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    let host = match url.host()? {
        Host::Domain(host) => host,
        Host::Ipv4(_) => url.host_str()?,
        Host::Ipv6(_) => return None,
    };
    if !host
        .bytes()
        .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-'))
    {
        return None;
    }
    match url.scheme() {
        "https" => {}
        "http" if matches!(host, "localhost" | "127.0.0.1") => {}
        _ => return None,
    }
    Some(format!(
        "{}{PREVIEW_PATH}",
        url.origin().ascii_serialization()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn remote(host: &str, scheme: Option<&str>) -> DaemonMeta {
        DaemonMeta {
            id: "paired".into(),
            kind: "remote".into(),
            label: "Paired".into(),
            host: host.into(),
            device: None,
            paired: None,
            scheme: scheme.map(str::to_string),
        }
    }

    #[test]
    fn frame_sources_include_only_configured_daemon_origins_and_preview_paths() {
        let sources = frame_sources(
            31500,
            &[
                remote("studio.example.com:8443", None),
                remote("demo.trycloudflare.com", None),
                remote("untrusted.example", Some("http")),
                remote("*.example.com", None),
                remote("untrusted.example/path", None),
            ],
        );
        assert_eq!(
            sources.split_whitespace().collect::<Vec<_>>(),
            [
                "http://127.0.0.1:31500/api/html-preview-document/",
                "http://localhost:31500/api/html-preview-document/",
                "https://demo.trycloudflare.com/api/html-preview-document/",
                "https://studio.example.com:8443/api/html-preview-document/",
            ]
        );
    }
}
