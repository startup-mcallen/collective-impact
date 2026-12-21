(() => {
  const API = '/collectiveimpact/api/clients';
  const API_SESSION = '/collectiveimpact/api/session';
  const REFRESH_MS = 60 * 1000;
  const DEMO = window.CI_DEMO === true || new URLSearchParams(location.search).has('demo');
  const app = document.getElementById('app');
  const drawer = document.getElementById('drawer');
  const scrim = document.getElementById('scrim');
  let pin = '';
  let timer = null;
  let lastData = null;
  let selected = null;
  const months = new Set();
  let view = (() => { try { return sessionStorage.getItem('ci_view') || 'people'; } catch (_) { return 'people'; } })();
  let animate = true;
  let query = '';
  let activeOnly = false;
  let refreshError = false;
  let ownerView = null;
  const PREVIEW = 5;

  const T = {
    es: {
      gateTitle: 'Acceso del equipo', gateText: 'Escribe el PIN para ver el dashboard.', enter: 'Entrar',
      badPin: 'PIN incorrecto', loadErr: 'No se pudo cargar la información', tooMany: 'Demasiados intentos. Espera un minuto.', expired: 'Tu sesión terminó. Vuelve a escribir el PIN.', loading: 'Cargando…',
      search: 'Buscar por nombre, negocio o industria', clearSearch: 'Limpiar búsqueda', results: (n) => n + (n === 1 ? ' resultado' : ' resultados'),
      staleWarn: (h) => 'No se pudo actualizar. Estás viendo los datos de las ' + h + '.', retry: 'Reintentar', openSheet: 'Abrir Sheet', monthsHint: 'elige uno o varios',
      onlyActive: 'Solo activos', showAll: 'Ver todos', overdue: 'Vencidos', nextUp: 'Próximos',
      brand: 'Collective Impact', brandSub: 'McAllen · Amy y Jorge',
      monthsTitle: 'Meses', all: 'Todos', viewsTitle: 'Secciones', vPeople: 'Emprendedores', vPrograms: 'Programas', vUpcoming: 'Seguimientos',
      live: 'Live', updated: 'Actualizado', demo: 'Datos de ejemplo',
      title: 'Los emprendedores que <em>estamos ayudando</em>',
      subAll: 'Todo el historial', lead: '',
      clearMonths: 'Ver todos los meses', toPrograms: 'Ver programas',
      sEntre: 'Emprendedores', sActive: 'Activos', sWeek: 'Seguimientos esta semana', sLate: 'Seguimientos vencidos', sSessions: 'Sesiones en estos meses',
      upcoming: 'Próximos seguimientos', upHint: 'Da clic para ver el detalle.', upEmpty: 'No hay seguimientos agendados.',
      explore: (n) => 'Explorar sesiones de ' + n, back: 'Volver a todos', ownerTitle: (n) => 'Emprendedores de ' + n, showing: (a, b) => 'Mostrando ' + a + ' de ' + b,
      team: 'Por persona', teamHint: 'Da clic en un emprendedor para ver su resumen.',
      active: (n) => n + (n === 1 ? ' activo' : ' activos'), total: (n) => n + ' en total',
      empty: 'Sin emprendedores en este periodo', noNext: 'Sin próximo paso', late: 'Vencido',
      programs: 'Programas', programsSub: 'Se cuentan aparte: totales por programa, no por persona.', programsNone: 'Sin datos de programas en estos meses.',
      events: 'Eventos', cohorts: 'Cohortes', founders: 'Emprendedores', attendees: 'Asistentes', periods: (n) => n + (n === 1 ? ' periodo' : ' periodos'), pending: 'Pendiente de llenar',
      close: 'Cerrar', fIndustry: 'Industria', fNaics: 'Código NAICS (recomendado)', fProgram: 'Programa', fStage: 'Etapa', fStatus: 'Estatus',
      fFirst: 'Primera interacción', fLast: 'Último contacto', fNext: 'Próximo seguimiento', fStep: 'Próximo paso',
      fAbout: 'Sobre la empresa', noAbout: 'Todavía no hay información de la empresa.', fSummary: 'Lo que hemos trabajado', noSummary: 'Todavía no hay resumen.',
      pendingNaics: 'Pendiente', lookup: 'Buscar en census.gov',
      logout: 'Cerrar sesión', foot: 'Se actualiza solo cada minuto desde el Google Sheet del equipo.', locale: 'es-MX',
    },
    en: {
      gateTitle: 'Team access', gateText: 'Enter the PIN to see the dashboard.', enter: 'Enter',
      badPin: 'Wrong PIN', loadErr: 'Could not load the data', tooMany: 'Too many attempts. Wait a minute.', expired: 'Your session ended. Enter the PIN again.', loading: 'Loading…',
      search: 'Search by name, business or industry', clearSearch: 'Clear search', results: (n) => n + (n === 1 ? ' result' : ' results'),
      staleWarn: (h) => 'Could not refresh. You are seeing data from ' + h + '.', retry: 'Retry', openSheet: 'Open Sheet', monthsHint: 'pick one or more',
      onlyActive: 'Active only', showAll: 'See all', overdue: 'Overdue', nextUp: 'Upcoming',
      brand: 'Collective Impact', brandSub: 'McAllen · Amy & Jorge',
      monthsTitle: 'Months', all: 'All', viewsTitle: 'Sections', vPeople: 'Entrepreneurs', vPrograms: 'Programs', vUpcoming: 'Follow-ups',
      live: 'Live', updated: 'Updated', demo: 'Sample data',
      title: 'The entrepreneurs <em>we are helping</em>',
      subAll: 'Full history', lead: '',
      clearMonths: 'See all months', toPrograms: 'See programs',
      sEntre: 'Entrepreneurs', sActive: 'Active', sWeek: 'Follow-ups this week', sLate: 'Overdue follow-ups', sSessions: 'Sessions in these months',
      upcoming: 'Upcoming follow-ups', upHint: 'Click to see the details.', upEmpty: 'No follow-ups scheduled.',
      explore: (n) => 'Explore ' + n + (/s$/i.test(n) ? "'" : "'s") + ' sessions', back: 'Back to everyone', ownerTitle: (n) => n + (/s$/i.test(n) ? "'" : "'s") + ' entrepreneurs', showing: (a, b) => 'Showing ' + a + ' of ' + b,
      team: 'By person', teamHint: 'Click an entrepreneur to see their summary.',
      active: (n) => n + ' active', total: (n) => n + ' total',
      empty: 'No entrepreneurs in this period', noNext: 'No next step', late: 'Overdue',
      programs: 'Programs', programsSub: 'Counted separately: totals per program, not per person.', programsNone: 'No program data in these months.',
      events: 'Events', cohorts: 'Cohorts', founders: 'Entrepreneurs', attendees: 'Attendees', periods: (n) => n + (n === 1 ? ' period' : ' periods'), pending: 'Not filled in yet',
      close: 'Close', fIndustry: 'Industry', fNaics: 'NAICS code (recommended)', fProgram: 'Program', fStage: 'Stage', fStatus: 'Status',
      fFirst: 'First interaction', fLast: 'Last contact', fNext: 'Next follow-up', fStep: 'Next step',
      fAbout: 'About the company', noAbout: 'No company information yet.', fSummary: 'What we have worked on', noSummary: 'No summary yet.',
      pendingNaics: 'Pending', lookup: 'Look up on census.gov',
      logout: 'Log out', foot: 'Updates every minute from the team Google Sheet.', locale: 'en-US',
    },
  };
  let lang = (() => { try { return localStorage.getItem('ci_lang') || 'es'; } catch (_) { return 'es'; } })();
  const t = () => T[lang] || T.es;
  document.documentElement.lang = lang;

  const VAL_EN = {
    'activo': 'Active', 'activa': 'Active', 'por confirmar': 'To confirm', 'walk-in': 'Walk-in', 'graduado': 'Graduated', 'graduada': 'Graduated',
    'cerrado': 'Closed', 'en pausa': 'Paused', 'sesion agendada': 'Session scheduled', 'restaurante': 'Restaurant',
    'distribucion de frutas y verduras': 'Fresh produce distribution', 'app': 'App', 'consulta de patente': 'Patent consultation',
    'idea': 'Idea', 'validacion': 'Validation', 'lanzamiento': 'Launch', 'crecimiento': 'Growth', 'servicios': 'Services', 'comida': 'Food',
  };
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const tr = (v) => (!v || lang !== 'en') ? (v || '') : (VAL_EN[norm(v)] || v);
  const loc = (es, en) => (lang === 'en' && en ? en : (es || en || ''));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Only a signed, expiring session token is kept in the tab, never the PIN.
  const store = {
    get() { try { return sessionStorage.getItem('ci_token') || ''; } catch (_) { return ''; } },
    set(v) { try { sessionStorage.setItem('ci_token', v); sessionStorage.removeItem('ci_pin'); } catch (_) {} },
    clear() { try { sessionStorage.removeItem('ci_token'); sessionStorage.removeItem('ci_pin'); } catch (_) {} },
  };
  let token = '';

  function parseDate(s) {
    if (!s) return null;
    let m = String(s).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = String(s).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (m) return new Date(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2]);
    return null;
  }
  const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const fmt = (d) => d.toLocaleDateString(t().locale, { day: 'numeric', month: 'short' });
  const fmtY = (d) => d.toLocaleDateString(t().locale, { day: 'numeric', month: 'short', year: 'numeric' });
  const mKey = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const mLabel = (k) => { const [y, m] = k.split('-'); const s = new Date(+y, +m - 1, 1).toLocaleDateString(t().locale, { month: 'long' }); return s.charAt(0).toUpperCase() + s.slice(1) + ' ' + y; };
  const isDone = (c) => /gradu|cerrad|inactiv|closed|done|alumni|walk/.test(norm(c.status));
  // Active = not closed and not waiting for confirmation (Por confirmar / En pausa do not count).
  const isActive = (c) => !isDone(c) && !/confirm|pausa|paused/.test(norm(c.status));
  const matches = (c) => !query || norm([c.entrepreneur, c.business, c.industry, c.program, c.owner, c.about, c.aboutEn].join(' ')).includes(norm(query));
  const keyOf = (c) => [c.owner, c.entrepreneur, c.business, c.lastContact, c.followUp].join('|');

  // All activity dates of a client: session dates + first/last contact + follow-up.
  const datesOf = (c) => {
    const raw = String(c.sessions || '').split(/[;,\n]/).concat([c.firstContact, c.lastContact, c.followUp]);
    const out = new Map();
    raw.forEach((s) => { const d = parseDate(s); if (d) out.set(d.getTime(), d); });
    return [...out.values()].sort((a, b) => a - b);
  };
  const inMonths = (c) => !months.size || datesOf(c).some((d) => months.has(mKey(d)));
  const sessionsIn = (c) => datesOf(c).filter((d) => !months.size || months.has(mKey(d))).length;

  const icons = {
    cal: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    all: '<svg viewBox="0 0 24 24"><path d="M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/></svg>',
    arrow: '<svg viewBox="0 0 24 24"><path d="M7 17 17 7M8 7h9v9"/></svg>',
    out: '<svg viewBox="0 0 24 24"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4"/></svg>',
    people: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a5.5 5.5 0 0 1 3.5 6"/></svg>',
    programs: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  };

  const switcher = () => `<div class="lang" role="group" aria-label="Language">
      <button type="button" data-lang="en" class="${lang === 'en' ? 'on' : ''}">EN</button><span>|</span><button type="button" data-lang="es" class="${lang === 'es' ? 'on' : ''}">ES</button></div>`;
  function bindSwitch(rerender) {
    app.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', (e) => {
      e.preventDefault();
      lang = b.dataset.lang;
      try { localStorage.setItem('ci_lang', lang); } catch (_) {}
      document.documentElement.lang = lang;
      rerender();
    }));
  }

  // ---------- PIN gate ----------
  function showGate(msg = '') {
    clearInterval(timer); timer = null;
    closeDrawer();
    app.innerHTML = `
      <div class="gate"><form class="gate-box" id="gate" autocomplete="off">
        ${switcher()}
        <div class="logo center">CI</div>
        <h1>${t().gateTitle}</h1>
        <p>${t().gateText}</p>
        <input id="pin" name="ci-access-code" type="text" inputmode="numeric" autocomplete="one-time-code" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore maxlength="12" aria-label="PIN" autofocus>
        <button class="btn primary" id="go" type="submit">${t().enter}</button>
        <div class="err">${esc(msg)}</div>
      </form></div>`;
    bindSwitch(() => showGate(msg));
    document.getElementById('gate').addEventListener('submit', async (e) => {
      e.preventDefault();
      const go = document.getElementById('go');
      go.disabled = true; go.textContent = t().loading;
      pin = document.getElementById('pin').value.trim();
      await login();
    });
  }

  // ---------- Data ----------
  async function load(fromGate = false) {
    if (DEMO) {
      const data = window.CI_DEMO_DATA || await fetch('demo.json').then((r) => r.json());
      render(data); return;
    }
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token } });
      if (res.status === 401) { store.clear(); token = ''; showGate(fromGate ? '' : t().expired); return; }
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.status);
      refreshError = false;
      render(await res.json());
      if (!timer) timer = setInterval(() => load(), REFRESH_MS);
    } catch (err) {
      if (fromGate || !lastData) { showGate(t().loadErr + ' (' + err.message + ')'); return; }
      refreshError = true; render(lastData);
    }
  }

  async function login() {
    try {
      const res = await fetch(API_SESSION, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }) });
      pin = '';
      if (res.status === 429) { showGate(t().tooMany); return; }
      if (res.status === 401) { showGate(t().badPin); return; }
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.status);
      token = (await res.json()).token;
      store.set(token);
      await load(true);
    } catch (err) {
      showGate(t().loadErr + ' (' + err.message + ')');
    }
  }

  // ---------- Pieces ----------
  function card(c) {
    const d = parseDate(c.followUp);
    const late = d && d < today() && !isDone(c);
    const meta = [tr(c.industry), tr(c.program), tr(c.status)].filter(Boolean).map(esc).join(' · ');
    return `
      <article class="card reveal ${isDone(c) ? 'done' : ''} ${selected === keyOf(c) ? 'sel' : ''}" data-key="${esc(keyOf(c))}" tabindex="0" role="button">
        <div class="card-top">
          <div>
            <p class="biz">${esc(c.business || c.entrepreneur)}</p>
            ${c.business && c.entrepreneur ? `<p class="who">${esc(c.entrepreneur)}</p>` : ''}
          </div>
          ${c.stage ? `<span class="pill">${esc(tr(c.stage))}</span>` : ''}
        </div>
        ${meta ? `<div class="meta">${meta}</div>` : ''}
        ${c.nextStep || d ? `<div class="next">
            <p>${c.nextStep ? esc(tr(c.nextStep)) : `<span class="muted">${t().noNext}</span>`}</p>
            ${d ? `<span class="date ${late ? 'late' : ''}">${late ? t().late + ' · ' : ''}${fmt(d)}</span>` : ''}
          </div>` : ''}
      </article>`;
  }

  function programsHtml(list) {
    if (!list.length) return '';
    const ES_M = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const EN_M = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    const periodMonth = (p) => {
      const s = norm(p.period); const y = (s.match(/(20\d\d)/) || [])[1]; if (!y) return null;
      for (let i = 0; i < 12; i++) if (s.includes(ES_M[i]) || s.includes(EN_M[i])) return y + '-' + String(i + 1).padStart(2, '0');
      return null;
    };
    const rows = months.size ? list.filter((p) => months.has(periodMonth(p))) : list;
    const head = `<div class="panel-head"><div><h2>${t().programs}</h2><small>${t().programsSub}</small></div></div>`;
    if (!rows.length) return `<section class="panel" id="programs">${head}<div class="empty">${t().programsNone}</div></section>`;
    const groups = []; const byName = new Map();
    rows.forEach((p) => { const k = norm(p.program); if (!byName.has(k)) { const g = { name: p.program, rows: [] }; byName.set(k, g); groups.push(g); } byName.get(k).rows.push(p); });
    const sum = (rs, f) => { const v = rs.map((r) => r[f]).filter((n) => n !== null && n !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
    const cell = (n, label) => `<div class="pm"><b>${n === null ? '—' : n.toLocaleString(t().locale)}</b><span>${label}</span></div>`;
    const cards = groups.map((g) => {
      const isCohort = /innovation|itx/.test(norm(g.name));
      const ev = sum(g.rows, 'events'), fo = sum(g.rows, 'founders'), at = sum(g.rows, 'attendees');
      return `<article class="prog reveal">
          <div class="prog-top"><h3>${esc(g.name)}</h3><span class="pill">${t().periods(g.rows.length)}</span></div>
          <div class="pms">${cell(ev, isCohort ? t().cohorts : t().events)}${cell(fo, t().founders)}${at !== null || !isCohort ? cell(at, t().attendees) : ''}</div>
          ${fo === null && at === null ? `<p class="prog-note">${t().pending}</p>` : ''}
        </article>`;
    }).join('');
    return `<section class="panel" id="programs">${head}<div class="prog-grid">${cards}</div></section>`;
  }

  function detailRow(label, value) {
    return `<div class="drow"><dt>${label}</dt><dd>${value || '<span class="muted">—</span>'}</dd></div>`;
  }

  function openDrawer(c) {
    const d0 = parseDate(c.firstContact), d1 = parseDate(c.lastContact), d2 = parseDate(c.followUp);
    const naics = c.naics
      ? `<a href="https://www.census.gov/naics/?input=${encodeURIComponent(c.naics)}&year=2022&details=${encodeURIComponent(c.naics)}" target="_blank" rel="noopener">${esc(c.naics)}</a>`
      : `<span class="muted">${t().pendingNaics}</span> · <a href="https://www.census.gov/naics/" target="_blank" rel="noopener">${t().lookup}</a>`;
    const about = loc(c.about, c.aboutEn), summary = loc(c.summary, c.summaryEn);
    drawer.innerHTML = `
      <div class="d-head"><div><p class="eyebrow">${esc(c.owner)}</p><h2>${esc(c.business || c.entrepreneur)}</h2>${c.business && c.entrepreneur ? `<p class="who">${esc(c.entrepreneur)}</p>` : ''}</div>
        <button type="button" class="x" id="close" aria-label="${t().close}">×</button></div>
      <dl class="dl">
        ${detailRow(t().fIndustry, esc(tr(c.industry)))}
        ${detailRow(t().fNaics, naics)}
        ${detailRow(t().fProgram, esc(tr(c.program)))}
        ${detailRow(t().fStage, esc(tr(c.stage)))}
        ${detailRow(t().fStatus, esc(tr(c.status)))}
        ${detailRow(t().fFirst, d0 ? fmtY(d0) : '')}
        ${detailRow(t().fLast, d1 ? fmtY(d1) : '')}
        ${detailRow(t().fNext, d2 ? fmtY(d2) : '')}
        ${detailRow(t().fStep, esc(tr(c.nextStep)))}
      </dl>
      <div class="sum"><h3>${t().fAbout}</h3><p>${about ? esc(about) : `<span class="muted">${t().noAbout}</span>`}</p></div>
      <div class="sum"><h3>${t().fSummary}</h3><p>${summary ? esc(summary) : `<span class="muted">${t().noSummary}</span>`}</p></div>`;
    drawer.classList.add('open'); scrim.classList.add('open'); drawer.setAttribute('aria-hidden', 'false');
    drawer.setAttribute('role', 'dialog'); drawer.setAttribute('aria-modal', 'true'); drawer.setAttribute('aria-label', c.business || c.entrepreneur || '');
    const closeBtn = document.getElementById('close');
    closeBtn.addEventListener('click', dismiss);
    setTimeout(() => closeBtn.focus(), 60);
  }
  function closeDrawer() { drawer.classList.remove('open'); scrim.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true'); }
  // Close and send keyboard focus back to the card that opened the panel.
  function dismiss() {
    const k = selected; selected = null; closeDrawer();
    if (lastData) render(lastData);
    if (k) { const el = [...app.querySelectorAll('[data-key]')].find((x) => x.dataset.key === k); if (el) el.focus(); }
  }
  scrim.addEventListener('click', dismiss);
  document.addEventListener('keydown', (e) => {
    if (!drawer.classList.contains('open')) return;
    if (e.key === 'Escape') { e.preventDefault(); dismiss(); return; }
    if (e.key === 'Tab') {
      const f = [...drawer.querySelectorAll('a[href], button')];
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (!drawer.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    }
  });

  // Fade-up when elements enter the screen; only on first render, view or month changes (not on the 60s refresh).
  let io = null;
  function reveal() {
    const els = app.querySelectorAll('.reveal');
    if (!animate || !('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return; }
    if (io) io.disconnect();
    let i = 0;
    io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        const el = en.target; el.style.transitionDelay = Math.min(i++ * 35, 280) + 'ms';
        el.classList.add('in'); io.unobserve(el);
        setTimeout(() => { el.style.transitionDelay = ''; }, 900);
      });
      i = 0;
    }, { rootMargin: '0px 0px -40px 0px' });
    els.forEach((e) => io.observe(e));
  }

  // ---------- Render ----------
  function render(data) {
    lastData = data;
    const owners = data.owners && data.owners.length ? data.owners : ['Amy', 'Jorge'];
    const all = data.clients || [];

    // Months that have activity, newest first, with how many entrepreneurs each.
    const counts = new Map();
    all.forEach((c) => { new Set(datesOf(c).map(mKey)).forEach((k) => counts.set(k, (counts.get(k) || 0) + 1)); });
    const monthKeys = [...counts.keys()].sort().reverse();
    [...months].forEach((k) => { if (!counts.has(k)) months.delete(k); });

    const clients = all.filter(inMonths).filter(matches).filter((c) => !activeOnly || isActive(c));
    const t0 = today(); const in7 = new Date(t0); in7.setDate(t0.getDate() + 7);
    const active = clients.filter(isActive);
    const open = clients.filter((c) => !isDone(c));
    const dueWeek = open.filter((c) => { const d = parseDate(c.followUp); return d && d >= t0 && d <= in7; }).length;
    const lateList = open.filter((c) => { const d = parseDate(c.followUp); return d && d < t0; }).sort((a, b) => parseDate(a.followUp) - parseDate(b.followUp));
    const late = lateList.length;
    const sessionsCount = clients.reduce((a, c) => a + sessionsIn(c), 0);

    const sortKey = (c) => { if (isDone(c)) return 9e15; const d = parseDate(c.followUp); return d ? d.getTime() : 8e15 - (parseDate(c.lastContact) || new Date(0)).getTime() / 1e3; };
    const cols = owners.map((o) => {
      const mine = clients.filter((c) => norm(c.owner) === norm(o)).sort((a, b) => sortKey(a) - sortKey(b));
      const act = mine.filter(isActive).length;
      return `<section>
          <div class="col-head"><div class="avatar">${esc(o[0] || '?')}</div>
            <div><h3>${esc(o)}</h3><small>${t().active(act)} · ${t().total(mine.length)}</small></div></div>
          <div class="list">${mine.length ? mine.slice(0, PREVIEW).map(card).join('') : `<div class="empty">${t().empty}</div>`}</div>
          ${mine.length > PREVIEW ? `<div class="more"><small>${t().showing(PREVIEW, mine.length)}</small>
            <button type="button" class="btn primary" data-owner="${esc(o)}">${t().explore(esc(o))} ${icons.arrow}</button></div>` : ''}
        </section>`;
    }).join('');

    const up = clients.filter((x) => { const d = parseDate(x.followUp); return d && d >= t0 && !isDone(x); })
      .sort((a, b) => parseDate(a.followUp) - parseDate(b.followUp));
    const upItem = (x, isLate) => `<button type="button" class="up reveal ${isLate ? 'late' : ''}" data-key="${esc(keyOf(x))}">
        <span class="up-date">${fmt(parseDate(x.followUp))}</span>
        <span class="up-name">${esc(x.business || x.entrepreneur)}<small>${esc(x.owner)}${x.nextStep ? ' · ' + esc(tr(x.nextStep)) : ''}</small></span></button>`;
    const upHtml = up.map((x) => upItem(x, false)).join('');
    const lateHtml = lateList.map((x) => upItem(x, true)).join('');

    const nav = [`<button type="button" class="nav-item ${months.size ? '' : 'on'}" data-month="">
        <span class="ico">${icons.all}${t().all}</span><span class="count">${all.length}</span></button>`]
      .concat(monthKeys.map((k) => `<button type="button" class="nav-item ${months.has(k) ? 'on' : ''}" data-month="${k}">
        <span class="ico">${icons.cal}${esc(mLabel(k))}</span><span class="count">${counts.get(k)}</span></button>`)).join('');

    const sel = [...months].sort().reverse();
    const subtitle = sel.length ? sel.map(mLabel).join(' · ') : t().subAll;
    const updated = new Date(data.updatedAt || Date.now()).toLocaleTimeString(t().locale, { hour: 'numeric', minute: '2-digit' });

    function ownerHtml() {
      const mine = clients.filter((c) => norm(c.owner) === norm(ownerView)).sort((a, b) => sortKey(a) - sortKey(b));
      const act = mine.filter(isActive).length;
      return `<section class="panel">
        <div class="panel-head">
          <div class="col-head flush"><div class="avatar">${esc(ownerView[0] || '?')}</div>
            <div><h2>${t().ownerTitle(esc(ownerView))}</h2><small>${t().active(act)} · ${t().total(mine.length)}</small></div></div>
          <button type="button" class="btn" id="backOwner">← ${t().back}</button>
        </div>
        <div class="grid2">${mine.length ? mine.map(card).join('') : `<div class="empty">${t().empty}</div>`}</div>
      </section>`;
    }

    app.innerHTML = `
      <div class="shell"><div class="frame">
        <aside class="sidebar">
          <div class="brand"><div class="logo">CI</div><div><b>${t().brand}</b><span>${t().brandSub}</span></div></div>
          <p class="nav-title">${t().viewsTitle}</p>
          <nav class="views" aria-label="${t().viewsTitle}">
            ${[['people', icons.people, t().vPeople, clients.length], ['programs', icons.programs, t().vPrograms, (data.programs || []).length], ['upcoming', icons.clock, t().vUpcoming, up.length + late]]
              .map(([k, ic, label, n]) => `<button type="button" class="nav-item ${view === k ? 'on' : ''}" data-view="${k}"><span class="ico">${ic}${label}</span><span class="count">${n}</span></button>`).join('')}
          </nav>
          <p class="nav-title">${t().monthsTitle} <span class="hint">· ${t().monthsHint}</span></p>
          <nav class="nav-scroll" aria-label="${t().monthsTitle}">${nav}</nav>
          <div class="side-foot">
            ${data.sheetEditUrl ? `<a class="btn ghost" href="${esc(data.sheetEditUrl)}" target="_blank" rel="noopener">${t().openSheet} ${icons.arrow}</a>` : ''}
            ${DEMO ? `<span class="demo">${t().demo}</span>` : `<button type="button" class="btn primary" id="lock">${t().logout} ${icons.out}</button>`}
          </div>
        </aside>
        <main class="main">
          <div class="topbar">
            <span class="chip"><span class="dot"></span>${t().live} · ${t().updated} ${esc(updated)}</span>
            ${switcher()}
          </div>
          ${refreshError ? `<div class="banner" role="alert">${t().staleWarn(esc(updated))} <button type="button" class="link" id="retry">${t().retry}</button></div>` : ''}
          <h1>${t().title}</h1>
          <div class="topbar"><p class="sub">${esc(subtitle)}</p>
            ${months.size ? `<button type="button" class="btn primary" id="clear">${t().clearMonths} ${icons.arrow}</button>` : ''}</div>
          <div class="searchbar">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
            <input id="q" type="search" placeholder="${t().search}" aria-label="${t().search}" value="${esc(query)}" autocomplete="off">
            ${query ? `<span class="count-res">${t().results(clients.length)}</span><button type="button" class="link" id="qclear">${t().clearSearch}</button>` : ''}
          </div>

          <div class="stats">
            <button type="button" class="stat reveal ${!activeOnly && view === 'people' ? 'on' : ''}" data-stat="all"><b>${clients.length}</b><span>${t().sEntre}</span></button>
            <button type="button" class="stat reveal ${activeOnly ? 'on' : ''}" data-stat="active"><b>${months.size ? sessionsCount : active.length}</b><span>${months.size ? t().sSessions : (activeOnly ? t().sActive + ' · ' + t().showAll : t().sActive)}</span></button>
            <button type="button" class="stat reveal" data-stat="upcoming"><b>${dueWeek}</b><span>${t().sWeek}</span></button>
            <button type="button" class="stat reveal ${late ? 'alert' : ''}" data-stat="upcoming"><b>${late}</b><span>${t().sLate}</span></button>
          </div>

          <div class="view ${animate ? '' : 'still'}">
          ${view === 'programs' ? programsHtml(data.programs || []) : ''}
          ${view === 'upcoming' ? `<section class="panel">
            <div class="panel-head"><div><h2>${t().upcoming}</h2><small>${t().upHint}</small></div><span class="tag">${up.length + late}</span></div>
            ${late ? `<h3 class="group late">${t().overdue} · ${late}</h3><div class="ups ups-grid">${lateHtml}</div><h3 class="group">${t().nextUp} · ${up.length}</h3>` : ''}
            <div class="ups ups-grid">${upHtml || `<p class="muted">${t().upEmpty}</p>`}</div>
          </section>` : ''}
          ${view === 'people' && ownerView ? ownerHtml() : ''}
          ${view === 'people' && !ownerView ? `<section class="panel">
            <div class="panel-head"><div><h2>${t().team}</h2><small>${t().teamHint}</small></div><span class="tag">${clients.length} ${t().sEntre.toLowerCase()}</span></div>
            <div class="cols">${cols}</div>
          </section>` : ''}
          </div>
          <p class="foot">${t().foot}</p>
        </main>
      </div></div>`;

    bindSwitch(() => { render(lastData); const c = selected && (lastData.clients || []).find((x) => keyOf(x) === selected); if (c) openDrawer(c); });
    app.querySelectorAll('[data-month]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.month;
      if (!k) months.clear(); else if (months.has(k)) months.delete(k); else months.add(k);
      animate = true; render(lastData);
    }));
    app.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
      view = b.dataset.view; ownerView = null; try { sessionStorage.setItem('ci_view', view); } catch (_) {}
      animate = true; render(lastData); window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
    app.querySelectorAll('[data-owner]').forEach((b) => b.addEventListener('click', () => {
      ownerView = b.dataset.owner; animate = true; render(lastData); window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
    const back = document.getElementById('backOwner');
    if (back) back.addEventListener('click', () => { ownerView = null; animate = true; render(lastData); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    app.querySelectorAll('[data-stat]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.stat;
      if (k === 'active') { activeOnly = !activeOnly; view = 'people'; }
      else if (k === 'all') { activeOnly = false; view = 'people'; }
      else { view = 'upcoming'; }
      ownerView = null; try { sessionStorage.setItem('ci_view', view); } catch (_) {}
      animate = true; render(lastData);
    }));
    const q = document.getElementById('q');
    if (q) q.addEventListener('input', () => {
      const pos = q.selectionStart; query = q.value; render(lastData);
      const q2 = document.getElementById('q'); if (q2) { q2.focus(); q2.setSelectionRange(pos, pos); }
    });
    const qc = document.getElementById('qclear');
    if (qc) qc.addEventListener('click', () => { query = ''; render(lastData); const q2 = document.getElementById('q'); if (q2) q2.focus(); });
    const retry = document.getElementById('retry');
    if (retry) retry.addEventListener('click', () => load());
    reveal();
    animate = false;
    const clear = document.getElementById('clear');
    if (clear) clear.addEventListener('click', () => { months.clear(); render(lastData); });
    const pick = (k) => {
      const c = all.find((x) => keyOf(x) === k); if (!c) return;
      selected = k; render(lastData); openDrawer(c);
    };
    app.querySelectorAll('[data-key]').forEach((el) => {
      el.addEventListener('click', () => pick(el.dataset.key));
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(el.dataset.key); } });
    });
    const lock = document.getElementById('lock');
    if (lock) lock.addEventListener('click', () => { store.clear(); token = ''; pin = ''; selected = null; showGate(); });
  }

  // ---------- Start ----------
  if (DEMO) { load(); }
  else { token = store.get(); if (token) load(true); else showGate(); }
})();
