//! What a finished run does in the assistant's chat.

use super::*;
use crate::wiring::automation_reports;

#[path = "assistant_automation_long_answer_tests.rs"]
mod long_answer;

type Outcome = Result<AgentOutcome, AgentPortError>;

fn answered(text: &str) -> Outcome {
    Ok(AgentOutcome::Completed {
        final_text: text.into(),
    })
}

impl Desk {
    /// Runs the automation, whose agent ends as `outcome` says, and waits until it ended.
    async fn run(&self, automation: &str, outcome: Outcome) {
        let chat = format!("chat-{}", self.agent.start_count() + 1);
        self.agent.complete(&chat, outcome);
        let run = self.engine.run_manually(automation).await.unwrap();
        let ended = async || {
            let run = self.engine.get_run(&run.id).await.unwrap().unwrap();
            run.finished_at.is_some()
        };
        eventually(ended).await;
    }

    async fn report(&self) {
        automation_reports::report_finished(&self.bots.client.ctx, &self.engine).await;
    }

    fn results(&self) -> Vec<String> {
        let mut sent = self.bots.sent_to(&self.home);
        sent.retain(|text| text.contains("<mainframe-task-result"));
        sent
    }

    /// What Home's Activity lists. It leaves out runs started by hand, so these count as scheduled.
    async fn activity(&self) -> Value {
        let scheduled = "UPDATE automation_runs
             SET checkpoint = json_set(checkpoint, '$.trigger.kind', 'schedule')";
        self.write(scheduled).await;
        let news = self.bots.client.data("GET /api/automation-news", "").await;
        news["news"].clone()
    }

    pub(super) async fn write(&self, sql: &str) {
        let (db, sql) = (&self.bots.client.ctx.core.db, sql.to_owned());
        let done = db.call(move |db| Ok(db.connection().execute_batch(&sql)?));
        done.await.unwrap();
    }

    async fn count(&self, table: &'static str) -> i64 {
        let sql = format!("SELECT COUNT(*) FROM {table}");
        let db = &self.bots.client.ctx.core.db;
        let count = db.call(move |db| Ok(db.connection().query_row(&sql, [], |row| row.get(0))?));
        count.await.unwrap()
    }

    async fn set_steps(&self, id: &str, steps: Value) {
        let route = format!("/api/automations/{id}");
        let made = self.bots.client.data(&format!("GET {route}"), "").await;
        let body = json!({
            "name": made["name"], "scope": made["scope"], "projectId": made["projectId"],
            "definition": { "triggers": made["definition"]["triggers"], "steps": steps },
        });
        self.bots.client.data(&format!("PUT {route}"), body).await;
    }

    fn last_prompt(&self) -> String {
        self.agent.started_requests().pop().unwrap().prompt
    }
}

#[tokio::test]
async fn a_result_comes_back_once() {
    let desk = Desk::start("report-result").await;
    let id = desk.created().await;
    desk.bots.live.end_turn(&desk.home, "success");

    desk.run(&id, answered("Two wait for a review.")).await;
    desk.report().await;
    desk.report().await;
    // As after a crash between telling it and recording that.
    desk.write("DELETE FROM automation_reports").await;
    desk.report().await;
    assert_eq!(desk.count("automation_reports").await, 1);
    let [result] = desk.results().try_into().unwrap();
    assert!(result.contains("status=\"completed\""), "{result}");
    let told = "Your automation \"Check the open PRs\" ran. Always tell the user the result. Its name \
                stands above your reply, so don't say that it ran. If it compares with last time, tell \
                only what is new and leave out what stayed the same, or say in one short sentence that \
                nothing is new.\n\nTwo wait for a review.";
    assert!(result.contains(told), "{result}");
    assert_eq!(desk.activity().await, json!([]));
}

#[tokio::test]
async fn a_run_sees_the_last_answer_told_to_the_same_question() {
    let desk = Desk::start("report-compare").await;
    let id = desk.created().await;
    desk.run(&id, answered("Two wait for a review.")).await;
    assert!(!desk.last_prompt().contains("<last_answer>"));
    desk.report().await;
    let unchanged = "Nothing is new since then. Two wait for a review.";
    desk.run(&id, answered(unchanged)).await;
    let last = desk.last_prompt();
    assert!(
        last.contains("was:\n<last_answer>\nTwo wait for a review.\n</last_answer>"),
        "{last}"
    );
    let today = chrono::Local::now().format("Your last answer, from %A, %B %-d, %Y");
    assert!(last.contains(&today.to_string()), "{last}");
    assert!(last.contains("Give your full answer again"), "{last}");
    desk.report().await;
    let steered = desk.bots.live.steered();
    let told = steered.iter().filter(|(chat, ..)| *chat == desk.home);
    assert_eq!(told.count(), 2, "a result without news is told too");

    desk.run(&id, Err(AgentPortError("the agent stopped".into())))
        .await;
    desk.report().await;
    desk.run(&id, answered("Three wait for a review.")).await;
    let last = desk.last_prompt();
    assert!(last.contains(unchanged), "{last}");

    desk.report().await;
    let drop = "UPDATE delegated_tasks SET delivery = 'dropped' WHERE summary LIKE '%Three wait%'";
    desk.write(drop).await;
    desk.run(&id, answered("Four wait for a review.")).await;
    let last = desk.last_prompt();
    assert!(last.contains(unchanged), "nobody heard of three: {last}");

    let other =
        json!({ "action": "change", "automationId": id, "prompt": "List the open issues." });
    let other = desk.proposes(other).await;
    desk.decide(&other, "accept").await;
    desk.run(&id, answered("One is open.")).await;
    let asked = desk.last_prompt();
    assert!(!asked.contains("<last_answer>"), "{asked}");
}

#[tokio::test]
async fn an_answer_to_other_steps_is_not_there_to_compare_with() {
    let desk = Desk::start("report-steps").await;
    let id = desk.created().await;
    let today = json!({ "token": { "stepId": "builtin", "output": "today" } });
    let ask = |prompt: Value| json!({ "id": "ask", "kind": "ask_agent", "prompt": prompt });
    let ping = json!({ "id": "ping", "kind": "notify", "message": ["Done."] });
    let question = ask(json!(["List what waits."]));
    let filled = ask(json!(["List what waits on ", today]));
    let named = ask(json!(["List what waits on $today."]));
    for (name, before, now) in [
        ("cut down", json!([question, ping]), json!([question])),
        ("a value in the question", json!([filled]), json!([filled])),
        ("a value by its name", json!([named]), json!([named])),
    ] {
        desk.set_steps(&id, before).await;
        desk.run(&id, answered("Two wait for a review.")).await;
        desk.report().await;
        desk.set_steps(&id, now).await;
        desk.run(&id, answered("Three wait for a review.")).await;
        let asked = desk.last_prompt();
        assert!(!asked.contains("<last_answer>"), "{name}: {asked}");
    }
}

#[tokio::test]
async fn activity_lists_a_result_until_the_chat_has_it() {
    let desk = Desk::start("report-delivery").await;
    let id = desk.created().await;
    desk.run(&id, answered("Two wait for a review.")).await;
    desk.report().await;
    for (delivery, listed) in [
        ("owed", 1),
        ("queued", 1),
        ("dropped", 1),
        ("delivered", 0),
        ("acknowledged", 0),
    ] {
        let sql = format!("UPDATE delegated_tasks SET delivery = '{delivery}'");
        desk.write(&sql).await;
        let activity = desk.activity().await;
        assert_eq!(activity.as_array().unwrap().len(), listed, "{delivery}");
    }
}

#[tokio::test]
async fn a_project_that_was_added_again_gets_only_its_new_results() {
    let desk = Desk::start("report-again").await;
    let id = desk.created().await;
    desk.run(&id, answered("Two wait for a review.")).await;
    desk.report().await;
    let remove = format!("DELETE /api/projects/{}", desk.bots.project);
    assert_eq!(desk.bots.client.send(&remove, "").await.0, StatusCode::OK);
    let folder = std::env::temp_dir().join("mf-route-project-report-again");
    let again = json!({ "path": folder });
    let again = desk.bots.client.data("POST /api/projects", again).await;
    assert_eq!(again["id"], json!(desk.bots.project));
    let home = desk.bots.home().await;
    desk.run(&id, answered("Three wait for a review.")).await;
    desk.report().await;
    let sent = desk.bots.sent_to(&home);
    let [told] = sent.as_slice() else {
        panic!("{sent:?}")
    };
    assert!(told.contains("Three wait for a review."), "{told}");
}

#[tokio::test]
async fn results_wait_in_activity_without_a_chat_and_move_to_a_new_coordinator() {
    let desk = Desk::start("report-moves").await;
    let id = desk.created().await;
    let archive = format!("POST /api/chats/{}/archive?deleteWorktree=false", desk.home);
    desk.bots.client.data(&archive, "").await;
    desk.run(&id, answered("Two wait for a review.")).await;
    desk.report().await;
    let waiting = desk.activity().await;
    assert_eq!(waiting[0]["text"], "Two wait for a review.", "{waiting}");

    let next = json!({ "previousId": desk.bots.coordinator().await, "name": "Scout" });
    let replace = format!("POST {}/coordinator", desk.bots.base);
    let scout = desk.bots.client.data(&replace, next).await;
    desk.run(&id, answered("Three wait for a review.")).await;
    assert!(!desk.last_prompt().contains("Two wait"), "nobody heard it");
    desk.report().await;
    let [told] = desk
        .bots
        .sent_to(scout["chatId"].as_str().unwrap())
        .try_into()
        .unwrap();
    assert!(told.contains("Three wait for a review."), "{told}");
    assert_eq!(desk.activity().await, json!([]));
}

#[tokio::test]
async fn a_failed_run_says_so_in_the_chat() {
    let desk = Desk::start("report-failure").await;
    let id = desk.created().await;
    desk.bots.live.end_turn(&desk.home, "success");
    desk.run(&id, Err(AgentPortError("the agent stopped".into())))
        .await;
    desk.report().await;
    let [result] = desk.results().try_into().unwrap();
    assert!(result.contains("status=\"failed\""), "{result}");
    let told = "Your automation \"Check the open PRs\" failed. Tell the user what went wrong.\n\n";
    assert!(result.contains(told), "{result}");
    assert!(result.contains("the agent stopped"), "{result}");
}

#[tokio::test]
async fn a_result_waits_for_the_running_turn() {
    let desk = Desk::start("report-busy").await;
    let id = desk.created().await;
    desk.run(&id, answered("Two wait for a review.")).await;
    desk.report().await;
    assert_eq!(desk.bots.sent_to(&desk.home).len(), 1);
    let steered = desk.bots.live.steered();
    let told = steered
        .iter()
        .filter(|(chat, text, _)| *chat == desk.home && text.contains("Two wait"));
    assert_eq!(told.count(), 1, "{steered:?}");
}

#[tokio::test]
async fn the_daemon_reports_a_run_as_it_ends() {
    let desk = Desk::start("report-live").await;
    let id = desk.created().await;
    desk.bots.live.end_turn(&desk.home, "success");
    automation_reports::spawn(&desk.bots.client.ctx, automation_reports::RETRY);
    desk.run(&id, answered("Two wait for a review.")).await;
    eventually(async || desk.results().len() == 1).await;
}

#[tokio::test]
async fn a_pass_that_failed_is_repeated_without_another_run() {
    let desk = Desk::start("report-retry").await;
    let id = desk.created().await;
    desk.bots.live.end_turn(&desk.home, "success");
    // FAIL keeps what the trigger wrote before it, so the attempt can be waited for.
    desk.write(
        "CREATE TABLE attempts (n INTEGER);
         CREATE TRIGGER broken BEFORE INSERT ON automation_reports BEGIN
           INSERT INTO attempts VALUES (1);
           SELECT RAISE(FAIL, 'broken');
         END;",
    )
    .await;
    automation_reports::spawn(&desk.bots.client.ctx, Duration::from_millis(20));
    desk.run(&id, answered("Two wait for a review.")).await;
    eventually(async || desk.count("attempts").await > 0).await;
    desk.write("DROP TRIGGER broken").await;
    eventually(async || desk.count("automation_reports").await == 1).await;
    assert_eq!(desk.results().len(), 1);
}
