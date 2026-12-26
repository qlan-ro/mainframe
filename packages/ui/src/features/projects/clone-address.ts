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
      if (url.username && url.hostname !== 'dev.azure.com') return null;
      url.username = '';
    } else if (url.protocol !== 'ssh:' || !/^(?!-)[\w.-]*$/.test(url.username)) return null;
    return url.href;
  } catch {
    return null;
  }
}
