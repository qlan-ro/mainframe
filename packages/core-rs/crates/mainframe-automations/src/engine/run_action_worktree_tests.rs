//! Which folder a `run_command` step set to run in the worktree uses.

use std::sync::Arc;

use crate::actions::{ActionRegistry, register_all_actions};
use crate::credentials::{FileCredentialStore, RefreshingCredentialStore};
use crate::domain::{RunActionStep, Step};
use crate::engine::run_action_verb::RunActionVerb;
use crate::engine::test_support::{
    ask_agent_step, definition, fake_clock, harness, manual, parallel_step, repeat_step, text,
    token_ref,
};
use crate::engine::{StepOutcome, VerbContext};
use crate::store::{AutomationCheckpoint, AutomationStore, StepKind, StepStatus, StepTransition};
use crate::testkit::{AnyFile, FixedProjects};
use crate::tokens::{NameMap, Scope};

fn worktree_command() -> RunActionStep {
    RunActionStep {
        id: "act".to_string(),
        keep_going: false,
        action_id: "run_command".to_string(),
        credential: None,
        params: [
            ("script".to_string(), vec![text("pwd -P")]),
            ("runIn".to_string(), vec![text("worktree")]),
        ]
        .into(),
        output_as: None,
        output_name: None,
    }
}

fn mark_ran(checkpoint: &mut AutomationCheckpoint, agent_refs: &[&str]) {
    for agent_ref in agent_refs {
        let step_id = agent_ref.split('#').next().unwrap();
        let done = StepTransition {
            status: StepStatus::Succeeded,
            outputs: None,
            error: None,
            wake_at: None,
        };
        checkpoint.set_step(agent_ref, step_id, StepKind::AskAgent, done);
        checkpoint.steps.get_mut(*agent_ref).unwrap().chat_id = Some(agent_ref.to_string());
    }
}

/// The folder a worktree command runs in as `step_ref`, once the agent steps in
/// `agent_refs` ran. Each worked in a worktree named after its ref, except `plain`.
async fn worktree_folder(
    steps: Vec<Step>,
    agent_refs: &'static [&'static str],
    step_ref: &str,
) -> Result<String, String> {
    let h = harness().await;
    let dir = tempfile::tempdir().unwrap();
    for agent_ref in agent_refs.iter().filter(|agent_ref| **agent_ref != "plain") {
        std::fs::create_dir(dir.path().join(agent_ref)).unwrap();
    }
    let run = h
        .store
        .create_run(&h.automation_id, definition(steps), manual(), None)
        .await
        .unwrap();
    h.store
        .patch_checkpoint(&run.id, move |cp| mark_ran(cp, agent_refs))
        .await
        .unwrap();
    let mut registry = ActionRegistry::new();
    register_all_actions(&mut registry).unwrap();
    let credentials = Arc::new(FileCredentialStore::load(dir.path().join("creds.json")).await);
    let verb = RunActionVerb::new(
        Arc::new(registry),
        Arc::new(RefreshingCredentialStore::new(credentials, fake_clock())),
        Arc::new(FixedProjects(dir.path().to_string_lossy().into_owned())),
        Arc::new(AnyFile),
        h.store.clone(),
        AutomationStore::new(h.db.clone()),
    );
    let ctx = VerbContext {
        run_id: &run.id,
        step_ref,
        scope: &Scope::root(fake_clock()),
        names: &NameMap::new(),
    };
    match verb.execute(&worktree_command(), ctx).await {
        StepOutcome::Completed { outputs } => {
            let cwd = outputs["output"].as_str().unwrap();
            Ok(cwd.rsplit('/').next().unwrap().to_string())
        }
        StepOutcome::Failed { error } => Err(error),
        StepOutcome::Wait { .. } => panic!("a command never waits"),
    }
}

#[tokio::test]
async fn run_in_worktree_is_where_the_nearest_earlier_agent_worked() {
    let agent = |id: &str| ask_agent_step(id, false);
    let command = || Step::RunAction(worktree_command());
    let repeat = |id: &str, steps| repeat_step(id, token_ref("list", "items", None), steps);

    let flat = vec![
        agent("a"),
        agent("b"),
        agent("plain"),
        command(),
        agent("z"),
    ];
    let folder = worktree_folder(flat, &["a", "b", "plain", "z"], "act").await;
    assert_eq!(folder.as_deref(), Ok("b"));

    let body = vec![agent("b"), repeat("inner", vec![command()])];
    let nested = vec![agent("a"), repeat("outer", body)];
    let folder = worktree_folder(nested, &["a", "b#0", "b#1"], "act#1#0").await;
    assert_eq!(folder.as_deref(), Ok("b#1"));

    let siblings = vec![parallel_step(
        "both",
        vec![vec![agent("a")], vec![command()]],
    )];
    let error = worktree_folder(siblings, &["a"], "act").await.unwrap_err();
    assert!(
        error.contains("no worktree is active for this run"),
        "{error}"
    );
}
