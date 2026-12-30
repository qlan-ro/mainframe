use serde::{Deserialize, Serialize};

/// How a project was registered. A `path` project is one directory; a `named`
/// project links folders and falls back to a managed working directory.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProjectKind {
    #[default]
    Path,
    Named,
}

impl ProjectKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Path => "path",
            Self::Named => "named",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "path" => Some(Self::Path),
            "named" => Some(Self::Named),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    /// The working directory sessions run in. A named project's first linked
    /// folder, else its managed directory.
    pub path: String,
    #[serde(default)]
    pub kind: ProjectKind,
    pub created_at: String,
    pub last_opened_at: String,
    #[serde(
        default,
        deserialize_with = "crate::serde_util::double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub parent_project_id: Option<Option<String>>,
    /// Derived on read by stat-ing `path`; never persisted, absent on responses that
    /// do not derive it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub available: Option<bool>,
    /// Whether `path` is the top level of a Git checkout. Derived like `available`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub git: Option<bool>,
    /// When the person pinned it. Pinned projects stand first, the first pinned on top.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pinned_at: Option<String>,
    /// The person keeps it out of the project lists.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
}
