//! Mainframe Cloud membership, issues and shared artifacts: a SQLite store and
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
mod store;
mod validate;

pub use error::{ApiError, ApiResult, Body, Data};
pub use http::{router, routes};
pub use identity::{Caller, VerifiedMember};
pub use issues::{IssuePatch, NewComment, NewIssue};
pub use model::{Comment, Invitation, Issue, Member, Profile, Project};
pub use store::{CloudStore, CloudStoreError};
