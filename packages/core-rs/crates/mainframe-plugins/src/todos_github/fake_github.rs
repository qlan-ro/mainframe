//! A `GitHubIssues` double holding issues in memory. It records every call,
//! applies writes to its issues, and can fail, or pause, what it is asked.

use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;

use mainframe_adapter_api::BoxFuture;
use serde_json::{Value, json};
use tokio::sync::oneshot::{Receiver, Sender, channel};

use crate::github_port::{
    CreateIssue, GitHubIssues, GitHubPortError, IssueFieldTimes, IssuePatch, IssueSnapshot, RepoRef,
};

pub(crate) const OWNER: &str = "acme";
pub(crate) const REPO: &str = "widgets";
pub(crate) const CREDENTIAL: &str = "acme-widgets-cred";

pub(crate) fn repo() -> RepoRef {
    RepoRef {
        owner: OWNER.to_string(),
        repo: REPO.to_string(),
    }
}

pub(crate) fn issue_url(number: impl std::fmt::Display) -> String {
    format!("https://github.com/{OWNER}/{REPO}/issues/{number}")
}

#[derive(Default)]
pub(crate) struct FakeGitHub {
    calls: Mutex<Vec<Value>>,
    issues: Mutex<BTreeMap<u64, Result<IssueSnapshot, GitHubPortError>>>,
    renamed_at: Mutex<HashMap<u64, String>>,
    outage: Mutex<Option<GitHubPortError>>,
    update_failure: Mutex<Option<GitHubPortError>>,
    pause: Pause,
    create_pause: Pause,
    update_pause: Pause,
}

type Pause = Mutex<Option<(Sender<()>, Receiver<()>)>>;

/// Arms `slot`: the receiver resolves once the paused call is reached, and
/// the call answers when the sender fires.
fn arm(slot: &Pause) -> (Receiver<()>, Sender<()>) {
    let (reached, waiting) = channel();
    let (resume, resumed) = channel();
    *slot.lock().unwrap() = Some((reached, resumed));
    (waiting, resume)
}

async fn hold(pause: Option<(Sender<()>, Receiver<()>)>) {
    if let Some((reached, resumed)) = pause {
        reached.send(()).unwrap();
        resumed.await.unwrap();
    }
}

impl FakeGitHub {
    /// Sets an issue's `title`, `body`, `state` and `labels`.
    pub(crate) fn put_issue(&self, number: u64, fields: &Value) {
        let text = |key: &str| fields[key].as_str().unwrap().to_string();
        let issue = IssueSnapshot {
            number,
            title: text("title"),
            body: text("body"),
            labels: serde_json::from_value(fields["labels"].clone()).unwrap(),
            state: serde_json::from_value(fields["state"].clone()).unwrap(),
            html_url: issue_url(number),
            updated_at: "2026-01-01T00:00:00Z".to_string(),
        };
        self.issues.lock().unwrap().insert(number, Ok(issue));
    }

    pub(crate) fn edit_issue(&self, number: u64, edit: impl FnOnce(&mut IssueSnapshot)) {
        let mut issues = self.issues.lock().unwrap();
        edit(issues.get_mut(&number).unwrap().as_mut().unwrap());
    }

    pub(crate) fn fail_issue(&self, number: u64, error: &GitHubPortError) {
        let failure = Err(error.clone());
        self.issues.lock().unwrap().insert(number, failure);
    }

    pub(crate) fn set_renamed_at(&self, number: u64, at: &str) {
        let mut renamed_at = self.renamed_at.lock().unwrap();
        renamed_at.insert(number, at.to_string());
    }

    /// Fails listing and creating issues from now on.
    pub(crate) fn fail_everything(&self, error: GitHubPortError) {
        *self.outage.lock().unwrap() = Some(error);
    }

    /// Holds the next `get_issue` open; see [`arm`].
    pub(crate) fn pause_next_get(&self) -> (Receiver<()>, Sender<()>) {
        arm(&self.pause)
    }

    /// Holds the next `create_issue` open; see [`arm`].
    pub(crate) fn pause_next_create(&self) -> (Receiver<()>, Sender<()>) {
        arm(&self.create_pause)
    }

    /// Holds the next `update_issue` open; see [`arm`].
    pub(crate) fn pause_next_update(&self) -> (Receiver<()>, Sender<()>) {
        arm(&self.update_pause)
    }

    /// Fails every `update_issue` with `error` until called with `None`.
    pub(crate) fn fail_updates(&self, error: Option<GitHubPortError>) {
        *self.update_failure.lock().unwrap() = error;
    }

    /// The calls since the last `take_calls`, as `[method, issue number, input]`.
    pub(crate) fn take_calls(&self) -> Vec<Value> {
        std::mem::take(&mut self.calls.lock().unwrap())
    }

    fn record(&self, repo: &RepoRef, credential: &str, call: Value) {
        assert_eq!((repo, credential), (&self::repo(), CREDENTIAL), "{call}");
        self.calls.lock().unwrap().push(call);
    }

    fn read(&self, number: u64) -> Result<IssueSnapshot, GitHubPortError> {
        let issues = self.issues.lock().unwrap();
        issues.get(&number).unwrap().clone()
    }
}

type Answer<'a, T> = BoxFuture<'a, Result<T, GitHubPortError>>;

impl GitHubIssues for FakeGitHub {
    fn list_open_issues(&self, repo: &RepoRef, credential: &str) -> Answer<'_, Vec<IssueSnapshot>> {
        self.record(repo, credential, json!(["list"]));
        let issues = self.issues.lock().unwrap().values().cloned().collect();
        let outage = self.outage.lock().unwrap().clone();
        Box::pin(async { outage.map_or(issues, Err) })
    }

    fn get_issue(
        &self,
        repo: &RepoRef,
        number: u64,
        credential: &str,
    ) -> Answer<'_, IssueSnapshot> {
        self.record(repo, credential, json!(["get", number]));
        let pause = self.pause.lock().unwrap().take();
        Box::pin(async move {
            hold(pause).await;
            self.read(number)
        })
    }

    fn issue_field_times(
        &self,
        repo: &RepoRef,
        number: u64,
        credential: &str,
    ) -> Answer<'_, IssueFieldTimes> {
        self.record(repo, credential, json!(["times", number]));
        let title_at = self.renamed_at.lock().unwrap().get(&number).cloned();
        Box::pin(async {
            Ok(IssueFieldTimes {
                title_at,
                state_at: None,
            })
        })
    }

    fn create_issue(
        &self,
        repo: &RepoRef,
        input: CreateIssue,
        credential: &str,
    ) -> Answer<'_, IssueSnapshot> {
        let number = self.issues.lock().unwrap().len() as u64 + 1;
        self.record(repo, credential, json!(["create", number, input]));
        self.put_issue(
            number,
            &json!({
                "title": input.title, "body": input.body, "labels": input.labels, "state": "open",
            }),
        );
        let outage = self.outage.lock().unwrap().clone();
        let pause = self.create_pause.lock().unwrap().take();
        Box::pin(async move {
            hold(pause).await;
            outage.map_or_else(|| self.read(number), Err)
        })
    }

    fn update_issue(
        &self,
        repo: &RepoRef,
        number: u64,
        patch: IssuePatch,
        credential: &str,
    ) -> Answer<'_, IssueSnapshot> {
        self.record(repo, credential, json!(["update", number, patch]));
        let failure = self.update_failure.lock().unwrap().clone();
        let pause = self.update_pause.lock().unwrap().take();
        if let Some(error) = failure {
            return Box::pin(async { Err(error) });
        }
        self.edit_issue(number, |issue| {
            issue.title = patch.title.unwrap_or_else(|| issue.title.clone());
            issue.body = patch.body.unwrap_or_else(|| issue.body.clone());
            issue.labels = patch.labels.unwrap_or_else(|| issue.labels.clone());
            issue.state = patch.state.unwrap_or(issue.state);
        });
        Box::pin(async move {
            hold(pause).await;
            self.read(number)
        })
    }
}
