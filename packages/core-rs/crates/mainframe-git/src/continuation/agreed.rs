//! What a member agreed to send with an offered chat, so work done after the
//! offer can travel without anything they kept back or never saw.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::capture::list;
use super::exec::{MoveGit, is_exit_one, split_nul};
use super::export::{Captured, capture, prepare};
use super::left_out::LeaveOut;
use super::repo::RepoLayout;
use super::review::capped;
use super::{ContinuationResult, DestinationAdvert, Listing, PreparedContinuation, secrets};

/// The ignore rules and the exceptions at the moment the member agreed.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgreedContent {
    /// Files that look like secrets and that they let go.
    secrets: BTreeSet<String>,
    /// Paths that stayed behind, directories collapsed with a trailing slash.
    ignored: BTreeSet<String>,
    /// Paths that travel, or that Git tracks, although a rule names them.
    overruled: BTreeSet<String>,
    /// New files they chose to keep back.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    left_out: Vec<String>,
    rules: IgnoreRules,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
struct IgnoreRules {
    /// Every `.gitignore` with its path.
    files: Vec<(String, String)>,
    /// `info/exclude` of the repository.
    repository: String,
    /// `core.excludesFile` of the member.
    personal: String,
}

/// What would travel now although the member never agreed to it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnseenContent {
    /// New files that look like secrets.
    pub secrets: Listing<String>,
    /// Files the ignore rules kept back when they agreed.
    pub excluded: Listing<String>,
}

impl UnseenContent {
    pub fn is_empty(&self) -> bool {
        self.secrets.total + self.excluded.total == 0
    }
}

/// A capture for another member.
#[derive(Debug)]
pub struct PreparedOffer {
    pub prepared: PreparedContinuation,
    /// What the member agrees to by confirming this capture.
    pub agreeing: AgreedContent,
    /// Compared with what they agreed to before.
    pub unseen: UnseenContent,
}

/// [`prepare_continuation`](super::prepare_continuation) for an offer.
/// Without `agreed` nothing counts as unseen. Without `leave_out` the files they
/// agreed to keep back stay out again.
pub async fn prepare_offer(
    source_root: &Path,
    advert: &DestinationAdvert,
    leave_out: Option<&[String]>,
    agreed: Option<&AgreedContent>,
) -> ContinuationResult<PreparedOffer> {
    let before = agreed.map(AgreedContent::left_out).unwrap_or_default();
    let leave_out = leave_out.map_or(LeaveOut::Agreed(before), LeaveOut::Chosen);
    let captured = capture(source_root, advert, leave_out).await?;
    let prepared = prepare(&captured, &advert.object_format).await?;
    let manifest = &prepared.payload.manifest;
    if let LeaveOut::Chosen(paths) = leave_out {
        captured.refuse_committed(manifest, paths).await?;
    }
    let (base, tip) = (&manifest.base, &manifest.worktree_commit);
    let travels = secrets::travelling(&captured.staged, base, tip).await?;
    let secrets = secrets::find(&captured.staged, base, tip).await?;
    let agreeing = agreeing(&captured, &travels, &secrets).await?;
    let unseen = match agreed {
        Some(agreed) => unseen(&captured, agreed, &travels, secrets).await?,
        None => listed(Vec::new(), Vec::new()),
    };
    Ok(PreparedOffer {
        prepared,
        agreeing,
        unseen,
    })
}

fn listed(secrets: Vec<String>, excluded: Vec<String>) -> UnseenContent {
    UnseenContent {
        secrets: capped(secrets),
        excluded: capped(excluded),
    }
}

async fn agreeing(
    captured: &Captured,
    travels: &BTreeSet<String>,
    secrets: &[String],
) -> ContinuationResult<AgreedContent> {
    let git = &captured.staged;
    let rules = IgnoreRules::read(git, &captured.layout).await?;
    let ignored = ["ls-files", "-z", "-o", "-i", "--exclude-standard"];
    let ignored = list(git, &[&ignored[..], &["--directory"]].concat()).await?;
    let tracked = ["ls-files", "-z", "-c", "-i", "--exclude-standard"];
    let mut overruled = rules.matching(captured, "now", travels).await?;
    overruled.extend(list(git, &tracked).await?);
    Ok(AgreedContent {
        secrets: secrets.iter().cloned().collect(),
        ignored: ignored.into_iter().collect(),
        overruled,
        left_out: captured.left_out.skipped.clone(),
        rules,
    })
}

async fn unseen(
    captured: &Captured,
    agreed: &AgreedContent,
    travels: &BTreeSet<String>,
    secrets: Vec<String>,
) -> ContinuationResult<UnseenContent> {
    let mut excluded = agreed.rules.matching(captured, "agreed", travels).await?;
    excluded.extend(travels.iter().filter(|path| agreed.kept(path)).cloned());
    excluded.retain(|path| !agreed.overruled.contains(path));
    let new = |path: &String| !agreed.secrets.contains(path) && !excluded.contains(path);
    let secrets = secrets.into_iter().filter(new).collect();
    Ok(listed(secrets, excluded.into_iter().collect()))
}

impl AgreedContent {
    pub fn left_out(&self) -> &[String] {
        &self.left_out
    }

    /// Whether `path` or a directory it is in stayed behind.
    fn kept(&self, path: &str) -> bool {
        let mut parents = path.match_indices('/').map(|(at, _)| &path[..=at]);
        let chosen = self.left_out.iter().any(|left| left == path);
        chosen || self.ignored.contains(path) || parents.any(|parent| self.ignored.contains(parent))
    }
}

impl IgnoreRules {
    async fn read(git: &MoveGit, layout: &RepoLayout) -> ContinuationResult<Self> {
        let mut files = Vec::new();
        for path in list(git, &["ls-files", "-z", "--", ":(glob)**/.gitignore"]).await? {
            let text = text(&layout.root.join(&path)).await?;
            files.push((path, text));
        }
        let personal = match personal_rules(git).await? {
            Some(path) => text(&path).await?,
            None => String::new(),
        };
        Ok(Self {
            files,
            repository: text(&layout.common_dir.join("info/exclude")).await?,
            personal,
        })
    }

    /// Those of `paths` these rules ignore, asked in an empty repository that
    /// has nothing but the rules.
    async fn matching(
        &self,
        captured: &Captured,
        name: &str,
        paths: &BTreeSet<String>,
    ) -> ContinuationResult<BTreeSet<String>> {
        if paths.is_empty() {
            return Ok(BTreeSet::new());
        }
        let root = captured.scratch.path(&format!("rules-{name}"));
        tokio::fs::create_dir_all(&root).await?;
        let git = MoveGit::new(&root, &captured.scratch.hooks());
        git.run(&["init", "--quiet", "--template="], None).await?;
        for (path, text) in &self.files {
            write(&root.join(path), text).await?;
        }
        write(&root.join(".git/info/exclude"), &self.repository).await?;
        write(&root.join(".git/personal"), &self.personal).await?;
        let personal = format!("core.excludesFile={}", root.join(".git/personal").display());
        let ask = [
            "-c",
            &personal,
            "check-ignore",
            "--no-index",
            "-z",
            "--stdin",
        ];
        let stdin = paths.iter().flat_map(|path| path.bytes().chain([0]));
        match git.run(&ask, Some(stdin.collect())).await {
            Ok(found) => Ok(split_nul(&found).into_iter().collect()),
            Err(error) if is_exit_one(&error) => Ok(BTreeSet::new()),
            Err(error) => Err(error.into()),
        }
    }
}

async fn write(path: &Path, text: &str) -> ContinuationResult<()> {
    if let Some(parent) = path.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    Ok(tokio::fs::write(path, text).await?)
}

/// Empty when there is no file, as Git reads it.
async fn text(path: &Path) -> ContinuationResult<String> {
    match tokio::fs::read(path).await {
        Ok(bytes) => Ok(String::from_utf8_lossy(&bytes).into_owned()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(error) => Err(error.into()),
    }
}

/// Where Git finds the member's own ignore rules.
async fn personal_rules(git: &MoveGit) -> ContinuationResult<Option<PathBuf>> {
    let named = ["config", "--type=path", "--get", "core.excludesFile"];
    match git.text(&named).await {
        Ok(path) => return Ok(Some(path.trim_end_matches('\n').into())),
        Err(error) if is_exit_one(&error) => {}
        Err(error) => return Err(error.into()),
    }
    let set = |name| std::env::var_os(name).filter(|value| !value.is_empty());
    let home = || set("HOME").map(|home| Path::new(&home).join(".config"));
    let config = set("XDG_CONFIG_HOME").map(PathBuf::from).or_else(home);
    Ok(config.map(|config| config.join("git/ignore")))
}

#[cfg(test)]
#[path = "agreed_tests.rs"]
mod tests;
