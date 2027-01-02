import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DraftPreview } from '../DraftPreview';
import { decodeDraftFile } from '../draft-files';
import { makeDraft } from './draft-fixtures';

it('shows a megabyte log without mounting thousands of line elements', async () => {
  const text = ('x'.repeat(127) + '\n').repeat(8192);
  const draft = makeDraft({ entrypoint: 'output.log', files: [{ path: 'output.log', contentBase64: btoa(text) }] });
  const file = draft.files[0]!;
  render(<DraftPreview bundle={draft} file={file} decoded={decodeDraftFile(file.path, file.contentBase64)} />);
  const preview = screen.getByTestId('artifact-library-text-preview');
  expect(preview.querySelectorAll('*').length).toBeLessThan(200);
  expect(preview.textContent).toContain(text.trim());
}, 20000);
