'use strict';
(() => {
  const el = (id) => document.getElementById(id);
  function put(id, text) {
    if (el(id).textContent !== text) el(id).textContent = text;
  }
  const GiB = 2 ** 30;
  const fixed = (n) => String(+n.toFixed(1));
  const size = (n) =>
    n >= 1024 * GiB
      ? (n / GiB / 1024).toFixed(2) + ' TiB'
      : (n > 0 && n < GiB / 20 ? '<0.1' : fixed(n / GiB)) + ' GiB';
  const compact = (n, unit) => {
    let order = 0;
    while (n >= 1000 && order < 4) {
      n /= 1000;
      order++;
    }
    return (n >= 100 ? Math.round(n) : fixed(n)) + ' ' + ['', 'k', 'M', 'G', 'T'][order] + unit;
  };
  const percent = (n) =>
    (n > 0 && n < 0.1
      ? '<0.1'
      : n > 99 && n < 100
        ? Math.floor(n * 10) / 10
        : n < 1
          ? fixed(n)
          : Math.round(n)) + '%';
  const diskPercent = (n) =>
    n > 0 && n < 100 ? (n < 0.1 ? '<0.1' : Math.min(n, 99.9).toFixed(1)) + '%' : percent(n);
  const settings = JSON.parse(el('metrics').dataset.settings);
  const { labels, volumes, host: period, refresh } = settings;
  const maxSamples = Math.max(2, Math.ceil(180 / period));
  const expiry = 2 * Math.max(period, refresh) + 3;
  const stateText = {
    loading: 'Loading…',
    unavailable: 'Unavailable',
    unconfigured: 'Not configured',
    stale: 'Stale',
  };
  const numeric = (v) => Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
  const count = (v) => numeric(v) && Number.isInteger(v);
  const fields = (data, keys, fn = numeric) => keys.split(' ').every((k) => fn(data?.[k]));
  function valid(key, v) {
    if (v == null) return false;
    switch (key) {
      case 'cpu':
        return (
          numeric(v.busy) &&
          v.busy <= 100 &&
          Array.isArray(v.samples) &&
          v.samples.length > 0 &&
          v.samples.length <= maxSamples &&
          v.samples.every((n) => numeric(n) && n <= 100)
        );
      case 'uptime':
        return count(v);
      case 'memory':
        return (
          fields(v, 'total used', count) &&
          v.total > 0 &&
          v.used <= v.total &&
          (v.samples === undefined ||
            (Array.isArray(v.samples) &&
              v.samples.length > 0 &&
              v.samples.length <= maxSamples &&
              v.samples.every((n) => count(n) && n <= v.total) &&
              v.samples.at(-1) === v.used))
        );
      case 'network':
        return fields(v, 'rx tx');
      case 'plex':
        return (
          fields(v, 'playing paused buffering other video music', count) &&
          (v.transcoding === null || (count(v.transcoding) && v.transcoding <= v.playing))
        );
      case 'transmission':
        return fields(v, 'up down received sent');
      case 'torrents':
        return fields(v, 'downloading seeding stopped checking queued', count);
      default:
        return (
          volumes.includes(key) &&
          fields(v, 'total used available') &&
          v.total > 0 &&
          v.used + v.available <= v.total &&
          typeof v.low === 'boolean'
        );
    }
  }

  for (const [key, label] of Object.entries(labels)) {
    const row = document.createElement('div');
    const term = document.createElement('dt'),
      value = document.createElement('dd');
    term.textContent = label;
    value.id = 'age-' + key;
    row.append(term, value);
    el('fresh').append(row);
  }
  function bar(id, value) {
    const b = el(id);
    b.hidden = value == null;
    if (value != null) b.value = value;
  }
  // The host keeps all measurements. These controls only change their presentation.
  const drives = volumes.map((key) => el(key));
  const buttons = (selector) => Array.from(document.querySelectorAll(selector));
  const choose = (selector, active) =>
    buttons(selector).forEach((b) => b.setAttribute('aria-pressed', String(b === active)));
  const show = (id, on) => {
    el(id).hidden = !on;
  };
  const decimal = (n) => (n > 0 && n < 0.1 ? '<0.1' : fixed(n));
  const exact = (n) =>
    n > 0 && n < GiB / 100
      ? compact(n, 'B')
      : (n / GiB).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' GiB';
  let mode = 'free',
    selected = '',
    minutes = 3,
    current = {},
    statesNow = {};
  function capacity() {
    const warnings = [];
    for (const drive of drives) {
      const k = drive.id,
        v = current[k],
        status = statesNow[k];
      const low = v?.low === true;
      const used = v ? (v.used * 100) / v.total : null;
      const name = labels[k];
      if (el(k + '-free')) {
        const button = el(k + '-free').parentElement;
        button.classList.toggle('low', low);
        button.querySelector('.warning').hidden = !low;
        put(k + '-free', v ? size(v.available) + ' free' : '—');
        put(k + '-note', v ? diskPercent(used) + ' used' : status);
        bar(k + '-bar', used);
      } else if (low) {
        warnings.push(name + ' low on space · ' + size(v.available) + ' free');
      }
      drive.classList.toggle('low', low);
      drive.classList.toggle('off', !v);
      drive.setAttribute('aria-expanded', String(selected === k));
      const image = drive.querySelector('img');
      const path = low ? 'drive-amber.webp' : 'drive-ice.webp';
      if (image.getAttribute('src') !== path) image.setAttribute('src', path);
      drive.querySelector('.health').textContent = v ? (low ? 'Low space' : 'Space OK') : status;
      drive.querySelector('.arc').setAttribute('stroke-dasharray', (used || 0) + ' 100');
      drive.querySelector('.drive-value b').textContent = v
        ? size(mode === 'free' ? v.available : v.used)
        : '—';
      drive.querySelector('.drive-value span').textContent = v ? mode : '';
      drive.querySelector('.usage').textContent = v ? diskPercent(used) + ' used' : '';
      drive.querySelector('.capacity').textContent = v ? size(v.total) + ' total' : '';
      if (selected === k) {
        put('capacity-name', name);
        const amounts = v
          ? [v.used, v.available, Math.max(0, v.total - v.used - v.available), v.total]
          : [];
        ['used', 'free', 'reserved', 'total'].forEach((label, i) =>
          put('exact-' + label, v ? exact(amounts[i]) : '—'),
        );
      }
    }
    show('volume-warning', warnings.length > 0);
    put('volume-warning', warnings.join(' / '));
    show('breakdown', !!selected);
  }
  for (const button of buttons('[data-mode]'))
    button.addEventListener('click', () => {
      mode = button.dataset.mode;
      choose('[data-mode]', button);
      capacity();
    });
  for (const d of drives)
    d.addEventListener('click', () => {
      selected = selected === d.id ? '' : d.id;
      capacity();
      if (selected) reveal(el('breakdown'), 'nearest');
    });
  function reveal(target, block = 'start') {
    const reduced =
      document.body.classList.contains('still') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ block, behavior: reduced ? 'instant' : 'smooth' });
  }
  const light = matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)');
  for (const drive of drives) {
    drive.addEventListener('pointermove', (ev) => {
      if (!light.matches || document.body.classList.contains('still')) return;
      const r = drive.getBoundingClientRect();
      drive.style.setProperty('--x', Math.round(ev.clientX - r.left) + 'px');
      drive.style.setProperty('--y', Math.round(ev.clientY - r.top) + 'px');
    });
  }
  const server = el('server');
  // The summaries never disappear. Only the detail panel changes.
  const tabs = buttons('.categories [role=tab]:not([hidden])');
  function selectTab(active) {
    for (const tab of buttons('.categories [role=tab]')) {
      const on = tab === active;
      tab.tabIndex = on ? 0 : -1;
      tab.setAttribute('aria-selected', String(on));
      show(tab.getAttribute('aria-controls'), on);
    }
  }
  selectTab(tabs[0]);
  if (!tabs.length) document.querySelector('.categories').hidden = true;
  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', (ev) => {
      const next = {
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[ev.key];
      if (!Number.isInteger(next)) return;
      ev.preventDefault();
      selectTab(tabs[next]);
      tabs[next].focus({ preventScroll: true });
    });
  }
  for (const b of buttons('[data-jump]'))
    b.addEventListener('click', () => {
      const k = b.dataset.jump,
        disk = volumes.includes(k);
      server.open = true;
      selectTab(el(disk ? 'storage-tab' : 'system-tab'));
      if (disk) {
        selected = k;
        capacity();
        el(k).focus({ preventScroll: true });
      } else {
        selectChart(k === 'memory' ? 'memory' : 'cpu');
        el('processor').focus({ preventScroll: true });
      }
      reveal(disk ? server : el('processor'));
    });
  document.querySelector('#server > summary').addEventListener('click', () => {
    if (!server.open)
      requestAnimationFrame(() => {
        if (server.open) reveal(el('metrics'));
      });
  });
  el('source-toggle').addEventListener('click', () => {
    const open = el('fresh').hidden;
    el('source-toggle').setAttribute('aria-expanded', String(open));
    show('fresh', open);
    if (open) reveal(el('fresh'), 'nearest');
  });

  // One coordinate system for the chart, pointer, touch and keyboard scrubber.
  const slider = el('scrub');
  let samples = [],
    ceiling = 10,
    inspecting = null,
    newestTime = 0,
    metric = 'cpu';
  function selectChart(key) {
    metric = key;
    inspecting = null;
    const ram = key === 'memory';
    choose('[data-chart]', document.querySelector('[data-chart="' + key + '"]'));
    put('activity-title', ram ? 'Memory usage' : 'CPU activity');
    el('processor').classList.toggle('memory-chart', ram);
    el('area').setAttribute('fill', ram ? 'url(#ram-tide)' : 'url(#tide)');
    slider.setAttribute('aria-label', ram ? 'Inspect memory sample' : 'Inspect CPU sample');
    chart();
  }
  for (const button of buttons('[data-chart]')) {
    button.addEventListener('click', () => selectChart(button.dataset.chart));
  }
  function reading(value) {
    if (metric === 'cpu') return decimal(value) + '%';
    return (value > 0 && value < 0.01 ? '<0.01' : value.toFixed(2)) + ' GiB';
  }
  const point = (index) => [
    samples.length < 2 ? 800 : (800 * index) / (samples.length - 1),
    144 * (1 - samples[index] / ceiling),
  ];
  const ago = (seconds) =>
    seconds === 0
      ? 'Now'
      : (seconds >= 60 ? Math.floor(seconds / 60) + 'm ' : '') +
        (seconds % 60 ? (seconds % 60) + 's ' : '') +
        'ago';
  function marker(index) {
    if (!samples.length) return;
    const [x, y] = point(index);
    const stamp = ago((samples.length - 1 - index) * period);
    put('chart-when', stamp);
    const value = reading(samples[index]);
    put('chart-now', value);
    slider.value = String(index);
    slider.setAttribute(
      'aria-valuetext',
      stamp + ', ' + value + (metric === 'cpu' ? ' CPU busy' : ' memory used'),
    );
    el('pin').style.left = x / 8 + '%';
    el('pin').style.top = y / 1.44 + '%';
    el('cursor').setAttribute('d', index === samples.length - 1 ? '' : 'M' + x + ' 0V144');
  }
  function chart() {
    const ram = metric === 'memory',
      source = current[metric];
    newestTime = packet?.sources?.[metric]?.last || 0;
    const series = source?.samples ?? (ram && source ? [source.used] : []);
    samples = series
      .slice(-(Math.floor((minutes * 60) / period) + 1))
      .map((v) => (ram ? v / GiB : v));
    const n = samples.length,
      peak = n ? Math.max(...samples) : 0;
    ceiling = ram
      ? Math.max(1, Math.ceil(peak * 2) / 2)
      : [5, 10, 20, 40, 60, 80, 100].find((v) => v >= peak);
    const line = n < 2 ? '' : samples.map((v, i) => (i ? 'L' : 'M') + point(i).join(' ')).join('');
    el('trace').setAttribute('d', line);
    el('area').setAttribute('d', line ? line + 'L800 144H0Z' : '');
    el('cursor').setAttribute('d', '');
    slider.max = String(Math.max(0, n - 1));
    slider.disabled = n < 2;
    show('pin', n > 1);
    put('chart-state', n < 2 ? (n ? 'Waiting for the next sample' : statesNow[metric]) : '');
    const unit = ram ? ' GiB' : '%';
    put('y-max', ceiling + unit);
    put('y-mid', ceiling / 2 + unit);
    put('y-zero', '0' + unit);
    put('x-start', n > 1 ? ago(period * (n - 1)) : '');
    put('x-middle', n > 4 ? ago(period * Math.floor((n - 1) / 2)) : '');
    put('chart-avg', n ? reading(samples.reduce((a, b) => a + b, 0) / n) : '—');
    put('chart-peak', n ? reading(peak) : '—');
    if (!n) {
      put('chart-now', '—');
      put('chart-when', 'Now');
      inspecting = null;
      slider.removeAttribute('aria-valuetext');
      return;
    }
    const index =
      inspecting == null ? n - 1 : n - 1 - Math.round((newestTime - inspecting) / period);
    if (index < 0 || index >= n) inspecting = null;
    marker(inspecting == null ? n - 1 : index);
  }
  function inspect(index) {
    if (slider.disabled) return;
    inspecting =
      index === samples.length - 1 ? null : newestTime - period * (samples.length - 1 - index);
    marker(index);
  }
  slider.addEventListener('input', () => inspect(slider.valueAsNumber));
  slider.addEventListener('pointermove', (ev) => {
    if (ev.pointerType !== 'mouse' || ev.buttons) return;
    const r = slider.getBoundingClientRect();
    inspect(
      Math.max(
        0,
        Math.min(
          samples.length - 1,
          Math.round(((ev.clientX - r.left) / r.width) * (samples.length - 1)),
        ),
      ),
    );
  });
  const latest = () => {
    inspecting = null;
    marker(samples.length - 1);
  };
  slider.addEventListener('pointerleave', (ev) => {
    if (ev.pointerType === 'mouse' && document.activeElement !== slider) latest();
  });
  slider.addEventListener('blur', latest);
  slider.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') latest();
  });
  for (const b of buttons('[data-minutes]'))
    b.addEventListener('click', () => {
      minutes = Number(b.dataset.minutes);
      inspecting = null;
      choose('[data-minutes]', b);
      chart();
    });

  // Every ring represents a distribution. An empty set leaves an unfilled track.
  const svgNS = 'http://www.w3.org/2000/svg';
  function distribution(id, unit, rows, available) {
    const data = el(id);
    const key = document.createElement('div'),
      dial = document.createElement('div');
    key.className = 'key';
    dial.className = 'dial';
    const ring = document.createElementNS(svgNS, 'svg');
    ring.setAttribute('viewBox', '0 0 100 100');
    ring.setAttribute('aria-hidden', 'true');
    function circle() {
      const c = document.createElementNS(svgNS, 'circle');
      for (const [k, v] of Object.entries({ cx: 50, cy: 50, r: 44, pathLength: 100 }))
        c.setAttribute(k, v);
      ring.append(c);
      return c;
    }
    circle().setAttribute('class', 'rail');
    const total = available ? rows.reduce((sum, [, n]) => sum + n, 0) : 0;
    const readout = document.createElement('strong'),
      caption = document.createElement('small');
    readout.textContent = available ? total : '—';
    caption.textContent = unit;
    dial.append(ring, readout, caption);
    let offset = 0;
    for (const [label, n, color] of rows) {
      const row = document.createElement('div'),
        item = document.createElement('span');
      const dot = document.createElement('i'),
        num = document.createElement('b');
      dot.style.backgroundColor = color;
      item.className = 'item';
      item.textContent = label;
      num.textContent = available ? n : '—';
      // Accessible text and visual ordering both read as a count with its state.
      row.append(dot, num, document.createTextNode(' '), item);
      key.append(row);
      if (n && available) {
        const pct = (n * 100) / total,
          c = circle();
        c.setAttribute('stroke', color);
        c.setAttribute(
          'stroke-dasharray',
          (pct === 100 ? 100 : Math.max(pct * 0.84, pct - 1.6)) + ' 100',
        );
        c.setAttribute('stroke-dashoffset', -offset);
        offset += pct;
      }
    }
    data.replaceChildren(dial, key);
  }
  function applications() {
    const { plex: p, transmission: t, torrents: q } = current;
    if (el('plex-status')) {
      let activity = statesNow.plex;
      if (p) {
        const { playing, paused, buffering, other, transcoding } = p;
        activity = playing
          ? playing +
            ' playing' +
            (transcoding === null ? '' : ' · ' + transcoding + ' transcoding')
          : [
              buffering ? buffering + ' buffering' : '',
              paused ? paused + ' paused' : '',
              other ? other + ' other' : '',
            ]
              .filter(Boolean)
              .join(' · ') || 'No active streams';
      }
      el('plex-status').toggleAttribute('data-on', !!p?.playing);
      put('plex-status', activity);
      distribution(
        'sessions',
        'sessions',
        [
          ['playing', p?.playing, '#ffb454'],
          ['paused', p?.paused, '#9bceff'],
          ['buffering', p?.buffering, '#d7adff'],
          ['other', p?.other, '#768da7'],
        ],
        !!p,
      );
      put(
        'media',
        p
          ? p.video +
              ' video · ' +
              p.music +
              ' music' +
              (p.transcoding === null ? '' : ' · ' + p.transcoding + ' transcoding')
          : statesNow.plex,
      );
    }
    if (el('transfer-status')) {
      show('rates', !!t);
      show('transfer-state', !t);
      put('transfer-state', statesNow.transmission);
      for (const direction of ['down', 'up']) put(direction, t ? compact(t[direction], 'B/s') : '');
      distribution(
        'counts',
        'torrents',
        [
          ['downloading', q?.downloading, '#65e4ed'],
          ['seeding', q?.seeding, '#9bbfff'],
          ['queued', q?.queued, '#c7acfa'],
          ['checking', q?.checking, '#ffd18d'],
          ['stopped', q?.stopped, '#768da7'],
        ],
        !!q,
      );
      put(
        'totals',
        t
          ? 'Session · ' + compact(t.received, 'B') + ' down · ' + compact(t.sent, 'B') + ' up'
          : statesNow.transmission,
      );
    }
  }
  const strip = el('memory-strip');
  for (let i = 0; i < 36; i++) strip.append(document.createElement('i'));
  function host() {
    const { cpu, memory, network, uptime } = current;
    put('cpu', cpu ? percent(cpu.busy) : '—');
    put('cpu-note', cpu ? 'Busy' : statesNow.cpu);
    const history = cpu?.samples || [];
    const scale = Math.max(10, ...history);
    el('trend').firstElementChild.setAttribute(
      'd',
      history.length < 2
        ? ''
        : history
            .map(
              (v, i) =>
                (i ? 'L' : 'M') +
                (140 - ((history.length - 1 - i) * 140) / (maxSamples - 1)) +
                ' ' +
                (26 - (v * 24) / scale),
            )
            .join(' '),
    );
    const ram = memory ? (memory.used * 100) / memory.total : null;
    put('ram', memory ? percent(ram) : '—');
    put(
      'ram-note',
      memory
        ? fixed(memory.used / GiB) + ' / ' + fixed(memory.total / GiB) + ' GiB'
        : statesNow.memory,
    );
    put('ram-used', memory ? size(memory.used) + ' used' : statesNow.memory);
    put('ram-free', memory ? size(memory.total - memory.used) + ' available' : '');
    bar('ram-bar', ram);
    Array.from(strip.children).forEach((e, i) =>
      e.classList.toggle('filled', ram !== null && i < Math.round(ram * 0.36)),
    );
    if ('uptime' in labels)
      put(
        'uptime',
        uptime === null
          ? 'Host · ' + statesNow.uptime
          : 'Up ' +
              (uptime >= 86400
                ? Math.floor(uptime / 86400) + 'd ' + Math.floor((uptime % 86400) / 3600) + 'h'
                : Math.floor(uptime / 3600) + 'h ' + Math.floor((uptime % 3600) / 60) + 'm'),
      );
    put('receive', network ? compact(network.rx, 'bit/s') : statesNow.network);
    put('send', network ? compact(network.tx, 'bit/s') : statesNow.network);
    chart();
  }

  let rendered = '';
  let packet,
    received = 0,
    initialAge = 0,
    failed = false;
  function render() {
    const age = initialAge + (performance.now() - received) / 1000;
    const values = {},
      states = {};
    for (const key of Object.keys(labels)) {
      const row = packet?.sources?.[key];
      const elapsed = count(row?.last) ? age + packet.generated - row.last : null;
      const interval =
        volumes.includes(key) || key === 'torrents'
          ? settings.disk
          : key === 'plex' || key === 'transmission'
            ? settings.apps
            : period;
      const limit = 2 * interval + refresh + 3;
      let status = 'unavailable';
      if (!packet && !failed) status = 'loading';
      else if (packet && (age > expiry || failed)) status = 'stale';
      else if (typeof row?.status === 'string' && Object.hasOwn(stateText, row.status))
        status = row.status;
      else if (row?.status === 'ok' && elapsed !== null && elapsed >= -3 && valid(key, row.value)) {
        status = elapsed > limit ? 'stale' : 'ok';
      }
      states[key] = stateText[status] || '';
      values[key] = status === 'ok' ? row.value : null;
      const delay =
        elapsed == null || elapsed < -3 ? '' : Math.max(0, Math.floor(elapsed)) + 's ago';
      put('age-' + key, [states[key], delay].filter(Boolean).join(' · '));
      el('age-' + key).parentElement.classList.toggle('late', !!states[key]);
    }
    const signature = JSON.stringify([packet?.generated, states, values]);
    if (rendered === signature) return;
    rendered = signature;
    current = values;
    statesNow = states;
    const total = Object.keys(labels).length;
    const ready = Object.values(states).filter((s) => !s).length;
    put('source-state', ready + ' / ' + total + ' current');
    el('source-state').classList.toggle('partial', ready < total);
    capacity();
    host();
    applications();
  }

  let pending,
    timer,
    resume = false;
  async function poll() {
    if (document.hidden || pending) return;
    const controller = new AbortController();
    pending = controller;
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const response = await fetch('/api/telemetry', {
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'omit',
        mode: 'same-origin',
        redirect: 'error',
      });
      if (!response.ok || !response.headers.get('Content-Type')?.startsWith('application/json'))
        throw Error();
      const raw = await response.text();
      if (raw.length > 16384) throw Error();
      const next = JSON.parse(raw);
      if (
        next.version !== 1 ||
        !count(next.generated) ||
        !next.sources ||
        typeof next.sources !== 'object'
      )
        throw Error();
      // Both Date and generated come from Shellves. Never reset a frozen file's age.
      const server = Date.parse(response.headers.get('Date'));
      const age = (Number.isFinite(server) ? server : Date.now()) / 1000 - next.generated;
      const now = performance.now();
      if (age < -5) throw Error();
      initialAge = Math.max(
        0,
        age,
        packet?.generated === next.generated ? initialAge + (now - received) / 1000 : 0,
      );
      received = now;
      packet = next;
      failed = false;
    } catch {
      failed = true;
    } finally {
      clearTimeout(timeout);
      pending = null;
      render();
      if (!document.hidden) timer = setTimeout(poll, resume ? 0 : refresh * 1000);
      resume = false;
    }
  }
  function visibility() {
    clearTimeout(timer);
    if (document.hidden) pending?.abort();
    else if (pending) resume = true;
    else poll();
  }
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) visibility();
  });
  if (!('cpu' in labels) && 'memory' in labels) selectChart('memory');
  el('metrics').hidden = false;
  render();
  poll();
  setInterval(() => {
    if (!document.hidden) render();
  }, 2000);
})();
