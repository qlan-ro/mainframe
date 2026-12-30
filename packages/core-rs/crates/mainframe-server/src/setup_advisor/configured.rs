use super::manifests::read_contained_root_file;
use mainframe_types::setup_advisor::{AutomationRecommendation, RecommendationCategory};
use serde_json::Value;
use std::path::Path;

async fn json(root: &Path, file: &str) -> Value {
    let Some(text) = read_contained_root_file(root, file).await else {
        return Value::Null;
    };
    serde_json::from_str(&text).unwrap_or_default()
}

fn includes(actual: &Value, expected: &Value) -> bool {
    match expected {
        Value::Object(map) => map
            .iter()
            .all(|(k, v)| actual.get(k).is_some_and(|a| includes(a, v))),
        Value::Array(values) => actual.as_array().is_some_and(|a| {
            values
                .iter()
                .all(|v| a.iter().any(|item| includes(item, v)))
        }),
        _ => actual == expected,
    }
}

fn server_matches(config: &Value, rec: &AutomationRecommendation) -> bool {
    let name = match rec.id.as_str() {
        "mcp-postgres" => "db",
        "mcp-aws" => "aws-api",
        other => other.trim_start_matches("mcp-"),
    };
    let server = &config["mcpServers"][name];
    if let Some(url) = server["url"].as_str() {
        return !url.is_empty()
            && rec
                .command
                .split_whitespace()
                .any(|word| word.trim_matches('"') == url);
    }
    let (program, package) = match name {
        "db" => ("npx", "@bytebase/dbhub"),
        "aws-api" => ("uvx", "awslabs.aws-api-mcp-server@latest"),
        "playwright" => ("npx", "@playwright/mcp@latest"),
        _ => return false,
    };
    server["command"] == program
        && server["args"]
            .as_array()
            .is_some_and(|args| args.iter().any(|arg| arg == package))
}

struct Settings {
    mcp: Value,
    user: Value,
    files: Vec<(&'static str, Value)>,
}

impl Settings {
    async fn load(root: &Path) -> Self {
        let mut files = Vec::new();
        for path in [".claude/settings.local.json", ".claude/settings.json"] {
            files.push((path, json(root, path).await));
        }
        let mut user = Value::Null;
        if let Some(home) = dirs::home_dir() {
            user = json(&home, ".claude.json").await;
            files.push((
                "your Claude settings",
                json(&home, ".claude/settings.json").await,
            ));
        }
        Self {
            mcp: json(root, ".mcp.json").await,
            user,
            files,
        }
    }

    fn location(&self, root: &Path, rec: &AutomationRecommendation) -> Option<&'static str> {
        match rec.category {
            RecommendationCategory::Mcp => {
                let project = &self.user["projects"][root.to_str()?];
                if server_matches(project, rec) {
                    return Some("this project’s Claude settings");
                }
                if server_matches(&self.mcp, rec) {
                    return Some(".mcp.json");
                }
                server_matches(&self.user, rec).then_some("your Claude settings")
            }
            RecommendationCategory::Hooks => {
                let snippet: Value = serde_json::from_str(&rec.command).ok()?;
                self.files
                    .iter()
                    .find(|(_, settings)| {
                        settings["disableAllHooks"] != true && includes(settings, &snippet)
                    })
                    .map(|(name, _)| *name)
            }
            RecommendationCategory::Plugins => {
                let plugin = rec.command.strip_prefix("/plugin install ")?;
                self.files
                    .iter()
                    .find_map(|(name, settings)| {
                        settings["enabledPlugins"][plugin]
                            .as_bool()
                            .map(|enabled| enabled.then_some(*name))
                    })
                    .flatten()
            }
            _ => None,
        }
    }
}

fn frontmatter_name(text: &str) -> Option<&str> {
    let mut lines = text.trim_start().lines();
    if lines.next()? != "---" {
        return None;
    }
    let mut name = None;
    for line in lines {
        if line == "---" {
            return name;
        }
        if let Some(value) = line.strip_prefix("name:") {
            name = Some(value.trim().trim_matches(['"', '\'']));
        }
    }
    None
}

pub(crate) async fn inspect(root: &Path, rows: &mut [AutomationRecommendation]) {
    let Ok(root) = tokio::fs::canonicalize(root).await else {
        return;
    };
    if rows.is_empty() {
        return;
    }
    let settings = Settings::load(&root).await;
    for rec in rows {
        if matches!(
            rec.category,
            RecommendationCategory::Skills | RecommendationCategory::Subagents
        ) {
            if let Some(path) = &rec.target_path
                && let Some(text) = read_contained_root_file(&root, path).await
                && let Some(name) = frontmatter_name(&rec.command)
                && frontmatter_name(&text) == Some(name)
            {
                rec.configured_at = Some(path.clone());
            }
        } else {
            rec.configured_at = settings.location(&root, rec).map(str::to_owned);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn merged_hooks_require_the_matching_event_matcher_and_command() {
        let settings = json!({"hooks":{"PostToolUse":[{"matcher":"Edit","hooks":[{"command":"format"},{"command":"lint"}]}]}});
        let snippet = |event: &str, command: &str| json!({"hooks":{(event):[{"matcher":"Edit","hooks":[{"command":command}]}]}});
        assert!(includes(&settings, &snippet("PostToolUse", "lint")));
        assert!(!includes(&settings, &snippet("PreToolUse", "lint")));
        assert!(!includes(&settings, &snippet("PostToolUse", "test")));
    }
}
