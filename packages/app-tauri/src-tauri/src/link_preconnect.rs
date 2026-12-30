//! Turns off WebKit's early connections to the address of a clicked link. The app opens
//! links in the system browser, so its own web view never uses them.

use objc2::rc::Retained;
use objc2::runtime::NSObject;
use objc2::{class, msg_send, sel};
use objc2_foundation::{ns_string, NSArray, NSString};

pub(super) fn turn_off(window: &tauri::WebviewWindow) {
    let result = window.with_webview(|webview| {
        // SAFETY: on macOS `inner` is the live WKWebView, and this runs on the main thread.
        let preferences: Retained<NSObject> = unsafe {
            let view = &*webview.inner().cast::<NSObject>();
            let configuration: Retained<NSObject> = msg_send![view, configuration];
            msg_send![&configuration, preferences]
        };
        if !turn_off_in(&preferences) {
            tracing::warn!("this WebKit has no setting for early link connections");
        }
    });
    if let Err(err) = result {
        tracing::warn!(%err, "could not reach the web view's preferences");
    }
}

fn turn_off_in(preferences: &NSObject) -> bool {
    let Some(feature) = feature() else {
        return false;
    };
    // SAFETY: WebKit added this selector together with `_features`.
    let _: () = unsafe { msg_send![preferences, _setEnabled: false, forFeature: &*feature] };
    true
}

/// WebKit has no public name for this setting, so an older version may lack it.
fn feature() -> Option<Retained<NSObject>> {
    let class = class!(WKPreferences);
    if !class.metaclass().responds_to(sel!(_features)) {
        return None;
    }
    // SAFETY: `_features` returns an array of objects with a string `key`.
    let features: Retained<NSArray<NSObject>> = unsafe { msg_send![class, _features] };
    features.iter().find(|feature| {
        let key: Retained<NSString> = unsafe { msg_send![&**feature, key] };
        &*key == ns_string!("LinkPreconnect")
    })
}
