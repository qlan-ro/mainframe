//! The timers a chat's agent set. They live in the source's provider session,
//! so a move ends them, and the review says so.

use crate::ctx::AppCtx;
use mainframe_types::chat::{ChatMessage, MessageContent, MessageContentNode};
use mainframe_types::time::now_ms;
use serde_json::Value;
use std::collections::HashMap;

const MAX_TITLE_CHARS: usize = 200;
const UNTITLED: &str = "Scheduled work";

struct Timer {
    title: String,
    /// What the provider answered, which names a schedule's id.
    answer: String,
    wakeup: bool,
}

/// The titles of the timers that end with the move of chat `id`. A
/// conversation that can't be read names none.
pub(super) async fn of(ctx: &AppCtx, id: &str) -> Vec<String> {
    match ctx.chat.chat_manager.try_get_messages(id, false).await {
        Ok(messages) => pending(&messages, now_ms()),
        Err(error) => {
            tracing::warn!(chat_id = id, ?error, "reading scheduled work failed");
            Vec::new()
        }
    }
}

/// What still waits for its time at `now_ms`, as far as the conversation tells.
pub(super) fn pending(messages: &[ChatMessage], now_ms: i64) -> Vec<String> {
    let answers = answers(messages);
    let mut timers: Vec<Timer> = Vec::new();
    for message in messages {
        for block in &message.content {
            let MessageContent::Node(MessageContentNode::ToolUse {
                id, name, input, ..
            }) = block
            else {
                continue;
            };
            let Some(answer) = answers.get(id.as_str()) else {
                continue;
            };
            let asked_at = asked_at(message);
            match name.as_str() {
                "ScheduleWakeup" => {
                    timers.retain(|timer| !timer.wakeup);
                    if wakes_after(input, asked_at, now_ms) {
                        timers.push(timer(input, answer, true));
                    }
                }
                "CronCreate" if runs_after(input, asked_at, now_ms) => {
                    timers.push(timer(input, answer, false));
                }
                "CronDelete" => {
                    let deleted = text(input, "id");
                    timers.retain(|timer| {
                        timer.wakeup || deleted.is_empty() || !timer.answer.contains(deleted)
                    });
                }
                _ => {}
            }
        }
    }
    timers.into_iter().map(|timer| timer.title).collect()
}

/// The answers of the calls that succeeded, by call.
fn answers(messages: &[ChatMessage]) -> HashMap<&str, &str> {
    let blocks = messages.iter().flat_map(|message| &message.content);
    blocks
        .filter_map(|block| match block {
            MessageContent::Node(MessageContentNode::ToolResult {
                tool_use_id,
                content,
                is_error: false,
                denied: false,
                ..
            }) => Some((tool_use_id.as_str(), content.as_str())),
            _ => None,
        })
        .collect()
}

fn timer(input: &HashMap<String, Value>, answer: &str, wakeup: bool) -> Timer {
    let named = [text(input, "prompt"), text(input, "reason")];
    let title = named.into_iter().find(|title| !title.is_empty());
    Timer {
        title: title
            .unwrap_or(UNTITLED)
            .chars()
            .take(MAX_TITLE_CHARS)
            .collect(),
        answer: answer.to_owned(),
        wakeup,
    }
}

fn text<'a>(input: &'a HashMap<String, Value>, key: &str) -> &'a str {
    let value = input.get(key).and_then(Value::as_str);
    value.unwrap_or_default().trim()
}

fn asked_at(message: &ChatMessage) -> Option<chrono::DateTime<chrono::FixedOffset>> {
    chrono::DateTime::parse_from_rfc3339(&message.timestamp).ok()
}

type AskedAt = Option<chrono::DateTime<chrono::FixedOffset>>;

/// A time this can't work out counts as still to come: naming a finished
/// timer is better than ending one unannounced.
fn wakes_after(input: &HashMap<String, Value>, asked_at: AskedAt, now_ms: i64) -> bool {
    if input.get("stop").and_then(Value::as_bool) == Some(true) {
        return false;
    }
    let delay = input.get("delaySeconds").and_then(Value::as_f64);
    asked_at.zip(delay).is_none_or(|(asked, seconds)| {
        asked
            .timestamp_millis()
            .saturating_add((seconds * 1000.0) as i64)
            > now_ms
    })
}

fn runs_after(input: &HashMap<String, Value>, asked_at: AskedAt, now_ms: i64) -> bool {
    if input.get("recurring").and_then(Value::as_bool) != Some(false) {
        return true;
    }
    let next = asked_at.and_then(|asked| {
        let cron: croner::Cron = text(input, "cron").parse().ok()?;
        let local = asked.with_timezone(&chrono::Local);
        cron.find_next_occurrence(&local, false).ok()
    });
    next.is_none_or(|next| next.timestamp_millis() > now_ms)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const NOON: i64 = 1_800_000_000_000;
    const MINUTE: i64 = 60_000;

    fn call(
        minutes: i64,
        name: &str,
        input: Value,
        answer: &str,
        failed: bool,
    ) -> [ChatMessage; 2] {
        let id = format!("{name}{minutes}");
        let at = chrono::DateTime::from_timestamp_millis(NOON + minutes * MINUTE).unwrap();
        let message = |role: &str, content: Value| {
            serde_json::from_value(json!({"id":id,"chatId":"c","type":role,
                "content":[content],"timestamp":at.to_rfc3339()}))
            .unwrap()
        };
        [
            message(
                "assistant",
                json!({"type":"tool_use","id":id,"name":name,"input":input}),
            ),
            message(
                "tool_result",
                json!({"type":"tool_result","toolUseId":id,"content":answer,"isError":failed}),
            ),
        ]
    }

    fn wakeup(minutes: i64, prompt: &str, seconds: i64) -> [ChatMessage; 2] {
        let input = json!({"prompt":prompt,"delaySeconds":seconds});
        call(minutes, "ScheduleWakeup", input, "ok", false)
    }

    #[test]
    fn names_only_the_timers_that_still_wait() {
        let every = |prompt: &str| json!({"cron":"*/5 * * * *","prompt":prompt});
        let once = |prompt: &str, minutes: i64| {
            let at = chrono::DateTime::from_timestamp_millis(NOON + minutes * MINUTE).unwrap();
            let cron = at.with_timezone(&chrono::Local).format("%M %H %d %m *");
            json!({"cron":cron.to_string(),"prompt":prompt,"recurring":false})
        };
        let messages = [
            wakeup(-60, "Replaced", 3600 * 3),
            wakeup(-10, "Check the build", 1200),
            call(
                -50,
                "CronCreate",
                every("Watch the queue"),
                "Scheduled job aa11",
                false,
            ),
            call(
                -49,
                "CronCreate",
                every("Deleted"),
                "Scheduled job bb22",
                false,
            ),
            call(-48, "CronCreate", every("Never ran"), "Too many jobs", true),
            call(
                -47,
                "CronCreate",
                once("Already ran", -20),
                "Scheduled job cc33",
                false,
            ),
            call(
                -46,
                "CronCreate",
                once("Tonight", 90),
                "Scheduled job dd44",
                false,
            ),
            call(-5, "CronDelete", json!({"id":"bb22"}), "Deleted", false),
        ]
        .concat();
        assert_eq!(
            pending(&messages, NOON),
            ["Check the build", "Watch the queue", "Tonight"]
        );
        let later = NOON + 11 * MINUTE;
        assert_eq!(pending(&messages, later), ["Watch the queue", "Tonight"]);
        let stop = call(-1, "ScheduleWakeup", json!({"stop":true}), "ok", false);
        let stopped = [&messages[2..4], &stop].concat();
        assert!(pending(&stopped, NOON).is_empty());
    }
}
