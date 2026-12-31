//! What a block inside another block's pass can read.

use serde_json::json;

use crate::domain::LoopMode;

use super::blocks_condition_tests::run;
use super::test_support::{
    concurrent_repeat_step, cond_is, loop_step, notify_step, parallel_step, repeat_step,
    retry_step, text, token, token_ref,
};

#[tokio::test]
async fn a_nested_block_reads_what_the_pass_around_it_already_produced() {
    let people = || token_ref("trigger", "people", None);
    let read = || {
        let message = vec![text("saw "), token("probe", "state", None)];
        vec![notify_step("read", message)]
    };
    let open = vec![cond_is("read", "state", "open")];
    for (name, nested) in [
        ("retry", retry_step("in", 2, read())),
        ("loop", loop_step("in", LoopMode::Until, open, 3, read())),
        ("parallel", parallel_step("in", vec![read()])),
        ("repeat", repeat_step("in", people(), read())),
        (
            "side by side",
            concurrent_repeat_step("in", people(), 2, read()),
        ),
    ] {
        let body = vec![notify_step("probe", vec![text("check")]), nested];
        let steps = vec![repeat_step("each", people(), body)];
        let payload = json!({"people": ["ana"]});
        let (_, calls) = run(steps, payload, &["seen", "open"]).await;
        assert_eq!(calls, ["probe#0 check", "read#0#0 saw seen"], "{name}");
    }
}
