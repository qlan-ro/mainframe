use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use mainframe_types::ids::is_safe_identifier;

use crate::frontmatter::parse_frontmatter;
use crate::skills::home_dir;
use crate::skills::plugins::{Installations, Plugin, installations};

fn is_valid_skill_name(name: &str) -> bool {
    match name.split_once(':') {
        Some((scope, leaf)) => scope.split('/').all(is_safe_identifier) && is_safe_identifier(leaf),
        None => is_safe_identifier(name),
    }
}

pub(crate) fn resolve_existing_skill_path(
    project_path: Option<&str>,
    skill_name: &str,
) -> Option<String> {
    resolve_in(&home_dir(), project_path.map(Path::new), skill_name)
        .map(|path| path.to_string_lossy().into_owned())
}

pub(crate) fn resolve_in(home: &Path, project: Option<&Path>, name: &str) -> Option<PathBuf> {
    if !is_valid_skill_name(name) {
        return None;
    }
    let (prefix, leaf) = name
        .split_once(':')
        .map_or((None, name), |(p, n)| (Some(p), n));
    if let Some(scope) = prefix {
        if let Some(path) = project.and_then(|p| scoped_skill(p, scope, leaf)) {
            return Some(path);
        }
        if scope.contains('/') {
            return None;
        }
    } else {
        let mut roots = project
            .into_iter()
            .chain([home])
            .map(|base| base.join(".claude/skills"));
        if let Some(path) = roots
            .clone()
            .find_map(|dir| exact_skill(&dir, leaf))
            .or_else(|| roots.find_map(|dir| skill_alias(&dir, leaf, None)))
        {
            return Some(path);
        }
    }

    resolve_plugin(home, project, name, prefix, leaf)
}

fn resolve_plugin(
    home: &Path,
    project: Option<&Path>,
    name: &str,
    prefix: Option<&str>,
    leaf: &str,
) -> Option<PathBuf> {
    let plugins = home.join(".claude/plugins");
    let registered = match fs::read(plugins.join("installed_plugins.json")) {
        Ok(raw) => installations(&raw, project)?,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Installations::default(),
        Err(_) => return None,
    };
    for plugin in registered.by_name.values().flatten() {
        if prefix.is_some_and(|p| p != plugin.name) {
            continue;
        }
        let Ok(root) = plugin.root.canonicalize() else {
            continue;
        };
        if let Some(path) = plugin_skill(&root, leaf, prefix.map(|_| name)) {
            return Some(path);
        }
        if let Some(path) = plugin_root_skill(plugin, &root, leaf) {
            return Some(path);
        }
    }
    legacy_plugin_path(&plugins, &registered, prefix, leaf)
}

fn confined_file(root: &Path, path: &Path) -> Option<PathBuf> {
    let target = path.canonicalize().ok()?;
    (target.starts_with(root) && target.is_file()).then_some(target)
}

fn plugin_skill(root: &Path, leaf: &str, invocation: Option<&str>) -> Option<PathBuf> {
    let dir = root.join("skills").canonicalize().ok()?;
    if !dir.starts_with(root) {
        return None;
    }
    confined_file(root, &dir.join(leaf).join("SKILL.md")).or_else(|| {
        let path = skill_alias(&dir, invocation?, Some(root))?;
        confined_file(root, &path)
    })
}

fn plugin_root_skill(plugin: &Plugin, root: &Path, leaf: &str) -> Option<PathBuf> {
    let path = confined_file(root, &root.join("SKILL.md"))?;
    let manifest = confined_file(root, &root.join(".claude-plugin/plugin.json"))?;
    let raw = read_header(&path)?;
    let manifest = fs::read(manifest).ok()?;
    let name = plugin.root_skill_name(&raw, &manifest, root.join("skills").is_dir())?;
    (name == leaf).then_some(path)
}

fn scoped_skill(project: &Path, scope: &str, leaf: &str) -> Option<PathBuf> {
    let dir = project.join(scope).join(".claude/skills");
    let root = project.canonicalize().ok()?;
    if !dir.canonicalize().ok()?.starts_with(&root) {
        return None;
    }
    exact_skill(&dir, leaf)
        .filter(|path| path.canonicalize().is_ok_and(|p| p.starts_with(&root)))
        .or_else(|| skill_alias(&dir, leaf, Some(&root)))
}

fn read_header(path: &Path) -> Option<String> {
    if !path.is_file() {
        return None;
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(65536)
        .read_to_end(&mut bytes)
        .ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

fn exact_skill(dir: &Path, leaf: &str) -> Option<PathBuf> {
    let exact = dir.join(leaf).join("SKILL.md");
    exact.is_file().then_some(exact)
}

fn skill_alias(dir: &Path, invocation: &str, root: Option<&Path>) -> Option<PathBuf> {
    fs::read_dir(dir).ok()?.flatten().find_map(|entry| {
        let path = entry.path().join("SKILL.md");
        let candidate = path.canonicalize().ok()?;
        if root.is_some_and(|root| !candidate.starts_with(root)) {
            return None;
        }
        let raw = read_header(&candidate)?;
        let parsed = parse_frontmatter(&raw);
        let name = parsed.attributes.get("name")?.trim_matches(['"', '\'']);
        (name == invocation
            || invocation
                .split_once(':')
                .is_some_and(|(_, leaf)| leaf == name))
        .then_some(path)
    })
}

fn directories(dir: &Path) -> impl Iterator<Item = PathBuf> + use<> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .map(|entry| entry.path())
}

fn legacy_plugin_path(
    plugins: &Path,
    registered: &Installations,
    prefix: Option<&str>,
    leaf: &str,
) -> Option<PathBuf> {
    let plain = directories(plugins).filter(|dir| {
        let name = dir.file_name().and_then(|n| n.to_str()).unwrap_or_default();
        let alias = name.strip_suffix("-plugin").unwrap_or(name);
        name != "cache"
            && !registered.by_name.contains_key(name)
            && !registered.by_name.contains_key(alias)
            && prefix.is_none_or(|p| name == p || alias == p)
    });
    let cached = directories(&plugins.join("cache"))
        .flat_map(|market| directories(&market))
        .filter(|dir| {
            dir.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|name| {
                    !registered.by_name.contains_key(name) && prefix.is_none_or(|p| name == p)
                })
        })
        .flat_map(|plugin| directories(&plugin));
    let reserved = registered.canonical_roots();
    plain.chain(cached).find_map(|dir| {
        let root = dir.canonicalize().ok()?;
        if reserved.contains(&root) {
            return None;
        }
        plugin_skill(&root, leaf, None)
    })
}

pub(crate) fn skill_file_path(base: &str) -> String {
    let path = Path::new(base);
    if path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
    {
        base.to_owned()
    } else {
        path.join("SKILL.md").to_string_lossy().into_owned()
    }
}

pub(crate) fn read_skill_content(skill_path: &str) -> Option<String> {
    let raw = fs::read_to_string(skill_path).ok()?;
    Some(strip_leading_frontmatter(&raw))
}

fn strip_leading_frontmatter(raw: &str) -> String {
    parse_frontmatter(raw).body.trim().to_owned()
}

pub(crate) fn resolve_skill_path(
    project_path: Option<&str>,
    skill_name: &str,
    cache: Option<&mut HashMap<String, String>>,
) -> Option<String> {
    if let Some(path) = cache.as_deref().and_then(|c| c.get(skill_name)) {
        return Some(path.clone());
    }
    let path = resolve_existing_skill_path(project_path, skill_name).or_else(|| {
        is_safe_identifier(skill_name).then(|| {
            home_dir()
                .join(".claude/skills")
                .join(skill_name)
                .join("SKILL.md")
                .to_string_lossy()
                .into_owned()
        })
    })?;
    if let Some(cache) = cache {
        cache.insert(skill_name.to_string(), path.clone());
    }
    Some(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valid_skill_names() {
        assert!(is_valid_skill_name("pdf"));
        assert!(is_valid_skill_name("work-logger:slack_writer"));
        assert!(!is_valid_skill_name("a:b:c"));
        assert!(!is_valid_skill_name("../etc"));
        assert!(!is_valid_skill_name("has/slash"));
        assert!(!is_valid_skill_name(""));
        assert!(!is_valid_skill_name("a:"));
    }

    #[test]
    fn strips_leading_frontmatter() {
        let raw = "---\nname: PDF\ndescription: d\n---\n# Body\ntext";
        assert_eq!(strip_leading_frontmatter(raw), "# Body\ntext");
    }

    #[test]
    fn strips_crlf_frontmatter() {
        let raw = "---\r\nname: X\r\n---\r\nbody";
        assert_eq!(strip_leading_frontmatter(raw), "body");
    }

    #[test]
    fn no_frontmatter_returns_trimmed() {
        assert_eq!(strip_leading_frontmatter("  plain text  "), "plain text");
    }

    #[test]
    fn resolve_existing_rejects_invalid_names() {
        assert_eq!(resolve_existing_skill_path(None, "bad/name"), None);
    }

    #[test]
    fn resolve_falls_back_to_conventional_path_and_caches() {
        let mut cache: HashMap<String, String> = HashMap::new();
        // A name that won't exist on disk resolves to the conventional fallback.
        let out = resolve_skill_path(
            Some("/nonexistent-project"),
            "definitely-not-a-real-skill-xyz",
            Some(&mut cache),
        );
        let out = out.unwrap();
        assert!(out.ends_with(".claude/skills/definitely-not-a-real-skill-xyz/SKILL.md"));
        assert_eq!(cache.get("definitely-not-a-real-skill-xyz"), Some(&out));
    }
}
