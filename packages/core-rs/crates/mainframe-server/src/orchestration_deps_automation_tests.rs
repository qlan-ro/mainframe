use mainframe_orchestration::{Caller, OrchestrationService, RpcReply};
use serde_json::{Value, json};
use std::sync::Arc;

use super::{LaunchWorkspace, NewChat, OrchestrationPort, request, setup};

#[tokio::test]
async fn automation_delegates_stay_out_of_the_default_list() {
    let (ctx, port, project_id, regular) = setup().await;
    let root = ctx
        .chat
        .chat_manager
        .create_chat(NewChat {
            project_id: project_id.clone(),
            adapter_id: "claude".into(),
            automation_run_id: Some("run-578".into()),
            ..Default::default()
        })
        .await
        .unwrap();
    let mut parent = root.id;
    for _ in 0..2 {
        let mut launch = request(&project_id, &parent, LaunchWorkspace::ProjectRoot);
        launch.parent_chat_id = Some(parent.clone());
        let child = port.launch_chat(launch).await.unwrap();
        assert_eq!(
            port.chat(&child.id).await.unwrap().unwrap().parent_chat_id,
            Some(parent)
        );
        parent = child.id;
    }
    let listed = ctx
        .chat
        .chat_manager
        .list_filtered(Some(&project_id), None, false, false, false)
        .unwrap();
    assert_eq!(
        listed.into_iter().map(|chat| chat.id).collect::<Vec<_>>(),
        vec![regular]
    );
}

#[tokio::test]
async fn automation_mcp_can_reach_delegates_but_roots_stay_protected() {
    let (ctx, port, project_id, regular) = setup().await;
    let root = ctx
        .chat
        .chat_manager
        .create_chat(NewChat {
            project_id: project_id.clone(),
            adapter_id: "claude".into(),
            automation_run_id: Some("run-578".into()),
            ..Default::default()
        })
        .await
        .unwrap();
    let mut launch = request(&project_id, &root.id, LaunchWorkspace::ProjectRoot);
    launch.parent_chat_id = Some(root.id.clone());
    let child = port.launch_chat(launch).await.unwrap();
    let svc = &ctx.chat.orchestration;
    let token = svc.issue_launch(&root.id, "test-session").token;
    let caller = svc.credentials().resolve(token.expose()).unwrap();

    for (name, args, fails) in [
        ("chat_read", json!({"chatId":child.id}), false),
        (
            "chat_wait",
            json!({"chatId":child.id,"timeoutMs":1000}),
            false,
        ),
        ("chat_read", json!({"chatId":root.id}), true),
        ("chat_list", json!({}), false),
    ] {
        let reply = call_tool(svc, &caller, name, args).await;
        assert!(reply.get("error").is_none(), "{name}");
        assert_eq!(reply["result"]["isError"] == true, fails, "{name}");
        if name == "chat_list" {
            let chats = reply["result"]["structuredContent"]["chats"]
                .as_array()
                .unwrap();
            assert!(chats.iter().any(|chat| chat["chatId"] == child.id));
            assert!(chats.iter().any(|chat| chat["chatId"] == regular));
            assert!(!chats.iter().any(|chat| chat["chatId"] == root.id));
        }
    }
}

async fn call_tool(
    svc: &Arc<OrchestrationService>,
    caller: &Caller,
    name: &str,
    args: Value,
) -> Value {
    let body = json!({"jsonrpc":"2.0","id":1,"method":"tools/call",
        "params":{"name":name,"arguments":args}});
    let RpcReply::Response(reply) = svc
        .handle(caller, &serde_json::to_vec(&body).unwrap())
        .await
    else {
        panic!("expected an MCP reply")
    };
    reply
}
