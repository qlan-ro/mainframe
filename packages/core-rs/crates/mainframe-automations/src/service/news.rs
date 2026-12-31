//! What automations did by themselves since yesterday, for Home. Each one has
//! at most one row, which goes once the person opens or dismisses it.

use chrono::{Days, Local, NaiveTime};

use super::{AutomationsEngine, EngineError};
use crate::store::{AutomationRecord, RunRecord, RunStatus, RunTriggerKind, StepKind, StepStatus};
use crate::triggers::completion::summarize_run_result;
use mainframe_types::automation::{
    AutomationNews as News, AutomationNewsKind as Kind, AutomationWaitingAgents,
};
use mainframe_types::chat_text::truncate_with_ellipsis;

const LINE_MAX_CHARS: usize = 160;

impl AutomationsEngine {
    /// Failed ones first, then those that did not run, then results, each oldest first.
    pub async fn news(&self) -> Result<Vec<News>, EngineError> {
        let since = self.yesterday();
        let mut news = Vec::new();
        for automation in self.automations.list().await? {
            let after = since.max(automation.news_seen_at);
            let run = self.runs.latest_finished(&automation.id).await?;
            let run = run.filter(|run| run.finished_at.is_some_and(|at| at > after));
            news.extend(news_of(&automation, run.as_ref(), after));
        }
        news.sort_by_key(|row| (row.kind, row.at));
        Ok(news)
    }

    pub async fn mark_news_seen(&self, id: &str) -> Result<(), EngineError> {
        Ok(self.automations.mark_news_seen(id).await?)
    }

    /// The runs whose agent may be asking the person something.
    pub async fn waiting_agents(&self) -> Result<Vec<AutomationWaitingAgents>, EngineError> {
        let mut waiting = Vec::new();
        for run in self.runs.list_live_runs().await? {
            let chat_ids: Vec<_> = run
                .checkpoint
                .steps
                .values()
                .filter(|step| {
                    step.kind == StepKind::AskAgent && step.status == StepStatus::Waiting
                })
                .filter_map(|step| step.chat_id.clone())
                .collect();
            if chat_ids.is_empty() {
                continue;
            }
            if let Some(automation) = self.automations.get(&run.automation_id).await? {
                waiting.push(AutomationWaitingAgents {
                    run_id: run.id,
                    automation_name: automation.name,
                    project_id: automation.project_id,
                    chat_ids,
                });
            }
        }
        Ok(waiting)
    }

    fn yesterday(&self) -> i64 {
        let now = self.clock.now().with_timezone(&Local);
        let day = now.date_naive() - Days::new(1);
        day.and_time(NaiveTime::MIN)
            .and_local_timezone(Local)
            .earliest()
            .map_or(0, |midnight| midnight.timestamp_millis())
    }
}

fn news_of(automation: &AutomationRecord, run: Option<&RunRecord>, after: i64) -> Option<News> {
    let row = |kind, at| News {
        kind,
        automation_id: automation.id.clone(),
        automation_name: automation.name.clone(),
        project_id: automation.project_id.clone(),
        at,
        run_id: None,
        text: None,
        reason: None,
    };
    // The person started such a run, so it is no news to them.
    let by_hand = |run: &RunRecord| run.checkpoint.trigger.kind == RunTriggerKind::Manual;
    let failed = run.is_some_and(|run| run.status == RunStatus::Failed && !by_hand(run));
    let missed = automation.missed.filter(|missed| {
        let done_later = run.is_some_and(|run| run.started_at > missed.due_at);
        missed.due_at > after && !failed && !done_later
    });
    if let Some(missed) = missed {
        return Some(News {
            reason: missed.reason,
            ..row(Kind::Missed, missed.due_at)
        });
    }
    let run = run.filter(|run| !by_hand(run))?;
    let kind = if failed { Kind::Failed } else { Kind::Done };
    Some(News {
        run_id: Some(run.id.clone()),
        text: Some(result_line(run)).filter(|line| !line.is_empty()),
        ..row(kind, run.started_at)
    })
}

/// The last agent's answer, when the run went well.
pub(crate) fn last_answer(run: &RunRecord) -> Option<&str> {
    let answers = run.checkpoint.steps.values();
    answers
        .filter(|step| step.kind == StepKind::AskAgent)
        .max_by_key(|step| step.finished_at)
        .and_then(|step| step.shown_outputs()?.get("result")?.as_str())
        .filter(|_| run.status == RunStatus::Succeeded)
}

/// The error, or the first line of the last agent's answer, or of what the last step gave.
fn result_line(run: &RunRecord) -> String {
    let whole = last_answer(run).map_or_else(|| summarize_run_result(run), str::to_string);
    let line = whole
        .lines()
        .map(|line| {
            line.trim_start_matches(['#', '*', '-', '>', ' '])
                .trim_end()
        })
        .find(|line| line.chars().any(char::is_alphanumeric))
        .unwrap_or_default()
        .replace("**", "");
    // The last step's outputs as JSON say nothing to a person.
    if line.starts_with('{') {
        return String::new();
    }
    truncate_with_ellipsis(&line, LINE_MAX_CHARS)
}
