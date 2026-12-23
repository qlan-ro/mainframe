//! Mainframe Cloud accepts identities from the service authentication middleware.
#![forbid(unsafe_code)]

mod access;
pub mod artifacts;
pub mod backup;
mod bots;
mod error;
mod handoffs;
mod http;
mod identity;
mod invitations;
mod issues;
mod knowledge;
mod limits;
mod model;
mod notices;
mod projects;
mod relay;
mod secret;
mod sessions;
mod shares;
mod storage;
mod store;
pub mod templates;
mod validate;
mod workers;

pub use error::{ApiError, ApiResult, Body, Data};
pub use handoffs::{HandoffOffer, HandoffStatus, NewHandoffOffer};
pub use http::{queue_router, router, service_routes};
pub use identity::{Caller, VerifiedMember};
pub use issues::{IssuePatch, NewComment, NewIssue};
pub use knowledge::{
    InstructionRevision, InstructionsEdit, Knowledge, KnowledgeEntry, NewKnowledgeEntry,
};
pub use model::{Comment, Invitation, Issue, Member, Profile, Project};
pub use sessions::SessionGrant;
pub use storage::{GIB, StorageLimits};
pub use store::{CloudStore, CloudStoreError};
pub use templates::{BotTemplate, PublishTemplate, ReplaceTemplate};
