use super::send_outgoing::Outgoing;
use super::*;
use mainframe_db::idle_compaction_queue::{QueuedCommand, QueuedImage, QueuedInput};
use mainframe_types::orchestration::QueuedTaskResult;
use mainframe_types::skill::SkillInvocation;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    /// Refused while the chat is archived or removed, so the orchestration outbox keeps the result.
    pub async fn enqueue_task_result(
        &self,
        chat_id: &str,
        content: &str,
        title: &str,
        results: &[QueuedTaskResult],
    ) -> Result<(), SendError> {
        let _send = self.lifecycle.begin_send(chat_id).await;
        let _input = self
            .handoff_locks
            .acquire(&format!("maintenance:{chat_id}"))
            .await;
        self.refuse_input(chat_id)?;
        self.shared.restore_queue_pause(chat_id)?;
        let outgoing = self
            .prepare_outgoing(chat_id, content, None, None, None)
            .await?;
        let mut input = self.build_maintenance_input(chat_id, content, None, None, outgoing, None);
        input
            .message
            .metadata
            .get_or_insert_default()
            .insert("taskResultTitle".to_owned(), serde_json::json!(title));
        input.task_results = results.to_vec();
        if !self.shared.deps.enqueue_task_result(chat_id, &input)? {
            return Ok(());
        }
        self.shared
            .messages
            .lock_recover()
            .append(chat_id, input.message);
        if !self.shared.maintenance.active(chat_id) && !self.session_is_spawned(chat_id) {
            self.lifecycle.start_chat(chat_id).await;
        }
        self.refresh_agent_lineage(chat_id);
        self.shared.schedule_maintenance_drain(chat_id);
        Ok(())
    }

    pub(super) fn build_maintenance_input(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
        invocation: Option<Invocation>,
        outgoing: Outgoing,
        message_id: Option<&str>,
    ) -> QueuedInput {
        let uuid = message_id.map_or_else(|| nanoid::nanoid!(), str::to_owned);
        let metadata = metadata(&uuid, &outgoing.attachment_previews);
        let message = self
            .shared
            .messages
            .lock_recover()
            .create_transient_message_with_vendor_id(
                chat_id,
                ChatMessageType::User,
                outgoing.message_content,
                Some(metadata),
                Some(uuid.clone()),
            );
        let (command, skill) = queued_invocation(invocation);
        QueuedInput {
            delivery: Default::default(),
            uuid,
            content: content.to_owned(),
            text_prefix: text_prefix(content, &outgoing.text),
            prepared_text: outgoing.text,
            images: outgoing
                .images
                .into_iter()
                .map(|i| QueuedImage {
                    media_type: i.media_type,
                    data: i.data,
                    path: i.path,
                })
                .collect(),
            attachment_ids: attachment_ids.map(<[String]>::to_vec),
            message,
            command,
            skill,
            attempt: None,
            task_results: Vec::new(),
            parked: false,
            grant_epoch: None,
            private_context: false,
        }
    }
}

/// How a queued row stores what its text runs besides being read.
pub(super) fn queued_invocation(
    invocation: Option<Invocation>,
) -> (Option<QueuedCommand>, Option<SkillInvocation>) {
    match invocation {
        Some(Invocation::Builtin(command)) => {
            let source = MAINFRAME_SOURCE.into();
            let (name, args) = (command.name, command.args);
            (Some(QueuedCommand { name, source, args }), None)
        }
        Some(Invocation::Skill(skill)) => (None, Some(skill)),
        None => (None, None),
    }
}

/// What attachments put before the typed text in the prepared text.
fn text_prefix(content: &str, prepared: &str) -> String {
    if content.is_empty() {
        return prepared.to_owned();
    }
    prepared
        .strip_suffix(content)
        .and_then(|p| p.strip_suffix("\n\n"))
        .unwrap_or_default()
        .to_owned()
}

fn metadata(uuid: &str, previews: &[serde_json::Value]) -> HashMap<String, serde_json::Value> {
    let mut metadata = HashMap::from([
        ("queued".to_owned(), serde_json::json!(true)),
        ("uuid".to_owned(), serde_json::json!(uuid)),
    ]);
    if !previews.is_empty() {
        metadata.insert("attachments".to_owned(), serde_json::json!(previews));
    }
    metadata
}

/// `text`, when given, replaces the row's stored text.
pub(super) async fn dispatch(
    session: &Arc<dyn AdapterSession>,
    input: &QueuedInput,
    text: Option<String>,
) -> Result<(), AdapterError> {
    let result = write(session, input, text).await;
    info!(
        chat_id = input.message.chat_id,
        uuid = input.uuid,
        message_id = input.message.id,
        adapter = session.adapter_id(),
        ok = result.is_ok(),
        "queued message written to provider"
    );
    result
}

async fn write(
    session: &Arc<dyn AdapterSession>,
    input: &QueuedInput,
    text: Option<String>,
) -> Result<(), AdapterError> {
    let images = input
        .images
        .iter()
        .cloned()
        .map(|image| ImageInput {
            media_type: image.media_type,
            data: image.data,
            path: image.path,
        })
        .collect();
    let uuid = Some(input.uuid.clone());
    let text = text.unwrap_or_else(|| input.prepared_text.clone());
    match (&input.command, &input.skill) {
        (Some(cmd), _) if cmd.source != MAINFRAME_SOURCE => {
            Err(AdapterError::DeliveryRejected(format!(
                "/{} is not a Mainframe command, so it was not sent.",
                cmd.name
            )))
        }
        (Some(cmd), _) => {
            let cmd = CommandMeta {
                name: cmd.name.clone(),
                args: cmd.args.clone(),
            };
            let text = super::send::command::builtin_prompt(&cmd, &input.text_prefix);
            session.send_message(text, images, uuid).await
        }
        (None, Some(skill)) => {
            session
                .send_skill_message(text, images, skill.clone(), uuid)
                .await
        }
        (None, None) => session.send_message(text, images, uuid).await,
    }
}

/// The source a queued built-in is stored under; a row an older daemon
/// stored for an agent command is refused rather than run as a built-in.
const MAINFRAME_SOURCE: &str = "mainframe";

#[cfg(test)]
#[path = "task_result_queue_tests.rs"]
pub(in crate::chat_manager) mod tests;
