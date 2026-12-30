use serde::{Deserialize, Serialize};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: String,
    pub project_id: String,
    pub name: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewFolder {
    pub name: String,
}

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Search {
    pub q: Option<String>,
    pub folder_id: Option<String>,
    #[serde(default)]
    pub archived: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Artifact {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub folder_id: Option<String>,
    pub archived: bool,
    pub latest_version: i64,
    pub author_id: String,
    pub published_at: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ArtifactPatch {
    pub title: Option<String>,
    #[serde(default, deserialize_with = "crate::validate::present")]
    pub folder_id: Option<Option<String>>,
    pub archived: Option<bool>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct BundleFile {
    pub path: String,
    pub content_base64: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Bundle {
    pub title: String,
    pub entrypoint: String,
    pub files: Vec<BundleFile>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Publish {
    pub artifact_id: Option<String>,
    pub folder_id: Option<String>,
    pub expected_version: i64,
    #[serde(default)]
    pub overwrite: bool,
    pub request_id: String,
    #[serde(default)]
    pub note: String,
    pub bundle: Bundle,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    pub artifact_id: String,
    pub version: i64,
    pub author_id: String,
    pub created_at: String,
    pub note: String,
    pub overwrite: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub artifact: Artifact,
    pub version: Version,
    pub bundle: Bundle,
    pub issue_ids: Vec<String>,
    pub comments: Vec<ArtifactComment>,
    pub earlier_comments: Vec<CommentCount>,
    pub reviews: Vec<Review>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct IssueLink {
    pub issue_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactComment {
    pub id: String,
    pub artifact_id: String,
    pub version: i64,
    pub author_id: String,
    pub body: String,
    pub created_at: String,
    pub resolved_by: Option<String>,
    pub resolved_at: Option<String>,
}

/// How many comments an earlier version has.
#[derive(Serialize)]
pub struct CommentCount {
    pub version: i64,
    pub count: i64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct RequestReview {
    pub reviewer_id: String,
    pub request_id: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Review {
    pub id: String,
    pub artifact_id: String,
    pub version: i64,
    pub author_id: String,
    pub reviewer_id: String,
    pub note: String,
    pub created_at: String,
    pub reviewed_at: Option<String>,
}
