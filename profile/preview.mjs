// Writes profile/preview.html (light and dark side by side at GitHub's README width) and serves it.
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const readme = await readFile(path.join(dir, '..', 'README.md'), 'utf8');

async function inline(html, mode) {
  // Keep only the image for this mode, embedded so the page works on its own.
  const out = [];
  for (const part of html.split(/(<picture>[\s\S]*?<\/picture>)/)) {
    const m = part.match(/srcset="(profile\/cards\/[^"]+)-dark\.svg"[\s\S]*alt="([^"]*)" width="([^"]+)"/);
    if (!m) { out.push(part); continue; }
    const svg = await readFile(path.join(dir, '..', `${m[1]}-${mode}.svg`));
    out.push(`<img src="data:image/svg+xml;base64,${svg.toString('base64')}" alt="${m[2]}" width="${m[3]}">`);
  }
  return out.join('').replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*$/gm, '').replace(/\n(?=<a|<img)/g, '\n');
}

const body = (html) => html.replace(/<div align="center">/, '').replace(/<\/div>\s*$/, '')
  .split(/\n{1,}/).filter((l) => l.trim()).map((l) => `<p>${l}</p>`).join('\n');

const page = `<!doctype html><html><head><meta charset="utf-8"><title>GitHub profile preview</title>
<meta name="claude:search" content="A preview of an animated GitHub profile README made of contribution-graph squares. It shows every card side by side in GitHub dark and light mode at README width. The cards build themselves from small red squares and loop.">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#e6e6e6}
.wrap{display:flex;flex-wrap:wrap;gap:24px;justify-content:center;padding:24px}
.col{width:830px;max-width:100%;padding:24px;border-radius:8px;box-sizing:border-box}
.col h2{font-size:14px;font-weight:600;margin:0 0 12px}
.light{background:#ffffff;color:#1f2328}.dark{background:#0d1117;color:#e6edf3}
.col p{margin:0 0 8px;text-align:center;font-size:0}.col p a,.col p img{margin:0 .5%}
.col img{vertical-align:top;max-width:100%}
</style></head><body><div class="wrap">
<div class="col dark"><h2>Dark mode</h2>${body(await inline(readme, 'dark'))}</div>
<div class="col light"><h2>Light mode</h2>${body(await inline(readme, 'light'))}</div>
</div></body></html>`;

const out = path.join(dir, 'preview.html');
await writeFile(out, page);
console.log(`Wrote ${out}`);

if (!process.argv.includes('--no-serve')) {
  const port = Number(process.env.PORT) || 4173;
  createServer((req, res) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(page); })
    .listen(port, () => console.log(`Preview: http://localhost:${port}`));
}
