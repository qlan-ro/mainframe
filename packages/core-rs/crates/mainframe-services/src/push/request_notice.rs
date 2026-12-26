use super::{
    BODY_MAX_CHARS, ExpoPushMessage, Inner, PushMessage, PushPriority, PushService,
    TITLE_MAX_CHARS, truncate_with_ellipsis,
};
use mainframe_types::adapter::ControlRequest;
use std::collections::{HashSet, VecDeque};

pub struct RequestNotice {
    pub id: String,
    pub title: String,
    pub body: String,
    pub category: Option<&'static str>,
}

pub fn short_command(request: &ControlRequest) -> Option<&str> {
    if request.tool_name != "Bash" || request.options.is_some() || request.input.len() != 1 {
        return None;
    }
    request.input.get("command")?.as_str().filter(|s| {
        !s.trim().is_empty() && s.len() <= 80 && s.bytes().all(|c| (32..=126).contains(&c))
    })
}

pub fn review_only(request: &ControlRequest) -> bool {
    matches!(
        request.tool_name.as_str(),
        "Edit" | "Write" | "MultiEdit" | "Bash"
    ) && request.options.is_none()
}

impl RequestNotice {
    pub fn new(request: &ControlRequest, id: String, title: String) -> Self {
        let category = if short_command(request).is_some() {
            Some("mfCommand")
        } else if review_only(request) {
            Some("mfReview")
        } else {
            None
        };
        let input = &request.input;
        let body = match request.tool_name.as_str() {
            "AskUserQuestion" => input
                .get("questions")
                .and_then(|v| v.pointer("/0/question"))
                .and_then(|v| v.as_str())
                .unwrap_or("Open the session to answer a question.")
                .to_owned(),
            "ExitPlanMode" => "Open the session to review the plan.".into(),
            "Bash" => input
                .get("command")
                .and_then(|v| v.as_str())
                .unwrap_or("Review a command")
                .to_owned(),
            tool => match input.get("file_path").and_then(|v| v.as_str()) {
                Some(path) => format!("{tool} {path}"),
                None => format!("Review {tool}"),
            },
        };
        Self {
            id,
            title,
            body,
            category,
        }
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
        if self.category == Some("mfCommand") {
            self.data["kind"] = "command".into();
            self.data["command"] = self.body.as_str().into();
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
        let notice = RequestNotice::new(&request, "notice".into(), "Example".into());
        let mut batch = service.collect_notices(&push, Some(&notice));
        batch.sort_by_key(|msg| msg.to.clone());
        assert_eq!(batch[0].title, "Example");
        assert_eq!(batch[0].body, "pwd");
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
