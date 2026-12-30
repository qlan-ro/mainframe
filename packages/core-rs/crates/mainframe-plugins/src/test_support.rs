//! The harness the plugin tests share: the activated todos plugin on a temp
//! dir, driven through its own router, with a fake host database, a fake
//! GitHub and raw SQL access to `mainframe.db`.

use std::sync::{Arc, Mutex};

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::handler::Handler as _;
use axum::http::{Request, StatusCode};
use axum::routing::any_service;
use mainframe_adapter_api::BoxFuture;
use mainframe_types::chat::{Chat, NewChat};
use mainframe_types::plugin::{PluginCapability, PluginManifest};
use mainframe_types::settings_kv::{MemorySettings, SettingsKv};
use serde_json::{Value, json};
use tempfile::TempDir;

use crate::context::{
    EmitSink, PluginContext, PluginContextDeps, PluginHostDb, build_plugin_context,
};
use crate::todos_github::fake_github::{CREDENTIAL, FakeGitHub, OWNER, REPO, issue_url};
use crate::{PluginError, todos};

#[derive(Default)]
pub(crate) struct FakeHostDb {
    /// Every created chat, and whether it starts in plan mode.
    pub(crate) created: Mutex<Vec<(NewChat, bool)>>,
    pub(crate) settings: MemorySettings,
}

impl PluginHostDb for FakeHostDb {
    fn database_path(
        &self,
        plugin_dir: &std::path::Path,
    ) -> Result<std::path::PathBuf, PluginError> {
        let path = plugin_dir.join("mainframe.db");
        mainframe_db::DatabaseManager::open(&path)?;
        Ok(path)
    }
    fn default_adapter(&self) -> BoxFuture<'_, Result<String, PluginError>> {
        Box::pin(async move {
            let configured = self.settings.get("general", "defaultAdapterId").await;
            Ok(configured.unwrap().unwrap_or_else(|| "claude".to_string()))
        })
    }
    fn create_chat(
        &self,
        new_chat: NewChat,
        plan_mode: bool,
    ) -> BoxFuture<'_, Result<(Chat, bool), PluginError>> {
        let chat = serde_json::from_value(json!({
            "id": "chat-1", "adapterId": new_chat.adapter_id, "projectId": new_chat.project_id,
            "status": "active", "createdAt": "2026-01-01T00:00:00.000Z",
            "updatedAt": "2026-01-01T00:00:00.000Z", "totalCost": 0.0, "totalTokensInput": 0,
            "totalTokensOutput": 0, "lastContextTokensInput": 0,
        }))
        .unwrap();
        self.created.lock().unwrap().push((new_chat, plan_mode));
        Box::pin(async move { Ok((chat, true)) })
    }
    fn settings(&self) -> &dyn SettingsKv {
        &self.settings
    }
}

pub(crate) fn manifest(id: &str, capabilities: &[PluginCapability]) -> PluginManifest {
    PluginManifest {
        id: id.into(),
        name: id.into(),
        version: "1.0.0".into(),
        description: None,
        author: None,
        license: None,
        capabilities: capabilities.to_vec(),
        ui: None,
        adapter: None,
        commands: None,
    }
}

/// Every emitted daemon event in its wire form.
pub(crate) type Events = Arc<Mutex<Vec<Value>>>;

pub(crate) fn event_sink() -> (Events, EmitSink) {
    let events = Events::default();
    let sink = Arc::clone(&events);
    let emit = move |event| {
        sink.lock()
            .unwrap()
            .push(serde_json::to_value(event).unwrap());
    };
    (events, Arc::new(emit))
}

/// Answers `"METHOD /path"` in process.
pub(crate) async fn call(router: &Router, request: &str, body: Value) -> (StatusCode, Value) {
    let (method, uri) = request.split_once(' ').unwrap();
    let request = Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let response = any_service(router.clone()).call(request, ()).await;
    let status = response.status();
    let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
    (status, serde_json::from_slice(&bytes).unwrap_or_default())
}

pub(crate) struct Harness {
    pub(crate) dir: Arc<TempDir>,
    pub(crate) ctx: Arc<PluginContext>,
    pub(crate) host: Arc<FakeHostDb>,
    pub(crate) github: Arc<FakeGitHub>,
    pub(crate) events: Events,
    /// Unique per harness: the one-run-per-project guard is process-wide.
    pub(crate) project: String,
    router: Router,
}

impl Harness {
    pub(crate) async fn new() -> Self {
        use PluginCapability::{ChatCreate, HttpOutbound, Storage, UiPanels};
        let dir = Arc::new(tempfile::tempdir().unwrap());
        let capabilities = [Storage, ChatCreate, UiPanels, HttpOutbound];
        Self::open(dir, &capabilities).await.unwrap()
    }

    /// Activates the plugin on an existing `dir`.
    pub(crate) async fn open(
        dir: Arc<TempDir>,
        capabilities: &[PluginCapability],
    ) -> Result<Self, PluginError> {
        let host = Arc::new(FakeHostDb::default());
        let github = Arc::new(FakeGitHub::default());
        let (events, emit) = event_sink();
        let ctx = build_plugin_context(PluginContextDeps {
            manifest: manifest("todos", capabilities),
            plugin_dir: dir.path().to_path_buf(),
            host_db: Arc::clone(&host) as Arc<dyn PluginHostDb>,
            emit,
            github: Some(Arc::clone(&github) as _),
        })?;
        let router = todos::activate(Arc::clone(&ctx)).await?;
        Ok(Self {
            dir,
            ctx,
            host,
            github,
            events,
            project: nanoid::nanoid!(),
            router,
        })
    }

    pub(crate) async fn call(&self, request: &str, body: Value) -> (StatusCode, Value) {
        call(&self.router, request, body).await
    }

    /// The project-scoped GET `path`, which must succeed.
    pub(crate) async fn get(&self, path: &str) -> Value {
        let request = format!("GET {path}?projectId={}", self.project);
        let (status, body) = self.call(&request, Value::Null).await;
        assert_eq!(status, StatusCode::OK, "{request}: {body}");
        body
    }

    /// Creates a todo in the harness project from `fields` and returns it.
    pub(crate) async fn create_todo(&self, mut fields: Value) -> Value {
        fields["projectId"] = json!(self.project);
        let (status, mut body) = self.call("POST /todos", fields).await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
        body["todo"].take()
    }

    /// Links the project to the fake GitHub's repository.
    pub(crate) async fn link(&self) {
        let body = json!({
            "projectId": self.project, "owner": OWNER, "repo": REPO,
            "remoteName": "origin", "credentialLabel": CREDENTIAL,
        });
        let (status, body) = self.call("PUT /github/link", body).await;
        assert_eq!(status, StatusCode::OK, "{body}");
    }

    pub(crate) async fn unlink(&self) {
        let request = format!("DELETE /github/link?projectId={}", self.project);
        let (status, body) = self.call(&request, Value::Null).await;
        assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    }

    /// Adds todo `t<number>` holding `local`, paired with an issue that still
    /// holds the last synced `base`. The todo's own `updated_at` is far in the
    /// future, so a sync that took it for the local edit time would show.
    pub(crate) async fn add_pair(&self, number: u64, base: &Value, local: &Value) {
        self.github.put_issue(number, base);
        let number = number.to_string();
        let row = |fields: &Value| {
            let [title, body, state] =
                ["title", "body", "state"].map(|key| fields[key].as_str().unwrap().to_string());
            [title, body, state, fields["labels"].to_string()]
        };
        let [title, body, status, labels] = &row(local);
        self.sql(
            "INSERT INTO todos (id, number, project_id, title, body, status, labels, created_at, updated_at)
             VALUES ('t' || ?1, ?1, ?2, ?3, ?4, ?5, ?6, '2026-01-01T00:00:00Z', '2099-01-01T00:00:00Z')",
            &[&number, &self.project, title, body, status, labels],
        )
        .await;
        let [title, body, state, labels] = &row(base);
        self.sql(
            "INSERT INTO github_pairs (todo_id, issue_number, project_id, base_title, base_body, base_state,
               base_labels, owner, repo, issue_url, base_at, created_at)
             VALUES ('t' || ?1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
            &[&number, &self.project, title, body, state, labels, OWNER, REPO, &issue_url(&number)],
        )
        .await;
    }

    /// Syncs the project and returns the run summary.
    pub(crate) async fn sync(&self) -> Value {
        let body = json!({ "projectId": self.project });
        let (status, mut body) = self.call("POST /github/sync", body).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        body["run"].take()
    }

    /// Runs one statement on `mainframe.db`. A query selects one JSON text column,
    /// which comes back parsed.
    pub(crate) async fn sql(&self, sql: &str, params: &[&str]) -> Vec<Value> {
        let sql = sql.to_string();
        let params: Vec<String> = params.iter().map(|p| (*p).to_string()).collect();
        let run = move |db: &rusqlite::Connection| {
            let mut statement = db.prepare(&sql)?;
            let mut rows = statement.query(rusqlite::params_from_iter(params))?;
            let mut out = Vec::new();
            while let Some(row) = rows.next()? {
                out.push(serde_json::from_str(&row.get::<_, String>(0)?)?);
            }
            Ok(out)
        };
        self.ctx.db().unwrap().call(run).await.unwrap()
    }
}
