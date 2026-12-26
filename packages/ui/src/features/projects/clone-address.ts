export function repositoryAddress(input: string) {
  const text = input.trim();
  if (!/^(?:https:\/\/|ssh:\/\/(?:git@)?|git@)[\w.-]+(?::\d+)?[/:][\w./-]+$/.test(text)) return null;
  if (text.startsWith('git@')) return /^git@[\w.-]+:[\w./-]+$/.test(text) ? text : null;
  try {
    const url = new URL(text);
    if (url.password || (url.username && !(url.protocol === 'ssh:' && url.username === 'git')) || url.pathname === '/')
      return null;
    return url.href;
  } catch {
    return null;
  }
}
