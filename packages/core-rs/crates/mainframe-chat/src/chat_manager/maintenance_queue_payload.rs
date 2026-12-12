use super::send_outgoing::Outgoing;
use super::*;
use mainframe_db::idle_compaction_queue::{QueuedCommand, QueuedImage, QueuedInput};
use mainframe_types::orchestration::QueuedTaskResult;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    /// Refused while the chat is archived, so the orchestration outbox keeps the result.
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
        if self.lifecycle.is_closing(chat_id) {
            let closing = crate::lifecycle_manager::LifecycleError::Closing(chat_id.to_owned());
            return Err(AdapterError::DeliveryRejected(closing.to_string()).into());
        }
        self.shared.restore_queue_pause(chat_id)?;
        let outgoing = self.prepare_outgoing(chat_id, content, None).await;
        let mut input = self.build_maintenance_input(chat_id, content, None, None, outgoing);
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
        command: Option<CommandMeta>,
        outgoing: Outgoing,
    ) -> QueuedInput {
        let uuid = nanoid::nanoid!();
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
        QueuedInput {
            delivery: Default::default(),
            uuid,
            content: content.to_owned(),
            text_prefix: if content.is_empty() {
                outgoing.text.clone()
            } else {
                outgoing
                    .text
                    .strip_suffix(content)
                    .and_then(|p| p.strip_suffix("\n\n"))
                    .unwrap_or_default()
                    .to_owned()
            },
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
            command: command.map(|c| QueuedCommand {
                name: c.name,
                source: c.source,
                args: c.args,
            }),
            attempt: None,
            task_results: Vec::new(),
        }
    }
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

pub(super) async fn dispatch(
    session: &Arc<dyn AdapterSession>,
    input: &QueuedInput,
) -> Result<(), AdapterError> {
    let result = write(session, input).await;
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

async fn write(session: &Arc<dyn AdapterSession>, input: &QueuedInput) -> Result<(), AdapterError> {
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
    match &input.command {
        Some(cmd) if cmd.source != "mainframe" => {
            session
                .send_queued_command(cmd.name.clone(), cmd.args.clone(), input.uuid.clone())
                .await
        }
        Some(cmd) => {
            let args = cmd
                .args
                .clone()
                .or_else(|| find_mainframe_command(&cmd.name).and_then(|c| c.prompt_template));
            session
                .send_message(
                    wrap_mainframe_command(&cmd.name, args.as_deref()),
                    images,
                    Some(input.uuid.clone()),
                )
                .await
        }
        None => {
            session
                .send_message(
                    input.prepared_text.clone(),
                    images,
                    Some(input.uuid.clone()),
                )
                .await
        }
    }
}

#[cfg(test)]
#[path = "task_result_queue_tests.rs"]
pub(in crate::chat_manager) mod tests;
