//! Pure `apply_patch` envelope parsing for `rollout_reconstruct`'s
//! `custom_tool_call` handling — split out to keep `rollout_reconstruct.rs`
//! (which also dispatches unified-exec pairs) under the 300-line ceiling.

use serde_json::Value;

use crate::item_types::{FileChange, FileChangeItem, PatchChangeKind, ThreadItem};

struct PatchFileBlock {
    path: String,
    kind: PatchChangeKind,
    diff: String,
}

/// Splits an `apply_patch` envelope on its `*** {Add|Update|Delete} File:`
/// headers; everything up to the next header (or `*** End Patch`) is that
/// file's diff/content block.
fn parse_apply_patch_envelope(input: &str) -> Vec<PatchFileBlock> {
    let mut blocks = Vec::new();
    let mut current: Option<(String, PatchChangeKind, Vec<&str>)> = None;
    for line in input.lines() {
        if let Some(path) = line.strip_prefix("*** Update File: ") {
            flush_patch_block(&mut blocks, &mut current);
            let kind = PatchChangeKind::Update { move_path: None };
            current = Some((path.to_string(), kind, Vec::new()));
        } else if let Some(path) = line.strip_prefix("*** Add File: ") {
            flush_patch_block(&mut blocks, &mut current);
            current = Some((path.to_string(), PatchChangeKind::Add, Vec::new()));
        } else if let Some(path) = line.strip_prefix("*** Delete File: ") {
            flush_patch_block(&mut blocks, &mut current);
            current = Some((path.to_string(), PatchChangeKind::Delete, Vec::new()));
        } else if line == "*** End Patch" {
            flush_patch_block(&mut blocks, &mut current);
        } else if let Some(target) = line.strip_prefix("*** Move to: ")
            && let Some((_, PatchChangeKind::Update { move_path }, _)) = current.as_mut()
        {
            *move_path = Some(target.to_string());
        } else if let Some((_, _, body)) = current.as_mut() {
            body.push(line);
        }
    }
    flush_patch_block(&mut blocks, &mut current);
    blocks
}

fn flush_patch_block(
    blocks: &mut Vec<PatchFileBlock>,
    current: &mut Option<(String, PatchChangeKind, Vec<&str>)>,
) {
    if let Some((path, kind, body)) = current.take() {
        let diff = match kind {
            // The app-server sends an added file's plain text.
            PatchChangeKind::Add => body
                .iter()
                .map(|line| format!("{}\n", line.strip_prefix('+').unwrap_or(line)))
                .collect(),
            PatchChangeKind::Update { .. } => unified_diff(&body),
            PatchChangeKind::Delete => body.join("\n"),
        };
        blocks.push(PatchFileBlock { path, kind, diff });
    }
}

/// An update's `@@` chunks as unified-diff hunks. The envelope names no line
/// numbers, so the hunks count on from one another.
fn unified_diff(body: &[&str]) -> String {
    let (mut old_start, mut new_start) = (1, 1);
    let mut hunks = Vec::new();
    for chunk in body.split(|line| line.starts_with("@@")) {
        let lines: Vec<&str> = chunk
            .iter()
            .take_while(|line| line.trim_end() != "*** End of File")
            .map(|line| if line.is_empty() { " " } else { *line })
            .collect();
        if lines.is_empty() {
            continue;
        }
        let old_lines = lines.iter().filter(|line| !line.starts_with('+')).count();
        let new_lines = lines.iter().filter(|line| !line.starts_with('-')).count();
        hunks.push(format!(
            "@@ -{old_start},{old_lines} +{new_start},{new_lines} @@\n{}",
            lines.join("\n")
        ));
        old_start += old_lines;
        new_start += new_lines;
    }
    hunks.join("\n")
}

/// The changes Codex recorded for an applied patch, as the app-server lists them.
pub(crate) fn recorded_changes(changes: &Value) -> Vec<FileChange> {
    let mut changes: Vec<FileChange> = changes
        .as_object()
        .into_iter()
        .flatten()
        .filter_map(|(path, change)| {
            let (kind, diff) = match change["type"].as_str()? {
                "add" => (PatchChangeKind::Add, &change["content"]),
                "delete" => (PatchChangeKind::Delete, &change["content"]),
                _ => {
                    let move_path = change["move_path"].as_str().map(str::to_owned);
                    let kind = PatchChangeKind::Update { move_path };
                    (kind, &change["unified_diff"])
                }
            };
            Some(FileChange {
                path: path.clone(),
                kind,
                diff: diff.as_str()?.to_owned(),
            })
        })
        .collect();
    changes.sort_by(|a, b| a.path.cmp(&b.path));
    changes
}

/// Mirrors `rollout_reconstruct::parse_rollout_output`'s exit-code scan but
/// against apply_patch's own header shape (`Exit code: N`, not `Process
/// exited with code N`), plus the textual success marker Codex also emits.
fn custom_tool_call_succeeded(output: &str) -> bool {
    let exit_zero = output
        .lines()
        .find_map(|l| l.strip_prefix("Exit code: "))
        .and_then(|rest| rest.trim().parse::<i64>().ok())
        .map(|code| code == 0)
        .unwrap_or(false);
    exit_zero || output.contains("Success. Updated the following files:")
}

pub(crate) fn build_file_change_item(call_id: &str, input: &str, output: &str) -> ThreadItem {
    let changes = parse_apply_patch_envelope(input)
        .into_iter()
        .map(|b| FileChange {
            path: b.path,
            kind: b.kind,
            diff: b.diff,
        })
        .collect();
    let status = if custom_tool_call_succeeded(output) {
        "completed"
    } else {
        "failed"
    };
    ThreadItem::FileChange(FileChangeItem {
        id: call_id.to_string(),
        changes,
        status: status.to_string(),
    })
}
