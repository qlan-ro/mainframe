//! Skill discovery: scans `.claude/skills` and `.claude/commands` (project +
//! global + installed plugins) for SKILL.md / command markdown.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use super::plugins::installations;
use mainframe_types::skill::{Skill, SkillScope};
use tokio::fs;

use crate::frontmatter::parse_frontmatter;

use super::{ADAPTER_ID, home_dir, nonempty_attr, read_dir_names, skill_scope_str};

/// Insertion-ordered dedupe map (`set` overwrites in place, iteration
/// preserves first-insert order).
struct SkillMap {
    order: Vec<String>,
    map: HashMap<String, Skill>,
}

impl SkillMap {
    fn new() -> Self {
        Self {
            order: Vec::new(),
            map: HashMap::new(),
        }
    }

    fn has(&self, id: &str) -> bool {
        self.map.contains_key(id)
    }

    fn set(&mut self, id: String, skill: Skill) {
        if !self.map.contains_key(&id) {
            self.order.push(id.clone());
        }
        self.map.insert(id, skill);
    }

    fn into_values(self) -> Vec<Skill> {
        let SkillMap { order, mut map } = self;
        order.into_iter().filter_map(|id| map.remove(&id)).collect()
    }
}

pub async fn list_skills(project_path: &str) -> Vec<Skill> {
    let mut skills = SkillMap::new();
    let home = home_dir();

    scan_skills_dir(
        &Path::new(project_path).join(".claude").join("skills"),
        SkillScope::Project,
        &mut skills,
        None,
    )
    .await;
    scan_commands_dir(
        &Path::new(project_path).join(".claude").join("commands"),
        SkillScope::Project,
        &mut skills,
    )
    .await;
    scan_skills_dir(
        &home.join(".claude").join("skills"),
        SkillScope::Global,
        &mut skills,
        None,
    )
    .await;
    scan_commands_dir(
        &home.join(".claude").join("commands"),
        SkillScope::Global,
        &mut skills,
    )
    .await;

    scan_installed_plugins(&home, Some(Path::new(project_path)), &mut skills).await;

    skills.into_values()
}

async fn resolved_file(path: &Path, root: Option<&Path>) -> Option<PathBuf> {
    let target = fs::canonicalize(path).await.ok()?;
    if root.is_some_and(|root| !target.starts_with(root)) {
        return None;
    }
    fs::metadata(&target)
        .await
        .ok()?
        .is_file()
        .then_some(target)
}

async fn scan_skills_dir(
    dir: &Path,
    scope: SkillScope,
    skills: &mut SkillMap,
    plugin: Option<(&str, &Path)>,
) {
    let (plugin_name, root) = plugin.unzip();
    if let Some(root) = root
        && !fs::canonicalize(dir)
            .await
            .is_ok_and(|dir| dir.starts_with(root))
    {
        return;
    }
    let Some(entries) = read_dir_names(dir).await else {
        return;
    };
    for entry in entries {
        let path = dir.join(&entry).join("SKILL.md");
        let Some(resolved) = resolved_file(&path, root).await else {
            continue;
        };
        let Ok(raw) = fs::read_to_string(&resolved).await else {
            continue;
        };
        add_skill(skills, scope, plugin_name, entry, &resolved, raw);
    }
}

fn add_skill(
    skills: &mut SkillMap,
    scope: SkillScope,
    plugin_name: Option<&str>,
    name: String,
    resolved_path: &Path,
    raw: String,
) {
    let attributes = parse_frontmatter(&raw).attributes;

    let invocation_name = match plugin_name {
        Some(p) => format!("{p}:{name}"),
        None => name.clone(),
    };
    let id = format!(
        "{ADAPTER_ID}:{}:{}{name}",
        skill_scope_str(scope),
        plugin_name.map(|p| format!("{p}:")).unwrap_or_default(),
    );

    if scope == SkillScope::Global && skills.has(&format!("{ADAPTER_ID}:project:{name}")) {
        return;
    }

    let resolved_path_str = resolved_path.to_string_lossy().into_owned();
    skills.set(
        id.clone(),
        Skill {
            id,
            adapter_id: ADAPTER_ID.to_string(),
            name: name.clone(),
            display_name: nonempty_attr(&attributes, "name").unwrap_or(name),
            description: attributes.get("description").cloned().unwrap_or_default(),
            scope,
            plugin_name: plugin_name.map(str::to_string),
            file_path: resolved_path_str,
            content: raw,
            invocation_name: Some(invocation_name),
        },
    );
}

async fn scan_commands_dir(dir: &Path, scope: SkillScope, skills: &mut SkillMap) {
    let groups = match read_dir_names(dir).await {
        Some(g) => g,
        None => return,
    };

    for group in groups {
        let group_dir = dir.join(&group);
        let entries = match read_dir_names(&group_dir).await {
            Some(e) => e,
            None => continue,
        };

        for entry in entries {
            if !entry.ends_with(".md") {
                continue;
            }
            let file_path = group_dir.join(&entry);
            let raw = match fs::read_to_string(&file_path).await {
                Ok(r) => r,
                Err(_) => continue, /* expected: unreadable file */
            };
            let attributes = parse_frontmatter(&raw).attributes;

            let command_name = entry.strip_suffix(".md").unwrap_or(&entry);
            let invocation_name = format!("{group}:{command_name}");
            let name = invocation_name.clone();
            let id = format!("{ADAPTER_ID}:{}:{name}", skill_scope_str(scope));

            if scope == SkillScope::Global && skills.has(&format!("{ADAPTER_ID}:project:{name}")) {
                continue;
            }

            let file_path_str = file_path.to_string_lossy().into_owned();
            skills.set(
                id.clone(),
                Skill {
                    id,
                    adapter_id: ADAPTER_ID.to_string(),
                    name,
                    display_name: nonempty_attr(&attributes, "name")
                        .unwrap_or_else(|| invocation_name.clone()),
                    description: attributes.get("description").cloned().unwrap_or_default(),
                    scope,
                    plugin_name: None,
                    file_path: file_path_str,
                    content: raw,
                    invocation_name: Some(invocation_name),
                },
            );
        }
    }
}

async fn scan_installed_plugins(home: &Path, project: Option<&Path>, skills: &mut SkillMap) {
    let Ok(registry) = fs::read(home.join(".claude/plugins/installed_plugins.json")).await else {
        return;
    };
    let Some(plugins) = installations(&registry, project) else {
        return;
    };
    for plugin in plugins.by_name.into_values().flatten() {
        let Ok(root) = fs::canonicalize(&plugin.root).await else {
            continue;
        };
        let dir = root.join("skills");
        scan_skills_dir(
            &dir,
            SkillScope::Plugin,
            skills,
            Some((&plugin.name, &root)),
        )
        .await;
        let Some(path) = resolved_file(&root.join("SKILL.md"), Some(&root)).await else {
            continue;
        };
        let manifest = root.join(".claude-plugin/plugin.json");
        let Some(manifest) = resolved_file(&manifest, Some(&root)).await else {
            continue;
        };
        if let Ok(raw) = fs::read_to_string(&path).await
            && let Ok(manifest) = fs::read(manifest).await
        {
            let has_dir = fs::metadata(&dir).await.is_ok_and(|m| m.is_dir());
            if let Some(name) = plugin.root_skill_name(&raw, &manifest, has_dir) {
                add_skill(
                    skills,
                    SkillScope::Plugin,
                    Some(&plugin.name),
                    name,
                    &path,
                    raw,
                );
            }
        }
    }
}

#[cfg(test)]
#[path = "scan_tests.rs"]
mod tests;
