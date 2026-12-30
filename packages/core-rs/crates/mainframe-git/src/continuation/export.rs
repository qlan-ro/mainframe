//! The source side: advertise destination tips, review and export a
//! session's checkout, and recheck that it has not changed since review.

use std::path::Path;

use super::branch::original;
use super::capture::{Snapshot, commit_snapshot, snapshot};
use super::exec::{MoveGit, is_exit_one};
use super::guard::reject_special_entries;
use super::left_out::{LeaveOut, LeftOut};
use super::receive::BUNDLE_REF;
use super::repo::{RepoLayout, Scratch, head_commit, inspect};
use super::review::{capped, changes, commits, fingerprint, ignored};
use super::secrets;
use super::{
    BundleFile, ContinuationError, ContinuationManifest, ContinuationPayload, ContinuationResult,
    ContinuationReview, DestinationAdvert, FORMAT_VERSION, MAX_ADVERTISED_TIPS,
    PreparedContinuation,
};

/// Lists the destination checkout's branch and remote-tracking tips, newest first.
pub async fn advertise_destination(dest_root: &Path) -> ContinuationResult<DestinationAdvert> {
    let scratch = Scratch::new()?;
    let git = MoveGit::new(dest_root, &scratch.hooks());
    let layout = inspect(&git, dest_root).await?;
    let count = format!("--count={MAX_ADVERTISED_TIPS}");
    let found = git
        .text(&[
            "for-each-ref",
            "--sort=-committerdate",
            &count,
            "--format=%(objectname)",
            "refs/heads",
            "refs/remotes",
        ])
        .await?;
    let mut tips: Vec<String> = head_commit(&git).await.ok().into_iter().collect();
    for tip in found.lines() {
        if tips.len() < MAX_ADVERTISED_TIPS && !tips.iter().any(|known| known == tip) {
            tips.push(tip.to_string());
        }
    }
    Ok(DestinationAdvert {
        object_format: layout.object_format,
        tips,
    })
}

/// Whether `commit` is in the repository at `root`.
pub async fn has_commit(root: &Path, commit: &str) -> ContinuationResult<bool> {
    if commit.len() < 40 || !commit.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Ok(false);
    }
    let scratch = Scratch::new()?;
    let git = MoveGit::new(root, &scratch.hooks());
    let object = format!("{commit}^{{commit}}");
    Ok(git.run(&["cat-file", "-e", &object], None).await.is_ok())
}

/// A captured source with its scratch space still alive.
pub(super) struct Captured {
    pub(super) scratch: Scratch,
    pub(super) layout: RepoLayout,
    git: MoveGit,
    pub(super) staged: MoveGit,
    snapshot: Snapshot,
    base: String,
    fingerprint: String,
    pub(super) left_out: LeftOut,
}

pub(super) async fn capture(
    source_root: &Path,
    advert: &DestinationAdvert,
    leave_out: LeaveOut<'_>,
) -> ContinuationResult<Captured> {
    let scratch = Scratch::new()?;
    let git = MoveGit::new(source_root, &scratch.hooks());
    let layout: RepoLayout = inspect(&git, source_root).await?;
    if layout.object_format != advert.object_format {
        return Err(ContinuationError::ObjectFormatMismatch);
    }
    scratch.init(&layout.object_format).await?;
    let (snapshot, left_out, staged) = snapshot(&git, &layout, &scratch, leave_out).await?;
    let base = common_base(&git, &snapshot.head, &advert.tips).await?;
    for tree in [
        &snapshot.head,
        &snapshot.index_tree,
        &snapshot.worktree_tree,
    ] {
        reject_special_entries(&staged, &base, tree).await?;
    }
    let fingerprint = fingerprint(&layout.object_format, &base, &snapshot);
    Ok(Captured {
        scratch,
        layout,
        git,
        staged,
        snapshot,
        base,
        fingerprint,
        left_out,
    })
}

/// Those of `tips` that are commits in this repository.
pub(super) async fn present_commits(
    git: &MoveGit,
    tips: impl Iterator<Item = &str>,
) -> ContinuationResult<Vec<String>> {
    let valid =
        |tip: &&str| matches!(tip.len(), 40 | 64) && tip.bytes().all(|b| b.is_ascii_hexdigit());
    let stdin: Vec<u8> = tips
        .filter(valid)
        .flat_map(|tip| tip.bytes().chain(*b"\n"))
        .collect();
    let checked = git
        .run(
            &["cat-file", "--batch-check=%(objectname) %(objecttype)"],
            Some(stdin),
        )
        .await?;
    Ok(String::from_utf8_lossy(&checked)
        .lines()
        .filter_map(|line| line.strip_suffix(" commit").map(str::to_string))
        .collect())
}

/// The best common ancestor of `head` and the advertised tips the source has.
async fn common_base(git: &MoveGit, head: &str, tips: &[String]) -> ContinuationResult<String> {
    let tips = tips.iter().take(MAX_ADVERTISED_TIPS).map(String::as_str);
    let present = present_commits(git, tips).await?;
    if present.is_empty() {
        return Err(ContinuationError::NoCommonAncestor);
    }
    let mut args = vec!["merge-base", head];
    args.extend(present.iter().map(String::as_str));
    match git.text(&args).await {
        Ok(base) => Ok(base.trim().to_string()),
        Err(error) if is_exit_one(&error) => Err(ContinuationError::NoCommonAncestor),
        Err(error) => Err(error.into()),
    }
}

/// Captures the source without the files in `leave_out`, builds the bundle and
/// the review the member confirms. Changes nothing in the source repository.
pub async fn prepare_continuation(
    source_root: &Path,
    advert: &DestinationAdvert,
    leave_out: &[String],
) -> ContinuationResult<PreparedContinuation> {
    let captured = capture(source_root, advert, LeaveOut::Chosen(leave_out)).await?;
    let prepared = prepare(&captured, &advert.object_format).await?;
    let manifest = &prepared.payload.manifest;
    captured.refuse_committed(manifest, leave_out).await?;
    Ok(prepared)
}

impl Captured {
    /// A file in a commit that travels goes along, whatever the working tree has.
    pub(super) async fn refuse_committed(
        &self,
        manifest: &ContinuationManifest,
        leave_out: &[String],
    ) -> ContinuationResult<()> {
        if leave_out.is_empty() {
            return Ok(());
        }
        let (base, tip) = (&manifest.base, &manifest.worktree_commit);
        let travels = secrets::travelling(&self.staged, base, tip).await?;
        match leave_out.iter().find(|path| travels.contains(*path)) {
            Some(path) => Err(ContinuationError::CannotLeaveOut(path.clone())),
            None => Ok(()),
        }
    }
}

pub(super) async fn prepare(
    captured: &Captured,
    object_format: &str,
) -> ContinuationResult<PreparedContinuation> {
    let manifest = manifest(captured, object_format).await?;
    let bundle = write_bundle(&captured.scratch, &manifest).await?;
    let review = review(captured, manifest.clone(), bundle.bytes()).await?;
    Ok(PreparedContinuation {
        review,
        payload: ContinuationPayload { manifest, bundle },
    })
}

/// A destination review transfers no data and has no bundle size limit.
pub async fn review_checkout(
    root: &Path,
    advert: &DestinationAdvert,
) -> ContinuationResult<ContinuationReview> {
    let captured = capture(root, advert, LeaveOut::NOTHING).await?;
    let manifest = manifest(&captured, &advert.object_format).await?;
    review(&captured, manifest, 0).await
}

async fn manifest(
    captured: &Captured,
    object_format: &str,
) -> ContinuationResult<ContinuationManifest> {
    let (index_commit, worktree_commit) =
        commit_snapshot(&captured.staged, &captured.snapshot).await?;
    Ok(ContinuationManifest {
        version: FORMAT_VERSION,
        object_format: object_format.to_owned(),
        base: captured.base.clone(),
        head: captured.snapshot.head.clone(),
        index_tree: captured.snapshot.index_tree.clone(),
        worktree_tree: captured.snapshot.worktree_tree.clone(),
        index_commit,
        worktree_commit,
        fingerprint: captured.fingerprint.clone(),
    })
}

async fn write_bundle(
    scratch: &Scratch,
    manifest: &ContinuationManifest,
) -> ContinuationResult<BundleFile> {
    let git = scratch.git();
    git.run(&["update-ref", BUNDLE_REF, &manifest.worktree_commit], None)
        .await?;
    let exclude = format!("^{}", manifest.base);
    let create = ["bundle", "create", "-q", "-", BUNDLE_REF, &exclude];
    git.piped(&create, None, BundleFile::temporary).await
}

async fn review(
    captured: &Captured,
    manifest: ContinuationManifest,
    payload_bytes: u64,
) -> ContinuationResult<ContinuationReview> {
    let git = &captured.staged;
    let snapshot = &captured.snapshot;
    let unstaged = changes(git, &snapshot.index_tree, &snapshot.worktree_tree).await?;
    let secrets = secrets::find(git, &manifest.base, &manifest.worktree_commit).await?;
    Ok(ContinuationReview {
        branch: original(&captured.git, &captured.layout.git_dir).await,
        commits: commits(git, &manifest.base, &snapshot.head).await?,
        staged: capped(changes(git, &snapshot.head, &snapshot.index_tree).await?),
        unstaged: capped(unstaged),
        secrets: capped(secrets),
        ignored: ignored(git).await?,
        left_out: capped(captured.left_out.files.clone()),
        payload_bytes,
        manifest,
    })
}

/// Fails with [`ContinuationError::SourceChanged`] unless the source still
/// matches `fingerprint` against the same advert and without the same files.
pub async fn recheck_source(
    source_root: &Path,
    advert: &DestinationAdvert,
    leave_out: &[String],
    fingerprint: &str,
) -> ContinuationResult<()> {
    let captured = capture(source_root, advert, LeaveOut::Chosen(leave_out)).await?;
    if captured.fingerprint != fingerprint {
        return Err(ContinuationError::SourceChanged);
    }
    Ok(())
}
