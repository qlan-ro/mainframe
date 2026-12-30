//! Where one worker lives on a server: the login, and the folder that holds
//! its release, data and, for a project worker, its own home.

use serde::{Deserialize, Serialize};

use super::error::WorkerError;
use super::target::SshTarget;

/// Folders relative to the login's home. The scripts derive the same paths.
const PERSONAL_ROOT: &str = ".mainframe-personal-worker";
const PROJECT_ROOTS: &str = ".mainframe-project-workers";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Site {
    pub target: SshTarget,
    /// The public ID of a project worker; `None` for the personal worker.
    pub project_worker: Option<String>,
}

impl Site {
    pub fn root(&self) -> String {
        match &self.project_worker {
            Some(id) => format!("{PROJECT_ROOTS}/{id}"),
            None => PERSONAL_ROOT.to_string(),
        }
    }

    /// Script arguments, led by the ones that pick a project worker's folder.
    pub fn script_args<'a>(&'a self, args: &[&'a str]) -> Vec<&'a str> {
        let mut all = match &self.project_worker {
            Some(id) => vec!["project", id.as_str()],
            None => Vec::new(),
        };
        all.extend_from_slice(args);
        all
    }
}

/// The ID this Mac gives a project worker. It names a folder on the server.
pub fn valid_project_worker(id: &str) -> bool {
    id.len() == 32
        && id
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// The Cloud records one member's workspace answers for. Holds no secret.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Workspace {
    pub project_id: String,
    pub worker_id: String,
    pub workspace_id: String,
    pub cloud_url: String,
}

/// Whether a server can use `url` as its Cloud address. It reaches the login's
/// shell as an argument, so only plain characters pass.
pub fn valid_cloud_url(url: &str) -> bool {
    let host = url.strip_prefix("https://").unwrap_or_default();
    (1..=253).contains(&host.len())
        && host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b':'))
}

impl Workspace {
    /// These reach the login's shell as arguments, so only plain characters pass.
    pub fn validate(&self) -> Result<(), WorkerError> {
        let ids = [&self.project_id, &self.worker_id, &self.workspace_id];
        let ok = ids.iter().all(|id| {
            (1..=128).contains(&id.len())
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        }) && valid_cloud_url(&self.cloud_url);
        if ok {
            Ok(())
        } else {
            Err(WorkerError::InvalidWorkspace)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_ids_and_an_https_origin_reach_the_servers_shell() {
        let good = Workspace {
            project_id: "studio".into(),
            worker_id: "V1StGXR8_Z5jdHi6B-myT".into(),
            workspace_id: "w".into(),
            cloud_url: "https://cloud.example.com".into(),
        };
        assert_eq!(good.validate(), Ok(()));
        for bad in [
            Workspace {
                project_id: "a;id".into(),
                ..good.clone()
            },
            Workspace {
                worker_id: String::new(),
                ..good.clone()
            },
            Workspace {
                workspace_id: "$(id)".into(),
                ..good.clone()
            },
            Workspace {
                cloud_url: "http://cloud.example.com".into(),
                ..good.clone()
            },
            Workspace {
                cloud_url: "https://cloud.example.com/;id".into(),
                ..good.clone()
            },
            Workspace {
                cloud_url: "https://".into(),
                ..good.clone()
            },
        ] {
            assert_eq!(
                bad.validate(),
                Err(WorkerError::InvalidWorkspace),
                "{bad:?}"
            );
        }
        assert!(valid_project_worker(&"0a".repeat(16)));
        for bad in ["", "../../etc", &"0A".repeat(16), &"a".repeat(31)] {
            assert!(!valid_project_worker(bad), "{bad}");
        }
    }
}
