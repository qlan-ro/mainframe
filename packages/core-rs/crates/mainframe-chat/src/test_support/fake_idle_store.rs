macro_rules! idle_store_methods {
    () => {
        fn turn_instructions(
            &self,
            _chat_id: &str,
        ) -> Result<Option<mainframe_types::project_bots::TurnInstructions>, SeamError> {
            let bot = self.store.bot.lock_recover().clone();
            bot.transpose().map_err(SeamError::msg)
        }
        fn idle_queue_pause(
            &self,
            chat_id: &str,
        ) -> Result<Option<mainframe_db::idle_compaction_queue::QueuePause>, SeamError> {
            crate::test_support::storage_call("idle_queue_pause");
            let chat_id = chat_id.to_owned();
            self.idle_call(move |d| {
                mainframe_db::idle_compaction_queue::pause(d.connection(), &chat_id)
            })
        }
        fn idle_queue_set_pause(
            &self,
            chat_id: &str,
            reason: Option<&str>,
        ) -> Result<(), SeamError> {
            crate::test_support::storage_call("idle_queue_set_pause");
            if crate::test_support::FAIL_QUEUE_PAUSE.get() {
                return Err(SeamError::new(std::io::Error::other(
                    "queue store unavailable",
                )));
            }
            let (chat_id, reason) = (chat_id.to_owned(), reason.map(str::to_owned));
            self.idle_call(move |d| {
                mainframe_db::idle_compaction_queue::set_pause(
                    d.connection(),
                    &chat_id,
                    reason.as_deref(),
                )
            })
        }
        fn idle_queue_admit_results(&self, chat_id: &str) -> Result<(), SeamError> {
            crate::test_support::storage_call("idle_queue_admit_results");
            let chat_id = chat_id.to_owned();
            self.idle_call(move |d| {
                mainframe_db::idle_compaction_queue::admit_results(d.connection(), &chat_id)
            })
        }
        fn idle_markers(
            &self,
            chat_id: &str,
        ) -> Result<Vec<mainframe_types::chat::ChatMessage>, SeamError> {
            crate::test_support::storage_call("idle_markers");
            let chat_id = chat_id.to_owned();
            self.idle_call(move |d| {
                mainframe_db::idle_compaction::markers(d.connection(), &chat_id)
            })
        }
        fn idle_commands(
            &self,
            chat_id: &str,
        ) -> Result<Vec<mainframe_types::compaction::NativeCompactionRequest>, SeamError> {
            crate::test_support::storage_call("idle_commands");
            let chat_id = chat_id.to_owned();
            self.idle_call(move |d| {
                mainframe_db::idle_compaction::commands(d.connection(), &chat_id)
            })
        }
        fn session_move(
            &self,
            chat_id: &str,
        ) -> Result<Option<mainframe_db::session_moves::SourceMove>, SeamError> {
            crate::test_support::storage_call("session_move");
            let chat_id = chat_id.to_owned();
            self.idle_call(move |d| mainframe_db::session_moves::get(d.connection(), &chat_id))
        }
        fn handing_over(&self, chat_id: &str) -> Result<bool, SeamError> {
            crate::test_support::storage_call("handing_over");
            let chat_id = chat_id.to_owned();
            self.idle_call(move |d| {
                mainframe_db::person_handoffs::is_prepared(d.connection(), &chat_id)
            })
        }
        fn removed_bot(&self, chat_id: &str) -> Result<Option<String>, SeamError> {
            crate::test_support::storage_call("removed_bot");
            let chat_id = chat_id.to_owned();
            self.idle_call(move |d| d.project_bots.removed_bot(&chat_id))
        }
        fn withdraw_move_request(&self, chat_id: &str) -> Result<bool, SeamError> {
            crate::test_support::storage_call("withdraw_move_request");
            let chat_id = chat_id.to_owned();
            self.idle_call(move |d| {
                mainframe_db::session_move_requests::withdraw(d.connection(), &chat_id)
            })
        }
        fn chats_awaiting_decision(&self) -> Result<std::collections::HashSet<String>, SeamError> {
            crate::test_support::storage_call("chats_awaiting_decision");
            self.idle_call(|d| mainframe_db::orchestration::chats_awaiting_decision(d.connection()))
        }
        fn idle_queue_put(
            &self,
            chat_id: &str,
            input: &mainframe_db::idle_compaction_queue::QueuedInput,
        ) -> Result<(), SeamError> {
            crate::test_support::storage_call("idle_queue_put");
            let (chat_id, input) = (chat_id.to_owned(), input.clone());
            self.idle_call(move |d| {
                mainframe_db::idle_compaction_queue::put(d.connection(), &chat_id, &input)
            })
        }
        fn idle_queue_replace(
            &self,
            chat_id: &str,
            previous: &str,
            input: &mainframe_db::idle_compaction_queue::QueuedInput,
        ) -> Result<bool, SeamError> {
            crate::test_support::storage_call("idle_queue_replace");
            let (chat_id, previous, input) =
                (chat_id.to_owned(), previous.to_owned(), input.clone());
            self.idle_call(move |d| {
                mainframe_db::idle_compaction_queue::replace(
                    d.connection(),
                    &chat_id,
                    &previous,
                    &input,
                )
            })
        }
        fn idle_queue_put_back(
            &self,
            chat_id: &str,
            input: &mainframe_db::idle_compaction_queue::QueuedInput,
        ) -> Result<bool, SeamError> {
            crate::test_support::storage_call("idle_queue_put_back");
            let (chat_id, input) = (chat_id.to_owned(), input.clone());
            self.idle_call(move |d| {
                mainframe_db::idle_compaction_queue::put_back(d.connection(), &chat_id, &input)
            })
        }
        fn idle_queue_list(
            &self,
            chat_id: &str,
        ) -> Result<Vec<mainframe_db::idle_compaction_queue::QueuedInput>, SeamError> {
            crate::test_support::storage_call("idle_queue_list");
            if crate::test_support::FAIL_QUEUE_READ.get() {
                return Err(SeamError::new(std::io::Error::other(
                    "queue store unavailable",
                )));
            }
            let chat_id = chat_id.to_owned();
            self.idle_call(move |d| {
                mainframe_db::idle_compaction_queue::list(d.connection(), &chat_id)
            })
        }
        fn idle_queue_remove(&self, chat_id: &str, uuid: &str) -> Result<bool, SeamError> {
            crate::test_support::storage_call("idle_queue_remove");
            self.idle_take(chat_id, uuid, false)
        }
        fn idle_queue_discard(&self, chat_id: &str, uuid: &str) -> Result<bool, SeamError> {
            crate::test_support::storage_call("idle_queue_discard");
            self.idle_take(chat_id, uuid, true)
        }
        fn idle_queue_reconcile_result(
            &self,
            chat_id: &str,
            read: &mainframe_db::idle_compaction_queue::QueuedInput,
            action: mainframe_db::idle_compaction_queue::ResultAction,
        ) -> Result<Option<mainframe_db::idle_compaction_queue::ResultChange>, SeamError> {
            crate::test_support::storage_call("idle_queue_reconcile_result");
            let (chat_id, read) = (chat_id.to_owned(), read.clone());
            self.idle_call(move |d| {
                mainframe_db::idle_compaction_queue::reconcile_result(
                    d.connection(),
                    &chat_id,
                    &read,
                    action,
                )
            })
        }
        fn enqueue_task_result(
            &self,
            chat_id: &str,
            input: &mainframe_db::idle_compaction_queue::QueuedInput,
        ) -> Result<bool, SeamError> {
            crate::test_support::storage_call("enqueue_task_result");
            let (chat_id, input) = (chat_id.to_owned(), input.clone());
            self.idle_call(move |d| {
                mainframe_db::idle_compaction_queue::put_task_result(
                    d.connection(),
                    &chat_id,
                    &input,
                )
            })
        }
        fn idle_run_begin(&self, chat_id: &str, generation: &str) -> Result<(), SeamError> {
            crate::test_support::storage_call("idle_run_begin");
            let (chat_id, generation) = (chat_id.to_owned(), generation.to_owned());
            self.idle_call(move |d| {
                mainframe_db::idle_compaction::begin(d.connection(), &chat_id, &generation)
            })
        }
        fn idle_run_complete(
            &self,
            chat_id: &str,
            generation: &str,
            at: Option<i64>,
        ) -> Result<(), SeamError> {
            crate::test_support::storage_call("idle_run_complete");
            let (chat_id, generation) = (chat_id.to_owned(), generation.to_owned());
            self.idle_call(move |d| {
                mainframe_db::idle_compaction::complete(d.connection(), &chat_id, &generation, at)
            })
        }
        fn idle_run_get(
            &self,
            chat_id: &str,
        ) -> Result<Option<mainframe_db::idle_compaction::RealRun>, SeamError> {
            crate::test_support::storage_call("idle_run_get");
            let chat_id = chat_id.to_owned();
            self.idle_call(move |d| mainframe_db::idle_compaction::get(d.connection(), &chat_id))
        }
        fn idle_run_claim(
            &self,
            chat_id: &str,
            generation: &str,
            request: &mainframe_types::compaction::NativeCompactionRequest,
        ) -> Result<bool, SeamError> {
            crate::test_support::storage_call("idle_run_claim");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(false);
            };
            let (chat_id, generation, request) =
                (chat_id.to_owned(), generation.to_owned(), request.clone());
            let result = db
                .call_blocking(move |d| {
                    mainframe_db::idle_compaction::claim(
                        d.connection(),
                        &chat_id,
                        &generation,
                        &request,
                    )
                })
                .map_err(SeamError::new);
            if let Some(hook) = self.store.idle_claim_hook.lock_recover().as_ref() {
                hook();
            }
            result
        }
        fn idle_record(
            &self,
            chat_id: &str,
            metadata: &mainframe_types::compaction::CompactionMetadata,
        ) -> Result<bool, SeamError> {
            crate::test_support::storage_call("idle_record");
            let (chat_id, metadata) = (chat_id.to_owned(), metadata.clone());
            self.idle_call(move |d| {
                mainframe_db::idle_compaction::record(d.connection(), &chat_id, &metadata)
            })
        }
        fn idle_provenance(
            &self,
            chat_id: &str,
        ) -> Result<Vec<mainframe_types::compaction::CompactionMetadata>, SeamError> {
            crate::test_support::storage_call("idle_provenance");
            let chat_id = chat_id.to_owned();
            self.idle_call(move |d| {
                mainframe_db::idle_compaction::provenance(d.connection(), &chat_id)
            })
        }
    };
}
pub(crate) use idle_store_methods;

impl super::FakeDeps {
    pub(crate) fn idle_take(
        &self,
        chat_id: &str,
        uuid: &str,
        discard: bool,
    ) -> Result<bool, mainframe_types::seam_error::SeamError> {
        use mainframe_db::idle_compaction_queue::{discard as drop_row, remove};
        let (chat_id, uuid) = (chat_id.to_owned(), uuid.to_owned());
        let take = if discard { drop_row } else { remove };
        self.idle_call(move |d| take(d.connection(), &chat_id, &uuid))
    }

    /// Runs `call` on the queue's database; `T::default()` without one.
    pub(crate) fn idle_call<T: Default + Send + 'static>(
        &self,
        call: impl FnOnce(&mainframe_db::DatabaseManager) -> Result<T, mainframe_db::DbError>
        + Send
        + 'static,
    ) -> Result<T, mainframe_types::seam_error::SeamError> {
        let Some(db) = self.store.idle_db.get() else {
            return Ok(T::default());
        };
        db.call_blocking(call)
            .map_err(mainframe_types::seam_error::SeamError::new)
    }
}
