// A repeatable dusk illustration. Coordinates are in a 2400 x 1300 artboard.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
const W = 2400,
  H = 1300,
  h = 603;
let seed = 8711;
const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const grid = Float32Array.from({ length: 512 * 512 }, () => rand() * 2 - 1);
const cap = (x) => Math.max(0, Math.min(1, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (x) => x * x * (3 - 2 * x);
function noise(x, y) {
  const i = Math.floor(x),
    j = Math.floor(y),
    u = ease(x - i),
    v = ease(y - j);
  const a = (j & 511) << 9,
    b = ((j + 1) & 511) << 9,
    c = i & 511,
    d = (i + 1) & 511;
  return lerp(lerp(grid[a + c], grid[a + d], u), lerp(grid[b + c], grid[b + d], u), v);
}
function cloud(x, y, n = 7) {
  let v = 0,
    w = 0.55;
  while (n--) {
    v += w * noise(x, y);
    x = x * 2.08 + 15;
    y = y * 2.03 + 18;
    w *= 0.54;
  }
  return v;
}
const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], cap(t)));
const stops = [
  [0, '061225'],
  [0.32, '162f51'],
  [0.56, '395984'],
  [0.77, '8184a3'],
  [0.9, 'ec998a'],
  [0.97, 'ffb67e'],
  [1, 'ffdaa0'],
].map(([p, c]) => [p, rgb(c)]);
function sky(y) {
  const i = stops.findIndex(([p]) => p > y);
  const [a, c] = stops[i - 1],
    [b, d] = stops[i];
  return mix(c, d, (y - a) / (b - a));
}
const buf = Buffer.alloc(W * H * 3);
function paint(x, y, c, grain = 0) {
  const index = (y * W + x) * 3;
  for (let i = 0; i < 3; i++) buf[index + i] = Math.round(255 * cap((c[i] + grain) / 255));
}
const bell = (x) => Math.exp(-x * x);
for (let y = 0; y < h; y++)
  for (let x = 0; x < W; x++) {
    const t = y / h,
      k = (x - W / 2) / W,
      edge = Math.abs(k) * 2;
    const haze = cloud(x / 400 + 2, y / 125);
    const mist = cloud((x - y * 0.22) / 93, y / 500, 4);
    const u = x / 620 + 3.1,
      v = y / (205 - 120 * t) + haze * 0.18;
    const fog = cloud(u + mist * 0.035, v, 8);
    const depth = cap((fog + 0.11 + edge * 0.2 - 0.2 * t) * 2.65);
    const lit = bell((t - 0.86) / 0.19);
    const rain = cap((mist + 0.1) * 0.84) * lit;
    let c = mix(sky(t), [22, 51, 80], edge ** 1.25 * t * 0.82 + rain * edge);
    c = mix(c, [255, 194, 137], bell(k * 5.7) * lit * 0.35);
    const bank = mix([10, 25, 48], [80, 89, 120], t ** 1.8);
    c = mix(
      c,
      mix(bank, [255, 144, 107], lit * 0.47 * (1 - depth) * (1 - edge)),
      depth * (1 - t ** 18) * 0.92,
    );
    const high = cloud(x / 330 + 17, y / 24 + fog * 0.95, 6);
    c = mix(c, [249, 152, 125], cap((high - 0.15) * 1.3) * lit * (1 - edge) * 0.81);
    c = mix(c, [24, 43, 70], (0.12 - haze * 0.35) * t * (1 - lit * 0.63));
    c = mix(c, [170, 195, 222], cap(haze - 0.26) * 0.22);
    paint(x, y, c, (rand() + rand() - 1) * 6);
  }
for (let y = h; y < H; y++)
  for (let x = 0; x < W; x++) {
    const z = (y - h) / (H - h),
      k = (x - W / 2) / W;
    const q = 1 / (0.045 + z),
      t = q * 27;
    const swell = cloud(x * q * 0.0012, t * 0.11, 4);
    const wave = cloud((x - W / 2) * q * 0.002, t + swell * 2.4, 6);
    const crest = cap((wave + 0.13) * 1.6);
    const glint = cap((wave - 0.23) * 3);
    const sheen = cap((noise(x / 95, y / 5) + 0.22) * 0.85);
    const sun = bell(k * 5.4) * Math.exp(-z * 16);
    const wake = bell((k * 26) / (0.7 + z * 4)) * Math.exp(-z * 6);
    let c = mix([51, 83, 115], [6, 16, 31], 1 - Math.exp(-z * 5));
    c = mix(c, [159, 147, 163], sun * 0.6);
    c = mix(c, [4, 17, 37], (0.14 + crest * 0.8 + swell * 0.24) * (0.67 + z));
    c = mix(c, [143, 172, 198], glint * (0.08 + sheen * 0.36) * Math.exp(-z * 3));
    c = mix(c, [255, 162, 94], (sun * 0.58 + wake * 0.4) * glint);
    c = mix(c, [242, 203, 183], cap((wave - 0.28) * 10) * wake);
    c = mix(c, [6, 15, 28], cap(z * 1.6 - 0.61));
    paint(x, y, c, (rand() + rand() - 1) * 4);
  }
let s =
  '<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1300"><defs><radialGradient id="lamp"><stop stop-color="#ffebba"/><stop offset=".18" stop-color="#ff8745" stop-opacity=".85"/><stop offset="1" stop-color="#f93a15" stop-opacity="0"/></radialGradient><linearGradient id="shell" x2="0" y2="1"><stop stop-color="#c99488"/><stop offset=".24" stop-color="#50516b"/><stop offset=".88" stop-color="#18263d"/><stop offset="1" stop-color="#182236"/></linearGradient></defs>';
const line = (x, y, X, Y, col, width = 1, opacity = 1) =>
  (s +=
    '<path stroke="' +
    col +
    '" stroke-width="' +
    width +
    '" opacity="' +
    opacity +
    '" d="M' +
    x +
    ' ' +
    y +
    ' L' +
    X +
    ' ' +
    Y +
    '"/>');
const dot = (x, y, r, col, a = 1) =>
  (s +=
    '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + col + '" opacity="' + a + '"/>');
for (let i = 0; i < 490; i++) {
  const x = rand() * W,
    y = rand() * 475,
    r = rand() ** 3 * 1.5 + 0.35;
  const quiet = 1 - 0.86 * bell((x - W / 2) / 320);
  dot(x, y, r, '#f1f8ff', (0.2 + rand() * 0.65) * (1 - y / 490) * quiet);
  if (r > 1.75) {
    line(x - 4, y, x + 4, y, '#ffffff', 0.75, 0.34 * quiet);
    line(x, y - 5, x, y + 5, '#ffffff', 0.75, 0.34 * quiet);
  }
}
for (let i = 0; i < 1050; i++) {
  const x = rand() * W,
    y = rand() * 850,
    l = rand() * 28;
  line(x, y, x - l * 0.24, y + l, '#b3d2ee', 0.8, 0.025 + rand() * 0.1);
}
for (let layer = 0; layer < 3; layer++) {
  const a = 9 + layer * 7;
  let d = 'M0 604';
  for (let x = 0; x <= W; x += 2) {
    let u = Math.abs(x - 1170) / 1150;
    let v = (1 + 1.6 * cloud(x / 250, 31 + layer * 3)) * a * (u ** 1.4 * 3 + 0.07);
    d += ' L' + x + ' ' + (603 - Math.max(0, v)).toFixed(1);
  }
  s +=
    '<path d="' +
    d +
    'L2400 604Z" fill="' +
    ['#8d7786', '#39445f', '#142946'][layer] +
    '" opacity=".73"/>';
}
function beacon(x, y, r) {
  dot(x, y, 13 * r, 'url(#lamp)', 0.6);
  dot(x, y, 2 * r, '#ffb566');
  dot(x, y, 1 * r, '#fffada');
}
function tower(x, y, scale, a) {
  s += '<g transform="translate(' + x + ' ' + y + ') scale(' + scale + ')" opacity="' + a + '">';
  const navy = '#102137',
    steel = '#1c293f';
  for (let dx of [-1, 1]) {
    line(dx * 43, 0, dx * 22, -80, navy, 5);
    line(dx * 51, 0, dx * 29, -80, navy, 1.5);
    line(dx * 12, 0, dx * 11, -85, steel, 4);
    line(dx * 9, -45, dx * 31, -35, navy, 3);
    line(dx * 9, -47, dx * 22, -68, steel, 2);
    line(dx * 34, -80, dx * 56, -99, navy, 2);
    line(dx * 85, -114, dx * 85, -134, steel, 1);
  }
  s +=
    '<path d="M-19 0L-10 -25 -16 -53 -42 -82 -70 -94 -120 -104 -120 -112 Q-72 -128 0 -126 Q63 -127 120 -112 L120 -104 70 -94 42 -82 16 -53 10 -25 19 0Z" fill="#172337"/>';
  s +=
    '<path d="M-121 -111 Q-50 -128 0 -126 Q68 -127 121 -111 Q18 -102 -121 -111" fill="url(#shell)"/>';
  s +=
    '<path d="M-76 -120Q-19 -173 59 -122Z" fill="url(#shell)"/><path d="M-53 -131 Q-9 -160 50 -125 Q-26 -141 -53 -131" fill="#333951"/>';
  for (let i = 0; i < 4; i++) line(-40 + i * 6, -82 + i * 4, 40 - i * 6, -82 + i * 4, '#3b3d51', 1);
  for (let i = -110; i < 110; i += 3.8)
    if (rand() > 0.16)
      line(
        i,
        -105 - i * i * 0.00024,
        i + 3,
        -105 - i * i * 0.00024,
        rand() > 0.4 ? '#ffcd81' : '#ff9640',
        rand() + 1.3,
      );
  for (let i = -38; i < 38; i += 5) if (rand() > 0.24) line(i, -86, i + 3, -86, '#ffd092', 1.8);
  for (let [x, v] of [
    [-25, 158],
    [-14, 187],
    [-8, 167],
    [18, 148],
    [62, 178],
    [69, 145],
    [78, 140],
  ]) {
    line(x, -119, x, -v, steel, 1.6);
    line(x, -119, x, -v + 20, steel, 3);
    if (v > 170) beacon(x, -v, 0.85);
  }
  line(-120, -111, 120, -111, '#0c182b', 2);
  for (let i of [-118, -86, 0, 104, 118]) beacon(i, -108, 0.76);
  beacon(-6, -47, 1.5);
  s += '</g>';
}
tower(648, 605, 0.27, 0.68);
tower(1730, 604, 0.38, 0.65);
tower(1810, 605, 0.22, 0.55);
tower(1200, 617, 1, 1);
for (let x of [651, 1708, 1754, 1806, 1194, 1218, 1141, 1256]) {
  for (let i = 0; i < 140; i++) {
    const t = rand() ** 1.7,
      y = 606 + t * (x > 1100 && x < 1300 ? 210 : 60);
    let l = (0.1 + rand()) * (3 + t * 18),
      w = x + (rand() + rand() - 1) * (17 + t * 42);
    line(w, y, w + l, y, '#ffa04e', rand() * 1.7, 0.65 * rand() * (1 - t));
  }
}
for (let i = 0; i < 180; i++) {
  let x = rand() * W,
    y = h + rand() ** 2 * 9;
  line(x, y, x + rand() * 55, y, '#e1eafc', 1, rand() * 0.32);
}
s += '</svg>';
const target = fileURLToPath(new URL('../web/dusk.webp', import.meta.url));
await sharp(buf, { raw: { width: W, height: H, channels: 3 } })
  .composite([{ input: Buffer.from(s) }])
  .webp({ quality: 87, effort: 5 })
  .toFile(target);
