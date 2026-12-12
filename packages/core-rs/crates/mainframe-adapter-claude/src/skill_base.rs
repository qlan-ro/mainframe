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
            Some(name) => self.matching_name(name, &target)?,
            None => {
                let parent = file.parent()?;
                self.scoped_name(parent)
                    .and_then(|name| self.matching_name(name, &target))
                    .or_else(|| self.plugin_name(parent, &target))
                    .or_else(|| {
                        self.matching_name(parent.file_name()?.to_str()?.to_owned(), &target)
                    })?
            }
        };
        Some((name, target.to_str()?.to_owned()))
    }

    fn matching_name(&self, name: String, target: &Path) -> Option<String> {
        (self.resolve(&name)? == target).then_some(name)
    }

    fn scoped_name(&self, parent: &Path) -> Option<String> {
        let skills = parent.parent()?;
        if !skills.ends_with(".claude/skills") {
            return None;
        }
        let root = self.project.as_ref()?.canonicalize().ok()?;
        let base = skills.parent()?.parent()?.canonicalize().ok()?;
        let scope = base
            .strip_prefix(root)
            .ok()?
            .to_str()?
            .replace(std::path::MAIN_SEPARATOR, "/");
        let leaf = parent.file_name()?.to_str()?;
        (!scope.is_empty()).then(|| format!("{scope}:{leaf}"))
    }

    fn plugin_name(&self, parent: &Path, target: &Path) -> Option<String> {
        let registry = self.home.join(".claude/plugins/installed_plugins.json");
        let plugins = installations(&fs::read(registry).ok()?, self.project.as_deref())?;
        let dir = parent.canonicalize().ok()?;
        plugins.by_name.values().flatten().find_map(|plugin| {
            let root = plugin.root.canonicalize().ok()?;
            if !target.starts_with(&root) {
                return None;
            }
            let (name, path) = if root == dir {
                plugin_root_skill(plugin, &root)?
            } else {
                let leaf = parent
                    .file_name()?
                    .to_str()
                    .filter(|s| is_safe_identifier(s))?;
                (leaf.to_owned(), plugin_skill(&root, leaf, None)?)
            };
            (path == target).then(|| format!("{}:{name}", plugin.name))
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
