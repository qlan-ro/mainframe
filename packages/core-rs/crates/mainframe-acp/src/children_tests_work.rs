use mainframe_types::acp::tool_call::ToolCallStatus;
use mainframe_types::acp::update::{ReplayComplete, SessionUpdate, StopReason};
use mainframe_types::background_task::BackgroundTaskStatus;
use serde_json::json;

use super::test_support::*;
use super::tests_work_support::*;
use super::*;

#[test]
fn work_is_announced_before_a_snapshot_lists_it_and_outlives_the_turn() {
    let mut projection = reporting();
    let mut out = projection.project(root_state(running()));
    out.extend(projection.on_work(WorkFact::Running(shell("t1", "c1"))));
    out.extend(projection.project(root_state(idle(StopReason::EndTurn))));
    assert_eq!(
        tags(&out),
        [
            "chat-1 state_update:running",
            "chat-1 terminal_update",
            "chat-1 state_update:running",
            "chat-1 state_update:idle",
        ]
    );
    assert_eq!(background(&out[0]), Some(json!([])));
    let announced = wire(&out[1]);
    assert_eq!(announced["terminalId"], "t1");
    assert_eq!(announced["command"], "npm run dev");
    assert_eq!(announced["capabilities"], json!({ "cancel": {} }));
    assert_eq!(background(&out[2]), Some(json!([terminal("t1")])));
    assert_eq!(
        background(&out[3]),
        Some(json!([terminal("t1")])),
        "the turn ended while the shell runs on"
    );
}

#[test]
fn stopping_one_task_finalizes_it_and_keeps_the_rest_listed() {
    let mut projection = reporting();
    projection.project(root_state(running()));
    projection.on_work(WorkFact::Running(shell("t1", "c1")));
    projection.on_work(WorkFact::Running(shell("t2", "c2")));
    let stopped = ended(shell("t1", "c1"), BackgroundTaskStatus::Stopped);
    let out = projection.on_work(WorkFact::Ended(stopped));
    assert_eq!(
        tags(&out),
        ["chat-1 terminal_update", "chat-1 state_update:running"]
    );
    let exit = wire(&out[0]);
    assert_eq!(
        exit["exitStatus"]["_meta"]["_mainframe.dev"]["status"],
        "stopped"
    );
    assert!(
        exit["exitStatus"].get("exitCode").is_none(),
        "never reported"
    );
    assert_eq!(exit["capabilities"], json!(null), "no stop after the exit");
    assert_eq!(background(&out[1]), Some(json!([terminal("t2")])));
}

#[test]
fn a_late_end_is_finalized_before_the_quiet_idle_repeats() {
    let mut projection = reporting();
    projection.project(root_state(running()));
    projection.on_work(WorkFact::Running(shell("t1", "c1")));
    projection.project(root_state(idle(StopReason::EndTurn)));
    let done = ended(shell("t1", "c1"), BackgroundTaskStatus::Completed);
    let out = projection.on_work(WorkFact::Ended(done));
    assert_eq!(
        tags(&out),
        ["chat-1 terminal_update", "chat-1 state_update:idle"]
    );
    assert_eq!(state_of(&out[1])["stopReason"], "end_turn", "a repeat");
    assert_eq!(background(&out[1]), Some(json!([])));
}

#[test]
fn an_unreported_list_is_omitted_and_an_empty_one_is_sent() {
    let mut silent = ChildProjection::new(ROOT);
    assert!(
        silent
            .on_work(WorkFact::Running(shell("t1", "c1")))
            .is_empty()
    );
    let out = silent.project(root_state(idle(StopReason::EndTurn)));
    assert_eq!(background(&out[0]), None);
    let out = reporting().project(root_state(idle(StopReason::EndTurn)));
    assert_eq!(background(&out[0]), Some(json!([])));
}

#[test]
fn lost_work_gets_no_outcome_and_lists_stay_unreported_until_the_root_runs() {
    let mut projection = reporting();
    projection.project(root_state(running()));
    projection.on_work(WorkFact::Running(shell("t1", "c1")));
    let out = projection.on_work(WorkFact::Lost(shell("t1", "c1")));
    assert_eq!(
        tags(&out),
        ["chat-1 terminal_update", "chat-1 state_update:running"]
    );
    assert!(wire(&out[0]).get("exitStatus").is_none(), "no invented end");
    assert_eq!(wire(&out[0])["capabilities"], json!(null));
    assert_eq!(background(&out[1]), None);
    let out = projection.project(root_state(idle(StopReason::EndTurn)));
    assert_eq!(background(&out[0]), None);
    let out = projection.project(root_state(running()));
    assert_eq!(background(&out[0]), Some(json!([])));
}

#[test]
fn output_appends_what_the_client_lacks_and_replaces_after_a_gap() {
    let mut projection = reporting();
    projection.project(root_state(running()));
    projection.on_work(WorkFact::Running(shell("t1", "c1")));
    let mut out = Vec::new();
    for (offset, data) in [(0, "hello "), (3, "lo world"), (0, "hel"), (40, "tail")] {
        out.extend(projection.on_work(WorkFact::Output {
            task_id: "t1".into(),
            offset,
            data: data.as_bytes().to_vec(),
        }));
    }
    let shown: Vec<_> = out.iter().map(wire).collect();
    assert_eq!(shown.len(), 3, "the stale bytes are dropped");
    assert_eq!(shown[0]["sessionUpdate"], "terminal_output_chunk");
    assert_eq!(shown[0]["data"], "aGVsbG8g");
    assert_eq!(shown[1]["data"], "d29ybGQ=", "only the bytes it lacked");
    assert_eq!(shown[2]["sessionUpdate"], "terminal_update");
    assert_eq!(shown[2]["output"]["data"], "dGFpbA==", "a gap replaces");
}

#[test]
fn a_background_shell_launch_points_at_its_terminal() {
    let mut projection = reporting();
    projection.project(root_state(running()));
    projection.project(shell_launch("c1"));
    let out = projection.on_work(WorkFact::Running(shell("t1", "c1")));
    assert_eq!(
        tags(&out),
        [
            "chat-1 terminal_update",
            "chat-1 tool_call_content_chunk",
            "chat-1 state_update:running",
        ]
    );
    assert_eq!(wire(&out[1])["toolCallId"], "tool:c1");
    assert_eq!(wire(&out[1])["content"], terminal("t1"));
    let returned = status("c1", ToolCallStatus::Completed, Some("running as t1"));
    let out = projection.project(returned);
    assert_eq!(
        wire(&out[0])["content"][1],
        terminal("t1"),
        "a later content replacement keeps the reference"
    );
    assert_eq!(
        projection.cancel_target(ROOT, CancelTarget::Terminal("t1")),
        Some("t1".to_string())
    );
    assert_eq!(
        projection.cancel_target(CHILD, CancelTarget::Terminal("t1")),
        None
    );
}

#[test]
fn a_recovered_task_offers_no_stop() {
    let mut projection = reporting();
    projection.project(root_state(running()));
    let mut recovered = shell("t1", "c1");
    recovered.recovered = Some(true);
    let out = projection.on_work(WorkFact::Running(recovered));
    assert!(wire(&out[0]).get("capabilities").is_none());
    assert_eq!(
        projection.cancel_target(ROOT, CancelTarget::Terminal("t1")),
        None
    );
}

#[test]
fn a_resume_announces_running_work_after_the_replay_and_before_the_current_state() {
    let mut projection = reporting();
    projection.reset(&[]);
    projection.seed_work(WorkSeed {
        tasks: vec![SeededTask {
            task: shell("t1", "c1"),
            offset: 4,
            output: b"abc".to_vec(),
        }],
        lost: false,
    });
    projection.begin_replay();
    let mut out = projection.finish_replay();
    out.extend(projection.project(SessionUpdate::ReplayComplete(ReplayComplete::default())));
    out.extend(projection.project(root_state(idle(StopReason::EndTurn))));
    assert_eq!(
        tags(&out),
        [
            "chat-1 replay_complete",
            "chat-1 terminal_update",
            "chat-1 state_update:idle",
        ]
    );
    assert_eq!(wire(&out[1])["output"]["data"], "YWJj");
    assert_eq!(background(&out[2]), Some(json!([terminal("t1")])));
    let caught_up = projection.on_work(WorkFact::Output {
        task_id: "t1".into(),
        offset: 4,
        data: b"abcd".to_vec(),
    });
    assert_eq!(
        wire(&caught_up[0])["data"],
        "ZA==",
        "the seed covered the rest"
    );
}
