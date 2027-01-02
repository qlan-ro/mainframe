//! The timers a chat's agent set. They live in its provider session and end
//! with it.

use crate::segments::divider::is_divider;
use mainframe_types::chat::{ChatMessage, MessageContent, MessageContentNode};
use serde_json::Value;
use std::collections::HashMap;

const MAX_TITLE_CHARS: usize = 200;
const UNTITLED: &str = "Scheduled work";
const MINUTE_MS: i64 = 60_000;

struct Timer {
    title: String,
    /// What the provider answered, which names a schedule's id.
    answer: String,
    wakeup: bool,
}

/// What still waits for its time at `now_ms`, as far as the conversation tells.
/// A timer set before the last divider ended with that provider session.
pub fn pending(messages: &[ChatMessage], now_ms: i64) -> Vec<String> {
    let divider = messages.iter().rposition(is_divider);
    let messages = &messages[divider.map_or(0, |at| at + 1)..];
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
        // The Claude CLI keeps a delay within these bounds and fires at the next whole minute.
        let due_ms = asked.timestamp_millis() + (seconds.clamp(60.0, 3600.0) * 1000.0) as i64;
        let fires_ms = (due_ms + MINUTE_MS - 1).div_euclid(MINUTE_MS) * MINUTE_MS;
        still_waits(fires_ms, now_ms)
    })
}

/// A timer waits until its turn had a minute to start.
fn still_waits(fires_ms: i64, now_ms: i64) -> bool {
    fires_ms + MINUTE_MS > now_ms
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
    next.is_none_or(|next| still_waits(next.timestamp_millis(), now_ms))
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
        call_at(NOON + minutes * MINUTE, name, input, answer, failed)
    }

    fn call_at(
        at_ms: i64,
        name: &str,
        input: Value,
        answer: &str,
        failed: bool,
    ) -> [ChatMessage; 2] {
        let id = format!("{name}{at_ms}");
        let at = chrono::DateTime::from_timestamp_millis(at_ms).unwrap();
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

    fn once(prompt: &str, minutes: i64) -> Value {
        let at = chrono::DateTime::from_timestamp_millis(NOON + minutes * MINUTE).unwrap();
        let cron = at.with_timezone(&chrono::Local).format("%M %H %d %m *");
        json!({"cron":cron.to_string(),"prompt":prompt,"recurring":false})
    }

    #[test]
    fn names_only_the_timers_that_still_wait() {
        let every = |prompt: &str| json!({"cron":"*/5 * * * *","prompt":prompt});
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
        let mut divider = messages[0].clone();
        divider.id = "segdiv-codex".into();
        let switched = [&messages[..], &[divider], &messages[4..6]].concat();
        assert_eq!(pending(&switched, NOON), ["Watch the queue"]);
        let stop = call(-1, "ScheduleWakeup", json!({"stop":true}), "ok", false);
        let stopped = [&messages[2..4], &stop].concat();
        assert!(pending(&stopped, NOON).is_empty());
    }

    #[test]
    fn a_timer_set_at_44_seconds_waits_until_its_turn_had_time_to_start() {
        let wakes = |seconds: i64| ("ScheduleWakeup", json!({"delaySeconds": seconds}));
        let runs = |minutes: i64| ("CronCreate", once("Once", minutes));
        for (case, (name, input), minute, second, waits) in [
            ("fires at the next whole minute", wakes(1500), 25, 50, true),
            ("its turn still starts", wakes(1500), 26, 50, true),
            ("its turn had time to start", wakes(1500), 27, 0, false),
            ("a short delay lasts a minute", wakes(5), 2, 50, true),
            ("a long delay lasts an hour", wakes(86_400), 62, 0, false),
            ("a one-time cron just ran", runs(26), 26, 50, true),
            ("a one-time cron is over", runs(26), 27, 0, false),
        ] {
            let asked = call_at(NOON + 44_000, name, input, "ok", false);
            let now = NOON + minute * MINUTE + second * 1000;
            assert_eq!(!pending(&asked, now).is_empty(), waits, "{case}");
        }
    }
}
