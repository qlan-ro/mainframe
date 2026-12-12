use mainframe_chat::chat_surface::CompactionPhase;
use mainframe_types::acp::extensions::CompactionWirePhase;

use super::FacadeHub;
use super::raw_frame_kind::RawFrameKind;

impl FacadeHub {
    pub(crate) fn compaction_progress(&self, chat_id: &str) -> CompactionWirePhase {
        if self.compacting.contains(chat_id) {
            CompactionWirePhase::Started
        } else {
            CompactionWirePhase::Reset
        }
    }

    pub(super) fn finish_compaction(&self, chat_id: &str) {
        if self.compacting.remove(chat_id).is_some() {
            self.notify_compaction(chat_id, CompactionWirePhase::Reset);
        }
    }

    pub(super) fn handle_compaction(&self, chat_id: &str, phase: CompactionPhase) {
        let wire_phase = match phase {
            CompactionPhase::Started => {
                self.compacting.insert(chat_id.to_owned());
                CompactionWirePhase::Started
            }
            CompactionPhase::Reset => {
                self.compacting.remove(chat_id);
                CompactionWirePhase::Reset
            }
            CompactionPhase::Done => {
                self.compacting.remove(chat_id);
                self.reset_revision_epoch(chat_id);
                CompactionWirePhase::Done
            }
        };
        self.notify_compaction(chat_id, wire_phase);
    }

    fn notify_compaction(&self, chat_id: &str, phase: CompactionWirePhase) {
        let note = mainframe_acp::compaction_notification(chat_id, phase);
        self.push_notification(chat_id, &note, RawFrameKind::Compaction);
    }
}
