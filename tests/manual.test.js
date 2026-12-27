import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { marked } from 'marked';
import { describe, expect, it } from 'vitest';
import { embedImages, validateOffline } from '../scripts/lib/manual.js';

const root = path.resolve(import.meta.dirname, '..');
const options = { root, file: 'docs/guide.md', version: '1.2.3' };

function prepare(markdown) {
  const { document } = new JSDOM('<article></article>').window;
  const article = document.querySelector('article');
  article.innerHTML = marked.parse(markdown);
  embedImages(article, options);
  validateOffline(document);
  return article;
}

describe('offline manual', () => {
  it('embeds images relative to the guide in Markdown and raw HTML', () => {
    const article = prepare(`![Diagram](images/banner.svg)

<img src='images/01-overview.webp' alt='Overview'>`);
    const images = [...article.querySelectorAll('img')];
    expect(images.map(img => img.alt)).toEqual(['Diagram', 'Overview']);
    expect(images[0].src).toBe('data:image/svg+xml;base64,' + fs.readFileSync(path.join(root, 'docs/images/banner.svg'), 'base64'));
    expect(images[1].src).toMatch(/^data:image\/webp;base64,/);
  });

  it('renders text for badges without changing their links or interpreting the label as HTML', () => {
    const article = prepare(`[![Release](https://img.shields.io/github/v/release/example/tool)](https://example.org/releases)

<a href="#ci"><img alt="CI" src='https://github.com/example/tool/actions/workflows/ci.yml/badge.svg'></a>
<img src="https://img.shields.io/badge/test" alt="A &lt; B">`);
    expect(article.querySelector('img')).toBeNull();
    expect([...article.querySelectorAll('.offline-label')].map(el => el.textContent))
      .toEqual(['1.2.3', 'CI results', 'A < B']);
    expect([...article.querySelectorAll('a')].map(a => a.getAttribute('href')))
      .toEqual(['https://example.org/releases', '#ci']);
  });

  it.each([
    '![Graph](https://example.org/graph.png)',
    '<img src="//example.org/graph.png">',
    '<img src="images/banner.svg" srcset="https://example.org/hi.png 2x">',
    '<link rel="preconnect" href="https://example.org">',
    '<video poster="https://example.org/cover.png"></video>',
    '<iframe src="https://example.org"></iframe>',
    '<script src="https://example.org/code.js"></script>',
    '<meta http-equiv="refresh" content="0;url=https://example.org">'
  ])('fails the build on a resource that would need a network connection: %s', source => {
    expect(() => prepare(source)).toThrow(/offline|srcset/i);
  });

  it.each(['@import "theme.css";', 'body { background: url(https://example.org/bg.png) }'])(
    'rejects stylesheet dependencies: %s', css => {
      const { document } = new JSDOM(`<style>${css}</style>`).window;
      expect(() => validateOffline(document)).toThrow(/styles/);
    }
  );

  it('keeps examples of remote resources as literal code', () => {
    const example = '<img src="https://example.org/demo.png">';
    const article = prepare('    ' + example);
    expect(article.querySelector('code').textContent.trim()).toBe(example);
    expect(article.querySelector('img')).toBeNull();
  });

  it('rejects an embedded SVG that needs a separate image', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'offline-manual-'));
    try {
      fs.writeFileSync(path.join(dir, 'figure.svg'),
        '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.org/diagram.png"/></svg>');
      const { document } = new JSDOM('<img src="figure.svg">').window;
      expect(() => embedImages(document.body, { ...options, root: dir, file: 'guide.md' }))
        .toThrow(/self-contained SVG/);
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });
});
