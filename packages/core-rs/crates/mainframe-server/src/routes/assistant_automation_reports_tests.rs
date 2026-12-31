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

    async fn news(&self) -> Value {
        let news = self.bots.client.data("GET /api/automation-news", "").await;
        news["news"].clone()
    }
}

#[tokio::test]
async fn a_result_comes_back_once_and_nothing_new_starts_no_turn() {
    let desk = Desk::start("report-result").await;
    let id = desk.created().await;
    desk.bots.live.end_turn(&desk.home, "success");

    desk.run(&id, answered("Two wait for a review.")).await;
    desk.report().await;
    desk.report().await;
    let [result] = desk.results().try_into().unwrap();
    assert!(result.contains("status=\"completed\""), "{result}");
    assert!(
        result.contains("Your automation \"Check the open PRs\" ran."),
        "{result}"
    );
    assert!(result.contains("Two wait for a review."), "{result}");
    desk.bots.live.end_turn(&desk.home, "success");

    desk.run(&id, answered("Nothing new.")).await;
    desk.report().await;
    assert_eq!(desk.results().len(), 1);
    let quiet = desk.cards().await["quietRuns"].clone();
    assert_eq!(quiet.as_array().unwrap().len(), 1);
    assert_eq!(quiet[0]["name"], "Check the open PRs");
    let asked = desk.agent.started_requests();
    assert!(!asked[0].prompt.contains("Two wait"));
    assert!(asked[1].prompt.contains("Two wait for a review."));
    assert_eq!(desk.news().await, json!([]));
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
    automation_reports::spawn(&desk.bots.client.ctx);
    desk.run(&id, answered("Two wait for a review.")).await;
    eventually(async || desk.results().len() == 1).await;
}
