//! The newest whole turns of a main transcript, read from the end of the file.
//!
//! A cache miss used to parse the whole transcript before the first window
//! could be answered. The window only needs the last few turns, so the file
//! is read backwards in growing spans until it holds enough of them, the lines
//! from an earlier prompt are run through the same loader as a full read, and
//! the result is cut at a turn start. The full load follows the reply, so
//! nothing that needs the whole history ever sees this list.
//!
//! The loader's state that spans lines must be the same at the cut as in a
//! full read. The read starts at a plain prompt, which sets the turn state the
//! way the full read has it by then; a cut is allowed only when the rest is
//! settled, and every case that cannot be told from the tail returns `None`,
//! so the caller reads the whole file:
//!
//! - other transcripts belong to the session (resumed or branched files);
//! - the file starts with another session's records (copied history);
//! - a line in the read is not UTF-8 (the full read stops there; one before
//!   where the read began is not seen, and the window marker catches it);
//! - a user or assistant record has no uuid or timestamp (the loader invents
//!   a different one on each read);
//! - a tool result in the window answers a call before it, or a task update
//!   without a subject names a task its window never created (the display
//!   fills the subject from the creating call);
//! - an assistant message's prompt group could not be resolved from the tail,
//!   or a notification that woke or reached its turn names a launch the tail
//!   never saw (the end would lose its call, kind or label);
//! - the file is shorter than [`MIN_FILE`], holds too few prompts, or needs
//!   more than a third of itself (at most [`MAX_READ`]) for the window, where
//!   the full read is as cheap.
//!
//! Duplicated uuids or API message ids that straddle the cut cannot be seen
//! from the tail. The caller's window marker catches that: the full load
//! compares its own tail with what was shown and resyncs on any difference.

use std::collections::HashSet;

use mainframe_adapter_api::{AdapterError, HistoryPage, WindowRequest};
use mainframe_types::chat::ChatMessage;
use serde_json::Value;

use super::*;

#[path = "history_tail_checks.rs"]
mod checks;
#[path = "history_tail_held.rs"]
mod held;
use checks::{
    has_orphan_result, has_unresolved_task_update, is_anchor, is_compaction_marker, is_turn_start,
    lacks_identity,
};
use held::{Held, Limits, first_session_id, utf8_line};

/// Bytes of the file's end read first.
const FIRST_READ: u64 = 2 << 20;
/// Longest read from the end, whatever the file's size.
const MAX_READ: u64 = 32 << 20;
/// Reads up to this long are always allowed. Above it a read stops at a third
/// of the file: a window that needs more is no cheaper than the full read.
const MIN_READ: u64 = 4 << 20;
/// Files shorter than this are read in full: the parallel full read is as
/// fast as any read from the end.
const MIN_FILE: u64 = 8 << 20;
/// Most turns a window may grow to before giving up.
const MAX_TURNS: usize = 64;
/// Most reads a window may take, each asking for twice the turns of the last.
const MAX_ATTEMPTS: usize = 3;

pub(crate) async fn load_window(
    session_id: &str,
    discovered: &DiscoveredFiles,
    req: WindowRequest<'_>,
) -> Result<Option<HistoryPage>, AdapterError> {
    load_window_within(session_id, discovered, req, Limits::PRODUCTION).await
}

/// Whether a window read could start at all: one complete main transcript, at
/// least [`MIN_FILE`] long. Stats only; the read can still decline later.
pub(crate) async fn eligible(discovered: &DiscoveredFiles) -> bool {
    eligible_within(discovered, MIN_FILE).await
}

/// [`eligible`] with the floor a read runs under, so the read's own first
/// check and `will_page_history` cannot drift apart.
async fn eligible_within(discovered: &DiscoveredFiles, min_file: u64) -> bool {
    discovered.complete
        && discovered.parent_files().count() == 1
        && tokio::fs::metadata(&discovered.primary_path)
            .await
            .is_ok_and(|meta| meta.len() >= min_file)
}

async fn load_window_within(
    session_id: &str,
    discovered: &DiscoveredFiles,
    req: WindowRequest<'_>,
    limits: Limits,
) -> Result<Option<HistoryPage>, AdapterError> {
    if !eligible_within(discovered, limits.min_file).await {
        return Ok(None);
    }
    let mut turns = req.turns.clamp(1, MAX_TURNS);
    let mut held = Held::default();
    for _ in 0..MAX_ATTEMPTS {
        let (id, path) = (session_id.to_owned(), discovered.primary_path.clone());
        let children = discovered.subagent_files.clone();
        let mut kept = std::mem::take(&mut held);
        let (read, kept) = run_history_worker(move || {
            let read = read_tail(&path, &id, &children, turns, limits, &mut kept);
            (read, kept)
        })
        .await?;
        held = kept;
        let messages = match read {
            Ok(Some(messages)) => messages,
            Ok(None) => return Ok(None),
            Err(error) => {
                tracing::debug!(error = %error, session_id, "tail read failed, reading the whole file");
                return Ok(None);
            }
        };
        if (req.enough)(&messages) {
            return Ok(Some(HistoryPage {
                messages,
                older: true,
            }));
        }
        if turns >= MAX_TURNS {
            break;
        }
        turns = (turns * 2).min(MAX_TURNS);
    }
    Ok(None)
}

/// Reads backwards from the end of `path` until it holds `turns` whole turns
/// after a settled cut. `Ok(None)` when the cut is ambiguous or the file is
/// too short or too thin in prompts to gain anything, or when the bytes per
/// turn seen so far project a window longer than a read from the end can
/// save over the full read; the caller reads the whole file.
pub(super) fn read_tail(
    path: &str,
    session_id: &str,
    children: &HashSet<String>,
    turns: usize,
    limits: Limits,
    held: &mut Held,
) -> std::io::Result<Option<Vec<ChatMessage>>> {
    let mut file = std::fs::File::open(path)?;
    let length = file.metadata()?.len();
    if length < limits.min_file {
        return Ok(None);
    }
    let Some(own_session) = first_session_id(path)? else {
        return Ok(None);
    };
    // One more prompt than the window: it anchors the read and leaves room for
    // the markers that lead the first turn kept.
    let wanted = turns + 1;
    let cap = (length / 3).clamp(MIN_READ, MAX_READ);
    let mut span = limits.first_read.max(1).max(held.begin(length));
    loop {
        held.extend_to(&mut file, length, span)?;
        let bytes = &held.bytes;
        let lines = held.lines();
        let anchors = anchors(&lines, session_id, wanted);
        if anchors.len() >= wanted {
            return Ok(settle(
                &lines[anchors[wanted - 1]..],
                session_id,
                children,
                turns,
                &own_session,
            ));
        }
        if held.start == 0 {
            return Ok(None);
        }
        // The bytes per prompt so far project how long the window is. One
        // that outgrows the cap is no cheaper than the full read: stop now
        // rather than read up to the cap first.
        let projected =
            (bytes.len() as u64).saturating_mul(wanted as u64) / anchors.len().max(1) as u64;
        if span >= cap || projected > cap {
            return Ok(None);
        }
        span = (projected + projected / 4).max(span * 2).min(cap);
    }
}

/// Indexes of the `wanted` newest anchors in `lines`, newest first.
fn anchors(lines: &[&[u8]], session_id: &str, wanted: usize) -> Vec<usize> {
    let mut found = Vec::new();
    for (index, raw) in lines.iter().enumerate().rev() {
        if found.len() == wanted {
            break;
        }
        let Some(line) = utf8_line(raw) else { continue };
        // Cheap and conservative: a missed anchor only moves the cut earlier.
        if !line.contains("\"user\"") || line.contains("\"tool_result\"") {
            continue;
        }
        if serde_json::from_str::<Value>(line).is_ok_and(|entry| is_anchor(&entry, session_id)) {
            found.push(index);
        }
    }
    found
}

/// Runs `lines` through the loader, cuts the list to its newest `turns` turns
/// and checks that the cut can be trusted.
fn settle(
    lines: &[&[u8]],
    session_id: &str,
    children: &HashSet<String>,
    turns: usize,
    own_session: &str,
) -> Option<Vec<ChatMessage>> {
    let mut load = HistoryLoad::default();
    let mut facts = history_agent_facts::AgentFacts::default();
    for raw in lines {
        // The full read ends at a line that is not UTF-8; where that leaves
        // the window cannot be told.
        let Ok(entry) = serde_json::from_str::<Value>(utf8_line(raw)?) else {
            continue;
        };
        let foreign = entry
            .get("sessionId")
            .and_then(Value::as_str)
            .is_some_and(|id| id != own_session);
        if foreign || lacks_identity(&entry) {
            return None;
        }
        facts.observe(&entry);
        load.entry(&entry, session_id, false);
    }
    let starts: Vec<usize> = (0..load.messages.len())
        .filter(|&index| is_turn_start(&load.messages[index]))
        .collect();
    let mut kept = *starts.get(starts.len().checked_sub(turns)?)?;
    while kept > 0 && is_compaction_marker(&load.messages[kept - 1]) {
        kept -= 1;
    }
    if load.prompt_groups.chains_leave_records(kept) || load.prompt_groups.ends_leave_launches(kept)
    {
        return None;
    }
    let agent_ids = std::mem::take(&mut load.agent_id_to_parent_tool_use_id);
    let mut rows = load.finish();
    facts.apply(&mut rows, &agent_ids, children);
    history_agent_facts::preview::inject(&mut rows, &agent_ids, children, &facts.resume_rounds());
    let rows = rows.split_off(kept);
    if has_orphan_result(&rows) || has_unresolved_task_update(&rows) {
        return None;
    }
    Some(rows)
}

#[cfg(test)]
#[path = "history_tail_budget_tests.rs"]
mod budget_tests;
#[cfg(test)]
#[path = "history_tail_eligible_tests.rs"]
mod eligible_tests;
#[cfg(test)]
#[path = "history_tail_fallback_tests.rs"]
mod fallback_tests;
#[cfg(test)]
#[path = "history_tail_fixture.rs"]
mod fixture;
#[cfg(test)]
#[path = "history_tail_perf_tests.rs"]
mod perf_tests;
#[cfg(test)]
#[path = "history_tail_task_tests.rs"]
mod task_tests;
#[cfg(test)]
#[path = "history_tail_tests.rs"]
mod tests;
