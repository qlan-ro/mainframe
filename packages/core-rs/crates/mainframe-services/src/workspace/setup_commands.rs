//! The commands kept for a project's new worktrees, and the one to suggest.

use std::path::Path;

use mainframe_types::settings_kv::{SettingsKv, SettingsResult};
use mainframe_types::worktree_setup::SETTINGS_CATEGORY;

const INSTALLS: [(&str, &str); 9] = [
    ("pnpm-lock.yaml", "pnpm install"),
    ("yarn.lock", "yarn install"),
    ("bun.lock", "bun install"),
    ("bun.lockb", "bun install"),
    ("package-lock.json", "npm ci"),
    ("uv.lock", "uv sync"),
    ("poetry.lock", "poetry install"),
    ("Gemfile.lock", "bundle install"),
    ("composer.lock", "composer install"),
];

/// The install command of the project's lock file, with that file's name.
pub async fn suggested_install(project: &str) -> Option<(&'static str, &'static str)> {
    for (lock, command) in INSTALLS {
        let path = Path::new(project).join(lock);
        if tokio::fs::try_exists(path).await.unwrap_or(false) {
            return Some((lock, command));
        }
    }
    None
}

/// What was kept for `project`; empty when its worktrees run nothing.
pub async fn kept_commands(settings: &dyn SettingsKv, project: &str) -> Option<Vec<String>> {
    let kept = crate::settings::read_setting(settings, SETTINGS_CATEGORY, project).await?;
    Some(command_lines(&kept))
}

pub async fn keep_commands(
    settings: &dyn SettingsKv,
    project: &str,
    commands: &[String],
) -> SettingsResult<()> {
    let text = commands.join("\n");
    settings.set(SETTINGS_CATEGORY, project, &text).await
}

/// One command per line.
pub fn command_lines(text: &str) -> Vec<String> {
    let lines = text.lines().map(str::trim);
    lines
        .filter(|line| !line.is_empty())
        .map(str::to_owned)
        .collect()
}
