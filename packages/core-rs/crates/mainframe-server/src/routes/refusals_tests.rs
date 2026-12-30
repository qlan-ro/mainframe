//! What an empty daemon answers: the validation and missing-row refusals of the
//! chat, task, provider and adapter routes, over the mounted app.

use serde_json::json;

use super::route_test_support::RouteClient;
use crate::ctx::AppCtx;

const MALFORMED: &str = r#"
    GET /api/chats?tags=feature,BAD! | | Tag values must match [a-z0-9-]+
    PATCH /api/chats/c/pinned | {} | pinned (boolean) is required
    PATCH /api/chats/c/effort | {"effort":"turbo"} | effort must be a valid level or null
    GET /api/chats/c/tool-result/bad%20id! | | Invalid parameters
    PATCH /api/chats/c/config | {"projectId":"p2"} | projectId cannot be changed
    # The field's presence is refused, so an explicit null counts too.
    PATCH /api/chats/c/config | {"projectId":null} | projectId cannot be changed
    PATCH /api/chats/c/config | {"permissionMode":"turbo"} | Invalid request body
    PATCH /api/chats/c/queue/m | {"content":""} | content is required
    POST /api/chats/c/queue/send-now | {} | messageId is required
    POST /api/chats/bad%20id!/side-chat | | Invalid chat id
    POST /api/chats/c/side-chat | {"foo":1} | Invalid request body
    POST /api/chats/bad%20id!/switch-provider | {"adapterId":"codex"} | Invalid chat id
    POST /api/chats/c/switch-provider | {"adapterId":"../codex"} | Invalid adapterId
    POST /api/chats/c/switch-provider | {"adapterId":"codex","foo":1} | Invalid request body
    POST /api/chats/c/switch-provider | | Invalid request body
    POST /api/chats/c/mentions | {"kind":"nope","name":"x"} | kind must be file or agent
    POST /api/chats/..%2Fx/agent-outbox/ob1 | | Invalid id
    DELETE /api/chats/..%2Fx/agent-outbox/ob1 | | Invalid id
    POST /api/chats/..%2Fx/delegated-tasks/task/cancel | | Invalid id
    GET /api/chats/c/background-tasks/t/output?bytes=0 | | bad request
    GET /api/projects/p/external-sessions?limit=300 | | Invalid query params
    POST /api/projects/p/external-sessions/import | {"sessionId":"bad id!","adapterId":"claude"} | Invalid request body
    POST /api/providers/..%2Fcodex/cli/check | | invalid provider id
    POST /api/providers/a%20b/cli/update | | invalid provider id
"#;

const MISSING: &str = r#"
    GET /api/chats/nope | | Session not found
    # `ultra` is a valid level: the request gets past validation.
    PATCH /api/chats/nope/effort | {"effort":"ultra"} | Session not found
    GET /api/chats/nope/tool-result/abc | | Session not found
    GET /api/chats/nope/session-file?path=a.txt | | Session not found
    GET /api/chats/nope/segments | | Session nope not found
    POST /api/chats/nope/interrupt | | Session not found
    POST /api/chats/nope/resume | | Session not found
    POST /api/chats/nope/resume?waitFor=transcript | | Session not found
    POST /api/chats/nope/discard | | Session not found
    POST /api/chats/nope/native-session/unarchive | | Session not found
    POST /api/chats/nope/recreate-worktree | | Session not found
    POST /api/chats/nope/continue-here | | Session not found
    POST /api/chats/nope/continue-in-project-root | | Session not found
    POST /api/chats/nope/side-chat | | Session nope not found
    POST /api/chats/nope/switch-provider | {"adapterId":"codex"} | Session nope not found
    POST /api/chats/nope/agent-outbox/ob1 | | This sub-agent’s result is no longer waiting
    DELETE /api/chats/nope/agent-outbox/ob1 | | No such pending message
    POST /api/chats/nope/delegated-tasks/task/cancel | | This session has no such sub-agent
    GET /api/chats/nope/background-tasks/t/output | | task not found
    POST /api/chats/nope/background-tasks/t/kill | | task not found
    POST /api/providers/mock-cli/cli/check | | Mainframe can't check or update this provider's program
    POST /api/providers/codex/cli/update | | The provider's program was not found
    GET /api/adapters/ghost/skills?projectPath=/tmp | | Adapter not found or does not support skills
    GET /api/adapters/ghost/agents?projectPath=/tmp | | Adapter not found or does not support agents
"#;

#[tokio::test]
async fn each_route_refuses_malformed_input_missing_rows_and_absent_services() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    client.assert_refused(400, MALFORMED).await;
    let unknown_wait = client.send("POST /api/chats/c/resume?waitFor=unknown", "");
    assert_eq!(unknown_wait.await.0, 400, "an unknown waitFor");
    client.assert_refused(404, MISSING).await;
    let no_engine = "GET /api/automations | | automation service not available";
    client.assert_refused(503, no_engine).await;
    // An import into a missing project must not answer with an unsaved chat.
    let import = r#"POST /api/projects/nope/external-sessions/import | {"sessionId":"abc-123","adapterId":"claude"} | Internal server error"#;
    client.assert_refused(500, import).await;
}

#[tokio::test]
async fn an_empty_daemon_lists_nothing() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    let no_sessions = json!({ "sessions": [], "total": 0, "nextOffset": null });
    for (route, expected) in [
        ("GET /api/adapters", json!([])),
        ("GET /api/providers/cli-status", json!([])),
        ("GET /api/chats/c/background-tasks", json!({ "tasks": [] })),
        ("GET /api/projects/p/external-sessions", no_sessions),
    ] {
        assert_eq!(client.data(route, "").await, expected, "{route}");
    }
}
