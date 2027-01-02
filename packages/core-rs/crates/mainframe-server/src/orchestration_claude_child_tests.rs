//! A task delegated through the MCP `delegate_task` call to a real `ClaudeAdapter`
//! session, over a scripted CLI that speaks Claude's stream-json.

use std::sync::Arc;
use std::time::Duration;

use mainframe_adapter_claude::adapter::ClaudeAdapter;
use mainframe_orchestration::ports::TaskStore;
use mainframe_runtime::test_support::{poll_until, write_python_script};
use serde_json::json;

use super::support::Handoff;

/// Runs or asks as the real CLI does; see "Approvals while planning" in
/// `docs/research/adapters/claude/PERMISSIONS.md`.
const SCRIPT: &str = r#"import json, os
here = os.path.dirname(os.path.abspath(__file__))
version = open(here + '/version').read()
if '--version' in sys.argv:
    print(version + ' (Claude Code)'); sys.exit(0)
args = sys.argv[1:]
mode = args[args.index('--permission-mode') + 1]
bypass = '--allow-dangerously-skip-permissions' in args and version == '2.1.220'
auto_during_plan = True
def emit(value):
    print(json.dumps({**value, 'session_id': '5b8e2d41-7c3a-4f60-9d12-3e4f5a6b7c8d'}), flush=True)
def turn():
    emit({'type': 'system', 'subtype': 'init', 'permissionMode': mode, 'model': 'claude-opus-5-5',
          'cwd': os.getcwd(), 'tools': ['Bash'], 'slash_commands': []})
    call = {'command': 'touch ran'}
    emit({'type': 'assistant', 'uuid': '10000000-0000-4000-8000-000000000001', 'parent_tool_use_id': None,
          'message': {'id': 'msg_1', 'type': 'message', 'role': 'assistant', 'model': 'claude-opus-5-5',
                      'stop_reason': 'tool_use',
                      'content': [{'type': 'tool_use', 'id': 'toolu_1', 'name': 'Bash', 'input': call}]}})
    if mode == 'bypassPermissions' or (mode == 'plan' and (auto_during_plan or bypass)):
        open(here + '/ran', 'w').close()
    else:
        emit({'type': 'control_request', 'request_id': 'ask-1', 'request': {
            'subtype': 'can_use_tool', 'tool_name': 'Bash', 'tool_use_id': 'toolu_1', 'input': call}})
for line in sys.stdin:
    message = json.loads(line)
    if message.get('type') == 'control_request':
        request = message['request']
        if request['subtype'] == 'apply_flag_settings':
            asked = request['settings'].get('useAutoModeDuringPlan', auto_during_plan)
            auto_during_plan = asked is not False
        reply = {'applied': {'model': 'claude-opus-5-5'}} if request['subtype'] == 'get_settings' else {}
        emit({'type': 'control_response', 'response': {
            'request_id': message['request_id'], 'subtype': 'success', 'response': reply}})
    elif message.get('type') == 'user':
        turn()
"#;

/// Whether the child of an Interactive parent waits for the person before its command.
async fn child_asks_first(version: &str, plan_mode: bool) -> bool {
    let cli = tempfile::tempdir().unwrap();
    let path = |name: &str| cli.path().join(name);
    std::fs::write(path("version"), version).unwrap();
    write_python_script(&path("claude"), SCRIPT).unwrap();

    let h = Handoff::parent(false, None).await;
    let executable = path("claude").to_string_lossy().into_owned();
    let stored = h.ctx.core.db.call(move |d| {
        d.settings
            .set("provider", "claude.executablePath", &executable)
    });
    stored.await.unwrap();
    // The parent keeps its running stub session; chats started now are real ones.
    let registry = &h.ctx.core.adapter_registry;
    registry.register(Arc::new(ClaudeAdapter::default()));
    let task = json!({"task": "Look around", "adapterId": "claude", "planMode": plan_mode});
    h.call(&h.parent, "delegate_task", task).await;
    let task = h.store.by_parent(&h.parent, 10).await.unwrap().remove(0);

    let chats = &h.ctx.chat.chat_manager;
    let asked = || chats.has_pending_permission(&task.child_chat_id);
    let ran = || path("ran").exists();
    let decided = async || asked() || ran();
    poll_until(Duration::from_secs(10), Duration::from_millis(20), decided)
        .await
        .expect("the child reached its command");
    let outcome = (asked(), ran());
    registry.stop_sessions().await;
    assert_ne!(outcome.0, outcome.1, "asked and ran");
    outcome.0
}

#[tokio::test(flavor = "multi_thread")]
async fn a_child_of_an_interactive_chat_asks_before_a_command_even_while_it_plans() {
    for version in ["2.1.220", "2.1.354"] {
        for plan_mode in [false, true] {
            assert!(
                child_asks_first(version, plan_mode).await,
                "Claude Code {version}, plan mode: {plan_mode}"
            );
        }
    }
}
