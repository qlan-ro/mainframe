use super::{Action, CheckedFields, CredentialFailure, CredentialService};
use mainframe_db::credential_grants::{self, NewGrant};
use mainframe_db::credentials as records;
use mainframe_types::credential::{CredentialGrant, GrantDuration, GranteeKind};

impl CredentialService {
    /// Applies a change that touches the database only.
    pub(super) async fn record(
        &self,
        fields: CheckedFields,
        request_id: String,
    ) -> Result<Option<CredentialGrant>, CredentialFailure> {
        self.query(move |db| {
            let db = db.connection();
            if let Some(key) = &fields.new_public_key {
                records::replace_signing_key(db, key)?;
                return Ok(None);
            }
            let credential = fields.credential.ok_or(CredentialFailure::NotFound)?;
            if fields.action == Action::Rename {
                records::rename(db, &credential.id, &credential.name)?;
                return Ok(None);
            }
            let Some(grant) = &fields.grant else {
                records::set_rules(db, &credential.id, &credential.hosts, credential.access)?;
                return Ok(None);
            };
            let new = NewGrant {
                credential_id: &credential.id,
                grantee: &grant.grantee,
                access: grant.access,
                duration: grant.duration,
                chat_id: grant.chat_id.as_deref(),
            };
            Ok(Some(credential_grants::insert_for(
                db,
                &new,
                request_id,
                grant.target.as_deref(),
            )?))
        })
        .await
        .inspect(|grant| self.settle_covered(grant.as_ref()))
    }
}
pub(super) fn select_scope(
    fields: &mut CheckedFields,
    every: bool,
) -> Result<(), CredentialFailure> {
    if !every {
        return Ok(());
    }
    let grant = fields
        .grant
        .as_mut()
        .filter(|g| g.send.is_some() && g.duration == GrantDuration::Once)
        .ok_or(CredentialFailure::RequestStale)?;
    grant.grantee.kind = GranteeKind::EverySession;
    grant.duration = GrantDuration::Always;
    grant.chat_id = None;
    grant.target = None;
    Ok(())
}
