'use strict';
// A single set of native links serves both Home and Apps. Moving nodes preserves
// the original hrefs, WebGL canvases, accessible descriptions and live readings.
const shellvesDirectory = (() => {
  const el = (id) => document.getElementById(id);
  const put = (id, value) => {
    el(id).textContent = value;
  };
  const directory = el('directory'),
    results = el('results'),
    search = el('find'),
    groups = el('filters');
  const featured = document.querySelector('.featured'),
    quick = el('quick');
  const links = Array.from(document.querySelectorAll('.card'));
  const original = links.slice(0, 4);
  const normalized = (s) =>
    s
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  const names = links.map((card) => card.querySelector('a').getAttribute('aria-label'));
  const terms = links.map((card, i) =>
    normalized([names[i], card.dataset.description, card.dataset.group].join(' ')),
  );
  let active = false,
    filter = '';
  const makeElement = (tag, cls, label) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    node.textContent = label;
    return node;
  };
  const paged = directory.dataset.layout === 'pages',
    paging = el('page-controls'),
    pages = el('pages');
  const phone = matchMedia('(max-width:41rem)'),
    tablet = matchMedia('(max-width:60rem)');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const capacityForWidth = () =>
    !paged ? links.length : phone.matches ? 6 : tablet.matches ? 8 : 12;
  let pageSize = capacityForWidth(),
    pageIndex = 0,
    matching = [],
    slideAnimation;
  const totalPages = () => Math.ceil(matching.length / pageSize);
  const linksOnPage = () => matching.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize);
  const pageButtons = Array.from({ length: Math.ceil(links.length / 6) }, (_, i) => {
    const b = makeElement('button', null, String(i + 1));
    b.type = 'button';
    b.setAttribute('aria-controls', 'results');
    b.setAttribute('aria-label', 'App page ' + (i + 1));
    b.addEventListener('click', () => changePage(i));
    if (i > 0) {
      const gap = makeElement('span', 'page-gap', '…');
      gap.setAttribute('aria-hidden', 'true');
      gap.hidden = true;
      pages.append(gap);
    }
    pages.append(b);
    return b;
  });
  function pageControls() {
    const total = totalPages(),
      large = total > 7;
    // Keep a middle group of three, with the first and last always available.
    const center = Math.min(total - 3, Math.max(2, pageIndex));
    let previous = -1;
    pageButtons.forEach((b, i) => {
      b.hidden = i >= total || (large && i !== 0 && i !== total - 1 && Math.abs(center - i) > 1);
      if (i) b.previousElementSibling.hidden = b.hidden || i - previous <= 1;
      if (!b.hidden) previous = i;
      if (pageIndex === i) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    el('prev').setAttribute('aria-disabled', String(pageIndex === 0));
    el('next').setAttribute('aria-disabled', String(pageIndex >= total - 1));
    paging.classList.toggle('many', large);
    paging.hidden = total <= 1;
  }
  function pageContent() {
    const shown = linksOnPage();
    for (const a of links) a.hidden = !shown.includes(a);
    const total = totalPages(),
      amount = matching.length;

    results.classList.toggle('multiple', total > 1);
    results.setAttribute(
      'aria-label',
      total > 1 ? 'App shortcuts, page ' + (pageIndex + 1) + ' of ' + total : 'App shortcuts',
    );
    const start = pageIndex * pageSize + 1;
    put(
      'matches',
      total > 1
        ? 'Page ' +
            (pageIndex + 1) +
            ' of ' +
            total +
            ', apps ' +
            start +
            ' to ' +
            (start + shown.length - 1) +
            ' of ' +
            amount
        : amount === 1
          ? '1 app'
          : amount + ' apps',
    );
    pageControls();
  }
  function changeSet(set) {
    matching = set;
    pageSize = capacityForWidth();
    pageIndex = 0;
    pageContent();
  }
  function reflowPages() {
    const newSize = capacityForWidth();
    if (!active || newSize === pageSize) return;
    const node = document.activeElement,
      wasButton = pages.contains(node),
      wasPager = paging.contains(node);
    const held = matching.findIndex((a) => a.contains(node));
    // Preserve the tile under focus. If none has focus, retain the first tile in view.
    const start = held >= 0 ? held : pageIndex * pageSize;
    pageSize = newSize;
    pageIndex = Math.floor(start / newSize);
    pageContent();
    if (wasPager && paging.hidden) search.focus({ preventScroll: true });
    else if (wasButton && node.hidden) pageButtons[pageIndex]?.focus({ preventScroll: true });
  }
  for (const query of [phone, tablet]) query.addEventListener('change', reflowPages);
  const reduced = () => still.matches || document.body.classList.contains('still');
  function moveGrid(offset) {
    slideAnimation?.cancel();
    if (!offset || reduced() || !results.animate) return;
    slideAnimation = results.animate(
      [
        { translate: offset + 'px 0', opacity: 0.64 },
        { translate: '0px 0', opacity: 1 },
      ],
      { duration: 185, easing: 'cubic-bezier(.16,.76,.14,1)' },
    );
  }
  function changePage(next, focusIndex) {
    if (next === pageIndex || next < 0 || next >= totalPages()) return;
    const old = pageIndex,
      focus = document.activeElement;
    const hadSlot = pages.contains(focus),
      hadLink = results.contains(focus);
    pageIndex = next;
    pageContent();
    moveGrid(Math.sign(next - old) * Math.min(50, results.clientWidth * 0.11));
    if (hadSlot) {
      pageButtons[pageIndex].focus({ preventScroll: true });
    }
    if (hadLink || focusIndex !== undefined) {
      const onPage = linksOnPage();
      const link = onPage[Math.min(focusIndex ?? 0, onPage.length - 1)]?.querySelector('a');
      link?.focus({ preventScroll: true });
      link?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
    const navTop = el('tools').getBoundingClientRect().bottom;
    if (results.getBoundingClientRect().top < navTop - 5 && focusIndex === undefined && !hadLink) {
      el('directory').scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }
  el('prev').addEventListener('click', () => changePage(pageIndex - 1));
  el('next').addEventListener('click', () => changePage(pageIndex + 1));
  el('directory').addEventListener('keydown', (e) => {
    if (
      e.isComposing ||
      e.metaKey ||
      e.altKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.defaultPrevented ||
      e.target === search
    )
      return;
    const tile = matching.findIndex((a) => a.contains(e.target));
    const atPaging = paging.contains(e.target);
    if (tile < 0 && !atPaging) return;
    if (totalPages() > 1) {
      const turns = { PageDown: pageIndex + 1, PageUp: pageIndex - 1 };
      if (atPaging)
        Object.assign(turns, {
          ArrowRight: pageIndex + 1,
          ArrowLeft: pageIndex - 1,
          Home: 0,
          End: totalPages() - 1,
        });
      if (Object.hasOwn(turns, e.key)) {
        e.preventDefault();
        changePage(turns[e.key], tile < 0 ? undefined : tile % pageSize);
        return;
      }
    }
    if (tile < 0) return;
    const cols = phone.matches && !paged ? 1 : tablet.matches ? 2 : 3;
    const directions = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: -cols, ArrowDown: cols };
    if (!Object.hasOwn(directions, e.key)) return;
    e.preventDefault();
    const target = tile + directions[e.key];
    if (target < 0) {
      if (e.key === 'ArrowUp') search.focus();
      return;
    }
    if (target >= matching.length) return;
    if (Math.floor(target / pageSize) !== pageIndex)
      changePage(Math.floor(target / pageSize), target % pageSize);
    else matching[target].querySelector('a').focus();
  });
  let gesture = null,
    ignoreTouchClick = 0;
  const settle = () => {
    gesture = null;
    results.style.removeProperty('translate');
  };
  results.addEventListener('pointerdown', (e) => {
    ignoreTouchClick = 0;
    if (
      e.pointerType !== 'touch' ||
      !e.isPrimary ||
      totalPages() <= 1 ||
      e.clientX < 22 ||
      e.clientX > innerWidth - 22
    ) {
      settle();
      return;
    }
    gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, horizontal: false };
  });
  results.addEventListener('pointermove', (e) => {
    if (!gesture || gesture.id !== e.pointerId) return;
    const dx = e.clientX - gesture.x,
      dy = e.clientY - gesture.y;
    if (!gesture.horizontal) {
      if (Math.abs(dy) > 9 && Math.abs(dy) > Math.abs(dx)) {
        settle();
        return;
      }
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.45) return;
      gesture.horizontal = true;
    }
    const atEnd = dx > 0 ? pageIndex === 0 : pageIndex === totalPages() - 1;
    if (!reduced())
      results.style.translate =
        Math.sign(dx) * Math.min(Math.abs(dx) * (atEnd ? 0.12 : 0.38), 44) + 'px 0';
  });
  results.addEventListener('pointercancel', settle);
  results.addEventListener('pointerup', (e) => {
    if (!gesture || gesture.id !== e.pointerId) return;
    const dx = e.clientX - gesture.x,
      dy = e.clientY - gesture.y;
    const swipe =
      Math.abs(dx) > Math.max(43, Math.min(84, results.clientWidth * 0.15)) &&
      Math.abs(dx) > 1.5 * Math.abs(dy);
    if (swipe || gesture.horizontal) ignoreTouchClick = performance.now() + 430;
    settle();
    if (swipe) changePage(pageIndex + (dx < 0 ? 1 : -1));
  });
  results.addEventListener(
    'click',
    (e) => {
      if (e.detail && performance.now() < ignoreTouchClick) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );

  // Never send searches to the server or search mutable measurement text.
  function filterApps() {
    const words = normalized(search.value).split(/\s+/);
    const matches = [],
      elsewhere = [];
    for (const [i, card] of links.entries()) {
      if (!words.every((w) => terms[i].includes(w))) continue;
      if (filter && card.dataset.group !== filter) elsewhere.push(i);
      else matches.push(card);
    }
    const select = groups.querySelector('select');
    if (select) select.value = filter;
    else
      for (const b of groups.children) b.setAttribute('aria-pressed', String(b.value === filter));
    if (active && directory.getBoundingClientRect().top < el('primary').offsetHeight)
      directory.scrollIntoView({ block: 'start', behavior: 'instant' });
    changeSet(matches);
    results.hidden = !matches.length;
    el('empty').hidden = !!matches.length;
    el('hint').hidden = !!search.value;
    el('clear').hidden = !search.value;
    if (matches.length) return;
    const recover = !!elsewhere.length;
    el('empty').querySelector('h2').textContent = recover
      ? 'No matches in ' + filter
      : 'No matching apps';
    const i = elsewhere[0];
    const advice =
      elsewhere.length === 1
        ? names[i] +
          ' is ' +
          (links[i].dataset.group ? 'in ' + links[i].dataset.group : 'ungrouped') +
          '.'
        : elsewhere.length + ' apps match in other groups.';
    put('suggest', recover ? advice : 'Try a different app name or description.');
    const resetButton = el('reset');
    resetButton.dataset.recover = String(recover);
    resetButton.textContent = recover
      ? elsewhere.length === 1
        ? 'Show match'
        : 'Show all matches'
      : 'Show all apps';
    if (recover) put('matches', 'No matches in ' + filter + '. ' + advice);
  }
  function changeGroup(value) {
    filter = value;
    filterApps();
  }
  function initGroups() {
    const labels = [...new Set(links.map((card) => card.dataset.group))];
    if (labels.length < 2) {
      groups.hidden = true;
      return;
    }
    const options = ['', ...labels.filter(Boolean)];
    const all = options.includes('All') ? 'All apps' : 'All';
    // Avoid wrapping a long group bar over the results, especially at text zoom.
    if (
      options.length > 5 ||
      options.some((label) => label.length > 9) ||
      options.join('').length > 23
    ) {
      const select = document.createElement('select');
      select.setAttribute('aria-label', 'Filter by group');
      select.addEventListener('change', () => changeGroup(select.value));
      for (const label of options) select.add(new Option(label || 'All groups', label));
      groups.append(select);
      return;
    }
    for (const label of options) {
      const button = makeElement('button', null, label || all);
      button.type = 'button';
      button.value = label;
      button.addEventListener('click', () => changeGroup(label));
      groups.append(button);
    }
  }
  function reset() {
    search.value = '';
    changeGroup('');
    search.focus();
  }
  search.addEventListener('input', filterApps);
  el('clear').addEventListener('click', () => {
    search.value = '';
    filterApps();
    search.focus();
  });
  el('reset').addEventListener('click', () => {
    if (el('reset').dataset.recover === 'true') {
      changeGroup('');
      search.focus();
    } else reset();
  });
  search.addEventListener('keydown', (e) => {
    if (e.isComposing || !matching.length || !['ArrowDown', 'Enter'].includes(e.key)) return;
    e.preventDefault();
    const first = linksOnPage()[0].querySelector('a');
    if (e.key === 'Enter' && matching.length === 1) first.click();
    else first.focus();
  });

  function show(on) {
    directory.hidden = !on;
    if (active === on) return;
    active = on;
    if (on) {
      results.prepend(...original);
      for (const card of original) card.classList.add('shortcut');
      el('tools').hidden = false;
      if (!matching.length && !search.value && !filter) filterApps();
      else {
        reflowPages();
        pageContent();
      }
    } else {
      featured.append(...original.slice(0, 2));
      quick.append(...original.slice(2));
      for (const [i, card] of original.entries()) {
        card.classList.toggle('shortcut', i >= 2);
        card.hidden = false;
      }
    }
  }

  initGroups();
  put('hint', navigator.platform.includes('Mac') ? '⌘ K' : 'Ctrl K');
  return {
    show,
    focus() {
      search.focus();
      search.select();
    },
    clear() {
      if (!search.value && !filter) return false;
      reset();
      return true;
    },
  };
})();
