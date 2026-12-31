//! What a finished run does in the assistant's chat.

use super::*;
use crate::wiring::automation_reports;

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

    async fn write(&self, sql: &'static str) {
        let db = &self.bots.client.ctx.core.db;
        let done = db.call(move |db| Ok(db.connection().execute_batch(sql)?));
        done.await.unwrap();
    }

    async fn count(&self, table: &'static str) -> i64 {
        let sql = format!("SELECT COUNT(*) FROM {table}");
        let db = &self.bots.client.ctx.core.db;
        let count = db.call(move |db| Ok(db.connection().query_row(&sql, [], |row| row.get(0))?));
        count.await.unwrap()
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
                stands above your reply, so don't say that it ran. If nothing is new, say only that, \
                in one short sentence.\n\nTwo wait for a review.";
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
    desk.run(&id, answered("Nothing is new since then.")).await;
    let last = desk.last_prompt();
    assert!(
        last.contains("was:\n<last_answer>\nTwo wait for a review.\n</last_answer>"),
        "{last}"
    );
    let today = chrono::Local::now().format("Your last answer, from %A, %B %-d, %Y");
    assert!(last.contains(&today.to_string()), "{last}");
    desk.report().await;
    let steered = desk.bots.live.steered();
    let told = steered.iter().filter(|(chat, ..)| *chat == desk.home);
    assert_eq!(told.count(), 2, "a result without news is told too");

    desk.run(&id, Err(AgentPortError("the agent stopped".into())))
        .await;
    desk.report().await;
    desk.run(&id, answered("Three wait for a review.")).await;
    let last = desk.last_prompt();
    assert!(last.contains("Nothing is new since then."), "{last}");
    assert!(!last.contains("Two wait"), "{last}");

    let other =
        json!({ "action": "change", "automationId": id, "prompt": "List the open issues." });
    let other = desk.proposes(other).await;
    desk.decide(&other, "accept").await;
    desk.run(&id, answered("One is open.")).await;
    let asked = desk.last_prompt();
    assert!(!asked.contains("<last_answer>"), "{asked}");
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
