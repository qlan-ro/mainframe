function lines(prefix: string, value: string) {
  return value
    .split('\n')
    .map((line) => prefix + line)
    .join('\n');
}

export function editPreview(tool: string, input: Record<string, unknown>) {
  if (tool === 'file_change' && Array.isArray(input.changes)) {
    return input.changes
      .flatMap((change) =>
        typeof change?.diff === 'string' && typeof change.path === 'string' ? [change.path, change.diff] : [],
      )
      .join('\n');
  }
  if (tool === 'Edit' && typeof input.old_string === 'string' && typeof input.new_string === 'string') {
    return [lines('- ', input.old_string), lines('+ ', input.new_string)].join('\n');
  }
  if (tool === 'Write' && typeof input.content === 'string') return input.content;
  return '';
}
