//! What a member, and a program beside the bot, can't do with what they had a moment ago.

use std::time::Duration;

use mainframe_runtime::test_support::poll_until;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

use super::sessions::id;
use super::*;

const WAIT: Duration = Duration::from_secs(5);
const STEP: Duration = Duration::from_millis(5);

impl Worker {
    /// Whether Cloud was asked about anyone yet.
    async fn asked(&self) -> bool {
        let requests = self.cloud.received_requests().await;
        requests.is_some_and(|requests| !requests.is_empty())
    }

    async fn end_access(&self, ticket: &str) {
        self.cloud.reset().await;
        let ended = json!({"data": {"active": false}});
        self.answer(ticket, 200, ended).await;
    }
}

#[tokio::test]
async fn a_message_still_arriving_when_access_ends_starts_no_turn() {
    let worker = Worker::start("shared-bot-slow-body").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    let route = "POST /shared-bot/messages";
    let url = worker.client.request(route).build().unwrap().url().clone();
    let body = json!({"kind":"direct", "requestId":"r1", "question":"Hi", "audienceRevision":1});
    let body = body.to_string();
    let (first, rest) = body.split_at(body.len() / 2);
    let address = (url.host_str().unwrap(), url.port().unwrap());
    let mut stream = TcpStream::connect(address).await.unwrap();
    let head = format!(
        "{route} HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer t-a\r\n\
         Content-Type: application/json\r\nContent-Length: {}\r\n\r\n{first}",
        body.len()
    );
    stream.write_all(head.as_bytes()).await.unwrap();
    let early = poll_until(Duration::from_millis(300), STEP, async || {
        worker.asked().await
    });
    assert!(early.await.is_err(), "asked before the message was here");
    worker.end_access("t-a").await;
    stream.write_all(rest.as_bytes()).await.unwrap();
    let mut status = [0_u8; 12];
    stream.read_exact(&mut status).await.unwrap();
    assert_eq!(&status, b"HTTP/1.1 403");
    assert_eq!(worker.chat_count().await, 0);
}

#[tokio::test]
async fn a_message_behind_an_earlier_one_is_checked_again_when_its_turn_comes() {
    let worker = Worker::start("shared-bot-waiting").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    let locks = &worker.client.ctx.chat.bot_locks;
    let earlier = locks.acquire("shared-bot:bot-1:m-a").await;
    let meanwhile = async {
        poll_until(WAIT, STEP, async || worker.asked().await)
            .await
            .unwrap();
        worker.end_access("t-a").await;
        drop(earlier);
    };
    let (reply, ()) = tokio::join!(worker.ask("t-a", "consult", "r1", "Hi"), meanwhile);
    assert_eq!(reply.0, StatusCode::FORBIDDEN, "{}", reply.1);
    assert_eq!(worker.chat_count().await, 0);
}

#[tokio::test]
async fn one_member_cannot_fill_the_bots_server_with_questions() {
    let worker = Worker::start("shared-bot-many").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    worker.answer("t-b", 200, grant("m-b")).await;
    let ask = async |ticket, n: usize| {
        let request = format!("r{n}");
        worker.ask(ticket, "consult", &request, "Check this").await
    };
    for n in 1..=8 {
        id(ask("t-a", n).await);
    }
    let (status, refused) = ask("t-a", 9).await;
    assert_eq!(status, StatusCode::CONFLICT, "{refused}");
    id(ask("t-a", 8).await);
    id(ask("t-b", 1).await);
    let sent = worker.wait_for_sends(9).await;
    assert_eq!(sent.len(), 9);
    worker.live.end_turn(&sent[0].0, "success");
    let chats = &worker.client.ctx.chat.chat_manager;
    let done = async || !chats.is_chat_working(&sent[0].0);
    poll_until(WAIT, STEP, done).await.unwrap();
    id(ask("t-a", 9).await);
}

#[tokio::test]
async fn a_program_beside_the_bot_reaches_no_other_route_of_its_daemon() {
    let worker = Worker::start("shared-bot-confined").await;
    for (route, status) in [
        ("GET /api/projects", 404),
        ("GET /api/chats?ids=c1", 404),
        ("POST /api/chats/search/text", 404),
        ("GET /api/chats/c1/messages", 404),
        ("POST /api/chats", 404),
        ("GET /api/chats/c1/pending-permission", 404),
        ("GET /api/projects/mainframe-no-project/bots", 404),
        ("GET /api/files/external?path=/etc/hosts", 404),
        ("GET /api/automations", 404),
        ("GET /api/relay/device", 404),
        ("POST /api/auth/pair", 404),
        ("PUT /api/projects/p1/continuations/m1/bundle", 404),
        ("POST /mcp/external", 404),
        ("GET /", 404),
        ("GET /acp/claude", 404),
        ("GET /lsp/p1/rust", 404),
        ("GET /shared-bot/sessions", 401),
        ("POST /mcp", 401),
        ("GET /health", 200),
    ] {
        let reply = worker.client.request(route).send().await.unwrap();
        assert_eq!(reply.status().as_u16(), status, "{route}");
    }
}
