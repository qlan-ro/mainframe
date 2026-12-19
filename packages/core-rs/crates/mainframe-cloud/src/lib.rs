//! Mainframe Cloud membership, issues, artifacts and shares: a SQLite store and
//! the `/v1` Axum routes. Identity comes only from a `VerifiedMember`
//! request extension that the service's authentication middleware inserts.
#![forbid(unsafe_code)]

mod access;
pub mod artifacts;
mod error;
mod http;
mod identity;
mod invitations;
mod issues;
mod model;
mod projects;
mod shares;
mod store;
pub mod templates;
mod validate;

pub use error::{ApiError, ApiResult, Body, Data};
pub use http::{router, routes};
pub use identity::{Caller, VerifiedMember};
pub use issues::{IssuePatch, NewComment, NewIssue};
pub use model::{Comment, Invitation, Issue, Member, Profile, Project};
pub use store::{CloudStore, CloudStoreError};
pub use templates::{BotTemplate, PublishTemplate, ReplaceTemplate};
