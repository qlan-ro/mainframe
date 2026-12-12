import { expect, it } from 'vitest';
import { useRecentDirectories } from '../recent-directories';

it('keeps the five most recent directories, newest first, without duplicates', () => {
  useRecentDirectories.setState({ paths: [] });
  const { addRecent } = useRecentDirectories.getState();
  for (const path of ['/1', '/2', '/3', '/4', '/5', '/6']) addRecent(path);
  expect(useRecentDirectories.getState().paths).toEqual(['/6', '/5', '/4', '/3', '/2']);
  addRecent('/3');
  addRecent('   ');
  expect(useRecentDirectories.getState().paths).toEqual(['/3', '/6', '/5', '/4', '/2']);
});
