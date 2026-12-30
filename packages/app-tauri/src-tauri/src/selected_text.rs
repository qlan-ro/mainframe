//! "New session in Mainframe" in the Services menu of other apps (`NSServices` in Info.plist). The selected text is
//! only handed to the page, which quotes it in a new session: nothing is sent or run.

use std::sync::OnceLock;

use objc2::rc::Retained;
use objc2::runtime::NSObject;
use objc2::{define_class, msg_send, AnyThread};
use objc2_app_kit::{
    NSPasteboard, NSPasteboardTypeString, NSRegisterServicesProvider, NSRunningApplication,
    NSWorkspace,
};
use objc2_foundation::{ns_string, NSBundle, NSString};
use serde_json::{json, Value};
use tauri::AppHandle;

const LIMIT: usize = 50_000;

static APP: OnceLock<AppHandle> = OnceLock::new();

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and the type does not implement `Drop`.
    #[unsafe(super(NSObject))]
    #[name = "MainframeServices"]
    struct Services;

    impl Services {
        #[unsafe(method(newSession:userData:error:))]
        fn new_session(
            &self,
            pasteboard: &NSPasteboard,
            _: Option<&NSString>,
            _: *mut *mut NSString,
        ) {
            // SAFETY: a constant of AppKit.
            let text = pasteboard.stringForType(unsafe { NSPasteboardTypeString });
            let quote = text.and_then(|text| quote(&text.to_string(), app_in_front()));
            if let (Some(app), Some(quote)) = (APP.get(), quote) {
                crate::arrivals::arrive(app, "text", quote);
            }
        }
    }
);

/// The app the text comes from: the service runs before Mainframe takes its place.
fn app_in_front() -> Option<String> {
    let front = NSWorkspace::sharedWorkspace().frontmostApplication()?;
    let own = NSRunningApplication::currentApplication();
    (front.processIdentifier() != own.processIdentifier())
        .then(|| front.localizedName())?
        .map(|name| name.to_string())
}

fn quote(selected: &str, from: Option<String>) -> Option<Value> {
    let text = selected.replace("\r\n", "\n").replace(['\r', '\0'], "\n");
    let text = text.trim_matches('\n');
    let cut = text.char_indices().nth(LIMIT).map(|(at, _)| at);
    let kept = &text[..cut.unwrap_or(text.len())];
    (!kept.trim().is_empty())
        .then(|| json!({ "text": kept, "from": from, "shortened": cut.is_some() }))
}

/// Only the app itself: a development build would take the installed one's requests.
pub fn offer_service(app: &AppHandle) {
    let id = NSBundle::mainBundle().bundleIdentifier();
    if id.is_none_or(|id| id.to_string() != "ro.qlan.mainframe") || APP.set(app.clone()).is_err() {
        return;
    }
    // SAFETY: the plain initializer of NSObject.
    let services: Retained<Services> = unsafe { msg_send![Services::alloc(), init] };
    // SAFETY: the provider answers the message that Info.plist names, and stays for the app's life.
    unsafe { NSRegisterServicesProvider(Some(&services), ns_string!("Mainframe")) };
    std::mem::forget(services);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_selection_becomes_plain_text_of_a_bounded_length() {
        let mail = || Some("Mail".to_owned());
        assert_eq!(
            quote("\r\n  one\r\ntwo\r\0<b>$(rm)</b>\n", mail()),
            Some(
                json!({ "text": "  one\ntwo\n\n<b>$(rm)</b>", "from": "Mail", "shortened": false })
            )
        );
        assert_eq!(quote(" \n\t ", mail()), None);
        let long = quote(&"é".repeat(LIMIT + 1), None).unwrap();
        assert_eq!(long["text"].as_str().unwrap().chars().count(), LIMIT);
        assert_eq!(long["shortened"], true);
    }

    #[test]
    fn info_plist_names_the_message_the_handler_answers() {
        let plist = include_str!("../Info.plist");
        assert!(plist.contains("<string>newSession</string>"));
        assert!(plist.contains("<string>New session in Mainframe</string>"));
        let services: Retained<Services> = unsafe { msg_send![Services::alloc(), init] };
        let selector = objc2::sel!(newSession:userData:error:);
        let answers: bool = unsafe { msg_send![&services, respondsToSelector: selector] };
        assert!(answers);
    }
}
