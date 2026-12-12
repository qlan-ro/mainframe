use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};

use serde_json::Value;

use crate::frontmatter::parse_frontmatter;

#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum Scope {
    User,
    Project,
    Local,
}

pub(crate) struct Plugin {
    pub name: String,
    pub root: PathBuf,
    scope: Scope,
}

#[derive(Default)]
pub(crate) struct Installations {
    pub by_name: BTreeMap<String, Option<Plugin>>,
    roots: HashSet<PathBuf>,
}

impl Installations {
    pub fn canonical_roots(&self) -> HashSet<PathBuf> {
        self.roots
            .iter()
            .filter_map(|path| path.canonicalize().ok())
            .collect()
    }
}

pub(crate) fn installations(raw: &[u8], project: Option<&Path>) -> Option<Installations> {
    let registry = serde_json::from_slice::<Value>(raw).ok()?;
    let mut plugins = Installations::default();
    for (key, installs) in registry["plugins"].as_object()? {
        let name = key.split('@').next().unwrap_or(key);
        let selected = plugins.by_name.entry(name.to_owned()).or_default();
        for install in installs.as_array().into_iter().flatten() {
            let Some(root) = install["installPath"]
                .as_str()
                .map(PathBuf::from)
                .filter(|p| p.is_absolute())
            else {
                continue;
            };
            // Legacy discovery must skip installations owned by other projects too.
            plugins.roots.insert(root.clone());
            let Some(scope) = matching_scope(install, project) else {
                continue;
            };
            if selected.as_ref().is_none_or(|current| {
                scope > current.scope || (scope == current.scope && root < current.root)
            }) {
                *selected = Some(Plugin {
                    name: name.to_owned(),
                    root,
                    scope,
                });
            }
        }
    }
    Some(plugins)
}

fn matching_scope(install: &Value, project: Option<&Path>) -> Option<Scope> {
    let scope = install["scope"].as_str();
    if install["projectPath"].is_null() && !matches!(scope, Some("project" | "local")) {
        return Some(Scope::User);
    }
    if Path::new(install["projectPath"].as_str()?) != project? {
        return None;
    }
    Some(if scope == Some("local") {
        Scope::Local
    } else {
        Scope::Project
    })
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
