//! Scans `.claude/{skills,commands,agents}` (project + global + installed
//! plugins) for SKILL.md / command / agent markdown, and the CRUD helpers that
//! create/update/delete them. Frontmatter is read/written via `crate::frontmatter`.
//!
//! Split into `skills/{scan,crud,agents}.rs` to stay
//! under the 300-line file cap; this file is the facade holding the shared
//! error type, path/scope helpers, and re-exports of their public API.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use mainframe_types::skill::{AgentScope, SkillScope};
use tokio::fs;

mod agents;
mod crud;
pub(crate) mod plugins;
mod scan;

pub use agents::{create_agent, delete_agent, list_agents, update_agent};
pub use crud::{create_skill, delete_skill, update_skill};
pub use scan::list_skills;

pub(crate) const ADAPTER_ID: &str = "claude";

#[derive(Debug, thiserror::Error)]
pub enum SkillsError {
    #[error("Skill not found: {0}")]
    SkillNotFound(String),
    #[error("Agent not found: {0}")]
    AgentNotFound(String),
    #[error("Cannot delete plugin skills")]
    CannotDeletePluginSkills,
    #[error("{0}")]
    Io(String),
}

impl From<std::io::Error> for SkillsError {
    fn from(e: std::io::Error) -> Self {
        SkillsError::Io(e.to_string())
    }
}

pub(crate) fn skill_scope_str(scope: SkillScope) -> &'static str {
    match scope {
        SkillScope::Project => "project",
        SkillScope::Global => "global",
        SkillScope::Plugin => "plugin",
    }
}

pub(crate) fn agent_scope_str(scope: AgentScope) -> &'static str {
    match scope {
        AgentScope::Project => "project",
        AgentScope::Global => "global",
    }
}

pub(crate) fn agent_to_skill_scope(scope: AgentScope) -> SkillScope {
    match scope {
        AgentScope::Project => SkillScope::Project,
        AgentScope::Global => SkillScope::Global,
    }
}

#[cfg(test)]
pub(crate) fn home_dir() -> PathBuf {
    thread_local! {
        static HOME: tempfile::TempDir = tempfile::tempdir().unwrap();
    }
    HOME.with(|dir| dir.path().to_owned())
}

#[cfg(not(test))]
pub(crate) fn home_dir() -> PathBuf {
    dirs::home_dir().unwrap_or_default()
}

/// `readdir(dir)` returning just the entry names — `None` on any error.
pub(crate) async fn read_dir_names(dir: &Path) -> Option<Vec<String>> {
    let mut rd = match fs::read_dir(dir).await {
        Ok(rd) => rd,
        Err(_) => return None, /* expected: directory absent */
    };
    let mut names = Vec::new();
    loop {
        match rd.next_entry().await {
            Ok(Some(entry)) => names.push(entry.file_name().to_string_lossy().into_owned()),
            Ok(None) => break,
            Err(_) => return None,
        }
    }
    Some(names)
}

/// `attributes['name'] || fallback` — a present-but-empty value falls back too.
pub(crate) fn nonempty_attr(attributes: &HashMap<String, String>, key: &str) -> Option<String> {
    attributes.get(key).filter(|v| !v.is_empty()).cloned()
}

/// A command's or skill's `argument-hint`. The front matter reader keeps the
/// quotes a hint in brackets needs in YAML.
pub(crate) fn argument_hint(attributes: &HashMap<String, String>) -> Option<String> {
    let raw = attributes.get("argument-hint")?.trim();
    let unquoted = ['"', '\'']
        .into_iter()
        .find_map(|quote| raw.strip_prefix(quote)?.strip_suffix(quote));
    let hint = unquoted.unwrap_or(raw).trim();
    (!hint.is_empty()).then(|| hint.to_owned())
}

async fn write_definition(path: &Path, content: &[u8]) -> std::io::Result<()> {
    let resolved;
    let destination = match fs::symlink_metadata(path).await {
        Ok(metadata) if metadata.is_symlink() => {
            resolved = fs::canonicalize(path).await?;
            resolved.as_path()
        }
        Ok(_) => path,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => path,
        Err(error) => return Err(error),
    };
    mainframe_runtime::fs::write_atomic(destination, content, false)
        .await
        .map_err(std::io::Error::other)
}

#[cfg(test)]
#[cfg(unix)]
#[path = "skills_tests_symlink.rs"]
mod symlink_tests;
