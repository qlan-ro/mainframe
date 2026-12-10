//! What a full stdin queue (an app-server that stopped reading) does to each
//! kind of write.

use super::*;

#[tokio::test]
async fn a_full_stdin_queue_fails_each_write_at_once_until_the_client_closes() {
    let (mut client, _queue) = JsonRpcClient::test_transport();
    client.request_timeout_ms = 60_000;
    while client.write_tx.try_write(b"backlog\n".to_vec()).is_ok() {}

    let request = client.request("turn/start", None);
    let result = tokio::time::timeout(Duration::from_secs(1), request)
        .await
        .expect("must not wait for the request timeout");
    assert_eq!(
        result.unwrap_err().0,
        "Request turn/start (id=1) not written: child stdin queue full"
    );
    assert!(client.pending.lock().unwrap().is_empty());

    let respond = || client.respond(RequestId::Number(7), serde_json::json!({}));
    assert_eq!(
        respond().unwrap_err().0,
        "Response to request 7 not written: child stdin queue full"
    );
    client.close();
    assert!(respond().is_ok());
}

/// A gate that stops inside its check, after the request's presence check
/// and before its first write, until the test lets it go on.
struct StallInCheck {
    in_check: std::sync::mpsc::Sender<()>,
    go_on: std::sync::mpsc::Receiver<()>,
}

impl mainframe_runtime::process::WriteGate for StallInCheck {
    fn admit(&mut self, write: &mut dyn FnMut() -> mainframe_runtime::process::FirstWrite) {
        self.in_check.send(()).unwrap();
        self.go_on.recv().unwrap();
        write();
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_request_that_times_out_during_its_check_is_never_written() {
    use tokio::io::AsyncReadExt as _;
    let (ours, mut pipe) = tokio::io::duplex(4096);
    let mut client = JsonRpcClient::test_piped(ours);
    client.request_timeout_ms = 50;
    let client = Arc::new(client);
    let (in_check, entered) = std::sync::mpsc::channel();
    let (release, go_on) = std::sync::mpsc::channel();
    let gate = Box::new(StallInCheck { in_check, go_on });
    let request = tokio::spawn({
        let client = Arc::clone(&client);
        async move { client.request_guarded("turn/start", None, Some(gate)).await }
    });
    tokio::task::spawn_blocking(move || entered.recv().unwrap())
        .await
        .unwrap();

    // The timeout lands while the gate is inside its check.
    let result = request.await.unwrap();
    assert!(
        matches!(result, Err(RpcFailure::NotWritten(_))),
        "a request that never went out is not unconfirmed: {result:?}"
    );
    release.send(()).unwrap();
    let mut byte = [0; 1];
    let read = tokio::time::timeout(Duration::from_millis(200), pipe.read(&mut byte)).await;
    assert!(read.is_err(), "the expired request must not reach stdin");
}
