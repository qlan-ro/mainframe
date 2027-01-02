//! What macOS knows about a file, and the app for its type.

use super::{extension_of, name_of, Kind, Target};
use objc2_app_kit::NSWorkspace;
use objc2_core_foundation::CFString;
use objc2_core_services::LSRolesMask;
use objc2_foundation::{NSNumber, NSString, NSURLIsAliasFileKey, NSURL};
use objc2_uniform_type_identifiers::UTType;
use std::path::{Path, PathBuf};

/// Whether the system shows this directory as one file, as it does with an app.
pub(super) fn is_package(path: &Path) -> bool {
    NSWorkspace::sharedWorkspace().isFilePackageAtPath(&NSString::from_str(&path.to_string_lossy()))
}

/// Whether this is a Finder alias, which opens another file than itself. A file
/// the system can't answer for counts as one.
pub(super) fn is_alias(path: &Path) -> bool {
    let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
    let mut value = None;
    // SAFETY: the key is a constant of the system and its value is an `NSNumber`.
    let asked = unsafe { url.getResourceValue_forKey_error(&mut value, NSURLIsAliasFileKey) };
    let answer = value.and_then(|value| value.downcast::<NSNumber>().ok());
    asked.is_err() || answer.is_none_or(|alias| alias.as_bool())
}

/// The app for the type of `target`. A file can carry its own choice of app,
/// which plain `open` follows, so the file itself is never asked.
pub(super) fn application(target: &Target) -> Result<PathBuf, String> {
    let extension = extension_of(&target.path).unwrap_or_default();
    let own_type = || {
        UTType::typeWithFilenameExtension(&NSString::from_str(&extension))
            .map(|known| known.identifier().to_string())
    };
    let shows = LSRolesMask::Viewer | LSRolesMask::Editor;
    match target.kind {
        Kind::Folder => default_app("public.folder", shows),
        Kind::Document => own_type().and_then(|known| default_app(&known, shows)),
        Kind::Text => own_type()
            .and_then(|known| default_app(&known, LSRolesMask::Editor))
            .or_else(|| default_app("public.plain-text", LSRolesMask::Editor)),
    }
    .ok_or_else(|| format!("No app on this Mac opens {}.", name_of(&target.path)))
}

// Its replacement in `NSWorkspace` can't tell an editor from an app that runs the file.
#[allow(deprecated)]
fn default_app(content_type: &str, roles: LSRolesMask) -> Option<PathBuf> {
    let content_type = CFString::from_str(content_type);
    // SAFETY: the error pointer may be null.
    let url = unsafe {
        objc2_core_services::LSCopyDefaultApplicationURLForContentType(
            &content_type,
            roles,
            std::ptr::null_mut(),
        )
    }?;
    url.to_file_path()
}
