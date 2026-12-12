use std::path::{Path, PathBuf};

use serde_json::Value;

use crate::frontmatter::parse_frontmatter;

pub(crate) struct Plugin {
    pub name: String,
    pub root: PathBuf,
}

pub(crate) fn installations(raw: &[u8], project: Option<&Path>) -> Vec<Plugin> {
    let Ok(registry) = serde_json::from_slice::<Value>(raw) else {
        return Vec::new();
    };
    let mut plugins = Vec::new();
    for (key, installs) in registry["plugins"].as_object().into_iter().flatten() {
        let name = key.split('@').next().unwrap_or(key);
        for install in installs.as_array().into_iter().flatten() {
            if let Some(path) = install["projectPath"].as_str()
                && Some(Path::new(path)) != project
            {
                continue;
            }
            if let Some(root) = install["installPath"].as_str().map(PathBuf::from)
                && root.is_absolute()
            {
                plugins.push(Plugin {
                    name: name.to_string(),
                    root,
                });
            }
        }
    }
    plugins
}

impl Plugin {
    pub fn root_skill_name(
        &self,
        raw: &str,
        manifest: &[u8],
        has_skills_dir: bool,
    ) -> Option<String> {
        let manifest = serde_json::from_slice::<Value>(manifest).ok()?;
        let root_enabled = match &manifest["skills"] {
            Value::Null => !has_skills_dir,
            Value::Array(paths) => paths.iter().any(|path| path == "."),
            path => path == ".",
        };
        if !root_enabled {
            return None;
        }
        let attributes = parse_frontmatter(raw).attributes;
        let name = attributes
            .get("name")
            .map(|s| s.trim_matches(['"', '\'']))
            .unwrap_or("");
        let leaf = name
            .strip_prefix(&format!("{}:", self.name))
            .unwrap_or(name);
        let leaf = if leaf.is_empty() {
            self.root.file_name()?.to_str()?
        } else {
            leaf
        };
        Some(leaf.replace(
            |c: char| !c.is_ascii_alphanumeric() && !matches!(c, '-' | '_'),
            "-",
        ))
    }
}
