use axum::http::{HeaderMap, Method, header};
use percent_encoding::percent_decode_str;

use crate::access::valid_ticket;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Kind {
    Http,
    Socket,
    /// A page a frame loads. It can't send the member's ticket, so the daemon's own decides.
    Document,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Methods {
    Any,
    Read,
}

const SOCKETS: [&str; 3] = ["/", "/lsp/*/*", "/acp/*"];

const HTTP: [(&str, Methods); 15] = [
    ("/api/chats", Methods::Any),
    ("/api/projects", Methods::Any),
    ("/api/tags", Methods::Any),
    ("/api/git", Methods::Any),
    ("/api/session-transcripts/resolve", Methods::Any),
    ("/api/providers/*/quota", Methods::Any),
    ("/api/workspace-html", Methods::Any),
    ("/api/relay/trust", Methods::Any),
    ("/api/relay/unverified", Methods::Read),
    ("/api/adapters", Methods::Read),
    ("/api/commands", Methods::Read),
    ("/api/filesystem/browse", Methods::Read),
    ("/api/lsp/languages", Methods::Read),
    ("/api/settings/general", Methods::Read),
    ("/api/providers/cli-status", Methods::Read),
];

/// Pages published in a session. Its other pages, under two more segments, stay closed.
const DOCUMENT: &str = "/api/html-preview-document/*";

const EXCLUDED: [&str; 1] = ["/api/projects/*/skills-cli"];

fn segments(path: &str) -> Option<Vec<&str>> {
    let rest = path.strip_prefix('/')?;
    if rest.is_empty() {
        return Some(Vec::new());
    }
    let lowered = rest.to_ascii_lowercase();
    if ["%2e", "%2f", "%5c", "\\"]
        .iter()
        .any(|bad| lowered.contains(bad))
    {
        return None;
    }
    let parts: Vec<&str> = rest.split('/').collect();
    parts
        .iter()
        .all(|part| !part.is_empty() && *part != "." && *part != "..")
        .then_some(parts)
}

fn covers(pattern: &str, path: &[&str], exact: bool) -> bool {
    let pattern: Vec<&str> = pattern.split('/').filter(|s| !s.is_empty()).collect();
    let length_ok = if exact {
        pattern.len() == path.len()
    } else {
        pattern.len() <= path.len()
    };
    length_ok
        && pattern
            .iter()
            .zip(path)
            .all(|(want, got)| *want == "*" || want == got)
}

fn upgrade(headers: &HeaderMap) -> bool {
    headers
        .get(header::UPGRADE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.eq_ignore_ascii_case("websocket"))
}

/// Classifies a request the gateway may forward, or `None` when it must not.
pub(crate) fn route(method: &Method, path: &str, headers: &HeaderMap) -> Option<Kind> {
    let path = segments(path)?;
    if upgrade(headers) {
        let socket = *method == Method::GET && SOCKETS.iter().any(|p| covers(p, &path, true));
        return socket.then_some(Kind::Socket);
    }
    if EXCLUDED.iter().any(|p| covers(p, &path, false)) {
        return None;
    }
    if covers(DOCUMENT, &path, true) {
        return (*method == Method::GET).then_some(Kind::Document);
    }
    let read = *method == Method::GET || *method == Method::HEAD;
    if read && path == ["health"] {
        return Some(Kind::Http);
    }
    HTTP.iter()
        .any(|(p, methods)| covers(p, &path, false) && (read || *methods == Methods::Any))
        .then_some(Kind::Http)
}

/// The desktop app origins; native clients send no origin at all.
pub(crate) fn safe_origin(origin: &str) -> bool {
    if matches!(
        origin,
        "tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost"
    ) {
        return true;
    }
    let Some(rest) = origin
        .strip_prefix("http://")
        .or_else(|| origin.strip_prefix("https://"))
    else {
        return false;
    };
    let (host, port) = rest
        .split_once(':')
        .map_or((rest, None), |(h, p)| (h, Some(p)));
    (host == "localhost" || host == "127.0.0.1")
        && port
            .is_none_or(|p| !p.is_empty() && p.len() <= 5 && p.bytes().all(|b| b.is_ascii_digit()))
}

fn is_token(pair: &str) -> bool {
    let key = pair.split('=').next().unwrap_or_default().replace('+', " ");
    percent_decode_str(&key).decode_utf8_lossy() == "token"
}

/// The ticket from the query string, and the query to send on without it.
pub(crate) fn split_query(query: Option<&str>) -> (Option<String>, Option<String>) {
    let Some(query) = query else {
        return (None, None);
    };
    let mut ticket = None;
    let mut kept = Vec::new();
    for pair in query.split('&').filter(|pair| !pair.is_empty()) {
        if is_token(pair) {
            let value = pair.split_once('=').map_or("", |(_, v)| v);
            ticket = Some(percent_decode_str(value).decode_utf8_lossy().into_owned());
        } else {
            kept.push(pair);
        }
    }
    (ticket, (!kept.is_empty()).then(|| kept.join("&")))
}

/// The query to send on for a document: its one ticket and nothing else.
pub(crate) fn document_query(query: Option<&str>) -> Option<String> {
    let mut tickets = query?.split('&').filter_map(|p| p.strip_prefix("ticket="));
    let ticket = tickets.next().filter(|ticket| valid_ticket(ticket))?;
    tickets.next().is_none().then(|| format!("ticket={ticket}"))
}

pub(crate) fn bearer(headers: &HeaderMap) -> Option<String> {
    let value = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    value.strip_prefix("Bearer ").map(str::to_owned)
}

#[cfg(test)]
#[path = "policy_tests.rs"]
mod tests;
