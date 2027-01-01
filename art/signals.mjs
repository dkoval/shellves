// Fixed light paths behind the projected meshes. All dimensions in poster units.
import { writeFile } from 'node:fs/promises';
const make = async (warm) => {
  const high = warm ? '#ffd67d' : '#9dfff9';
  const low = warm ? '#ff7b12' : '#008ff4';
  const hue = warm ? '#ff9e26' : '#36deed';
  const curve = (n, fn) => Array.from({ length: n }, (_, k) => fn(k / (n - 1), k)).join('');
  const stream = curve(39, (t, i) => {
    const y = 24 + 114 * t;
    const d = warm
      ? 'M-12 ' + y + ' L246 ' + (69 + 27 * t) + ' L476 ' + (48 + 63 * t)
      : 'M-12 ' +
        (55 + 62 * t) +
        ' C83 ' +
        (158 - 28 * t) +
        ' 130 ' +
        (16 + t * 48) +
        ' 237 ' +
        (70 + t * 30) +
        ' S384 ' +
        (151 - 91 * t) +
        ' 480 ' +
        (33 + 80 * t);
    return (
      '<path d="' +
      d +
      '" stroke="url(#fade)" stroke-width="' +
      (i % 8 ? 0.73 : 1.19) +
      '" opacity="' +
      (0.35 + 0.54 * t * t).toFixed(2) +
      '"/>'
    );
  });
  const wakes = curve(warm ? 9 : 18, (t, i) => {
    const d = warm
      ? 'M-10 ' + (118 + 44 * t) + ' L238 ' + (78 + 12 * t) + ' L475 ' + (55 + 20 * t)
      : 'M-10 ' +
        (104 + 32 * t) +
        ' C100 ' +
        (39 - t * 45) +
        ' 150 ' +
        (123 + 26 * t) +
        ' 245 90 S375 ' +
        (7 + 78 * t) +
        ' 475 ' +
        (105 + t * 22);
    return (
      '<path d="' +
      d +
      '" stroke="' +
      (i % 5 ? hue : high) +
      '" opacity="' +
      (i === 0 ? 0.34 : 0.145) +
      '" stroke-width="' +
      (i === 0 ? 1 : 0.5) +
      '"/>'
    );
  });
  let seed = warm ? 186 : 745;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const sparks = curve(89, (v, i) => {
    const x = Math.round(rand() * 460),
      y = Math.round(82 + (rand() + rand() - 1) * 87);
    const r = (0.35 + rand() ** 4 * 1.1).toFixed(2);
    return (
      '<circle cx="' +
      x +
      '" cy="' +
      y +
      '" r="' +
      r +
      '" fill="' +
      (i % 3 ? hue : high) +
      '" opacity="' +
      (0.23 + rand() * 0.63).toFixed(2) +
      '"/>'
    );
  });
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 164" preserveAspectRatio="none">' +
    '<defs><linearGradient id="fade"><stop stop-color="' +
    low +
    '" stop-opacity=".3"/><stop offset=".38" stop-color="' +
    high +
    '"/><stop offset=".64" stop-color="' +
    high +
    '"/><stop offset="1" stop-color="' +
    hue +
    '" stop-opacity=".6"/></linearGradient>' +
    '<radialGradient id="h"><stop stop-color="' +
    hue +
    '" stop-opacity=".56"/><stop offset=".43" stop-color="' +
    hue +
    '" stop-opacity=".16"/><stop offset="1" stop-color="' +
    low +
    '" stop-opacity="0"/></radialGradient></defs>' +
    '<ellipse cx="230" cy="82" rx="162" ry="88" fill="url(#h)"/>' +
    '<g fill="none">' +
    (warm
      ? '<path stroke="url(#fade)" stroke-width="1.5" d="M-10 110 245 84 475 74"/><path stroke="#ffba45" opacity=".58" d="M-8 126 245 85 475 91"/>'
      : '<path stroke="url(#fade)" stroke-width="1.4" d="M-10 108C83 147 130 36 237 88S384 78 480 95"/>') +
    stream +
    wakes +
    '</g>' +
    sparks +
    '</svg>';
  await writeFile(new URL('../web/' + (warm ? 'beam' : 'current') + '.svg', import.meta.url), svg);
};
await make(true);
await make(false);
