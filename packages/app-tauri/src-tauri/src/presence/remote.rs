//! The paired computer the window works with. It holds back its phone alerts only
//! once it hears that someone is here.

use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use super::{post, Presence, Reported};
use crate::personal_worker::Sessions;

const TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Clone, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDaemon {
    base_url: String,
    token: Option<String>,
}

/// The daemon the window named last, if it works with a paired one.
pub struct Followed {
    forwards: Arc<Sessions>,
    daemon: Mutex<Option<RemoteDaemon>>,
    changed: Condvar,
}

impl Followed {
    pub fn new(forwards: Arc<Sessions>) -> Self {
        Self {
            forwards,
            daemon: Mutex::default(),
            changed: Condvar::new(),
        }
    }

    /// Reports `state` to `daemon`. Plain HTTP leads to a port of this computer, so the token
    /// goes there only while that port is one of this app's own forwards.
    pub fn post(&self, daemon: &RemoteDaemon, state: Presence) -> Result<(), String> {
        let url = &daemon.base_url;
        if !url.starts_with("https:") && !self.forwards.holds(url) {
            return Err("the connection to this worker is closed".into());
        }
        post(url, daemon.token.as_deref(), TIMEOUT, state)
    }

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
    pub fn leave(self: &Arc<Self>) {
        if let Some(daemon) = self.current() {
            let followed = Arc::clone(self);
            std::thread::spawn(move || say_idle(&daemon, |left, state| followed.post(left, state)));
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
    use crate::personal_worker::Master;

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

    /// An ssh process that runs until it is told to stop.
    struct Ssh;

    impl Master for Ssh {
        fn pid(&self) -> Option<u32> {
            None
        }
        fn exited(&mut self) -> bool {
            false
        }
        async fn wait(&mut self) {
            std::future::pending().await
        }
        async fn kill(&mut self) {}
    }

    #[tokio::test]
    async fn the_device_token_goes_only_through_a_live_forward() {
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
            (request, listener)
        });

        let worker = daemon(&base_url, "device-token").unwrap();
        let forwards = Sessions::new(Arc::new(|_| {}));
        let followed = Followed::new(Arc::clone(&forwards));
        forwards.adopt("studio", base_url, Ssh, "/nonexistent".into());
        assert_eq!(followed.post(&worker, Presence::Active), Ok(()));
        let (request, listener) = server.join().unwrap();
        assert!(request.starts_with("POST /api/device/activity "));
        assert!(request
            .to_ascii_lowercase()
            .contains("\r\nauthorization: bearer device-token\r\n"));
        assert!(request.ends_with(r#"{"state":"active"}"#));

        // The port is free for any program once the forward is gone.
        forwards.stop("studio").await;
        listener.set_nonblocking(true).unwrap();
        assert!(followed.post(&worker, Presence::Idle).is_err());
        assert!(listener.accept().is_err(), "the token went to a stranger");
    }
}
