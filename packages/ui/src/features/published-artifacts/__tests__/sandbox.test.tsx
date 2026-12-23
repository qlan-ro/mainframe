import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { BundlePreview } from '../BundlePreview';

it('previews local styles and raster assets inside an iframe with network and script access blocked', () => {
  render(
    <BundlePreview
      bundle={{
        title: 'Page',
        entrypoint: 'site/index.html',
        files: [
          {
            path: 'site/index.html',
            contentBase64: btoa(
              '<meta http-equiv="refresh" content="0;url=https://example.com"><link rel="stylesheet" href="style.css"><script>alert(1)</script><img src="logo.png" onload="alert(2)"><img src="https://example.com/p.png"><a href="https://example.com">Visit</a><input type="checkbox" checked>',
            ),
          },
          { path: 'site/style.css', contentBase64: btoa('body { margin: 0 }') },
          { path: 'site/logo.png', contentBase64: btoa('raster bytes') },
        ],
      }}
    />,
  );
  const frame = screen.getByTitle('Preview of site/index.html');
  expect(frame).toHaveAttribute('sandbox', '');
  const source = frame.getAttribute('srcdoc') ?? '';
  expect(source).toContain("default-src 'none'; script-src 'none'");
  expect(source).toContain('<style>body { margin: 0 }</style>');
  expect(source).toContain('data:image/png;base64,');
  expect(source).toMatch(/<input type="checkbox" checked/);
  expect(source).not.toMatch(/https:\/\/example\.com|onload|<script|http-equiv="refresh"/);
});
