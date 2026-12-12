use super::*;

fn skill_file_path(base: &str) -> PathBuf {
    let path = Path::new(base);
    if path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
    {
        path.to_owned()
    } else {
        path.join("SKILL.md")
    }
}

fn read_skill_content(skill_path: &str) -> Option<String> {
    let raw = fs::read_to_string(skill_path).ok()?;
    Some(strip_leading_frontmatter(&raw))
}

#[derive(Clone)]
pub(crate) struct SkillLookup {
    home: PathBuf,
    project: Option<PathBuf>,
}

impl Default for SkillLookup {
    fn default() -> Self {
        Self::new(None)
    }
}

impl SkillLookup {
    pub(crate) fn new(project: Option<&str>) -> Self {
        Self {
            home: home_dir(),
            project: project.filter(|p| !p.is_empty()).map(PathBuf::from),
        }
    }

    fn resolve(&self, name: &str) -> Option<PathBuf> {
        resolve_in(&self.home, self.project.as_deref(), name)
    }

    pub(crate) fn command(&self, name: &str) -> Option<(String, String)> {
        let path = self.resolve(name)?;
        let path = path.to_str()?;
        let body = read_skill_content(path)?;
        Some((path.to_owned(), body))
    }

    pub(crate) fn injection(
        &self,
        name: Option<String>,
        base: Option<&str>,
    ) -> Option<(String, String)> {
        let Some(base) = base else {
            let name = name?;
            let path = self.resolve(&name)?;
            return Some((name, path.to_str()?.to_owned()));
        };
        let file = skill_file_path(base);
        if !file.is_absolute() {
            return None;
        }
        let target = file.canonicalize().ok()?;
        let name = match name {
            Some(name) => name,
            None => {
                let parent = file.parent()?;
                if let Some(skill) = self.root_skill(parent, &target) {
                    return Some(skill);
                }
                parent.file_name()?.to_str()?.to_owned()
            }
        };
        let resolved = self.resolve(&name)?.canonicalize().ok()?;
        (resolved == target).then_some((name, resolved.to_str()?.to_owned()))
    }

    fn root_skill(&self, parent: &Path, target: &Path) -> Option<(String, String)> {
        let registry = self.home.join(".claude/plugins/installed_plugins.json");
        let plugins = installations(&fs::read(registry).ok()?, self.project.as_deref())?;
        let parent = parent.canonicalize().ok()?;
        plugins.by_name.values().flatten().find_map(|plugin| {
            let root = plugin.root.canonicalize().ok()?;
            if root != parent {
                return None;
            }
            let (name, path) = plugin_root_skill(plugin, &root)?;
            (path == target)
                .then_some((format!("{}:{name}", plugin.name), path.to_str()?.to_owned()))
        })
    }
}

#[cfg(test)]
pub(crate) fn versioned_plugin(project: &str) -> PathBuf {
    let registry = home_dir().join(".claude/plugins");
    let root = registry.join("cache/market/tools/1.2.3");
    fs::create_dir_all(root.join(".claude-plugin")).unwrap();
    fs::write(root.join(".claude-plugin/plugin.json"), r#"{"skills":"."}"#).unwrap();
    fs::write(
        root.join("SKILL.md"),
        "---\nname: tools:pdf\n---\nRead PDFs",
    )
    .unwrap();
    let data = serde_json::json!({"plugins":{"tools@market":[{
        "scope": "project",
        "projectPath":project, "installPath":root
    }]}});
    fs::write(registry.join("installed_plugins.json"), data.to_string()).unwrap();
    root
}
