use super::*;

#[rustfmt::skip]
const ROUTES: [(&str, &str, &str, bool, Option<Kind>); 41] = [
    ("event socket", "GET", "/", true, Some(Kind::Socket)),
    ("lsp socket", "GET", "/lsp/p1/rust", true, Some(Kind::Socket)),
    ("chat read", "GET", "/api/chats/c1/messages", false, Some(Kind::Http)),
    ("chat write", "POST", "/api/chats/c1/messages", false, Some(Kind::Http)),
    ("project git", "POST", "/api/projects/p1/git/commit", false, Some(Kind::Http)),
    ("quota refresh", "POST", "/api/providers/claude/quota/refresh", false, Some(Kind::Http)),
    ("adapters read", "GET", "/api/adapters", false, Some(Kind::Http)),
    ("adapter write", "POST", "/api/adapters/claude/agents", false, None),
    ("settings write", "PUT", "/api/settings/general", false, None),
    ("provider credentials", "GET", "/api/settings/providers", false, None),
    ("pairing", "POST", "/api/auth/pair", false, None),
    ("devices", "GET", "/api/auth/devices", false, None),
    ("choose a folder", "GET", "/api/filesystem/browse", false, Some(Kind::Http)),
    ("add that folder", "POST", "/api/projects", false, Some(Kind::Http)),
    ("other file access", "GET", "/api/filesystem/read", false, None),
    ("open an HTML file", "POST", "/api/workspace-html/d1", false, Some(Kind::Http)),
    ("confirm a viewer", "POST", "/api/relay/trust", false, Some(Kind::Http)),
    ("send a hand-off", "POST", "/api/chats/c1/move/offer/serve", false, Some(Kind::Http)),
    ("held hand-offs", "GET", "/api/projects/handoffs", false, Some(Kind::Http)),
    ("follow a share", "POST", "/api/relay/view", false, None),
    ("trusted devices", "GET", "/api/relay/trusted", false, None),
    ("remove a device", "POST", "/api/relay/distrust", false, None),
    ("relay invitations", "POST", "/api/relay/invitations", false, None),
    ("tunnel", "POST", "/api/tunnel/start", false, None),
    ("orchestration mcp", "POST", "/mcp", false, None),
    ("external mcp", "GET", "/api/external-mcp/clients", false, None),
    ("github sign in", "POST", "/api/automation-credentials/github/device/start", false, None),
    ("skills install", "POST", "/api/projects/p1/skills-cli/install", false, None),
    ("acp socket", "GET", "/acp/claude", true, Some(Kind::Socket)),
    ("acp without upgrade", "GET", "/acp/claude", false, None),
    ("rendered page", "GET", "/api/html-preview-document/hp_1", false, Some(Kind::Document)),
    ("rendered page head", "HEAD", "/api/html-preview-document/hp_1", false, None),
    ("rendered page write", "POST", "/api/html-preview-document/hp_1", false, None),
    ("artifact page", "GET", "/api/html-preview-document/artifact/page", false, None),
    ("report host", "GET", "/api/html-preview-document/workspace/host", false, None),
    ("health", "GET", "/health", false, Some(Kind::Http)),
    ("health write", "POST", "/health", false, None),
    ("socket on http route", "GET", "/api/chats", true, None),
    ("root without upgrade", "GET", "/", false, None),
    ("encoded traversal", "GET", "/api/chats/%2E%2E/x", false, None),
    ("prefix lookalike", "GET", "/api/chatsx", false, None),
];

#[test]
fn routes_only_project_work_to_the_daemon() {
    for (name, method, path, upgrade, want) in ROUTES {
        let mut headers = HeaderMap::new();
        if upgrade {
            headers.insert(header::UPGRADE, "WebSocket".parse().unwrap());
        }
        let method = Method::from_bytes(method.as_bytes()).unwrap();
        assert_eq!(route(&method, path, &headers), want, "{name}");
    }
}

#[test]
fn accepts_only_desktop_origins() {
    for origin in [
        "tauri://localhost",
        "http://tauri.localhost",
        "http://localhost:5173",
        "https://127.0.0.1",
    ] {
        assert!(safe_origin(origin), "{origin}");
    }
    for origin in [
        "null",
        "https://evil.example",
        "http://localhost.evil.example",
        "http://localhost:",
        "http://localhost:80/x",
    ] {
        assert!(!safe_origin(origin), "{origin}");
    }
}

#[test]
fn a_document_request_carries_one_ticket_and_nothing_else() {
    for (query, want) in [
        (Some("ticket=a-B_1"), Some("ticket=a-B_1")),
        (Some("x=1&ticket=a&token=b"), Some("ticket=a")),
        (Some("ticket=a&ticket=b"), None),
        (Some("ticket="), None),
        (Some("ticket=a%20b"), None),
        (Some("token=a"), None),
        (None, None),
    ] {
        assert_eq!(document_query(query).as_deref(), want, "{query:?}");
    }
}

#[test]
fn takes_every_token_out_of_the_query() {
    let cases = [
        (Some("token=abc"), Some("abc"), None),
        (Some("a=1&token=abc&b=2"), Some("abc"), Some("a=1&b=2")),
        (Some("%74oken=abc&a=1"), Some("abc"), Some("a=1")),
        (Some("a=1"), None, Some("a=1")),
        (None, None, None),
    ];
    for (query, ticket, rest) in cases {
        let (got_ticket, got_rest) = split_query(query);
        assert_eq!(got_ticket.as_deref(), ticket, "{query:?}");
        assert_eq!(got_rest.as_deref(), rest, "{query:?}");
    }
}
