//! Parallel JSON parsing for the main transcript reader.
//!
//! The file is read in batches. Each batch is cut into line-aligned byte
//! ranges, one per worker; workers validate and parse their lines
//! concurrently, and the caller receives every line in file order on the
//! calling thread. Stateful handling (dedupe, tool-result joins, ordering)
//! stays serial in the caller, so results match the serial reader exactly.
//! A producer thread reads and parses the next batch while the caller handles
//! the current one; the hand-off is a rendezvous, so at most two batches of
//! text and parsed values are alive at once, which bounds memory to a few
//! chunks per worker regardless of file size. Workers are drawn from a
//! process-wide budget, so concurrent loads share about one worker per core
//! and fall back to fewer threads, or the serial reader, when it is spent.

use std::io::{BufRead, Read};
use std::ops::Range;
use std::sync::mpsc::sync_channel;

use serde_json::Value;

use super::budget::{Budget, global};
use super::reader::{CHUNK_SIZE, SkippedLines, read_chunks};

/// Largest worker count; parsing stops scaling long before core counts do.
const MAX_THREADS: usize = 8;
/// Batches below this size are parsed inline: thread start-up would dominate.
const MIN_PARALLEL_BYTES: usize = 256 * 1024;

#[derive(Clone, Copy, Debug)]
pub(super) struct ParseMode {
    /// Worker count; 1 selects the serial reader.
    pub(super) threads: usize,
    /// Bytes read before the batch is split across workers.
    pub(super) batch_bytes: usize,
    /// Batches smaller than this are parsed inline.
    pub(super) min_parallel_bytes: usize,
    /// Where workers come from; shared by all loads in production.
    pub(super) budget: &'static Budget,
    /// File length when known; a file below `min_parallel_bytes` takes no workers.
    pub(super) size_hint: Option<u64>,
    /// Records the most pieces any batch was split into.
    #[cfg(test)]
    pub(super) probe: Option<&'static std::sync::atomic::AtomicUsize>,
}

impl ParseMode {
    #[cfg(test)]
    pub(super) fn serial() -> Self {
        Self {
            threads: 1,
            batch_bytes: CHUNK_SIZE,
            min_parallel_bytes: MIN_PARALLEL_BYTES,
            budget: global(),
            size_hint: None,
            #[cfg(test)]
            probe: None,
        }
    }

    pub(super) fn parallel(threads: usize) -> Self {
        let threads = threads.clamp(1, MAX_THREADS);
        Self {
            threads,
            batch_bytes: threads * CHUNK_SIZE / 2,
            min_parallel_bytes: MIN_PARALLEL_BYTES,
            budget: global(),
            size_hint: None,
            #[cfg(test)]
            probe: None,
        }
    }

    pub(super) fn detect() -> Self {
        Self::parallel(std::thread::available_parallelism().map_or(1, usize::from))
    }
}

/// A batch of bytes and parsed lines, as ranges into the bytes.
struct Batch {
    bytes: Vec<u8>,
    lines: Vec<(Range<usize>, Option<Value>)>,
    skipped: usize,
    tail: Tail,
}

enum Tail {
    More,
    End(std::io::Result<()>),
}

/// One worker's share of a batch.
struct Piece {
    lines: Vec<(Range<usize>, Option<Value>)>,
    skipped: usize,
}

/// Visits valid UTF-8 lines with their parsed JSON in file order. Workers come from
/// `mode.budget`; with fewer than two, or for a small file, the serial reader
/// runs and holds none.
pub(super) fn read_parsed<R: BufRead + Send>(
    reader: R,
    path: &str,
    mut mode: ParseMode,
    mut visit: impl FnMut(&str, Option<Value>),
) -> std::io::Result<()> {
    let small = mode
        .size_hint
        .is_some_and(|len| len < mode.min_parallel_bytes as u64);
    let permit = (!small && mode.threads > 1).then(|| mode.budget.take(mode.threads));
    match &permit {
        Some(permit) if permit.workers() >= 2 => mode.threads = permit.workers(),
        _ => {
            drop(permit);
            return read_chunks(reader, path, |line| {
                visit(line, serde_json::from_slice(line.as_bytes()).ok());
            });
        }
    }
    let mut skipped = SkippedLines { path, count: 0 };
    std::thread::scope(|scope| {
        let (send, receive) = sync_channel::<Batch>(0);
        scope.spawn(move || produce(reader, mode, |batch| send.send(batch).is_ok()));
        for batch in receive {
            skipped.count += batch.skipped;
            for (range, value) in batch.lines {
                if let Ok(line) = std::str::from_utf8(&batch.bytes[range]) {
                    visit(line, value);
                }
            }
            if let Tail::End(result) = batch.tail {
                return result;
            }
        }
        Ok(())
    })
}

/// Reads batches and hands each to `emit` until the end of input, a read
/// error, or `emit` returning false.
fn produce<R: BufRead>(mut reader: R, mode: ParseMode, emit: impl Fn(Batch) -> bool) {
    let mut buf: Vec<u8> = Vec::new();
    loop {
        let want = mode
            .batch_bytes
            .saturating_sub(buf.len())
            .max(mode.batch_bytes.min(CHUNK_SIZE));
        let read = reader.by_ref().take(want as u64).read_to_end(&mut buf);
        let eof = matches!(read, Ok(n) if n < want);
        let complete = buf.iter().rposition(|&b| b == b'\n').map_or(0, |i| i + 1);
        let (end, tail_is_line) = match &read {
            Ok(_) if eof => (buf.len(), true),
            Ok(_) if complete == 0 => continue, // one line longer than the batch
            // After a failed read only complete lines are visited, like the
            // serial reader; the unterminated tail is dropped.
            _ => (complete, false),
        };
        // The next batch gets a right-sized buffer; growing it by doubling
        // would reserve far more than a batch.
        let mut next = Vec::with_capacity(mode.batch_bytes.max(buf.len() - end));
        next.extend_from_slice(&buf[end..]);
        buf.truncate(end);
        let region = std::mem::replace(&mut buf, next);
        let Piece { lines, skipped } = parse_region(&region, tail_is_line, mode);
        let tail = match read {
            Err(error) => Tail::End(Err(error)),
            Ok(_) if eof => Tail::End(Ok(())),
            Ok(_) => Tail::More,
        };
        let done = matches!(tail, Tail::End(_));
        let batch = Batch {
            bytes: region,
            lines,
            skipped,
            tail,
        };
        if !emit(batch) || done {
            return;
        }
    }
}

fn parse_region(region: &[u8], tail_is_line: bool, mode: ParseMode) -> Piece {
    let ranges = if region.len() < mode.min_parallel_bytes {
        std::iter::once(0..region.len()).collect()
    } else {
        split_aligned(region, mode.threads)
    };
    #[cfg(test)]
    if let Some(probe) = mode.probe {
        probe.fetch_max(ranges.len(), std::sync::atomic::Ordering::Relaxed);
    }
    let last = ranges.len() - 1;
    let pieces: Vec<Piece> = std::thread::scope(|scope| {
        let bytes = region;
        let handles: Vec<_> = ranges[..last]
            .iter()
            .map(|range| {
                let range = range.clone();
                scope.spawn(move || parse_piece(&bytes[range.clone()], range.start, false))
            })
            .collect();
        let range = ranges[last].clone();
        let tail = parse_piece(&bytes[range.clone()], range.start, tail_is_line);
        let mut pieces: Vec<_> = handles
            .into_iter()
            .map(|handle| {
                handle
                    .join()
                    .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
            })
            .collect();
        pieces.push(tail);
        pieces
    });
    let mut batch = Piece {
        lines: Vec::new(),
        skipped: 0,
    };
    for piece in pieces {
        batch.lines.extend(piece.lines);
        batch.skipped += piece.skipped;
    }
    batch
}

/// Cuts `region` into at most `parts` ranges that each end after a newline.
fn split_aligned(region: &[u8], parts: usize) -> Vec<Range<usize>> {
    let mut pieces = Vec::with_capacity(parts);
    let mut start = 0;
    for part in 1..parts {
        let target = (region.len() * part / parts).max(start);
        let Some(offset) = region[target..].iter().position(|&b| b == b'\n') else {
            break;
        };
        let cut = target + offset + 1;
        if cut > start {
            pieces.push(start..cut);
            start = cut;
        }
    }
    pieces.push(start..region.len());
    pieces
}

/// Parses the lines of one range that begins at `base` in the batch.
/// `unterminated_last` marks a final line with no newline, which the serial
/// reader passes on without stripping `\r`.
fn parse_piece(piece: &[u8], base: usize, unterminated_last: bool) -> Piece {
    let mut parsed = Piece {
        lines: Vec::new(),
        skipped: 0,
    };
    let mut start = base;
    for raw in piece.split_inclusive(|&byte| byte == b'\n') {
        let terminated = raw.ends_with(b"\n");
        let text = match std::str::from_utf8(raw) {
            Ok(text) => text,
            Err(_) => {
                parsed.skipped += usize::from(terminated);
                start += raw.len();
                continue;
            }
        };
        let line = if terminated {
            let line = &text[..text.len() - 1];
            line.strip_suffix('\r').unwrap_or(line)
        } else if unterminated_last {
            text
        } else {
            break;
        };
        let value = serde_json::from_str(line).ok();
        parsed.lines.push((start..start + line.len(), value));
        start += raw.len();
    }
    parsed
}
