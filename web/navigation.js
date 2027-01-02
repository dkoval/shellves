'use strict';
(() => {
  // A missing feature script must leave its ordinary HTML links usable.
  const apps = typeof shellvesDirectory === 'undefined' ? null : shellvesDirectory;
  const server = typeof shellvesServer === 'undefined' ? null : shellvesServer;
  if (!apps && !server) return;

  const el = (id) => document.getElementById(id);
  const primary = Array.from(el('primary').querySelectorAll('a'));
  const featured = document.querySelector('.featured');
  const quick = el('quick');
  const metrics = el('metrics');
  const jumps = Array.from(document.querySelectorAll('[data-jump]'));
  const title = document.title;
  let view;

  function pin() {
    const nav = el('primary');
    el('top').classList.toggle('pinned', scrollY > 0 && nav.getBoundingClientRect().top <= 1);
    el('directory')?.classList.toggle(
      'finding',
      view === 'apps' &&
        innerHeight > 540 &&
        el('directory').getBoundingClientRect().top <= nav.offsetHeight + 1,
    );
  }

  function show(restore, initial = false) {
    const [page, topic] = location.hash.slice(2).split('/');
    const previous = view;
    view = page === 'apps' && apps ? 'apps' : page === 'server' && server ? 'server' : 'home';
    const home = view === 'home';
    document.body.dataset.view = view;
    const active = primary.find((a) => a.dataset.go === view);
    for (const a of primary) {
      if (a === active) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    document.title = home ? title : title + ' · ' + (view === 'apps' ? 'Apps' : 'Server');
    apps?.show(view === 'apps');
    featured.hidden = !home;
    if (quick) quick.hidden = !home;
    // If Apps failed to load, leave the rest of the collection on Home.
    if (!apps && el('directory')) el('directory').hidden = !home;
    let target;
    if (server) {
      metrics.hidden = view === 'apps';
      metrics.querySelector('.widgets').hidden = !home;
      el('server').hidden = home;
      if (view === 'server') target = server.open(topic);
    }

    if (!initial) {
      const focus = restore?.offsetWidth ? restore : target || active;
      focus.focus({ preventScroll: true });
    }
    scrollTo(0, 0);
    if (target?.classList.contains('drive')) {
      if (target.getBoundingClientRect().bottom + 100 > innerHeight)
        target.scrollIntoView({ block: 'start', behavior: 'instant' });
    } else if (
      view === 'server' &&
      el('instrument').offsetWidth &&
      document.querySelector('.chart').getBoundingClientRect().bottom > innerHeight - 8
    ) {
      const offset = innerHeight < 480 ? el('instrument') : document.querySelector('.categories');
      const limit = innerHeight <= 480 ? 8 : el('primary').offsetHeight + 10;
      scrollTo(0, Math.max(0, offset.getBoundingClientRect().top - limit));
    }
    if (restore) restore.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    if (
      !initial &&
      previous !== view &&
      !document.body.classList.contains('still') &&
      matchMedia('(prefers-reduced-motion:no-preference)').matches
    ) {
      const incoming = home ? featured : view === 'apps' ? el('results') : el('server');
      incoming.animate?.(
        [
          { opacity: 0.68, translate: '0 3px' },
          { opacity: 1, translate: '0 0' },
        ],
        { duration: 160, easing: 'ease-out' },
      );
    }
    pin();
  }

  function go(hash, from) {
    if (location.hash !== hash) {
      history.replaceState({ ...history.state, back: from }, '');
      history.pushState({ from }, '', hash);
    }
    show();
  }
  for (const a of [...primary, el('low-disks')].filter(Boolean)) {
    a.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button !== 0)
        return;
      event.preventDefault();
      go(a.hash, a.id);
    });
  }
  for (const button of jumps) {
    const key = button.dataset.jump;
    button.addEventListener('click', () =>
      go('#/server/' + (key === 'processor' ? 'cpu' : key), key),
    );
  }
  // Fragment navigation stays local and works from a nested static folder.
  history.scrollRestoration = 'manual';
  window.addEventListener('popstate', () => {
    const from = history.state?.back;
    const restore =
      jumps.find((b) => b.dataset.jump === from) || (from === 'low-disks' ? el(from) : null);
    show(restore);
  });
  document.addEventListener('keydown', (e) => {
    if (e.isComposing || e.defaultPrevented) return;
    if (apps && (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (view !== 'apps') go('#/apps');
      apps.focus();
    } else if (
      e.key === 'Escape' &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      e.target.tagName !== 'SELECT'
    ) {
      if (view === 'home' || e.target === el('scrub')) return;
      e.preventDefault();
      if (view === 'apps' && apps.clear()) return;
      if (
        view === 'server' &&
        (history.state?.from === 'low-disks' ||
          jumps.some((b) => b.dataset.jump === history.state?.from))
      )
        history.back();
      else go('#/home');
    }
  });
  el('inspect').hidden = !server;
  el('browse').hidden = !apps;
  if (!server) document.querySelector('.state')?.remove();
  el('top').hidden = false;
  window.addEventListener('scroll', pin, { passive: true });
  window.addEventListener('resize', pin);
  show(null, true);
})();
