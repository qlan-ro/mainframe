//! Every action that speaks HTTP, against a fake server: the exact request it sends, how it
//! reports the answer, and the input it refuses without sending anything.

use serde_json::{Value, json};
use wiremock::matchers::any;
use wiremock::{Mock, MockServer, Request, ResponseTemplate};

use crate::USER_AGENT;
use crate::tokens::TokenValue;

use super::ado::AdoCreateItemAction;
use super::github::{GithubCreatePrAction, GithubListPrsAction};
use super::http_action::HttpRequestAction;
use super::notion::NotionAddRowAction;
use super::{Action, ActionCtx};

/// A step with no credential and no worktree, rooted at `project_root`.
pub(super) fn ctx(project_root: &str) -> ActionCtx {
    ActionCtx {
        creds: None,
        credential_label: None,
        idempotency_key: "run-1:step-1".to_string(),
        project_root: Some(project_root.to_string()),
        worktree_path: None,
        files: std::sync::Arc::new(crate::testkit::AnyFile),
    }
}

pub(super) fn action(id: &str, base: &str) -> Box<dyn Action> {
    match id {
        "github.create_pr" => Box::new(GithubCreatePrAction::with_base_url(base)),
        "github.list_prs" => Box::new(GithubListPrsAction::with_base_url(base)),
        "notion.add_row" => Box::new(NotionAddRowAction::with_base_url(base)),
        "ado.create_item" => Box::new(AdoCreateItemAction::with_base_url(base)),
        "http.request" => Box::new(HttpRequestAction::new()),
        other => panic!("no HTTP action '{other}'"),
    }
}

/// `target` is the decoded `METHOD /path?query`, `answer` the server's status and body, and
/// `outcome` the action's outputs or, as a string, its error. An omitted `body` means none is sent.
fn exchanges(server: &str) -> Vec<Value> {
    vec![
        json!({
            "name": "create_pr posts the pull request", "action": "github.create_pr",
            "label": "github", "creds": {"kind": "token", "token": "ghp_1"},
            "params": {
                "repo": "qlan/mainframe", "title": "feat: thing", "body": "does the thing",
                "head": "feat/thing", "base": "main"
            },
            "target": "POST /repos/qlan/mainframe/pulls",
            "headers": {"authorization": "Bearer ghp_1", "accept": "application/vnd.github+json"},
            "body": {
                "title": "feat: thing", "body": "does the thing", "head": "feat/thing", "base": "main"
            },
            "answer": [201, {"html_url": "https://github.com/qlan/mainframe/pull/7", "number": 7}],
            "outcome": {"prUrl": "https://github.com/qlan/mainframe/pull/7", "prNumber": 7.0}
        }),
        json!({
            "name": "a 404 for an app-issued token means the app is not installed",
            "action": "github.create_pr", "label": "github",
            "creds": {"kind": "token", "token": "ghu_1", "expiresAt": 9_999_999_999_999_i64},
            "params": {"repo": "qlan/mainframe", "title": "t", "head": "h", "base": "b"},
            "target": "POST /repos/qlan/mainframe/pulls",
            "body": {"title": "t", "body": "", "head": "h", "base": "b"},
            "answer": [404, "Not Found"],
            "outcome": "GitHub create PR failed: Mainframe isn't installed on 'qlan' — install it at https://github.com/settings/installations"
        }),
        json!({
            "name": "a 404 for a pasted PAT stays the generic failure",
            "action": "github.create_pr", "label": "github",
            "creds": {"kind": "token", "token": "ghp_1"},
            "params": {"repo": "qlan/mainframe", "title": "t", "head": "h", "base": "b"},
            "target": "POST /repos/qlan/mainframe/pulls",
            "body": {"title": "t", "body": "", "head": "h", "base": "b"},
            "answer": [404, "Not Found"],
            "outcome": "GitHub create PR failed (404): Not Found"
        }),
        json!({
            "name": "list_prs searches my open pull requests", "action": "github.list_prs",
            "label": "github", "creds": {"kind": "token", "token": "ghp_1"}, "params": {},
            "target": "GET /search/issues?q=is:pr state:open author:@me&per_page=100&page=1",
            "headers": {"authorization": "Bearer ghp_1"},
            "answer": [200, {"items": [
                {"html_url": "https://gh/pull/1", "title": "one", "number": 1, "user": {"login": "doru"}},
                {"html_url": "https://gh/pull/2", "title": "two", "number": 2, "user": {"login": "ally"}}
            ]}],
            "outcome": {"prs": [
                {"url": "https://gh/pull/1", "title": "one", "number": 1.0, "author": "doru"},
                {"url": "https://gh/pull/2", "title": "two", "number": 2.0, "author": "ally"}
            ]}
        }),
        json!({
            "name": "a github auth failure names the credential", "action": "github.list_prs",
            "label": "github", "creds": {"kind": "token", "token": "stale"},
            "params": {"author": "ally"},
            "target": "GET /search/issues?q=is:pr state:open author:ally&per_page=100&page=1",
            "answer": [401, "Bad credentials"],
            "outcome": "GitHub list PRs failed (401, credential 'github'): Bad credentials"
        }),
        json!({
            "name": "notion sends every column as rich text", "action": "notion.add_row",
            "label": "notion", "creds": {"kind": "token", "token": "notion-token"},
            "params": {"databaseId": "db-1", "Date": "2026-07-12", "Mood": "good"},
            "target": "POST /v1/pages",
            "headers": {
                "authorization": "Bearer notion-token", "notion-version": "2022-06-28",
                "content-type": "application/json"
            },
            "body": {
                "parent": {"database_id": "db-1"},
                "properties": {
                    "Date": {"rich_text": [{"text": {"content": "2026-07-12"}}]},
                    "Mood": {"rich_text": [{"text": {"content": "good"}}]}
                }
            },
            "answer": [200, {"url": "https://notion.so/page-1"}],
            "outcome": {"pageUrl": "https://notion.so/page-1"}
        }),
        json!({
            "name": "a notion auth failure names the credential", "action": "notion.add_row",
            "label": "notion", "creds": {"kind": "token", "token": "stale"},
            "params": {"databaseId": "db-1"}, "target": "POST /v1/pages",
            "body": {"parent": {"database_id": "db-1"}, "properties": {}},
            "answer": [401, "unauthorized"],
            "outcome": "Notion add row failed (401, credential 'notion'): unauthorized"
        }),
        json!({
            "name": "ado posts a JSON patch, with the PAT as basic auth, to a project that is escaped once",
            "action": "ado.create_item",
            "label": "ado", "creds": {"kind": "token", "token": "ado-pat"},
            "params": {
                "org": "My%20Org", "project": "A/B%20#1?", "type": "Task", "title": "Fix the flaky test",
                "description": "details"
            },
            "target": "POST /My%20Org/A%2FB%20%231%3F/_apis/wit/workitems/$Task?api-version=7.1",
            "headers": {
                "authorization": "Basic OmFkby1wYXQ=", "content-type": "application/json-patch+json"
            },
            "body": [
                {"op": "add", "path": "/fields/System.Title", "value": "Fix the flaky test"},
                {"op": "add", "path": "/fields/System.Description", "value": "details"}
            ],
            "answer": [200, {"id": 4242, "_links": {"html": {"href": "https://dev.azure.com/4242"}}}],
            "outcome": {"workItemId": 4242.0, "url": "https://dev.azure.com/4242"}
        }),
        json!({
            "name": "an ado auth failure names the credential", "action": "ado.create_item",
            "label": "ado", "creds": {"kind": "token", "token": "stale"},
            "params": {"org": "o", "project": "p", "type": "Bug", "title": "t"},
            "target": "POST /o/p/_apis/wit/workitems/$Bug?api-version=7.1",
            "body": [
                {"op": "add", "path": "/fields/System.Title", "value": "t"},
                {"op": "add", "path": "/fields/System.Description", "value": ""}
            ],
            "answer": [401, "PAT expired"],
            "outcome": "Azure DevOps create item failed (401, credential 'ado'): PAT expired"
        }),
        json!({
            "name": "http.request sends a JSON body and the idempotency key",
            "action": "http.request",
            "params": {"method": "POST", "url": format!("{server}/hook"), "body": {"title": "hi"}},
            "target": "POST /hook",
            "headers": {"content-type": "application/json", "x-idempotency-key": "run-1:step-1"},
            "body": {"title": "hi"},
            "answer": [200, "created"], "outcome": {"status": 200.0, "body": "created"}
        }),
        json!({
            "name": "the method defaults to GET and the credential is a bearer token",
            "action": "http.request", "label": "api", "creds": {"kind": "token", "token": "sekret"},
            "params": {"url": format!("{server}/ping")},
            "target": "GET /ping", "headers": {"authorization": "Bearer sekret"},
            "answer": [204, ""], "outcome": {"status": 204.0, "body": ""}
        }),
        json!({
            "name": "a string body goes verbatim and an authored Authorization header wins",
            "action": "http.request", "label": "api", "creds": {"kind": "token", "token": "sekret"},
            "params": {
                "method": "PUT", "url": format!("{server}/raw"), "body": "plain payload",
                "headers": {"Authorization": "Basic abc"}
            },
            "target": "PUT /raw", "headers": {"authorization": "Basic abc"}, "body": "plain payload",
            "answer": [200, ""], "outcome": {"status": 200.0, "body": ""}
        }),
        json!({
            "name": "a failed status fails the step with the body", "action": "http.request",
            "params": {"url": format!("{server}/boom")}, "target": "GET /boom",
            "answer": [500, "kaboom"], "outcome": format!("127.0.0.1 answered with an error\nHTTP 500 from {server}/boom: kaboom")
        }),
    ]
}

/// The string itself, or any other value as JSON text.
fn raw(value: &Value) -> String {
    value
        .as_str()
        .map_or_else(|| value.to_string(), str::to_string)
}

fn target_of(request: &Request) -> String {
    let query: Vec<String> = request
        .url
        .query_pairs()
        .map(|(key, value)| format!("{key}={value}"))
        .collect();
    let target = format!(
        "{} {}?{}",
        request.method,
        request.url.path(),
        query.join("&")
    );
    target.trim_end_matches('?').to_string()
}

#[tokio::test]
async fn each_action_sends_one_exact_request_and_reports_the_answer() {
    let server = MockServer::start().await;
    for case in exchanges(&server.uri()) {
        let name = &case["name"];
        server.reset().await;
        let status = case["answer"][0].as_u64().unwrap();
        let response = ResponseTemplate::new(u16::try_from(status).unwrap())
            .set_body_string(raw(&case["answer"][1]));
        Mock::given(any())
            .respond_with(response)
            .mount(&server)
            .await;
        let ctx = ActionCtx {
            creds: serde_json::from_value(case["creds"].clone()).unwrap(),
            credential_label: case["label"].as_str().map(str::to_string),
            ..ctx("/tmp")
        };

        let outcome = match action(case["action"].as_str().unwrap(), &server.uri())
            .execute(&case["params"], &ctx)
            .await
        {
            Ok(outputs) => TokenValue::Record(outputs).to_json(),
            Err(error) => json!(error.0),
        };

        assert_eq!(outcome, case["outcome"], "{name}");
        let requests = server.received_requests().await.unwrap();
        assert_eq!(requests.len(), 1, "{name}");
        assert_eq!(target_of(&requests[0]), case["target"], "{name}");
        let body = String::from_utf8_lossy(&requests[0].body);
        let body = serde_json::from_str(&body).unwrap_or_else(|_| json!(body));
        assert_eq!(&body, case.get("body").unwrap_or(&json!("")), "{name}");
        // GitHub answers 403 to a request without a User-Agent, and reqwest sends none by default.
        let mut headers = case.get("headers").cloned().unwrap_or(json!({}));
        headers["user-agent"] = json!(USER_AGENT);
        for (header, value) in headers.as_object().unwrap() {
            let sent = requests[0]
                .headers
                .get(header)
                .map(|sent| sent.to_str().unwrap());
            assert_eq!(sent, value.as_str(), "{name}: {header}");
        }
    }
}

#[tokio::test]
async fn bad_input_is_refused_before_anything_is_sent() {
    let cases = json!([
        ["github.create_pr", {"repo": "o/r"}, "missing field `title`"],
        ["github.create_pr", {"repo": "o/r", "title": "t", "head": "h", "base": "b", "no": 1}, "field `no`"],
        ["github.create_pr", {"repo": "o/r/pulls/1", "title": "t", "head": "h", "base": "b"}, "'owner/name'"],
        ["github.create_pr", {"repo": "o/..", "title": "t", "head": "h", "base": "b"}, "'owner/name'"],
        ["notion.add_row", {"databaseId": "db-1", "Count": 3}, "expected a string"],
        ["ado.create_item", {"org": "o", "project": "p", "type": "Bug", "title": "t", "no": 1}, "field `no`"],
        ["http.request", {"url": "not a url"}, "'not a url' is not a valid URL"],
        ["http.request", {"url": "http://localhost:1", "timeoutMs": 0}, "between 1 and 120000"],
        ["http.request", {"url": "http://localhost:1", "timeoutMs": 120_001}, "between 1 and 120000"],
        ["http.request", {"url": "http://localhost:1", "timeoutMs": "soon"}, "whole number of milliseconds"],
        ["http.request", {"url": "http://localhost:1", "headers": "Accept: x"}, "a JSON object of strings"],
        ["http.request", {"url": "http://localhost:1", "body": 42}, "body must be a string"],
        ["http.request", {"url": "http://localhost:1", "verb": "GET"}, "unknown field `verb`"],
    ]);
    for case in cases.as_array().unwrap() {
        let id = case[0].as_str().unwrap();
        let outcome = action(id, "http://localhost:1")
            .execute(&case[1], &ctx("/tmp"))
            .await;
        let error = outcome.unwrap_err().0;
        let refused = error.starts_with(&format!("invalid input for '{id}': "));
        assert!(
            refused && error.contains(case[2].as_str().unwrap()),
            "{case}: {error}"
        );
    }
}
