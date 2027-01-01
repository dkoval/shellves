import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const web = fileURLToPath(new URL('../../web/', import.meta.url));
const output = fileURLToPath(new URL('../../output/launchers/', import.meta.url));
await mkdir(output, { recursive: true });
const b = await chromium.launch();
try {
  const p = await b.newPage({ viewport: { width: 1370, height: 700 }, offline: true });
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text());
  });
  await p.setContent(
    '<style>body{background:#0b172b}canvas{width:620px;height:620px}</style><nav>' +
      ['plex', 'transmission']
        .map(
          (id) =>
            '<a class="art ' +
            id +
            '" id="' +
            id +
            '"><canvas width="620" height="620"></canvas></a>',
        )
        .join('') +
      '</nav>',
  );
  await p.addScriptTag({ path: web + 'launchers.js' });
  for (const id of ['plex', 'transmission']) {
    await p.locator('#' + id).hover();
    await p.mouse.move(1330, 660);
    await p.waitForSelector('#' + id + ' canvas[data-pose=rest]', { timeout: 4500 });
    const png = await p.locator('#' + id + ' canvas').evaluate((c) => c.toDataURL());
    const src = Buffer.from(png.split(',')[1], 'base64');
    await writeFile(output + id + '.png', src);
    await sharp(src)
      .resize(384)
      .webp({ quality: 96, alphaQuality: 100, effort: 6 })
      .toFile(web + id + '.webp');
  }
  await p.screenshot({ path: output + 'launch-glyphs.png' });
} finally {
  await b.close();
}
