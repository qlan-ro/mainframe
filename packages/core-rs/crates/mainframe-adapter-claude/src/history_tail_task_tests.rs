use super::fixture::*;
use super::*;
use crate::history::parallel_fixture::SESSION;
use serde_json::json;

pub(super) fn task_transcript(create_in_window: bool) -> String {
    use crate::history::parallel_fixture::{assistant, tool_result};
    let mut build = Builder::default();
    build.turns(2).user("plan");
    let create = |build: &mut Builder| {
        build.n += 1;
        let line = assistant(
            build.n,
            "msg-mk",
            json!([{"type": "tool_use", "id": "mk", "name": "TaskCreate",
                "input": {"subject": "Write the plan"}}]),
            json!({}),
        );
        build.record(line, None);
        build.n += 1;
        let line = tool_result(build.n, "mk", json!({})).replace("output ", "Task #1 created ");
        build.record(line, None);
    };
    let update = |build: &mut Builder| {
        build.n += 1;
        let line = assistant(
            build.n,
            "msg-update",
            json!([{"type": "tool_use", "id": "upd", "name": "TaskUpdate",
                "input": {"taskId": "1", "status": "completed"}}]),
            json!({}),
        );
        build.record(line, None);
        build.result("upd");
    };
    create(&mut build);
    if create_in_window {
        update(&mut build);
        build.reply("planned").turns(3);
    } else {
        build.reply("planned").turns(3).user("later");
        update(&mut build);
        build.reply("done");
    }
    build.text()
}

#[tokio::test]
async fn a_task_update_whose_creation_is_in_the_window_matches_the_full_read() {
    let text = task_transcript(true);
    for read in READS {
        parity(&text, 5, read)
            .await
            .expect("the task is created in the window");
    }
}

#[tokio::test]
async fn a_task_update_whose_creation_is_before_the_cut_reads_the_whole_file() {
    let file = write(&task_transcript(false));
    // One turn holds only the update; the subject lives on the earlier call.
    let found = read_tail(
        &file.path,
        SESSION,
        &HashSet::new(),
        1,
        small(300),
        &mut Held::default(),
        &SkillLookup::default(),
    )
    .unwrap();
    assert!(found.is_none());
}

/// A background command launched in its own turn, `between` plain turns, then
/// the notification that it finished, naming only its task id, and the reply
/// it wakes.
fn background_transcript(between: usize) -> String {
    use crate::history::parallel_fixture::{assistant, tool_result, user_text};
    let mut build = Builder::default();
    build.turns(2).user("build it");
    build.n += 1;
    let line = assistant(
        build.n,
        "msg-bg",
        json!([{"type": "tool_use", "id": "bg_call", "name": "Bash",
            "input": {"command": "make", "description": "Build the app",
                "run_in_background": true}}]),
        json!({}),
    );
    build.record(line, None);
    build.n += 1;
    let line = tool_result(build.n, "bg_call", json!({})).replace(
        &format!("output {}", build.n),
        "Command running in background with ID: bg1. Output is being written to: /tmp/bg1.output",
    );
    build.record(line, None);
    build.reply("started").turns(between);
    build.n += 1;
    let body = "<task-notification><task-id>bg1</task-id><status>completed</status>\
        <summary>Build finished</summary></task-notification>";
    let line = user_text(build.n, body, json!({"isMeta": true}));
    build.record(line, Some(format!("hidden-{}", build.n)));
    build.reply("built");
    build.text()
}

#[tokio::test]
async fn a_notification_whose_launch_is_before_the_cut_reads_the_whole_file() {
    let file = write(&background_transcript(3));
    // The newest turn holds the wake; the launch that names its task is older.
    let found = read_tail(
        &file.path,
        SESSION,
        &HashSet::new(),
        1,
        small(300),
        &mut Held::default(),
        &SkillLookup::default(),
    )
    .unwrap();
    assert!(found.is_none(), "the end would lose its launch");
}

#[tokio::test]
async fn a_notification_whose_launch_is_in_the_window_matches_the_full_read() {
    use mainframe_types::transcript_presentation::ENDED_TASKS_KEY;
    let text = background_transcript(0);
    for read in READS {
        let tail = parity(&text, 1, read)
            .await
            .expect("the launch is in the window");
        let ended = tail
            .iter()
            .find_map(|message| message.metadata.as_ref()?.get(ENDED_TASKS_KEY));
        assert_eq!(
            ended.and_then(|ended| ended[0]["kind"].as_str()),
            Some("command")
        );
    }
}
