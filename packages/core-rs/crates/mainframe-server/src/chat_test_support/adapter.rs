//! The stub's `Adapter` half: it registers, reports itself installed, and
//! hands out `StubSession`s.

use std::collections::HashSet;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use mainframe_types::display::ToolCategories;

use super::*;

impl Adapter for StubAdapter {
    fn config_conflicts(&self) -> BoxFuture<'_, Vec<String>> {
        Box::pin(async { self.conflicts.clone() })
    }

    fn read_tool_result(&self, path: String, tool_id: String) -> BoxFuture<'_, Option<String>> {
        Box::pin(async move {
            match &self.tool_reader {
                Some(reader) => reader.read_tool_result(path, tool_id).await,
                None => None,
            }
        })
    }

    fn id(&self) -> &str {
        &self.id
    }
    fn name(&self) -> &str {
        &self.id
    }
    fn locate_transcript(
        &self,
        _session_id: String,
        _project_path: String,
        _session_file_path: Option<String>,
        _codex_home: Option<std::path::PathBuf>,
    ) -> BoxFuture<'_, Result<Option<TranscriptLocation>, AdapterError>> {
        let location = self.transcript_location.clone();
        Box::pin(async move { Ok(location) })
    }
    fn skills(&self) -> Option<Arc<dyn mainframe_adapter_api::SkillsProvider>> {
        self.skills
            .clone()
            .map(|s| s as Arc<dyn mainframe_adapter_api::SkillsProvider>)
    }
    fn capabilities(&self) -> AdapterCapabilities {
        AdapterCapabilities {
            plan_mode: false,
            no_persistence: self.no_persistence,
            fork: self.fork,
            ..AdapterCapabilities::default()
        }
    }
    fn is_installed(&self) -> BoxFuture<'_, Result<bool, AdapterError>> {
        Box::pin(async { Ok(true) })
    }
    fn get_version(&self) -> BoxFuture<'_, Result<Option<String>, AdapterError>> {
        Box::pin(async { Ok(None) })
    }
    fn catalog(&self) -> Vec<AdapterModel> {
        Vec::new()
    }
    fn create_session(&self, options: SessionOptions) -> Arc<dyn AdapterSession> {
        self.codex_homes.lock().unwrap().insert(
            options.mainframe_chat_id.clone(),
            options.codex_home.clone(),
        );
        let id = options.chat_id.clone().unwrap_or_else(|| {
            let n = NEXT_SESSION_ID.fetch_add(1, Ordering::SeqCst);
            format!("stub-sess-{n}")
        });
        Arc::new(StubSession {
            chat_id: options.mainframe_chat_id,
            id,
            adapter_id: self.id.clone(),
            project_path: options.project_path,
            kills: self.kills.clone(),
            live: self.live.clone(),
            spawned: AtomicBool::new(false),
            subagent_rows: self.subagent_rows.clone(),
            pager: self.pager.clone(),
        })
    }
    fn kill_all(&self) {}
    fn write_short(
        &self,
        prompt: String,
        _binary: String,
    ) -> BoxFuture<'_, Result<Option<String>, AdapterError>> {
        self.writer.write(prompt)
    }
    /// A live stub's `Task` launches sub-agents, as Claude's do.
    fn get_tool_categories(&self) -> Option<ToolCategories> {
        self.live.as_ref().map(|_| ToolCategories {
            subagent: HashSet::from(["Task".to_owned()]),
            explore: HashSet::new(),
            hidden: HashSet::new(),
            progress: HashSet::new(),
        })
    }
}
