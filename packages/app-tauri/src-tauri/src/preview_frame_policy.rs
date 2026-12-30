use std::collections::BTreeSet;

use tauri::http::{header, HeaderMap, HeaderValue};
use url::{Host, Url};

use crate::commands::daemons::{read_registry, resolve_registry_path, DaemonMeta};

const PREVIEW_PATH: &str = "/api/html-preview-document/";
const NO_FRAMES: &str = "frame-src 'none'";
/// The UI build reads the same variable to address project workspaces.
const WORKER_DOMAIN: Option<&str> = option_env!("VITE_MAINFRAME_WORKER_DOMAIN");

pub(crate) fn allow_daemon_frames(headers: &mut HeaderMap, local_port: u16) {
    let Some(policy) = headers
        .get(header::CONTENT_SECURITY_POLICY)
        .and_then(|value| value.to_str().ok())
    else {
        return;
    };
    if !policy.contains(NO_FRAMES) {
        return;
    }

    let registry = read_registry(&resolve_registry_path(None)).unwrap_or_default();
    let sources = frame_sources(local_port, &registry, WORKER_DOMAIN);
    let policy = policy.replace(NO_FRAMES, &format!("frame-src {sources}"));
    if let Ok(value) = HeaderValue::from_str(&policy) {
        headers.insert(header::CONTENT_SECURITY_POLICY, value);
    }
}

fn frame_sources(local_port: u16, registry: &[DaemonMeta], worker_domain: Option<&str>) -> String {
    let mut sources = BTreeSet::from([
        // An SSH worker answers on a forwarded port that is only known once it connects.
        format!("http://127.0.0.1:*{PREVIEW_PATH}"),
        format!("http://localhost:{local_port}{PREVIEW_PATH}"),
    ]);
    sources.extend(registry.iter().filter_map(paired_source));
    sources.extend(worker_domain.and_then(workspace_source));
    sources.into_iter().collect::<Vec<_>>().join(" ")
}

/// Each project workspace has its own host under the worker domain.
fn workspace_source(domain: &str) -> Option<String> {
    let (parents, top) = domain.rsplit_once('.')?;
    let named = |label: &str| {
        !label.is_empty()
            && label
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    };
    let valid = parents.split('.').all(named)
        && top.len() >= 2
        && top.bytes().all(|byte| byte.is_ascii_alphabetic());
    valid.then(|| format!("https://*.{domain}{PREVIEW_PATH}"))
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
            None,
        );
        assert_eq!(
            sources.split_whitespace().collect::<Vec<_>>(),
            [
                "http://127.0.0.1:*/api/html-preview-document/",
                "http://localhost:31500/api/html-preview-document/",
                "https://demo.trycloudflare.com/api/html-preview-document/",
                "https://studio.example.com:8443/api/html-preview-document/",
            ]
        );
    }

    #[test]
    fn project_workspaces_may_be_framed_only_under_the_built_in_domain() {
        assert!(frame_sources(31500, &[], Some("workers.example.com"))
            .split_whitespace()
            .any(|source| source == "https://*.workers.example.com/api/html-preview-document/"));
        let unset = frame_sources(31500, &[], None);
        for invalid in [
            "",
            "com",
            "*.example.com",
            ".example.com",
            "example.com/",
            "example.com:8443",
            "https://example.com",
            "example.com; script-src *",
            "example.com https://evil.example",
            "127.0.0.1",
        ] {
            assert_eq!(frame_sources(31500, &[], Some(invalid)), unset, "{invalid}");
        }
    }

    fn directives(policy: &str) -> Vec<&str> {
        policy.split(';').map(str::trim).collect()
    }

    #[test]
    fn only_the_frame_directive_changes_and_every_source_names_the_preview_path() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let before = config["app"]["security"]["csp"].as_str().unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_str(before).unwrap(),
        );
        allow_daemon_frames(&mut headers, 31500);
        let after = headers[header::CONTENT_SECURITY_POLICY].to_str().unwrap();
        let (before, after) = (directives(before), directives(after));
        assert_eq!(before.len(), after.len());
        for (old, new) in before.iter().zip(&after) {
            if *old == NO_FRAMES {
                let sources = new.strip_prefix("frame-src ").unwrap();
                assert!(sources
                    .split(' ')
                    .all(|source| source.ends_with(PREVIEW_PATH)));
            } else {
                assert_eq!(old, new);
            }
        }
    }
}
