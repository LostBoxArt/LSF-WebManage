#!/usr/bin/env node
// Builds dist-manual/Manual.html: every manual in one offline page with inlined screenshots.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { Marked } from 'marked';
import { embedImages, validateOffline } from './lib/manual.js';

const root = path.resolve(import.meta.dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const commit = fs.existsSync(path.join(root, '.git'))
  ? execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  : '';
const blobBase = `https://github.com/LostBoxArt/LSF-WebManage/blob/v${version}/`;

const groups = [
  ['Start here', [
    ['docs/README.md', 'Manual index'], ['README.md', 'Quickstart and gallery'], ['docs/INSTALLATION.md', 'Linux installation'],
    ['docs/FEATURES.md', 'Choose integrations'], ['docs/ADAPTING.md', 'Site configuration']]],
  ['Operate', [
    ['docs/OVERVIEW.md', 'Browser operations'], ['docs/TUI-GUIDE.md', 'Terminal client'], ['docs/MONITORING.md', 'Drains and reboots'],
    ['docs/LSF-INTEGRATION.md', 'LSF'], ['docs/BASH-INTEGRATION.md', 'Shell and GPFS'], ['docs/REPORTS.md', 'Reports and Grafana'],
    ['docs/TROUBLESHOOTING.md', 'Troubleshooting']]],
  ['Integrate', [
    ['docs/NOTIFICATIONS.md', 'Notifications'], ['docs/HW-STATE.md', 'Hardware state'], ['docs/POWER.md', 'Power measurements'],
    ['docs/INVENTORY.md', 'Inventory'], ['docs/ZABBIX-QUICK-START.md', 'Zabbix quick start'], ['docs/ZABBIX.md', 'Zabbix reference'],
    ['docs/ZABBIX-WEBHOOK.md', 'Zabbix webhook']]],
  ['Maintain', [
    ['docs/API-REFERENCE.md', 'HTTP reference'], ['docs/ARCHITECTURE.md', 'Architecture'], ['docs/DEVELOPMENT.md', 'Development'],
    ['docs/THEMING.md', 'UI theming'], ['docs/STAGING-CHECKLIST.md', 'Staging checklist'], ['SECURITY.md', 'Security'],
    ['CONTRIBUTING.md', 'Contributing'], ['tests/README.md', 'Tests'], ['CHANGELOG.md', 'Changelog']]],
  ['Files', [
    ['THIRD-PARTY-NOTICES.md', 'Dependencies'], ['.env.example', 'Environment template'], ['lsf-webmanage.service', 'Service unit'],
    ['LICENSE', 'License'], ['NOTICE', 'Notice']]]
];
const pages = groups.flatMap(([, entries]) => entries);
const pageId = new Map(pages.map(([file], index) => [file, `p${index}`]));

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// Same rule as scripts/check-docs.py, which matches GitHub's anchors for these docs.
const slug = (text) => text.toLowerCase().replace(/[^\w -]/g, '').replace(/ /g, '-');

const renderMarkdown = (article, file, id) => {
  const dir = path.posix.dirname(file);
  const seen = new Map();
  const resolveLink = (href) => {
    if (/^(?:https?:\/\/|mailto:)/i.test(href)) return href;
    const [target, anchor] = href.split('#');
    const repoPath = target ? path.posix.normalize(path.posix.join(dir, target)).replace(/\/$/, '') : file;
    if (pageId.has(repoPath)) return `#${pageId.get(repoPath)}${anchor ? `-${anchor}` : ''}`;
    if (!fs.existsSync(path.join(root, repoPath))) throw new Error(`${file}: broken link ${href}`);
    return blobBase + repoPath + (anchor ? `#${anchor}` : '');
  };
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth, text }) {
        let anchor = slug(text);
        const count = seen.get(anchor) || 0;
        seen.set(anchor, count + 1);
        if (count) anchor += `-${count}`;
        return `<h${depth} id="${id}-${anchor}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      }
    }
  });
  // Process the parsed DOM so raw HTML and Markdown follow the same rules.
  article.innerHTML = marked.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  for (const link of article.querySelectorAll('a[href]')) {
    link.setAttribute('href', resolveLink(link.getAttribute('href')));
  }
  embedImages(article, { root, file, version });
};

const nav = groups.map(([name, entries]) =>
  `<h3>${name}</h3>${entries.map(([file, title]) => `<a href="#${pageId.get(file)}">${title}</a>`).join('')}`).join('');

const css = fs.readFileSync(path.join(root, 'scripts/manual.css'), 'utf8').trim();
const dom = new JSDOM(`<!doctype html><html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="x-dns-prefetch-control" content="off">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; connect-src 'none'">
<title>LSF-WebManage · Administration manual · ${version}</title><style>${css}</style>
</head><body><nav><strong>LSF-WebManage</strong><small>${[version, commit].filter(Boolean).join(' &nbsp; / &nbsp; ')}</small>${nav}</nav><main></main></body></html>`);
const { document } = dom.window;
const main = document.querySelector('main');
pages.forEach(([file, title], index) => {
  const article = document.createElement('article');
  article.id = pageId.get(file);
  if (file.endsWith('.md')) {
    renderMarkdown(article, file, article.id);
  } else {
    article.innerHTML = `<h1>${escapeHtml(title)}</h1><pre>${escapeHtml(fs.readFileSync(path.join(root, file), 'utf8'))}</pre>`;
  }
  const number = String(index + 1).padStart(2, '0');
  article.insertAdjacentHTML('afterbegin', `<div class="meta">LSF-WebManage &nbsp; / &nbsp; ${number} &nbsp; / &nbsp; ${file}</div>`);
  if (index) article.insertAdjacentHTML('beforeend', '<a href="#p0">Return to manual index</a>');
  main.append(article);
});

validateOffline(document);
const targets = [...document.querySelectorAll('a[href^="#"]')].map((link) => link.getAttribute('href').slice(1));
const missing = [...new Set(targets)].filter((target) => !document.getElementById(target));
if (missing.length) throw new Error(`Manual has links to missing anchors: ${missing.join(', ')}`);

const outDir = path.join(root, 'dist-manual');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'Manual.html'), dom.serialize() + '\n');
console.log(`Wrote dist-manual/Manual.html (${pages.length} pages, ${[version, commit].filter(Boolean).join(', ')})`);
