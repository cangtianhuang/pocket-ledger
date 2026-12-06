import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist-standalone');
const releaseDir = path.join(rootDir, 'release');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));

const htmlPath = path.join(distDir, 'index.html');
if (!fs.existsSync(htmlPath)) {
  throw new Error(`Missing ${htmlPath}; run vite build --config vite.standalone.config.ts first.`);
}

let html = fs.readFileSync(htmlPath, 'utf8');

function resolveDistAsset(refPath) {
  const clean = refPath.replace(/^\.\//, '').replace(/^\//, '');
  const full = path.join(distDir, clean);
  if (!fs.existsSync(full)) {
    throw new Error(`Referenced standalone asset not found: ${full}`);
  }
  return full;
}

// 1. Inline built stylesheet tags
html = html.replace(
  /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*\/?>/gi,
  (_match, href) => {
    const css = fs.readFileSync(resolveDistAsset(href), 'utf8');
    return `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`;
  }
);

// Also support href before rel attribute order
html = html.replace(
  /<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']stylesheet["'][^>]*\/?>/gi,
  (_match, href) => {
    const css = fs.readFileSync(resolveDistAsset(href), 'utf8');
    return `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`;
  }
);

// 2. Inline built script tags (escape closing script sequences)
html = html.replace(
  /<script\b([^>]*?)src=["']([^"']+)["']([^>]*)><\/script>/gi,
  (_match, beforeAttrs, src, afterAttrs) => {
    const js = fs.readFileSync(resolveDistAsset(src), 'utf8');
    const safeJs = js.replace(/<\/script/gi, '<\\/script');
    const attrs = `${beforeAttrs} ${afterAttrs}`
      .replace(/\bcrossorigin(?:=["'][^"']*["'])?/gi, '')
      .trim();
    const attrStr = attrs ? ` ${attrs}` : '';
    return `<script${attrStr}>${safeJs}</script>`;
  }
);

// 3. Inline icon as SVG data URI and remove external manifest link
const iconPath = path.join(rootDir, 'public', 'icon.svg');
if (fs.existsSync(iconPath)) {
  const iconB64 = fs.readFileSync(iconPath).toString('base64');
  const iconDataUri = `data:image/svg+xml;base64,${iconB64}`;
  html = html.replace(/href=["']\.\/icon\.svg["']/gi, () => `href="${iconDataUri}"`);
}
html = html.replace(/<link\b[^>]*rel=["']manifest["'][^>]*\/?>\s*/gi, '');
html = html.replace(/<link\b[^>]*rel=["']modulepreload["'][^>]*\/?>\s*/gi, '');

// 4. Verify self-containment
const leftoverRefs = html.match(/(?:src|href)=["'](?:\.\/|\/)?assets\//gi);
if (leftoverRefs && leftoverRefs.length > 0) {
  throw new Error(`Standalone HTML still references external assets: ${leftoverRefs.join(', ')}`);
}

fs.mkdirSync(releaseDir, { recursive: true });
const outFileName = `简账-PocketLedger-Standalone-v${pkg.version}.html`;
const outPath = path.join(releaseDir, outFileName);
fs.writeFileSync(outPath, html, 'utf8');

const sizeMB = (Buffer.byteLength(html, 'utf8') / (1024 * 1024)).toFixed(2);
console.log(`Built standalone HTML: ${outPath} (${sizeMB} MB)`);
