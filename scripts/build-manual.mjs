#!/usr/bin/env node
// Builds dist-manual/Manual.html: every manual in one offline page with inlined screenshots.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Marked } from 'marked';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root }).toString().trim();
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
const mime = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

const renderMarkdown = (file, id) => {
  const dir = path.posix.dirname(file);
  const seen = new Map();
  const resolveLink = (href) => {
    if (/^[a-z]+:/i.test(href)) return href;
    const [target, anchor] = href.split('#');
    const repoPath = target ? path.posix.normalize(path.posix.join(dir, target)).replace(/\/$/, '') : file;
    if (pageId.has(repoPath)) return `#${pageId.get(repoPath)}${anchor ? `-${anchor}` : ''}`;
    if (!fs.existsSync(path.join(root, repoPath))) throw new Error(`${file}: broken link ${href}`);
    return blobBase + repoPath + (anchor ? `#${anchor}` : '');
  };
  const inlineImage = (src) => {
    const data = fs.readFileSync(path.join(root, dir, src)).toString('base64');
    return `data:${mime[path.extname(src)]};base64,${data}`;
  };
  const marked = new Marked({
    renderer: {
      html({ text }) {
        return text
          .replace(/ src="(?![a-z]+:)([^"]+)"/gi, (_, src) => ` src="${inlineImage(src)}"`)
          .replace(/ href="(?![a-z]+:)([^"]+)"/gi, (_, href) => ` href="${escapeHtml(resolveLink(href))}"`);
      },
      heading({ tokens, depth, text }) {
        let anchor = slug(text);
        const count = seen.get(anchor) || 0;
        seen.set(anchor, count + 1);
        if (count) anchor += `-${count}`;
        return `<h${depth} id="${id}-${anchor}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
      link({ href, title, tokens }) {
        return `<a href="${escapeHtml(resolveLink(href))}"${title ? ` title="${escapeHtml(title)}"` : ''}>${this.parser.parseInline(tokens)}</a>`;
      },
      image({ href, text }) {
        return `<img src="${inlineImage(href)}" alt="${escapeHtml(text)}">`;
      }
    }
  });
  return marked.parse(fs.readFileSync(path.join(root, file), 'utf8'));
};

const articles = pages.map(([file, title], index) => {
  const id = pageId.get(file);
  const body = file.endsWith('.md')
    ? renderMarkdown(file, id)
    : `<h1>${escapeHtml(title)}</h1><pre>${escapeHtml(fs.readFileSync(path.join(root, file), 'utf8'))}</pre>`;
  const number = String(index + 1).padStart(2, '0');
  const back = index ? '<a href="#p0">Return to manual index</a>' : '';
  return `<article id="${id}"><div class="meta">LSF-WebManage &nbsp; / &nbsp; ${number} &nbsp; / &nbsp; ${file}</div>${body}${back}</article>`;
});

const nav = groups.map(([name, entries]) =>
  `<h3>${name}</h3>${entries.map(([file, title]) => `<a href="#${pageId.get(file)}">${title}</a>`).join('')}`).join('');

const css = fs.readFileSync(path.join(root, 'scripts/manual.css'), 'utf8').trim();
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>LSF-WebManage · Administration manual · ${version}</title><style>${css}</style></head><body><nav><strong>LSF-WebManage</strong><small>${version} &nbsp; / &nbsp; ${commit}</small>${nav}</nav><main>${articles.join('')}</main></body></html>\n`;

const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
const missing = [...new Set([...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]))].filter((target) => !ids.has(target));
if (missing.length) throw new Error(`Manual has links to missing anchors: ${missing.join(', ')}`);

const outDir = path.join(root, 'dist-manual');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'Manual.html'), html);
console.log(`Wrote dist-manual/Manual.html (${pages.length} pages, ${version}, ${commit})`);
