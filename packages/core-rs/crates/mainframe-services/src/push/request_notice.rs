use super::{
    BODY_MAX_CHARS, ExpoPushMessage, Inner, PushMessage, PushPriority, PushService,
    TITLE_MAX_CHARS, truncate_with_ellipsis,
};
use mainframe_types::acp::permission::PermissionOptionKind;
use mainframe_types::adapter::ControlRequest;
use serde_json::Value;
use std::collections::{HashSet, VecDeque};

/// The longest command a notification shows whole.
const COMMAND_MAX_CHARS: usize = 80;

pub struct RequestNotice {
    pub id: String,
    pub title: String,
    pub body: String,
    pub category: Option<&'static str>,
    /// The whole command, when the notification can allow it.
    command: Option<String>,
}

/// What a person may decide from the notification alone.
#[derive(Debug, PartialEq, Eq)]
pub enum NoticeChoice<'a> {
    /// Allow this command once, or reject it.
    Command(&'a str),
    Reject,
    /// Only the session shows enough to decide.
    Open,
}

/// `folder` is where the session runs. Whatever the notification does not show
/// must be known here to change nothing, or the request only opens.
pub fn notice_choice<'a>(request: &'a ControlRequest, folder: Option<&str>) -> NoticeChoice<'a> {
    let claude = request.options.is_none();
    match request.tool_name.as_str() {
        "Bash" if claude => command_choice(request, |key, value| match key {
            "description" => value.is_string(),
            "timeout" => value.is_number(),
            _ => false,
        }),
        "command_execution" if answers_once(request) => {
            command_choice(request, |key, value| match key {
                "reason" => value.is_string(),
                "cwd" => folder.is_some() && value.as_str() == folder,
                // Codex's name for the computer it runs on.
                "environmentId" => value == "local",
                _ => false,
            })
        }
        "Edit" | "Write" | "MultiEdit" | "NotebookEdit" if claude => NoticeChoice::Reject,
        "file_change" if answers_once(request) => NoticeChoice::Reject,
        _ => NoticeChoice::Open,
    }
}

/// Codex's own words for one yes and one no. "For the session" is neither.
fn answers_once(request: &ControlRequest) -> bool {
    let offers = |id: &str, kind| {
        request
            .options
            .iter()
            .flatten()
            .any(|option| option.option_id == id && option.kind == kind)
    };
    offers("accept", PermissionOptionKind::AllowOnce)
        && offers("decline", PermissionOptionKind::RejectOnce)
}

fn command_choice(
    request: &ControlRequest,
    harmless: impl Fn(&str, &Value) -> bool,
) -> NoticeChoice<'_> {
    let Some(command) = text(request, "command") else {
        return NoticeChoice::Open;
    };
    let known = |(key, value): (&String, &Value)| key == "command" || harmless(key, value);
    if !request.input.iter().all(known) {
        return NoticeChoice::Open;
    }
    let whole = !command.trim().is_empty()
        && command.len() <= COMMAND_MAX_CHARS
        && command.bytes().all(|c| (32..=126).contains(&c));
    if whole {
        NoticeChoice::Command(command)
    } else {
        NoticeChoice::Reject
    }
}

fn text<'a>(request: &'a ControlRequest, key: &str) -> Option<&'a str> {
    request.input.get(key)?.as_str()
}

/// The name alone: folders can name a client or a person.
fn file_name(request: &ControlRequest) -> Option<&str> {
    let path = text(request, "file_path").or_else(|| text(request, "notebook_path"))?;
    path.rsplit(['/', '\\']).find(|name| !name.is_empty())
}

impl RequestNotice {
    pub fn new(request: &ControlRequest, folder: Option<&str>, id: String, title: String) -> Self {
        let (category, command) = match notice_choice(request, folder) {
            NoticeChoice::Command(command) => (Some("mfCommand"), Some(command.to_owned())),
            NoticeChoice::Reject => (Some("mfReview"), None),
            NoticeChoice::Open => (None, None),
        };
        Self {
            id,
            title,
            body: detail(request).unwrap_or_else(|| Self::summary(request).to_owned()),
            category,
            command,
        }
    }

    /// What the agent wants, without a word of the request itself.
    pub fn summary(request: &ControlRequest) -> &'static str {
        match request.tool_name.as_str() {
            "AskUserQuestion" => "Asks a question",
            "ExitPlanMode" => "Has a plan for you to review",
            "command_execution" if request.input.contains_key("networkApprovalContext") => {
                "Wants to use the network"
            }
            "Bash" | "command_execution" => "Wants to run a command",
            "write_stdin" => "Wants to type into a running command",
            "Edit" | "Write" | "MultiEdit" | "NotebookEdit" | "file_change" => {
                "Wants to change files"
            }
            _ => "Wants to use a tool",
        }
    }
}

fn detail(request: &ControlRequest) -> Option<String> {
    match request.tool_name.as_str() {
        "AskUserQuestion" => request
            .input
            .get("questions")?
            .pointer("/0/question")?
            .as_str()
            .map(|question| format!("Asks: {question}")),
        "command_execution" if request.input.contains_key("networkApprovalContext") => None,
        "Bash" => text(request, "command").map(|command| format!("Wants to run: {command}")),
        // Codex may ask to leave its sandbox without giving a reason.
        "command_execution" => text(request, "command")
            .map(|command| format!("Wants to run outside the sandbox: {command}")),
        "Edit" | "Write" | "MultiEdit" | "NotebookEdit" => {
            file_name(request).map(|name| format!("Wants to change {name}"))
        }
        _ => None,
    }
}

impl PushService {
    pub fn set_previews(&self, device: &str, enabled: bool) {
        let mut inner = self.lock();
        if enabled {
            inner.previews.entry(device.into()).or_default();
        } else {
            inner.previews.remove(device);
        }
    }

    pub fn offered(&self, device: &str, worker: &str, id: &str) -> bool {
        self.worker_id.as_deref() == Some(worker)
            && self
                .lock()
                .previews
                .get(device)
                .is_some_and(|ids| ids.iter().any(|key| key == id))
    }

    pub(super) fn collect_notices(
        &self,
        message: &PushMessage,
        notice: Option<&RequestNotice>,
    ) -> Vec<ExpoPushMessage> {
        let mut inner = self.lock();
        if inner.desktop_active() {
            return Vec::new();
        }
        let Inner {
            devices, previews, ..
        } = &mut *inner;
        let mut seen = HashSet::new();
        devices
            .iter()
            .filter(|(_, token)| seen.insert(token.as_str()))
            .map(|(device, to)| {
                let mut data = message.data.clone();
                if let (Some(id), Some(fields)) = (&self.worker_id, data.as_object_mut()) {
                    fields.insert("workerId".into(), id.as_str().into());
                }
                let mut output = ExpoPushMessage {
                    to: to.clone(),
                    title: truncate_with_ellipsis(&message.title, TITLE_MAX_CHARS),
                    body: truncate_with_ellipsis(&message.body, BODY_MAX_CHARS),
                    data,
                    priority: message.priority,
                    sound: (message.priority == PushPriority::High).then_some("default"),
                    category: None,
                };
                if let (Some(notice), Some(ids)) = (notice, previews.get_mut(device)) {
                    output.preview(notice, ids);
                }
                output
            })
            .collect()
    }
}

impl ExpoPushMessage {
    fn preview(&mut self, notice: &RequestNotice, ids: &mut VecDeque<String>) {
        self.title = truncate_with_ellipsis(&notice.title, TITLE_MAX_CHARS);
        self.body = truncate_with_ellipsis(&notice.body, BODY_MAX_CHARS);
        if notice.category.is_none() || self.data.get("workerId").is_none() {
            return;
        }
        self.category = notice.category;
        self.data["requestId"] = notice.id.as_str().into();
        if let Some(command) = &notice.command {
            self.data["kind"] = "command".into();
            self.data["command"] = command.as_str().into();
        }
        if ids.len() >= 128 {
            ids.pop_front();
        }
        ids.push_back(notice.id.clone());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_a_phone_sent_the_preview_can_answer_it() {
        let service = PushService::new().with_worker_id(Some("worker".into()));
        service.register_device("a", "first");
        service.register_device("b", "second");
        service.set_previews("a", true);
        let push = PushMessage {
            title: "Request".into(),
            body: "Open session".into(),
            priority: PushPriority::High,
            data: json!({"chatId":"chat"}),
        };
        let request=serde_json::from_value(json!({"requestId":"req","toolName":"Bash","toolUseId":"use","input":{"command":"pwd"},"suggestions":[]})).unwrap();
        let notice = RequestNotice::new(&request, None, "notice".into(), "Example".into());
        let mut batch = service.collect_notices(&push, Some(&notice));
        batch.sort_by_key(|msg| msg.to.clone());
        assert_eq!(batch[0].title, "Example");
        assert_eq!(batch[0].body, "Wants to run: pwd");
        assert_eq!(batch[0].data["command"], "pwd");
        assert_eq!(batch[0].category, Some("mfCommand"));
        assert_eq!(batch[1].body, "Open session");
        assert!(batch[1].data.get("requestId").is_none());
        assert!(service.offered("a", "worker", "notice"));
        assert!(!service.offered("b", "worker", "notice"));
        assert!(!service.offered("a", "other", "notice"));
        service.set_previews("a", false);
        assert!(!service.offered("a", "worker", "notice"));
    }
}
