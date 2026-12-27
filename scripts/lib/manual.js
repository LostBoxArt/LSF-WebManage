import fs from 'node:fs';
import path from 'node:path';

const types = {
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml'
};

// Only decorative badges have a text equivalent. A missing diagram must fail the build.
const badge = /^https:\/\/(?:img\.shields\.io\/|github\.com\/[^/]+\/[^/]+\/actions\/workflows\/[^/]+\/badge\.svg(?:[?#]|$))/i;

function checkSvg(svg, src) {
  // SVGs can depend on other files even when the outer image is embedded.
  const reference = [...svg.querySelectorAll('*')].some(element =>
    [...element.attributes].some(attr => attr.localName === 'href' && !/^(#|data:image\/)/i.test(attr.value))
  );
  if (svg.documentElement.localName !== 'svg' || reference ||
      [...svg.childNodes].some(node => node.target === 'xml-stylesheet') ||
      /@import|url\((?!\s*['"]?#)/i.test(svg.documentElement.outerHTML)) {
    throw new Error(`Offline manual requires a self-contained SVG: ${src}`);
  }
}

export function embedImages(article, { root, file, version }) {
  const project = fs.realpathSync(root);
  for (const img of article.querySelectorAll('img')) {
    const src = img.getAttribute('src')?.trim();
    if (img.hasAttribute('srcset')) throw new Error(`${file}: use one local image instead of srcset`);
    if (badge.test(src) && img.alt.trim()) {
      const label = article.ownerDocument.createElement('span');
      label.className = 'offline-label';
      label.textContent = img.alt === 'Release' ? version : img.alt === 'CI' ? 'CI results' : img.alt;
      img.replaceWith(label);
      continue;
    }
    if (!src || /^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(src)) {
      throw new Error(`${file}: offline images need a local file (${src})`);
    }
    const image = fs.realpathSync(path.resolve(root, path.dirname(file), decodeURIComponent(src)));
    const type = types[path.extname(image).toLowerCase()];
    if (!type || !image.startsWith(project + path.sep)) {
      throw new Error(`${file}: unsupported image or path outside the project (${src})`);
    }
    const data = fs.readFileSync(image);
    if (type === 'image/svg+xml') {
      const parser = new article.ownerDocument.defaultView.DOMParser();
      checkSvg(parser.parseFromString(data.toString('utf8'), type), src);
    }
    img.setAttribute('src', `data:${type};base64,${data.toString('base64')}`);
  }
}

export function validateOffline(document) {
  // Ordinary links are allowed. Opening the manual must never fetch their targets.
  const resource = document.querySelector([
    'script', 'link', 'base', 'iframe', 'object', 'embed', 'form', 'video', 'audio', 'source',
    'svg', 'body meta', 'body style', 'meta[http-equiv="refresh" i]', '[style]', '[background]',
    '[poster]', '[ping]', '[srcset]', '[src]:not(img)', '[href]:not(a)', 'img:not([src^="data:image/"])'
  ].join(','));
  if (resource) throw new Error(`Unsupported resource in offline manual: ${resource.outerHTML.slice(0, 120)}`);
  for (const style of document.querySelectorAll('style')) {
    if (/@import|(?:url|image-set)\s*\(/i.test(style.textContent)) {
      throw new Error('Offline manual styles must not import resources');
    }
  }
}
