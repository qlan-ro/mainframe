use mainframe_runtime::fs::{is_within_base, resolve_and_validate_path};
use std::path::{Path, PathBuf};

/// Allow reading files under `~/.claude/` (plans, skills, …) when the path
/// resolves outside the project directory. Mirrors `resolveClaudeConfigPath`.
pub(crate) async fn resolve_claude_config_path(
    base_path: &str,
    requested_path: &str,
) -> Option<String> {
    let claude_dir = tokio::fs::canonicalize(claude_dir()?).await.ok()?;
    let joined = Path::new(base_path).join(requested_path);
    let full_path = tokio::fs::canonicalize(&joined).await.ok()?;
    is_within_base(&claude_dir, &full_path).then(|| path_to_string(&full_path))
}

/// The containment flag comes from the same resolution that authorizes the read.
pub(crate) async fn resolve_readable_path(base: &str, requested: &str) -> Option<(String, bool)> {
    if let Some(path) = resolve_and_validate_path(base, requested).await {
        return Some((path, true));
    }
    if let Some(path) = resolve_claude_config_path(base, requested).await {
        return Some((path, false));
    }
    let config = std::env::var_os("CODEX_HOME")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(|| dirs::home_dir().map(|home| home.join(".codex")))?;
    resolve_codex_instruction_path(base, requested, &config)
        .await
        .map(|path| (path, false))
}

/// Where a file missing from the project belongs. Its folders may be missing too.
pub(crate) async fn missing_project_file(base: &str, requested: &str) -> Option<String> {
    let path = Path::new(base).join(requested);
    let mut existing = path.as_path();
    // A dangling symlink is still an entry and must not disclose whether its target exists.
    while let Err(err) = tokio::fs::symlink_metadata(existing).await {
        if err.kind() != std::io::ErrorKind::NotFound {
            return None;
        }
        existing.file_name()?;
        existing = existing.parent()?;
    }
    let missing = path.strip_prefix(existing).ok()?;
    if missing.as_os_str().is_empty() {
        return None;
    }
    let folder = resolve_and_validate_path(base, existing.to_str()?).await?;
    Some(path_to_string(&Path::new(&folder).join(missing)))
}

/// The file a save writes: the one on disk, or the place of one no longer there.
pub(crate) async fn resolve_writable_path(base: &str, requested: &str) -> Option<String> {
    match resolve_and_validate_path(base, requested).await {
        Some(path) => Some(path),
        None => missing_project_file(base, requested).await,
    }
}

async fn resolve_codex_instruction_path(
    base: &str,
    requested: &str,
    config: &Path,
) -> Option<String> {
    let config = tokio::fs::canonicalize(config).await.ok()?;
    let target = tokio::fs::canonicalize(Path::new(base).join(requested))
        .await
        .ok()?;
    ["AGENTS.md", "AGENTS.override.md"]
        .into_iter()
        .any(|name| target == config.join(name))
        .then(|| path_to_string(&target))
}

fn claude_dir() -> Option<PathBuf> {
    dirs::home_dir().map(|h| h.join(".claude"))
}

fn path_to_string(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

#[cfg(test)]
#[path = "path_utils_tests.rs"]
mod tests;
