use super::send_outgoing::Outgoing;
use super::*;
use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedCommand, QueuedImage, QueuedInput};
use mainframe_types::sync::LockExt as _;

impl ChatManager {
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
        }
    }
}

impl ChatManager {
    /// Registers the last check before the adapter writes `input`. Claude
    /// writes asynchronously, so an autonomous turn can start between the
    /// drain's release and the write: unless the session is still quiet (or
    /// the user released the prompt), the unwritten prompt goes back to
    /// Pending and the drain runs again.
    pub(super) fn guard_queue_write(
        &self,
        chat_id: &str,
        post: &Arc<Mutex<ActiveChat>>,
        session: &dyn AdapterSession,
        input: &QueuedInput,
    ) -> bool {
        let manager = self.shared.manager.get().cloned();
        let chat_id = chat_id.to_owned();
        let uuid = input.uuid.clone();
        let post = Arc::downgrade(post);
        session.guard_queued_write(
            input.uuid.clone(),
            Box::new(move |quiescence| {
                let Some(manager) = manager.and_then(|weak| weak.upgrade()) else {
                    return false;
                };
                let Ok(inputs) = manager.shared.deps.idle_queue_list(&chat_id) else {
                    return false;
                };
                let Some(input) = inputs.into_iter().find(|input| {
                    input.uuid == uuid && input.delivery == DeliveryState::Unconfirmed
                }) else {
                    return false;
                };
                if manager.shared.queue_pauses.contains_key(&chat_id) {
                    manager.retain_unwritten(&chat_id, input);
                    return false;
                }
                if quiescence != InputQuiescence::Quiet
                    && !manager.shared.release_forced(&chat_id, &uuid)
                {
                    info!(
                        chat_id,
                        uuid,
                        ?quiescence,
                        "queued message returned before write"
                    );
                    manager.retain_unwritten(&chat_id, input);
                    manager.shared.schedule_maintenance_drain(&chat_id);
                    return false;
                }
                let Some(post) = post.upgrade() else {
                    return false;
                };
                manager.set_working(&post, &now_iso8601());
                true
            }),
        )
    }
    /// Whether the write check kept `uuid` unwritten (a pause, or work that
    /// started before the write), leaving it Pending.
    pub(super) fn queued_write_was_retained(
        &self,
        chat_id: &str,
        uuid: &str,
    ) -> Result<bool, SendError> {
        Ok(self
            .shared
            .deps
            .idle_queue_list(chat_id)?
            .iter()
            .any(|row| row.uuid == uuid && row.delivery == DeliveryState::Pending))
    }

    fn retain_unwritten(&self, chat_id: &str, mut input: QueuedInput) {
        let uuid = input.uuid.clone();
        self.shared
            .active_queue_echoes
            .remove_if(chat_id, |_, expected| expected == &uuid);
        input.set_delivery(DeliveryState::Pending);
        if !self
            .shared
            .deps
            .idle_queue_replace(chat_id, &uuid, &input)
            .is_ok_and(|updated| updated)
        {
            self.shared.expose_uncertain_delivery(chat_id, Some(&uuid));
        } else if let Some(row) = self
            .shared
            .queued_refs
            .lock_recover()
            .iter_mut()
            .find(|row| row.uuid == uuid)
        {
            row.delivery = None;
        }
        self.notify_queue_changed(chat_id);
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
