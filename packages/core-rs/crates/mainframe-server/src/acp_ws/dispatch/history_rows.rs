//! History answers as turn rows (#467), for a connection that opted in: the
//! rows `mainframe_acp` grouped, stamped with the hub's state of the last
//! turn and packed as the connection takes history.

use mainframe_acp::history_page::PageOptions;
use mainframe_acp::turn_rows::{self, PackedRows};
use mainframe_types::acp::extensions::{HistoryAroundResult, HistoryPageResult, TurnRow};

use super::super::super::facade_conn::FacadeConnection;
use super::super::super::hub::FacadeHub;

/// The page options a connection's opt-ins ask for.
pub(super) fn page_options(connection: &FacadeConnection) -> PageOptions {
    PageOptions {
        previews: connection.is_replay_result_previews_opted_in(),
        compressed: connection.is_compressed_replay_opted_in(),
        lazy_tool_images: connection.is_lazy_tool_images_opted_in(),
        binary: connection.is_binary_history_frames_opted_in(),
        turn_rows: connection.is_turn_rows_opted_in(),
        full_steps: false,
    }
}

fn pack(hub: &FacadeHub, chat_id: &str, rows: Vec<TurnRow>, options: PageOptions) -> PackedRows {
    let stamp = hub.page_row_stamp(chat_id);
    turn_rows::pack(chat_id, rows, &stamp, options.compressed, options.binary)
}

pub(super) fn pack_page(
    hub: &FacadeHub,
    chat_id: &str,
    result: &mut HistoryPageResult,
    options: PageOptions,
) {
    let Some(rows) = result.rows.take() else {
        return;
    };
    let packed = pack(hub, chat_id, rows, options);
    result.rows = packed.rows;
    result.row_batches = packed.row_batches;
    result.row_frames = packed.row_frames;
    result.batch_frames = packed.batch_frames;
    result.frames = packed.frames;
}

pub(super) fn pack_around(
    hub: &FacadeHub,
    chat_id: &str,
    result: &mut HistoryAroundResult,
    options: PageOptions,
) {
    let Some(rows) = result.rows.take() else {
        return;
    };
    let packed = pack(hub, chat_id, rows, options);
    result.rows = packed.rows;
    result.row_batches = packed.row_batches;
    result.row_frames = packed.row_frames;
    result.batch_frames = packed.batch_frames;
    result.frames = packed.frames;
}
