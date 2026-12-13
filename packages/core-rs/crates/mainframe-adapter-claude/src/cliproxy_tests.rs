//! A missing proxy is the common case, so discovery fails silently, but a chat
//! pinned to a proxy model must be told why it cannot start.

use super::*;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

#[test]
fn split_endpoint_round_trips_and_leaves_native_ids_alone() {
    let namespaced = namespaced("gpt-5.6-sol");
    for (id, expected) in [
        (namespaced.as_str(), (Some("cliproxy"), "gpt-5.6-sol")),
        ("claude-opus-5", (None, "claude-opus-5")),
        ("default", (None, "default")),
        ("cliproxy/", (None, "cliproxy/")),
        ("openrouter/gpt-4", (None, "openrouter/gpt-4")),
    ] {
        assert_eq!(split_endpoint(id), expected);
    }
}

fn model(id: &str, owner: Option<&str>) -> ProxyModel {
    ProxyModel {
        id: id.to_string(),
        owned_by: owner.map(str::to_string),
    }
}

#[test]
fn small_fast_model_prefers_the_override_then_the_list_then_the_selection() {
    let served = [
        model("kimi-k2.7-code-highspeed", None),
        model("gpt-5.3-codex-spark", None),
    ];
    for (catalog, setting, expected) in [
        (&served[..], Some("my-own-model"), "my-own-model"),
        (&served, None, "gpt-5.3-codex-spark"),
        (&served, Some("  "), "gpt-5.3-codex-spark"),
        (&[], None, "selected"),
    ] {
        let picked = pick_small_fast_model(catalog, setting, "selected");
        assert_eq!(picked, expected, "{setting:?}");
    }
}

/// Rows are in picker order: provider, version, cut of the model, codename.
#[test]
fn the_picker_names_and_ranks_every_model_the_proxy_serves() {
    #[rustfmt::skip]
    let rows = [
        ("gpt-5.6-sol", Some("openai"), "OpenAI - ", "GPT 5.6 Sol", "Runs on your OpenAI account"),
        ("gpt-5.6-terra", Some("openai"), "OpenAI - ", "GPT 5.6 Terra", "Runs on your OpenAI account"),
        ("gpt-5.6-luna", Some("openai"), "OpenAI - ", "GPT 5.6 Luna", "Runs on your OpenAI account"),
        ("gpt-5.6-nanotech", Some("openai"), "OpenAI - ", "GPT 5.6 Nanotech", "Runs on your OpenAI account"),
        ("gpt-5.5", Some("OPENAI"), "OpenAI - ", "GPT 5.5", "Runs on your OpenAI account"),
        ("gpt-5.4", Some("openai"), "OpenAI - ", "GPT 5.4", "Runs on your OpenAI account"),
        ("gpt-5.4-mini", Some("openai"), "OpenAI - ", "GPT 5.4 Mini", "Faster and lighter, on your OpenAI account"),
        ("gpt-5.3-codex-spark", Some("openai"), "OpenAI - ", "GPT 5.3 Codex Spark", "Faster and lighter, on your OpenAI account"),
        ("codex-auto-review", Some("openai"), "OpenAI - ", "Codex Auto Review", "Tuned for coding, on your OpenAI account"),
        ("kimi-k3", Some("moonshot"), "Moonshot - ", "Kimi K3", "Runs on your Moonshot account"),
        ("kimi-k2.10", Some("moonshot"), "Moonshot - ", "Kimi K2.10", "Runs on your Moonshot account"),
        ("kimi-k2.9", Some("moonshot"), "Moonshot - ", "Kimi K2.9", "Runs on your Moonshot account"),
        ("kimi-k2.7-code", Some("moonshot"), "Moonshot - ", "Kimi K2.7 Code", "Tuned for coding, on your Moonshot account"),
        ("kimi-k2.7-code-highspeed", Some("moonshot"), "Moonshot - ", "Kimi K2.7 Code Highspeed", "Faster and lighter, on your Moonshot account"),
        ("kimi-k2-thinking", Some("moonshot"), "Moonshot - ", "Kimi K2 Thinking", "Extended reasoning, on your Moonshot account"),
        ("kimi-k2", Some("moonshot"), "Moonshot - ", "Kimi K2", "Runs on your Moonshot account"),
        ("kimi-k3", None, "", "Kimi K3", "Runs through your local CLIProxyAPI"),
        ("kimi-k2.7-code-highspeed", None, "", "Kimi K2.7 Code Highspeed", "Faster and lighter, through your local CLIProxyAPI"),
        ("", None, "", "", "Runs through your local CLIProxyAPI"),
        ("---", None, "", "---", "Runs through your local CLIProxyAPI"),
        ("-kimi-", None, "", "Kimi", "Runs through your local CLIProxyAPI"),
        ("kimi-k3", Some("   "), "", "Kimi K3", "Runs through your local CLIProxyAPI"),
        ("qwen-4", Some("alibaba"), "Alibaba - ", "Qwen 4", "Runs on your Alibaba account"),
        ("grok-5", Some("xai"), "xAI - ", "Grok 5", "Runs on your xAI account"),
        ("glm-4.6", Some("z.ai"), "Z.ai - ", "GLM 4.6", "Runs on your Z.ai account"),
    ];
    let served = rows.iter().rev().map(|(id, owner, ..)| model(id, *owner));
    let picker = to_adapter_models(&served.collect::<Vec<_>>());
    assert_eq!(picker.len(), rows.len());
    for (entry, (id, _, provider, name, caption)) in picker.iter().zip(rows) {
        assert_eq!(entry.id, format!("cliproxy/{id}"));
        assert_eq!(entry.label, format!("{provider}{name}"));
        let description = format!("{name} · {caption}");
        assert_eq!(entry.description.as_deref(), Some(&*description));
        assert_eq!(entry.group.as_deref(), Some("CLIProxyAPI"));
    }
    // Claude flags the proxy's models do not honour, and a default that would
    // move the picker off the native catalog.
    let entry = &picker[0];
    assert_eq!(entry.supported_efforts, None);
    assert_eq!(entry.supports_fast, None);
    assert_eq!(entry.supports_adaptive_thinking, None);
    assert_eq!(entry.is_default, None);
    assert_eq!(entry.is_older, None);
}

#[test]
fn proxy_catalog_reports_only_known_context_windows() {
    for (id, expected) in [
        ("gpt-5.6-sol", Some(272_000)),
        ("gpt-6.2-sol", Some(500_000)),
        ("gpt-future", None),
        ("kimi-k3", None),
    ] {
        let picker = to_adapter_models(&[model(id, None)]);
        assert_eq!(picker[0].context_window, expected, "{id}");
    }
}

/// Answers one request and returns what the client sent.
pub(crate) async fn serve(status: &str, body: &str) -> (u16, tokio::task::JoinHandle<String>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let length = body.len();
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n{body}"
    );
    let request = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut request = Vec::new();
        while !request.ends_with(b"\r\n\r\n") {
            request.push(socket.read_u8().await.unwrap());
        }
        socket.write_all(response.as_bytes()).await.unwrap();
        String::from_utf8(request).unwrap()
    });
    (port, request)
}

#[tokio::test]
async fn fetch_models_returns_chat_models_and_drops_image_models() {
    let body = r#"{"object":"list","data":[
        {"id":"gpt-5.6-sol","object":"model","owned_by":"openai"},
        {"id":"gpt-image-1.5","object":"model","owned_by":"openai"},
        {"id":"gpt-image-2","object":"model","owned_by":"openai"},
        {"id":"kimi-k3","object":"model","owned_by":"moonshot"}
    ]}"#;
    let (port, request) = serve("200 OK", body).await;
    let config = CliProxyConfig {
        base_url: format!("http://127.0.0.1:{port}"),
        auth_token: "test-token".to_string(),
    };
    let expected = vec![
        model("gpt-5.6-sol", Some("openai")),
        model("kimi-k3", Some("moonshot")),
    ];
    assert_eq!(fetch_models(&config).await, Some(expected));
    let request = request.await.unwrap();
    assert!(request.starts_with("GET /v1/models "), "{request}");
    let key = "authorization: Bearer test-token";
    assert!(request.contains(key), "{request}");
}

#[tokio::test]
async fn resolve_env_fails_loudly_whenever_the_proxy_cannot_answer() {
    let free = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let unbound = free.local_addr().unwrap().port();
    drop(free);
    let (rejecting, _request) = serve("401 Unauthorized", r#"{"data":[]}"#).await;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cliproxyapi.conf");
    for (case, port) in [
        ("no config", None),
        ("nothing listening", Some(unbound)),
        ("key rejected", Some(rejecting)),
    ] {
        if let Some(port) = port {
            let config = format!("port: {port}\napi-keys:\n  - test-token\n");
            std::fs::write(&path, config).unwrap();
        }
        let Err(error) = resolve_env(path.to_str(), None, "gpt-5.6-sol").await else {
            panic!("{case}: resolved");
        };
        assert_eq!(
            error.to_string(),
            "CLIProxyAPI is not reachable — start it with `brew services start cliproxyapi`, or pick a Claude model.",
            "{case}"
        );
    }
}
