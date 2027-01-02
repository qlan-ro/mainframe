//! Asking for a change, and applying it once the Mac app signed it.

use std::sync::Arc;

use mainframe_automations::credentials::{CredentialError, SecretValue};
use mainframe_db::DatabaseManager;

use mainframe_db::credentials::{self as records, NewCredential};
use mainframe_types::credential::{Credential, CredentialGrant, CredentialStorage};
use mainframe_types::time::now_ms;
use serde::{Deserialize, Serialize};

use super::pending::{Decision, PendingRequest, Taken};
use super::{
    Action, AgentCall, Change, CheckedFields, CredentialFailure, CredentialService, LABEL_PREFIX,
    ValueSender, ValueSource, canonical, rules, text,
};

/// A value sent with a request, and the paired device whose token sent it.
#[derive(Debug)]
pub struct SentValue {
    pub value: SecretValue,
    pub device_id: String,
}

/// The Mac app's signed answer. The value is there only when the request
/// waits for one.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Approval {
    #[serde(default)]
    pub every_session: bool,
    #[serde(default)]
    pub key_id: Option<String>,
    /// Base64 Ed25519 signature over [`super::approval_bytes`].
    #[serde(default)]
    pub signature: Option<String>,
    #[serde(default)]
    pub value: Option<SecretValue>,
}

/// What an approval left behind.
#[derive(Debug, Serialize)]
pub struct Applied {
    pub credential: Option<Credential>,
    pub grant: Option<CredentialGrant>,
}

fn sender(db: &DatabaseManager, device_id: &str) -> Result<Option<ValueSender>, CredentialFailure> {
    let device = db.devices.find_by_device_id(device_id)?;
    Ok(device.map(|device| ValueSender {
        device_name: text::shown(&device.device.device_name, device_id),
        device_id: device_id.to_string(),
    }))
}

fn label_of(credential_id: &str) -> String {
    format!("{LABEL_PREFIX}{credential_id}")
}

impl CredentialService {
    pub fn requests(&self) -> Vec<PendingRequest> {
        self.pending.list(now_ms())
    }

    pub fn request(&self, id: &str) -> Result<PendingRequest, CredentialFailure> {
        self.pending.find(id, now_ms())
    }

    /// Declining needs no signature: it only keeps things as they are.
    pub fn decline(&self, id: &str) -> Result<(), CredentialFailure> {
        let taken = self.pending.take(id, now_ms(), Decision::Declined)?;
        self.settled(taken.change.chat_id());
        Ok(())
    }

    pub async fn ask(
        &self,
        change: Change,
        sent: Option<SentValue>,
    ) -> Result<PendingRequest, CredentialFailure> {
        // A removal either ends this request or refuses it, never neither.
        let _turn = self.changes.lock().await;
        self.ask_for(change, sent, None).await
    }

    pub(super) async fn ask_for(
        &self,
        change: Change,
        sent: Option<SentValue>,
        call: Option<AgentCall>,
    ) -> Result<PendingRequest, CredentialFailure> {
        let source = match &sent {
            Some(_) if !change.takes_value() => return Err(CredentialFailure::ValueUnexpected),
            Some(_) => ValueSource::Held,
            None if change.takes_value() => ValueSource::WithApproval,
            None => ValueSource::None,
        };
        let asked = change.clone();
        let (value, device) = sent.map(|sent| (sent.value, sent.device_id)).unzip();
        let mut fields = self
            .query(move |db| {
                if records::signing_key(db.connection())?.is_none() {
                    return Err(CredentialFailure::KeyMissing);
                }
                let mut fields = asked.check(db, &nanoid::nanoid!(), source)?;
                if let Some(device) = device {
                    let known = sender(db, &device)?;
                    fields.value_from = Some(known.ok_or(CredentialFailure::DeviceTokenRequired)?);
                }
                Ok(fields)
            })
            .await?;
        if let Some(value) = &value {
            rules::value(value, fields.purpose())?;
        }
        if change.takes_value() {
            fields.storage = Some(self.storage_for_new().await?);
        }
        let stops = call.as_ref().map(|call| call.stops);
        if let (Some(grant), Some(call)) = (&mut fields.grant, call) {
            grant.send = Some(call.preview);
            grant.target = Some(call.target);
        }
        let request = self.pending.add(fields, change, value, stops, now_ms())?;
        self.follow(&request);
        Ok(request)
    }

    /// Verifies the signature, uses the request up and applies it. The work
    /// runs in its own task, so a caller that hangs up cannot leave a
    /// credential half stored.
    pub async fn approve(
        self: &Arc<Self>,
        id: &str,
        approval: Approval,
    ) -> Result<Applied, CredentialFailure> {
        let request = self.request(id)?;
        let key_id = self.verify(&request, &approval).await?;
        if request.fields.storage.is_some()
            && Some(self.storage_for_new().await?) != request.fields.storage
        {
            return Err(CredentialFailure::RequestStale);
        }
        let service = Arc::clone(self);
        let task = tokio::spawn(async move {
            let chat = request.chat_id().map(str::to_string);
            let applied = service
                .apply(request, approval.value, &key_id, approval.every_session)
                .await;
            service.settled(chat.as_deref());
            applied
        });
        task.await.map_err(|err| {
            CredentialFailure::Storage(CredentialError::Io(std::io::Error::other(err)))
        })?
    }

    async fn verify(
        &self,
        request: &PendingRequest,
        approval: &Approval,
    ) -> Result<String, CredentialFailure> {
        match (request.fields.value, &approval.value) {
            (ValueSource::WithApproval, None) => return Err(CredentialFailure::ValueMissing),
            (ValueSource::WithApproval, Some(value)) => {
                rules::value(value, request.fields.purpose())?;
            }
            (_, Some(_)) => return Err(CredentialFailure::ValueUnexpected),
            (_, None) => {}
        }
        let (Some(key_id), Some(signature)) = (&approval.key_id, &approval.signature) else {
            return Err(CredentialFailure::SignatureMissing);
        };
        let public_key = self.key_named(key_id).await?;
        let bytes =
            canonical::approval_bytes(request, approval.value.as_ref(), approval.every_session);
        canonical::verify(&public_key, &bytes, signature)?;
        Ok(key_id.clone())
    }

    async fn apply(
        &self,
        request: PendingRequest,
        sent: Option<SecretValue>,
        key_id: &str,
        every: bool,
    ) -> Result<Applied, CredentialFailure> {
        let _turn = self.changes.lock().await;
        // An approval that held the lock before may have replaced the key.
        self.key_named(key_id).await?;
        let Taken { change, held } =
            self.pending
                .take(&request.id, now_ms(), Decision::Approved)?;
        let (id, value) = (request.credential_id().to_string(), held.or(sent));
        let mut current = self.recheck(&request, change).await?;
        super::record::select_scope(&mut current, every)?;
        let grant = match current.action {
            Action::Create => self.create(current, value).await.map(|()| None)?,
            Action::ReplaceValue => {
                self.replace_value(&id, value, current.storage).await?;
                None
            }
            Action::Rename | Action::ChangeRules | Action::Grant | Action::ReplaceKey => {
                self.record(current, request.id.clone()).await?
            }
        };
        tracing::info!(
            request_id = request.id,
            action = request.fields.action.as_str(),
            credential_id = id,
            "credential change approved"
        );
        let credential = if id.is_empty() {
            None
        } else {
            Some(self.describe_one(&id).await?)
        };
        Ok(Applied { credential, grant })
    }

    async fn recheck(
        &self,
        request: &PendingRequest,
        change: Change,
    ) -> Result<CheckedFields, CredentialFailure> {
        let (new_id, source) = (request.credential_id().to_owned(), request.fields.value);
        let device = request.fields.value_from.clone();
        let mut current = self
            .query(move |db| {
                let mut fields = change.check(db, &new_id, source)?;
                if let Some(device) = device {
                    fields.value_from = sender(db, &device.device_id)?;
                }
                Ok(fields)
            })
            .await?;
        // Checked before the request was used up; the store enforces it.
        current.storage = request.fields.storage;
        if let (Some(grant), Some(asked)) = (&mut current.grant, &request.fields.grant) {
            grant.send.clone_from(&asked.send);
            grant.target.clone_from(&asked.target);
        }
        if current != request.fields {
            return Err(CredentialFailure::RequestStale);
        }
        Ok(current)
    }

    /// The row comes first: without its value it shows up as unusable and can
    /// be deleted, while a value without a row would stay unseen.
    async fn create(
        &self,
        fields: CheckedFields,
        value: Option<SecretValue>,
    ) -> Result<(), CredentialFailure> {
        let new = fields.credential.ok_or(CredentialFailure::NotFound)?;
        let value = value.ok_or(CredentialFailure::ValueMissing)?;
        let storage = fields.storage.unwrap_or(CredentialStorage::Keychain);
        let label = label_of(&new.id);
        let row = NewCredential {
            id: new.id.clone(),
            name: new.name,
            purpose: new.purpose,
            hosts: new.hosts,
            access: new.access,
            label: label.clone(),
        };
        self.query(move |db| Ok(records::insert(db.connection(), &row)?))
            .await?;
        if let Err(err) = self.store.set_value(&label, value, storage).await {
            // The value may still arrive, and its row makes it deletable.
            if matches!(err, CredentialError::Unanswered) {
                return Err(err.into());
            }
            self.query(move |db| {
                records::delete(db.connection(), &new.id)?;
                Ok(())
            })
            .await?;
            return Err(err.into());
        }
        Ok(())
    }

    async fn replace_value(
        &self,
        id: &str,
        value: Option<SecretValue>,
        storage: Option<CredentialStorage>,
    ) -> Result<(), CredentialFailure> {
        let value = value.ok_or(CredentialFailure::ValueMissing)?;
        let storage = storage.unwrap_or(CredentialStorage::Keychain);
        self.store.set_value(&label_of(id), value, storage).await?;
        let id = id.to_string();
        self.query(move |db| Ok(records::note_value_replaced(db.connection(), &id)?))
            .await
    }
}
