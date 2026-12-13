//! The handshake gate every inbound frame passes first. Before a successful
//! `initialize`, other requests get `-32600` and notifications are dropped.
//! `initialize` may repeat until the first other request; the latest success
//! replaces every opt-in of the one before it.

use mainframe_acp::rpc::{self, InboundFrame};
use mainframe_acp::{ClientOptions, DaemonInfo, dispatch_with_prompt};

use super::super::facade_conn::FacadeConnection;
use super::super::ports::ManagerPorts;
use super::wire;

pub(super) enum Admission {
    /// A session frame for the router.
    Route(InboundFrame),
    /// Handled here; `Some` is the reply to write back.
    Done(Option<String>),
}

pub(super) async fn admit(
    frame: InboundFrame,
    daemon: &DaemonInfo,
    ports: &ManagerPorts,
    connection: &FacadeConnection,
) -> Admission {
    match frame {
        InboundFrame::Request(request) if request.method == "initialize" => {
            if connection.is_sealed() {
                let refusal = rpc::error_response(request.id, mainframe_acp::initialize_too_late());
                return Admission::Done(Some(wire(&refusal)));
            }
            let options = request
                .params
                .as_ref()
                .map(ClientOptions::from_initialize)
                .unwrap_or_default();
            let frame = InboundFrame::Request(request);
            let outcome = dispatch_with_prompt(frame, daemon, ports, false).await;
            if outcome.negotiated {
                connection.negotiate(options);
            }
            Admission::Done(outcome.reply)
        }
        InboundFrame::Request(request) if !connection.is_negotiated() => {
            Admission::Done(Some(wire(&rpc::error_response(
                request.id,
                mainframe_acp::initialize_required(),
            ))))
        }
        InboundFrame::Notification(_) if !connection.is_negotiated() => Admission::Done(None),
        InboundFrame::Request(request) => {
            connection.seal();
            Admission::Route(InboundFrame::Request(request))
        }
        frame => Admission::Route(frame),
    }
}
