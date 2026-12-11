//! The skill and agent catalogs over the mounted app.

use std::sync::Arc;

use mainframe_adapter_mock::MockCliAdapter;
use serde_json::json;

use crate::ctx::AppCtx;
use crate::routes::route_test_support::RouteClient;

fn register_codex(ctx: &AppCtx) {
    let codex = mainframe_adapter_codex::CodexAdapter::new(
        ctx.core.background_tasks.clone(),
        ctx.core.resolved_path.clone(),
    );
    ctx.core.adapter_registry.register(Arc::new(codex));
}

#[tokio::test]
async fn catalogs_without_write_support_refuse_every_mutation() {
    let ctx = AppCtx::test_ctx();
    register_codex(&ctx);
    let mock = Arc::new(MockCliAdapter::default());
    ctx.core.adapter_registry.register(mock);
    let client = RouteClient::start(ctx).await;

    for kind in ["skills", "agents"] {
        let error = format!("Adapter not found or does not support {kind}");
        for id in ["codex", "mock-cli", "unregistered"] {
            let catalog = format!("/api/adapters/{id}/{kind}");
            let cases = format!(
                "POST {catalog} | {{}} | {error}
                PUT {catalog}/entry | {{}} | {error}
                DELETE {catalog}/entry?projectPath=/tmp | | {error}"
            );
            client.assert_refused(404, &cases).await;
        }
    }
    let codex_agents = "GET /api/adapters/codex/agents?projectPath=/tmp | \
        | Adapter not found or does not support agents";
    client.assert_refused(404, codex_agents).await;
}

#[tokio::test]
async fn project_entries_are_listed_by_capability_for_an_unfamiliar_adapter_id() {
    let project = tempfile::tempdir().unwrap();
    let claude = project.path().join(".claude");
    std::fs::create_dir_all(claude.join("agents")).unwrap();
    std::fs::create_dir_all(claude.join("skills/review")).unwrap();
    std::fs::write(claude.join("agents/planner.md"), "# Plans changes\nBody\n").unwrap();
    let skill = "---\nname: Review carefully\n---\nBody\n";
    std::fs::write(claude.join("skills/review/SKILL.md"), skill).unwrap();
    let ctx = AppCtx::test_ctx();
    let adapter = MockCliAdapter::default().with_identity("third-provider", "Third");
    ctx.core.adapter_registry.register(Arc::new(adapter));
    let client = RouteClient::start(ctx).await;

    for (kind, id) in [
        ("agents", "third-provider:project:agent:planner"),
        ("skills", "third-provider:project:review"),
    ] {
        let path = project.path().display();
        let route = format!("GET /api/adapters/third-provider/{kind}?projectPath={path}");
        assert_eq!(client.data(&route, "").await[0]["id"], id, "{kind}");
    }
}

#[cfg(unix)]
#[tokio::test]
async fn codex_skills_come_from_the_enabled_entries_of_the_cli_catalog() {
    let bin = tempfile::tempdir().unwrap();
    mainframe_runtime::test_support::write_shell_script(&bin.path().join("codex"), r#"#!/bin/sh
while IFS= read -r line; do
case "$line" in
  *'"method":"initialize"'*) printf '%s\n' '{"id":1,"result":{}}' ;;
  *'"method":"skills/list"'*) printf '%s\n' '{"id":2,"result":{"data":[{"cwd":"/tmp","skills":[{"name":"review","description":"Review code","path":"/tmp/review/SKILL.md","scope":"repo","enabled":true},{"name":"disabled","description":"Hidden","path":"/tmp/hidden/SKILL.md","scope":"user","enabled":false}],"errors":[]}]}}' ;;
esac
done
"#).unwrap();
    let mut ctx = AppCtx::test_ctx();
    Arc::get_mut(&mut ctx).unwrap().core.resolved_path =
        mainframe_runtime::ResolvedPath::from_value(bin.path().to_str().unwrap());
    register_codex(&ctx);
    let client = RouteClient::start(ctx).await;

    let route = "GET /api/adapters/codex/skills?projectPath=/tmp";
    let skills = client.data(route, "").await;
    assert_eq!(skills.as_array().unwrap().len(), 1, "{skills}");
    let listed = ["name", "adapterId", "scope"].map(|field| &skills[0][field]);
    assert_eq!(
        listed,
        [&json!("review"), &json!("codex"), &json!("project")]
    );
}
