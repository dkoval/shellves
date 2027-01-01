import { chromium, webkit } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm, readFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import sharp from 'sharp';

const temp = await mkdtemp(join(tmpdir(), 'dashboard-test-'));
await mkdir('output/qa', { recursive: true });
const shots = process.argv.includes('--screenshots');
async function server(args, verify) {
  const child = spawn('./shellves', [...args, '--port', '0'], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    const [ready] = await once(child.stdout, 'data');
    const url = String(ready).match(/http:\/\/127\.0\.0\.1:[0-9]+\//)?.[0];
    assert.ok(url);
    await verify(url);
  } finally {
    if (child.exitCode === null) {
      child.kill('SIGINT');
      await once(child, 'close');
    }
  }
}
async function inspect(p, width, full = false) {
  await p.evaluate(() => document.fonts.ready);
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'layout overflow ' + width,
  );
  assert.ok(
    await p.evaluate(() =>
      [...document.images].every((i) => i.loading === 'lazy' || i.naturalWidth > 0),
    ),
    'broken image',
  );
  if (full) {
    const result = await new AxeBuilder({ page: p })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    assert.deepEqual(
      result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
      [],
    );
  }
}
async function pageFor(browser, url, width, height, options = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: 'reduce',
    ...options,
  });
  const p = await context.newPage();
  const errors = [];
  p.setDefaultTimeout(5000);
  p.on('pageerror', () => errors.push('script error'));
  p.on('request', (req) => {
    if (new URL(req.url()).origin !== new URL(url).origin) errors.push('external request');
  });
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push('failed asset');
  });
  await p.goto(url);
  await inspect(p, width);
  return [
    p,
    async () => {
      await context.close();
      assert.deepEqual(errors, []);
    },
  ];
}

async function standard(browser, engine, url) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [320, 568],
    [768, 1024],
    [568, 320],
    [720, 450],
  ]) {
    const [p, finish] = await pageFor(browser, url, width, height, { hasTouch: width < 500 });
    try {
      await p.waitForFunction(() => document.querySelector('#ram')?.textContent === '40%');
      assert.equal(await p.title(), 'Kamino');
      assert.equal(await p.locator('h1').textContent(), 'Kamino');
      assert.equal(await p.locator('h1').innerText(), 'KAMINO');
      const a = p.getByRole('link', { name: 'Transmission', exact: true });
      assert.equal(await a.getAttribute('href'), '/transmission/');
      assert.ok(await a.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight));
      await inspect(p, width, width === 1440 || width === 390);
      if (shots && engine === 'chromium' && [1440, 390].includes(width)) {
        const image = await p.screenshot({ fullPage: true });
        await sharp(image)
          .resize({ width: Math.min(width, 1152) })
          .webp({ quality: 90 })
          .toFile('docs/' + (width === 1440 ? 'desktop' : 'mobile') + '.webp');
      }
      await p.locator('[data-jump=memory]').click();
      assert.equal(await p.locator('#activity-title').innerText(), 'Memory usage');
      assert.match(await p.locator('#chart-now').innerText(), /GiB/);
      await p.getByRole('slider').focus();
      await p.keyboard.press('Home');
      assert.equal(await p.getByRole('slider').inputValue(), '0');
      await p.locator('[data-jump=processor]').click();
      assert.equal(await p.locator('#activity-title').innerText(), 'CPU activity');
      await p.getByRole('tab', { name: 'Storage' }).click();
      assert.equal(await p.locator('.drive').count(), 3);
      if (width > 656) {
        const ys = await p
          .locator('.drive')
          .evaluateAll((ds) => ds.map((d) => d.getBoundingClientRect().top));
        assert.ok(Math.max(...ys) - Math.min(...ys) < 1, 'three desktop drives must align');
      }
      await p.locator('.drive').last().click();
      await p.waitForFunction(() =>
        [...document.querySelectorAll('.drive img')].every((i) => i.naturalWidth),
      );
      await inspect(p, width, width === 390);
      if (shots && engine === 'chromium' && width === 1440) {
        await sharp(await p.locator('#storage').screenshot())
          .webp({ quality: 90 })
          .toFile('docs/volumes.webp');
      }
      await p.getByRole('tab', { name: 'Storage' }).focus();
      await p.keyboard.press('ArrowLeft');
      await p.getByRole('tabpanel', { name: 'Apps' }).waitFor();
      await inspect(p, width);
      await p.locator('summary').click();
      await a.click();
      await p.getByRole('heading', { name: 'Demo shortcut' }).waitFor();
      await p.goBack();
      await a.waitFor();
      console.log(engine, width, 'demo OK');
    } finally {
      await finish();
    }
  }
}

async function variations(browser, engine) {
  const cfg = join(temp, 'try.toml');
  for (const [idx, options] of [
    ['one', '[widgets]\ncpu=false\nnetwork=false\nstorage=false\napps=false'],
    ['network', '[widgets]\ncpu=false\nmemory=false\nnetwork=true\nstorage=false\napps=false'],
    ['uptime', '[widgets]\ncpu=false\nmemory=false\nnetwork=false\nstorage=false\napps=false'],
    ['partial', '[widgets]\nmemory=false\nnetwork=false\n'],
    ['many', '[widgets]\nuptime=false\n'],
  ]) {
    const vols =
      idx === 'many'
        ? Array.from(
            { length: 5 },
            (_, i) => '[[volumes]]\nname="Bay ' + i + '"\nmount="/mnt/bay' + i + '"',
          ).join('\n')
        : '';
    await writeFile(
      cfg,
      (idx === 'one'
        ? 'theme="lagoon"\n[server]\nhost="studio.example.org"\n'
        : 'title="Home observatory"\ntheme="lagoon"\n') +
        '[telemetry]\nenabled=true\n' +
        options +
        '\n[[apps]]\nname="Downloads"\nintegration="transmission"\nurl="https://files.example.org/"\n[[apps]]\nname="Read"\nurl="https://book.example.org/"\nsymbol="book"\n' +
        vols,
    );
    await server(['demo', '--config', cfg], async (url) => {
      const [p, finish] = await pageFor(browser, url, 390, 844);
      try {
        await p.locator('#metrics').waitFor();
        const title = idx === 'one' ? 'Studio' : 'Home observatory';
        assert.equal(await p.title(), title);
        assert.equal(await p.locator('h1').textContent(), title);
        await p.locator('summary').click();
        if (idx === 'one')
          assert.equal(await p.locator('#activity-title').innerText(), 'Memory usage');
        if (idx === 'many') assert.equal(await p.locator('.drive').count(), 5);
        if (idx === 'uptime') assert.equal(await p.getByRole('tab').count(), 0);
        if (idx === 'network') assert.equal(await p.getByRole('slider').count(), 0);
        await inspect(p, 390);
        console.log(engine, idx, 'OK');
      } finally {
        await finish();
      }
    });
  }
}

try {
  const staticRoot = join(temp, 'static');
  execFileSync('./shellves', ['build', '--config', 'examples/links.toml', '--output', staticRoot]);
  const staticUrl = pathToFileURL(join(staticRoot, 'index.html')).href;
  for (const [engine, browserType] of Object.entries({ chromium, webkit })) {
    const browser = await browserType.launch();
    try {
      await server(['demo'], (url) => standard(browser, engine, url));
      await variations(browser, engine);
      const [p, finish] = await pageFor(browser, staticUrl, 390, 844, { javaScriptEnabled: false });
      assert.equal(await p.locator('h1').textContent(), 'Harbor');
      assert.equal(await p.getByRole('link').count(), 4);
      assert.equal(await p.locator('#metrics').count(), 0);
      assert.equal(
        await p.getByRole('link', { name: 'Books' }).getAttribute('href'),
        'https://books.example.org/',
      );
      await finish();
      await server(['preview', '--config', 'examples/static.toml'], async (url) => {
        const [p, finish] = await pageFor(browser, url, 1440, 900, {
          reducedMotion: 'no-preference',
        });
        for (const app of ['Plex', 'Transmission']) {
          const a = p.getByRole('link', { name: app });
          await a.hover();
          await a.locator('canvas[data-painted]').waitFor({ state: 'attached' });
          await p.mouse.move(1, 1);
          await a.locator('canvas[data-pose=rest]').waitFor({ state: 'attached' });
        }
        await finish();
      });
      console.log(engine, 'static links, no JS and hover OK');
    } finally {
      await browser.close();
    }
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
