use chrono::{Duration, Local};
use serde_json::{Value, json};

use super::*;
use crate::routes::automations_test_support::{AutomationsHarness, automations_ctx, notify_body};
use crate::routes::route_test_support::{create_project, new_chat};

async fn schedule(app: &AutomationsHarness, name: &str, hours: i64) {
    let at = (Local::now() + Duration::hours(hours)).format("%Y-%m-%dT%H:%M");
    let once = json!({"id": "t1", "kind": "schedule", "onMissed": "skip",
        "schedule": {"type": "once", "at": at.to_string()}});
    app.create(notify_body(name, json!([once]))).await;
}

async fn asked(app: &AutomationsHarness) -> Value {
    let (status, work) = app.client.send("GET /api/quit-work", "").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(work["pid"], std::process::id());
    work
}

#[tokio::test]
async fn only_the_next_automation_within_twelve_hours_is_named() {
    let app = automations_ctx().await;
    schedule(&app, "Weekly", 13).await;
    let work = asked(&app).await;
    assert_eq!(
        (&work["automation"], &work["sessions"]),
        (&Value::Null, &json!([]))
    );
    schedule(&app, "Later", 11).await;
    schedule(&app, "Dependency report", 2).await;
    assert_eq!(asked(&app).await["automation"]["name"], "Dependency report");
}

#[tokio::test]
async fn working_chats_are_named_as_the_sessions_the_person_sees() {
    let app = automations_ctx().await;
    let ctx = &app.client.ctx;
    let project = create_project(ctx, "atlas-web").await;
    let project_id = project.id.clone();
    let create = move |db: &mainframe_db::DatabaseManager| {
        let mut ids: Vec<String> = Vec::new();
        for (title, of) in [("Upgrade", None), ("A task", Some(0)), ("Checkout", None)] {
            let id = db.chats.create(&new_chat(&project_id))?.id;
            let parent = of.map(|at: usize| &ids[at]);
            db.connection().execute(
                "UPDATE chats SET title = ?1, parent_chat_id = ?2, created_by_chat_id = ?2 WHERE id = ?3",
                (title, parent, &id),
            )?;
            ids.push(id);
        }
        Ok(ids)
    };
    let ids = ctx.core.db.call(create).await.unwrap();
    let rows = working_sessions(ctx, ids.into_iter().collect())
        .await
        .unwrap();
    let row = |title: &str| Working {
        title: title.into(),
        project: Some(project.name.clone()),
    };
    assert_eq!(rows, [row("Checkout"), row("Upgrade")]);
}
