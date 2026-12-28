//! What the project's Git remote has at this moment, for a hand-off whose
//! destination can't be asked yet. The branches this clone remembers don't
//! count: one deleted or rewritten on the remote names a base nobody can fetch.

use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use mainframe_types::session_move::GitRemoteFailure;

use super::exec::MoveGit;
use super::export::present_commits;
use super::network::{Finished, GitNetwork, run};
use super::remote::remote_name;
use super::repo::{Scratch, inspect};
use super::{ContinuationError, ContinuationResult, DestinationAdvert, MAX_ADVERTISED_TIPS};

const LIST_TIMEOUT: Duration = Duration::from_secs(30);

/// Lists the live branch tips of the remote [`source_remote`](super::source_remote)
/// names, newest first. Empty without a remote or a branch on it.
pub async fn advertise_remote(
    root: &Path,
    network: &GitNetwork,
) -> ContinuationResult<DestinationAdvert> {
    let scratch = Scratch::new()?;
    let git = MoveGit::new(root, &scratch.hooks());
    let object_format = inspect(&git, root).await?.object_format;
    let tips = match remote_name(&git).await? {
        Some(name) => {
            let listed = list_branches(root, network, &scratch, &name).await?;
            let tips = listed.lines().filter_map(|line| line.split('\t').next());
            newest(&git, present_commits(&git, tips).await?).await?
        }
        None => Vec::new(),
    };
    Ok(DestinationAdvert {
        object_format,
        tips,
    })
}

async fn list_branches(
    root: &Path,
    network: &GitNetwork,
    scratch: &Scratch,
    name: &str,
) -> ContinuationResult<String> {
    let answer = scratch.path("branches");
    let mut cmd = network.command(root, &scratch.hooks(), &[]).await;
    cmd.args(["ls-remote", "--heads", "--quiet", "--", name])
        .stdout(Stdio::from(std::fs::File::create(&answer)?));
    let failure = match run(cmd, tokio::time::sleep(LIST_TIMEOUT), |_| {}).await? {
        Finished::Succeeded => return Ok(tokio::fs::read_to_string(&answer).await?),
        Finished::Failed(reason) => reason,
        Finished::Stopped => GitRemoteFailure::Offline,
    };
    tracing::warn!(reason = ?failure, "the Git remote of a hand-off can't be read");
    Err(ContinuationError::RemoteUnreadable(name.to_owned()))
}

async fn newest(git: &MoveGit, tips: Vec<String>) -> ContinuationResult<Vec<String>> {
    if tips.is_empty() {
        return Ok(tips);
    }
    let count = format!("--max-count={MAX_ADVERTISED_TIPS}");
    let args = ["rev-list", "--no-walk=sorted", &count, "--stdin"];
    let sorted = git.run(&args, Some(tips.join("\n").into())).await?;
    let sorted = String::from_utf8_lossy(&sorted);
    Ok(sorted.lines().map(str::to_owned).collect())
}

#[cfg(test)]
mod tests {
    use super::super::test_support::{Fixture, git, write};
    use super::super::{fetch_destination, has_commit, prepare_continuation};
    use super::*;

    async fn commit(dir: &Path, file: &str) -> String {
        write(dir, file, file).await;
        git(dir, &["add", "."]).await;
        git(dir, &["commit", "-q", "-m", file]).await;
        git(dir, &["rev-parse", "HEAD"]).await
    }

    fn network() -> GitNetwork {
        GitNetwork::with_config(vec!["protocol.file.allow=always".into()])
    }

    /// `mac` pushed `feature` to `origin`, which `server` cloned before that.
    async fn pushed() -> (Fixture, std::path::PathBuf, String) {
        let fx = Fixture::new().await;
        let origin = fx.mac.with_file_name("origin.git");
        let parent = origin.parent().unwrap();
        git(parent, &["clone", "-q", "--bare", "mac", "origin.git"]).await;
        for dir in [&fx.mac, &fx.server] {
            let _ = git(dir, &["config", "remote.origin.url", "../origin.git"]).await;
            let refs = "+refs/heads/*:refs/remotes/origin/*";
            git(dir, &["config", "remote.origin.fetch", refs]).await;
        }
        git(&fx.mac, &["checkout", "-q", "-b", "feature"]).await;
        let tip = commit(&fx.mac, "pushed.txt").await;
        git(&fx.mac, &["push", "-q", "-u", "origin", "feature"]).await;
        (fx, origin, tip)
    }

    #[tokio::test]
    async fn a_branch_deleted_on_the_remote_is_no_base_for_a_hand_off() {
        let (fx, origin, tip) = pushed().await;
        let advert = advertise_remote(&fx.mac, &network()).await.unwrap();
        assert_eq!(advert.tips[0], tip);

        git(&origin, &["branch", "-q", "-D", "feature"]).await;
        commit(&fx.mac, "later.txt").await;
        fetch_destination(&fx.mac, &network()).await.unwrap();
        let advert = advertise_remote(&fx.mac, &network()).await.unwrap();
        let review = prepare_continuation(&fx.mac, &advert, &[])
            .await
            .unwrap()
            .review;
        assert_eq!(review.commits.total, 2, "the pushed one travels again");
        fetch_destination(&fx.server, &network()).await.unwrap();
        assert!(has_commit(&fx.server, &review.manifest.base).await.unwrap());
        let remembered = git(&fx.mac, &["rev-parse", "origin/feature"]).await;
        assert_eq!(remembered, tip, "the person's own refs stay");
    }

    #[tokio::test]
    async fn only_the_remote_the_recipient_can_clone_counts() {
        let (fx, origin, _) = pushed().await;
        let parent = origin.parent().unwrap();
        git(parent, &["clone", "-q", "--bare", "mac", "fork.git"]).await;
        git(&fx.mac, &["remote", "add", "fork", "../fork.git"]).await;
        let private = commit(&fx.mac, "private.txt").await;
        git(&fx.mac, &["push", "-q", "fork", "feature"]).await;
        let advert = advertise_remote(&fx.mac, &network()).await.unwrap();
        assert!(!advert.tips.contains(&private));
    }

    #[tokio::test]
    async fn an_unreadable_remote_refuses_the_hand_off() {
        let (fx, origin, _) = pushed().await;
        tokio::fs::remove_dir_all(origin).await.unwrap();
        let refused = advertise_remote(&fx.mac, &network()).await;
        assert!(
            matches!(refused, Err(ContinuationError::RemoteUnreadable(name)) if name == "origin")
        );
        git(&fx.mac, &["remote", "remove", "origin"]).await;
        let advert = advertise_remote(&fx.mac, &network()).await.unwrap();
        assert_eq!(advert.tips, Vec::<String>::new());
    }
}
