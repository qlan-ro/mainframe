//! Asks in the window before a quit that would stop agents. The page shows the question; one that does not answer
//! must not keep the app from quitting.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde_json::Value;
use tauri::AppHandle;

use super::quit_now;
use crate::{arrivals, daemon_port, DAEMON};

const KIND: &str = "quit";
/// A page that is up takes the question at once.
const TAKEN_WITHIN: Duration = Duration::from_secs(5);
const LOOK_AGAIN: Duration = Duration::from_millis(100);

static ASKING: AtomicBool = AtomicBool::new(false);

pub(super) fn ask(app: &AppHandle) {
    if ASKING.swap(true, Ordering::AcqRel) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let port = daemon_port();
        let found = tokio::task::spawn_blocking(move || would_stop(port, |pid| DAEMON.owns(pid)));
        let asked = match found.await.ok().flatten() {
            Some(work) => {
                arrivals::arrive(&app, KIND, work);
                taken(|| arrivals::is_waiting(KIND)).await
                    || arrivals::take_arrival(KIND.into()).is_none()
            }
            None => false,
        };
        ASKING.store(false, Ordering::Release);
        if !asked {
            quit_now(app);
        }
    });
}

/// Ends as soon as the page has the question: until then another ⌘Q is ignored.
async fn taken(is_waiting: impl Fn() -> bool) -> bool {
    let deadline = tokio::time::Instant::now() + TAKEN_WITHIN;
    while is_waiting() {
        if tokio::time::Instant::now() >= deadline {
            return false;
        }
        tokio::time::sleep(LOOK_AGAIN).await;
    }
    true
}

/// What a quit stops: `None` for nothing, for a daemon that outlives the app and for one that does not say.
fn would_stop(port: u16, owns: impl Fn(u32) -> bool) -> Option<Value> {
    let agent = ureq::Agent::config_builder()
        .proxy(None)
        .max_redirects(0)
        .timeout_global(Some(Duration::from_secs(2)))
        .build()
        .new_agent();
    let answer = agent.get(format!("http://127.0.0.1:{port}/api/quit-work"));
    let body = answer.call().ok()?.body_mut().read_to_string().ok()?;
    let mut work: Value = serde_json::from_str(&body).ok()?;
    let pid = work.as_object_mut()?.remove("pid")?.as_u64()?;
    let stops = !work["sessions"].as_array()?.is_empty() || !work["automation"].is_null();
    (owns(u32::try_from(pid).ok()?) && stops).then_some(work)
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::sync::atomic::AtomicUsize;

    use super::*;

    fn daemon(body: &'static str) -> u16 {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let _ = stream.read(&mut [0; 1024]);
            let head = format!("HTTP/1.1 200 OK\r\ncontent-length: {}\r\n\r\n", body.len());
            stream.write_all((head + body).as_bytes()).unwrap();
        });
        port
    }

    #[test]
    fn only_work_that_this_app_would_stop_is_asked_about() {
        const SESSION: &str =
            r#"{"pid":7,"sessions":[{"title":"Upgrade","project":"atlas"}],"automation":null}"#;
        const AUTOMATION: &str =
            r#"{"pid":7,"sessions":[],"automation":{"name":"Report","at":1000}}"#;
        const NOTHING: &str = r#"{"pid":7,"sessions":[],"automation":null}"#;
        for (body, owner, asks) in [
            (SESSION, 7, true),
            (AUTOMATION, 7, true),
            (NOTHING, 7, false),
            (SESSION, 8, false),
            ("not an answer", 7, false),
        ] {
            let work = would_stop(daemon(body), |pid| pid == owner);
            assert_eq!(work.is_some(), asks, "{body} for {owner}");
        }
    }

    #[tokio::test]
    async fn the_wait_ends_when_the_page_takes_the_question() {
        let looks = AtomicUsize::new(0);
        let started = std::time::Instant::now();
        assert!(taken(|| looks.fetch_add(1, Ordering::Relaxed) < 2).await);
        assert!(started.elapsed() < TAKEN_WITHIN / 2);
    }
}
