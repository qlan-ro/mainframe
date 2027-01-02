/** Calls `save` when the page may not come back. A quit of the desktop app only hides the page: WebKit sends it no `pagehide`. */
export function onPageGoing(save: () => void): () => void {
  const hidden = () => {
    if (document.hidden) save();
  };
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', hidden);
  return () => {
    window.removeEventListener('pagehide', save);
    document.removeEventListener('visibilitychange', hidden);
  };
}
