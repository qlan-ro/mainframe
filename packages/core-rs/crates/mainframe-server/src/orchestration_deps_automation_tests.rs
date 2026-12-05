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
    let listed = port.list_chats(&project_id, false).await.unwrap();
    assert_eq!(
        listed.into_iter().map(|chat| chat.id).collect::<Vec<_>>(),
        vec![regular]
    );
}
