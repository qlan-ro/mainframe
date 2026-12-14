use super::FacadeConnection;
use mainframe_acp::{ClientOptions, OptInNotification};
use mainframe_types::sync::LockExt as _;
use std::sync::atomic::Ordering;

impl FacadeConnection {
    pub(crate) fn is_negotiated(&self) -> bool {
        self.negotiated.load(Ordering::Acquire)
    }

    /// A successful `initialize`: its opt-ins replace the previous ones whole.
    pub(crate) fn negotiate(&self, options: ClientOptions) {
        *self.options.lock_recover() = options;
        self.negotiated.store(true, Ordering::Release);
    }

    /// Record that a request other than `initialize` arrived.
    pub(crate) fn seal(&self) {
        self.sealed.store(true, Ordering::Relaxed);
    }

    pub(crate) fn is_sealed(&self) -> bool {
        self.sealed.load(Ordering::Relaxed)
    }

    pub(crate) fn options(&self) -> ClientOptions {
        *self.options.lock_recover()
    }

    /// Sends one of Mainframe's own notifications, unthrottled, if this
    /// connection opted into it.
    pub(crate) fn send_opted_in<T: serde::Serialize>(&self, kind: OptInNotification, note: &T) {
        if self.options().wants(kind) {
            self.send_json(note);
        }
    }

    /// `_mainframe.dev/resync` for one session, unthrottled, if opted into.
    pub(crate) fn send_resync(&self, session_id: &str) {
        let note = mainframe_acp::resync_notification(session_id);
        self.send_opted_in(OptInNotification::Resync, &note);
    }

    pub(crate) fn is_heartbeat_opted_in(&self) -> bool {
        self.is_negotiated() && self.options().heartbeat
    }

    pub(crate) fn is_revision_cursors_opted_in(&self) -> bool {
        self.options().revision_cursors
    }

    pub(crate) fn is_replay_result_previews_opted_in(&self) -> bool {
        self.options().replay_result_previews
    }

    pub(crate) fn is_compressed_replay_opted_in(&self) -> bool {
        self.options().compressed_replay
    }

    pub(crate) fn is_windowed_history_opted_in(&self) -> bool {
        self.options().windowed_history
    }

    pub(crate) fn is_lazy_tool_images_opted_in(&self) -> bool {
        self.options().lazy_tool_images
    }

    pub(crate) fn is_binary_history_frames_opted_in(&self) -> bool {
        self.options().binary_history_frames
    }

    pub(crate) fn is_turn_rows_opted_in(&self) -> bool {
        self.options().turn_rows
    }

    /// Queue snapshots, and the draft of a withdrawn queued prompt.
    pub(crate) fn is_queued_prompts_opted_in(&self) -> bool {
        self.options().queued_prompts
    }

    /// Set once, as the socket opens, from the profile's adapter.
    pub(crate) fn report_background(&self) {
        self.reports_background.store(true, Ordering::Relaxed);
    }

    pub(crate) fn reports_background(&self) -> bool {
        self.reports_background.load(Ordering::Relaxed)
    }
}

#[cfg(test)]
impl FacadeConnection {
    fn opt_in(&self, set: impl FnOnce(&mut ClientOptions)) {
        set(&mut self.options.lock_recover());
    }

    pub(crate) fn mark_negotiated(&self) {
        self.negotiated.store(true, Ordering::Release);
    }

    pub fn mark_revision_cursors_opted_in(&self) {
        self.opt_in(|options| options.revision_cursors = true);
    }

    pub(crate) fn mark_compressed_replay_opted_in(&self) {
        self.opt_in(|options| options.compressed_replay = true);
    }

    pub(crate) fn mark_windowed_history_opted_in(&self) {
        self.opt_in(|options| options.windowed_history = true);
    }

    pub(crate) fn mark_lazy_tool_images_opted_in(&self) {
        self.opt_in(|options| options.lazy_tool_images = true);
    }

    pub(crate) fn mark_binary_history_frames_opted_in(&self) {
        self.opt_in(|options| options.binary_history_frames = true);
    }

    pub(crate) fn mark_turn_rows_opted_in(&self) {
        self.opt_in(|options| options.turn_rows = true);
    }

    /// Every notification opt-in, as Mainframe's own clients send them.
    pub(crate) fn mark_notifications_opted_in(&self) {
        self.opt_in(|options| {
            options.queued_prompts = true;
            options.retry_markers = true;
            options.compaction_progress = true;
            options.resync = true;
            options.transcript_cleared = true;
        });
    }
}
