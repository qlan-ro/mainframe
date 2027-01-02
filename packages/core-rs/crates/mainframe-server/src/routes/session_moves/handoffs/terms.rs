//! The chat as it would travel now, and what its owner agreed to let go.

use super::super::source as checkout;
use super::parcel::{Parcel, Remote};
use super::*;
use mainframe_git::{
    AgreedContent, PreparedContinuation, UnseenContent, prepare_offer, source_remote,
};
use mainframe_types::task_key::is_shared_task;
use std::collections::BTreeSet;

/// Something the chat shows that ends or stays behind with the hand-off.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum LossKind {
    BotAnswer,
    Attachment,
    Scheduled,
    Ignored,
}

/// What the owner confirmed. Later work travels as long as it stays within this.
#[derive(Default, Serialize, Deserialize)]
pub(super) struct Agreed {
    content: AgreedContent,
    losses: BTreeSet<LossKind>,
}

impl Agreed {
    pub(super) fn to_json(&self) -> Result<String, ApiError> {
        serde_json::to_string(self).map_err(|_| conflict("Couldn’t keep what you agreed to."))
    }

    pub(super) fn left_out(&self) -> &[String] {
        self.content.left_out()
    }

    /// Of an open offer. One without a readable agreement agreed to nothing.
    pub(super) fn of(row: &Outgoing) -> Self {
        let stored = row.agreed.as_deref().map(serde_json::from_str);
        stored.and_then(Result::ok).unwrap_or_default()
    }
}

/// What the owner has not agreed to yet.
#[derive(Serialize)]
pub(super) struct Unseen {
    #[serde(flatten)]
    content: UnseenContent,
    losses: Vec<LossKind>,
}

impl Unseen {
    pub(super) fn is_empty(&self) -> bool {
        self.content.is_empty() && self.losses.is_empty()
    }
}

/// The kind of thing that holds an accepted chat up. The recipient learns no more.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum HoldUp {
    Busy,
    Review,
    Files,
    Size,
    Git,
    Other,
}

pub(super) struct Held {
    pub(super) by: HoldUp,
    pub(super) error: ApiError,
}

impl From<ContinuationError> for Held {
    fn from(error: ContinuationError) -> Self {
        let by = match &error {
            ContinuationError::CaptureTooLarge { .. }
            | ContinuationError::PayloadTooLarge { .. } => HoldUp::Size,
            ContinuationError::UnsupportedEntry { .. } => HoldUp::Files,
            _ => HoldUp::Git,
        };
        Self {
            by,
            error: git_error(error),
        }
    }
}

pub(super) fn held(by: HoldUp) -> impl Fn(ApiError) -> Held {
    move |error| Held { by, error }
}

pub(super) struct Travelling {
    pub(super) parcel: Parcel,
    pub(super) prepared: PreparedContinuation,
    pub(super) losses: Vec<bot_exchanges::Loss>,
    pub(super) scheduled: Vec<String>,
    pub(super) updated_at: String,
    pub(super) agreeing: Agreed,
    pub(super) unseen: Unseen,
}

/// The conversation as the recipient will read it, with what Git needs beside it.
async fn pack(ctx: &AppCtx, id: &str) -> Result<(Parcel, Vec<bot_exchanges::Loss>), ApiError> {
    let said = conversation::load(ctx, id).await?;
    let (path, _) = checkout::source(ctx, id, None).await?;
    let task = ctx
        .chat
        .chat_manager
        .get_chat(id)
        .and_then(|chat| chat.task_key);
    // A remote that can't be cloned elsewhere still leaves the recipient their own copy.
    let remote = source_remote(&path).await.ok().flatten();
    Ok((
        Parcel {
            title: said.title,
            adapter_id: said.adapter_id,
            branch: None,
            remote: remote.map(|found| Remote {
                name: found.name,
                url: found.address.as_str().to_owned(),
            }),
            rows: said.rows,
            task_key: task.filter(|key| is_shared_task(key)),
            left_out: Vec::new(),
        },
        said.losses,
    ))
}

fn loss_kinds(
    losses: &[bot_exchanges::Loss],
    scheduled: bool,
    ignored: bool,
) -> BTreeSet<LossKind> {
    let mut kinds: BTreeSet<_> = losses
        .iter()
        .map(|loss| match loss {
            bot_exchanges::Loss::BotAnswer { .. } => LossKind::BotAnswer,
            bot_exchanges::Loss::Attachment { .. } => LossKind::Attachment,
        })
        .collect();
    if scheduled {
        kinds.insert(LossKind::Scheduled);
    }
    if ignored {
        kinds.insert(LossKind::Ignored);
    }
    kinds
}

/// Needs the chat's move lock. Without `agreed` nothing counts as unseen, and
/// without `leave_out` the files it names stay behind again.
pub(super) async fn capture(
    ctx: &AppCtx,
    id: &str,
    advert: &DestinationAdvert,
    leave_out: Option<&[String]>,
    agreed: Option<&Agreed>,
) -> Result<Travelling, Held> {
    let other = held(HoldUp::Other);
    let (mut parcel, losses) = pack(ctx, id).await.map_err(&other)?;
    let scheduled = scheduled::of(ctx, id).await;

    let (path, updated_at) = checkout::source(ctx, id, None).await.map_err(&other)?;
    let offer = prepare_offer(
        &path,
        advert,
        leave_out,
        agreed.map(|agreed| &agreed.content),
    )
    .await?;
    let review = &offer.prepared.review;
    parcel.branch.clone_from(&review.branch);
    parcel.left_out.clone_from(&review.left_out.items);
    let size = parcel.check_size(&offer.prepared.payload);
    size.map_err(held(HoldUp::Size))?;
    let kinds = loss_kinds(&losses, !scheduled.is_empty(), review.ignored.total > 0);
    let new = |kind: &LossKind| agreed.is_some_and(|agreed| !agreed.losses.contains(kind));
    let unseen = Unseen {
        content: offer.unseen,
        losses: kinds.iter().copied().filter(new).collect(),
    };
    Ok(Travelling {
        parcel,
        prepared: offer.prepared,
        losses,
        scheduled,
        updated_at,
        agreeing: Agreed {
            content: offer.agreeing,
            losses: kinds,
        },
        unseen,
    })
}

/// [`capture`] of exactly what the owner reviewed and confirmed.
pub(super) async fn capture_reviewed(
    ctx: &AppCtx,
    id: &str,
    check: &checkout::Check,
) -> Result<Travelling, Held> {
    let leave_out = Some(check.leave_out.as_slice());
    let found = capture(ctx, id, &check.advert, leave_out, None).await?;
    let fingerprint = &found.prepared.payload.manifest.fingerprint;
    if found.updated_at != check.updated_at || *fingerprint != check.fingerprint {
        let error = conflict("The session changed since you reviewed it. Review it again.");
        return Err(held(HoldUp::Review)(error));
    }
    Ok(found)
}
