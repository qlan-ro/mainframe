import { vi } from 'vitest';
export { disk, listeners } from './editor-disk-mocks';

interface EditorProps {
  readOnly?: boolean;
  value: string;
  onChange?: (value: string) => void;
  onSave?: (value: string) => Promise<void>;
}
export let editor: EditorProps;
vi.mock('../inline-comments/CmEditorWithComments', () => ({
  CmEditorWithComments: (props: EditorProps) => {
    editor = props;
    return <div data-testid="editor-value">{props.value}</div>;
  },
}));
vi.mock('../MarkdownEditorTab', () => ({
  MarkdownEditorTab: (props: EditorProps) => {
    editor = props;
    return <div data-testid="editor-value">{props.value}</div>;
  },
}));
