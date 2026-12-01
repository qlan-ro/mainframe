//! `ctx.github` never panics and never reaches the network: without the
//! `http:outbound` capability, or without a wired dependency (the automations
//! engine failed to start), every call fails loudly with a readable reason.

use std::path::PathBuf;
use std::sync::Arc;

use mainframe_types::chat::Chat;
use mainframe_types::plugin::{PluginCapability, PluginManifest};

use super::context::{EmitSink, PluginContextDeps, PluginHostDb, build_plugin_context};
use super::github_port::{GitHubIssues, RepoRef};

#[derive(Default)]
struct NullHostDb;
impl PluginHostDb for NullHostDb {
    fn chats_list(&self, _p: &str) -> Result<Vec<Chat>, crate::PluginError> {
        Ok(Vec::new())
    }
    fn chats_get(&self, _id: &str) -> Result<Option<Chat>, crate::PluginError> {
        Ok(None)
    }
    fn chats_create(
        &self,
        p: &str,
        a: &str,
        _m: Option<&str>,
        _mode: Option<&str>,
    ) -> Result<Chat, crate::PluginError> {
        Ok({
            serde_json::from_value(serde_json::json!({
                "id": "chat-1", "adapterId": a, "projectId": p, "status": "active",
                "createdAt": "2026-01-01T00:00:00.000Z", "updatedAt": "2026-01-01T00:00:00.000Z",
                "totalCost": 0.0, "totalTokensInput": 0, "totalTokensOutput": 0,
                "lastContextTokensInput": 0,
            }))
            .unwrap()
        })
    }
    fn settings(&self) -> &dyn mainframe_types::settings_kv::SettingsKv {
        static EMPTY: std::sync::LazyLock<mainframe_types::settings_kv::MemorySettings> =
            std::sync::LazyLock::new(Default::default);
        &*EMPTY
    }
}

/// A `GitHubIssues` that never gets called — used to prove the capability
/// gate wins even when a dependency is wired.
struct UnusedGitHub;
impl GitHubIssues for UnusedGitHub {
    fn list_open_issues(
        &self,
        _repo: &RepoRef,
        _credential_label: &str,
    ) -> super::BoxFuture<
        '_,
        Result<Vec<super::github_port::IssueSnapshot>, super::github_port::GitHubPortError>,
    > {
        Box::pin(async { panic!("must not be called without the capability") })
    }
    fn get_issue(
        &self,
        _repo: &RepoRef,
        _number: u64,
        _credential_label: &str,
    ) -> super::BoxFuture<
        '_,
        Result<super::github_port::IssueSnapshot, super::github_port::GitHubPortError>,
    > {
        Box::pin(async { panic!("must not be called without the capability") })
    }
    fn issue_field_times(
        &self,
        _repo: &RepoRef,
        _number: u64,
        _credential_label: &str,
    ) -> super::BoxFuture<
        '_,
        Result<super::github_port::IssueFieldTimes, super::github_port::GitHubPortError>,
    > {
        Box::pin(async { panic!("must not be called without the capability") })
    }
    fn create_issue(
        &self,
        _repo: &RepoRef,
        _input: super::github_port::CreateIssue,
        _credential_label: &str,
    ) -> super::BoxFuture<
        '_,
        Result<super::github_port::IssueSnapshot, super::github_port::GitHubPortError>,
    > {
        Box::pin(async { panic!("must not be called without the capability") })
    }
    fn update_issue(
        &self,
        _repo: &RepoRef,
        _number: u64,
        _patch: super::github_port::IssuePatch,
        _credential_label: &str,
    ) -> super::BoxFuture<
        '_,
        Result<super::github_port::IssueSnapshot, super::github_port::GitHubPortError>,
    > {
        Box::pin(async { panic!("must not be called without the capability") })
    }
}

fn manifest(caps: Vec<PluginCapability>) -> PluginManifest {
    PluginManifest {
        id: "todos".into(),
        name: "todos".into(),
        version: "1.0.0".into(),
        description: None,
        author: None,
        license: None,
        capabilities: caps,
        ui: None,
        adapter: None,
        commands: None,
    }
}

fn deps(caps: Vec<PluginCapability>, github: Option<Arc<dyn GitHubIssues>>) -> PluginContextDeps {
    let emit: EmitSink = Arc::new(|_| {});
    PluginContextDeps {
        manifest: manifest(caps),
        plugin_dir: PathBuf::new(),
        host_db: Arc::new(NullHostDb),
        emit,
        github,
        project_documents: Arc::new(crate::project_docs::ProjectDocuments::new(PathBuf::new())),
    }
}

fn repo() -> RepoRef {
    RepoRef {
        owner: "qlan".to_string(),
        repo: "mainframe".to_string(),
    }
}

#[tokio::test]
async fn missing_capability_fails_with_the_capability_required_text() {
    let ctx = build_plugin_context(deps(vec![], Some(Arc::new(UnusedGitHub)))).unwrap();
    let err = ctx
        .github
        .get_issue(&repo(), 1, "github")
        .await
        .unwrap_err();
    assert_eq!(
        err.to_string(),
        "Plugin capability 'http:outbound' is required but not declared in manifest"
    );
}

#[tokio::test]
async fn missing_dependency_fails_with_the_engine_unavailable_text() {
    let ctx = build_plugin_context(deps(vec![PluginCapability::HttpOutbound], None)).unwrap();
    let err = ctx
        .github
        .get_issue(&repo(), 1, "github")
        .await
        .unwrap_err();
    assert_eq!(
        err.to_string(),
        "GitHub sync is unavailable: the automations engine did not start, so no credential store is available."
    );
}
