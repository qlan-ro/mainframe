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

/// (case, chunks read, texts emitted)
type Chunked = (
    &'static str,
    &'static [&'static [u8]],
    &'static [&'static str],
);

#[tokio::test]
async fn decodes_utf8_across_reads_and_replaces_invalid_bytes() {
    let cases: [Chunked; 4] = [
        (
            "split across two reads",
            &[b"before \xe2", b"\x80\x94 after"],
            &["before ", "— after"],
        ),
        (
            "split across three reads",
            &[b"\xf0", b"\x9f\x98", b"\x80"],
            &["😀"],
        ),
        (
            "invalid byte before a split character",
            &[b"\xff\xe2", b"\x80\x94 ok"],
            &["�", "— ok"],
        ),
        (
            "invalid byte keeps the rest",
            &[b"before \xff after"],
            &["before � after"],
        ),
    ];
    for (name, chunks, expected) in cases {
        assert_eq!(output(chunks).await, expected, "{name}");
    }
}
