//! A live transcript is read once, then only what each append adds; any other
//! change to the file is read again from the start.

use super::*;
use serde_json::json;
use std::io::Write;

/// Records end in a long field they share, so the bytes before the old end of
/// a file can read the same after a rewrite moved them.
fn text<S: AsRef<str>>(ids: &[S]) -> String {
    let line = |id: &S| {
        let id = id.as_ref();
        let content = json!([{"type": "text", "text": "Synthetic child message"}]);
        let record = json!({"type": "assistant", "uuid": id, "zz": "shared trailing field ".repeat(4),
            "message": {"id": id, "content": content}});
        format!("{record}\n")
    };
    ids.iter().map(line).collect()
}

fn ids(rows: &Messages) -> Vec<&str> {
    rows.iter().map(|row| row.id.as_str()).collect()
}

#[test]
fn a_growing_transcript_is_read_once_then_only_its_appends() {
    let mut file = tempfile::NamedTempFile::new().unwrap();
    let path = file.path().to_str().unwrap().to_owned();
    let mut written = 0;
    // After an append larger than the window that tells one from a rewrite,
    // the window still matches.
    for steps in [4000, 1, 2000, 2000, 1] {
        let next: Vec<_> = (written..written + steps)
            .map(|n| format!("step-{n}"))
            .collect();
        let appended = text(&next);
        file.write_all(appended.as_bytes()).unwrap();
        written += steps;
        reader::take_read_bytes();
        let rows = read(path.clone()).unwrap();
        assert_eq!(
            (rows.len(), &rows[written - 1].id),
            (written, next.last().unwrap())
        );
        let least = appended.len();
        let most = least + 2 * reader::FINGERPRINT;
        let bytes = reader::take_read_bytes();
        assert!((least..=most).contains(&bytes), "read {bytes} for {least}");
    }
}

#[test]
fn an_append_updates_the_facts_of_rows_read_before_it() {
    let mut file = tempfile::NamedTempFile::new().unwrap();
    let path = file.path().to_str().unwrap().to_owned();
    let call = json!({"type": "tool_use", "id": "call", "name": "Agent", "input": {}});
    let receipt = json!({"type": "tool_result", "tool_use_id": "call", "content": "done"});
    for (record, status) in [
        (
            json!({"type": "assistant", "uuid": "step", "message": {"content": [call]}}),
            "unknown",
        ),
        (
            json!({"type": "user", "uuid": "receipt", "message": {"content": [receipt]},
                "toolUseResult": {"agentId": "inner", "status": "completed"}}),
            "completed",
        ),
    ] {
        writeln!(file, "{record}").unwrap();
        let rows = read(path.clone()).unwrap();
        let facts = &rows[0].metadata.as_ref().unwrap()["subagentFacts"];
        assert_eq!(facts["call"]["status"], status);
    }
}

/// The CLI drops an orphaned record by writing the file again without it, and
/// the agent goes on appending, so the file can end past its old end.
#[test]
fn any_other_change_is_read_again_from_the_start() {
    let names: Vec<_> = (0..200).map(|n| format!("s-{n:03}")).collect();
    let names: Vec<_> = names.iter().map(String::as_str).collect();
    let dropped = [&names[..5], &names[6..], &["s-200", "s-201"]].concat();
    let pair = text(&["old-0", "s-1"]);
    let torn = text(&["whole"]) + &text(&["torn"])[..20];
    for (case, before, after, renamed) in [
        ("rewritten", text(&["old-a"]), vec!["new-a", "new-b"], false),
        ("a torn last line", torn, vec!["whole", "torn"], false),
        ("same size", pair.clone(), vec!["new-0", "s-1"], false),
        ("replaced", pair, vec!["new-0", "s-1", "s-2"], true),
        ("a record dropped", text(&names), dropped, false),
    ] {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("agent-x.jsonl");
        std::fs::write(&path, &before).unwrap();
        let modified = path.metadata().unwrap().modified().unwrap();
        let path_text = path.to_str().unwrap().to_owned();
        let rows = read(path_text.clone()).unwrap();
        assert_eq!(rows.len(), before.matches('\n').count(), "{case}");

        let written = if renamed {
            dir.path().join("next")
        } else {
            path.clone()
        };
        std::fs::write(&written, text(&after)).unwrap();
        let file = std::fs::File::options().write(true).open(&written);
        let later = modified + std::time::Duration::from_secs(1);
        file.unwrap().set_modified(later).unwrap();
        if renamed {
            std::fs::rename(&written, &path).unwrap();
        }
        assert_eq!(ids(&read(path_text).unwrap()), after, "{case}");
    }
}
