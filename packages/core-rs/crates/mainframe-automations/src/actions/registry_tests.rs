//! The action catalog: the `GET /api/automation-actions` body the editor renders, the static
//! manifest table validation reads, and registry lookups.

use serde_json::{Value, json};

use super::files::FilesReadAction;
use super::manifest::{ActionManifest, ActionOutputType};
use super::registry::ActionRegistry;
use super::{LAUNCH_MANIFESTS, register_all_actions};
use crate::domain::OutputAs::Lines;
use crate::domain::catalog::action_outputs;
use crate::domain::scope::TokenType::{List, Number, Text};

fn launch_registry() -> ActionRegistry {
    let mut registry = ActionRegistry::new();
    register_all_actions(&mut registry).unwrap();
    registry
}

fn authored_catalog() -> Vec<Value> {
    let name = || json!({"type": "string", "minLength": 1});
    let output_as = || json!({"type": "string", "enum": ["text", "lines"]});
    let script_part = |key: &str| {
        json!({
            "type": "object", "properties": {key: {"type": "string"}},
            "required": [key], "additionalProperties": false
        })
    };
    let file_field = || json!({"key": "path", "label": "File", "control": "chip", "placeholder": "~/notes/log.md"});
    let file_write = |id: &str, title: &str, idempotent: bool| {
        json!({
            "id": id, "title": title, "group": "builtin", "auth": "none",
            "paramsSchema": {
                "type": "object",
                "properties": {"path": {"type": "string"}, "content": {"type": "string"}},
                "required": ["path", "content"], "additionalProperties": false
            },
            "fields": [file_field(), {"key": "content", "label": "Text", "control": "chiparea"}],
            "hasOutputAs": false, "outputs": [], "available": true, "idempotent": idempotent
        })
    };
    vec![
        json!({
            "id": "run_command", "title": "Run command", "group": "builtin", "auth": "none",
            "paramsSchema": {
                "type": "object",
                "properties": {
                    "script": {
                        "type": "array", "minItems": 1,
                        "items": {"anyOf": [script_part("literal"), script_part("chip")]}
                    },
                    "runIn": {"type": "string", "enum": ["project root", "worktree", "custom"]},
                    "customPath": {"type": "string"},
                    "outputAs": output_as()
                },
                "required": ["script", "runIn"], "additionalProperties": false
            },
            "fields": [
                {"key": "script", "label": "Script", "control": "code", "placeholder": "pnpm test"},
                {
                    "key": "runIn", "label": "Run in", "control": "select",
                    "options": ["project root", "worktree", "custom"]
                },
                {
                    "key": "customPath", "label": "Path", "control": "chip",
                    "placeholder": "~/code/my-project", "showWhen": {"key": "runIn", "equals": "custom"}
                }
            ],
            "hasOutputAs": true,
            "outputs": [{"name": "output", "type": "text"}, {"name": "exitCode", "type": "number"}],
            "available": true, "idempotent": false
        }),
        file_write("files.append", "Append to file", false),
        file_write("files.write", "Write file (overwrite)", true),
        json!({
            "id": "files.read", "title": "Read file", "group": "builtin", "auth": "none",
            "paramsSchema": {
                "type": "object",
                "properties": {"path": {"type": "string"}, "outputAs": output_as()},
                "required": ["path"], "additionalProperties": false
            },
            "fields": [file_field()],
            "hasOutputAs": true, "outputs": [{"name": "content", "type": "text"}],
            "available": true, "idempotent": true
        }),
        json!({
            "id": "http.request", "title": "HTTP request", "group": "builtin", "auth": "token",
            "paramsSchema": {
                "type": "object",
                "properties": {
                    "method": {
                        "type": "string", "enum": ["GET", "POST", "PUT", "PATCH", "DELETE"],
                        "default": "GET"
                    },
                    "url": {"type": "string", "format": "uri"},
                    "headers": {"type": "object", "additionalProperties": {"type": "string"}},
                    "body": {"anyOf": [{"type": "string"}, {"type": "object"}, {"type": "array"}]},
                    "timeoutMs": {"type": "integer", "minimum": 1, "maximum": 120000, "default": 30000}
                },
                "required": ["url"], "additionalProperties": false
            },
            "fields": [
                {
                    "key": "method", "label": "Method", "control": "select",
                    "options": ["GET", "POST", "PUT", "PATCH", "DELETE"]
                },
                {
                    "key": "url", "label": "URL", "control": "chip",
                    "placeholder": "https://api.example.com/…"
                },
                {"key": "body", "label": "Body", "control": "chiparea"}
            ],
            "hasOutputAs": false,
            "outputs": [{"name": "status", "type": "number"}, {"name": "body", "type": "text"}],
            "available": true, "idempotent": false
        }),
        json!({
            "id": "github.create_pr", "title": "GitHub: create pull request",
            "group": "connector", "auth": "token", "credentialLabelHint": "github",
            "paramsSchema": {
                "type": "object",
                "properties": {
                    "repo": name(), "title": name(), "body": {"type": "string", "default": ""},
                    "head": name(), "base": name()
                },
                "required": ["repo", "title", "head", "base"], "additionalProperties": false
            },
            "fields": [
                {"key": "repo", "label": "Repository", "control": "text", "placeholder": "org/repo"},
                {"key": "title", "label": "Title", "control": "chip"},
                {"key": "body", "label": "Body", "control": "chiparea"},
                {"key": "head", "label": "Branch", "control": "chip", "placeholder": "feature/…"},
                {"key": "base", "label": "Base branch", "control": "text", "placeholder": "main"}
            ],
            "hasOutputAs": false,
            "outputs": [{"name": "prUrl", "type": "text"}, {"name": "prNumber", "type": "number"}],
            "available": true, "idempotent": false
        }),
        json!({
            "id": "github.list_prs", "title": "GitHub: list my open pull requests",
            "group": "connector", "auth": "token", "credentialLabelHint": "github",
            "paramsSchema": {
                "type": "object",
                "properties": {"author": {"type": "string", "default": "@me"}},
                "additionalProperties": false
            },
            "fields": [{"key": "author", "label": "Author", "control": "text", "placeholder": "@me"}],
            "hasOutputAs": false, "outputs": [{"name": "prs", "type": "list"}],
            "available": true, "idempotent": true
        }),
        json!({
            "id": "notion.add_row", "title": "Notion: add database row",
            "group": "connector", "auth": "token", "credentialLabelHint": "notion",
            "paramsSchema": {
                "type": "object", "properties": {"databaseId": name()},
                "required": ["databaseId"], "additionalProperties": {"type": "string"}
            },
            "fields": [{"key": "databaseId", "label": "Database", "control": "chip"}],
            "hasOutputAs": false, "outputs": [{"name": "pageUrl", "type": "text"}],
            "available": true, "idempotent": false
        }),
        json!({
            "id": "ado.create_item", "title": "Azure DevOps: create work item",
            "group": "connector", "auth": "token", "credentialLabelHint": "ado",
            "paramsSchema": {
                "type": "object",
                "properties": {
                    "org": name(), "project": name(), "type": name(), "title": name(),
                    "description": {"type": "string", "default": ""}
                },
                "required": ["org", "project", "type", "title"], "additionalProperties": false
            },
            "fields": [
                {"key": "org", "label": "Organization", "control": "text", "placeholder": "my-org"},
                {"key": "project", "label": "Project", "control": "text", "placeholder": "my-project"},
                {
                    "key": "type", "label": "Type", "control": "select",
                    "options": ["Task", "Bug", "User Story"]
                },
                {"key": "title", "label": "Title", "control": "chip"},
                {"key": "description", "label": "Description", "control": "chiparea"}
            ],
            "hasOutputAs": false,
            "outputs": [{"name": "workItemId", "type": "number"}, {"name": "url", "type": "text"}],
            "available": true, "idempotent": false
        }),
    ]
}

/// Each entry is written out by hand, never copied from the generator's output, so a generator
/// change that alters the editor's form or the replay flag fails here.
#[tokio::test]
async fn the_wire_catalog_is_the_authored_one() {
    let served = serde_json::to_value(launch_registry().wire_catalog().await).unwrap();
    let served = served.as_array().unwrap();
    let authored = authored_catalog();
    let ids = |entries: &[Value]| entries.iter().map(|e| e["id"].clone()).collect::<Vec<_>>();
    assert_eq!(ids(served), ids(&authored));
    for (served, authored) in served.iter().zip(&authored) {
        assert_eq!(served, authored, "{}", authored["id"]);
    }
    // No launch action returns a record, and a no-output action has an empty list, not `none`.
    assert_eq!(json!(ActionOutputType::Record), "record");
    assert!(serde_json::from_value::<ActionOutputType>(json!("none")).is_err());
}

/// Validation never sees the registered actions, so its static table must hold the same manifests.
#[test]
fn validation_reads_the_manifests_the_registry_serves() {
    let table: Vec<ActionManifest> = LAUNCH_MANIFESTS.iter().map(|manifest| manifest()).collect();
    assert_eq!(launch_registry().catalog(), table);
    let command = |output| vec![("output", output), ("exitCode", Number)];
    let response = vec![("status", Number), ("body", Text)];
    for (id, output_as, expected) in [
        ("run_command", None, command(Text)),
        ("run_command", Some(Lines), command(List)),
        ("files.read", Some(Lines), vec![("content", List)]),
        ("http.request", Some(Lines), response),
        ("files.write", None, vec![]),
        ("github.list_prs", None, vec![("prs", List)]),
        ("mcp:server:tool", None, vec![("result", Text)]),
        ("nope.nothing", None, vec![]),
    ] {
        let expected: Vec<_> = expected
            .into_iter()
            .map(|(n, t)| (n.to_string(), t))
            .collect();
        assert_eq!(action_outputs(id, output_as), expected, "{id}");
    }
}

#[test]
fn lookups_fail_loudly_and_an_unknown_action_is_never_replayed() {
    let mut registry = launch_registry();
    for (id, idempotent) in [
        ("files.read", true),
        ("run_command", false),
        ("nope.nothing", false),
    ] {
        assert_eq!(registry.is_idempotent(id), idempotent, "{id}");
    }
    let unknown = registry.resolve("nope.nothing").err().unwrap();
    assert_eq!(unknown.to_string(), "unknown action 'nope.nothing'");
    let duplicate = registry.register(Box::new(FilesReadAction)).unwrap_err();
    assert_eq!(duplicate.to_string(), "duplicate action id 'files.read'");
}
