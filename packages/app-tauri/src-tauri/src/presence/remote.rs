//! The paired computer the window works with. It holds back its phone alerts only
//! once it hears that someone is here.

use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use super::{post, Presence, Reported};

const TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Clone, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDaemon {
    base_url: String,
    token: Option<String>,
}

/// The daemon the window named last, if it works with a paired one.
#[derive(Default)]
pub struct Followed {
    daemon: Mutex<Option<RemoteDaemon>>,
    changed: Condvar,
}

impl Followed {
    fn lock(&self) -> MutexGuard<'_, Option<RemoteDaemon>> {
        self.daemon.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn current(&self) -> Option<RemoteDaemon> {
        self.lock().clone()
    }

    /// Waits for `time`, or until the window names another daemon than `seen`.
    pub fn wait(&self, seen: Option<&RemoteDaemon>, time: Duration) {
        let named = self.lock();
        drop(
            self.changed
                .wait_timeout_while(named, time, |daemon| daemon.as_ref() == seen),
        );
    }

    /// Tells the daemon that nobody is here any more, without holding up the quit.
    pub fn leave(&self) {
        if let Some(daemon) = self.current() {
            std::thread::spawn(move || say_idle(&daemon, post_remote));
        }
    }
}

/// What the followed daemon heard.
#[derive(Default)]
pub struct RemoteReports {
    daemon: Option<RemoteDaemon>,
    reported: Reported,
}

impl RemoteReports {
    /// Reports `state` to `current`. The one the window left hears that nobody is
    /// here: its alerts no longer show on this computer.
    pub fn report(
        &mut self,
        current: Option<RemoteDaemon>,
        state: Presence,
        post: impl Fn(&RemoteDaemon, Presence) -> Result<(), String>,
    ) {
        let url = |daemon: &Option<RemoteDaemon>| daemon.as_ref().map(|d| d.base_url.clone());
        if url(&self.daemon) != url(&current) {
            let heard = std::mem::take(&mut self.reported).0;
            if let (Some(left), Some((Presence::Active, _))) = (&self.daemon, heard) {
                say_idle(left, &post);
            }
        }
        self.daemon = current;
        if let Some(daemon) = &self.daemon {
            self.reported.report(state, |state| post(daemon, state));
        }
    }
}

fn say_idle(daemon: &RemoteDaemon, post: impl Fn(&RemoteDaemon, Presence) -> Result<(), String>) {
    if let Err(error) = post(daemon, Presence::Idle) {
        tracing::warn!(%error, "the daemon left behind did not hear that nobody is here");
    }
}

pub fn post_remote(daemon: &RemoteDaemon, state: Presence) -> Result<(), String> {
    post(&daemon.base_url, daemon.token.as_deref(), TIMEOUT, state)
}

/// Names the paired daemon the window works with now, or none.
#[tauri::command]
pub fn presence_follow(daemon: Option<RemoteDaemon>, followed: tauri::State<'_, Arc<Followed>>) {
    *followed.lock() = daemon;
    followed.changed.notify_all();
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::io::{Read, Write};

    use super::*;

    fn daemon(base_url: &str, token: &str) -> Option<RemoteDaemon> {
        Some(RemoteDaemon {
            base_url: base_url.to_string(),
            token: Some(token.to_string()),
        })
    }

    #[test]
    fn the_daemon_in_use_hears_the_state_and_the_one_left_hears_idle() {
        let heard: RefCell<Vec<String>> = RefCell::default();
        let post = |daemon: &RemoteDaemon, state: Presence| -> Result<(), String> {
            let token = daemon.token.as_deref().unwrap();
            heard
                .borrow_mut()
                .push(format!("{} {token} {}", daemon.base_url, state.as_str()));
            Ok(())
        };
        let mut reports = RemoteReports::default();
        for current in [
            None,
            daemon("https://a", "1"),
            daemon("https://a", "2"),
            daemon("https://b", "3"),
            None,
            None,
        ] {
            reports.report(current, Presence::Active, post);
        }
        reports.report(daemon("https://a", "2"), Presence::Idle, post);
        reports.report(None, Presence::Idle, post);
        assert_eq!(
            *heard.borrow(),
            [
                "https://a 1 active",
                "https://a 2 idle",
                "https://b 3 active",
                "https://b 3 idle",
                "https://a 2 idle",
            ]
        );
    }

    #[test]
    fn a_report_carries_the_device_token() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base_url = format!("http://{}", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = String::new();
            let mut chunk = [0; 1024];
            while !request.ends_with('}') {
                let read = stream.read(&mut chunk).unwrap();
                assert_ne!(read, 0, "the request ended early: {request}");
                request.push_str(std::str::from_utf8(&chunk[..read]).unwrap());
            }
            stream
                .write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 0\r\nconnection: close\r\n\r\n")
                .unwrap();
            request
        });

        let worker = daemon(&base_url, "device-token").unwrap();
        assert_eq!(post_remote(&worker, Presence::Active), Ok(()));
        let request = server.join().unwrap();
        assert!(request.starts_with("POST /api/device/activity "));
        assert!(request
            .to_ascii_lowercase()
            .contains("\r\nauthorization: bearer device-token\r\n"));
        assert!(request.ends_with(r#"{"state":"active"}"#));
    }
}
