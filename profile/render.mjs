// Draws every profile card as an animated SVG (light and dark) and writes README.md.
import { readFile, writeFile, mkdir, access, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as simpleIcons from 'simple-icons';

const require = createRequire(import.meta.url);
const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
const cardsDir = path.join(dir, 'cards');
const config = JSON.parse(await readFile(path.join(dir, 'config.json'), 'utf8'));

// ---------------------------------------------------------------- data

const exists = (p) => access(p).then(() => true, () => false);
const dataPath = path.join(dir, 'data', 'github.json');
const real = (await exists(dataPath)) ? JSON.parse(await readFile(dataPath, 'utf8')) : null;
const data = real ?? sampleData();
const isSample = !real;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(text) {
  return createHash('sha1').update(text).digest().readUInt32BE(0);
}

function sampleData() {
  const rand = rng(42);
  const today = new Date();
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 364));
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const days = [];
  let total = 0;
  for (let d = new Date(start); d <= today; d.setUTCDate(d.getUTCDate() + 1)) {
    const busy = rand() < 0.62;
    const count = busy ? Math.floor(rand() * rand() * 14) + 1 : 0;
    total += count;
    days.push({ date: d.toISOString().slice(0, 10), count, level: count === 0 ? 0 : count < 3 ? 1 : count < 6 ? 2 : count < 9 ? 3 : 4 });
  }
  // A clear streak so the streak card has something to show.
  for (let i = 120; i < 141; i++) if (days[i].count === 0) { days[i].count = 2; days[i].level = 1; total += 2; }
  return {
    stats: { commits: 486, prs: 37, issues: 12, stars: 24, repos: 27, followers: 18 },
    languages: {
      Python: { size: 52000 }, 'Jupyter Notebook': { size: 23000 }, JavaScript: { size: 12000 },
      HTML: { size: 6000 }, CSS: { size: 4000 }, TypeScript: { size: 3000 },
    },
    calendar: { total, days },
  };
}

// ---------------------------------------------------------------- themes

const THEMES = {
  light: {
    card: '#F7F5FF', border: '#DED7FA', text: '#150D33', muted: '#655D82',
    levels: ['#ECE8FA', '#CFC3FF', '#A48CFF', '#7755FF', '#4A2BC2'],
    // From darkest to lightest on screen, for drawing the photo.
    face: ['#24126A', '#3B21A3', '#5434DB', '#7755FF', '#A48CFF', '#CFC3FF', '#E6DFFF'],
    langs: ['#4A2BC2', '#7755FF', '#A48CFF', '#CFC3FF', '#BDB4DA', '#E4E0F3'],
    glow: '#FFFFFF',
  },
  dark: {
    card: '#0E0B1A', border: '#262040', text: '#F4F1FF', muted: '#9D95BE',
    levels: ['#1B1631', '#33246E', '#5236C2', '#7755FF', '#AC97FF'],
    // Flipped: the darkest parts of the photo become the brightest squares, so it reads the same as light mode.
    face: ['#D8CEFF', '#AC97FF', '#7755FF', '#5A3CD6', '#4632A6', '#372A7E', '#2C2462'],
    langs: ['#AC97FF', '#7755FF', '#5236C2', '#33246E', '#3A3452', '#26213B'],
    glow: '#EDE8FF',
  },
};

// ---------------------------------------------------------------- helpers

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r1 = (n) => Math.round(n * 100) / 100;
const CHAR_W = 0.6; // JetBrains Mono advance width, in em.
const FONT = `JBM, 'JetBrains Mono', ui-monospace, monospace`;

const fontFiles = {
  400: await readFile(require.resolve('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2')),
  700: await readFile(require.resolve('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2')),
};

const iconList = Object.values(simpleIcons).filter((i) => i && i.slug);
const norm = (s) => s.toLowerCase().replace(/\+/g, 'plus').replace(/#/g, 'sharp').replace(/\./g, 'dot').replace(/[^a-z0-9]/g, '');
const ALIASES = { vscode: 'visualstudiocode', node: 'nodedotjs', nodejs: 'nodedotjs', html: 'html5', css3: 'css', aws: 'amazonwebservices', golang: 'go', postgres: 'postgresql', tailwind: 'tailwindcss', nextjs: 'nextdotjs', js: 'javascript', ts: 'typescript' };
function findIcon(name) {
  const key = norm(name);
  const slug = ALIASES[key] ?? key;
  return iconList.find((i) => i.slug === slug) ?? iconList.find((i) => norm(i.title) === key) ?? null;
}

// Simple line icons for tools simple-icons doesn't carry. All drawn on a 24x24 box.
const LINE_ICONS = {
  linkedin: `<rect x="2.5" y="2.5" width="19" height="19" rx="3"/><path d="M7.5 10.5v6M7.5 7.5v.01M11.5 16.5v-6M11.5 13c0-1.7 1-2.6 2.4-2.6s2.1.9 2.1 2.6v3.5"/>`,
  email: `<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M3 6.5l9 6.5 9-6.5"/>`,
  website: `<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5c2.6 2.8 3.8 6 3.8 9.5s-1.2 6.7-3.8 9.5M12 2.5C9.4 5.3 8.2 8.5 8.2 12s1.2 6.7 3.8 9.5"/>`,
  generic: `<path d="M8.5 7L3.5 12l5 5M15.5 7l5 5-5 5M13.5 5l-3 14"/>`,
};

function icon(name, x, y, size, color) {
  const key = norm(name);
  if (LINE_ICONS[key]) {
    return `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${LINE_ICONS[key]}</g>`;
  }
  const found = findIcon(name);
  if (!found) return icon('generic', x, y, size, color);
  return `<path transform="translate(${x} ${y}) scale(${size / 24})" fill="${color}" d="${found.path}"/>`;
}

// Animation timing. Every card loops: build, hold, clear, build again.
function animationCss(D) {
  const pin = r1((0.45 / D) * 100);
  const hold = 90;
  const out = 94;
  const frames = (name, from, to) =>
    `@keyframes ${name}{0%{${from}}${pin}%{${to}}${hold}%{${to}}${out}%{${from}}100%{${from}}}`;
  return [
    frames('pop', 'opacity:0;transform:scale(.2)', 'opacity:1;transform:scale(1)'),
    frames('fade', 'opacity:0', 'opacity:1'),
    frames('drop', 'opacity:0;transform:translateY(-70px)', 'opacity:1;transform:translateY(0)'),
    frames('flip', 'opacity:0;transform:scaleX(0)', 'opacity:1;transform:scaleX(1)'),
    frames('rise', 'opacity:0;transform:translateY(8px)', 'opacity:1;transform:translateY(0)'),
    `@keyframes draw{0%{stroke-dashoffset:var(--len)}${r1((2.2 / D) * 100)}%{stroke-dashoffset:0}${hold}%{stroke-dashoffset:0}${out}%{stroke-dashoffset:var(--len)}100%{stroke-dashoffset:var(--len)}}`,
    `@keyframes grow{0%{transform:scaleX(0)}${r1((1.6 / D) * 100)}%{transform:scaleX(1)}${hold}%{transform:scaleX(1)}${out}%{transform:scaleX(0)}100%{transform:scaleX(0)}}`,
    `.a{transform-box:fill-box;transform-origin:center;animation-duration:${D}s;animation-iteration-count:infinite;animation-fill-mode:both;animation-timing-function:cubic-bezier(.2,.8,.3,1.2)}`,
    `.pop{animation-name:pop}.fade{animation-name:fade;animation-timing-function:ease-out}.drop{animation-name:drop;animation-timing-function:cubic-bezier(.3,1.4,.5,1)}`,
    `.flip{animation-name:flip}.rise{animation-name:rise;animation-timing-function:ease-out}`,
    `.draw{animation-name:draw;animation-timing-function:linear}.grow{animation-name:grow;transform-origin:left center;animation-timing-function:steps(24,end)}`,
    `@media (prefers-reduced-motion:reduce){.a,.sweep{animation:none!important;opacity:1!important;transform:none!important;stroke-dashoffset:0!important}.sweep{opacity:0!important}}`,
  ].join('');
}

const anim = (kind, delay, extra = '') => `class="a ${kind}" style="animation-delay:${r1(delay)}s${extra ? ';' + extra : ''}"`;

// Builds one card. `draw(t, ctx)` returns the inner SVG; ctx.text() records text for the font subset.
async function card({ w, h, D = 12, title, sample = false }, draw) {
  const out = {};
  for (const [mode, t] of Object.entries(THEMES)) {
    const chars = { 400: new Set(), 700: new Set() };
    const ctx = {
      text(x, y, str, { size = 16, weight = 400, fill = t.text, anchor = 'start', attrs = '', ls = 0 } = {}) {
        for (const c of String(str)) chars[weight].add(c);
        const lsAttr = ls ? ` letter-spacing="${ls}"` : '';
        return `<text x="${r1(x)}" y="${r1(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${lsAttr} ${attrs}>${esc(str)}</text>`;
      },
    };
    let body = await draw(t, ctx, mode);
    if (sample) body += ctx.text(w - 22, 30, 'Sample data', { size: 12, fill: t.muted, anchor: 'end' });
    const faces = [];
    for (const weight of [400, 700]) {
      if (!chars[weight].size) continue;
      const sub = await subsetFont(fontFiles[weight], [...chars[weight]].join(''), { targetFormat: 'woff2' });
      faces.push(`@font-face{font-family:JBM;font-weight:${weight};src:url(data:font/woff2;base64,${sub.toString('base64')}) format('woff2')}`);
    }
    out[mode] = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
<style>${faces.join('')}text{font-family:${FONT}}${animationCss(D)}</style>
<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="14" fill="${t.card}" stroke="${t.border}" stroke-width="2"/>
${body}
</svg>`;
  }
  return out;
}

const cardHeading = (ctx, t, x, y, label) => ctx.text(x, y, label, { size: 15, fill: t.muted });

// ---------------------------------------------------------------- 5x7 pixel font

const GLYPHS = {
  A: '.###.|#...#|#...#|#####|#...#|#...#|#...#', B: '####.|#...#|#...#|####.|#...#|#...#|####.',
  C: '.###.|#...#|#....|#....|#....|#...#|.###.', D: '####.|#...#|#...#|#...#|#...#|#...#|####.',
  E: '#####|#....|#....|####.|#....|#....|#####', F: '#####|#....|#....|####.|#....|#....|#....',
  G: '.###.|#...#|#....|#.###|#...#|#...#|.####', H: '#...#|#...#|#...#|#####|#...#|#...#|#...#',
  I: '.###.|..#..|..#..|..#..|..#..|..#..|.###.', J: '..###|...#.|...#.|...#.|...#.|#..#.|.##..',
  K: '#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#', L: '#....|#....|#....|#....|#....|#....|#####',
  M: '#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#', N: '#...#|#...#|##..#|#.#.#|#..##|#...#|#...#',
  O: '.###.|#...#|#...#|#...#|#...#|#...#|.###.', P: '####.|#...#|#...#|####.|#....|#....|#....',
  Q: '.###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#', R: '####.|#...#|#...#|####.|#.#..|#..#.|#...#',
  S: '.####|#....|#....|.###.|....#|....#|####.', T: '#####|..#..|..#..|..#..|..#..|..#..|..#..',
  U: '#...#|#...#|#...#|#...#|#...#|#...#|.###.', V: '#...#|#...#|#...#|#...#|#...#|.#.#.|..#..',
  W: '#...#|#...#|#...#|#.#.#|#.#.#|#.#.#|.#.#.', X: '#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#',
  Y: '#...#|#...#|.#.#.|..#..|..#..|..#..|..#..', Z: '#####|....#|...#.|..#..|.#...|#....|#####',
  0: '.###.|#...#|#..##|#.#.#|##..#|#...#|.###.', 1: '..#..|.##..|..#..|..#..|..#..|..#..|.###.',
  2: '.###.|#...#|....#|...#.|..#..|.#...|#####', 3: '#####|...#.|..#..|...#.|....#|#...#|.###.',
  4: '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.', 5: '#####|#....|####.|....#|....#|#...#|.###.',
  6: '..##.|.#...|#....|####.|#...#|#...#|.###.', 7: '#####|....#|...#.|..#..|.#...|.#...|.#...',
  8: '.###.|#...#|#...#|.###.|#...#|#...#|.###.', 9: '.###.|#...#|#...#|.####|....#|...#.|.##..',
  '-': '.....|.....|.....|#####|.....|.....|.....', '.': '.....|.....|.....|.....|.....|.....|..#..',
  ' ': '.....|.....|.....|.....|.....|.....|.....',
};

function namePixels(name) {
  const letters = [...name.toUpperCase()].slice(0, 8);
  const on = new Set();
  letters.forEach((ch, i) => {
    const rows = (GLYPHS[ch] ?? GLYPHS[' ']).split('|');
    rows.forEach((row, y) => [...row].forEach((c, x) => c === '#' && on.add(`${i * 6 + x},${y}`)));
  });
  return { on, width: letters.length * 6 - 1 };
}

// ---------------------------------------------------------------- photo

async function facePixels(N = 40) {
  const photo = path.join(dir, 'avatar.jpg');
  let img;
  if (await exists(photo)) {
    img = sharp(photo).rotate().resize(N, N, { fit: 'cover', position: 'centre' });
  } else {
    // Placeholder silhouette until a real photo is added.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#fff"/>
      <ellipse cx="200" cy="175" rx="118" ry="130" fill="#222"/><ellipse cx="200" cy="200" rx="88" ry="104" fill="#c9a08a"/>
      <rect x="150" y="290" width="100" height="60" fill="#c9a08a"/><ellipse cx="200" cy="420" rx="170" ry="90" fill="#555"/>
      <ellipse cx="166" cy="190" rx="11" ry="7" fill="#222"/><ellipse cx="234" cy="190" rx="11" ry="7" fill="#222"/>
      <path d="M178 250 Q200 266 222 250" stroke="#7a3b30" stroke-width="7" fill="none"/></svg>`;
    img = sharp(Buffer.from(svg)).resize(N, N);
  }
  const { data: rgb } = await img.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = (i) => [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]];
  const lum = (i) => { const [r, g, b] = px(i); return 0.299 * r + 0.587 * g + 0.114 * b; };
  // Background: the plain colour around the top and side edges (the body runs off the bottom).
  const edge = [];
  for (let i = 0; i < N; i++) edge.push(i, i * N, i * N + N - 1);
  const ref = [0, 1, 2].map((c) => edge.map((i) => px(i)[c]).sort((a, b) => a - b)[edge.length >> 1]);
  // Pixels close to that colour count as background, wherever they are.
  const near = (i) => Math.hypot(...px(i).map((v, c) => v - ref[c])) < 30;
  const bg = Uint8Array.from({ length: N * N }, (_, i) => (near(i) ? 1 : 0));
  // Shade by brightness, stretched between the darkest and lightest parts of the subject.
  const ls = [];
  for (let i = 0; i < N * N; i++) if (!bg[i]) ls.push(lum(i));
  ls.sort((a, b) => a - b);
  const lo = ls[Math.floor(ls.length * 0.03)] ?? 0, hi = ls[Math.floor(ls.length * 0.97)] ?? 255;
  const out = new Array(N * N).fill(-1);
  for (let i = 0; i < N * N; i++) {
    if (bg[i]) continue;
    const v = Math.min(1, Math.max(0, (lum(i) - lo) / Math.max(1, hi - lo)));
    // The lightest shade is left out so pale skin still stands apart from the background.
    out[i] = Math.min(5, Math.floor(v * 6));
  }
  return out;
}

// ---------------------------------------------------------------- cards

const cards = {};
const user = config.username;

// 1. Header
const face = await facePixels(40);
const name = namePixels(config.name);
cards.header = await card({ w: 1280, h: 420, D: 14, title: `${config.name}: ${config.role}, ${config.location}` }, (t, ctx) => {
  const parts = [];
  const step = 9, size = 8, fx = 40, fy = 30;
  face.forEach((v, i) => {
    const x = i % 40, y = (i / 40) | 0;
    const fill = v < 0 ? t.levels[0] : t.face[v];
    const delay = (x + y) * 0.035 + (i * 7919 % 13) * 0.01;
    parts.push(`<rect x="${fx + x * step}" y="${fy + y * step}" width="${size}" height="${size}" rx="2" fill="${fill}" ${anim('pop', delay)}/>`);
  });

  const cols = 53, rows = 13, cs = 13, csz = 11, gx = 470 + Math.round((770 - cols * cs) / 2), gy = 40;
  const ox = Math.floor((cols - name.width) / 2), oy = 3;
  const rand = rng(seedOf(config.name + user));
  const lit = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const r = rand();
      const lvl = r < 0.45 ? 0 : r < 0.75 ? 1 : r < 0.93 ? 2 : 3;
      const px = gx + x * cs, py = gy + y * cs;
      parts.push(`<rect x="${px}" y="${py}" width="${csz}" height="${csz}" rx="2" fill="${t.levels[lvl]}" ${anim('pop', x * 0.02 + y * 0.015)}/>`);
      if (name.on.has(`${x - ox},${y - oy}`)) lit.push({ px, py, x });
    }
  }
  // The name lights up after the graph, left to right, then the background dims.
  const nameStart = 2.4;
  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < rows; y++) {
      const px = gx + x * cs, py = gy + y * cs;
      if (!name.on.has(`${x - ox},${y - oy}`)) parts.push(`<rect x="${px}" y="${py}" width="${csz}" height="${csz}" rx="2" fill="${t.levels[0]}" opacity=".7" ${anim('fade', nameStart + 0.6 + x * 0.012)}/>`);
    }
  }
  const clipRects = [];
  for (const { px, py, x } of lit) {
    parts.push(`<rect x="${px}" y="${py}" width="${csz}" height="${csz}" rx="2" fill="${t.levels[4]}" ${anim('pop', nameStart + (x - ox) * 0.05)}/>`);
    clipRects.push(`<rect x="${px}" y="${py}" width="${csz}" height="${csz}" rx="2"/>`);
  }
  const sweepStart = nameStart + name.width * 0.05 + 0.6;
  const a = r1((sweepStart / 14) * 100), b = r1(((sweepStart + 1.6) / 14) * 100);
  parts.push(`<defs><clipPath id="nameclip">${clipRects.join('')}</clipPath>
<linearGradient id="sweepg" x1="0" x2="1"><stop offset="0" stop-color="${t.glow}" stop-opacity="0"/><stop offset=".5" stop-color="${t.glow}" stop-opacity=".75"/><stop offset="1" stop-color="${t.glow}" stop-opacity="0"/></linearGradient></defs>
<style>@keyframes sweep{0%,${a}%{transform:translateX(0)}${b}%,100%{transform:translateX(${cols * cs + 200}px)}}.sweep{animation:sweep 14s ease-in-out infinite}</style>
<g clip-path="url(#nameclip)"><rect class="sweep" x="${gx - 200}" y="${gy}" width="160" height="${rows * cs}" fill="url(#sweepg)"/></g>`);

  const tx = gx;
  parts.push(ctx.text(tx, 286, config.role, { size: 26, weight: 700, attrs: anim('rise', 3.6) }));
  parts.push(ctx.text(tx, 326, `${config.location}  ·  github.com/${user}`, { size: 18, fill: t.muted, attrs: anim('rise', 3.9) }));
  return parts.join('\n');
});

// 2. About: git log --graph
const about = config.about ?? [];
cards.about = await card({ w: 1280, h: 110 + about.length * 58, D: 12, title: `About ${config.name}: ${about.map((a) => a.message).join('. ')}` }, (t, ctx) => {
  const parts = [cardHeading(ctx, t, 40, 46, `~/${user} $ git log --graph`)];
  const x0 = 62, y0 = 100;
  const len = (about.length - 1) * 58 + 10;
  if (about.length > 1) parts.push(`<path d="M${x0} ${y0} V${y0 + len - 10}" stroke="${t.levels[3]}" stroke-width="3" stroke-dasharray="${len}" ${anim('draw', 0.2, `--len:${len}`)}/>`);
  about.forEach((c, i) => {
    const y = y0 + i * 58, d = 0.4 + i * 0.5;
    const hash = createHash('sha1').update(c.message).digest('hex').slice(0, 7);
    parts.push(`<rect x="${x0 - 8}" y="${y - 8}" width="16" height="16" rx="3" fill="${i === 0 ? t.levels[4] : t.levels[3]}" ${anim('pop', d)}/>`);
    let x = x0 + 32;
    const line = [];
    line.push(ctx.text(x, y + 6, hash, { size: 18, fill: t.levels[3] }));
    x += 8 * 18 * CHAR_W;
    if (i === 0) {
      const head = '(HEAD -> main)';
      line.push(ctx.text(x, y + 6, head, { size: 18, weight: 700, fill: t.levels[4] }));
      x += (head.length + 1) * 18 * CHAR_W;
    }
    line.push(ctx.text(x, y + 6, c.message, { size: 18 }));
    line.push(ctx.text(1240, y + 6, c.date, { size: 16, fill: t.muted, anchor: 'end' }));
    parts.push(`<g ${anim('rise', d + 0.1)}>${line.join('')}</g>`);
  });
  return parts.join('\n');
});

// 3. Stack
const stack = (config.stack ?? []).slice(0, 16);
const stackRows = Math.ceil(stack.length / 8);
cards.stack = await card({ w: 1280, h: 90 + stackRows * 152, D: 12, title: `Stack: ${stack.join(', ')}` }, (t, ctx) => {
  const parts = [cardHeading(ctx, t, 40, 46, '$ ls ~/stack')];
  const tile = 136, gap = 16, x0 = 40, y0 = 70;
  stack.forEach((tool, i) => {
    const x = x0 + (i % 8) * (tile + gap), y = y0 + Math.floor(i / 8) * (tile + gap);
    const label = tool.length > 12 ? tool.slice(0, 11) + '…' : tool;
    parts.push(`<g ${anim('flip', 0.2 + i * 0.12)}>
<rect x="${x}" y="${y}" width="${tile}" height="${tile}" rx="10" fill="${t.levels[0]}" stroke="${t.border}"/>
${icon(tool, x + tile / 2 - 24, y + 26, 48, t.text)}
${ctx.text(x + tile / 2, y + 112, label, { size: 15, anchor: 'middle' })}</g>`);
  });
  return parts.join('\n');
});

// 4. Stats
const S = data.stats;
const statItems = [['commits', S.commits], ['PRs', S.prs], ['issues', S.issues], ['stars', S.stars], ['repos', S.repos]];
cards.stats = await card({ w: 630, h: 380, D: 12, title: `GitHub stats: ${statItems.map(([k, v]) => `${v} ${k}`).join(', ')}`, sample: isSample }, (t, ctx) => {
  const parts = [cardHeading(ctx, t, 30, 46, '$ git stats')];
  const max = Math.max(...statItems.map(([, v]) => v), 1);
  const slot = 570 / 5, bw = 64, bh = 16, base = 318;
  statItems.forEach(([label, v], i) => {
    const n = Math.max(1, Math.round((10 * Math.log10(v + 1)) / Math.log10(max + 1)));
    const cx = 30 + slot * i + slot / 2;
    for (let b = 0; b < n; b++) {
      const lvl = Math.min(4, 1 + Math.floor((b / 10) * 4));
      parts.push(`<rect x="${cx - bw / 2}" y="${base - (b + 1) * (bh + 4)}" width="${bw}" height="${bh}" rx="3" fill="${t.levels[lvl]}" ${anim('drop', 0.2 + i * 0.25 + b * 0.09)}/>`);
    }
    parts.push(ctx.text(cx, base - n * (bh + 4) - 12, v.toLocaleString('en-US'), { size: 20, weight: 700, anchor: 'middle', attrs: anim('rise', 0.4 + i * 0.25 + n * 0.09) }));
    parts.push(ctx.text(cx, base + 30, label, { size: 15, fill: t.muted, anchor: 'middle' }));
  });
  return parts.join('\n');
});

// 5. Languages
function languagePercents() {
  const entries = Object.entries(data.languages).map(([k, v]) => [k, v.size]).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((n, [, s]) => n + s, 0) || 1;
  let top = entries.slice(0, 5);
  const rest = entries.slice(5).reduce((n, [, s]) => n + s, 0);
  if (rest) top.push(['Other', rest]);
  const raw = top.map(([k, s]) => [k, (s / total) * 100]);
  const floor = raw.map(([k, p]) => [k, Math.floor(p), p - Math.floor(p)]);
  let left = 100 - floor.reduce((n, [, p]) => n + p, 0);
  [...floor].sort((a, b) => b[2] - a[2]).forEach((f) => { if (left > 0) { f[1]++; left--; } });
  return floor.map(([k, p]) => [k, p]).filter(([, p]) => p > 0);
}
const langs = languagePercents();
cards.languages = await card({ w: 630, h: 380, D: 12, title: `Languages: ${langs.map(([k, p]) => `${k} ${p}%`).join(', ')}`, sample: isSample }, (t, ctx) => {
  const parts = [cardHeading(ctx, t, 30, 46, '$ git languages')];
  const shades = t.langs;
  const cells = [];
  langs.forEach(([, p], li) => { for (let i = 0; i < p; i++) cells.push(li); });
  const s = 24, g = 4, x0 = 30, y0 = 72;
  cells.forEach((li, i) => {
    const x = i % 10, y = Math.floor(i / 10);
    parts.push(`<rect x="${x0 + x * (s + g)}" y="${y0 + y * (s + g)}" width="${s}" height="${s}" rx="4" fill="${shades[li]}" ${anim('pop', 0.2 + i * 0.035)}/>`);
  });
  langs.forEach(([k, p], li) => {
    const y = 92 + li * 42;
    parts.push(`<g ${anim('rise', 0.4 + li * 0.25)}><rect x="340" y="${y - 15}" width="18" height="18" rx="4" fill="${shades[li]}"/>
${ctx.text(370, y, k.length > 16 ? k.slice(0, 15) + '…' : k, { size: 16 })}${ctx.text(600, y, `${p}%`, { size: 16, weight: 700, anchor: 'end' })}</g>`);
  });
  return parts.join('\n');
});

// 6. Streak
function streaks(days) {
  let longest = { len: 0, start: -1, end: -1 }, run = 0;
  days.forEach((d, i) => {
    run = d.count > 0 ? run + 1 : 0;
    if (run > longest.len) longest = { len: run, start: i - run + 1, end: i };
  });
  let i = days.length - 1;
  if (days[i] && days[i].count === 0) i--;
  let current = 0;
  while (i >= 0 && days[i].count > 0) { current++; i--; }
  return { longest, current, currentStart: i + 1 };
}
const fmt = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const cal = data.calendar;
const st = streaks(cal.days);
cards.streak = await card({ w: 1280, h: 300, D: 14, title: `${cal.total} contributions in the last year. Longest streak ${st.longest.len} ${st.longest.len === 1 ? 'day' : 'days'}, current streak ${st.current} ${st.current === 1 ? 'day' : 'days'}.`, sample: isSample }, (t, ctx) => {
  const parts = [cardHeading(ctx, t, 40, 46, '$ git streak')];
  const s = 13, step = 15.5, x0 = 40, y0 = 96;
  const first = new Date(cal.days[0].date + 'T00:00:00Z').getUTCDay();
  const pos = (i) => { const k = i + first; return [x0 + Math.floor(k / 7) * step, y0 + (k % 7) * step]; };
  cal.days.forEach((d, i) => {
    const [x, y] = pos(i);
    parts.push(`<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="2" fill="${t.levels[d.level]}" ${anim('pop', ((x - x0) / step) * 0.03 + ((y - y0) / step) * 0.02)}/>`);
  });
  const L = st.longest;
  const per = L.len ? Math.min(0.12, 4 / L.len) : 0;
  for (let i = L.start; i <= L.end && L.len; i++) {
    const [x, y] = pos(i);
    parts.push(`<rect x="${x - 1}" y="${y - 1}" width="${s + 2}" height="${s + 2}" rx="3" fill="${t.levels[4]}" stroke="${t.text}" stroke-width="1.2" ${anim('pop', 2.2 + (i - L.start) * per)}/>`);
  }
  const sx = 880;
  const stat = (y, big, label, sub, d) => `<g ${anim('rise', d)}>${ctx.text(sx, y, big, { size: 30, weight: 700, fill: t.levels[4] })}${ctx.text(sx + 130, y - 8, label, { size: 15 })}${ctx.text(sx + 130, y + 12, sub, { size: 13, fill: t.muted })}</g>`;
  parts.push(stat(110, cal.total.toLocaleString('en-US'), 'contributions', 'in the last year', 1.2));
  const cur = st.current ? `${fmt(cal.days[st.currentStart].date)} – today` : 'start one today';
  parts.push(stat(180, String(st.current), 'current streak', cur, 1.5));
  const lng = L.len ? `${fmt(cal.days[L.start].date)} – ${fmt(cal.days[L.end].date)}` : '–';
  parts.push(stat(250, String(L.len), 'longest streak', lng, 1.8));
  return parts.join('\n');
});

// 7. Projects
cards.projects = await card({ w: 1280, h: 90, D: 12, title: 'Projects' }, (t, ctx) =>
  [ctx.text(40, 56, '$ ls ~/projects', { size: 22, weight: 700, attrs: anim('rise', 0.2) }),
    ...Array.from({ length: 12 }, (_, i) => `<rect x="${1240 - i * 18 - 14}" y="${37}" width="14" height="14" rx="3" fill="${t.levels[(i % 4) + 1]}" ${anim('pop', 0.3 + i * 0.06)}/>`)].join('\n'));

function wrap(text, max) {
  const lines = [''];
  for (const word of text.split(/\s+/)) {
    const cur = lines[lines.length - 1];
    if ((cur + ' ' + word).trim().length > max && cur) lines.push(word);
    else lines[lines.length - 1] = (cur + ' ' + word).trim();
  }
  if (lines.length > 2) { lines.length = 2; lines[1] = lines[1].slice(0, max - 1) + '…'; }
  return lines;
}
const projects = (config.projects ?? []).slice(0, 4);
for (const [i, p] of projects.entries()) {
  cards[`project-${i + 1}`] = await card({ w: 630, h: 210, D: 12, title: `${p.name}: ${p.description}` }, (t, ctx) => {
    const parts = [];
    parts.push(`<g ${anim('pop', 0.2)}>${icon('github', 30, 28, 22, t.text)}</g>`);
    parts.push(ctx.text(64, 46, p.name.length > 34 ? p.name.slice(0, 33) + '…' : p.name, { size: 21, weight: 700, attrs: anim('rise', 0.3) }));
    wrap(p.description, 54).forEach((line, j) => parts.push(ctx.text(30, 90 + j * 24, line, { size: 16, fill: t.muted, attrs: anim('rise', 0.5 + j * 0.15) })));
    let x = 30;
    if (p.language) {
      parts.push(`<g ${anim('rise', 0.9)}><rect x="30" y="160" width="14" height="14" rx="3" fill="${t.levels[3]}"/>${ctx.text(52, 172, p.language, { size: 15 })}</g>`);
      x = 52 + (p.language.length + 2) * 15 * CHAR_W;
    }
    (p.tags ?? []).slice(0, 3).forEach((tag, j) => {
      const w = tag.length * 14 * CHAR_W + 20;
      parts.push(`<g ${anim('pop', 1.1 + j * 0.15)}><rect x="${x}" y="154" width="${w}" height="26" rx="5" fill="${t.levels[0]}" stroke="${t.border}"/>${ctx.text(x + w / 2, 172, tag, { size: 14, anchor: 'middle' })}</g>`);
      x += w + 10;
    });
    return parts.join('\n');
  });
}

// 8. Links
const L = config.links ?? {};
const linkDefs = [
  ['website', 'Portfolio', L.website],
  ['instagram', 'Instagram', L.instagram],
  ['github', 'GitHub', L.github ?? `https://github.com/${user}`],
  ['linkedin', 'LinkedIn', L.linkedin],
  ['orcid', 'ORCID', L.orcid],
  ['email', 'Email', L.email ? `mailto:${L.email}` : null],
].filter(([, , url]) => url);
for (const [key, label, url] of linkDefs) {
  cards[`link-${key}`] = await card({ w: 300, h: 84, D: 12, title: label }, (t, ctx) => {
    const tw = label.length * 20 * CHAR_W;
    const x = (300 - (30 + 14 + tw)) / 2;
    return `<g ${anim('pop', 0.2)}>${icon(key, x, 27, 30, t.levels[4])}</g>${ctx.text(x + 44, 50, label, { size: 20, weight: 700, attrs: anim('rise', 0.35) })}`;
  });
  cards[`link-${key}`].url = url;
  cards[`link-${key}`].label = label;
}

// 9. Footer
cards.footer = await card({ w: 1280, h: 150, D: 12, title: 'git push origin main. Everything up-to-date.' }, (t, ctx) => {
  const parts = [];
  parts.push(ctx.text(40, 50, '$ git push origin main', { size: 20, weight: 700, attrs: anim('rise', 0.2) }));
  for (let i = 0; i < 57; i++) parts.push(`<rect x="${40 + i * 20}" y="72" width="16" height="16" rx="3" fill="${t.levels[Math.min(4, 1 + Math.floor(i / 15))]}" ${anim('pop', 0.8 + i * 0.045)}/>`);
  parts.push(ctx.text(1240, 86, '100%', { size: 16, fill: t.muted, anchor: 'end', attrs: anim('fade', 3.3) }));
  parts.push(ctx.text(40, 124, 'Everything up-to-date', { size: 18, fill: t.levels[4], attrs: anim('rise', 3.6) }));
  return parts.join('\n');
});

// ---------------------------------------------------------------- write

await rm(cardsDir, { recursive: true, force: true });
await mkdir(cardsDir, { recursive: true });
for (const [name, c] of Object.entries(cards)) {
  await writeFile(path.join(cardsDir, `${name}-light.svg`), c.light);
  await writeFile(path.join(cardsDir, `${name}-dark.svg`), c.dark);
}

const pic = (name, alt, width) => `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg">
  <img src="profile/cards/${name}-dark.svg" alt="${esc(alt)}" width="${width}">
</picture>`;
const link = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;

const readme = `<!-- This file is written by profile/render.mjs. Edit profile/config.json instead. -->
<div align="center">

${pic('header', `${config.name}, ${config.role}, ${config.location}`, '100%')}

${pic('about', `About ${config.name}: ${about.map((a) => a.message).join('. ')}`, '100%')}

${pic('stack', `Stack: ${stack.join(', ')}`, '100%')}

${pic('stats', `GitHub stats: ${statItems.map(([k, v]) => `${v} ${k}`).join(', ')}`, '49%')} ${pic('languages', `Languages: ${langs.map(([k, p]) => `${k} ${p}%`).join(', ')}`, '49%')}

${pic('streak', `${cal.total} contributions in the last year, longest streak ${st.longest.len} days`, '100%')}

${pic('projects', 'Projects', '100%')}

${projects.map((p, i) => link(p.url, pic(`project-${i + 1}`, `${p.name}: ${p.description}`, '49%'))).reduce((acc, cur, i) => acc + (i % 2 ? ' ' : i ? '\n\n' : '') + cur, '')}

${linkDefs.map(([key, label, url]) => link(url, pic(`link-${key}`, label, `${Math.min(23, Math.floor(96 / linkDefs.length))}%`))).join(' ')}

${pic('footer', 'git push origin main. Everything up-to-date.', '100%')}

</div>
`;
await writeFile(path.join(root, 'README.md'), readme);
console.log(`Rendered ${Object.keys(cards).length} cards (${isSample ? 'sample data' : 'real data from ' + data.fetchedAt}).`);
