use super::route_test_support::RouteClient;
use mainframe_plugins::attachment_context::{AttachmentUpload, FsAttachmentContext};
use reqwest::StatusCode;
use serde_json::{Value, json};

const PREVIEW: &str = "POST /api/cleanup/preview";
const DELETE: &str = "POST /api/cleanup/delete";

async fn seed(client: &RouteClient, sql: &'static str) {
    client
        .ctx
        .core
        .db
        .call(move |db| {
            db.connection().execute_batch(sql)?;
            Ok(())
        })
        .await
        .unwrap()
}

fn request(scope: &str) -> Value {
    json!({"scope":scope, "days":90, "protectedIds":["open-tab"]})
}

async fn confirmed(client: &RouteClient, scope: &str) -> Value {
    let mut body = request(scope);
    let response = client.data(PREVIEW, &body).await;
    body["preview"] = response["preview"].clone();
    body["confirm"] = json!(true);
    body
}

#[tokio::test]
async fn cleanup_rechecks_pins_and_requires_explicit_confirmation() {
    let (client, _, _) = RouteClient::with_chat().await;
    seed(
        &client,
        "UPDATE chats SET status='archived',updated_at='2001-01-01';
        INSERT INTO chats(id,adapter_id,project_id,status,created_at,updated_at)
        SELECT 'cold',adapter_id,project_id,status,created_at,updated_at FROM chats;
        UPDATE chats SET archived_at='2001-01-01' WHERE status='archived'",
    )
    .await;
    let result = client.data(PREVIEW, request("archived")).await;
    assert_eq!(result["chats"], 1);
    let mut body = request("archived");
    body["preview"] = result["preview"].clone();
    assert_eq!(client.send(DELETE, &body).await.0, StatusCode::BAD_REQUEST);
    body["confirm"] = json!(true);
    seed(&client, "UPDATE chats SET pinned=1 WHERE id='cold'").await;
    assert_eq!(client.send(DELETE, &body).await.0, StatusCode::CONFLICT);
    seed(&client, "UPDATE chats SET pinned=0").await;
    assert_eq!(client.data(PREVIEW, request("archived")).await["chats"], 1);
}

#[tokio::test]
async fn cleanup_removes_archived_chats_whose_last_turn_was_stopped_or_cut_off() {
    let (client, _, _) = RouteClient::with_chat().await;
    seed(
        &client,
        "INSERT INTO chats(id,adapter_id,project_id,status,created_at,updated_at,queue_pause_reason)
        SELECT v.column1,adapter_id,project_id,v.column2,'2001-01-01','2001-01-01',v.column3
        FROM chats, (VALUES ('stopped','archived','Stopped'),('cut-off','archived','Session ended'),
          ('waiting','archived','Stopped'),('ended','ended','Stopped')) v;
        UPDATE chats SET archived_at='2001-01-01' WHERE status='archived';
        INSERT INTO idle_compaction_queue(uuid,chat_id,payload) VALUES ('q','waiting','{}')",
    )
    .await;
    assert_eq!(client.data(PREVIEW, request("archived")).await["chats"], 2);
    let body = confirmed(&client, "archived").await;
    assert_eq!(client.data(DELETE, body).await["chats"], 2);
    client.data("GET /api/chats/waiting", "").await;
    assert_eq!(client.data(PREVIEW, request("ended")).await["chats"], 0);
}

#[tokio::test]
async fn cleanup_keeps_a_chat_that_waits_for_its_recipient() {
    let (client, _, _) = RouteClient::with_chat().await;
    seed(
        &client,
        "INSERT INTO chats(id,adapter_id,project_id,status,created_at,updated_at)
        SELECT 'cold',adapter_id,project_id,'archived','2001-01-01','2001-01-01' FROM chats;
        UPDATE chats SET archived_at='2001-01-01' WHERE id='cold';
        INSERT INTO outgoing_handoffs(chat_id,project_id,owner_id,recipient_id,fingerprint,offer_id,created_at)
        VALUES ('cold','northwind','ana','bo','f','offer','2001-01-01')",
    )
    .await;
    assert_eq!(client.data(PREVIEW, request("archived")).await["chats"], 0);
    seed(&client, "DELETE FROM outgoing_handoffs").await;
    assert_eq!(client.data(PREVIEW, request("archived")).await["chats"], 1);
}

#[tokio::test]
async fn cleanup_preserves_unresolved_references_and_numbers() {
    let (client, _, _) = RouteClient::with_chat().await;
    seed(
        &client,
        "INSERT INTO todos(id,number,title,status,dependencies,created_at,updated_at) VALUES
        ('needed',1,'needed','done','[]','2001-01-01','2001-01-01'),
        ('open',2,'open','open','[1]','2001-01-01','2001-01-01'),
        ('recent',3,'recent','done','[]','2001-01-01',CURRENT_TIMESTAMP),
        ('old',4,'old','done','[]','2001-01-01','2001-01-01')",
    )
    .await;
    let data_dir = &client.ctx.core.data_dir;
    let attachments = data_dir.join("plugins/todos/attachments");
    let store = FsAttachmentContext::new(attachments.clone());
    let attach = async |id: &str, name: &str| {
        let file = AttachmentUpload {
            filename: name.into(),
            mime_type: "image/png".into(),
            data: "cG5n".into(),
        };
        store.save(id, file).await.unwrap();
    };
    attach("old", "a.png").await;
    attach("open", "c.png").await;
    let outdated = confirmed(&client, "todos").await;
    attach("old", "b.pdf").await;
    let (status, _) = client.send(DELETE, outdated).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let preview = client.data(PREVIEW, request("todos")).await;
    assert_eq!(preview["attachments"], 2);
    let body = confirmed(&client, "todos").await;
    assert!(
        attachments.join("old").exists(),
        "a preview deletes nothing"
    );
    assert_eq!(client.data(DELETE, body).await["todos"], 1);
    assert!(!attachments.join("old").exists());
    assert!(attachments.join("open").exists());
    client
        .ctx
        .core
        .db
        .call(|db| {
            let db = db.connection();
            let ids: String = db.query_row(
                "SELECT group_concat(id) FROM (SELECT id FROM todos ORDER BY number)",
                [],
                |r| r.get(0),
            )?;
            assert_eq!(ids, "needed,open,recent");
            let number: i64 =
                db.query_row("SELECT last_number FROM todo_numbers", [], |r| r.get(0))?;
            assert_eq!(number, 4);
            Ok(())
        })
        .await
        .unwrap();
}

const HISTORY:&str="
INSERT INTO automations(id,name,scope,definition,created_at,updated_at)
  VALUES ('a','weekly','global','{}',1,1);
INSERT INTO automation_runs(id,automation_id,status,trigger_dedup_key,checkpoint,started_at,finished_at) VALUES
  ('complete','a','succeeded','fire','{}',1,2),('blocked','a','failed',NULL,'{}',1,2),
  ('live','a','running',NULL,'{}',1,NULL),('empty','a','cancelled',NULL,'{}',1,2);
WITH sample(id,run,parent,status) AS (VALUES
 ('normal',NULL,NULL,'ended'),('root','complete',NULL,'ended'),('child','complete','root','archived'),
 ('open-tab','blocked',NULL,'ended'),('keep','blocked',NULL,'ended'),('working','live',NULL,'ended'),
 ('lost','missing',NULL,'ended'),('newer',NULL,NULL,'active'),('fork-base',NULL,NULL,'ended'),
 ('fork',NULL,'fork-base','active'))
INSERT INTO chats(id,adapter_id,project_id,status,created_at,updated_at,automation_run_id,parent_chat_id)
SELECT id,'claude',(SELECT id FROM projects LIMIT 1),status,'2001-01-01','2001-01-01',run,parent FROM sample;
UPDATE chats SET archived_at='2001-01-01' WHERE id='child';
INSERT INTO delegated_tasks (id,parent_chat_id,child_chat_id,status,depth,delivery,created_at,updated_at)
 VALUES ('t','root','child','completed',1,'delivered','2001-01-01','2001-01-01');";

#[tokio::test]
async fn cleanup_groups_linked_chats_and_detects_missing_runs_by_id() {
    let (client, _, _) = RouteClient::with_chat().await;
    seed(&client, HISTORY).await;
    let ended = client.data(PREVIEW, request("ended")).await;
    assert_eq!(ended["chats"], 1);
    let response = client.data(PREVIEW, request("runs")).await;
    assert_eq!(response["runs"], 2);
    assert_eq!(response["chats"], 2);
    assert_eq!(response["delegated"], 1);
    assert_eq!(response["archived"], 1);
    let body = confirmed(&client, "runs").await;
    seed(&client,"CREATE TRIGGER fail_delete BEFORE DELETE ON automation_runs BEGIN SELECT RAISE(ABORT,'abort'); END;").await;
    assert_eq!(
        client.send(DELETE, &body).await.0,
        StatusCode::INTERNAL_SERVER_ERROR
    );
    seed(&client, "DROP TRIGGER fail_delete").await;
    assert_eq!(client.data(DELETE, body).await["chats"], 2);
    client
        .ctx
        .core
        .db
        .call(|db| {
            let fire: String = db.connection().query_row(
                "SELECT trigger_dedup_key FROM retired_triggers WHERE automation_id='a'",
                [],
                |r| r.get(0),
            )?;
            assert_eq!(fire, "fire");
            Ok(())
        })
        .await
        .unwrap();
    let orphan = confirmed(&client, "orphans").await;
    assert_eq!(client.data(DELETE, orphan).await["chats"], 1);
    for id in ["root", "child", "lost"] {
        assert_eq!(
            client.send(&format!("GET /api/chats/{id}"), "").await.0,
            StatusCode::NOT_FOUND
        );
    }
    for id in [
        "keep",
        "open-tab",
        "normal",
        "fork-base",
        "working",
        "fork",
        "newer",
    ] {
        client.data(&format!("GET /api/chats/{id}"), "").await;
    }
}

#[tokio::test]
async fn a_started_session_is_cleaned_up_as_an_ordinary_one_once_its_report_is_over() {
    let (client, _, _) = RouteClient::with_chat().await;
    seed(
        &client,
        "INSERT INTO chats(id,adapter_id,project_id,status,created_at,updated_at)
        SELECT v.column1,adapter_id,project_id,'active','2001-01-01','2001-01-01'
        FROM chats, (VALUES ('starter'),('started')) v;
        INSERT INTO delegated_tasks(id,parent_chat_id,child_chat_id,role,status,depth,delivery,created_at,updated_at)
        VALUES ('r1','starter','started','session','completed',0,'delivered','2001-01-01','2001-01-01'),
        ('r2','starter','started','session','completed',0,'delivered','2001-01-01','2001-01-01')",
    )
    .await;
    assert_eq!(client.data(PREVIEW, request("delegated")).await["chats"], 0);
    seed(
        &client,
        "UPDATE chats SET status='ended' WHERE id LIKE 'start%'",
    )
    .await;
    assert_eq!(client.data(PREVIEW, request("ended")).await["chats"], 2);
    seed(
        &client,
        "UPDATE delegated_tasks SET status='running' WHERE id='r2'",
    )
    .await;
    assert_eq!(client.data(PREVIEW, request("ended")).await["chats"], 0);
}

#[tokio::test]
async fn a_newly_archived_old_session_gets_the_full_retention_period() {
    let (client, _, _) = RouteClient::with_chat().await;
    seed(
        &client,
        "INSERT INTO chats(id,adapter_id,project_id,status,created_at,updated_at)
        SELECT 'cold',adapter_id,project_id,'active','2001-01-01','2001-01-01' FROM chats;
        UPDATE chats SET status='archived' WHERE id='cold'",
    )
    .await;
    assert_eq!(client.data(PREVIEW, request("archived")).await["chats"], 0);
    seed(
        &client,
        "UPDATE chats SET archived_at='2001-01-01' WHERE id='cold'",
    )
    .await;
    assert_eq!(client.data(PREVIEW, request("archived")).await["chats"], 1);
    seed(
        &client,
        "UPDATE chats SET updated_at=CURRENT_TIMESTAMP WHERE id='cold'",
    )
    .await;
    assert_eq!(client.data(PREVIEW, request("archived")).await["chats"], 0);
    seed(
        &client,
        "UPDATE chats SET status='active', updated_at='2001-01-01' WHERE id='cold';
        UPDATE chats SET status='archived' WHERE id='cold'",
    )
    .await;
    assert_eq!(client.data(PREVIEW, request("archived")).await["chats"], 0);
}
