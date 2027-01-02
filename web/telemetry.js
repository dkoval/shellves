'use strict';
const shellvesServer = (() => {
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
  const historyValid = (v, check) =>
    Array.isArray(v.samples) &&
    v.samples.length > 0 &&
    v.samples.length <= maxSamples &&
    v.samples.every(check);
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
          v.samples.every((n) => numeric(n) && n <= 100) &&
          v.samples.at(-1) === v.busy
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
        return (
          fields(v, 'rx tx') &&
          (v.samples === undefined ||
            (historyValid(
              v,
              (pair) => Array.isArray(pair) && pair.length === 2 && pair.every(count),
            ) &&
              v.samples.at(-1)[0] === v.rx &&
              v.samples.at(-1)[1] === v.tx))
        );
      case 'temperature':
        return historyValid(v, (n) => numeric(n) && n <= 150) && v.samples.at(-1) === v.celsius;
      case 'pressure':
        return fields(v, 'cpu memory io', (n) => numeric(n) && n <= 100);
      case 'swap':
        return fields(v, 'total used', count) && v.used <= v.total;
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
  // Volumes omitted from the summary still need an actionable low-space warning.
  // Keep the nodes between polls so an update cannot steal keyboard focus.
  for (const key of volumes) {
    if (el(key + '-free')) continue;
    const warning = document.createElement('button');
    warning.type = 'button';
    warning.id = key + '-warning';
    warning.dataset.jump = key;
    warning.setAttribute('aria-controls', 'storage');
    el('volume-warning').append(warning);
  }
  function capacity() {
    let hasWarning = false;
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
      } else {
        show(k + '-warning', low);
        if (low) {
          hasWarning = true;
          put(k + '-warning', name + ' low on space · ' + size(v.available) + ' free');
        }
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
        const index = volumes.indexOf(k);
        el('breakdown').style.setProperty('--wide-row', Math.floor(index / 3) + 2);
        el('breakdown').style.setProperty('--narrow-row', index + 2);
        const amounts = v
          ? [v.used, v.available, Math.max(0, v.total - v.used - v.available), v.total]
          : [];
        const meter = document.querySelector('.space-meter');
        meter.hidden = !v;
        meter.classList.toggle('low', low);
        Array.from(meter.children).forEach((part, i) => {
          part.style.width = v ? (100 * amounts[i]) / v.total + '%' : '';
        });
        ['used', 'free', 'reserved', 'total'].forEach((label, i) =>
          put('exact-' + label, v ? exact(amounts[i]) : '—'),
        );
      }
    }
    show('volume-warning', hasWarning);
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
      remember();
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
  const systemCharts = buttons('[data-chart]:not([hidden])');
  let systemMetric = systemCharts[0]?.dataset.chart;
  const tabs = buttons('.categories [role=tab]:not([hidden])');
  const categories = document.querySelector('.categories');

  // Change the fragment in place for drill-downs. Back returns to the originating view.
  function remember() {
    const active = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true');
    const topic =
      active === el('storage-tab')
        ? selected || 'storage'
        : active === el('system-tab')
          ? systemMetric || 'system'
          : active === el('apps-tab')
            ? 'activity'
            : active
              ? 'network'
              : '';
    const hash = '#/server' + (topic ? '/' + topic : '');
    el('inspect').hash = hash;
    if (location.hash !== hash) history.replaceState(history.state, '', hash);
  }

  function open(topic) {
    const disk = volumes.includes(topic);
    const chart = systemCharts.find((b) => b.dataset.chart === topic);
    if (chart) systemMetric = topic;
    selected = disk ? topic : '';
    const target = disk ? 'storage' : chart ? 'system' : topic === 'activity' ? 'apps' : topic;
    selectTab(tabs.find((tab) => tab.id === target + '-tab') || tabs[0]);
    capacity();
    remember();
    return disk ? el(topic) : chart;
  }

  function navigate(tab) {
    selectTab(tab);
    remember();
    if (categories.getBoundingClientRect().top < el('primary').offsetHeight)
      categories.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  function selectTab(active) {
    for (const tab of buttons('.categories [role=tab]')) {
      const on = tab === active;
      tab.tabIndex = on ? 0 : -1;
      tab.setAttribute('aria-selected', String(on));
      show(tab.getAttribute('aria-controls'), on);
    }
    if (active === el('network-tab') || active === el('system-tab')) {
      const traffic = active === el('network-tab');
      const target = el(traffic ? 'traffic' : 'processor');
      if (el('instrument').parentElement !== target) target.prepend(el('instrument'));
      show('instrument', traffic || !!systemMetric);
      if (traffic || systemMetric) selectChart(traffic ? 'network' : systemMetric);
    }
  }
  if (!tabs.length) {
    categories.hidden = true;
    el('fresh').hidden = false;
    el('source-toggle').setAttribute('aria-expanded', 'true');
  }
  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener('click', () => navigate(tab));
    tab.addEventListener('keydown', (ev) => {
      const next = {
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[ev.key];
      if (!Number.isInteger(next)) return;
      ev.preventDefault();
      navigate(tabs[next]);
      tabs[next].focus({ preventScroll: true });
    });
  }
  el('source-toggle').addEventListener('click', () => {
    const open = el('fresh').hidden;
    el('source-toggle').setAttribute('aria-expanded', String(open));
    show('fresh', open);
    if (open) reveal(el('fresh'), 'nearest');
  });

  // One coordinate system for the chart, pointer, touch and keyboard scrubber.
  const slider = el('scrub');
  const charts = {
    cpu: ['CPU activity', 'CPU busy', 'tide'],
    memory: ['Memory usage', 'memory used', 'ram-tide'],
    temperature: ['CPU temperature', 'CPU temperature', 'sun-tide'],
    network: ['Host traffic', 'network', 'tide'],
  };
  let samples = [],
    sent = [],
    ceiling = 10,
    inspecting = null,
    newestTime = 0,
    metric;
  function selectChart(key) {
    metric = key;
    inspecting = null;
    const [title, label, fill] = charts[key];
    if (key !== 'network') systemMetric = key;
    choose('[data-chart]', document.querySelector('[data-chart="' + key + '"]'));
    put('activity-title', title);
    el('processor').classList.toggle('memory-chart', key === 'memory');
    el('processor').classList.toggle('thermal', key === 'temperature');
    el('area').setAttribute('fill', 'url(#' + fill + ')');
    slider.setAttribute('aria-label', 'Inspect ' + label + ' sample');
    chart();
  }
  for (const button of systemCharts)
    button.addEventListener('click', () => {
      selectChart(button.dataset.chart);
      remember();
    });
  const bits = (v) => compact(v, 'bit/s');
  function reading(value) {
    if (metric === 'cpu') return decimal(value) + '%';
    if (metric === 'temperature') return fixed(value) + ' °C';
    if (metric === 'network') return bits(value);
    return (value > 0 && value < 0.01 ? '<0.01' : value.toFixed(2)) + ' GiB';
  }
  const point = (series, i) => [
    series.length < 2 ? 800 : (800 * i) / (series.length - 1),
    144 * (1 - series[i] / ceiling),
  ];
  const ago = (seconds) =>
    seconds === 0
      ? 'Now'
      : (seconds >= 60 ? Math.floor(seconds / 60) + 'm ' : '') +
        (seconds % 60 ? (seconds % 60) + 's ' : '') +
        'ago';
  function mark(id, series, index) {
    const [x, y] = point(series, index);
    el(id).style.left = x / 8 + '%';
    el(id).style.top = y / 1.44 + '%';
    return x;
  }
  function marker(index) {
    if (!samples.length) return;
    const x = mark('pin', samples, index);
    const stamp = ago((samples.length - 1 - index) * period);
    const value = reading(samples[index]);
    let description = value + ' ' + charts[metric][1];
    if (metric === 'network') {
      mark('pin-out', sent, index);
      put('net-when', stamp);
      put('receive', value);
      put('send', bits(sent[index]));
      description = value + ' incoming, ' + bits(sent[index]) + ' outgoing';
    } else {
      put('chart-when', stamp);
      put('chart-now', value);
    }
    slider.value = String(index);
    slider.setAttribute('aria-valuetext', stamp + ', ' + description);
    const past = index !== samples.length - 1;
    show('sample-time', past);
    if (past) {
      const time = new Date((newestTime - period * (samples.length - 1 - index)) * 1000);
      put(
        'sample-time',
        '≈ ' +
          time.toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hourCycle: 'h23',
          }),
      );
      el('sample-time').style.left = 'clamp(2.75rem, ' + x / 8 + '%, 100% - 2.75rem)';
      el('sample-time').classList.toggle(
        'below',
        Math.max(samples[index], sent[index] || 0) > ceiling * 0.58,
      );
    }
    el('cursor').setAttribute('d', index === samples.length - 1 ? '' : 'M' + x + ' 0V144');
  }
  function trace(series, id, fill) {
    const line =
      series.length < 2
        ? ''
        : series
            .map(
              (_, i) =>
                (i ? 'L' : 'M') +
                point(series, i)
                  .map((n) => n.toFixed(2))
                  .join(' '),
            )
            .join('');
    el(id).setAttribute('d', line);
    el(fill).setAttribute('d', line ? line + 'L800 144H0Z' : '');
  }
  function scale(peak) {
    if (metric === 'memory') return Math.max(1, Math.ceil(peak * 2) / 2);
    if (metric === 'network') {
      const magnitude = 10 ** Math.floor(Math.log10(Math.max(10, peak)));
      return [1, 1.2, 1.6, 2, 3, 4, 6, 8, 10].find((n) => n * magnitude >= peak) * magnitude;
    }
    if (metric === 'temperature') return Math.max(20, Math.ceil(peak / 10) * 10);
    return [5, 10, 20, 40, 60, 80, 100].find((v) => v >= peak);
  }
  function chart() {
    if (!metric) return;
    const ram = metric === 'memory',
      network = metric === 'network',
      source = current[metric];
    newestTime = packet?.sources?.[metric]?.last || 0;
    const fallback = !source ? [] : network ? [[source.rx, source.tx]] : [source.used];
    const series = (source?.samples ?? fallback).slice(-(Math.floor((minutes * 60) / period) + 1));
    samples = series.map((v) => (ram ? v / GiB : network ? v[0] : v));
    sent = network ? series.map((v) => v[1]) : [];
    const n = samples.length,
      peak = Math.max(0, ...samples);
    ceiling = scale(Math.max(peak, ...sent));
    trace(samples, 'trace', 'area');
    trace(sent, 'trace-out', 'area-out');
    el('cursor').setAttribute('d', '');
    slider.max = String(Math.max(0, n - 1));
    slider.disabled = n < 2;
    show('pin', n > 1);
    show('pin-out', network && n > 1);
    show('sample-time', false);
    put('chart-state', n < 2 ? (n ? 'Waiting for the next sample' : statesNow[metric] || '') : '');
    const unit = ram ? ' GiB' : metric === 'temperature' ? ' °C' : '%';
    const axis = (v) => (network ? bits(v) : v + unit);
    put('y-max', n > 1 ? axis(ceiling) : '');
    put('y-mid', n > 1 ? axis(ceiling / 2) : '');
    put('y-zero', n > 1 ? axis(0) : '');
    put('x-start', n > 1 ? ago(period * (n - 1)) : '');
    put('x-middle', n > 4 ? ago(period * Math.floor((n - 1) / 2)) : '');
    put('x-end', n > 1 ? 'Now' : '');
    if (network) {
      put('rx-max', n ? bits(peak) : '—');
      put('tx-max', n ? bits(Math.max(...sent)) : '—');
    } else {
      put('chart-avg', n ? reading(samples.reduce((a, b) => a + b, 0) / n) : '—');
      put('chart-peak', n ? reading(peak) : '—');
    }
    if (!n) {
      for (const id of ['receive', 'send', 'chart-now']) put(id, '—');
      put('net-when', '');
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

  // Keep the legend buttons and focus in place when a new snapshot arrives.
  const svgNS = 'http://www.w3.org/2000/svg';
  function createDial(id, unit, rows) {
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
    const readout = document.createElement('strong'),
      caption = document.createElement('small');
    dial.append(ring, readout, caption);
    data.append(dial, key);
    let total = 0,
      selected = null,
      preview = null;
    const entries = rows.map(([label, color]) => {
      const button = document.createElement('button');
      button.type = 'button';
      const dot = document.createElement('i'),
        num = document.createElement('b');
      const name = document.createElement('span'),
        arc = circle();
      arc.setAttribute('stroke', color);
      dot.style.backgroundColor = color;
      name.className = 'item';
      name.textContent = label;
      const detail = document.createElement('span');
      detail.className = 'sr';
      button.append(dot, name, document.createTextNode(' '), num, detail);
      key.append(button);
      function toggle() {
        if (!total) return;
        selected = selected === label ? null : label;
        preview = null;
        highlight();
      }
      button.addEventListener('click', toggle);
      button.addEventListener('pointerenter', (event) => {
        if (event.pointerType === 'mouse') {
          preview = label;
          highlight();
        }
      });
      button.addEventListener('pointerleave', () => {
        preview = null;
        highlight();
      });
      button.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && (preview || selected)) {
          event.stopPropagation();
          preview = selected = null;
          highlight();
        }
      });
      return { label, button, arc, num, detail, toggle };
    });
    // The full-size legend controls double as keyboard alternatives for thin arcs.
    // Hit test by angle so touch has a wider band than the painted stroke.
    function segment(event) {
      if (!total) return;
      const bounds = dial.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / bounds.width - 0.5;
      const y = (event.clientY - bounds.top) / bounds.height - 0.5;
      if (Math.hypot(x, y) < 0.29) return;
      const position = ((Math.atan2(x, -y) / (Math.PI * 2) + 1) % 1) * 100;
      return entries.find((item) => item.share && position < item.end);
    }
    dial.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse') return;
      const label = segment(event)?.label ?? null;
      if (preview === label) return;
      preview = label;
      highlight();
    });
    dial.addEventListener('pointerleave', () => {
      preview = null;
      highlight();
    });
    dial.addEventListener('click', (event) => {
      const item = segment(event);
      if (item) {
        item.toggle();
        item.button.focus({ preventScroll: true });
      }
    });
    function highlight() {
      const chosen = total && entries.find((e) => e.label === (preview || selected));
      readout.textContent = chosen ? percent(chosen.share) : (total ?? '—');
      caption.textContent = chosen ? chosen.label : total === 1 ? unit.slice(0, -1) : unit;
      dial.classList.toggle('inspecting', !!chosen);
      for (const item of entries) {
        item.button.setAttribute('aria-pressed', String(item.label === selected));
        item.arc.classList.toggle('muted', !!chosen && item !== chosen);
        item.button.classList.toggle('emphasis', item === chosen);
      }
    }
    return (values) => {
      total = values ? entries.reduce((sum, e) => sum + values[e.label], 0) : null;
      dial.classList.toggle('populated', !!total);
      if (!total) selected = preview = null;
      let offset = 0;
      for (const item of entries) {
        const { label, num, button, arc } = item;
        const n = values?.[label];
        const pct = total ? (100 * n) / total : 0;
        item.share = pct;
        num.textContent = n ?? '—';
        button.setAttribute('aria-disabled', String(!total));
        button.tabIndex = total ? 0 : -1;
        item.detail.textContent = total
          ? ', ' + percent(pct) + ' of ' + total + ' ' + (total === 1 ? unit.slice(0, -1) : unit)
          : values
            ? ''
            : ' unavailable';
        arc.setAttribute(
          'stroke-dasharray',
          (pct === 100 ? 100 : Math.max(pct * 0.84, pct - 1.6)) + ' 100',
        );
        arc.setAttribute('stroke-dashoffset', -offset);
        offset += pct;
        item.end = offset;
      }
      highlight();
    };
  }
  const sessions = createDial('sessions', 'sessions', [
    ['playing', '#ffb454'],
    ['paused', '#9bceff'],
    ['buffering', '#d7adff'],
    ['other', '#768da7'],
  ]);
  const torrents = createDial('counts', 'torrents', [
    ['downloading', '#65e4ed'],
    ['seeding', '#9bbfff'],
    ['queued', '#c7acfa'],
    ['checking', '#ffd18d'],
    ['stopped', '#768da7'],
  ]);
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
      sessions(p);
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
      torrents(q);
      put(
        'totals',
        t
          ? 'Session · ' + compact(t.received, 'B') + ' down · ' + compact(t.sent, 'B') + ' up'
          : statesNow.transmission,
      );
    }
  }
  for (const id of ['memory-strip', 'swap-strip'])
    for (let i = 0; i < 36; i++) el(id).append(document.createElement('i'));
  function allocation(id, fraction) {
    Array.from(el(id).children).forEach((e, i) => {
      const fill = Math.min(1, Math.max(0, fraction * 36 - i));
      e.style.setProperty('--fill', fill * 100 + '%');
    });
  }
  function host() {
    const { cpu, memory, temperature, pressure, swap, uptime } = current;
    put('cpu', cpu ? percent(cpu.busy) : '—');
    put('cpu-note', cpu ? 'Busy' : statesNow.cpu);
    put('heat-note', cpu && temperature ? ' · ' + fixed(temperature.celsius) + ' °C' : '');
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
    const spark = el('trend').firstElementChild.getAttribute('d');
    const start = 140 - ((history.length - 1) * 140) / (maxSamples - 1);
    el('trend').lastElementChild.setAttribute('d', spark ? spark + 'L140 28H' + start + 'Z' : '');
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
    allocation('memory-strip', ram / 100);
    allocation('swap-strip', swap?.total ? swap.used / swap.total : 0);
    put('swap-used', !swap ? statesNow.swap : swap.total ? size(swap.used) + ' used' : 'No swap');
    put('swap-free', swap?.total ? size(swap.total - swap.used) + ' free' : '');
    for (const key of ['cpu', 'memory', 'io'])
      put('psi-' + key, pressure ? Number(pressure[key].toFixed(2)) + '%' : statesNow.pressure);
    if ('uptime' in labels)
      put(
        'uptime',
        uptime === null
          ? el('signal').textContent === 'Partial'
            ? 'Uptime unavailable'
            : ''
          : 'Up ' +
              (uptime >= 86400
                ? Math.floor(uptime / 86400) + 'd ' + Math.floor((uptime % 86400) / 3600) + 'h'
                : Math.floor(uptime / 3600) + 'h ' + Math.floor((uptime % 3600) / 60) + 'm'),
      );
    chart();
  }

  // Summaries use the same validated snapshot as the charts, including partial failures.
  function summaries() {
    const { cpu, memory, temperature, pressure, swap, network, plex, transmission } = current;
    const low = volumes.filter((k) => current[k]?.low);
    const seen = volumes.filter((k) => current[k]).length;
    const warning = el('low-disks');
    warning.hidden = !low.length;
    if (low.length) {
      warning.hash = '#/server/' + (low.length === 1 ? low[0] : 'storage');
      warning.querySelector('span').textContent =
        low.length === 1
          ? labels[low[0]] + ' · Low space · ' + size(current[low[0]].available) + ' free'
          : low.length + ' volumes low on space';
    }
    const system = cpu
      ? percent(cpu.busy) + ' CPU'
      : memory
        ? percent((100 * memory.used) / memory.total) + ' RAM'
        : temperature
          ? fixed(temperature.celsius) + ' °C'
          : pressure
            ? fixed(pressure.io) + '% I/O pressure'
            : swap
              ? size(swap.used) + ' swap'
              : null;
    const activity = plex?.playing
      ? plex.playing + ' playing'
      : plex?.buffering
        ? plex.buffering + ' buffering'
        : plex?.paused
          ? plex.paused + ' paused'
          : plex?.other
            ? plex.other + ' other'
            : transmission
              ? compact(transmission.down, 'B/s') + ' down'
              : plex
                ? 'No playback'
                : null;
    const readings = {
      'system-tab':
        system ??
        statesNow[
          ['cpu', 'memory', 'temperature', 'pressure', 'swap'].find((key) => key in labels)
        ],
      'network-tab': network ? bits(network.rx) + ' in' : statesNow.network,
      'storage-tab': low.length
        ? low.length + ' of ' + volumes.length + ' low'
        : seen === volumes.length
          ? seen + (seen === 1 ? ' volume' : ' volumes')
          : seen
            ? seen + ' of ' + volumes.length + ' current'
            : statesNow[volumes[0]],
      'apps-tab': activity ?? statesNow.plex ?? statesNow.transmission,
    };
    el('storage-tab').classList.toggle('warn', low.length > 0);
    for (const tab of tabs) {
      const reading = readings[tab.id] || '—';
      tab.querySelector('.subtitle').textContent = reading;
      tab.setAttribute('aria-description', reading);
    }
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
    const initial = !packet && !failed;
    put(
      'signal',
      initial
        ? 'Loading'
        : ready === total
          ? document.querySelector('.demo')
            ? 'Demo'
            : 'Live'
          : ready > 0
            ? 'Partial'
            : Object.values(states).includes('Stale')
              ? 'Stale'
              : 'No data',
    );
    el('signal').classList.toggle('partial', ready < total && !initial);
    put('source-state', ready + ' / ' + total + ' current');
    el('source-state').classList.toggle('partial', ready < total);
    capacity();
    host();
    applications();
    summaries();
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
      if (raw.length > 32768) throw Error();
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
  selectTab(tabs[0]);
  render();
  poll();
  setInterval(() => {
    if (!document.hidden) render();
  }, 2000);
  return { open };
})();
