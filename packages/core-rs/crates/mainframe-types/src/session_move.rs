//! Moving a chat to another worker or person: the limit both sides keep, and
//! the request an agent makes for its own chat. Only the owner confirms one.

use serde::{Deserialize, Serialize};

/// The largest set of Git changes a move may carry.
pub const MAX_MOVE_BYTES: usize = 50 * 1024 * 1024;
pub const MAX_MOVE_REASON_CHARS: usize = 500;
pub const MAX_MOVE_NEXT_STEP_CHARS: usize = 2_000;
/// The most new files one move can leave out.
pub const MAX_MOVE_LEAVE_OUT: usize = 200;

/// Where a moved chat went, on its read-only original.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MovedTo {
    /// `worker:`, `workspace:` or `member:` and the id of the one that has it.
    pub to: String,
    /// The chat it became on the owner's own other worker, once it is there.
    /// It stands for the original in every list from then on.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chat_id: Option<String>,
}

impl crate::chat::Chat {
    /// Whether a chat on the owner's other worker stands for this one, which no list shows any more.
    pub fn is_replaced(&self) -> bool {
        self.moved.as_ref().is_some_and(|to| to.chat_id.is_some())
    }
}

/// How many of the files that came along the note names.
pub const NAMED_FILES: usize = 3;

/// Where a moved chat came from and what it brought, for the note that opens it.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MovedFrom {
    /// The link of the owner's own worker it left. Each client knows its name.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub worker: Option<String>,
    /// The member who handed it over.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub person: Option<String>,
    pub commits: usize,
    /// The first [`NAMED_FILES`] of `file_count` files with uncommitted changes.
    pub files: Vec<String>,
    pub file_count: usize,
    /// The branch it got here, where that isn't the name it had.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    /// New files that stayed behind because the owner left them out.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub left_out: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MoveTargetKind {
    Worker,
    Member,
}

/// A destination as the agent named it. The desktop resolves the name, since
/// the daemon knows neither the owner's other workers nor the members.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct MoveTarget {
    pub kind: MoveTargetKind,
    pub name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MoveRequestStatus {
    Pending,
    /// A newer message in the chat overtook it.
    Withdrawn,
    /// The owner chose Not now.
    Declined,
    Accepted,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewMoveRequest {
    pub target: Option<MoveTarget>,
    pub reason: String,
    pub next_step: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveRequest {
    pub id: String,
    pub chat_id: String,
    pub target: Option<MoveTarget>,
    pub reason: String,
    /// What the agent does first once its chat runs on another of the owner's workers.
    pub next_step: Option<String>,
    pub status: MoveRequestStatus,
    pub created_at: String,
    pub decided_at: Option<String>,
}

/// Why Git could not reach or copy a remote with a worker's own sign-in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GitRemoteFailure {
    NoAccess,
    Offline,
    FolderNotEmpty,
    /// The folder cannot hold a clone, for example because a file is in the way.
    FolderUnavailable,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MoveFetchStatus {
    Updated,
    NoRemote,
    Failed,
}

/// How the destination's fetch before a review went. A failure does not stop
/// the review: the destination may already hold what the move needs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveFetch {
    pub status: MoveFetchStatus,
    pub reason: Option<GitRemoteFailure>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ClonePhase {
    Connecting,
    Receiving,
    Resolving,
    CheckingOut,
}

/// `percent` counts within `phase` and is null until Git reports one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloneProgress {
    pub phase: ClonePhase,
    pub percent: Option<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloneFailure {
    pub reason: GitRemoteFailure,
    pub message: String,
}

/// Where a clone stands. `projectId` is the project registered for it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    tag = "status"
)]
pub enum CloneState {
    Running { progress: CloneProgress },
    Done { project_id: String },
    Failed { failure: CloneFailure },
    Cancelled,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectClone {
    pub id: String,
    pub url: String,
    pub folder: String,
    #[serde(flatten)]
    pub state: CloneState,
}

/// What became of a move's next step. A failed one goes out when the move is
/// activated again.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "status")]
pub enum NextStepOutcome {
    Sent,
    Failed { error: String },
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    #[test]
    fn move_contracts_match_the_fixture_the_clients_parse() {
        let fixture: Value =
            serde_json::from_str(include_str!("../tests/fixtures/moves/session-move.json"))
                .unwrap();
        for request in fixture["requests"].as_array().unwrap() {
            let parsed: MoveRequest = serde_json::from_value(request.clone()).unwrap();
            assert_eq!(&serde_json::to_value(parsed).unwrap(), request);
        }
        for clone in fixture["clones"].as_array().unwrap() {
            let parsed: ProjectClone = serde_json::from_value(clone.clone()).unwrap();
            assert_eq!(&serde_json::to_value(parsed).unwrap(), clone);
        }
        for fetch in fixture["fetches"].as_array().unwrap() {
            let parsed: MoveFetch = serde_json::from_value(fetch.clone()).unwrap();
            assert_eq!(&serde_json::to_value(parsed).unwrap(), fetch);
        }
        for step in fixture["nextSteps"].as_array().unwrap() {
            let parsed: NextStepOutcome = serde_json::from_value(step.clone()).unwrap();
            assert_eq!(&serde_json::to_value(parsed).unwrap(), step);
        }
        assert_eq!(
            fixture["limits"],
            json!({
                "bytes": MAX_MOVE_BYTES,
                "reasonChars": MAX_MOVE_REASON_CHARS,
                "nextStepChars": MAX_MOVE_NEXT_STEP_CHARS,
                "leaveOut": MAX_MOVE_LEAVE_OUT
            })
        );
    }
}
