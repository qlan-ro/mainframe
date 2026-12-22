//! Provider segments: one chat, many provider-native sessions. Tool
//! categories across adapters (`categories`). History
//! composition (`compose`, `partition`) and its newest-first window read
//! (`compose_window`), the divider message (`divider`),
//! switch planning and refusals (`switch_plan`, `switch_rules`), the fork
//! row plan the fork features use (`fork_plan`), and an unsent fork's switch
//! (`fork_borrow`), and the strict read of every native transcript a steer's
//! receipt needs (`native_reads`). The compose reads each native in two
//! steps (`native_load`), so a full compose can be pinned to every source it
//! read (`pins`).

pub mod categories;
pub mod compose;
pub mod compose_window;
pub mod divider;
pub mod fork_borrow;
pub mod fork_plan;
pub(crate) mod native_load;
pub(crate) mod native_reads;
pub mod partition;
pub(crate) mod pins;
pub mod switch_plan;
pub mod switch_rules;

#[cfg(test)]
#[path = "../segments_tests.rs"]
mod tests;

use mainframe_types::seam_error::SeamError;
use mainframe_types::segment::{
    HandoffRecord, HandoffStatus, SegmentLayout, SegmentResultDelta, SwitchCommit,
};

/// The segment repository as the chat crate sees it. The daemon implements it
/// over `mainframe-db`; a deps impl without one (`ChatManagerDeps::
/// segment_store` → `None`) runs every chat as a single segment, exactly as
/// before segments existed.
pub trait SegmentStore: Send + Sync {
    /// Segments in ordinal order, their native rows, and live handoffs.
    fn layout(&self, chat_id: &str) -> Option<SegmentLayout>;
    /// Applies a planned switch in one transaction (mirror included).
    fn commit_switch(&self, commit: &SwitchCommit) -> Result<SegmentLayout, SeamError>;
    /// Moves the active segment onto a fresh native row (delta fallback).
    fn replace_active_native(&self, chat_id: &str) -> Result<SegmentLayout, SeamError>;
    /// Supersedes older pending rows, inserts `record`, stamps the marker.
    fn insert_pending_handoff(
        &self,
        record: &HandoffRecord,
        start_marker: &str,
    ) -> Result<(), SeamError>;
    /// Returns whether the row changed.
    fn set_handoff_status(&self, handoff_id: &str, status: HandoffStatus) -> bool;
    /// Adds one turn's deltas to the active segment.
    fn add_result(&self, chat_id: &str, delta: &SegmentResultDelta);
    /// Whether any owned native row has a provider id.
    fn has_native_id(&self, chat_id: &str) -> bool;
    /// Records a relocated transcript path on one native row.
    fn set_session_file_path(&self, native_ref: &str, path: &str);
}
