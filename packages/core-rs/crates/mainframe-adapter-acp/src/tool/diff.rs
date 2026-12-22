use mainframe_types::{chat::DiffHunk, shared_slice::SharedSlice, shared_str::SharedStr};
use serde_json::{Map, Value};
use std::iter::repeat_n;

const CONTEXT: usize = 3;
/// Past this many cells, a changed middle reads as replaced whole.
const MAX_TABLE: usize = 1 << 20;

pub type Change = (
    Option<SharedSlice<DiffHunk>>,
    Option<SharedStr>,
    Option<SharedStr>,
);

/// The first `diff` a call reports; a file with no text before is new.
pub fn change(fields: &Map<String, Value>) -> Option<Change> {
    let diff = fields
        .get("content")?
        .as_array()?
        .iter()
        .find(|c| c["type"] == "diff")?;
    let new = diff["newText"].as_str()?;
    let old = diff["oldText"].as_str();
    let hunks = hunks(old.unwrap_or_default(), new);
    Some((
        Some(hunks.into()),
        old.map(SharedStr::from),
        Some(new.into()),
    ))
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Op {
    Same,
    Gone,
    Added,
}

pub fn hunks(old: &str, new: &str) -> Vec<DiffHunk> {
    let (a, b) = (lines(old), lines(new));
    group(&ops(&a, &b), &a, &b)
}

fn lines(text: &str) -> Vec<&str> {
    let text = text.strip_suffix('\n').unwrap_or(text);
    if text.is_empty() {
        vec![]
    } else {
        text.split('\n').collect()
    }
}

fn ops(a: &[&str], b: &[&str]) -> Vec<Op> {
    let head = a.iter().zip(b).take_while(|(x, y)| x == y).count();
    let (a_rest, b_rest) = (&a[head..], &b[head..]);
    let tail = a_rest
        .iter()
        .rev()
        .zip(b_rest.iter().rev())
        .take_while(|(x, y)| x == y)
        .count();
    let mut ops = vec![Op::Same; head];
    ops.extend(middle(
        &a_rest[..a_rest.len() - tail],
        &b_rest[..b_rest.len() - tail],
    ));
    ops.extend(repeat_n(Op::Same, tail));
    ops
}

fn middle(x: &[&str], y: &[&str]) -> Vec<Op> {
    let mut out = Vec::new();
    let w = y.len() + 1;
    if (x.len() + 1).saturating_mul(w) <= MAX_TABLE {
        let mut table = vec![0u32; (x.len() + 1) * w];
        for i in (0..x.len()).rev() {
            for j in (0..y.len()).rev() {
                table[i * w + j] = if x[i] == y[j] {
                    table[(i + 1) * w + j + 1] + 1
                } else {
                    table[(i + 1) * w + j].max(table[i * w + j + 1])
                };
            }
        }
        let (mut i, mut j) = (0, 0);
        while i < x.len() && j < y.len() {
            let op = if x[i] == y[j] {
                Op::Same
            } else if table[(i + 1) * w + j] >= table[i * w + j + 1] {
                Op::Gone
            } else {
                Op::Added
            };
            i += usize::from(op != Op::Added);
            j += usize::from(op != Op::Gone);
            out.push(op);
        }
        out.extend(repeat_n(Op::Gone, x.len() - i));
        out.extend(repeat_n(Op::Added, y.len() - j));
        return out;
    }
    out.extend(repeat_n(Op::Gone, x.len()));
    out.extend(repeat_n(Op::Added, y.len()));
    out
}

fn group(ops: &[Op], a: &[&str], b: &[&str]) -> Vec<DiffHunk> {
    let mut spans: Vec<(usize, usize)> = Vec::new();
    for (i, _) in ops.iter().enumerate().filter(|(_, op)| **op != Op::Same) {
        let (start, end) = (i.saturating_sub(CONTEXT), (i + 1 + CONTEXT).min(ops.len()));
        match spans.last_mut() {
            Some(last) if start <= last.1 => last.1 = end,
            _ => spans.push((start, end)),
        }
    }
    let mut at = Vec::with_capacity(ops.len() + 1);
    let (mut oi, mut ni) = (0, 0);
    for op in ops {
        at.push((oi, ni));
        oi += usize::from(*op != Op::Added);
        ni += usize::from(*op != Op::Gone);
    }
    at.push((oi, ni));
    spans
        .into_iter()
        .map(|(start, end)| hunk(&ops[start..end], at[start], a, b))
        .collect()
}

fn hunk(ops: &[Op], (mut oi, mut ni): (usize, usize), a: &[&str], b: &[&str]) -> DiffHunk {
    let (old_from, new_from) = (oi, ni);
    let mut lines = Vec::with_capacity(ops.len());
    for op in ops {
        lines.push(match op {
            Op::Same => format!(" {}", a[oi]),
            Op::Gone => format!("-{}", a[oi]),
            Op::Added => format!("+{}", b[ni]),
        });
        oi += usize::from(*op != Op::Added);
        ni += usize::from(*op != Op::Gone);
    }
    let start = |from: usize, count: usize| (from + usize::from(count > 0)) as i64;
    DiffHunk {
        old_start: start(old_from, oi - old_from),
        old_lines: (oi - old_from) as i64,
        new_start: start(new_from, ni - new_from),
        new_lines: (ni - new_from) as i64,
        lines,
    }
}
