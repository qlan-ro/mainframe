//! Who may work with which automations.

use super::*;

/// The assistant listed first at `base`, in a running turn: its chat and credential.
async fn assistant_at(bots: &Bots, list: &str, base: &str) -> (String, String) {
    let listed = bots.client.data(&format!("GET {list}"), "").await;
    let id = listed["bots"][0]["id"].as_str().unwrap();
    let route = format!("POST {base}/{id}/conversation");
    let chat = bots.client.data(&route, json!({})).await;
    let chat = chat["id"].as_str().unwrap().to_owned();
    let token = working_token(bots, &chat).await;
    (chat, token)
}

#[tokio::test]
async fn only_an_assistant_gets_the_tools_and_a_coordinator_only_its_project() {
    let desk = Desk::start("schedule-reach").await;
    let id = desk.created().await;
    let elsewhere = create_project(&desk.bots.client.ctx, "schedule-elsewhere").await;
    let tools = desk.bots.mcp(&desk.token, "tools/list", json!({})).await;
    assert!(tools.to_string().contains("automation_propose"));

    let (_, session) = desk.bots.working_session().await;
    let finch = desk.bots.finch().await;
    let (_, specialist) = desk.bots.working(&finch).await;
    for token in [&session, &specialist] {
        let tools = desk.bots.mcp(token, "tools/list", json!({})).await;
        assert!(!tools.to_string().contains("automation_propose"));
        for (tool, args) in [
            ("automation_propose", monday_check()),
            ("automation_list", json!({})),
        ] {
            refused(&desk.tool(token, tool, args).await, "Only a project's");
        }
    }

    let mut other = monday_check();
    other["projectId"] = json!(elsewhere.id);
    let refusal = desk.tool(&desk.token, "automation_propose", other).await;
    refused(&refusal, "only in its own project");

    let base = format!("/api/projects/{}/bots", elsewhere.id);
    let (_, stranger) = assistant_at(&desk.bots, &base, &base).await;
    let list = desk.tool(&stranger, "automation_list", json!({})).await;
    assert_eq!(list["structuredContent"]["automations"], json!([]));
    let delete = json!({ "action": "delete", "automationId": id });
    let delete = desk.tool(&stranger, "automation_propose", delete).await;
    refused(&delete, "No automation");
}

#[tokio::test]
async fn the_personal_assistant_works_in_every_project_but_names_it() {
    let desk = Desk::start("schedule-personal").await;
    let id = desk.created().await;
    let (chat, token) = assistant_at(&desk.bots, "/api/my-work", "/api/my-work").await;
    let list = desk.tool(&token, "automation_list", json!({})).await;
    let listed = &list["structuredContent"]["automations"][0];
    assert_eq!(listed["automationId"], json!(id), "{list}");

    let unnamed = desk
        .tool(&token, "automation_propose", monday_check())
        .await;
    refused(&unnamed, "projectId");
    let elsewhere = create_project(&desk.bots.client.ctx, "schedule-removed")
        .await
        .id;
    let mut named = monday_check();
    named["projectId"] = json!(elsewhere);
    let named = desk.tool(&token, "automation_propose", named).await;
    let named = &named["structuredContent"];
    assert_eq!(named["status"], "pending", "{named}");

    let remove = format!("DELETE /api/projects/{elsewhere}");
    assert_eq!(desk.bots.client.send(&remove, "").await.0, StatusCode::OK);
    let proposal = named["proposalId"].as_str().unwrap();
    let (status, body) = desk.decide_in(&chat, proposal, "accept").await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    assert_eq!(body["error"], "This project was removed.");
    assert_eq!(desk.names().await.len(), 1);
}

#[tokio::test]
async fn a_run_cannot_touch_automations() {
    let desk = Desk::start("schedule-run").await;
    let id = desk.created().await;
    let coordinator = desk.bots.coordinator().await;
    let (chat, token) = desk.bots.working_session().await;
    let as_run = desk.bots.client.ctx.core.db.call(move |db| {
        let db = db.connection();
        let run = "UPDATE chats SET automation_run_id = 'run' WHERE id = ?";
        db.execute(run, [&chat])?;
        let bound = "UPDATE project_bots SET chat_id = ? WHERE id = ?";
        Ok(db.execute(bound, [&chat, &coordinator])?)
    });
    as_run.await.unwrap();
    let off = json!({ "action": "turn_off", "automationId": id });
    for (tool, args) in [
        ("automation_propose", monday_check()),
        ("automation_propose", off),
        ("automation_list", json!({})),
    ] {
        refused(&desk.tool(&token, tool, args).await, "Only a project's");
    }
}
