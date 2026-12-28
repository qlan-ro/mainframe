/** A host's own prefix, or a long run of letters and digits. */
const looksLikeToken = (name: string) =>
  /^(?:gh[a-z]_|github_pat_|gl(?:pat|oas|dt|rt|cbt|ptt|ft|agent|soat|imt)-)/i.test(name) ||
  (name.match(/[a-z\d]{20,}/gi) ?? []).some((run) => run.length >= 32 || /\d/.test(run));

export function repositoryAddress(input: string) {
  const text = input.trim();
  if (!text || /[\s\\?#]|::/.test(text)) return null;
  if (!text.includes('://')) {
    return /^(?:(?!-)[\w.-]+@)?(?!-)[\w.-]+:(?!-)[^@]+$/.test(text) ? text : null;
  }
  try {
    const url = new URL(text);
    if (!url.hostname || url.password || url.pathname.length < 2 || url.pathname.startsWith('/-')) return null;
    if (url.protocol === 'https:') {
      if (looksLikeToken(decodeURIComponent(url.username))) return null;
      url.username = '';
    } else if (url.protocol !== 'ssh:' || !/^(?!-)[\w.-]*$/.test(url.username)) return null;
    return url.href;
  } catch {
    return null;
  }
}
