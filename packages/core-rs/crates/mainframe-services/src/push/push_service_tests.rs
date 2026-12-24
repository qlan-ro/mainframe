use super::*;
use serde_json::json;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::mpsc;

fn msg(priority: PushPriority) -> PushMessage {
    PushMessage {
        title: "Test".to_string(),
        body: "Test".to_string(),
        data: json!({}),
        priority,
    }
}

fn recipients(service: &PushService) -> Vec<String> {
    let mut to: Vec<String> = service
        .collect_push_messages(&msg(PushPriority::Default))
        .into_iter()
        .map(|m| m.to)
        .collect();
    to.sort();
    to
}

#[tokio::test]
async fn sends_one_message_per_distinct_registered_token() {
    let service = PushService::new();
    service.register_device("device-1", "ExponentPushToken[aaa]");
    service.register_device("device-2", "ExponentPushToken[bbb]");
    assert_eq!(
        recipients(&service),
        ["ExponentPushToken[aaa]", "ExponentPushToken[bbb]"]
    );
    service.register_device("device-1", "ExponentPushToken[ccc]");
    assert_eq!(
        recipients(&service),
        ["ExponentPushToken[bbb]", "ExponentPushToken[ccc]"],
        "re-register replaces"
    );
    service.register_device("device-3", "ExponentPushToken[bbb]");
    assert_eq!(
        recipients(&service),
        ["ExponentPushToken[bbb]", "ExponentPushToken[ccc]"],
        "shared token deduplicated"
    );
    service.unregister_device("device-1");
    assert_eq!(recipients(&service), ["ExponentPushToken[bbb]"]);

    let high = service.collect_push_messages(&msg(PushPriority::High));
    let default = service.collect_push_messages(&msg(PushPriority::Default));
    assert_eq!(high[0].sound, Some("default"));
    assert_eq!(default[0].sound, None);
}

#[tokio::test]
async fn every_push_names_its_worker_beside_its_own_data() {
    let service = PushService::new().with_worker_id(Some("w1".into()));
    service.register_device("device-1", "ExponentPushToken[aaa]");
    let chat = PushMessage {
        data: json!({ "chatId": "c1" }),
        ..msg(PushPriority::High)
    };
    let sent = service.collect_push_messages(&chat);
    assert_eq!(sent[0].data, json!({ "chatId": "c1", "workerId": "w1" }));
}

/// Desktop activity suppresses pushes until it reports idle or goes stale; a
/// repeated report restarts the staleness timer.
#[tokio::test(start_paused = true)]
async fn desktop_activity_suppresses_pushes_until_idle_or_stale() {
    let service = Arc::new(PushService::new());
    service.register_device("device-1", "ExponentPushToken[aaa]");
    service.set_desktop_active("mac", true);
    assert!(recipients(&service).is_empty(), "active suppresses");
    service.set_desktop_active("mac", false);
    assert_eq!(recipients(&service).len(), 1, "idle resumes");

    service.set_desktop_active("mac", true);
    tokio::task::yield_now().await;
    tokio::time::advance(Duration::from_secs(5 * 60)).await;
    service.set_desktop_active("mac", true);
    tokio::task::yield_now().await;
    tokio::time::advance(Duration::from_secs(5 * 60)).await;
    tokio::task::yield_now().await;
    assert!(recipients(&service).is_empty(), "timer was reset");

    tokio::time::advance(STALENESS - Duration::from_secs(5 * 60) + Duration::from_millis(100))
        .await;
    for _ in 0..10 {
        if !recipients(&service).is_empty() {
            break;
        }
        tokio::task::yield_now().await;
    }
    assert_eq!(recipients(&service).len(), 1, "stale report expires");
}

/// Read one HTTP request and return its JSON body.
async fn read_request(stream: &mut tokio::net::TcpStream) -> serde_json::Value {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        let n = stream.read(&mut chunk).await.unwrap();
        assert!(n > 0, "client closed before the body arrived");
        buf.extend_from_slice(&chunk[..n]);
        let text = String::from_utf8_lossy(&buf);
        let Some(header_end) = text.find("\r\n\r\n") else {
            continue;
        };
        let length: usize = text[..header_end]
            .lines()
            .find_map(|line| {
                let (name, value) = line.split_once(':')?;
                name.eq_ignore_ascii_case("content-length")
                    .then(|| value.trim().parse().unwrap())
            })
            .unwrap();
        let body = &buf[header_end + 4..];
        if body.len() >= length {
            return serde_json::from_slice(&body[..length]).unwrap();
        }
    }
}

/// An Expo stand-in answering one batch: tokens in `dead` get a
/// `DeviceNotRegistered` ticket, every other token an ok ticket.
async fn expo_stub(dead: &'static [&'static str]) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/", listener.local_addr().unwrap());
    tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let request = read_request(&mut stream).await;
        let tickets: Vec<serde_json::Value> = request
            .as_array()
            .unwrap()
            .iter()
            .map(|message| {
                if dead.contains(&message["to"].as_str().unwrap()) {
                    json!({
                        "status": "error",
                        "message": "not a registered push token",
                        "details": { "error": "DeviceNotRegistered" }
                    })
                } else {
                    json!({ "status": "ok", "id": "ticket" })
                }
            })
            .collect();
        answer(&mut stream, &tickets).await;
    });
    url
}

async fn answer(stream: &mut tokio::net::TcpStream, tickets: &[serde_json::Value]) {
    let body = json!({ "data": tickets }).to_string();
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(response.as_bytes()).await.unwrap();
}

/// A service whose desktop is active and holds a push for an answered request
/// and one for an open request, with the titles Expo receives.
async fn holding_an_answered_and_an_open_request()
-> (Arc<PushService>, mpsc::UnboundedReceiver<String>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/", listener.local_addr().unwrap());
    let (titles, received) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        loop {
            let (mut stream, _) = listener.accept().await.unwrap();
            let request = read_request(&mut stream).await;
            let title = request[0]["title"].as_str().unwrap().to_string();
            titles.send(title).unwrap();
            answer(&mut stream, &[json!({ "status": "ok", "id": "ticket" })]).await;
        }
    });
    let service = Arc::new(PushService::with_url(url));
    service.register_device("phone", "ExponentPushToken[a]");
    service.set_desktop_active("mac", true);
    for (title, open) in [("answered", false), ("open", true)] {
        let message = PushMessage {
            title: title.to_string(),
            ..msg(PushPriority::High)
        };
        service
            .send_push_while_waiting(message, Box::new(move || open))
            .await;
    }
    (service, received)
}

#[tokio::test]
async fn an_open_request_reaches_the_phone_once_every_desktop_is_idle() {
    let (service, mut received) = holding_an_answered_and_an_open_request().await;
    service.set_desktop_active("laptop", true);
    service.set_desktop_active("laptop", false);
    assert!(recipients(&service).is_empty(), "the mac is still active");

    service.set_desktop_active("mac", false);

    assert_eq!(received.recv().await.as_deref(), Some("open"));
}

#[tokio::test(start_paused = true)]
async fn an_open_request_reaches_the_phone_once_the_desktop_report_is_stale() {
    let (_service, mut received) = holding_an_answered_and_an_open_request().await;
    tokio::task::yield_now().await;

    tokio::time::advance(STALENESS + Duration::from_millis(100)).await;
    // The request below crosses a real socket, which the paused clock would time out.
    tokio::time::resume();

    assert_eq!(received.recv().await.as_deref(), Some("open"));
}

#[tokio::test]
async fn drops_a_token_expo_reports_as_no_longer_registered() {
    let url = expo_stub(&["ExponentPushToken[dead]"]).await;
    let dropped = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&dropped);
    let service =
        PushService::with_url(url).with_dropped_handler(Box::new(move |device, token| {
            seen.lock().unwrap().push((device, token));
        }));
    service.register_device("phone", "ExponentPushToken[live]");
    service.register_device("tablet", "ExponentPushToken[live2]");
    service.register_device("old-phone", "ExponentPushToken[dead]");

    service.send_push(msg(PushPriority::Default)).await;

    assert_eq!(
        recipients(&service),
        ["ExponentPushToken[live2]", "ExponentPushToken[live]"]
    );
    let forgotten = (
        "old-phone".to_string(),
        "ExponentPushToken[dead]".to_string(),
    );
    assert_eq!(
        *dropped.lock().unwrap(),
        [forgotten],
        "the saved copy is cleared too"
    );
}

#[tokio::test(start_paused = true)]
async fn a_stalled_expo_request_gives_up_at_the_deadline() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/", listener.local_addr().unwrap());
    // Accept and hold the connection without ever answering.
    let holder = tokio::spawn(async move {
        let (stream, _) = listener.accept().await.unwrap();
        std::future::pending::<()>().await;
        drop(stream);
    });
    let service = PushService::with_url(url);
    service.register_device("phone", "ExponentPushToken[a]");

    let sent = tokio::time::timeout(
        SEND_TIMEOUT + Duration::from_secs(5),
        service.send_push(msg(PushPriority::Default)),
    )
    .await;

    assert!(
        sent.is_ok(),
        "send_push must return once its deadline passes"
    );
    holder.abort();
}

/// A staleness timer already past its sleep when a newer report replaced it
/// must not end that report's suppression.
#[tokio::test(start_paused = true)]
async fn a_replaced_staleness_timer_leaves_the_desktop_active() {
    let service = Arc::new(PushService::new());
    service.register_device("device-1", "ExponentPushToken[aaa]");
    service.set_desktop_active("mac", true);
    tokio::task::yield_now().await;
    // The newer report's timer, installed without the old one's abort landing.
    let newer = tokio::spawn(std::future::pending::<()>());
    let newer_abort = newer.abort_handle();
    let newer = ("mac".to_string(), Some(newer));
    service.lock().active_desktops.extend([newer]);

    tokio::time::advance(STALENESS + Duration::from_millis(100)).await;
    for _ in 0..10 {
        tokio::task::yield_now().await;
    }
    assert!(
        recipients(&service).is_empty(),
        "the newer report still suppresses"
    );
    newer_abort.abort();
}
