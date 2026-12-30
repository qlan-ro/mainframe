//! Which folder an automation's steps work in, over the real project registry.

use std::path::Path;

use serde_json::{Value, json};

use super::run_until;
use crate::routes::automations_test_support::{AutomationsHarness, automations_ctx, notify_body};

/// Runs one step in an automation of `project`, or of none, and returns its run view.
async fn run_step(
    h: &AutomationsHarness,
    project: Option<&str>,
    (action, params): (&str, Value),
    status: &str,
) -> String {
    let mut body = notify_body(action, json!([]));
    if let Some(project) = project {
        body["scope"] = json!("project");
        body["projectId"] = json!(project);
    }
    body["definition"]["steps"] = json!([
        { "id": "s1", "kind": "run_action", "actionId": action, "params": params }
    ]);
    let id = h.create(body).await;
    let run = run_until(h, &id, status).await;
    let view = format!("GET /api/automation-runs/{run}");
    h.client.data(&view, "").await.to_string()
}

/// A folder with a README, linked as a project; its id.
async fn link(h: &AutomationsHarness, folder: &Path) -> String {
    std::fs::create_dir(folder).unwrap();
    std::fs::write(folder.join("README.md"), "read me").unwrap();
    let path = folder.to_str().unwrap().to_string();
    let db = &h.client.ctx.core.db;
    let created = db.call(move |d| d.projects.create(&path, None)).await;
    created.unwrap().id
}

fn files_in(folder: &Path) -> usize {
    std::fs::read_dir(folder).unwrap().count()
}

#[tokio::test]
async fn an_automation_without_a_project_never_borrows_a_folder() {
    let h = automations_ctx().await;
    let dir = tempfile::tempdir().unwrap();
    let absolute = dir.path().join("absolute.md");
    let write = json!({ "path": [absolute], "content": ["x"] });
    // Before any project exists: this step needs no folder.
    run_step(&h, None, ("files.write", write), "succeeded").await;
    assert_eq!(std::fs::read_to_string(&absolute).unwrap(), "x");

    let project = dir.path().join("project");
    link(&h, &project).await;
    let command = |more: Value| {
        let mut params = json!({ "script": ["touch ran-here"] });
        params
            .as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        ("run_command", params)
    };
    let borrowed = "652-borrowed/log.md";
    for (step, reason) in [
        (
            command(json!({ "runIn": ["project root"] })),
            "needs a project",
        ),
        (
            command(json!({ "runIn": ["custom"], "customPath": ["."] })),
            "needs a project",
        ),
        (
            ("files.read", json!({ "path": ["README.md"] })),
            "has no project",
        ),
        (
            (
                "files.write",
                json!({ "path": [borrowed], "content": ["x"] }),
            ),
            "has no project",
        ),
        (
            (
                "files.append",
                json!({ "path": [borrowed], "content": ["x"] }),
            ),
            "has no project",
        ),
    ] {
        let case = format!("{step:?}");
        let view = run_step(&h, None, step, "failed").await;
        assert!(view.contains(reason), "{case}: {view}");
        assert_eq!(files_in(&project), 1, "{case} left something behind");
    }
    assert!(!Path::new(borrowed).exists());
}

#[tokio::test]
async fn a_step_works_in_its_automations_project_and_not_in_a_newer_one() {
    let h = automations_ctx().await;
    let dir = tempfile::tempdir().unwrap();
    let (own, newer) = (dir.path().join("own"), dir.path().join("newer"));
    let id = link(&h, &own).await;
    link(&h, &newer).await;
    let log = "notes/log.md";
    for step in [
        ("files.write", json!({ "path": [log], "content": ["one "] })),
        ("files.append", json!({ "path": [log], "content": ["two"] })),
        (
            "run_command",
            json!({ "script": ["touch ran-here"], "runIn": ["project root"] }),
        ),
    ] {
        run_step(&h, Some(&id), step, "succeeded").await;
    }
    let read = ("files.read", json!({ "path": ["README.md"] }));
    let view = run_step(&h, Some(&id), read, "succeeded").await;
    assert!(view.contains("read me"), "{view}");
    assert_eq!(std::fs::read_to_string(own.join(log)).unwrap(), "one two");
    assert!(own.join("ran-here").exists());
    assert_eq!(files_in(&newer), 1);
}
