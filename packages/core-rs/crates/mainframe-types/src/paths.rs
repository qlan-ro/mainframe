use std::path::Path;

pub fn is_uuid(value: &str) -> bool {
    let groups = [8, 4, 4, 4, 12];
    let mut parts = value.split('-');
    groups.into_iter().all(|len| {
        parts.next().is_some_and(|part| {
            part.len() == len && part.bytes().all(|byte| byte.is_ascii_hexdigit())
        })
    }) && parts.next().is_none()
}

/// Whether `cwd` is `project` or a directory under it, compared by path
/// component: `/a/b/c` is under `/a/b` and `/a/b/`, `/a/bc` is not. An empty
/// project contains nothing.
fn cwd_belongs_to_project(cwd: Option<&str>, project: &str) -> bool {
    match cwd {
        Some(cwd) if !project.is_empty() => Path::new(cwd).starts_with(project),
        _ => false,
    }
}

/// Where a project's own terminal sessions ran.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionFolders {
    pub project: String,
    /// The project's folder in each of its worktrees outside `project`.
    pub worktrees: Vec<String>,
}

impl SessionFolders {
    pub fn all(&self) -> impl Iterator<Item = &str> {
        std::iter::once(&self.project)
            .chain(&self.worktrees)
            .map(String::as_str)
    }

    pub fn hold(&self, cwd: Option<&str>) -> bool {
        self.all().any(|folder| cwd_belongs_to_project(cwd, folder))
    }
}

impl From<&str> for SessionFolders {
    fn from(project: &str) -> Self {
        Self {
            project: project.to_owned(),
            worktrees: Vec::new(),
        }
    }
}

pub fn encode_claude_project_path(path: &str) -> String {
    path.chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' {
                ch
            } else {
                '-'
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uuid_and_project_boundary_and_claude_layout() {
        assert!(is_uuid("12345678-1234-ABCD-1234-123456789abc"));
        assert!(!is_uuid("12345678-1234-ABCD-1234-123456789abz"));
        assert!(cwd_belongs_to_project(Some("/a/project"), "/a/project"));
        assert!(cwd_belongs_to_project(Some("/a/project/sub"), "/a/project"));
        assert!(cwd_belongs_to_project(
            Some("/a/project/sub"),
            "/a/project/"
        ));
        assert!(cwd_belongs_to_project(Some("/a/project/"), "/a/project"));
        assert!(!cwd_belongs_to_project(
            Some("/a/project-other"),
            "/a/project"
        ));
        assert!(!cwd_belongs_to_project(None, "/a/project"));
        assert!(!cwd_belongs_to_project(Some("/a"), ""));
        assert!(!cwd_belongs_to_project(Some(""), ""));
        assert_eq!(
            encode_claude_project_path("/a/my project.v2"),
            "-a-my-project-v2"
        );
    }
}
