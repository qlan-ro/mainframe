use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll};

use tokio::io::{AsyncRead, ReadBuf};

use super::spawn_output_pump;

struct Chunks(std::slice::Iter<'static, &'static [u8]>);

impl AsyncRead for Chunks {
    fn poll_read(
        mut self: Pin<&mut Self>,
        _: &mut Context<'_>,
        buffer: &mut ReadBuf<'_>,
    ) -> Poll<std::io::Result<()>> {
        if let Some(chunk) = self.0.next() {
            buffer.put_slice(chunk);
        }
        Poll::Ready(Ok(()))
    }
}

async fn output(chunks: &'static [&'static [u8]]) -> Vec<String> {
    let received = Arc::new(Mutex::new(Vec::new()));
    let target = Arc::clone(&received);
    spawn_output_pump(Chunks(chunks.iter()), move |text| {
        target.lock().unwrap().push(text);
    })
    .await
    .unwrap();
    Arc::try_unwrap(received).unwrap().into_inner().unwrap()
}

#[tokio::test]
async fn split_across_two_reads() {
    assert_eq!(
        output(&[b"before \xe2", b"\x80\x94 after"]).await,
        ["before ", "— after"]
    );
}

#[tokio::test]
async fn split_across_three_reads() {
    assert_eq!(output(&[b"\xf0", b"\x9f\x98", b"\x80"]).await, ["😀"]);
}

#[tokio::test]
async fn invalid_bytes_before_split_character() {
    assert_eq!(output(&[b"\xff\xe2", b"\x80\x94 ok"]).await, ["�", "— ok"]);
}

#[tokio::test]
async fn incomplete_character_at_eof() {
    assert_eq!(output(&[b"before \xf0\x9f"]).await, ["before ", "�"]);
}

#[tokio::test]
async fn invalid_byte_preserves_rest_of_read() {
    assert_eq!(output(&[b"before \xff after"]).await, ["before � after"]);
}
