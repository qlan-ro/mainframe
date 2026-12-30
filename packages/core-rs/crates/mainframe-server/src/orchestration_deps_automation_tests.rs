use mainframe_orchestration::RpcReply;
use serde_json::{Value, json};

use super::{LaunchWorkspace, NewChat, OrchestrationPort, request, setup};

#[tokio::test]
async fn automation_delegates_are_hidden_from_the_sidebar_but_reachable_unlike_their_root() {
    let (ctx, port, project_id, regular) = setup().await;
    let chats = &ctx.chat.chat_manager;
    let automated = NewChat {
        project_id: project_id.clone(),
        adapter_id: "claude".into(),
        automation_run_id: Some("run-578".into()),
        ..Default::default()
    };
    let root = chats.create_chat(automated).await.unwrap().id;
    let mut lineage = vec![root.clone()];
    for _ in 0..2 {
        let parent = lineage.last().unwrap();
        let mut launch = request(&project_id, parent, LaunchWorkspace::ProjectRoot);
        launch.parent_chat_id = Some(parent.clone());
        let child = port.launch_chat(launch).await.unwrap().id;
        let stored = port.chat(&child).await.unwrap().unwrap();
        assert_eq!(stored.parent_chat_id.as_ref(), Some(parent));
        lineage.push(child);
    }
    let listed = chats
        .list_filtered(Some(&project_id), None, false, false, false)
        .unwrap();
    let listed: Vec<_> = listed.iter().map(|chat| &chat.id).collect();
    assert_eq!(listed, [&regular]);

    let svc = &ctx.chat.orchestration;
    let token = svc.issue_launch(&root, "test-session").await.token;
    let caller = svc.credentials().resolve(token.expose()).unwrap();
    let call = async |name: &str, args: Value| {
        let body = json!({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
            "params": {"name": name, "arguments": args}});
        match svc.handle(&caller, body.to_string().as_bytes()).await {
            RpcReply::Response(reply) if reply.get("error").is_none() => reply["result"].clone(),
            _ => panic!("expected a result from {name}"),
        }
    };
    let child = &lineage[1];
    for (name, args, fails) in [
        ("chat_read", json!({"chatId": child}), false),
        (
            "chat_wait",
            json!({"chatId": child, "timeoutMs": 1000}),
            false,
        ),
        ("chat_read", json!({"chatId": root}), true),
    ] {
        let result = call(name, args).await;
        assert_eq!(result["isError"] == true, fails, "{name}: {result}");
    }
    let result = call("chat_list", json!({})).await;
    let chats = result["structuredContent"]["chats"].as_array().unwrap();
    let shown = [child, &regular, &root].map(|id| chats.iter().any(|chat| chat["chatId"] == **id));
    assert_eq!(shown, [true, true, false], "{chats:?}");
}
