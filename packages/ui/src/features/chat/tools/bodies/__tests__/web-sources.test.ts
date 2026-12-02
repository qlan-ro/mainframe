import { expect, it } from 'vitest';
import { webSources } from '../web-sources';

const result = [
  'Web search results for query: "astro install"',
  '',
  'Links: [{"title":"Install Astro | docs.astro.build","url":"https://docs.astro.build/en/install-and-setup/"},{"title":"","url":"https://www.npmjs.com/package/create-astro"}]',
  '',
  'Astro installs with create-astro.',
  '',
  'REMINDER: You MUST include the sources above in your response to the user using markdown hyperlinks.',
].join('\n');

it('reads the pages a WebSearch result lists, and keeps what it says to the viewer', () => {
  expect(webSources(result)).toEqual({
    sources: [
      { title: 'Install Astro | docs.astro.build', url: 'https://docs.astro.build/en/install-and-setup/' },
      { title: 'https://www.npmjs.com/package/create-astro', url: 'https://www.npmjs.com/package/create-astro' },
    ],
    text: 'Astro installs with create-astro.',
  });
});

it('lists a page once across searches, and only web addresses', () => {
  const twice = `Links: [{"title":"A","url":"https://a.dev"}]\nLinks: [{"title":"A again","url":"https://a.dev"},{"title":"x","url":"javascript:alert(1)"}]`;
  expect(webSources(twice).sources).toEqual([{ title: 'A', url: 'https://a.dev' }]);
});

it('leaves a result with no list, or one it cannot read, as it is', () => {
  expect(webSources('No links found.')).toEqual({ sources: [], text: 'No links found.' });
  expect(webSources('Links: [oops]')).toEqual({ sources: [], text: 'Links: [oops]' });
});
