//! What the daemon is working on, and its promise to start nothing more before a restart.

use std::time::Duration;

use serde::Deserialize;

const UNKNOWN: &str = "Could not check running sessions";
const CHANGED: &str = "Running sessions changed";

#[derive(Deserialize)]
struct RestartWork {
    pid: u32,
    count: usize,
}

struct Daemon {
    agent: ureq::Agent,
    url: String,
}

impl Daemon {
    fn on(port: u16) -> Self {
        let agent = ureq::Agent::config_builder()
            .proxy(None)
            .max_redirects(0)
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(2)))
            .build()
            .new_agent();
        let url = format!("http://127.0.0.1:{port}/api/restart-work");
        Self { agent, url }
    }

    fn count(&self, owns: impl Fn(u32) -> bool) -> Option<usize> {
        read(self.agent.get(&self.url).call().ok()?, owns)
    }

    /// On any other answer than a yes, or none, whatever was held is released. A release that is lost too runs out by
    /// itself in the daemon.
    fn hold(&self, expected: usize, owns: impl Fn(u32) -> bool) -> Result<(), &'static str> {
        let body = serde_json::json!({ "expected": expected }).to_string();
        let request = self.agent.post(&self.url);
        let answer = request.content_type("application/json").send(body);
        let held = match answer {
            Ok(response) if response.status() == 409 => Err(CHANGED),
            Ok(response) => read(response, owns).map(|_| ()).ok_or(UNKNOWN),
            Err(_) => Err(UNKNOWN),
        };
        if held.is_err() {
            if let Err(error) = self.agent.delete(&self.url).call() {
                tracing::warn!(%error, "could not let the daemon take work again");
            }
        }
        held
    }
}

fn read(
    mut response: ureq::http::Response<ureq::Body>,
    owns: impl Fn(u32) -> bool,
) -> Option<usize> {
    if !response.status().is_success() {
        return None;
    }
    let body = response.body_mut().read_to_string().ok()?;
    let work: RestartWork = serde_json::from_str(&body).ok()?;
    owns(work.pid).then_some(work.count)
}

pub(super) async fn count() -> Result<usize, String> {
    let count = || Daemon::on(crate::daemon_port()).count(|pid| crate::DAEMON.owns(pid));
    let counted = tokio::task::spawn_blocking(count).await.ok().flatten();
    counted.ok_or_else(|| UNKNOWN.to_owned())
}

pub(super) async fn hold(expected: usize) -> Result<(), String> {
    let hold =
        move || Daemon::on(crate::daemon_port()).hold(expected, |pid| crate::DAEMON.owns(pid));
    let held = tokio::task::spawn_blocking(hold)
        .await
        .unwrap_or(Err(UNKNOWN));
    held.map_err(str::to_owned)
}

#[cfg(test)]
mod tests {
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::sync::mpsc;

    use super::*;

    /// Answers the first request with `reply`, or never when it is empty, and reports each request line.
    fn daemon(reply: &'static str) -> (Daemon, mpsc::Receiver<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let (seen, requests) = mpsc::channel();
        std::thread::spawn(move || {
            let mut unanswered = Vec::new();
            for (n, stream) in listener.incoming().enumerate() {
                let mut stream = BufReader::new(stream.unwrap());
                let (mut first, mut length) = (String::new(), 0);
                stream.read_line(&mut first).unwrap();
                loop {
                    let mut header = String::new();
                    stream.read_line(&mut header).unwrap();
                    let header = header.to_lowercase();
                    if let Some(value) = header.strip_prefix("content-length:") {
                        length = value.trim().parse().unwrap();
                    }
                    if header.trim().is_empty() {
                        break;
                    }
                }
                stream.read_exact(&mut vec![0; length]).unwrap();
                seen.send(first.split(' ').next().unwrap().to_owned())
                    .unwrap();
                let reply = if n == 0 {
                    reply
                } else {
                    "204 No Content\r\n\r\n"
                };
                if reply.is_empty() {
                    unanswered.push(stream);
                    continue;
                }
                let answer = format!(
                    "HTTP/1.1 {}",
                    reply.replace("\r\n\r\n", "\r\nconnection: close\r\n\r\n")
                );
                stream.get_mut().write_all(answer.as_bytes()).unwrap();
            }
        });
        (Daemon::on(port), requests)
    }

    #[test]
    fn work_is_released_after_every_answer_that_does_not_lead_to_a_restart() {
        let yes = "200 OK\r\ncontent-length: 19\r\n\r\n{\"pid\":7,\"count\":2}";
        let changed = "409 Conflict\r\ncontent-length: 19\r\n\r\n{\"pid\":7,\"count\":3}";
        for (reply, pid, expected) in [
            (yes, 7, Ok(())),
            (yes, 8, Err(UNKNOWN)),
            (changed, 7, Err(CHANGED)),
            (
                "503 Service Unavailable\r\ncontent-length: 0\r\n\r\n",
                7,
                Err(UNKNOWN),
            ),
            ("", 7, Err(UNKNOWN)),
        ] {
            let (daemon, requests) = daemon(reply);
            assert_eq!(daemon.hold(2, |owner| owner == pid), expected, "{reply}");
            let mut seen = vec!["POST"];
            if expected.is_err() {
                seen.push("DELETE");
            }
            assert_eq!(requests.try_iter().collect::<Vec<_>>(), seen, "{reply}");
        }
    }
}
