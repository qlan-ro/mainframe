import { MarkdownIt } from 'react-native-markdown-display';

/**
 * The single markdown-it instance the transcript renders with.
 *
 * - `linkify` turns bare URLs typed in prose (not code/fence) into link nodes, so they
 *   pick up the same accent + underline + tap-to-open path as authored `[text](url)` links.
 * - `typographer` matches the library default we'd otherwise replace by passing our own instance.
 */
export const markdownParser = MarkdownIt({ typographer: true, linkify: true });

// Only linkify URLs that carry an explicit scheme (https://, mailto:, …). Fuzzy matching
// treats any `word.tld` as a link, which turned file paths like `state.rs` (Serbia's `.rs`
// TLD) into bogus links. Requiring a scheme keeps real URLs working and leaves paths alone.
markdownParser.linkify.set({ fuzzyLink: false, fuzzyEmail: false, fuzzyIP: false });
