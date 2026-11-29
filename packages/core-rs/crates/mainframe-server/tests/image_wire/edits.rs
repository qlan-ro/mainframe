//! The file-editing turn of the golden transcript: an `Edit`, a `MultiEdit`,
//! a `Write` over an existing file and a `Write` that creates one, each with
//! the `toolUseResult` sidecar Claude records (full before/after file text
//! and structured hunks), using deterministic file contents.

use serde_json::{Value, json};

use super::{PROJECT_PATH, assistant, line};

/// Deterministic source text of `lines` lines.
fn source(seed: u64, lines: usize) -> String {
    (0..lines)
        .map(|n| {
            format!(
                "pub fn item_{seed}_{n}() -> u64 {{ {} }}\n",
                seed * 1_000 + n as u64
            )
        })
        .collect()
}

fn path(name: &str) -> String {
    format!("{PROJECT_PATH}/src/{name}")
}

fn hunk(old_start: i64, lines: &[&str]) -> Value {
    let old = lines.iter().filter(|l| !l.starts_with('+')).count();
    let new = lines.iter().filter(|l| !l.starts_with('-')).count();
    json!({
        "oldStart": old_start, "oldLines": old,
        "newStart": old_start, "newLines": new,
        "lines": lines,
    })
}

fn tool_use(id: &str, name: &str, input: Value) -> Value {
    json!([{ "type": "tool_use", "id": id, "name": name, "input": input }])
}

fn tool_result(id: &str, text: &str) -> Value {
    json!({
        "role": "user",
        "content": [{ "type": "tool_result", "tool_use_id": id, "content": text }],
    })
}

/// A transcript line carrying Claude's `toolUseResult` sidecar.
fn with_result(base: String, result: Value) -> String {
    let mut value: Value = serde_json::from_str(&base).unwrap();
    value["toolUseResult"] = result;
    serde_json::to_string(&value).unwrap()
}

/// The editing turn, chained after `parent`; minutes start at `minute`.
#[expect(clippy::too_many_lines, reason = "One literal fixture turn")]
pub fn edit_lines(parent: &str, minute: u32) -> Vec<String> {
    let lib = source(1, 2_000);
    let old_line = "pub fn item_1_10() -> u64 { 1010 }";
    let new_line = "pub fn item_1_10() -> u64 { 4242 }";
    let mods = source(2, 1_500);
    let config = source(3, 1_200);
    let config_next = source(4, 1_300);
    let created = source(5, 400);
    let created_lines: Vec<String> = created.lines().map(|l| format!("+{l}")).collect();
    let created_refs: Vec<&str> = created_lines.iter().map(String::as_str).collect();
    vec![
        line(
            "assistant",
            "a6",
            Some(parent),
            minute,
            assistant(
                "msg_e",
                tool_use(
                    "toolu_edit",
                    "Edit",
                    json!({ "file_path": path("lib.rs"), "old_string": old_line, "new_string": new_line }),
                ),
            ),
        ),
        with_result(
            line(
                "user",
                "u5",
                Some("a6"),
                minute,
                tool_result("toolu_edit", "The file has been updated."),
            ),
            json!({
                "filePath": path("lib.rs"),
                "oldString": old_line,
                "newString": new_line,
                "originalFile": lib,
                "structuredPatch": [hunk(9, &[
                    " pub fn item_1_8() -> u64 { 1008 }",
                    " pub fn item_1_9() -> u64 { 1009 }",
                    &format!("-{old_line}"),
                    &format!("+{new_line}"),
                    " pub fn item_1_11() -> u64 { 1011 }",
                ])],
                "userModified": false,
                "replaceAll": false,
            }),
        ),
        line(
            "assistant",
            "a7",
            Some("u5"),
            minute + 1,
            assistant(
                "msg_f",
                tool_use(
                    "toolu_multi",
                    "MultiEdit",
                    json!({ "file_path": path("mods.rs"), "edits": [
                        { "old_string": "{ 2000 }", "new_string": "{ 0 }" },
                        { "old_string": "{ 2001 }", "new_string": "{ 1 }" },
                    ] }),
                ),
            ),
        ),
        with_result(
            line(
                "user",
                "u6",
                Some("a7"),
                minute + 1,
                tool_result("toolu_multi", "Applied 2 edits."),
            ),
            json!({
                "filePath": path("mods.rs"),
                "edits": [
                    { "old_string": "{ 2000 }", "new_string": "{ 0 }", "replace_all": false },
                    { "old_string": "{ 2001 }", "new_string": "{ 1 }", "replace_all": false },
                ],
                "originalFile": mods,
                "structuredPatch": [hunk(1, &[
                    "-pub fn item_2_0() -> u64 { 2000 }",
                    "-pub fn item_2_1() -> u64 { 2001 }",
                    "+pub fn item_2_0() -> u64 { 0 }",
                    "+pub fn item_2_1() -> u64 { 1 }",
                    " pub fn item_2_2() -> u64 { 2002 }",
                ])],
                "userModified": false,
            }),
        ),
        line(
            "assistant",
            "a8",
            Some("u6"),
            minute + 2,
            assistant(
                "msg_g",
                tool_use(
                    "toolu_write",
                    "Write",
                    json!({ "file_path": path("config.rs"), "content": config_next }),
                ),
            ),
        ),
        with_result(
            line(
                "user",
                "u7",
                Some("a8"),
                minute + 2,
                tool_result("toolu_write", "The file has been overwritten."),
            ),
            json!({
                "type": "update",
                "filePath": path("config.rs"),
                "content": config_next,
                "originalFile": config,
                "structuredPatch": [hunk(1, &[
                    "-pub fn item_3_0() -> u64 { 3000 }",
                    "+pub fn item_4_0() -> u64 { 4000 }",
                ])],
            }),
        ),
        line(
            "assistant",
            "a9",
            Some("u7"),
            minute + 3,
            assistant(
                "msg_h",
                tool_use(
                    "toolu_create",
                    "Write",
                    json!({ "file_path": path("created.rs"), "content": created }),
                ),
            ),
        ),
        with_result(
            line(
                "user",
                "u8",
                Some("a9"),
                minute + 3,
                tool_result("toolu_create", "File created successfully."),
            ),
            json!({
                "type": "create",
                "filePath": path("created.rs"),
                "content": created,
                "originalFile": null,
                "structuredPatch": [hunk(0, &created_refs)],
            }),
        ),
        line(
            "assistant",
            "a10",
            Some("u8"),
            minute + 4,
            assistant(
                "msg_i",
                json!([{ "type": "text", "text": "All four files are updated." }]),
            ),
        ),
    ]
}
