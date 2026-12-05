import { useEffect, useRef } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

export default function PastedTextEditor({ text }: { text: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      doc: text,
      extensions: [
        EditorState.readOnly.of(true),
        EditorView.contentAttributes.of({ 'aria-label': 'Pasted text' }),
        EditorView.theme({ '&': { height: 'min(55vh, 32rem)' }, '.cm-scroller': { overflow: 'auto' } }),
      ],
    });
    return () => view.destroy();
  }, [text]);
  return <div ref={host} className="min-w-0 overflow-hidden rounded-md border" />;
}
