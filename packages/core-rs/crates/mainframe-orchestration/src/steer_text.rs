use std::collections::HashSet;

use mainframe_types::orchestration::{QueuedTaskResult, TaskDelivery};

use crate::delivery::result_body;
use crate::errors::PortError;
use crate::outbox::{OutboxEntry, batch_body};
use crate::service::OrchestrationService;
use crate::steer_delivery::task_ids;

/// A provider input id no other message shares: what the provider's receipt,
/// replay or transcript entry names.
pub(crate) fn new_input_id(body: &str) -> String {
    let id = random_id();
    format!("mf-steer-v2-{id}-{}", fingerprint(&id, body))
}

pub(crate) fn random_id() -> String {
    use base64::Engine as _;
    use rand::Rng as _;
    let mut bytes = [0u8; 16];
    rand::rng().fill_bytes(&mut bytes);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

// An acknowledgement can remove a sibling before a text-only provider confirms the batch.
fn fingerprint(salt: &str, body: &str) -> String {
    use base64::Engine as _;
    use sha2::{Digest, Sha256};
    let digest = Sha256::new()
        .chain_update(salt)
        .chain_update(body)
        .finalize();
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(&digest[..16])
}

impl OrchestrationService {
    pub(crate) async fn verify_steer(
        &self,
        parent: &str,
        input_id: &str,
    ) -> Result<bool, PortError> {
        if let Some(record) = input_id.strip_prefix("mf-steer-v2-")
            && let Some((salt, suffix)) = record.split_at_checked(22)
            && let Some(expected) = suffix.strip_prefix('-')
        {
            return self
                .port
                .provider_received(parent, input_id, &mut |text| {
                    fingerprint(salt, text) == expected
                })
                .await;
        }
        let entries = self.outbox.attempt_entries(parent, input_id);
        if !input_id
            .strip_prefix("mf-steer-")
            .is_some_and(|id| id.len() == 22)
        {
            let body = batch_body(&entries);
            return self
                .port
                .provider_received(parent, input_id, &mut |text| {
                    !body.is_empty() && text == body
                })
                .await;
        }
        self.verify_legacy_steer(parent, input_id, &entries).await
    }

    async fn verify_legacy_steer(
        &self,
        parent: &str,
        input_id: &str,
        entries: &[OutboxEntry],
    ) -> Result<bool, PortError> {
        let mut candidates = Vec::new();
        let found = self
            .port
            .provider_received(parent, input_id, &mut |text| {
                if text.starts_with(crate::state::TASK_RESULT_OPEN)
                    && text.ends_with("\n</mainframe-task-result>")
                    && entries.iter().all(|e| text.contains(&e.body))
                {
                    candidates.push(text.to_owned());
                }
                false
            })
            .await?;
        if found {
            return Ok(true);
        }
        let owed = task_ids(entries).into_iter().collect();
        let mut result = Ok(false);
        for text in candidates {
            match self.legacy_receipt(parent, &owed, &text).await {
                Ok(true) => return Ok(true),
                Ok(false) => {}
                Err(err) => result = Err(err),
            }
        }
        result
    }

    async fn legacy_receipt(
        &self,
        parent: &str,
        owed: &HashSet<String>,
        mut text: &str,
    ) -> Result<bool, PortError> {
        let mut seen = HashSet::new();
        let mut completed = None;
        let mut settled = Vec::new();
        loop {
            let Some(result) = QueuedTaskResult::leading(text) else {
                return Ok(false);
            };
            let task = self.tasks.get(&result.task_id).await?.ok_or_else(|| {
                PortError::Internal("missing task in possible legacy steer receipt".into())
            })?;
            if task.parent_chat_id != parent
                || !task.status.is_terminal()
                || !seen.insert(task.id.clone())
            {
                return Ok(false);
            }
            // Consume the whole stored answer before interpreting any quoted markers.
            let Some(rest) = text.strip_prefix(&result_body(&task)) else {
                return Ok(false);
            };
            match task.delivery {
                TaskDelivery::Owed if owed.contains(&task.id) => {}
                TaskDelivery::Acknowledged | TaskDelivery::Delivered
                    if !owed.contains(&task.id) =>
                {
                    settled.push(task.updated_at);
                }
                _ => return Ok(false),
            }
            completed = completed.max(task.completed_at);
            if rest.is_empty() {
                break;
            }
            let Some(next) = rest.strip_prefix("\n\n") else {
                return Ok(false);
            };
            text = next;
        }
        // A sibling settled before the last result existed cannot belong to this steer.
        let overlaps = settled.into_iter().all(|at| completed <= Some(at));
        Ok(overlaps && !owed.is_empty() && owed.is_subset(&seen))
    }
}
