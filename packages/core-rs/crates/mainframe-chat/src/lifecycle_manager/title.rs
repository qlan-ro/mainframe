use super::*;
use crate::title_generator::resolve_title_binary;
use mainframe_services::settings::read_setting;
impl ChatLifecycleManager {
    pub(crate) async fn do_generate_title(&self, chat_id: &str, content: &str) {
        // The title task is spawned, so it can outlive the chat it was
        // spawned for (#287): a bare unlogged return here was indistinguishable
        // from every other silent title-generation outcome.
        let Some(cell) = self.get_active(chat_id) else {
            debug!(
                chat_id,
                reason = "chat_not_active",
                "title generation skipped"
            );
            return;
        };
        let adapter_id = cell.lock_recover().chat.adapter_id.clone();
        if read_setting(
            self.shared.deps.settings(),
            "general",
            "titleGeneration.disabled",
        )
        .await
        .as_deref()
            == Some("true")
        {
            debug!(
                chat_id,
                adapter_id = %adapter_id,
                reason = "disabled_by_setting",
                "title generation skipped"
            );
            return;
        }
        let binary = resolve_title_binary(
            self.provider_setting(&adapter_id, "titleBinary").await,
            &adapter_id,
        );

        if let Some(title) = self
            .shared
            .deps
            .generate_title(&adapter_id, content, &binary)
            .await
        {
            self.apply_generated_title(&cell, title);
        } else {
            debug!(
                chat_id,
                adapter_id = %adapter_id,
                reason = "no_title",
                "title generation produced no title"
            );
        }
    }

    pub(super) fn apply_generated_title(&self, cell: &Arc<Mutex<ActiveChat>>, title: String) {
        let chat = {
            let mut guard = cell.lock_recover();
            guard.chat.title = Some(title.clone());
            guard.chat.clone()
        };
        self.shared
            .prepare_live_update(
                &chat.id,
                &ChatPatch {
                    title: Some(title),
                    ..Default::default()
                },
            )
            .emit(chat, None);
    }
}
