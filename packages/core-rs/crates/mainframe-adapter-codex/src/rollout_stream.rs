//! Line-at-a-time rollout reading for the PR-scan path. Replaces
//! `tokio::fs::read_to_string` (which allocated the whole rollout as one
//! string) with a bounded `BufRead` walk: memory is the read buffer plus the
//! longest line, not the file size. `open_rollout_lines` is the async
//! counterpart for readers that scan a rollout for one record.

use std::io::{self, BufRead, ErrorKind};
use std::ops::ControlFlow;
use std::path::Path;

use async_compression::tokio::bufread::ZstdDecoder;
use tokio::io::{AsyncBufRead, AsyncBufReadExt, Lines};

/// A rollout's lines, decompressed as they are read when the file is zstd.
pub(crate) type RolloutLines = Lines<Box<dyn AsyncBufRead + Unpin + Send>>;

/// Codex compresses finished rollouts; decompress while reading to bound prefix scans.
pub(crate) async fn open_rollout_reader(
    path: &Path,
) -> io::Result<Box<dyn AsyncBufRead + Unpin + Send>> {
    let file = tokio::io::BufReader::new(tokio::fs::File::open(path).await?);
    let reader: Box<dyn AsyncBufRead + Unpin + Send> = if path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zst"))
    {
        Box::new(tokio::io::BufReader::new(ZstdDecoder::new(file)))
    } else {
        Box::new(file)
    };
    Ok(reader)
}

pub(crate) async fn open_rollout_lines(path: &Path) -> io::Result<RolloutLines> {
    Ok(open_rollout_reader(path).await?.lines())
}

/// Read buffer size for rollout files (matches the Claude history reader).
pub(crate) const CHUNK_SIZE: usize = 1024 * 1024;

/// Calls `visit` for every line, with the same splitting as `str::lines`
/// (`\n` or `\r\n` terminators, a missing final terminator is allowed, an
/// empty line is visited as `""`). Invalid UTF-8 is an `InvalidData` error,
/// which is what `read_to_string` reported for the same bytes, except in an
/// unterminated last line that stops inside a character: the CLI is still
/// writing it, so it is left out like any other partial line. Stops early
/// when `visit` returns `Break`.
pub(crate) fn visit_lines(
    mut reader: impl BufRead,
    mut visit: impl FnMut(&str) -> ControlFlow<()>,
) -> io::Result<()> {
    let mut buf = Vec::new();
    loop {
        buf.clear();
        if reader.read_until(b'\n', &mut buf)? == 0 {
            return Ok(());
        }
        let terminated = buf.last() == Some(&b'\n');
        if terminated {
            buf.pop();
            if buf.last() == Some(&b'\r') {
                buf.pop();
            }
        }
        let line = match std::str::from_utf8(&buf) {
            Ok(line) => line,
            Err(err) if !terminated && err.error_len().is_none() => return Ok(()),
            Err(err) => return Err(io::Error::new(ErrorKind::InvalidData, err)),
        };
        if visit(line).is_break() {
            return Ok(());
        }
        if buf.capacity() > CHUNK_SIZE {
            buf = Vec::new();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(bytes: &[u8]) -> io::Result<Vec<String>> {
        let mut seen = Vec::new();
        visit_lines(bytes, |line| {
            seen.push(line.to_owned());
            ControlFlow::Continue(())
        })?;
        Ok(seen)
    }

    #[test]
    fn a_tail_cut_inside_a_character_is_a_partial_line_not_an_error() {
        let tail = "{\"a\":1}\n{\"b\":\"é".as_bytes();
        let cut = &tail[..tail.len() - 1];
        assert_eq!(lines(cut).unwrap(), vec!["{\"a\":1}".to_owned()]);
        assert!(lines(b"{\"a\":\"\xff\"}\n").is_err());
        assert!(lines(b"\xff\xfe").is_err());
    }
}
