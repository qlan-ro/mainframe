use std::io::{BufRead, BufReader, Read as _, Seek as _, SeekFrom};

pub(super) const CHUNK_SIZE: usize = 1024 * 1024;

pub(super) async fn first_record(path: &str) -> Option<Vec<u8>> {
    let path = path.to_owned();
    tokio::task::spawn_blocking(move || {
        let file = std::fs::File::open(path).ok()?;
        let mut reader = BufReader::new(file);
        let mut line = Vec::new();
        loop {
            line.clear();
            if reader.read_until(b'\n', &mut line).ok()? == 0 {
                return None;
            }
            if !std::str::from_utf8(&line).ok()?.trim().is_empty() {
                return Some(line);
            }
        }
    })
    .await
    .ok()
    .flatten()
}

pub(super) fn open_reader(path: &str) -> std::io::Result<BufReader<std::fs::File>> {
    #[cfg(test)]
    OPENED_PATHS.with(|paths| paths.borrow_mut().push(path.to_owned()));
    Ok(BufReader::with_capacity(
        CHUNK_SIZE,
        std::fs::File::open(path)?,
    ))
}

pub(super) fn visit_lines(path: &str, visit: impl FnMut(&str)) -> std::io::Result<()> {
    read_chunks(open_reader(path)?, path, visit)
}

pub(super) fn read_chunks(
    mut reader: impl BufRead,
    path: &str,
    mut visit: impl FnMut(&str),
) -> std::io::Result<()> {
    let mut carry = Vec::new();
    let mut skipped = SkippedLines { path, count: 0 };
    loop {
        let bytes = reader.fill_buf()?;
        if bytes.is_empty() {
            if !carry.is_empty()
                && let Ok(line) = std::str::from_utf8(&carry)
            {
                visit(line);
            }
            return Ok(());
        }
        let mut lines = bytes.split(|&b| b == b'\n').peekable();
        while let Some(part) = lines.next() {
            if lines.peek().is_none() {
                carry.extend_from_slice(part);
                break;
            }
            let line = if carry.is_empty() {
                part
            } else {
                carry.extend_from_slice(part);
                &carry
            };
            match std::str::from_utf8(line) {
                Ok(line) => visit(line.strip_suffix('\r').unwrap_or(line)),
                Err(_) => skipped.count += 1,
            }
            carry.clear();
            if carry.capacity() > CHUNK_SIZE {
                carry = Vec::new();
            }
        }
        let consumed = bytes.len();
        reader.consume(consumed);
    }
}

/// How many trailing bytes of the consumed part a [`Lines`] keeps at least, so
/// a later read can check the file was appended to rather than rewritten. It
/// matches the tail the CLI rewrites when it drops a record it just wrote.
pub(super) const FINGERPRINT: usize = 64 * 1024;

/// What [`visit_lines_from`] consumed.
pub(super) struct Lines {
    /// Just past the last newline-terminated line visited.
    pub(super) end: u64,
    /// The bytes ending at `end`, as [`keep_fingerprint`] keeps them.
    pub(super) last: Vec<u8>,
    /// The bytes after `end` that no newline ended yet: a torn write, or a
    /// file whose last record has no newline.
    pub(super) tail: Vec<u8>,
}

/// Appends `bytes` to `last`, keeping at least the last [`FINGERPRINT`] bytes
/// and at most twice that, so trimming the front costs nothing per line.
pub(super) fn keep_fingerprint(last: &mut Vec<u8>, bytes: &[u8]) {
    last.extend_from_slice(bytes);
    if last.len() > 2 * FINGERPRINT {
        let excess = last.len() - FINGERPRINT;
        last.drain(..excess);
    }
}

/// Carries `last` on past `newer`, the fingerprint of the bytes read right
/// after it. A `newer` that holds a whole fingerprint replaces `last`: it may
/// have been trimmed, so it need not start where `last` ends.
pub(super) fn carry_fingerprint(last: &mut Vec<u8>, newer: Vec<u8>) {
    if newer.len() >= FINGERPRINT {
        *last = newer;
    } else {
        keep_fingerprint(last, &newer);
    }
}

/// Visits each newline-terminated line from byte `start`, as [`visit_lines`]
/// does from the start, skipping invalid UTF-8.
pub(super) fn visit_lines_from(
    path: &str,
    start: u64,
    mut visit: impl FnMut(&str),
) -> std::io::Result<Lines> {
    let mut reader = open_reader(path)?;
    reader.seek(SeekFrom::Start(start))?;
    let mut skipped = SkippedLines { path, count: 0 };
    let mut lines = Lines {
        end: start,
        last: Vec::new(),
        tail: Vec::new(),
    };
    let mut line = Vec::new();
    loop {
        line.clear();
        let read = reader.read_until(b'\n', &mut line)?;
        count_read(read);
        if line.last() != Some(&b'\n') {
            lines.tail = std::mem::take(&mut line);
            return Ok(lines);
        }
        match std::str::from_utf8(&line[..read - 1]) {
            Ok(text) => visit(text.strip_suffix('\r').unwrap_or(text)),
            Err(_) => skipped.count += 1,
        }
        lines.end += read as u64;
        keep_fingerprint(&mut lines.last, &line);
    }
}

/// Whether the file still holds `last` just before byte `end`: the bytes a
/// cached parse consumed were appended to, not rewritten.
pub(super) fn continues(path: &str, end: u64, last: &[u8]) -> bool {
    let Some(from) = end.checked_sub(last.len() as u64) else {
        return false;
    };
    let check = || -> std::io::Result<bool> {
        let mut file = std::fs::File::open(path)?;
        file.seek(SeekFrom::Start(from))?;
        let mut held = vec![0; last.len()];
        file.read_exact(&mut held)?;
        count_read(held.len());
        Ok(held == last)
    };
    check().unwrap_or(false)
}

#[cfg(test)]
thread_local! {
    static READ_BYTES: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

fn count_read(_bytes: usize) {
    #[cfg(test)]
    READ_BYTES.with(|read| read.set(read.get() + _bytes));
}

/// Bytes the incremental reads took on this thread since the last call.
#[cfg(test)]
pub(super) fn take_read_bytes() -> usize {
    READ_BYTES.with(|read| read.replace(0))
}

#[cfg(test)]
thread_local! {
    static OPENED_PATHS: std::cell::RefCell<Vec<String>> = const { std::cell::RefCell::new(Vec::new()) };
}

#[cfg(test)]
pub(super) fn take_opened_paths() -> Vec<String> {
    OPENED_PATHS.with(|paths| std::mem::take(&mut *paths.borrow_mut()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;
    use tokio::io::{AsyncBufReadExt, BufReader};

    async fn compare(path: &Path) {
        let mut actual = Vec::<String>::new();
        read_chunks(
            std::io::BufReader::with_capacity(8, std::fs::File::open(path).unwrap()),
            path.to_str().unwrap(),
            |line| actual.push(line.to_owned()),
        )
        .unwrap();
        let mut old = BufReader::new(tokio::fs::File::open(path).await.unwrap()).lines();
        let mut expected = Vec::<String>::new();
        while let Ok(Some(line)) = old.next_line().await {
            expected.push(line);
        }
        assert_eq!(actual, expected);
    }

    #[tokio::test]
    async fn agrees_with_streaming_reader_at_boundaries() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sample");
        assert!(
            visit_lines(path.to_str().unwrap(), |_| {
                panic!("missing file yielded a line")
            })
            .is_err()
        );
        std::fs::write(&path, "      \"é\"").unwrap();
        compare(&path).await;
        for size in [8191, 8192, 8193, 100_000] {
            for tail in [b"42".as_slice(), b"{", b"\xff", b"\xef\xbb\xbf{}\n42"] {
                let mut bytes = vec![b' '; size];
                bytes.extend_from_slice(b"1\r\n\ninvalid\n2\n");
                bytes.extend_from_slice(tail);
                std::fs::write(&path, bytes).unwrap();
                compare(&path).await;
            }
        }
        std::fs::write(&path, []).unwrap();
        compare(&path).await;
    }

    #[tokio::test]
    async fn agrees_with_streaming_reader_on_fixtures() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        compare(
            &root.join("../mainframe-server/tests/fixtures/golden-session-with-tool-calls.jsonl"),
        )
        .await;
        let fixtures = root.join("src/__fixtures__");
        for entry in std::fs::read_dir(fixtures).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().is_some_and(|ext| ext == "jsonl") {
                compare(&path).await;
            }
        }
    }
}

pub(super) struct SkippedLines<'a> {
    pub(super) path: &'a str,
    pub(super) count: usize,
}

impl Drop for SkippedLines<'_> {
    fn drop(&mut self) {
        if self.count > 0 {
            tracing::debug!(
                path = self.path,
                count = self.count,
                "skipped invalid UTF-8 lines"
            );
        }
    }
}

#[cfg(test)]
#[path = "history_reader_tests_incremental.rs"]
mod incremental_tests;
