//! A `GitHubIssues` double holding issues in memory. It records every call,
//! applies writes to its issues, and can fail, or pause, what it is asked.

use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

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
    next_update_error: Mutex<Option<GitHubPortError>>,
    pause: Mutex<Option<(Sender<()>, Receiver<()>)>>,
    drops_labels: AtomicBool,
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
            state_reason: serde_json::from_value(fields["stateReason"].clone()).unwrap(),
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

    pub(crate) fn fail_next_update(&self, error: GitHubPortError) {
        *self.next_update_error.lock().unwrap() = Some(error);
    }

    /// Whether labels sent from now on are ignored, as for an account that
    /// cannot set them.
    pub(crate) fn drop_labels(&self, drop: bool) {
        self.drops_labels.store(drop, Ordering::SeqCst);
    }

    /// Holds the next get, create or update open: the receiver resolves
    /// once it is reached, and it answers when the sender fires.
    pub(crate) fn pause_next_call(&self) -> (Receiver<()>, Sender<()>) {
        let (reached, waiting) = channel();
        let (resume, resumed) = channel();
        *self.pause.lock().unwrap() = Some((reached, resumed));
        (waiting, resume)
    }

    /// The calls since the last `take_calls`, as `[method, issue number, input]`.
    pub(crate) fn take_calls(&self) -> Vec<Value> {
        std::mem::take(&mut self.calls.lock().unwrap())
    }

    fn record(&self, repo: &RepoRef, credential: &str, call: Value) {
        assert_eq!((repo, credential), (&self::repo(), CREDENTIAL), "{call}");
        self.calls.lock().unwrap().push(call);
    }

    /// Waits out the pause that applies to the call being made, if any.
    async fn hold(&self) {
        let pause = self.pause.lock().unwrap().take();
        if let Some((reached, resumed)) = pause {
            reached.send(()).unwrap();
            resumed.await.unwrap();
        }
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
        Box::pin(async move {
            self.hold().await;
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
        let labels = if self.drops_labels.load(Ordering::SeqCst) {
            vec![]
        } else {
            input.labels
        };
        self.put_issue(
            number,
            &json!({ "title": input.title, "body": input.body, "labels": labels, "state": "open" }),
        );
        let outage = self.outage.lock().unwrap().clone();
        Box::pin(async move {
            self.hold().await;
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
        if let Some(error) = self.next_update_error.lock().unwrap().take() {
            return Box::pin(async { Err(error) });
        }
        self.edit_issue(number, |issue| {
            issue.title = patch.title.unwrap_or_else(|| issue.title.clone());
            issue.body = patch.body.unwrap_or_else(|| issue.body.clone());
            if !self.drops_labels.load(Ordering::SeqCst) {
                issue.labels = patch.labels.unwrap_or_else(|| issue.labels.clone());
            }
            if let Some(state) = patch.state {
                issue.state = state;
                issue.state_reason = patch.state_reason;
            }
        });
        Box::pin(async move {
            self.hold().await;
            self.read(number)
        })
    }
}
