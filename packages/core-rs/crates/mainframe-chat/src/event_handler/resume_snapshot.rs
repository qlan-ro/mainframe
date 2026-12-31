use super::display_projection::streaming_leaf_kind;
use super::*;
use crate::message_cache::ProjectionRun;

impl EventHandler {
    pub fn display_snapshot(
        &self,
        chat_id: &str,
        raw: &[ChatMessage],
    ) -> (Vec<DisplayMessage>, Option<StreamingLeafKind>) {
        self.read_display_snapshot(chat_id, raw, |messages, streaming| {
            (messages.to_vec(), streaming)
        })
    }

    /// Over `raw`, not the cached list: a cold load can evict itself before
    /// this read.
    pub fn read_display_snapshot<R>(
        &self,
        chat_id: &str,
        raw: &[ChatMessage],
        read: impl FnOnce(&[DisplayMessage], Option<StreamingLeafKind>) -> R,
    ) -> R {
        let lane = self.display.lanes.of(chat_id);
        let _turn = lane.lock_recover();
        let overlay = self.partial_overlays.message_for(chat_id);
        let mut run = self.messages.lock_recover().begin_projection(chat_id);
        drop(std::mem::take(&mut run.history));
        self.read_run(chat_id, run, raw, overlay.as_ref(), read)
    }

    pub(crate) fn try_read_cached_resume<R, F>(&self, chat_id: &str, read: F) -> Result<R, F>
    where
        F: FnOnce(&[DisplayMessage], Option<StreamingLeafKind>, Vec<ControlRequest>) -> R,
    {
        let pending = self.permissions.lock_recover().raised(chat_id);
        let lane = self.display.lanes.of(chat_id);
        let _turn = lane.lock_recover();
        let (mut run, overlay) = {
            let mut cache = self.messages.lock_recover();
            if cache.get(chat_id).is_none_or(Vec::is_empty) {
                return Err(read);
            }
            // Finalization removes the overlay before appending.
            let overlay = self.partial_overlays.message_for(chat_id);
            (cache.begin_projection(chat_id), overlay)
        };
        let raw = std::mem::take(&mut run.history);
        let result = self.read_run(
            chat_id,
            run,
            &raw,
            overlay.as_ref(),
            |messages, streaming| read(messages, streaming, pending),
        );
        Ok(result)
    }

    /// Project the exact way a live emission does, but never notify: what the
    /// read ran ahead of goes out with the next emission.
    fn read_run<R>(
        &self,
        chat_id: &str,
        mut run: ProjectionRun,
        raw: &[ChatMessage],
        overlay: Option<&ChatMessage>,
        read: impl FnOnce(&[DisplayMessage], Option<StreamingLeafKind>) -> R,
    ) -> R {
        let deps = &self.shared.deps;
        let categories = deps.get_tool_categories(chat_id);
        let delta = run.project(raw, overlay, categories.as_ref(), || {
            deps.display_projector(chat_id)
        });
        let result = delta
            .snapshot
            .read(|messages| read_streaming(messages, overlay, read));
        self.messages
            .lock_recover()
            .end_projection(chat_id, run, Some(delta));
        result
    }

    /// Display ordinals a snapshot read projected ahead of the live revisions.
    /// Waits for an update on its way, which may be carrying them.
    pub(crate) fn unemitted_ordinals(&self, chat_id: &str) -> Vec<usize> {
        let lane = self.display.lanes.of(chat_id);
        let _turn = lane.lock_recover();
        self.messages.lock_recover().unemitted_ordinals(chat_id)
    }
}

fn read_streaming<R>(
    messages: &[DisplayMessage],
    overlay: Option<&ChatMessage>,
    read: impl FnOnce(&[DisplayMessage], Option<StreamingLeafKind>) -> R,
) -> R {
    let streaming = overlay.and_then(|overlay| streaming_leaf_kind(Some(overlay), messages.last()));
    read(messages, streaming)
}
