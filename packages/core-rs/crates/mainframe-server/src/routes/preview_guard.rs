//! Keeps an interactive preview without network from reaching out by ways its content
//! policy does not cover.

const GUARD: &str = include_str!("preview_guard.js");
const SLOT: &str = "/*__GUARD__*/";

/// Gives a preview's host page the functions that close a page's network.
pub(super) fn host(template: &str) -> String {
    template.replacen(SLOT, GUARD, 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_host_page_carries_the_guard_intact() {
        for template in [
            include_str!("bundle_previews/host.html"),
            include_str!("html_previews/host.html"),
            include_str!("workspace_html/host.html"),
        ] {
            let page = host(template);
            assert!(page.contains("function closeNetwork("));
            assert!(!page.contains(SLOT));
            assert_eq!(page.matches("</script>").count(), 1);
        }
    }
}
