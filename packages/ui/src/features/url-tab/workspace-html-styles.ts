// A srcdoc frame inherits Tauri's style policy even with its own sandbox and CSP.
export function desktopPreviewHtml(srcDoc: string): string {
  const nonce = document.head.querySelector<HTMLStyleElement>('style[nonce]')?.nonce;
  if (!nonce || !/^[a-zA-Z0-9+/_-]+=*$/.test(nonce)) return srcDoc;

  // The daemon emits bare style tags and escapes markup in text and attributes.
  const html = srcDoc.includes(' style="') ? moveInlineStyles(srcDoc) : srcDoc;
  return html.replace(/<style>/g, `<style nonce="${nonce}">`);
}

// A nonce authorizes a stylesheet, never a style attribute.
function moveInlineStyles(srcDoc: string): string {
  const preview = document.implementation.createHTMLDocument();
  preview.documentElement.innerHTML = srcDoc;
  const rules: string[] = [];
  for (const element of preview.querySelectorAll('[style]')) {
    const css = element.getAttribute('style')!;
    element.removeAttribute('style');
    const key = String(rules.length);
    element.setAttribute('data-mf-inline', key);
    rules.push(`[data-mf-inline="${key}"]{${css.replace(/</g, '\\3c ')}}`);
  }
  if (rules.length) {
    const sheet = preview.createElement('style');
    sheet.textContent = rules.join('');
    preview.body.append(sheet);
  }
  return '<!doctype html>' + preview.documentElement.outerHTML;
}
