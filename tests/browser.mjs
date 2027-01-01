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
      assert.equal(await p.getByRole('link', { name: 'Plex', exact: true }).count(), 1);
      assert.equal(await p.locator('#heat-note').textContent(), ' · 41 °C');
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
      await p.locator('[data-chart=temperature]').click();
      assert.equal(await p.locator('#chart-now').innerText(), '41 °C');
      assert.equal(await p.locator('#psi-io').innerText(), '0.86%');
      assert.equal(await p.locator('#swap-used').innerText(), '0.4 GiB used');
      await p.locator('[data-minutes="1"]').click();
      assert.equal(await p.getByRole('slider').getAttribute('max'), '12');
      await inspect(p, width, width === 1440 || width === 320);
      await p.getByRole('tab', { name: 'Network' }).click();
      assert.equal(await p.locator('#receive').innerText(), '89.3 Mbit/s');
      assert.equal(await p.locator('#send').innerText(), '23.6 Mbit/s');
      if (shots && engine === 'chromium' && width === 1440) {
        await sharp(await p.locator('.instruments').screenshot())
          .webp({ quality: 90 })
          .toFile('docs/network.webp');
      }
      const scrub = p.getByRole('slider', { name: 'Inspect network sample' });
      assert.equal(await scrub.getAttribute('max'), '12');
      await scrub.focus();
      await p.keyboard.press('Home');
      assert.match(await scrub.getAttribute('aria-valuetext'), /1m ago, .* incoming, .* outgoing/);
      assert.match(await p.locator('#sample-time').innerText(), /\d\d:\d\d:\d\d/);
      await inspect(p, width);
      assert.notEqual(await p.locator('#send').innerText(), '23.6 Mbit/s');
      await p.keyboard.press('End');
      assert.equal(await p.locator('#sample-time').isVisible(), false);
      assert.equal(await p.locator('#net-when').innerText(), 'Now');
      await inspect(p, width, width === 1440 || width === 390);
      await p.getByRole('tab', { name: 'System' }).click();
      assert.equal(await p.locator('#activity-title').innerText(), 'CPU temperature');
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
      await p.keyboard.press('Home');
      await p.getByRole('tabpanel', { name: 'System' }).waitFor();
      await p.keyboard.press('ArrowLeft');
      await p.getByRole('tabpanel', { name: 'Apps' }).waitFor();
      const segment = p.getByRole('button', { name: /seeding 4/i });
      await segment.click();
      assert.equal(await segment.getAttribute('aria-pressed'), 'true');
      assert.equal(await p.locator('#counts .dial strong').textContent(), '50%');
      await segment.focus();
      await p.keyboard.press('Escape');
      assert.equal(await p.locator('#counts .dial strong').textContent(), '8');
      await inspect(p, width, width === 390);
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

async function recovery(browser, engine, url) {
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 },
    reducedMotion: 'reduce',
    hasTouch: true,
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (req) => {
    if (new URL(req.url()).origin !== new URL(url).origin) errors.push('external request');
  });
  await page.addInitScript(() => {
    window.violations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      window.violations.push(event.violatedDirective);
    });
  });
  const result = await page.request.get(url + 'api/telemetry');
  const normal = await result.json();
  let fixture = structuredClone(normal);
  let stale = false;
  await page.route('**/api/telemetry', (route) => {
    const now = Math.floor(Date.now() / 1000);
    fixture.generated = now - (stale ? 600 : 0);
    for (const entry of Object.values(fixture.sources)) entry.last = fixture.generated;
    return route.fulfill({ json: fixture, headers: { Date: new Date().toUTCString() } });
  });
  const refresh = async (id, value) => {
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction(
      ([selector, wanted]) => document.querySelector(selector).textContent === wanted,
      [id, value],
    );
  };
  try {
    await page.goto(url);
    await page.waitForFunction(() => document.querySelector('#signal').textContent === 'Demo');
    const size = await page.evaluate(() =>
      [
        ...performance.getEntriesByType('resource'),
        ...performance.getEntriesByType('navigation'),
      ].reduce((n, r) => n + r.decodedBodySize, 0),
    );
    assert.ok(size > 0 && size < 500000, 'page size ' + size);
    await page.locator('[data-jump=memory]').tap();
    await page.locator('[data-chart=temperature]').tap();
    await page.locator('[data-minutes="1"]').tap();
    fixture.sources.temperature.value = { celsius: 40, samples: [999, 40] };
    fixture.sources.pressure.value.io = 'PRIVATE_MARKER';
    fixture.sources.swap.value = { total: 0, used: 0 };
    fixture.sources.network.value.samples[0][1] = -1;
    await refresh('#signal', 'Partial');
    assert.equal(await page.locator('#chart-state').innerText(), 'Unavailable');
    assert.equal(await page.locator('#swap-used').innerText(), 'No swap');
    assert.equal(await page.locator('#psi-io').innerText(), 'Unavailable');
    assert.ok(!(await page.locator('body').textContent()).includes('PRIVATE_MARKER'));
    assert.equal(await page.locator('#ram').innerText(), '40%');
    await page.locator('#network-tab').tap();
    assert.equal(await page.locator('#chart-state').innerText(), 'Unavailable');
    fixture = structuredClone(normal);
    fixture.sources.network.value = {
      rx: 0,
      tx: 0,
      samples: [
        [0, 0],
        [0, 0],
      ],
    };
    await refresh('#receive', '0 bit/s');
    assert.equal(await page.locator('#tx-max').innerText(), '0 bit/s');
    await page.locator('#apps-tab').tap();
    const dial = page.locator('#counts .dial');
    const width = await dial.evaluate((el) => el.clientWidth);
    await dial.tap({ position: { x: width * 0.81, y: width * 0.19 } });
    assert.equal(await dial.locator('strong').innerText(), '25%');
    assert.equal(await dial.locator('small').innerText(), 'downloading');
    const segment = page.getByRole('button', { name: /seeding 4/i });
    await segment.tap();
    await segment.focus();
    fixture.sources.torrents.value.stopped = 3;
    fixture.sources.plex.value = {
      playing: 0,
      paused: 0,
      buffering: 0,
      video: 0,
      music: 0,
      other: 0,
      transcoding: 0,
    };
    await refresh('#counts .dial strong', '40%');
    assert.equal(await segment.evaluate((node) => node === document.activeElement), true);
    assert.equal(await page.locator('#plex-status').textContent(), 'No active streams');
    stale = true;
    await refresh('#signal', 'Stale');
    assert.equal(await page.locator('#counts .dial strong').textContent(), '—');
    assert.equal(await page.locator('#ram').textContent(), '—');
    await page.locator('#system-tab').tap();
    assert.equal(await page.locator('#chart-state').innerText(), 'Stale');
    stale = false;
    fixture = structuredClone(normal);
    await refresh('#signal', 'Demo');
    assert.equal(await page.locator('#activity-title').innerText(), 'CPU temperature');
    assert.equal(await page.locator('#chart-now').innerText(), '41 °C');
    assert.equal(await page.locator('[data-minutes="1"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('canvas[data-painted]').count(), 0);
    await page.locator('#storage-tab').tap();
    await page.locator('#vol2').tap();
    const order = await page.evaluate(() =>
      ['vol2', 'breakdown', 'vol3'].map(
        (id) => document.getElementById(id).getBoundingClientRect().top,
      ),
    );
    assert.ok(order[0] < order[1] && order[1] < order[2], 'capacity follows the selected drive');
    await page.locator('[data-mode=used]').tap();
    assert.equal(await page.locator('#vol2 .drive-value span').innerText(), 'used');
    assert.equal(await page.locator('#exact-free').innerText(), '415 GiB');
    assert.equal(await page.locator('#capacity-name').textContent(), 'Media');
    await page.locator('#source-toggle').tap();
    assert.equal(await page.locator('#fresh div').count(), 13);
    // Touch on WebKit leaves keyboard focus outside the tapped control.
    await page.locator('#source-toggle').focus();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('details').evaluate((d) => d.open), false);
    await page.emulateMedia({ forcedColors: 'active' });
    await page.locator('[data-jump=memory]').tap();
    await inspect(page, 320);
    assert.deepEqual(await page.evaluate(() => window.violations), []);
    assert.deepEqual(errors, []);
    console.log(engine, 'touch, recovery, isolation, CSP, forced colors OK, initial bytes', size);
  } finally {
    await page.close();
  }
}

async function variations(browser, engine) {
  const cfg = join(temp, 'try.toml');
  for (const [idx, options] of [
    ['one', '[widgets]\ncpu=false\nnetwork=false\nstorage=false\napps=false'],
    ['network', '[widgets]\ncpu=false\nmemory=false\nnetwork=true\nstorage=false\napps=false'],
    ['uptime', '[widgets]\ncpu=false\nmemory=false\nnetwork=false\nstorage=false\napps=false'],
    [
      'signals',
      '[widgets]\ncpu=false\nmemory=false\nnetwork=false\npressure=true\nswap=true\napps=false',
    ],
    ['thermal', '[widgets]\ncpu=false\nmemory=false\nnetwork=false\ntemperature=true\napps=false'],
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
        if (idx === 'signals') {
          assert.equal(await p.getByRole('slider').count(), 0);
          assert.equal(await p.locator('#psi-memory').innerText(), '0.04%');
          assert.equal(await p.locator('#swap-used').innerText(), '0.4 GiB used');
        }
        if (idx === 'thermal') {
          assert.equal(await p.locator('#activity-title').innerText(), 'CPU temperature');
          assert.equal(await p.locator('#chart-now').innerText(), '41 °C');
        }
        if (idx === 'one')
          assert.equal(await p.locator('#activity-title').innerText(), 'Memory usage');
        if (idx === 'many') assert.equal(await p.locator('.drive').count(), 5);
        if (idx === 'uptime') assert.equal(await p.getByRole('tab').count(), 0);
        if (idx === 'network') {
          assert.equal(await p.getByRole('slider', { name: 'Inspect network sample' }).count(), 1);
          assert.equal(await p.getByRole('tab').count(), 1);
          assert.equal(await p.locator('#receive').innerText(), '89.3 Mbit/s');
          assert.match(
            await p
              .locator('.chip')
              .evaluate((el) => getComputedStyle(el, '::after').backgroundImage),
            /network\.webp/,
          );
        }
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
      await server(['demo'], (url) => recovery(browser, engine, url));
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
