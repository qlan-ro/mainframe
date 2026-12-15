//! Fast in-process loopback read of `/api/chats/{id}/boot-tail`.
//!
//! Runs over `WKScriptMessageHandler` (Tauri IPC) and direct loopback TCP so the
//! early transcript does not wait for `com.apple.WebKit.Networking` XPC startup.
//! Always delegates validation to the live daemon (SQLite + `TailStore` stamp check).

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::time::Duration;

use serde_json::Value;

use crate::presence::DaemonPort;

const CONNECT_TIMEOUT: Duration = Duration::from_millis(120);
const IO_TIMEOUT: Duration = Duration::from_millis(150);
const MAX_RESPONSE_BYTES: usize = 512 * 1024;

fn valid_chat_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

fn decode_chunked(mut input: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    loop {
        let crlf = input.windows(2).position(|w| w == b"\r\n")?;
        let size_line = std::str::from_utf8(&input[..crlf]).ok()?.split(';').next()?.trim();
        let size = usize::from_str_radix(size_line, 16).ok()?;
        input = &input[crlf + 2..];
        if size == 0 {
            return Some(out);
        }
        if input.len() < size + 2 || out.len() + size > MAX_RESPONSE_BYTES {
            return None;
        }
        out.extend_from_slice(&input[..size]);
        input = &input[size + 2..];
    }
}

fn parse_http_json_data(raw: &[u8]) -> Option<Value> {
    let split = raw.windows(4).position(|w| w == b"\r\n\r\n")?;
    let header_text = std::str::from_utf8(&raw[..split]).ok()?;
    let status_code = header_text
        .lines()
        .next()?
        .split_whitespace()
        .nth(1)?
        .parse::<u16>()
        .ok()?;
    if status_code != 200 {
        return None;
    }
    let chunked = header_text.lines().any(|line| {
        line.to_ascii_lowercase().starts_with("transfer-encoding:")
            && line.to_ascii_lowercase().contains("chunked")
    });
    let body_raw = &raw[split + 4..];
    let body = if chunked {
        decode_chunked(body_raw)?
    } else {
        body_raw.to_vec()
    };
    let parsed: Value = serde_json::from_slice(&body).ok()?;
    parsed.get("data").cloned()
}

fn read_http_response<R: Read>(reader: R) -> Option<Value> {
    let mut buf = Vec::with_capacity(8192);
    reader
        .take(MAX_RESPONSE_BYTES as u64 + 1)
        .read_to_end(&mut buf)
        .ok()?;
    if buf.len() > MAX_RESPONSE_BYTES {
        return None;
    }
    parse_http_json_data(&buf)
}

fn fetch_boot_tail_sync(port: u16, chat_id: &str, turns: usize) -> Option<Value> {
    if !valid_chat_id(chat_id) {
        return None;
    }
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, CONNECT_TIMEOUT).ok()?;
    stream.set_read_timeout(Some(IO_TIMEOUT)).ok()?;
    stream.set_write_timeout(Some(IO_TIMEOUT)).ok()?;
    let req = format!(
        "GET /api/chats/{chat_id}/boot-tail?turns={turns} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(req.as_bytes()).ok()?;
    read_http_response(stream)
}

#[tauri::command]
pub async fn get_boot_tail(
    port: tauri::State<'_, DaemonPort>,
    chat_id: String,
    turns: Option<usize>,
) -> Result<Option<Value>, String> {
    let daemon_port = port.0;
    let clamped = turns.unwrap_or(10).clamp(2, 50);
    let result = tokio::task::spawn_blocking(move || {
        fetch_boot_tail_sync(daemon_port, &chat_id, clamped)
    })
    .await
    .ok()
    .flatten();
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn rejects_invalid_chat_ids() {
        assert!(!valid_chat_id(""));
        assert!(!valid_chat_id("../etc/passwd"));
        assert!(!valid_chat_id("chat id"));
        assert!(valid_chat_id("chat-large_322"));
    }

    #[test]
    fn parses_plain_and_chunked_200_responses_and_ignores_204() {
        let plain = b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{\"data\":{\"chatId\":\"c1\"}}";
        assert_eq!(
            parse_http_json_data(plain),
            Some(serde_json::json!({ "chatId": "c1" }))
        );

        let body = b"{\"data\":{\"chatId\":\"c2\"}}";
        let chunked = format!(
            "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n{:x}\r\n{}\r\n0\r\n\r\n",
            body.len(),
            std::str::from_utf8(body).unwrap()
        );
        assert_eq!(
            parse_http_json_data(chunked.as_bytes()),
            Some(serde_json::json!({ "chatId": "c2" }))
        );

        let no_content = b"HTTP/1.1 204 No Content\r\n\r\n";
        assert_eq!(parse_http_json_data(no_content), None);
    }

    #[test]
    fn enforces_max_response_size_bound() {
        let oversized = vec![b'a'; MAX_RESPONSE_BYTES + 16];
        assert_eq!(read_http_response(Cursor::new(oversized)), None);
        let ok = b"HTTP/1.1 200 OK\r\n\r\n{\"data\":{\"chatId\":\"c3\",\"messages\":[]}}";
        assert_eq!(
            read_http_response(Cursor::new(ok.as_slice())),
            Some(serde_json::json!({ "chatId": "c3", "messages": [] }))
        );
    }
}
