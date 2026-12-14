'use strict';
/* global api */
const $ = (sel) => document.querySelector(sel);

const state = { games: [], status: {}, week: null, updates: {}, running: new Set(), launching: {}, filter: 'all', source: 'all', collection: null, collections: [], system: 'all', emuSystem: 'all', emuSelected: null, emuInfo: null, emuProgress: {}, sort: 'recent', query: '', selected: null, view: 'home' };

// ---------- Formatage ----------
const nf = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });
const hours = (m) => nf.format(m / 60);
function duration(m) {
  if (m == null) return 'Durée inconnue';
  if (m <= 0) return '—';
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h} h${r ? ' ' + String(r).padStart(2, '0') + ' min' : ''}` : `${r} min`;
}
function relative(ts) {
  if (!ts) return 'Jamais lancé';
  const start = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(new Date(ts))) / 86400000);
  if (days <= 0) return "Aujourd'hui";
  if (days === 1) return 'Hier';
  if (days < 14) return `Il y a ${days} jours`;
  if (days < 60) return `Il y a ${Math.round(days / 7)} semaines`;
  if (days < 365) return `Il y a ${Math.round(days / 30)} mois`;
  return new Date(ts).toLocaleDateString(LOCALE, { month: 'short', year: 'numeric' });
}
const size = (b) => (b ? `${nf.format(b / 1e9)} ${t('Go')}` : '—');
const mono = (t) => t.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
function hue(key) { let h = 0; for (const c of key) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') e.style.cssText = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
const svg = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
const SOURCES = {
  steam: { name: 'Steam', long: 'Steam', chip: 'STEAM' },
  epic: { name: 'Epic', long: 'Epic Games', chip: 'EPIC' },
  ubisoft: { name: 'Ubisoft', long: 'Ubisoft Connect', chip: 'UBI', via: 'Ubisoft Connect' },
  ea: { name: 'EA', long: 'EA app', chip: 'EA', via: "l'EA app" },
  xbox: { name: 'Xbox', long: 'Xbox', chip: 'XBOX', via: "l'appli Xbox" },
  gog: { name: 'GOG', long: 'GOG Galaxy', chip: 'GOG', via: 'GOG Galaxy' },
  custom: { name: 'Ajoutés', long: 'Jeux ajoutés', chip: 'PC' },
  emu: { name: 'Émulation', long: 'Émulation', chip: 'RÉTRO' }
};
const ICONS = {
  collection: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h11M4 12h11M4 18h7"/><path d="M19 14v8M15 18h8"/></svg>',
  update: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 21v-5h-5"/></svg>',
  image: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>',
  undo: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
  play: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>',
  install: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  star: (on) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>`,
  trash: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
  clock: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'
};

// Visuel d'un jeu : essaie les images dans l'ordre, sinon dégradé + initiales
function art(game, order = ['cover', 'header']) {
  const h = hue(game.key);
  const box = el('span', { class: 'art', style: `--fallback: linear-gradient(155deg, hsl(${h} 45% 34%), hsl(${(h + 30) % 360} 50% 12%))` },
    el('span', { class: 'art-text' }, el('span', { class: 'mono' }, mono(game.title)), el('span', { class: 't' }, game.title)));
  const urls = [...new Set(order.flatMap((k) => [].concat(game.images?.[k] || [])).filter(Boolean))];
  if (urls.length) {
    const img = el('img', { alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
    let i = 0;
    img.addEventListener('load', () => {
      // Le CDN Steam renvoie parfois une image minuscule au lieu d'une 404
      if (img.naturalWidth < 60) return img.dispatchEvent(new Event('error'));
      box.classList.add('has-img');
    });
    img.addEventListener('error', () => { i++; if (i < urls.length) img.src = urls[i]; else img.remove(); });
    img.src = urls[0];
    box.prepend(img);
  }
  return box;
}

// ---------- Données dérivées ----------
const byKey = () => new Map(state.games.map((g) => [g.key, g]));
function visibleGames() {
  const q = state.query.trim().toLocaleLowerCase('fr');
  const inCol = state.collection ? new Set(currentCollection()?.games || []) : null;
  // Les jeux rétro ont leur propre page (Émulation) : ils n'apparaissent pas dans la Bibliothèque
  const list = state.games.filter((g) => g.source !== 'emu' &&
    (!inCol || inCol.has(g.key)) &&
    (state.filter === 'all' || (state.filter === 'installed' && g.installed) || (state.filter === 'fav' && g.favorite)) &&
    (state.source === 'all' || g.source === state.source) &&
    (state.source !== 'emu' || state.system === 'all' || g.system === state.system) &&
    (!q || g.title.toLocaleLowerCase('fr').includes(q)));
  const sorters = {
    recent: (a, b) => b.lastPlayed - a.lastPlayed || a.title.localeCompare(b.title, 'fr'),
    alpha: (a, b) => a.title.localeCompare(b.title, 'fr'),
    hours: (a, b) => b.minutes - a.minutes
  };
  return list.sort(sorters[state.sort]);
}
const selectedGame = () => state.games.find((g) => g.key === state.selected && g.source !== 'emu') || visibleGames()[0] || state.games.find((g) => g.source !== 'emu') || state.games[0];

function select(key) {
  // jeu rétro : sa fiche est sur la page Émulation
  if (state.games.find((g) => g.key === key)?.source === 'emu') {
    state.emuSelected = key;
    state.emuClassic = false;
    if (state.view !== 'emu') setView('emu'); else renderEmuView();
    $('#emuview').scrollTo({ top: 0 });
    return;
  }
  const wasHome = state.view !== 'library';
  if (wasHome) setView('library', false);
  if (state.selected === key && !wasHome) return;
  state.selected = key;
  render();
  $('#library').scrollTo({ top: 0 });
  const h = $('#hero');
  h.classList.remove('enter'); void h.offsetWidth; h.classList.add('enter');
}

// ---------- Rendu ----------
function pills(container, defs, current, onPick) {
  container.replaceChildren(...defs.map(([id, label]) =>
    el('button', { type: 'button', class: 'pill', 'aria-pressed': String(current === id), onclick: () => onPick(id) }, label)));
}

function renderSidebar(list) {
  // La colonne de gauche reste toujours triée par ordre alphabétique (le tri choisi ne s'applique qu'à la grille)
  list = [...list].sort((a, b) => a.title.localeCompare(b.title, 'fr', { sensitivity: 'base', numeric: true }));
  pills($('#filters'), [['all', 'Tous'], ['installed', 'Installés'], ['fav', 'Favoris']], state.collection ? null : state.filter, (v) => { state.filter = v; state.collection = null; render(); });
  // Toutes les plateformes sont toujours proposées, même sans jeu (le filtre explique alors pourquoi c'est vide)
  const present = Object.entries(SOURCES).filter(([id]) => id !== 'emu');
  const srcBox = $('#sources');
  srcBox.hidden = !!state.status.demo;
  if (!srcBox.hidden) pills(srcBox, [['all', 'Toutes plateformes'], ...present.map(([id, s]) => [id, s.name])], state.collection ? null : state.source, (v) => { state.source = v; state.collection = null; render(); });
  renderCollections();

  const names = { all: 'Tous les jeux', installed: 'Jeux installés', fav: 'Favoris' };
  const col = currentCollection();
  if (col) {
    $('#list-title').replaceChildren(colDot(col), el('span', { class: 'no-tr' }, col.name), ` (${list.length})`);
    $('#grid-title').replaceChildren(colDot(col, 'lg'), el('span', { class: 'no-tr' }, col.name));
  } else {
    $('#list-title').textContent = `${names[state.filter]} (${list.length})`;
    $('#grid-title').textContent = names[state.filter];
  }
  const sel = selectedGame();
  $('#game-list').replaceChildren(...(list.length ? list.map((g) => el('li', {},
    el('button', { type: 'button', class: 'row' + (g.installed ? '' : ' not-installed'), 'aria-current': String(g.key === sel?.key), onclick: () => select(g.key) },
      el('span', { class: 'thumb' }, art(g, ['header', 'cover'])),
      el('span', { class: 'name-wrap' }, el('span', { class: 'name' }, g.title), statusLine(g)),
      g.favorite ? svg(ICONS.star(true).replace('width="18" height="18"', 'width="13" height="13"').replace('currentColor', 'var(--accent)')) : null,
      el('span', { class: 'src' }, g.chip || SOURCES[g.source]?.chip || 'JEU')))) : [el('li', { class: 'empty' }, emptyText())]));
}

// ---------- Mises à jour ----------
const pct = (p) => `${Math.floor((p || 0) * 100)} %`;
function statusText(u) {
  if (!u) return null;
  if (u.state === 'updating') return u.phase === 'install' ? `Installation · ${pct(u.progress)}` : u.phase === 'validate' ? 'Vérification des fichiers' : `Mise à jour · ${pct(u.progress)}`;
  if (u.state === 'paused') return 'Mise à jour en pause';
  if (u.state === 'pending') return 'Mise à jour en attente';
  if (u.running) return 'En cours';
  return null;
}
function statusLine(g) {
  if (state.running.has(g.key)) return el('span', { class: 'status-line running' }, 'Lancé');
  if (state.launching[g.key]) return el('span', { class: 'status-line running' }, 'Lancement…');
  const t = statusText(state.updates[g.key]);
  return t ? el('span', { class: 'status-line ' + (state.updates[g.key].running && !state.updates[g.key].state ? 'running' : 'update') }, t) : null;
}

function updateBlock(g, u) {
  const label = u.state === 'updating' ? (u.phase === 'install' ? 'Installation en cours' : 'Mise à jour en cours')
    : u.state === 'paused' ? 'Mise à jour en pause' : 'Mise à jour en attente';
  return el('div', { class: 'update-info' },
    el('span', { class: 'k' }, label),
    el('span', { class: 'v' }, `Progression : ${pct(u.progress)}`),
    el('span', { class: 'bar' }, el('span', { style: `width: ${pct(u.progress).replace(' ', '')}` })));
}

function renderDownloadBar() {
  const box = $('#dlbar');
  const games = byKey();
  const active = Object.entries(state.updates).filter(([k, u]) => (u.state === 'updating' || (u.state === 'paused' && u.total > 0)) && games.has(k))
    .sort((a, b) => (a[1].state === 'updating' ? -1 : 1) - (b[1].state === 'updating' ? -1 : 1));
  box.hidden = !active.length;
  if (!active.length) return;
  const [key, u] = active[0];
  const g = games.get(key);
  const phase = u.state === 'paused' ? 'En pause' : u.phase === 'install' ? 'Installation' : u.phase === 'validate' ? 'Vérification' : 'Téléchargement';
  box.replaceChildren(
    el('span', { class: 'dl-thumb' }, art(g, ['header', 'cover'])),
    el('div', { class: 'dl-main' },
      el('div', { class: 'dl-top' },
        el('span', { class: 'dl-title' }, g.title),
        el('span', { class: 'dl-pct' }, u.progress == null ? phase : `${phase} · ${pct(u.progress)}`)),
      el('span', { class: 'bar' + (u.state === 'paused' ? ' paused' : '') }, el('span', { style: `width: ${pct(u.progress).replace(' ', '')}` })),
      el('span', { class: 'dl-sub' }, u.total ? `${size(u.done)} sur ${size(u.total)}` : '', active.length > 1 ? ` · ${active.length - 1} autre${active.length > 2 ? 's' : ''} en file` : '')),
    el('button', { type: 'button', class: 'pill', onclick: () => api.openDownloads() }, 'Téléchargements'));
}

let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 9000);
}

let pollTimer = null;
async function pollUpdates() {
  clearTimeout(pollTimer);
  try {
    const [next, running] = await Promise.all([api.updates(), api.running ? api.running() : []]);
    const runSet = new Set(running);
    // Un jeu détecté comme lancé n'est plus « en cours de lancement » ; abandon après 60 s
    for (const [k, t] of Object.entries(state.launching)) {
      if (runSet.has(k)) delete state.launching[k];
      else if (Date.now() - t > 60000) { delete state.launching[k]; toast('Le jeu ne semble pas avoir démarré. Vérifie la fenêtre de son launcher.'); }
    }
    const runChanged = [...runSet].sort().join() !== [...state.running].sort().join();
    state.running = runSet;
    if (runChanged || JSON.stringify(next) !== JSON.stringify(state.updates) || Object.keys(state.launching).length) {
      state.updates = next;
      const list = visibleGames(), sel = selectedGame();
      renderSidebar(list);
      renderHero(sel);
      if (state.view === 'home') renderHome();
      renderDownloadBar();
    }
  } catch { /* ignoré */ }
  const busy = Object.values(state.updates).some((u) => u.state === 'updating') || Object.keys(state.launching).length > 0 || state.running.size > 0;
  pollTimer = setTimeout(pollUpdates, busy ? 2000 : 8000);
}

async function play(g) {
  if (state.launching[g.key] || state.running.has(g.key)) return;
  state.launching[g.key] = Date.now();
  const hero = $('#hero');
  hero.classList.remove('launch-fx'); void hero.offsetWidth; hero.classList.add('launch-fx');
  renderSidebar(visibleGames());
  renderHero(g);
  if (state.view === 'emu') renderEmuView();
  if (state.view === 'home') { renderHome(); const f = $('.home-feature'); if (f) { f.classList.remove('launch-fx'); void f.offsetWidth; f.classList.add('launch-fx'); } }
  const ok = await api.launch(g.key, 'play');
  if (!ok) { delete state.launching[g.key]; toast("Impossible de lancer ce jeu."); renderHero(g); if (state.view === 'home') renderHome(); if (state.view === 'emu') renderEmuView(); return; }
  setTimeout(pollUpdates, 1500);
}

// Bouton principal d'un jeu (Jouer / Lancement… / Lancé / Mettre à jour / Installer)
function actionButton(g) {
  const u = state.updates[g.key];
  const needsUpdate = g.installed && u && (u.state === 'pending' || u.state === 'paused');
  const updating = g.installed && u?.state === 'updating';
  return needsUpdate
    ? el('button', { type: 'button', class: 'btn btn-update', title: 'Ouvre les téléchargements Steam', onclick: async () => { await api.launch(g.key, 'update'); toast(`Steam s'ouvre sur Téléchargements : clique sur le bouton de téléchargement à côté de ${g.title} pour lancer la mise à jour. La progression s'affichera ici.`); setTimeout(pollUpdates, 1500); } }, svg(ICONS.update), u.state === 'paused' ? 'Reprendre' : 'Mettre à jour')
    : updating
    ? el('button', { type: 'button', class: 'btn btn-update', onclick: () => api.openDownloads() }, svg(ICONS.update), 'Mise à jour…')
    : state.running.has(g.key)
    ? el('button', { type: 'button', class: 'btn btn-running', 'aria-disabled': 'true' }, el('span', { class: 'live-dot', 'aria-hidden': 'true' }), 'Lancé')
    : state.launching[g.key]
    ? el('button', { type: 'button', class: 'btn btn-play btn-launching', 'aria-disabled': 'true' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Lancement…')
    : g.source === 'emu' && !g.canPlay
    ? emuMissingButton(g)
    : g.source === 'custom' && !g.installed
    ? el('button', { type: 'button', class: 'btn btn-install', onclick: () => addGame(g) }, svg(ICONS.install), 'Fichier introuvable, rechoisir')
    : g.installed
    ? el('button', { type: 'button', class: 'btn btn-play', 'aria-disabled': String(!(g.launchUrl || g.canPlay)), onclick: () => play(g) }, svg(ICONS.play), 'Jouer')
    : el('button', { type: 'button', class: 'btn btn-install', 'aria-disabled': String(!g.installUrl), onclick: () => api.launch(g.key, 'install') }, svg(ICONS.install), g.installUrl ? 'Installer' : `Installer depuis ${SOURCES[g.source]?.name || 'le launcher'}`);
}

function renderHero(g) {
  const hero = $('#hero');
  if (!g) { hero.replaceChildren(); return; }
  const u = state.updates[g.key];
  const needsUpdate = g.installed && u && (u.state === 'pending' || u.state === 'paused');
  const updating = g.installed && u?.state === 'updating';
  const action = actionButton(g);
  const coverBtn = el('button', {
    type: 'button', class: 'btn-ghost', 'aria-label': "Changer l'image du jeu", title: "Changer l'image du jeu",
    onclick: async () => { if (await api.pickCover(g.key)) load(); }
  }, svg(ICONS.image));
  const resetBtn = g.customCover ? el('button', {
    type: 'button', class: 'btn-ghost', 'aria-label': "Revenir à l'image d'origine", title: "Revenir à l'image d'origine",
    onclick: async () => { await api.resetCover(g.key); load(); }
  }, svg(ICONS.undo)) : null;
  const uninstallBtn = g.source === 'emu' ? null : g.source === 'custom' ? (!state.running.has(g.key) ? el('button', {
    type: 'button', class: 'btn-ghost btn-ghost-danger', 'aria-label': `Retirer ${g.title} de Hangar`, title: 'Retirer de Hangar',
    onclick: () => askRemove(g)
  }, svg(ICONS.trash)) : null)
    : g.installed && !state.running.has(g.key) && !(u?.state === 'updating') ? el('button', {
    type: 'button', class: 'btn-ghost btn-ghost-danger', 'aria-label': `Désinstaller ${g.title}`, title: 'Désinstaller',
    onclick: () => askUninstall(g)
  }, svg(ICONS.trash)) : null;
  const fav = el('button', {
    type: 'button', class: 'btn-ghost', 'aria-label': g.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris',
    onclick: async () => { g.favorite = await api.toggleFavorite(g.key); render(); }
  }, svg(ICONS.star(g.favorite)));
  const inCount = state.collections.filter((c) => c.games.includes(g.key)).length;
  const colBtn = el('button', {
    type: 'button', class: 'btn-ghost btn-ghost-label', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
    title: 'Ranger dans une collection', onclick: (e) => openColMenu(g, e.currentTarget)
  }, svg(ICONS.collection), el('span', {}, 'Collections'), inCount ? el('span', { class: 'col-count' }, String(inCount)) : null);
  hero.replaceChildren(
    art(g, ['hero', 'header', 'cover']),
    el('div', { class: 'hero-inner' },
      el('div', { style: 'display:flex;flex-direction:column;gap:8px' },
        el('span', { class: 'kicker' }, g.source === 'emu' ? `Émulation · ${g.systemName}${g.emulator ? ' · ' + g.emulator : ''}` : SOURCES[g.source]?.long || ''),
        el('h1', {}, g.title)),
      el('div', { class: 'hero-actions' }, action, (needsUpdate || updating) ? updateBlock(g, u) : null, colBtn, fav, coverBtn, resetBtn, uninstallBtn)));
}

function renderStats(g) {
  if (!g) return $('#stats').replaceChildren();
  const stat = (k, v) => el('div', { class: 'stat' }, el('span', { class: 'k' }, k), el('span', { class: 'v' }, v));
  $('#stats').replaceChildren(
    stat('Temps de jeu', g.minutes ? `${hours(g.minutes)} h` : '—'),
    stat('Dernière session', relative(g.lastPlayed)),
    stat('Deux dernières semaines', g.minutes2w ? `${hours(g.minutes2w)} h` : '—'),
    stat('Espace disque', g.installed ? size(g.sizeBytes) : 'Non installé'));
}

// ---------- Succès Steam ----------
const achState = { key: null, data: null, tab: 'todo', all: false };
const achCache = new Map();
const ACH_MAX = 12;

function achDate(t) {
  return new Date(t).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });
}
function achPercent(p) {
  if (p == null) return null;
  return t('{p} % des joueurs', { p: p < 10 ? nf.format(Math.round(p * 10) / 10) : Math.round(p) });
}
// Icône d'un succès : plusieurs adresses possibles (CDN de Steam) ; si aucune ne répond, un trophée
const TROPHY = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0V4z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6M10 17h4"/></svg>';
function achIcon(urls) {
  const box = el('span', { class: 'ach-icon' });
  const list = (Array.isArray(urls) ? urls : [urls]).filter(Boolean);
  const fallback = () => { box.classList.add('no-img'); box.replaceChildren(svg(TROPHY)); };
  if (!list.length) { fallback(); return box; }
  let i = 0;
  const img = el('img', { src: list[0], alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
  img.onerror = () => { i++; if (i < list.length) img.src = list[i]; else fallback(); };
  box.append(img);
  return box;
}
function achItem(a, known) {
  const secret = a.hidden && !a.achieved && !a.desc;
  const rare = a.percent != null && a.percent < 10;
  const meta = [a.achieved && a.unlockTime ? `Obtenu le ${achDate(a.unlockTime)}` : null, achPercent(a.percent)].filter(Boolean).join(' · ');
  return el('div', { class: `ach${a.achieved ? ' done' : ''}${rare ? ' rare' : ''}` },
    achIcon(a.achieved || !known ? a.icon : a.iconGray),
    el('span', { class: 'ach-text' },
      el('span', { class: 'ach-name' }, a.name),
      el('span', { class: 'ach-desc' }, secret ? 'Succès secret : la description apparaîtra une fois obtenu.' : a.desc),
      meta ? el('span', { class: 'ach-meta' }, meta) : null));
}
function paintAchievements() {
  const d = achState.data;
  const list = $('#ach-list'), more = $('#ach-more');
  more.hidden = true;
  $('#ach-progress').hidden = true;
  $('#ach-tabs').replaceChildren();
  $('#ach-count').textContent = '';
  if (!d) { list.replaceChildren(el('p', { class: 'muted small' }, 'Chargement des succès…')); return; }
  if (d.status === 'nokey') {
    list.replaceChildren(el('div', { class: 'ach-empty' }, el('span', {}, 'Ajoute ta clé API Steam dans les Réglages pour voir tes succès et ceux qu\'il te reste à débloquer.'),
      el('button', { type: 'button', class: 'pill', onclick: () => openSettings() }, 'Ouvrir les Réglages')));
    return;
  }
  if (d.status === 'nouser') { list.replaceChildren(el('p', { class: 'muted small' }, 'Connecte-toi à Steam sur ce PC pour voir tes succès.')); return; }
  if (d.status === 'none') { list.replaceChildren(el('p', { class: 'muted small' }, "Ce jeu n'a pas de succès Steam.")); return; }
  if (d.status === 'error' && !d.items.length) { list.replaceChildren(el('p', { class: 'muted small' }, "Impossible de joindre Steam pour l'instant.")); return; }

  const known = d.status === 'ok';
  const done = d.items.filter((a) => a.achieved).sort((a, b) => b.unlockTime - a.unlockTime);
  // À débloquer : les plus courants d'abord (les plus faciles à obtenir)
  const todo = d.items.filter((a) => !a.achieved).sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1));
  if (known) {
    const pct = d.total ? Math.round((d.unlocked / d.total) * 100) : 0;
    $('#ach-count').textContent = `${d.unlocked} sur ${d.total} · ${pct} %`;
    $('#ach-progress').hidden = false;
    $('#ach-bar').style.width = `${pct}%`;
    if (achState.tab === 'todo' && !todo.length) achState.tab = 'done';
    pills($('#ach-tabs'), [['todo', `À débloquer (${todo.length})`], ['done', `Obtenus (${done.length})`]], achState.tab, (v) => { achState.tab = v; achState.all = false; paintAchievements(); });
  } else {
    $('#ach-count').textContent = `${d.total} succès`;
  }
  const items = !known ? d.items : achState.tab === 'done' ? done : todo;
  const shown = achState.all ? items : items.slice(0, ACH_MAX);
  const note = !known ? el('p', { class: 'muted small ach-note' }, d.status === 'private'
    ? "Steam ne partage pas tes succès : dans Steam, Profil, Modifier le profil, Paramètres de confidentialité, mets « Visibilité sur mes jeux » sur « tout le monde »."
    : "Tes succès pour ce jeu ne sont pas encore disponibles (jeu jamais lancé ?). Voici la liste complète.") : null;
  if (known && !items.length) { list.replaceChildren(el('p', { class: 'muted small' }, achState.tab === 'todo' ? 'Bravo, tu as débloqué tous les succès ! 🏆' : 'Aucun succès obtenu pour l\'instant.')); return; }
  list.replaceChildren(...[note, ...shown.map((a) => achItem(a, known))].filter(Boolean));
  if (items.length > ACH_MAX) {
    more.hidden = false;
    more.textContent = achState.all ? 'Afficher moins' : `Tout afficher (${items.length})`;
    more.onclick = () => { achState.all = !achState.all; paintAchievements(); };
  }
}
async function renderAchievements(g) {
  const block = $('#ach-block');
  if (!g || g.source !== 'steam' || !api.achievements) { block.hidden = true; achState.key = null; return; }
  block.hidden = false;
  if (achState.key === g.key && achState.data) return; // déjà affiché
  achState.key = g.key; achState.tab = 'todo'; achState.all = false;
  achState.data = achCache.get(g.key) || null;
  paintAchievements();
  let d = null;
  try { d = await api.achievements(g.key); } catch { /* garde l'affichage */ }
  if (!d) return;
  if (d.status === 'ok' || d.status === 'none' || d.status === 'private' || d.status === 'partial') achCache.set(g.key, d);
  if (achState.key === g.key) { achState.data = d; paintAchievements(); }
}

// ---------- Activité (actualités Steam) ----------
const newsCache = new Map();
const activityState = { key: null, expanded: false };

function activityItem(n, list, g) {
  const thumb = n.image
    ? el('span', { class: 'news-img' }, el('img', { src: n.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.target.parentElement.remove() }))
    : null;
  const body = el('span', { class: 'news-body' },
    el('span', { class: 'news-src' }, n.source),
    el('span', { class: 'news-title' }, n.title),
    n.excerpt ? el('span', { class: 'news-ex' }, n.excerpt + (n.excerpt.length >= 220 ? '…' : '')) : null);
  return el('button', { type: 'button', class: 'news', onclick: () => openNews(list, list.indexOf(n), g) }, thumb, body);
}

function paintActivity(g, data) {
  const box = $('#activity');
  if (data === 'loading') return box.replaceChildren(el('p', { class: 'muted' }, 'Chargement des actualités…'));
  if (data.error) return box.replaceChildren(el('p', { class: 'muted' }, "Impossible de charger les actualités pour l'instant."));
  if (!data.items.length) return box.replaceChildren(el('p', { class: 'muted' }, 'Aucune actualité récente pour ce jeu.'));
  const items = activityState.expanded ? data.items : data.items.slice(0, 4);
  const groups = [];
  for (const n of items) {
    const label = new Date(n.date).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: new Date(n.date).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
    if (groups.at(-1)?.label === label) groups.at(-1).items.push(n); else groups.push({ label, items: [n] });
  }
  const nodes = groups.map((grp) => el('div', { class: 'news-group' }, el('div', { class: 'news-date' }, grp.label), ...grp.items.map((n) => activityItem(n, data.items, g))));
  if (data.items.length > 4) nodes.push(el('button', { type: 'button', class: 'pill', onclick: () => { activityState.expanded = !activityState.expanded; paintActivity(g, data); } },
    activityState.expanded ? 'Afficher moins' : `Afficher plus (${data.items.length - 4})`));
  box.replaceChildren(...nodes);
}

async function renderActivity(g) {
  if (!g) return $('#activity').replaceChildren();
  if (activityState.key === g.key && newsCache.has(g.key)) return; // déjà affiché
  activityState.key = g.key;
  activityState.expanded = false;
  if (g.source !== 'steam' || state.status.demo) {
    return $('#activity').replaceChildren(el('p', { class: 'muted' },
      state.status.demo ? 'Les actualités apparaissent pour tes vrais jeux Steam.' : g.source === 'emu' ? "Pas d'actualités pour les jeux rétro." : `${SOURCES[g.source]?.long || 'Cette plateforme'} ne propose pas d'actualités publiques par jeu.`));
  }
  if (newsCache.has(g.key)) return paintActivity(g, newsCache.get(g.key));
  paintActivity(g, 'loading');
  const data = await api.news(g.id);
  if (!data.error) newsCache.set(g.key, data);
  if (activityState.key === g.key) paintActivity(g, data);
}

// ---------- Fenêtre d'actualité (article complet, par-dessus Hangar) ----------
// Les annonces Steam sont écrites en BBCode ([h2], [list], [img]…). On les transforme en éléments
// construits un par un (jamais de HTML brut) : aucun script ni style venu de l'article ne peut s'exécuter.
const BB_BLOCK = new Set(['h1', 'h2', 'h3', 'list', 'olist', 'p', 'hr', 'quote', 'code', 'img', 'previewyoutube', 'video', 'table', 'tr', '*']);
const BB_KNOWN = new Set(['h1', 'h2', 'h3', 'h4', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'p', 'hr', 'quote', 'code', 'spoiler', 'noparse', 'list', 'olist', '*', 'table', 'tr', 'th', 'td', 'url', 'img', 'previewyoutube', 'video', 'expand', 'dynamiclink']);
const safeUrl = (u) => { const x = String(u || '').trim().replace(/^"|"$/g, ''); return /^https?:\/\//i.test(x) ? x : null; };
const decodeEntities = (x) => x.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

function bbParse(src) {
  let text = String(src || '');
  // flux externe en HTML : on garde seulement le texte
  if (/<(p|br|div|img|a)\b[^>]*>/i.test(text) && !/\[(h\d|list|b|img|url)\b/i.test(text)) {
    text = text.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '');
  }
  const root = { tag: 'root', kids: [] };
  const stack = [root];
  const re = /\[(\/?)([a-z0-9*]+)((?:=[^\]]*)|(?:\s+[a-z_]+=(?:"[^"]*"|[^\s\]]*))*)\]/gi;
  let last = 0, m, noparse = false;
  const top = () => stack[stack.length - 1];
  const pushText = (x) => { if (x) top().kids.push(decodeEntities(x)); };
  while ((m = re.exec(text))) {
    const [all, close, rawTag, rawAttr] = m;
    const tag = rawTag.toLowerCase();
    if (noparse && !(close && tag === 'noparse')) continue;
    if (!BB_KNOWN.has(tag)) continue; // « [PC] », « [EU] »… : c'est du texte, pas une balise
    pushText(text.slice(last, m.index));
    last = m.index + all.length;
    if (tag === 'noparse') { noparse = !close; continue; }
    if (close) {
      const i = stack.map((n) => n.tag).lastIndexOf(tag);
      if (i > 0) stack.length = i; // ferme aussi les balises oubliées à l'intérieur
      else if (tag === 'list' || tag === 'olist') { /* ignoré */ }
      continue;
    }
    const attrs = {};
    if (rawAttr?.startsWith('=')) attrs._ = rawAttr.slice(1).replace(/^"|"$/g, '');
    else for (const a of (rawAttr || '').matchAll(/([a-z_]+)=("([^"]*)"|[^\s\]]*)/gi)) attrs[a[1].toLowerCase()] = a[3] ?? a[2];
    if (tag === '*') {
      // un nouvel élément de liste ferme le précédent
      while (stack.length > 1 && !['list', 'olist'].includes(top().tag)) { if (top().tag === '*') { stack.pop(); break; } stack.pop(); }
      const li = { tag, attrs, kids: [] }; top().kids.push(li); stack.push(li); continue;
    }
    const node = { tag, attrs, kids: [] };
    top().kids.push(node);
    if (tag !== 'hr' && tag !== 'br') stack.push(node);
  }
  pushText(text.slice(last));
  return root;
}

function bbRender(node, ctx) {
  const kids = () => node.kids.map((k, i) => {
    if (typeof k !== 'string') return bbRender(k, ctx);
    // retours à la ligne collés à un bloc : ils ne doivent pas créer de lignes vides
    let x = k;
    if (i === 0 || (typeof node.kids[i - 1] !== 'string' && BB_BLOCK.has(node.kids[i - 1].tag))) x = x.replace(/^[ \t]*\n/, '');
    if (i === node.kids.length - 1 || (typeof node.kids[i + 1] !== 'string' && BB_BLOCK.has(node.kids[i + 1].tag))) x = x.replace(/\n[ \t]*$/, '');
    return x ? document.createTextNode(x) : null;
  }).filter(Boolean);
  const textOf = (n) => n.kids.map((k) => (typeof k === 'string' ? k : textOf(k))).join('');
  const a = node.attrs || {};
  switch (node.tag) {
    case 'root': return el('div', {}, kids());
    case 'h1': case 'h2': return el('h2', {}, kids());
    case 'h3': case 'h4': return el('h3', {}, kids());
    case 'b': case 'strong': return el('b', {}, kids());
    case 'i': case 'em': return el('i', {}, kids());
    case 'u': return el('u', {}, kids());
    case 'strike': case 's': return el('s', {}, kids());
    case 'p': return el('p', {}, kids());
    case 'hr': return el('hr');
    case 'quote': return el('blockquote', {}, kids());
    case 'code': return el('pre', {}, el('code', {}, textOf(node)));
    case 'spoiler': return el('span', { class: 'nv-spoiler', tabindex: '0', title: t('Afficher'), onclick: (e) => e.currentTarget.classList.add('shown') }, kids());
    case 'list': return el('ul', {}, kids());
    case 'olist': return el('ol', {}, kids());
    case '*': return el('li', {}, kids());
    case 'table': return el('div', { class: 'nv-table' }, el('table', {}, kids()));
    case 'tr': return el('tr', {}, kids());
    case 'th': return el('th', {}, kids());
    case 'td': return el('td', {}, kids());
    case 'dynamiclink': {
      const href = safeUrl(a.href || a._);
      return href ? el('a', { href, target: '_blank', rel: 'noreferrer' }, href) : null;
    }
    case 'url': {
      const href = safeUrl(a._ || textOf(node));
      return href ? el('a', { href, target: '_blank', rel: 'noreferrer', title: href }, node.kids.length ? kids() : href) : el('span', {}, kids());
    }
    case 'img': {
      const src = safeUrl(a.src || a._ || textOf(node));
      if (!src) return null;
      ctx.images++;
      return el('figure', { class: 'nv-figure' }, el('img', { src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.target.parentElement.remove() }));
    }
    case 'previewyoutube': {
      const id = String(a._ || textOf(node)).split(';')[0].replace(/[^\w-]/g, '');
      if (!id) return null;
      const url = `https://www.youtube.com/watch?v=${id}`;
      return el('a', { class: 'nv-video', href: url, target: '_blank', rel: 'noreferrer', style: `background-image:url(https://img.youtube.com/vi/${id}/hqdefault.jpg)` },
        el('span', {}, svg('<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>'), t('Voir la vidéo sur YouTube')));
    }
    case 'video': {
      const poster = safeUrl(a.poster);
      return poster ? el('figure', { class: 'nv-figure' }, el('img', { src: poster, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.target.parentElement.remove() })) : null;
    }
    default: return el('span', {}, kids());
  }
}

const NV_ICONS = {
  close: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  up: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 7l7 9H5z"/></svg>',
  down: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 17l-7-9h14z"/></svg>',
  ext: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>'
};
const newsViewer = { items: [], i: 0, ui: null, back: null };

// items : actualités ({ title, date, source, hero/image, body, url, game? }) ; game : jeu par défaut
function openNews(items, i, game) {
  newsViewer.items = items.map((n) => ({ ...n, game: n.game || game }));
  newsViewer.back = document.activeElement;
  if (!newsViewer.ui) buildNewsViewer();
  const ui = newsViewer.ui;
  document.body.append(ui.wrap);
  document.body.classList.add('nv-open');
  requestAnimationFrame(() => ui.wrap.classList.add('on'));
  showNews(i, false);
  ui.close.focus({ preventScroll: true });
}

function closeNews() {
  const ui = newsViewer.ui;
  if (!ui?.wrap.isConnected) return;
  ui.wrap.classList.remove('on');
  document.body.classList.remove('nv-open');
  setTimeout(() => { if (!ui.wrap.classList.contains('on')) ui.wrap.remove(); }, 220);
  newsViewer.back?.focus?.({ preventScroll: true });
}

function buildNewsViewer() {
  const ui = {};
  ui.hero = el('div', { class: 'nv-hero' });
  ui.type = el('span', { class: 'nv-type' });
  ui.date = el('span', {});
  ui.game = el('span', { class: 'nv-game' });
  ui.title = el('h1', { id: 'nv-title' });
  ui.body = el('div', { class: 'nv-body' });
  ui.scroll = el('div', { class: 'nv-scroll' }, ui.hero, el('header', { class: 'nv-head' }, el('div', { class: 'nv-meta' }, ui.type, ui.date, ui.game), ui.title), ui.body);
  ui.steam = el('a', { class: 'nv-btn', target: '_blank', rel: 'noreferrer' }, t('Voir sur Steam'), svg(NV_ICONS.ext));
  ui.card = el('article', { class: 'nv-card' }, ui.scroll,
    el('footer', { class: 'nv-foot' }, el('span', {}, t('Publié sur Steam par les développeurs du jeu')), ui.steam));
  ui.close = el('button', { type: 'button', class: 'close', 'aria-label': t('Fermer'), title: t('Fermer (Échap)'), onclick: closeNews }, svg(NV_ICONS.close));
  ui.prev = el('button', { type: 'button', 'aria-label': t('Actualité précédente'), title: t('Actualité précédente'), onclick: () => showNews(newsViewer.i - 1, true) }, svg(NV_ICONS.up));
  ui.next = el('button', { type: 'button', 'aria-label': t('Actualité suivante'), title: t('Actualité suivante'), onclick: () => showNews(newsViewer.i + 1, true) }, svg(NV_ICONS.down));
  ui.count = el('span', { class: 'nv-count', 'aria-live': 'polite' });
  ui.peek = el('button', { type: 'button', class: 'nv-next', onclick: () => showNews(newsViewer.i + 1, true) });
  ui.rail = el('nav', { class: 'nv-rail', 'aria-label': t('Navigation') }, ui.close, ui.prev, ui.count, ui.next, ui.peek, el('span', { class: 'nv-kbd', 'aria-hidden': 'true' }, el('kbd', {}, '↑'), el('kbd', {}, '↓')));
  ui.wrap = el('div', { class: 'nv-wrap', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'nv-title',
    onclick: (e) => { if (e.target === ui.wrap || e.target === ui.box) closeNews(); } });
  ui.box = el('div', { class: 'nv' }, ui.card, ui.rail);
  ui.wrap.append(ui.box);
  newsViewer.ui = ui;
}

function showNews(i, animate) {
  const { items, ui } = newsViewer;
  if (i < 0 || i >= items.length) return;
  newsViewer.i = i;
  const n = items[i];
  const paint = () => {
    const hero = n.hero || n.image;
    ui.hero.style.backgroundImage = hero ? `url("${hero.replace(/"/g, '%22')}")` : '';
    ui.hero.classList.toggle('none', !hero);
    ui.type.textContent = t(n.source || 'Actualités');
    ui.date.textContent = t('Publié le {d}', { d: new Date(n.date).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: new Date(n.date).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) });
    const g = n.game;
    ui.game.replaceChildren(...(g ? [art(g, ['cover', 'header', 'hero']), el('span', {}, g.title)] : []));
    ui.game.hidden = !g;
    ui.title.textContent = n.title || '';
    const ctx = { images: 0 };
    const content = n.body ? bbRender(bbParse(n.body), ctx) : el('p', {}, n.excerpt || '');
    ui.body.replaceChildren(content);
    // la première image de l'article est souvent celle de l'en-tête : on ne la montre pas deux fois
    const first = ui.body.querySelector('.nv-figure img');
    if (first && hero && first.src === new URL(hero, location.href).href) first.parentElement.remove();
    ui.steam.hidden = !n.url;
    if (n.url) ui.steam.href = n.url;
    ui.count.textContent = `${i + 1} / ${items.length}`;
    ui.prev.disabled = i === 0;
    ui.next.disabled = i === items.length - 1;
    const nx = items[i + 1];
    ui.peek.hidden = !nx;
    if (nx) {
      ui.peek.title = t('Suivante : {t}', { t: nx.title });
      ui.peek.setAttribute('aria-label', t('Suivante : {t}', { t: nx.title }));
      const img = nx.image || nx.hero;
      ui.peek.replaceChildren(img ? el('img', { src: img, alt: '', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }) : (nx.game ? art(nx.game, ['cover', 'header']) : el('span')));
    }
    ui.scroll.scrollTop = 0;
  };
  if (!animate) return paint();
  ui.card.classList.add('swap');
  setTimeout(() => { paint(); ui.card.classList.remove('swap'); }, 140);
}

document.addEventListener('keydown', (e) => {
  if (!newsViewer.ui?.wrap.isConnected) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeNews(); }
  else if (e.key === 'ArrowDown' && !e.target.closest?.('input, textarea')) { e.preventDefault(); showNews(newsViewer.i + 1, true); }
  else if (e.key === 'ArrowUp' && !e.target.closest?.('input, textarea')) { e.preventDefault(); showNews(newsViewer.i - 1, true); }
  else if (e.key === 'Tab') {
    // le focus reste dans la fenêtre
    const f = [...newsViewer.ui.wrap.querySelectorAll('button:not([disabled]):not([hidden]), a[href]:not([hidden])')].filter((x) => x.offsetParent);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
    else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
  }
}, true);

function renderWeek(sel) {
  const w = state.week;
  if (!w) return;
  const games = byKey();
  const today = new Date().toLocaleDateString('sv-SE');
  let total = 0;
  $('#week').replaceChildren(...w.days.map((d) => {
    const date = new Date(d.date + 'T12:00:00');
    const sessions = d.sessions.filter((s) => games.has(s.gameKey));
    const mins = sessions.reduce((t, s) => t + (s.minutes || 0), 0);
    total += mins;
    const isToday = d.date === today;
    return el('div', { class: 'day' + (isToday ? ' today' : '') },
      el('div', { class: 'day-head' },
        el('span', { class: 'd' }, isToday ? "Aujourd'hui" : date.toLocaleDateString(LOCALE, { weekday: 'short' }).replace('.', '')),
        el('span', { class: 'n' }, date.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' }).replace('.', '')),
        el('span', { class: 'muted small' }, sessions.length ? (mins ? duration(mins) : `${sessions.length} jeu${sessions.length > 1 ? 'x' : ''}`) : 'Pas joué')),
      el('div', { class: 'day-sessions' }, sessions.length ? sessions.map((s) => {
        const g = games.get(s.gameKey);
        return el('button', { type: 'button', class: 'session' + (g.key === sel?.key ? ' selected' : ''), 'aria-label': `${g.title}, ${duration(s.minutes)}`, onclick: () => select(g.key) },
          art(g), el('span', { class: 'dur' }, svg(ICONS.clock), s.minutes == null ? '—' : duration(s.minutes)));
      }) : el('div', { class: 'no-session' }, 'Aucune session')));
  }));
  $('#week-total').textContent = total ? `${duration(total)} de jeu sur 7 jours` : '';
  const note = $('#week-note');
  const since = w.trackingSince;
  note.hidden = state.status.demo || (since && since <= w.days[0].date);
  if (!note.hidden) note.textContent = "Les durées par jour se remplissent à partir du moment où l'appli tourne : elle compare chaque jour ton temps de jeu total avec celui de la veille. En attendant, chaque jeu apparaît le jour de sa dernière session. Laisse l'appli ouverte en arrière-plan (ou lancée au démarrage) pour un suivi complet.";
}

// Message quand la liste est vide : une plateforme sans jeu sur ce PC, ou une recherche sans résultat
function emptyText() {
  if (state.collection) return 'Cette collection est vide. Ouvre un jeu et clique sur « Collections » pour l’y ranger.';
  const src = SOURCES[state.source];
  if (state.source === 'emu' && !state.games.some((g) => g.source === 'emu')) {
    return "Aucun jeu rétro pour l'instant. Ajoute ton dossier de ROMs dans les Réglages, rubrique Émulation.";
  }
  if (state.source === 'custom' && !state.games.some((g) => g.source === 'custom')) {
    return "Aucun jeu ajouté pour l'instant. Clique sur « Ajouter un jeu » pour ajouter un jeu installé sans launcher (Roblox, Soulframe…).";
  }
  if (src && !state.games.some((g) => g.source === state.source)) {
    return state.source === 'steam' || state.source === 'epic'
      ? `Aucun jeu ${src.name} trouvé sur ce PC. Vérifie le dossier dans les Réglages.`
      : `Aucun jeu ${src.name} installé sur ce PC pour l'instant. Installe un jeu avec ${src.via} : il apparaîtra ici tout seul.`;
  }
  return 'Aucun jeu ne correspond.';
}

function renderGrid(list, sel) {
  pills($('#sorts'), [['recent', 'Récents'], ['alpha', 'A → Z'], ['hours', 'Temps de jeu']], state.sort, (v) => { state.sort = v; render(); });
  if (!list.length) { $('#grid').replaceChildren(el('p', { class: 'empty grid-empty' }, emptyText())); return; }
  $('#grid').replaceChildren(...list.map((g) =>
    el('button', { type: 'button', class: 'card' + (g.installed ? '' : ' not-installed') + (g.key === sel?.key ? ' selected' : ''), onclick: () => { select(g.key); ($('.content').scrollHeight > $('.content').clientHeight ? $('.content') : window).scrollTo({ top: 0, behavior: 'smooth' }); } },
      art(g),
      el('span', { class: 'card-meta' }, el('span', {}, g.installed ? 'Installé' : 'Non installé'), el('span', {}, g.minutes ? `${hours(g.minutes)} h` : '')))));
}

function renderBanner() {
  const s = state.status, b = $('#banner');
  let msg = null;
  if (s.demo) msg = 'Aucun jeu trouvé sur cet ordinateur (Steam, Epic, Ubisoft, EA, Xbox, GOG) : voici des jeux de démonstration. Vérifie les dossiers dans les Réglages.';
  else if (s.steam?.api === 'error') msg = `Steam : ${s.steam.error}. Les jeux installés restent affichés.`;
  b.hidden = !msg;
  b.textContent = msg || '';
}

// ---------- Ambiance : fond flou + couleur tirée de l'image du jeu ----------
const ambience = { key: null, layer: 0, tints: new Map() };
const cssUrl = (u) => `url("${String(u).replace(/["\\\n]/g, encodeURIComponent)}")`;

function firstLoadable(urls) {
  return new Promise((resolve) => {
    let i = 0;
    const next = () => {
      if (i >= urls.length) return resolve(null);
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.onload = () => (img.naturalWidth > 60 ? resolve(urls[i]) : (i++, next()));
      img.onerror = () => { i++; next(); };
      img.src = urls[i];
    };
    next();
  });
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > .5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

// Couleur dominante « vivante » : moyenne pondérée par la saturation, sur une miniature 32×32
function extractTint(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 32;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, 32, 32);
        const px = ctx.getImageData(0, 0, 32, 32).data;
        let hx = 0, hy = 0, wsum = 0;
        for (let i = 0; i < px.length; i += 4) {
          const [h, sat, l] = rgbToHsl(px[i], px[i + 1], px[i + 2]);
          const w = sat * sat * (1 - Math.abs(l - .5) * 2);
          hx += Math.cos(h * Math.PI / 180) * w; hy += Math.sin(h * Math.PI / 180) * w; wsum += w;
        }
        if (wsum < 2) return resolve(null);
        resolve(((Math.atan2(hy, hx) * 180 / Math.PI) + 360) % 360);
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function applyTint(h) {
  const root = document.documentElement.style;
  root.setProperty('--tint', `hsl(${h} 70% 62%)`);
  root.setProperty('--tint-soft', `hsl(${h} 70% 62% / .28)`);
  root.setProperty('--tint-faint', `hsl(${h} 60% 55% / .12)`);
}

async function setAmbience(g) {
  if (!g || ambience.key === g.key) return;
  ambience.key = g.key;
  const urls = [...new Set(['hero', 'header', 'cover'].flatMap((k) => [].concat(g.images?.[k] || [])).filter(Boolean))];
  applyTint(ambience.tints.get(g.key) ?? hue(g.key));
  const url = urls.length ? await firstLoadable(urls) : null;
  if (ambience.key !== g.key) return;
  const layers = document.querySelectorAll('#backdrop .bd-layer');
  const next = layers[ambience.layer ^ 1], prev = layers[ambience.layer];
  const h = hue(g.key);
  next.style.backgroundImage = url ? cssUrl(url) : `radial-gradient(circle at 30% 20%, hsl(${h} 50% 30%), hsl(${(h + 40) % 360} 50% 8%))`;
  next.classList.add('on'); prev.classList.remove('on');
  ambience.layer ^= 1;
  if (url && !ambience.tints.has(g.key)) {
    const t = await extractTint(url);
    if (t != null) ambience.tints.set(g.key, t);
    if (ambience.key === g.key && t != null) applyTint(t);
  }
}

function render() {
  const list = visibleGames();
  const sel = selectedGame();
  const installed = state.games.filter((g) => g.installed).length;
  $('#count').textContent = `${state.games.length} jeux · ${installed} installés`;
  renderBanner();
  renderSidebar(list);
  renderTabs();
  if (state.view === 'home') { renderHome(); setAmbience(recentGames()[0] || sel); }
  else if (state.view === 'stats') { renderStatsView(); setAmbience(recentGames()[0] || sel); }
  else if (state.view === 'emu') { renderEmuView(); setAmbience(emuGames().find((g) => g.lastPlayed) || sel); }
  else setAmbience(sel);
  renderHero(sel);
  renderStats(sel);
  renderAchievements(sel);
  renderActivity(sel);
  renderWeek(sel);
  renderGrid(list, sel);
  renderDownloadBar();
}

// ---------- Jeux ajoutés à la main ----------
// replace : jeu ajouté dont le fichier a disparu, remplacé par le nouveau choix (même nom)
async function addGame(replace = null) {
  const pick = await api.customPick();
  if (!pick) return;
  const d = $('#add-game-dialog');
  $('#ag-name').value = replace?.title || pick.title || '';
  $('#ag-file').textContent = pick.file;
  $('#ag-tip').hidden = !/\\(versions?|version-[^\\]+)\\/i.test(pick.file) || !/\.exe$/i.test(pick.file);
  d.returnValue = '';
  d.onclose = async () => {
    const title = $('#ag-name').value.trim();
    if (d.returnValue !== 'ok' || !title) return;
    const key = await api.customAdd(pick.file, title);
    if (!key) return toast("Impossible d'ajouter ce fichier.");
    if (replace && replace.key !== key) await api.customRemove(replace.key);
    await load(false);
    select(key);
    toast(`${title} est dans ta bibliothèque. Tu peux lui choisir une image avec le bouton image.`);
  };
  d.showModal();
  $('#ag-name').select();
}

function askRemove(g) {
  const d = $('#confirm-uninstall');
  $('#cu-title').textContent = `Retirer ${g.title} de Hangar ?`;
  $('#cu-text').textContent = `Le jeu disparaît seulement de Hangar : il reste installé sur ton PC. Tu pourras l'ajouter à nouveau quand tu veux.`;
  const okBtn = d.querySelector('button[value="ok"]');
  const label = okBtn.textContent;
  okBtn.textContent = 'Retirer';
  d.returnValue = '';
  d.onclose = async () => {
    okBtn.textContent = label;
    if (d.returnValue !== 'ok') return;
    await api.customRemove(g.key);
    await load(false);
    toast(`${g.title} a été retiré de Hangar.`);
  };
  d.showModal();
}

$('#add-game').addEventListener('click', () => addGame());

// ---------- Joueurs en ligne (personnes qui ont Hangar ouvert en ce moment) ----------
async function refreshOnline() {
  let n = null;
  try { n = api.online ? await api.online() : null; } catch { /* hors ligne */ }
  const pill = $('#online-pill');
  if (!pill) return;
  pill.hidden = !n;
  if (n) $('#online-pill').dataset.n = nf.format(n);
  if (n) $('#online-n').textContent = n > 1 ? t('{n} joueurs en ligne', { n: nf.format(n) }) : t('{n} joueur en ligne', { n: nf.format(n) });
}
refreshOnline();
setInterval(refreshOnline, 2 * 60_000);

// ---------- Barre latérale de la bibliothèque (masquable, choix mémorisé) ----------
function setSidebar(collapsed, animate = true) {
  const layout = $('.layout');
  layout.classList.toggle('side-anim', animate);
  layout.classList.toggle('side-collapsed', collapsed);
  $('#side-close').setAttribute('aria-expanded', String(!collapsed));
  $('#side-open').setAttribute('aria-expanded', String(!collapsed));
  try { localStorage.setItem('hangar.sidebarCollapsed', collapsed ? '1' : '0'); } catch { /* stockage indisponible */ }
  if (!collapsed && animate) setTimeout(() => $('#search').focus({ preventScroll: true }), 300);
}
$('#side-close').addEventListener('click', () => setSidebar(true));
$('#side-open').addEventListener('click', () => setSidebar(false));
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'b' && state.view === 'library' && !document.querySelector('dialog[open]')) {
    e.preventDefault(); setSidebar(!$('.layout').classList.contains('side-collapsed'));
  }
});
try { if (localStorage.getItem('hangar.sidebarCollapsed') === '1') setSidebar(true, false); } catch { /* ignoré */ }

// ---------- Désinstallation ----------
function askUninstall(g) {
  const d = $('#confirm-uninstall');
  $('#cu-title').textContent = `Désinstaller ${g.title} ?`;
  $('#cu-text').textContent = g.source === 'steam'
    ? `Steam va s'ouvrir pour confirmer la désinstallation${g.sizeBytes ? ` et libérer ${size(g.sizeBytes)}` : ''}. Ton temps de jeu, tes succès et tes sauvegardes Steam Cloud sont conservés, et tu pourras réinstaller le jeu quand tu veux.`
    : g.source === 'epic'
      ? `Epic Games ne permet pas à une autre application de désinstaller un jeu. Le launcher Epic va s'ouvrir sur ta bibliothèque : clique sur « … » sous ${g.title}, puis sur « Désinstaller ».`
      : `${SOURCES[g.source]?.long || 'Ce launcher'} ne permet pas à une autre application de désinstaller un jeu. Les paramètres Windows vont s'ouvrir sur « Applications installées » : cherche ${g.title}, clique sur « … » puis sur « Désinstaller ».`;
  d.returnValue = '';
  d.onclose = async () => {
    if (d.returnValue !== 'ok') return;
    const r = await api.launch(g.key, 'uninstall');
    if (!r) return toast('Impossible de lancer la désinstallation de ce jeu.');
    toast(r === 'steam' ? `Confirme la désinstallation dans la fenêtre de Steam. Hangar se mettra à jour tout seul.`
      : r === 'windows' ? `Les paramètres Windows s'ouvrent : désinstalle ${g.title} depuis « Applications installées ».`
      : `Le launcher Epic s'ouvre : désinstalle ${g.title} depuis sa bibliothèque.`);
    watchUninstall(g.key);
  };
  d.showModal();
}

// Rafraîchit la bibliothèque toutes les 5 s pendant 3 min, jusqu'à ce que le jeu ne soit plus installé
let uninstallWatch = null;
function watchUninstall(key) {
  clearInterval(uninstallWatch);
  const start = Date.now();
  uninstallWatch = setInterval(async () => {
    await load(true);
    const g = state.games.find((x) => x.key === key);
    if (!g || !g.installed) { clearInterval(uninstallWatch); if (g) toast(`${g.title} a été désinstallé.`); }
    else if (Date.now() - start > 180000) clearInterval(uninstallWatch);
  }, 5000);
}

// ---------- Navigation Accueil / Bibliothèque ----------
function renderTabs() {
  document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-current', String(t.dataset.view === state.view)));
  $('#home').hidden = state.view !== 'home';
  $('#statsview').hidden = state.view !== 'stats';
  $('#emuview').hidden = state.view !== 'emu';
  // Sur l'accueil et les statistiques, la liste des jeux à gauche disparaît : la page prend toute la largeur
  $('.layout').classList.toggle('home-mode', state.view !== 'library');
  $('#library').hidden = state.view !== 'library';
}
function setView(v, doRender = true) {
  if (state.view === v) return;
  state.prevView = state.view;
  state.view = v;
  renderTabs();
  const box = v === 'home' ? $('#home') : v === 'stats' ? $('#statsview') : v === 'emu' ? $('#emuview') : $('#library');
  box.classList.remove('view-enter'); void box.offsetWidth; box.classList.add('view-enter');
  if (doRender) render();
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  // onglet Émulation : retour à la liste des jeux rétro
  if (t.dataset.view === 'emu') { state.emuClassic = false; if (state.emuSelected) { state.emuSelected = null; if (state.view === 'emu') renderEmuView(); } }
  setView(t.dataset.view);
}));

// ---------- Page Émulation ----------
// Jeux rétro des dossiers de ROMs : filtre par console, « Reprendre », grille de jaquettes.
// Un clic sur un jeu ouvre sa fiche dans la Bibliothèque.
const emuGames = () => state.games.filter((g) => g.source === 'emu');
const EMU_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const GEAR_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';

async function emuCreateFolder() {
  const r = await api.emu.createFolder();
  if (!r) return;
  if (r.error) return toast(`Impossible de créer le dossier : ${r.error}`);
  state.emuInfo = r.info;
  toast(`Dossier créé : ${r.root}. Range chaque jeu dans le dossier de sa console.`);
  await load(false);
  if (state.view === 'emu') renderEmuView();
}
async function emuAddFolder() {
  // Hangar relit la bibliothèque et prévient l'interface (« N nouveaux jeux dans ta bibliothèque »)
  await api.emu.addFolder();
}

// ----- Installation des émulateurs depuis Hangar -----
const EMU_INSTALLABLE = new Set(['retroarch', 'duckstation', 'pcsx2', 'ppsspp', 'dolphin', 'melonds', 'mgba', 'cemu', 'rpcs3', 'shadps4']);
const emuProgressText = (p) => (p ? `${p.text || 'Installation…'}${p.percent != null && p.phase === 'download' ? ` ${Math.round(p.percent * 100)} %` : ''}` : '');

// Bouton « Installer » (ou progression pendant l'installation)
function emuInstallButton(key, label, run, cls = 'btn btn-install') {
  const p = state.emuProgress[key];
  if (p) return el('button', { type: 'button', class: cls + ' btn-launching', 'aria-disabled': 'true' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), el('span', { 'data-emu-progress': key }, emuProgressText(p)));
  return el('button', { type: 'button', class: cls, onclick: run }, svg(ICONS.install), label);
}
// PS3 : RPCS3 s'ouvre pour installer le firmware officiel (une seule fois)
async function emuInstallFirmware(id) {
  if (await api.emu.open(id)) toast("RPCS3 s'ouvre : clique sur Fichier › Installer le firmware et choisis PS3UPDAT.PUP, téléchargé sur le site officiel de PlayStation. Ferme ensuite RPCS3 et clique sur Actualiser.");
  else toast("RPCS3 est introuvable.");
}
function emuMissingButton(g) {
  if (g.missingFirmware) return el('button', { type: 'button', class: 'btn btn-install', onclick: () => emuInstallFirmware(g.missingFirmware) }, svg(ICONS.install), g.missing);
  if (g.missingCore) return emuInstallButton('core:' + g.missingCore, g.missing, () => emuInstallCore(g.missingCore));
  if (g.missingEmu && EMU_INSTALLABLE.has(g.missingEmu)) return emuInstallButton(g.missingEmu, g.missing, () => emuInstall(g.missingEmu, g.missing.replace(/^Installer /, '')));
  return el('button', { type: 'button', class: 'btn btn-install', onclick: openEmuSettings }, svg(ICONS.install), g.missing || 'Émulateur manquant');
}
function refreshEmuUI() {
  if (state.view === 'emu') renderEmuView();
  else if (state.view === 'library') renderHero(selectedGame());
  else if (state.view === 'home') renderHome();
}
async function emuInstall(id, name) {
  if (state.emuProgress[id]) return;
  state.emuProgress[id] = { text: 'Préparation…', percent: null };
  refreshEmuUI();
  const r = await api.emu.install(id);
  delete state.emuProgress[id];
  if (r?.error) toast(`${name} n'a pas pu être installé : ${r.error}`);
  else { state.emuInfo = r.info; toast(`${name} est installé. Tes jeux sont prêts.`); }
  await load(false);
  refreshEmuUI();
}
async function emuInstallCore(core) {
  const key = 'core:' + core;
  if (state.emuProgress[key]) return;
  state.emuProgress[key] = { text: 'Préparation…', percent: null };
  refreshEmuUI();
  const r = await api.emu.installCore(core);
  delete state.emuProgress[key];
  if (r?.error) toast(`Le cœur ${core} n'a pas pu être ajouté : ${r.error}`);
  else { state.emuInfo = r.info; toast(`Cœur ${core} ajouté à RetroArch.`); }
  await load(false);
  refreshEmuUI();
}
// Progression : seul le texte du bouton change (pas de nouveau rendu de la page)
api.emu?.onProgress?.((p) => {
  if (!p?.id || p.phase === 'done' || p.phase === 'error' || !state.emuProgress[p.id]) return;
  state.emuProgress[p.id] = p;
  document.querySelectorAll(`[data-emu-progress="${p.id}"]`).forEach((e) => { e.textContent = emuProgressText(p); });
});

// Page Émulation = réglages de l'émulation (dossiers de ROMs, émulateurs).
// On joue depuis le Big Picture (onglet Émulation, ou bouton « Big Picture » de cette page).
function openEmuSettings() {
  if (typeof BP !== 'undefined' && BP.isOn()) BP.exit(true);
  state.emuClassic = true;
  if (state.view !== 'emu') setView('emu'); else renderEmuView();
}
async function emuRefreshInfo() {
  try { state.emuInfo = await api.emu.get(); state.emuInfoAt = Date.now(); } catch { /* ignore */ }
  if (state.view === 'emu') renderEmuView();
}
function emuFoldersSection() {
  const info = state.emuInfo;
  const folders = info?.folders || [];
  const after = async (p) => { const r = await p; if (r) { state.emuInfo = r.info || r; renderEmuView(); } };
  return section('Dossiers de ROMs',
    el('p', { class: 'muted small emu-note' }, 'Range chaque jeu dans le sous-dossier de sa console (SNES, PlayStation, GameCube…) : Hangar reconnaît la console et le lance avec le bon émulateur.'),
    el('ul', { class: 'emu-folders' }, folders.length ? folders.map((f) => el('li', {},
      el('svg-holder', {}, svg('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>')),
      el('code', {}, f),
      el('button', { type: 'button', class: 'pill', onclick: () => after(api.emu.removeFolder(f)) }, 'Retirer')))
      : [el('li', { class: 'muted small' }, 'Aucun dossier pour l\'instant.')]),
    el('div', { class: 'emu-actions' },
      el('button', { type: 'button', class: 'pill', onclick: emuCreateFolder }, svg(EMU_ICON), 'Créer un dossier ROMs'),
      el('button', { type: 'button', class: 'pill', onclick: () => after(api.emu.addFolder()) }, 'Ajouter un dossier existant')));
}
function emuEmulatorsSection() {
  const info = state.emuInfo;
  if (!info) return section('Émulateurs', el('p', { class: 'muted' }, 'Recherche des émulateurs…'));
  const after = async (p) => { const r = await p; if (r) { state.emuInfo = r; await load(false); renderEmuView(); } };
  return section('Émulateurs',
    el('p', { class: 'muted small emu-note' }, 'Hangar télécharge la dernière version officielle de chaque émulateur et la règle pour toi (manette comprise). Tu peux aussi indiquer un émulateur déjà installé.'),
    el('div', { class: 'emu-cards' }, info.emulators.map((e) => el('div', { class: 'emu-card-emu' + (e.path ? ' ok' : '') },
      el('span', { class: 'emu-ini', 'aria-hidden': 'true' }, e.name.slice(0, 2)),
      el('span', { class: 'emu-name' },
        el('b', {}, e.name),
        el('span', { class: 'muted small', title: e.systems.join(', ') }, e.systems.join(', ')),
        el('span', { class: 'small ' + (e.path ? 'ok' : 'muted'), title: e.path || '' }, e.path ? (e.chosen ? 'Choisi à la main' : 'Installé') : 'Pas installé')),
      el('span', { class: 'emu-btns' },
        !e.path && e.installable ? emuInstallButton(e.id, 'Installer', () => emuInstall(e.id, e.name), 'pill emu-install') : null,
        el('button', { type: 'button', class: 'pill', title: 'Indiquer où se trouve le programme', onclick: () => after(api.emu.pickExe(e.id)) }, e.path ? 'Changer' : 'Choisir…'),
        e.chosen ? el('button', { type: 'button', class: 'pill', title: 'Revenir à la détection automatique', onclick: () => after(api.emu.resetExe(e.id)) }, 'Auto') : null)))));
}

function renderEmuView() {
  const box = $('#emuview');
  // Big Picture (plein écran, manette) dès qu'il y a des jeux ; « Gérer » ouvre cette page de réglages
  if (!state.emuClassic && emuGames().length && typeof BP !== 'undefined') {
    if (!BP.isOn()) BP.enter(); else BP.refresh();
    return;
  }
  if (!state.emuInfo || (!Object.keys(state.emuProgress).length && Date.now() - (state.emuInfoAt || 0) > 5000)) {
    state.emuInfoAt = Date.now();
    emuRefreshInfo();
  }
  const all = emuGames();
  const st = state.status.emu || {};
  const emuCount = Object.values(st.emulators || {}).filter(Boolean).length;
  const consoles = new Set(all.map((g) => g.system)).size;
  box.replaceChildren(
    el('header', { class: 'sv-head emu-head' },
      el('div', {},
        el('span', { class: 'kicker' }, 'Émulation'),
        el('h1', {}, 'Réglages de l\'émulation'),
        el('p', { class: 'muted' }, all.length
          ? `${all.length} jeu${all.length > 1 ? 'x' : ''} · ${consoles} console${consoles > 1 ? 's' : ''} · ${emuCount} émulateur${emuCount > 1 ? 's' : ''} installé${emuCount > 1 ? 's' : ''}`
          : 'Ajoute ton dossier de ROMs et installe tes émulateurs : tes jeux s\'ouvriront ensuite en Big Picture.')),
      el('div', { class: 'emu-actions' },
        el('button', { type: 'button', class: 'btn btn-play', 'aria-disabled': String(!all.length), title: all.length ? '' : 'Aucun jeu rétro pour l\'instant',
          onclick: () => { if (!all.length) return; state.emuClassic = false; renderEmuView(); } },
        svg('<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>'), 'Jouer en Big Picture'))),
    emuFoldersSection(),
    emuEmulatorsSection(),
    el('p', { class: 'muted small' }, 'Hangar ne fournit ni ROM ni BIOS : utilise les copies de tes propres jeux et consoles.'));
}

// ---------- Page d'accueil ----------
const recentGames = () => state.games.filter((g) => g.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed);
const homeNews = { keys: '', items: null };

function greeting() {
  const h = new Date().getHours();
  const name = state.status.steam?.user?.name;
  const hello = h < 5 ? 'Bonne nuit' : h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir';
  return name ? `${hello}, ${name}` : hello;
}

function weekSummary() {
  const games = byKey();
  const perGame = new Map(), perDay = [];
  let total = 0, daysPlayed = 0;
  for (const d of state.week?.days || []) {
    const sessions = d.sessions.filter((s) => games.has(s.gameKey));
    const mins = sessions.reduce((t, s) => t + (s.minutes || 0), 0);
    if (sessions.length) daysPlayed++;
    total += mins;
    perDay.push({ date: d.date, mins });
    for (const s of sessions) perGame.set(s.gameKey, (perGame.get(s.gameKey) || 0) + (s.minutes || 0));
  }
  const top = [...perGame.entries()].sort((a, b) => b[1] - a[1])[0];
  const best = perDay.filter((d) => d.mins > 0).sort((a, b) => b.mins - a.mins)[0];
  return { total, daysPlayed, top: top ? { game: games.get(top[0]), mins: top[1] } : null, best, gamesCount: perGame.size };
}

function section(title, ...kids) {
  return el('section', { class: 'block home-block' }, el('div', { class: 'block-head' }, el('h2', {}, title)), ...kids);
}

function coverRow(list) {
  return el('div', { class: 'cover-row' }, list.map((g) =>
    el('button', { type: 'button', class: 'card' + (g.installed ? '' : ' not-installed'), onclick: () => select(g.key) },
      art(g),
      el('span', { class: 'card-meta' }, el('span', {}, g.title), el('span', {}, g.minutes ? `${hours(g.minutes)} h` : '')))));
}

function renderHome() {
  const box = $('#home');
  const recent = recentGames();
  const w = weekSummary();
  const nodes = [];

  // En-tête
  const sub = w.total ? `${duration(w.total)} de jeu ces 7 derniers jours, sur ${w.daysPlayed} jour${w.daysPlayed > 1 ? 's' : ''}.`
    : recent[0] ? `Ta dernière session : ${recent[0].title}, ${relative(recent[0].lastPlayed).toLowerCase()}.` : 'Toute ta bibliothèque, réunie ici.';
  nodes.push(el('header', { class: 'home-head' },
    el('h1', {}, greeting()),
    el('p', { class: 'muted' }, sub)));
  // Décembre et janvier : la rétrospective de l'année (wrapped.js)
  const wrBanner = typeof wrappedBanner === 'function' ? wrappedBanner() : null;
  if (wrBanner) nodes.push(wrBanner);

  // Reprendre
  const feat = recent.find((g) => g.installed) || recent[0] || state.games[0];
  if (feat) {
    const others = recent.filter((g) => g.key !== feat.key).slice(0, 4);
    const u = state.updates[feat.key];
    nodes.push(section('Reprendre',
      el('div', { class: 'resume' },
        el('div', { class: 'home-feature' },
          art(feat, ['hero', 'header', 'cover']),
          el('div', { class: 'feature-inner' },
            el('span', { class: 'kicker' }, `${SOURCES[feat.source]?.long || ''} · ${relative(feat.lastPlayed)}`),
            el('h3', {}, feat.title),
            el('span', { class: 'feature-meta' }, feat.minutes ? `${hours(feat.minutes)} h de jeu` : 'Pas encore de temps de jeu', u?.state ? ` · ${statusText(u)}` : ''),
            el('div', { class: 'hero-actions' }, actionButton(feat),
              el('button', { type: 'button', class: 'btn-ghost', 'aria-label': `Voir ${feat.title} dans la bibliothèque`, title: 'Voir la fiche', onclick: () => select(feat.key) },
                svg('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'))))),
        others.length ? el('div', { class: 'resume-list' }, others.map((g) =>
          el('button', { type: 'button', class: 'resume-item', onclick: () => select(g.key) },
            el('span', { class: 'resume-thumb' }, art(g, ['header', 'hero', 'cover'])),
            el('span', { class: 'resume-text' },
              el('span', { class: 'resume-title' }, g.title),
              el('span', { class: 'muted small' }, statusText(state.updates[g.key]) || (state.running.has(g.key) ? 'Lancé' : relative(g.lastPlayed))))))) : null)));
  }

  // Calendrier des sorties
  if (!state.status.demo) {
    const cal = el('div', { class: 'cal-wrap' });
    nodes.push(el('section', { class: 'block home-block' },
      el('div', { class: 'block-head' },
        el('div', {}, el('h2', {}, 'Calendrier des sorties'),
          el('p', { class: 'muted small section-sub', id: 'cal-sub' }, 'Les jeux qui viennent de sortir et ceux qui arrivent sur Steam.'))),
      cal));
    fillCalendar(cal);
  }

  // Ta semaine
  const stat = (k, v, extra) => el('div', { class: 'stat' }, el('span', { class: 'k' }, k), el('span', { class: 'v' }, v), extra ? el('span', { class: 'muted small' }, extra) : null);
  const installed = state.games.filter((g) => g.installed);
  const disk = installed.reduce((t, g) => t + (g.sizeBytes || 0), 0);
  nodes.push(section('Ta semaine', el('div', { class: 'stats' },
    stat('Temps de jeu', w.total ? duration(w.total) : '—', w.gamesCount ? `${w.gamesCount} jeu${w.gamesCount > 1 ? 'x' : ''} lancé${w.gamesCount > 1 ? 's' : ''}` : null),
    stat('Jeu le plus joué', w.top?.game?.title || '—', w.top?.mins ? duration(w.top.mins) : null),
    stat('Journée la plus active', w.best ? new Date(w.best.date + 'T12:00:00').toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric' }) : '—', w.best ? duration(w.best.mins) : null),
    stat('Jeux installés', String(installed.length), disk ? `${size(disk)} sur le disque` : null))));

  // Mises à jour
  const games = byKey();
  const upd = Object.entries(state.updates).filter(([k, u]) => u.state && games.has(k));
  if (upd.length) {
    nodes.push(section('Mises à jour', el('div', { class: 'upd-list' }, upd.map(([k, u]) => {
      const g = games.get(k);
      return el('div', { class: 'upd-item' },
        el('button', { type: 'button', class: 'resume-thumb', 'aria-label': g.title, onclick: () => select(g.key) }, art(g, ['header', 'cover'])),
        el('div', { class: 'upd-main' },
          el('span', { class: 'resume-title' }, g.title),
          el('span', { class: 'muted small' }, statusText(u)),
          u.state !== 'pending' ? el('span', { class: 'bar' + (u.state === 'paused' ? ' paused' : '') }, el('span', { style: `width: ${pct(u.progress).replace(' ', '')}` })) : null),
        actionButton(g));
    }))));
  }

  // Actualités de tes jeux
  const newsBox = el('div', { class: 'home-news' }, el('p', { class: 'muted' }, 'Chargement des actualités…'));
  const newsGames = recent.filter((g) => g.source === 'steam').slice(0, 5);
  if (newsGames.length && !state.status.demo) {
    nodes.push(section('Actualités de tes jeux', newsBox));
    fillHomeNews(newsBox, newsGames);
  }

  // Favoris
  const favs = state.games.filter((g) => g.favorite);
  if (favs.length) nodes.push(section('Favoris', coverRow(favs)));

  // À redécouvrir : installés mais pas lancés depuis 30 jours
  const month = Date.now() - 30 * 86400000;
  const forgotten = state.games.filter((g) => g.installed && (!g.lastPlayed || g.lastPlayed < month)).sort((a, b) => b.minutes - a.minutes).slice(0, 10);
  if (forgotten.length) nodes.push(section('À redécouvrir', el('p', { class: 'muted small section-sub' }, "Installés, mais pas lancés depuis plus d'un mois."), coverRow(forgotten)));

  box.replaceChildren(...nodes);
}

// ---------- Calendrier des sorties ----------
const releases = { data: null, at: 0, loading: null };
const HEART = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.2 0 3.6 1.2 5.3 3.1 1.7-1.9 3.1-3.1 5.3-3.1 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z"/></svg>';

let calPage = 1; // semaine affichée (gardée entre deux affichages)

async function fillCalendar(box) {
  const fresh = releases.data && Date.now() - releases.at < 3 * 3600000;
  // Le calendrier s'affiche tout de suite ; les jeux arrivent ensuite à leur place
  if (!fresh) renderCalendar(box, null);
  else return renderCalendar(box, releases.data);
  releases.loading ??= api.releases().catch(() => ({ games: [], error: 'network' }));
  const data = await releases.loading;
  releases.loading = null;
  if (!data.error || data.games?.length) { releases.data = data; releases.at = Date.now(); }
  if (box.isConnected) renderCalendar(box, data, true);
}

function renderCalendar(box, d, reveal = false) {
  const loading = !d;
  const sub = $('#cal-sub');
  if (sub && d?.wishlist) sub.textContent = 'Ta liste de souhaits Steam, plus les nouveautés et les jeux à venir.';
  if (reveal && d?.error && !d.games?.length) toast("Impossible de charger le calendrier des sorties pour l'instant.");

  // 5 semaines du lundi au dimanche : la semaine dernière, celle-ci et les 3 suivantes
  const now = new Date();
  const today = now.toLocaleDateString('sv-SE');
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) - 7);
  const byDate = new Map();
  for (const g of d?.games || []) { if (!byDate.has(g.date)) byDate.set(g.date, []); byDate.get(g.date).push(g); }

  const weeks = [];
  for (let w = 0; w < 5; w++) {
    const days = [];
    for (let k = 0; k < 7; k++) {
      const dt = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + w * 7 + k, 12);
      days.push(dt);
    }
    weeks.push(days);
  }
  const weekLabel = (days) => {
    const f = (x) => x.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' }).replace('.', '');
    return `${f(days[0])} – ${f(days[6])}`;
  };

  const pages = weeks.map((days) => el('div', { class: 'cal-page' }, days.map((dt) => {
    const date = dt.toLocaleDateString('sv-SE');
    const list = byDate.get(date) || [];
    const isToday = date === today;
    const label = isToday ? "Aujourd'hui" : `${dt.toLocaleDateString(LOCALE, { weekday: 'short' }).replace('.', '')} ${dt.toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit' })}`;
    return el('div', { class: 'cal-col' + (isToday ? ' today' : '') + (date < today ? ' past' : '') + (list.length ? '' : ' no-release'), 'data-date': date },
      el('div', { class: 'cal-day' }, el('span', {}, label)),
      loading ? el('div', { class: 'cal-items' }, el('div', { class: 'cal-scroll' }, [0, 1].map(() => el('span', { class: 'cal-skel', 'aria-hidden': 'true' }))))
        : list.length ? dayList(list) : el('div', { class: 'cal-items' }, el('div', { class: 'cal-empty' }, 'Aucune sortie')));
  })));

  let page = calPage;
  const track = el('div', { class: 'cal-track' }, pages);
  const title = el('span', { class: 'cal-week' });
  const dots = el('div', { class: 'cal-dots', role: 'tablist', 'aria-label': 'Semaines' }, weeks.map((days, i) =>
    el('button', { type: 'button', class: 'cal-dot', role: 'tab', 'aria-label': `Semaine du ${weekLabel(days)}`, onclick: () => go(i) })));
  const prev = el('button', { type: 'button', class: 'cal-arrow prev', 'aria-label': 'Semaine précédente', onclick: () => go(page - 1) },
    svg('<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>'));
  const next = el('button', { type: 'button', class: 'cal-arrow next', 'aria-label': 'Semaine suivante', onclick: () => go(page + 1) },
    svg('<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>'));
  function go(i) {
    page = Math.max(0, Math.min(weeks.length - 1, i));
    calPage = page;
    hideCalTip();
    track.style.transform = `translateX(${-page * 100}%)`;
    prev.disabled = page === 0;
    next.disabled = page === weeks.length - 1;
    dots.querySelectorAll('.cal-dot').forEach((b, k) => b.setAttribute('aria-selected', String(k === page)));
    title.textContent = page === 1 ? `Cette semaine · ${weekLabel(weeks[page])}` : page === 0 ? `Semaine dernière · ${weekLabel(weeks[page])}` : page === 2 ? `Semaine prochaine · ${weekLabel(weeks[page])}` : `Semaine du ${weekLabel(weeks[page])}`;
  }
  box.replaceChildren(
    el('div', { class: 'cal' + (loading ? ' loading' : '') + (reveal ? ' reveal' : ''), 'aria-busy': String(loading) },
      el('div', { class: 'cal-head' }, title), prev, el('div', { class: 'cal-viewport' }, track), next, dots));
  // pas d'animation de glissement quand on remplace le squelette par les jeux
  track.style.transition = 'none';
  go(page);
  requestAnimationFrame(() => { track.style.transition = ''; });
}

// Colonne d'un jour : 3 jeux visibles, le reste défile (molette ou flèches)
const CHEVRON = (d) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
function dayList(list) {
  const scroller = el('div', { class: 'cal-scroll', tabindex: list.length > 3 ? '0' : null, 'aria-label': list.length > 3 ? `${list.length} sorties, faire défiler` : null }, list.map((g) => calItem(g)));
  if (list.length <= 3) return el('div', { class: 'cal-items' }, scroller);
  const step = (dir) => {
    const item = scroller.querySelector('.cal-item');
    const h = item ? item.offsetHeight + 8 : 80;
    scroller.scrollBy({ top: dir * h, behavior: 'smooth' });
  };
  const up = el('button', { type: 'button', class: 'cal-vscroll up', 'aria-label': 'Jeux précédents', onclick: () => step(-1) }, svg(CHEVRON('M6 15l6-6 6 6')));
  const down = el('button', { type: 'button', class: 'cal-vscroll down', 'aria-label': 'Jeux suivants', onclick: () => step(1) }, svg(CHEVRON('M6 9l6 6 6-6')));
  const pos = el('span', { class: 'cal-pos' });
  const update = () => {
    const item = scroller.querySelector('.cal-item');
    const h = item ? item.offsetHeight + 8 : 80;
    const first = Math.round(scroller.scrollTop / h);
    up.disabled = scroller.scrollTop < 4;
    down.disabled = scroller.scrollTop + scroller.clientHeight > scroller.scrollHeight - 4;
    pos.textContent = `${first + 1}–${Math.min(list.length, first + 3)} sur ${list.length}`;
  };
  scroller.addEventListener('scroll', update, { passive: true });
  requestAnimationFrame(update);
  return el('div', { class: 'cal-items has-more' }, up, scroller, down, pos);
}

function calTipContent(g) {
  return el('span', { class: 'cal-tip-inner' },
    el('strong', {}, g.name),
    el('span', { class: 'cal-tip-date' }, `${g.date > new Date().toLocaleDateString('sv-SE') ? 'Sortie prévue' : 'Date de parution'} : ${g.dateText}`),
    g.description ? el('span', { class: 'cal-tip-desc' }, g.description) : g.description === undefined ? el('span', { class: 'cal-tip-desc muted' }, 'Chargement de la description…') : null,
    g.genres?.length ? el('span', { class: 'cal-tags' }, g.genres.map((t) => el('span', {}, t))) : null);
}

function calItem(g) {
  const urls = [...new Set([].concat(g.images || g.image || []).filter(Boolean))];
  const img = urls.length ? el('img', { alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null;
  if (img) {
    let k = 0;
    img.addEventListener('error', () => { k++; if (k < urls.length) img.src = urls[k]; else img.remove(); });
    img.addEventListener('load', () => { if (img.naturalWidth < 60) img.dispatchEvent(new Event('error')); });
    img.src = urls[0];
  }
  const a = el('a', { class: 'cal-item', href: g.url, target: '_blank', rel: 'noreferrer', 'aria-label': `${g.name}, ${g.dateText}` },
    img,
    el('span', { class: 'cal-name' }, g.name),
    g.wishlist ? el('span', { class: 'cal-wish', title: 'Dans ta liste de souhaits' }, svg(HEART)) : null);
  a._game = g;
  return a;
}

// Bulle d'info au survol : affichée hors du carrousel (qui la couperait), du côté où il y a de la place
let tipTimer = null;
const detailsCache = new Map();
function showCalTip(item) {
  clearTimeout(tipTimer);
  tipTimer = setTimeout(async () => {
    let box = $('#cal-tip');
    if (!box) { box = el('div', { id: 'cal-tip', class: 'cal-tip' }); document.body.append(box); }
    box._for = item;
    const place = () => {
      const r = item.getBoundingClientRect(), w = 320;
      const right = r.right + 12 + w <= window.innerWidth - 8;
      box.style.left = `${right ? r.right + 12 : Math.max(8, r.left - 12 - w)}px`;
      box.style.top = `${Math.min(Math.max(8, r.top - 6), window.innerHeight - box.offsetHeight - 8)}px`;
    };
    const g = item._game;
    const known = g.description !== undefined ? g : detailsCache.get(g.id);
    box.replaceChildren(calTipContent(known ? { ...g, description: known.description, genres: known.genres } : g));
    box.classList.add('on');
    place();
    if (!known && api.releaseDetails) {
      const d = await api.releaseDetails(g.id).catch(() => null);
      detailsCache.set(g.id, { description: d?.description || '', genres: d?.genres || [] });
      if (box.classList.contains('on') && box._for === item) { box.replaceChildren(calTipContent({ ...g, description: d?.description || '', genres: d?.genres || [] })); place(); }
    }
  }, 220);
  const b = $('#cal-tip'); if (b) b._for = item;
}
function hideCalTip() { clearTimeout(tipTimer); $('#cal-tip')?.classList.remove('on'); }
document.addEventListener('pointerover', (e) => { const it = e.target.closest?.('.cal-item'); if (it?._game) { const b = $('#cal-tip'); if (b) b._for = it; showCalTip(it); } });
document.addEventListener('pointerout', (e) => { const it = e.target.closest?.('.cal-item'); if (it && !it.contains(e.relatedTarget)) hideCalTip(); });
document.addEventListener('focusin', (e) => { const it = e.target.closest?.('.cal-item'); if (it?._game) showCalTip(it); else hideCalTip(); });
document.addEventListener('scroll', hideCalTip, true);

async function fillHomeNews(box, list) {
  const keys = list.map((g) => g.key).join();
  if (homeNews.keys !== keys) {
    homeNews.keys = keys;
    homeNews.items = null;
    const results = await Promise.all(list.map(async (g) => {
      if (!newsCache.has(g.key)) { const d = await api.news(g.id).catch(() => ({ items: [], error: true })); if (!d.error) newsCache.set(g.key, d); }
      return (newsCache.get(g.key)?.items || []).slice(0, 3).map((n) => ({ ...n, game: g }));
    }));
    if (homeNews.keys !== keys) return;
    homeNews.items = results.flat().sort((a, b) => b.date - a.date).slice(0, 6);
  }
  if (!homeNews.items) return;
  if (!homeNews.items.length) return box.replaceChildren(el('p', { class: 'muted' }, 'Aucune actualité récente pour tes derniers jeux.'));
  box.replaceChildren(...homeNews.items.map((n, i) => el('button', { type: 'button', class: 'news-card', onclick: () => openNews(homeNews.items, i) },
    el('span', { class: 'news-card-img' }, n.image ? el('img', { src: n.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }) : null, art(n.game, ['header', 'hero', 'cover'])),
    el('span', { class: 'news-card-body' },
      el('span', { class: 'news-src' }, `${n.game.title} · ${new Date(n.date).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' })}`),
      el('span', { class: 'news-card-title' }, n.title)))));
}

// ---------- Statistiques ----------
const statsState = { period: 'month', history: null, ach: new Map() };
const PERIODS = [['week', 'Semaine'], ['month', 'Mois'], ['year', 'Année'], ['all', 'Depuis le début']];
const PLAT_COLORS = { steam: '#5B95FF', epic: '#E8B04B', ea: '#F2706B', ubisoft: '#9AA4FF', xbox: '#5FD39A', gog: '#C77DFF', custom: '#8FA3B8', emu: '#FF8A5B' };
const dk = (d) => d.toLocaleDateString('sv-SE');
const dayAt = (d, n = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
const fromKey = (k) => new Date(k + 'T12:00:00');
const pcs = (x) => (LANG === 'en' ? `${x}%` : `${x} %`);
const sumVals = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const STAT_ICONS = {
  clock: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  avg: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/></svg>',
  pad: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="3"/><path d="M8 12h3M9.5 10.5v3M15 11.5h.01M17 13.5h.01"/></svg>',
  flame: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c1 3 4 4.5 4 8.5a4 4 0 0 1-8 0c0-2 1-3 1.5-4 .5 1.5 1.5 2 2 2C11 7 11 5 12 3z"/></svg>',
  trophy: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8"/></svg>'
};

function periodRange(p) {
  const today = dayAt(new Date());
  if (p === 'week') return { start: dayAt(today, -6), end: today };
  if (p === 'month') return { start: dayAt(today, -29), end: today };
  if (p === 'year') return { start: new Date(today.getFullYear(), today.getMonth() - 11, 1, 12), end: today };
  return { start: null, end: today };
}

// Toutes les statistiques d'une période, à partir de l'historique jour par jour et de la bibliothèque
function computeStats(p) {
  const H = statsState.history?.days || {};
  const since = statsState.history?.since || Object.keys(H).sort()[0] || null;
  const games = byKey();
  const r = periodRange(p);
  const startKey = r.start ? dk(r.start) : '0000-00-00', endKey = dk(r.end);
  const perGame = new Map(), perDay = new Map(), gameDays = new Map();
  for (const [d, m] of Object.entries(H)) {
    if (d < startKey || d > endKey) continue;
    let tot = 0;
    for (const [k, v] of Object.entries(m)) {
      if (!games.has(k) || !(v > 0)) continue;
      perGame.set(k, (perGame.get(k) || 0) + v); gameDays.set(k, (gameDays.get(k) || 0) + 1); tot += v;
    }
    if (tot > 0) perDay.set(d, tot);
  }
  const lifetime = state.games.reduce((t, g) => t + (g.minutes || 0), 0);
  const tracked = [...perDay.values()].reduce((a, b) => a + b, 0);
  // « Depuis le début » : le temps total des launchers (bien plus long que le suivi de Hangar)
  const all = p === 'all';
  const gameTotals = all ? new Map(state.games.filter((g) => g.minutes > 0).map((g) => [g.key, g.minutes])) : perGame;
  const total = all ? lifetime : tracked;

  // période précédente de même durée, seulement si le suivi la couvre
  let prevTotal = null;
  if (r.start && since) {
    const len = Math.round((r.end - r.start) / 86400000) + 1;
    const ps = p === 'year' ? new Date(r.start.getFullYear() - 1, r.start.getMonth(), 1, 12) : dayAt(r.start, -len);
    const pe = dayAt(r.start, -1);
    if (since <= dk(ps)) prevTotal = Object.entries(H).filter(([d]) => d >= dk(ps) && d <= dk(pe)).reduce((t, [, m]) => t + sumVals(m), 0);
  }

  // série de jours d'affilée (en cours : jusqu'à aujourd'hui ou hier) et record
  const played = new Set(Object.entries(H).filter(([, m]) => sumVals(m) > 0).map(([d]) => d));
  let streak = 0;
  for (let d = played.has(dk(new Date())) ? dayAt(new Date()) : dayAt(new Date(), -1); played.has(dk(d)); d = dayAt(d, -1)) streak++;
  let best = 0, run = 0, prev = null;
  for (const d of [...played].sort()) { run = prev && dk(dayAt(fromKey(prev), 1)) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; }

  // jours de la semaine
  const wd = Array.from({ length: 7 }, () => ({ mins: 0, n: 0 }));
  const from = r.start && since && since > startKey ? fromKey(since) : r.start || (since ? fromKey(since) : null);
  if (from) for (let d = dayAt(from); dk(d) <= endKey; d = dayAt(d, 1)) { const i = (d.getDay() + 6) % 7; wd[i].n++; wd[i].mins += perDay.get(dk(d)) || 0; }
  const favDay = wd.map((x, i) => ({ i, avg: x.n ? x.mins / x.n : 0, mins: x.mins })).sort((a, b) => b.mins - a.mins)[0];

  // première apparition de chaque jeu dans l'historique (nouveautés)
  const firstSeen = new Map();
  for (const d of Object.keys(H).sort()) for (const k of Object.keys(H[d])) if (!firstSeen.has(k)) firstSeen.set(k, d);
  const settle = since ? dk(dayAt(fromKey(since), 7)) : '9999';
  const discoveries = [...firstSeen.entries()].filter(([k, d]) => d > settle && games.has(k)).sort((a, b) => b[1].localeCompare(a[1]));
  const newInPeriod = discoveries.filter(([, d]) => d >= startKey).length;

  const bigDay = [...perDay.entries()].sort((a, b) => b[1] - a[1])[0] || null;
  const bigDayGame = bigDay ? Object.entries(H[bigDay[0]]).filter(([k]) => games.has(k)).sort((a, b) => b[1] - a[1])[0]?.[0] : null;
  const loyal = [...gameDays.entries()].sort((a, b) => b[1] - a[1] || (perGame.get(b[0]) || 0) - (perGame.get(a[0]) || 0))[0] || null;
  const spanDays = from ? Math.round((r.end - dayAt(from)) / 86400000) + 1 : 0;

  // plateformes
  const plats = new Map();
  for (const [k, m] of gameTotals) { const s = games.get(k)?.source || 'custom'; plats.set(s, (plats.get(s) || 0) + m); }

  return {
    p, r, since, H, games, perDay, perGame, gameTotals, total, prevTotal, lifetime,
    daysPlayed: perDay.size, avg: perDay.size ? tracked / perDay.size : 0,
    gamesCount: (all ? gameTotals : perGame).size, newInPeriod, streak, best,
    favDay, bigDay, bigDayGame, loyal, spanDays, discovery: discoveries[0] || null,
    top: [...gameTotals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6),
    plats: [...plats.entries()].sort((a, b) => b[1] - a[1])
  };
}

const fmtDay = (k, opts = { weekday: 'long', day: 'numeric', month: 'short' }) => fromKey(k).toLocaleDateString(LOCALE, opts).replace('.', '');
const hm = (m) => duration(Math.round(m));
const statTip = (date, mins, H, games) => {
  const names = Object.entries(H[date] || {}).filter(([k]) => games.has(k)).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => games.get(k).title);
  return [fmtDay(date, { weekday: 'short', day: 'numeric', month: 'short' }), mins ? hm(mins) : t('Pas joué'), names.join(', ')].filter(Boolean).join(' · ');
};

// Colonnes du graphique : un jour (semaine, mois) ou un mois (année, depuis le début)
function statsCols(s) {
  const cols = [];
  if (s.p === 'week' || s.p === 'month') {
    const today = dk(new Date());
    for (let d = dayAt(s.r.start); d <= s.r.end; d = dayAt(d, 1)) {
      const k = dk(d), m = s.perDay.get(k) || 0, we = d.getDay() === 0 || d.getDay() === 6;
      const label = s.p === 'week' ? d.toLocaleDateString(LOCALE, { weekday: 'short' }).replace('.', '')
        : (cols.length % 5 === 0 || k === today) ? String(d.getDate()) : '';
      cols.push({ m, label, cls: k === today ? 'today' : we ? 'we' : '', tip: statTip(k, m, s.H, s.games) });
    }
  } else {
    const end = new Date(s.r.end.getFullYear(), s.r.end.getMonth(), 1, 12);
    let start = s.p === 'year' ? new Date(end.getFullYear(), end.getMonth() - 11, 1, 12) : s.since ? new Date(fromKey(s.since).getFullYear(), fromKey(s.since).getMonth(), 1, 12) : end;
    if ((end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth() > 23) start = new Date(end.getFullYear(), end.getMonth() - 23, 1, 12);
    for (let d = start; d <= end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1, 12)) {
      const prefix = dk(d).slice(0, 7);
      const m = Object.entries(s.H).filter(([k]) => k.startsWith(prefix)).reduce((t2, [, v]) => t2 + Object.entries(v).filter(([g]) => s.games.has(g)).reduce((a, [, x]) => a + x, 0), 0);
      const name = d.toLocaleDateString(LOCALE, { month: 'short', year: d.getMonth() === 0 || d.getTime() === start.getTime() ? '2-digit' : undefined }).replace('.', '');
      cols.push({ m, label: name, cls: prefix === dk(new Date()).slice(0, 7) ? 'today' : '', tip: `${d.toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' })} · ${m ? hm(m) : t('Pas joué')}` });
    }
  }
  return cols;
}

// Chiffre qui défile de l'ancienne à la nouvelle valeur
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
function tween(node, to, fmt, ms = 650) {
  const from = Number(node._val) || 0;
  node._val = to;
  cancelAnimationFrame(node._raf);
  if (from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { node.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = (now) => {
    const x = Math.min(1, (now - t0) / ms);
    node.textContent = fmt(x === 1 ? to : from + (to - from) * easeOut(x));
    if (x < 1) node._raf = requestAnimationFrame(step);
  };
  node._raf = requestAnimationFrame(step);
}
// Remplace un contenu en fondu (sortie rapide, entrée en cascade)
function swap(box, nodes, animate) {
  if (!animate) { box.replaceChildren(...nodes); return; }
  clearTimeout(box._swap);
  box.classList.add('sv-out');
  box._swap = setTimeout(() => { box.replaceChildren(...nodes); box.classList.remove('sv-out'); box.classList.remove('sv-in'); void box.offsetWidth; box.classList.add('sv-in'); }, 140);
}

function paintBars(ui, s, animate) {
  const cols = statsCols(s);
  const daily = s.p === 'week' || s.p === 'month';
  ui.barsTitle.textContent = daily ? t('Temps de jeu par jour') : t('Temps de jeu par mois');
  ui.legend.hidden = !daily;
  ui.since.textContent = s.since && s.r.start && s.since > dk(s.r.start) ? t('suivi depuis le {d}', { d: fmtDay(s.since, { day: 'numeric', month: 'short' }) }) : '';
  const max = Math.max(60, ...cols.map((c) => c.m));
  const h = (c) => `${Math.max(c.m ? 3 : 1.5, (c.m / max) * 100)}%`;
  const same = ui.bars.children.length === cols.length;
  ui.bars.style.setProperty('--n', cols.length);
  ui.axis.style.setProperty('--n', cols.length);
  if (same) {
    // même nombre de colonnes : les barres changent de hauteur en douceur
    cols.forEach((c, i) => { const b = ui.bars.children[i]; b.className = 'sv-bar ' + c.cls; b.style.height = h(c); b.dataset.tip = c.tip; b.setAttribute('aria-label', c.tip); });
  } else {
    ui.bars.replaceChildren(...cols.map((c, i) => el('div', { class: 'sv-bar ' + c.cls + (animate ? ' grow' : ''), style: `height:${h(c)};--i:${i}`, 'data-tip': c.tip, tabindex: '0', 'aria-label': c.tip })));
  }
  ui.axis.replaceChildren(...cols.map((c) => el('span', {}, c.label)));
}

function paintDonut(ui, s, animate) {
  const tot = s.plats.reduce((a, [, m]) => a + m, 0);
  ui.donutWrap.hidden = !tot;
  ui.donutEmpty.hidden = !!tot;
  tween(ui.donutTotal, tot / 60, (v) => `${Math.round(v)} h`);
  // un arc par plateforme, gardé d'une période à l'autre : il glisse vers sa nouvelle taille
  let off = 25;
  const gap = s.plats.length > 1 ? 1.2 : 0;
  const seen = new Set();
  for (const [src, m] of s.plats) {
    seen.add(src);
    let c = ui.arcs.get(src);
    if (!c) {
      c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      for (const [k, v] of Object.entries({ cx: 21, cy: 21, r: 15.9, fill: 'none', stroke: PLAT_COLORS[src] || '#8FA3B8', 'stroke-width': 5 })) c.setAttribute(k, v);
      c.style.strokeDasharray = `0 100`; c.style.strokeDashoffset = off;
      ui.ring.append(c); ui.arcs.set(src, c);
      void c.getBoundingClientRect();
    }
    const pc = (m / tot) * 100;
    c.style.strokeDasharray = `${Math.max(pc - gap, .4)} ${100 - pc + gap}`;
    c.style.strokeDashoffset = off;
    off -= pc;
  }
  for (const [src, c] of ui.arcs) if (!seen.has(src)) { c.style.strokeDasharray = '0 100'; }
  swap(ui.plat, s.plats.map(([src, m], i) => el('li', { style: `--i:${i}` },
    el('span', { class: 'dot', style: `background:${PLAT_COLORS[src] || '#8FA3B8'}` }),
    el('span', {}, SOURCES[src]?.long || src),
    el('span', { class: 'h' }, hm(m), el('em', {}, pcs(Math.round((m / tot) * 100)))))), animate);
}

function topRows(s) {
  const max = s.top[0]?.[1] || 1;
  if (!s.top.length) return [el('p', { class: 'muted small' }, t('Aucun jeu lancé sur cette période.'))];
  return s.top.map(([k, m], i) => {
    const g = s.games.get(k);
    return el('button', { type: 'button', class: 'sv-tg' + (i === 0 ? ' first' : ''), style: `--i:${i}`, onclick: () => select(k) },
      el('span', { class: 'rk' }, String(i + 1)),
      el('span', { class: 'cv' }, art(g, ['header', 'hero', 'cover'])),
      el('span', { class: 'nm' }, el('b', {}, el('span', { class: 'ttl' }, g.title), el('span', { class: 'src' }, g.chip || SOURCES[g.source]?.chip || 'PC')),
        el('span', { class: 'sv-track' }, el('span', { style: `--w:${(m / max) * 100}%` }))),
      el('span', { class: 'hh' }, hm(m), el('small', {}, pcs(Math.round((m / (s.total || 1)) * 100)))));
  });
}

function recordItems(s, ach) {
  const rec = (k, v, sub, hl) => el('div', { class: 'sv-rec' + (hl ? ' hl' : '') }, el('span', { class: 'k' }, k), el('span', { class: 'v' }, v), sub ? el('span', { class: 's' }, sub) : null);
  const g = (k) => s.games.get(k)?.title || '—';
  const days = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  const items = [];
  if (s.bigDay) items.push(rec(t('Plus grosse journée'), hm(s.bigDay[1]), `${fmtDay(s.bigDay[0])}${s.bigDayGame ? ' · ' + g(s.bigDayGame) : ''}`, true));
  if (s.favDay?.mins) items.push(rec(t('Jour préféré'), t(days[s.favDay.i]), t('{d} en moyenne', { d: hm(s.favDay.avg) })));
  if (s.loyal) items.push(rec(t('Jeu le plus fidèle'), g(s.loyal[0]), t('joué {n} jours sur {m}', { n: s.loyal[1], m: s.spanDays || s.daysPlayed })));
  if (s.discovery) items.push(rec(t('Dernière découverte'), g(s.discovery[0]), t('1re session le {d}', { d: fmtDay(s.discovery[1], { day: 'numeric', month: 'short' }) })));
  if (ach?.rarest) items.push(rec(t('Succès le plus rare'), ach.rarest.name, `${g(ach.rarest.gameKey)} · ${achPercent(ach.rarest.percent)}`));
  items.push(rec(t('Depuis le début'), `${nf.format(Math.round(s.lifetime / 60))} h`, t('sur tous tes launchers')));
  return items.map((x, i) => { x.style.setProperty('--i', i); return x; });
}

function statsHeat(s) {
  const weeks = 26;
  const today = dayAt(new Date());
  const monday = dayAt(today, -((today.getDay() + 6) % 7) - (weeks - 1) * 7);
  const cells = [], months = [];
  let lastMonth = -1, playedDays = 0;
  for (let w = 0; w < weeks; w++) {
    const wStart = dayAt(monday, w * 7);
    if (wStart.getMonth() !== lastMonth) { months.push({ w, label: wStart.toLocaleDateString(LOCALE, { month: 'short' }).replace('.', '') }); lastMonth = wStart.getMonth(); }
    for (let d = 0; d < 7; d++) {
      const day = dayAt(monday, w * 7 + d), k = dk(day);
      const m = Object.entries(s.H[k] || {}).filter(([g]) => s.games.has(g)).reduce((a, [, v]) => a + v, 0);
      if (m) playedDays++;
      const lvl = !m ? '' : m < 60 ? ' l1' : m < 120 ? ' l2' : m < 240 ? ' l3' : ' l4';
      const future = day > today, before = s.since && k < s.since;
      cells.push(el('span', { class: 'sv-cell' + lvl + (future ? ' future' : '') + (before ? ' before' : ''), title: future ? null : statTip(k, m, s.H, s.games), style: `grid-column:${w + 1};grid-row:${d + 1}` }));
    }
  }
  const dayNames = [1, 3, 5, 7].map((i) => ({ i, n: dayAt(monday, i - 1).toLocaleDateString(LOCALE, { weekday: 'short' }).replace('.', '') }));
  return el('div', { class: 'sv-panel' },
    el('div', { class: 'sv-panel-head' }, el('h2', {}, t("Calendrier d'activité")),
      el('span', { class: 'muted small' }, playedDays > 1 ? t('6 derniers mois · {n} jours joués', { n: playedDays }) : t('6 derniers mois · {n} jour joué', { n: playedDays }))),
    el('div', { class: 'sv-heat' },
      el('div', { class: 'sv-months', style: `--w:${weeks}` }, months.map((m) => el('span', { style: `grid-column:${m.w + 1}` }, m.label))),
      el('div', { class: 'sv-days' }, dayNames.map((d) => el('span', { style: `grid-row:${d.i}` }, d.n))),
      el('div', { class: 'sv-cells', style: `--w:${weeks}` }, cells)),
    el('div', { class: 'sv-heat-foot' },
      el('span', {}, s.since ? t('Suivi par Hangar depuis le {d}', { d: fmtDay(s.since, { day: 'numeric', month: 'long', year: 'numeric' }) }) : ''),
      el('span', { class: 'sv-scale' }, t('Moins'), ...['', ' l1', ' l2', ' l3', ' l4'].map((l) => el('span', { class: 'sv-cell' + l })), t('Plus'))));
}

function statsLibrary() {
  const games = state.games;
  const installed = games.filter((g) => g.installed);
  const disk = installed.reduce((a, g) => a + (g.sizeBytes || 0), 0);
  const heavy = installed.filter((g) => g.sizeBytes).sort((a, b) => b.sizeBytes - a.sizeBytes)[0];
  const never = games.filter((g) => !g.minutes && !g.lastPlayed);
  const neverInstalled = never.filter((g) => g.installed).length;
  const platforms = new Set(games.map((g) => g.source)).size;
  const pc = games.length ? Math.round((never.length / games.length) * 100) : 0;
  const kpi = (k, v, d) => el('div', { class: 'sv-kpi' }, el('span', { class: 'k' }, k), el('span', { class: 'v' }, v), d ? el('span', { class: 'd' }, d) : null);
  return el('section', { class: 'sv-section' },
    el('h2', { class: 'sv-h2' }, t('Ta bibliothèque')),
    el('div', { class: 'sv-lib' },
      kpi(t('Jeux possédés'), nf.format(games.length), platforms > 1 ? t('sur {n} plateformes', { n: platforms }) : t('sur {n} plateforme', { n: platforms })),
      kpi(t('Installés'), nf.format(installed.length), disk ? t('{s} sur le disque', { s: size(disk) }) : null),
      kpi(t('Le plus lourd'), heavy ? heavy.title : '—', heavy ? size(heavy.sizeBytes) : null),
      kpi(t('Jamais lancés'), nf.format(never.length), t('{p} % de la bibliothèque', { p: pc })),
      el('div', { class: 'sv-kpi sv-backlog' },
        el('span', { class: 'k' }, t('Jeux en attente')),
        el('span', { class: 'sv-track big' }, el('span', { style: `width:${pc}%` })),
        el('p', {}, neverInstalled ? t('{n} installés sont prêts à jouer, sans jamais avoir été lancés.', { n: neverInstalled }) : t('Aucun jeu installé en attente : tu as tout essayé !')))));
}

async function loadStatsAchievements(s) {
  const keys = s.top.map(([k]) => k).concat([...s.gameTotals.keys()]).filter((k, i, a) => a.indexOf(k) === i && s.games.get(k)?.source === 'steam').slice(0, 15);
  const since = s.r.start ? new Date(s.r.start).setHours(0, 0, 0, 0) : 0;
  const id = `${s.p}|${keys.join()}`;
  const hit = statsState.ach.get(id);
  if (hit && (hit.loading || Date.now() - hit.at < 5 * 60000)) return hit.loading || hit.data;
  const loading = (api.statsAchievements ? api.statsAchievements(keys, since) : Promise.resolve({ status: 'none' })).catch(() => ({ status: 'error' }));
  statsState.ach.set(id, { loading });
  const data = await loading;
  statsState.ach.set(id, { data, at: Date.now() });
  return data;
}

// L'onglet se construit une fois ; changer de période ne met à jour que les données, avec des transitions
let statsUI = null;

function buildStatsView(s) {
  const kpi = (icon, k) => {
    const v = el('span', { class: 'v' }), d = el('span', { class: 'd' }, ' ');
    return { box: el('div', { class: 'sv-kpi' }, el('span', { class: 'k' }, svg(STAT_ICONS[icon]), k), v, d), v, d };
  };
  const ui = { arcs: new Map() };
  ui.kicker = el('div', { class: 'kicker sv-fade' });
  ui.pill = el('span', { class: 'sv-seg-pill', 'aria-hidden': 'true' });
  ui.segBtns = PERIODS.map(([id, label]) => el('button', { type: 'button', 'data-p': id, onclick: () => setStatsPeriod(id) }, t(label)));
  ui.seg = el('div', { class: 'sv-seg', role: 'group', 'aria-label': t('Période') }, ui.pill, ui.segBtns);
  ui.k = { time: kpi('clock', t('Temps de jeu')), avg: kpi('avg', t('Moyenne par jour')), games: kpi('pad', t('Jeux lancés')), streak: kpi('flame', t('Série en cours')), ach: kpi('trophy', t('Succès débloqués')) };

  ui.barsTitle = el('h2');
  ui.legend = el('div', { class: 'sv-legend' }, el('span', {}, el('i', { style: 'background:rgba(255,255,255,.3)' }), t('Semaine')), el('span', {}, el('i', { style: 'background:rgba(232,176,75,.55)' }), t('Week-end')), el('span', {}, el('i', { style: 'background:#F2B54A' }), t("Aujourd'hui")));
  ui.since = el('span', { class: 'muted small sv-since' });
  ui.bars = el('div', { class: 'sv-bars' });
  ui.axis = el('div', { class: 'sv-axis' });

  ui.ring = svg('<svg width="150" height="150" viewBox="0 0 42 42" aria-hidden="true"><circle cx="21" cy="21" r="15.9" fill="none" stroke="rgba(255,255,255,.06)" stroke-width="5"/></svg>');
  ui.donutTotal = el('b');
  ui.plat = el('ul', { class: 'sv-plat sv-fade' });
  ui.donutWrap = el('div', { class: 'sv-donut-wrap' }, el('div', { class: 'sv-donut' }, ui.ring, el('div', { class: 'c' }, el('div', {}, ui.donutTotal, el('span', {}, t('au total'))))), ui.plat);
  ui.donutEmpty = el('p', { class: 'muted small' }, t('Aucun temps de jeu sur cette période.'));

  ui.top = el('div', { class: 'sv-top sv-fade' });
  ui.recs = el('div', { class: 'sv-recs sv-fade' });
  ui.data = [
    el('section', { class: 'sv-row2' },
      el('div', { class: 'sv-panel' }, el('div', { class: 'sv-panel-head' }, ui.barsTitle, ui.since, ui.legend), ui.bars, ui.axis),
      el('div', { class: 'sv-panel' }, el('div', { class: 'sv-panel-head' }, el('h2', {}, t('Plateformes'))), ui.donutWrap, ui.donutEmpty)),
    el('section', { class: 'sv-row2b' },
      el('div', { class: 'sv-panel' }, el('div', { class: 'sv-panel-head' }, el('h2', {}, t('Jeux les plus joués')), el('span', { class: 'muted small' }, t('part du temps de jeu'))), ui.top),
      el('div', { class: 'sv-panel' }, el('div', { class: 'sv-panel-head' }, el('h2', {}, t('Tes records'))), ui.recs))
  ];
  ui.emptyText = el('p', { class: 'muted' });
  ui.empty = el('div', { class: 'sv-panel sv-empty' }, el('h2', {}, t('Pas encore de temps de jeu sur cette période')), ui.emptyText,
    el('button', { type: 'button', class: 'pill', onclick: () => setStatsPeriod('all') }, t('Voir depuis le début')));
  ui.heat = statsHeat(s);
  ui.lib = statsLibrary();
  ui.root = [
    el('div', { class: 'sv-head' }, el('div', {}, ui.kicker, el('h1', {}, t('Statistiques'))), el('div', { class: 'sv-head-r' }, wrYear() ? el('button', { type: 'button', class: 'wr-mini', onclick: () => openWrapped(wrYear()) }, t('Ton année {y}', { y: wrYear() })) : null, ui.seg)),
    el('section', { class: 'sv-kpis' }, Object.values(ui.k).map((x) => x.box)),
    ui.empty, ...ui.data, ui.heat, ui.lib
  ];
  return ui;
}

function placePill(ui, animate) {
  const b = ui.segBtns.find((x) => x.getAttribute('aria-pressed') === 'true');
  if (!b || !b.offsetWidth) return;
  ui.pill.classList.toggle('still', !animate);
  ui.pill.style.width = `${b.offsetWidth}px`;
  ui.pill.style.transform = `translateX(${b.offsetLeft - 4}px)`;
}

function applyStats(ui, s, animate) {
  const kick = s.p === 'week' ? t('7 derniers jours') : s.p === 'month' ? t('30 derniers jours') : s.p === 'year' ? t('12 derniers mois') : t('Toute ta bibliothèque');
  swap(ui.kicker, [kick], animate);
  ui.segBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.p === s.p)));
  requestAnimationFrame(() => placePill(ui, animate));

  // chiffres clés
  const delta = s.prevTotal ? Math.round(((s.total - s.prevTotal) / s.prevTotal) * 100) : null;
  const prevLabel = { week: t('vs la semaine d’avant'), month: t('vs les 30 jours d’avant'), year: t('vs l’année d’avant') }[s.p];
  const dash = (f) => (v) => (v >= .5 ? f(v) : '—');
  tween(ui.k.time.v, s.total, dash(hm));
  ui.k.time.d.replaceChildren(delta != null && s.total ? el('span', {}, el('span', { class: delta >= 0 ? 'up' : 'down' }, `${delta >= 0 ? '▲' : '▼'} ${pcs(Math.abs(delta))}`), ` ${prevLabel}`) : s.p === 'all' ? t('sur tous tes launchers') : ' ');
  tween(ui.k.avg.v, s.avg, dash(hm));
  ui.k.avg.d.textContent = s.daysPlayed ? (s.daysPlayed > 1 ? t('sur {n} jours joués', { n: s.daysPlayed }) : t('sur {n} jour joué', { n: s.daysPlayed })) : ' ';
  tween(ui.k.games.v, s.gamesCount, (v) => nf.format(Math.round(v)));
  ui.k.games.d.textContent = s.newInPeriod ? (s.newInPeriod > 1 ? t('dont {n} nouveaux', { n: s.newInPeriod }) : t('dont {n} nouveau', { n: s.newInPeriod })) : ' ';
  tween(ui.k.streak.v, s.streak, (v) => { const n = Math.round(v); return n > 1 ? t('{n} jours', { n }) : t('{n} jour', { n }); });
  ui.k.streak.d.textContent = s.best ? t('record : {n}', { n: s.best > 1 ? t('{n} jours', { n: s.best }) : t('{n} jour', { n: s.best }) }) : ' ';

  // période sans données : un message à la place des graphiques
  const noData = !s.daysPlayed && s.p !== 'all';
  ui.empty.hidden = !noData;
  ui.data.forEach((x) => { x.hidden = noData; });
  if (noData) {
    ui.emptyText.textContent = s.since
      ? t('Hangar compte ton temps de jeu jour par jour depuis le {d}. Les graphiques se remplissent au fil de tes parties.', { d: fmtDay(s.since, { day: 'numeric', month: 'long' }) })
      : t('Hangar commence à compter ton temps de jeu jour par jour. Les graphiques se remplissent au fil de tes parties.');
  } else {
    paintBars(ui, s, animate);
    paintDonut(ui, s, animate);
    swap(ui.top, topRows(s), animate);
    swap(ui.recs, recordItems(s, null), animate);
  }

  // succès Steam (réponse plus lente) : le chiffre et le succès le plus rare arrivent ensuite
  const { v, d } = ui.k.ach;
  if (!v._val) { v.textContent = '…'; d.textContent = t('Chargement…'); }
  const token = (ui.achToken = {});
  loadStatsAchievements(s).then((a) => {
    if (ui.achToken !== token || !v.isConnected) return;
    if (a?.status === 'ok') {
      tween(v, a.count, (x) => nf.format(Math.round(x)));
      d.textContent = a.rare ? (a.rare > 1 ? t('dont {n} rares (< 5 %)', { n: a.rare }) : t('dont {n} rare (< 5 %)', { n: a.rare })) : s.p === 'all' ? t('sur tes jeux les plus joués') : t('sur tes jeux Steam');
      if (a.rarest && !noData) swap(ui.recs, recordItems(s, a), false);
    } else if (a?.status === 'nokey') { v._val = 0; v.textContent = '—'; d.replaceChildren(el('a', { href: '#', onclick: (e) => { e.preventDefault(); openSettings(); } }, t('Ajoute ta clé Steam'))); }
    else { v._val = 0; v.textContent = '—'; d.textContent = t('Indisponible'); }
  });
}

function setStatsPeriod(p) {
  if (statsState.period === p && statsUI) return;
  statsState.period = p;
  if (statsUI?.root[0].isConnected && statsState.history) applyStats(statsUI, computeStats(p), true);
  else renderStatsView();
}

async function renderStatsView(refresh = false) {
  const box = $('#statsview');
  if (!statsState.history || refresh) {
    if (!box.childElementCount) box.replaceChildren(el('p', { class: 'muted' }, t('Calcul de tes statistiques…')));
    try { statsState.history = await api.history(); } catch { statsState.history = { days: {}, since: null }; }
  }
  if (state.view !== 'stats') return;
  const s = computeStats(statsState.period);
  // déjà affiché : on rafraîchit les données sur place (calendrier et bibliothèque compris)
  if (statsUI?.root[0].isConnected) {
    const heat = statsHeat(s), lib = statsLibrary();
    statsUI.heat.replaceWith(heat); statsUI.lib.replaceWith(lib);
    statsUI.heat = heat; statsUI.lib = lib;
    statsUI.root.splice(-2, 2, heat, lib);
    applyStats(statsUI, s, false);
    return;
  }
  statsUI = buildStatsView(s);
  box.replaceChildren(...statsUI.root);
  applyStats(statsUI, s, false);
}

// ---------- Chargement ----------
async function load(force = false) {
  const btn = $('#refresh');
  btn.classList.add('spin');
  try {
    const lib = await api.library(force);
    state.games = lib.games;
    state.status = lib.status;
    state.collections = await api.collections().catch(() => []);
    if (state.collection && !currentCollection()) state.collection = null;
    state.week = await api.week();
    statsState.history = null; // recalculé à l'affichage de l'onglet Statistiques
    state.updates = await api.updates().catch(() => ({}));
    if (!state.selected) state.selected = [...state.games].sort((a, b) => b.lastPlayed - a.lastPlayed)[0]?.key || null;
    render();
  } finally { btn.classList.remove('spin'); }
}

// ---------- Réglages ----------
async function openSettings() {
  const s = await api.getSettings();
  const f = $('#settings-form');
  f.steamPath.value = s.steamPath; f.steamPath.placeholder = s.defaults.steamPath;
  f.epicPath.value = s.epicPath; f.epicPath.placeholder = s.defaults.epicPath || 'Non disponible sur ce système';
  f.steamApiKey.value = s.steamApiKey;
  f.openAtLogin.checked = s.openAtLogin;
  f.hideWhilePlaying.checked = s.hideWhilePlaying !== false;
  f.querySelectorAll('input[name="lang"]').forEach((r) => { r.checked = r.value === (s.lang || LANG); });
  if (f.telemetry) f.telemetry.checked = s.telemetry !== false;
  const st = state.status.steam || {}, ep = state.status.epic || {};
  $('#steam-detected').className = 'small ' + (st.found ? 'ok' : 'warn');
  $('#steam-detected').textContent = st.found ? `Steam détecté${st.user ? ` · compte ${st.user.name}` : ''}` : 'Steam introuvable à cet emplacement.';
  $('#epic-detected').className = 'small ' + (ep.found ? 'ok' : 'warn');
  const mo = state.status.more || {};
  const moreTxt = [['ubisoft', 'Ubisoft Connect'], ['ea', 'EA app'], ['xbox', 'Xbox'], ['gog', 'GOG']].map(([k, n]) => `${n} : ${mo[k] || 0} jeu${(mo[k] || 0) > 1 ? 'x' : ''}`).join(' · ');
  if ($('#more-detected')) $('#more-detected').textContent = `Détectés automatiquement · ${moreTxt}`;
  $('#epic-detected').textContent = ep.found ? `Launcher Epic détecté · ${ep.count} jeu${ep.count > 1 ? 'x' : ''} installé${ep.count > 1 ? 's' : ''}` : 'Launcher Epic introuvable à cet emplacement.';
  $('#settings').showModal();
}


$('#settings-form').addEventListener('submit', async () => {
  const f = $('#settings-form');
  const lang = f.querySelector('input[name="lang"]:checked')?.value || LANG;
  await api.setSettings({ steamPath: f.steamPath.value, epicPath: f.epicPath.value, steamApiKey: f.steamApiKey.value, openAtLogin: f.openAtLogin.checked, hideWhilePlaying: f.hideWhilePlaying.checked, lang, telemetry: f.telemetry ? f.telemetry.checked : true });
  if (lang !== LANG) return; // Hangar se recharge dans la nouvelle langue
  load(true).then(() => refreshFriends());
});
$('#settings-cancel').addEventListener('click', () => $('#settings').close());
document.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', async () => {
  const p = await api.pickFolder();
  if (p) $('#settings-form')[b.dataset.pick].value = p;
}));
$('#open-settings').addEventListener('click', openSettings);
$('#refresh').addEventListener('click', () => load(true));

// ---------- Collections perso (« En cours », « À finir », « Coop avec potes »…) ----------
const COL_COLORS = [['#F5A632', 'Ambre'], ['#F87171', 'Rouge'], ['#FB923C', 'Orange'], ['#4ADE80', 'Vert'], ['#2DD4BF', 'Turquoise'],
  ['#60A5FA', 'Bleu'], ['#818CF8', 'Indigo'], ['#C084FC', 'Violet'], ['#F472B6', 'Rose'], ['#94A3B8', 'Gris']];
const COL_SUGGEST = [['#4ADE80', 'En cours', 'Playing'], ['#F5A632', 'À finir', 'Backlog'], ['#60A5FA', 'Coop avec potes', 'Co-op with friends'], ['#C084FC', 'Terminés', 'Completed']];
const colColor = (c) => (/^#[0-9a-f]{6}$/i.test(c?.color || '') ? c.color : '#F5A632');
const colDot = (c, size = '') => el('span', { class: `col-dot${size ? ` ${size}` : ''}`, style: `--dot:${colColor(c)}`, 'aria-hidden': 'true' });
const currentCollection = () => state.collections.find((c) => c.id === state.collection) || null;
const colCount = (c) => { const have = new Set(state.games.map((g) => g.key)); return c.games.filter((k) => have.has(k)).length; };

function showCollection(id) {
  state.collection = state.collection === id ? null : id;
  if (state.collection) { state.filter = 'all'; state.source = 'all'; }
  if (state.view !== 'library') setView('library', false);
  const first = visibleGames()[0];
  if (state.collection && first && !currentCollection().games.includes(state.selected)) state.selected = first.key;
  render();
}

function renderCollections() {
  const box = $('#collections');
  const head = el('div', { class: 'cols-h' },
    el('span', {}, 'Mes collections'),
    el('button', { type: 'button', class: 'cols-add', 'aria-label': 'Nouvelle collection', title: 'Nouvelle collection', onclick: () => editCollection() }, '+'));
  if (!state.collections.length) {
    box.replaceChildren(head,
      el('p', { class: 'cols-empty' }, 'Range tes jeux comme tu veux. Un clic pour commencer :'),
      el('div', { class: 'cols-suggest' }, ...COL_SUGGEST.map(([color, fr, en]) => {
        const n = LANG === 'en' ? en : fr;
        return el('button', { type: 'button', class: 'pill no-tr', onclick: async () => { state.collections = await api.saveCollection({ name: n, color }); render(); } }, colDot({ color }), n);
      })));
    return;
  }
  box.replaceChildren(head, ...state.collections.map((c) => el('div', { class: 'col-item' },
    el('button', { type: 'button', class: 'col-row', 'aria-pressed': String(state.collection === c.id), onclick: () => showCollection(c.id) },
      colDot(c), el('span', { class: 'col-n no-tr' }, c.name), el('span', { class: 'col-c' }, String(colCount(c)))),
    el('button', { type: 'button', class: 'col-more', 'aria-label': t('Options de « {c} »', { c: c.name }), title: 'Modifier ou supprimer', 'aria-haspopup': 'menu', onclick: (e) => openColOptions(c, e.currentTarget) },
      el('span', { 'aria-hidden': 'true' }, '⋯')))));
}

// Petit menu flottant (choix des collections d'un jeu, ou options d'une collection)
let popMenu = null;
function closePop() {
  if (!popMenu) return;
  popMenu.anchor.setAttribute('aria-expanded', 'false');
  popMenu.node.remove();
  document.removeEventListener('pointerdown', popMenu.outside, true);
  document.removeEventListener('keydown', popMenu.keys, true);
  const a = popMenu.anchor; popMenu = null;
  if (a.isConnected) a.focus();
}
function openPop(anchor, items, title) {
  closePop();
  const node = el('div', { class: 'col-pop', role: 'menu', 'aria-label': title }, title ? el('div', { class: 'col-pop-t', 'aria-hidden': 'true' }, title) : null, ...items);
  document.body.append(node);
  const r = anchor.getBoundingClientRect();
  const w = node.offsetWidth, h = node.offsetHeight;
  node.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  node.style.top = `${r.bottom + 8 + h > innerHeight - 8 ? Math.max(8, r.top - h - 8) : r.bottom + 8}px`;
  anchor.setAttribute('aria-expanded', 'true');
  const outside = (e) => { if (!node.contains(e.target) && !anchor.contains(e.target)) closePop(); };
  const keys = (e) => {
    const its = [...node.querySelectorAll('[role^="menuitem"]')];
    const i = its.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); its[(i + 1) % its.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); its[(i - 1 + its.length) % its.length]?.focus(); }
    else if (e.key === 'Tab') closePop();
  };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', keys, true);
  popMenu = { node, anchor, outside, keys };
  node.querySelector('[role^="menuitem"]')?.focus();
}

function openColMenu(g, anchor) {
  if (popMenu?.anchor === anchor) return closePop();
  const item = (c) => {
    const on = c.games.includes(g.key);
    return el('button', {
      type: 'button', class: 'col-pop-i', role: 'menuitemcheckbox', 'aria-checked': String(on),
      onclick: async (e) => {
        const b = e.currentTarget;
        state.collections = await api.toggleInCollection(c.id, g.key);
        const now = state.collections.find((x) => x.id === c.id)?.games.includes(g.key);
        b.setAttribute('aria-checked', String(!!now));
        b.querySelector('.cbx').textContent = now ? '✓' : '';
        renderSidebar(visibleGames());
        const cnt = anchor.querySelector('.col-count'); const n = state.collections.filter((x) => x.games.includes(g.key)).length;
        if (n && cnt) cnt.textContent = String(n); else if (n) anchor.append(el('span', { class: 'col-count' }, String(n))); else cnt?.remove();
      }
    }, el('span', { class: 'cbx', 'aria-hidden': 'true' }, on ? '✓' : ''), colDot(c), el('span', { class: 'no-tr' }, c.name));
  };
  openPop(anchor, [
    ...state.collections.map(item),
    el('button', { type: 'button', class: 'col-pop-i col-pop-new', role: 'menuitem', onclick: () => { closePop(); editCollection(null, g); } }, '＋ ', 'Nouvelle collection…'),
  ], t('Ranger {g} dans…', { g: g.title }));
}

function openColOptions(c, anchor) {
  if (popMenu?.anchor === anchor) return closePop();
  openPop(anchor, [
    el('button', { type: 'button', class: 'col-pop-i', role: 'menuitem', onclick: () => { closePop(); editCollection(c); } }, 'Modifier'),
    el('button', { type: 'button', class: 'col-pop-i col-pop-danger', role: 'menuitem', onclick: () => { closePop(); askDeleteCollection(c); } }, 'Supprimer'),
  ]);
}

// Création ou modification (nom + icône). « add » : jeu à ranger tout de suite dans la nouvelle collection.
function editCollection(c = null, add = null) {
  const d = $('#col-dialog');
  let color = colColor(c || { color: COL_COLORS[(state.collections.length) % COL_COLORS.length][0] });
  if (!COL_COLORS.some(([h]) => h === color)) color = COL_COLORS[0][0];
  $('#cd-title').textContent = t(c ? 'Modifier la collection' : 'Nouvelle collection');
  $('#cd-save').textContent = t(c ? 'Enregistrer' : 'Créer');
  $('#cd-name').value = c?.name || '';
  $('#cd-error').hidden = true;
  const box = $('#cd-colors');
  const paint = () => box.querySelectorAll('button').forEach((b) => { const on = b.dataset.c === color; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
  box.replaceChildren(...COL_COLORS.map(([hex, name]) => el('button', { type: 'button', role: 'radio', 'data-c': hex, 'aria-label': t(name), title: t(name), style: `--dot:${hex}`, onclick: () => { color = hex; paint(); } })));
  box.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const i = COL_COLORS.findIndex(([h]) => h === color);
    color = COL_COLORS[(i + (e.key === 'ArrowRight' ? 1 : COL_COLORS.length - 1)) % COL_COLORS.length][0];
    paint(); box.querySelector(`[data-c="${color}"]`).focus();
  };
  paint();
  $('#cd-cancel').onclick = () => d.close();
  $('#cd-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('#cd-name').value.trim();
    if (!name) { $('#cd-error').textContent = t('Donne un nom à ta collection.'); $('#cd-error').hidden = false; $('#cd-name').focus(); return; }
    if (state.collections.some((x) => x.id !== c?.id && x.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      $('#cd-error').textContent = t('Tu as déjà une collection avec ce nom.'); $('#cd-error').hidden = false; $('#cd-name').focus(); return;
    }
    state.collections = await api.saveCollection({ id: c?.id, name, color, add: add?.key });
    d.close();
    if (!c && add) toast(t('{g} est rangé dans « {c} ».', { g: add.title, c: name }));
    render();
  };
  d.showModal();
  $('#cd-name').focus();
}

function askDeleteCollection(c) {
  const d = $('#col-delete');
  $('#cdel-title').textContent = t('Supprimer « {c} » ?', { c: c.name });
  d.returnValue = '';
  d.onclose = async () => {
    if (d.returnValue !== 'ok') return;
    state.collections = await api.deleteCollection(c.id);
    if (state.collection === c.id) state.collection = null;
    render();
  };
  d.showModal();
}

// ---------- Recherche rapide (Ctrl+K) : un jeu ou une action depuis n'importe quelle page ----------
const quick = { items: [], sel: 0 };
const fold = (x) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Note d'un texte pour une recherche : début du titre > début d'un mot > initiales > n'importe où > lettres dans l'ordre
function qkScore(text, q) {
  const f = fold(text);
  if (!q) return { score: 1, at: -1 };
  if (f.startsWith(q)) return { score: 100, at: 0 };
  const words = [...f.matchAll(/[\p{L}\p{N}]+/gu)];
  const w = words.find((m) => m[0].startsWith(q));
  if (w) return { score: 80, at: w.index };
  const initials = words.map((m) => m[0][0]).join('');
  if (initials.startsWith(q.replace(/\s+/g, ''))) return { score: 70, at: -1 };
  const i = f.indexOf(q);
  if (i >= 0) return { score: 50, at: i };
  let k = 0;
  for (const c of f) if (c === q[k]) k++;
  return k === q.length && q.length > 2 ? { score: 20, at: -1 } : null;
}
// Titre avec la partie trouvée en surbrillance (les titres ne passent pas par la traduction)
function qkTitle(title, at, len) {
  if (at < 0 || !len) return el('span', { class: 'qk-t no-tr' }, title);
  return el('span', { class: 'qk-t no-tr' }, title.slice(0, at), el('mark', {}, title.slice(at, at + len)), title.slice(at + len));
}
const QK_ACTIONS = () => [
  { label: 'Accueil', hint: 'Va dans l’onglet Accueil', icon: '🏠', words: 'home accueil', run: () => setView('home') },
  { label: 'Bibliothèque', hint: 'Va dans l’onglet Bibliothèque', icon: '📚', words: 'library bibliotheque jeux', run: () => setView('library') },
  { label: 'Statistiques', hint: 'Va dans l’onglet Statistiques', icon: '📊', words: 'stats statistics statistiques', run: () => setView('stats') },
  { label: 'Nouvelle collection', hint: 'Range tes jeux comme tu veux', icon: '📁', words: 'collection new nouvelle creer', run: () => { setView('library'); editCollection(); } },
  ...(wrYear() ? [{ label: t('Ton année {y}', { y: wrYear() }), hint: 'Ta rétrospective de l’année sur Hangar', icon: '✨', words: 'wrapped annee year recap retrospective bilan', run: () => openWrapped(wrYear()) }] : []),
  { label: 'Ajouter un jeu', hint: 'Ajoute un jeu installé sans launcher', icon: '➕', words: 'add ajouter jeu', run: () => { setView('library'); addGame(); } },
  { label: 'Actualiser la bibliothèque', hint: 'Cherche les nouveaux jeux installés', icon: '🔄', words: 'refresh actualiser recharger', run: () => load(true) },
  { label: 'Donner mon avis', hint: 'Ouvre le formulaire', icon: '💬', words: 'feedback avis bug idee', run: () => openFeedback() },
  { label: 'Soutenir Hangar', hint: 'Ouvre la page Ko-fi de Hangar', icon: '💛', words: 'kofi ko-fi soutenir support don donate', run: () => window.open('https://ko-fi.com/hangarlauncher') },
  { label: 'Réglages', hint: 'Ouvre les réglages de Hangar', icon: '⚙️', words: 'settings reglages parametres options', run: () => openSettings() },
];

function qkGameAction(g) {
  if (state.running.has(g.key)) return { label: 'En jeu', run: () => select(g.key) };
  if (g.source === 'custom' && !g.installed) return { label: 'Voir la fiche', run: () => select(g.key) };
  if (g.installed) return { label: 'Jouer', play: true, run: () => (g.launchUrl || g.canPlay ? play(g) : select(g.key)) };
  return { label: 'Installer', run: () => (g.installUrl ? api.launch(g.key, 'install') : select(g.key)) };
}

function qkSearch(raw) {
  const q = fold(raw.trim());
  let games;
  if (!q) {
    games = state.games.filter((g) => g.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 5).map((g) => ({ g, at: -1 }));
  } else {
    games = state.games.map((g) => ({ g, m: qkScore(g.title, q) })).filter((x) => x.m)
      .sort((a, b) => b.m.score - a.m.score || b.g.lastPlayed - a.g.lastPlayed || b.g.minutes - a.g.minutes)
      .slice(0, 7).map((x) => ({ g: x.g, at: x.m.at }));
  }
  const actions = QK_ACTIONS().map((a) => {
    const label = t(a.label);
    const good = (m) => (m && m.score >= 50 ? m : null); // pas de lettres éparpillées pour les actions
    const m = q ? (good(qkScore(label, q)) || good(qkScore(a.words, q))) : null;
    return { a, label, at: m && fold(label).startsWith(q) ? 0 : -1, m };
  }).filter((x) => !q || x.m).slice(0, q ? 4 : 3);
  const cols = state.collections.map((c) => ({ c, m: q ? qkScore(c.name, q) : null }))
    .filter((x) => q && x.m && x.m.score >= 50).slice(0, 3).map((x) => ({ c: x.c, at: x.m.at }));
  return { q, games, actions, cols };
}

function qkRender() {
  const raw = $('#qk-input').value;
  const { q, games, actions, cols } = qkSearch(raw);
  const list = $('#qk-list');
  quick.items = [];
  const rows = [];
  const add = (node, run, alt) => {
    const i = quick.items.length;
    quick.items.push({ run, alt });
    node.id = `qk-${i}`;
    node.setAttribute('role', 'option');
    node.addEventListener('mousemove', () => { if (quick.sel !== i) qkSelect(i, false); });
    node.addEventListener('click', (e) => { e.preventDefault(); qkRun(i, e.ctrlKey); });
    rows.push(node);
  };
  if (games.length) {
    rows.push(el('div', { class: 'qk-h', role: 'presentation' }, q ? 'Jeux' : 'Récents'));
    for (const { g, at } of games) {
      const act = qkGameAction(g);
      const meta = [
        el('span', { class: 'qk-badge' }, SOURCES[g.source]?.name || ''),
        state.running.has(g.key) ? el('span', { class: 'qk-live' }, el('span', { class: 'live-dot', 'aria-hidden': 'true' }), 'En jeu')
          : g.source === 'custom' && !g.installed ? el('span', {}, 'Fichier introuvable')
          : !g.installed ? el('span', {}, 'Non installé')
          : g.minutes >= 60 ? el('span', {}, t('{h} h jouées', { h: Math.round(g.minutes / 60) }))
          : g.minutes > 0 ? el('span', {}, t('{m} min jouées', { m: g.minutes })) : null,
        g.installed && g.lastPlayed ? el('span', { class: 'qk-dim' }, `· ${LANG === 'fr' ? relative(g.lastPlayed).toLowerCase() : relative(g.lastPlayed)}`) : null,
      ];
      add(el('div', { class: 'qk-row' },
        el('span', { class: 'qk-art' }, art(g, ['header', 'cover'])),
        el('span', { class: 'qk-txt' }, qkTitle(g.title, at, q.length), el('span', { class: 'qk-m' }, meta)),
        el('span', { class: `qk-go${act.play ? ' play' : ''}` }, act.play ? svg(ICONS.play) : null, act.label, el('kbd', {}, '↵'))),
      act.run, () => select(g.key));
    }
  }
  if (cols.length) {
    rows.push(el('div', { class: 'qk-h', role: 'presentation' }, 'Collections'));
    for (const { c, at } of cols) {
      const open = () => { state.collection = null; showCollection(c.id); };
      add(el('div', { class: 'qk-row' },
        el('span', { class: 'qk-ico', 'aria-hidden': 'true' }, colDot(c, 'lg')),
        el('span', { class: 'qk-txt' }, qkTitle(c.name, at, q.length), el('span', { class: 'qk-m' }, t(colCount(c) === 1 ? '{n} jeu' : '{n} jeux', { n: colCount(c) }))),
        el('span', { class: 'qk-go' }, 'Ouvrir', el('kbd', {}, '↵'))),
      open, open);
    }
  }
  if (actions.length) {
    rows.push(el('div', { class: 'qk-h', role: 'presentation' }, 'Actions'));
    for (const { a, label, at } of actions) {
      add(el('div', { class: 'qk-row' },
        el('span', { class: 'qk-ico', 'aria-hidden': 'true' }, a.icon),
        el('span', { class: 'qk-txt' }, at === 0 ? el('span', { class: 'qk-t' }, el('mark', {}, label.slice(0, q.length)), label.slice(q.length)) : el('span', { class: 'qk-t' }, label), el('span', { class: 'qk-m' }, a.hint)),
        el('span', { class: 'qk-go' }, 'Ouvrir', el('kbd', {}, '↵'))),
      a.run, a.run);
    }
  }
  if (!rows.length) rows.push(el('div', { class: 'qk-empty' }, t('Aucun jeu ni action pour « {q} »', { q: raw.trim() })));
  list.replaceChildren(...rows);
  qkSelect(0, false);
}

function qkSelect(i, scroll = true) {
  const n = quick.items.length;
  if (!n) { $('#qk-input').removeAttribute('aria-activedescendant'); return; }
  quick.sel = (i + n) % n;
  document.querySelectorAll('#qk-list .qk-row').forEach((r, k) => { r.classList.toggle('sel', k === quick.sel); r.setAttribute('aria-selected', String(k === quick.sel)); });
  $('#qk-input').setAttribute('aria-activedescendant', `qk-${quick.sel}`);
  if (scroll) $(`#qk-${quick.sel}`)?.scrollIntoView({ block: 'nearest' });
}

function qkRun(i, alt = false) {
  const it = quick.items[i];
  if (!it) return;
  $('#quick').close();
  (alt ? it.alt : it.run)();
}

function openQuick() {
  const d = $('#quick');
  if (d.open) { $('#qk-input').select(); return; }
  if (document.querySelector('dialog[open]') || newsViewer.ui?.wrap.isConnected) return;
  $('#qk-input').value = '';
  qkRender();
  d.showModal();
  $('#qk-input').focus();
}
$('#qk-open').addEventListener('click', openQuick);
$('#qk-input').addEventListener('input', qkRender);
$('#qk-input').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); qkSelect(quick.sel + 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); qkSelect(quick.sel - 1); }
  else if (e.key === 'PageDown' || e.key === 'End' && e.ctrlKey) { e.preventDefault(); qkSelect(quick.items.length - 1); }
  else if (e.key === 'PageUp' || e.key === 'Home' && e.ctrlKey) { e.preventDefault(); qkSelect(0); }
  else if (e.key === 'Enter') { e.preventDefault(); qkRun(quick.sel, e.ctrlKey); }
});
// Clic à côté de la fenêtre : elle se ferme
$('#quick').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if ($('#quick').open) $('#quick').close(); else openQuick();
  }
});

// ---- Donner mon avis : formulaire envoyé par le site (mail), brouillon gardé tant qu'il n'est pas parti ----
const FB_DRAFT = 'hangar.feedbackDraft';
function fbKind() { return $('#feedback-dialog .fb-kinds [aria-checked="true"]')?.dataset.kind || 'idea'; }
function fbSetKind(kind) {
  for (const b of document.querySelectorAll('#feedback-dialog .fb-kinds .pill')) b.setAttribute('aria-checked', String(b.dataset.kind === kind));
}
function fbSaveDraft() {
  try { localStorage.setItem(FB_DRAFT, JSON.stringify({ kind: fbKind(), message: $('#fb-message').value, email: $('#fb-email').value })); } catch { /* sans stockage */ }
}
function fbError(msg) { const e = $('#fb-error'); e.textContent = msg || ''; e.hidden = !msg; }
function openFeedback() {
  const d = $('#feedback-dialog');
  try {
    const draft = JSON.parse(localStorage.getItem(FB_DRAFT) || 'null');
    if (draft) { fbSetKind(draft.kind); $('#fb-message').value = draft.message || ''; $('#fb-email').value = draft.email || ''; }
  } catch { /* brouillon illisible : formulaire vide */ }
  fbError('');
  d.showModal();
  $('#fb-message').focus();
}
$('#feedback-btn').addEventListener('click', openFeedback);
$('#fb-cancel').addEventListener('click', () => { fbSaveDraft(); $('#feedback-dialog').close(); });
$('#feedback-dialog').addEventListener('cancel', fbSaveDraft);
$('#feedback-dialog .fb-kinds').addEventListener('click', (e) => {
  const b = e.target.closest('.pill'); if (b) { fbSetKind(b.dataset.kind); fbSaveDraft(); }
});
$('#feedback-dialog .fb-kinds').addEventListener('keydown', (e) => {
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const all = [...document.querySelectorAll('#feedback-dialog .fb-kinds .pill')];
  const i = all.findIndex((b) => b.dataset.kind === fbKind());
  const next = all[(i + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length];
  fbSetKind(next.dataset.kind); next.focus(); e.preventDefault();
});
$('#fb-message').addEventListener('input', () => { fbError(''); fbSaveDraft(); });
$('#fb-email').addEventListener('input', () => { fbError(''); fbSaveDraft(); });
$('#fb-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const message = $('#fb-message').value.trim();
  const email = $('#fb-email').value.trim();
  if (message.length < 5) { fbError(t('Écris au moins quelques mots.')); $('#fb-message').focus(); return; }
  if (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) { fbError(t("Cette adresse e-mail n'a pas l'air valide.")); $('#fb-email').focus(); return; }
  if ($('#fb-website').value) return;
  const send = $('#fb-send');
  send.disabled = true; send.textContent = t('Envoi…');
  const res = await api.sendFeedback({ kind: fbKind(), message, email, withInfo: $('#fb-info').checked })
    .catch(() => ({ ok: false, error: 'server' }));
  send.disabled = false; send.textContent = t('Envoyer');
  if (res.ok) {
    try { localStorage.removeItem(FB_DRAFT); } catch { /* sans stockage */ }
    $('#fb-message').value = ''; fbSetKind('idea');
    $('#feedback-dialog').close();
    toast(t('Merci ! Ton message est bien parti.'));
    return;
  }
  fbSaveDraft();
  fbError(t(res.error === 'offline' ? 'Pas de connexion à Internet. Ton message est gardé, réessaie plus tard.'
    : res.error === 'rate-limited' ? "Trop de messages d'un coup. Réessaie dans une heure."
    : res.error === 'too-short' ? 'Écris au moins quelques mots.'
    : "L'envoi n'a pas marché. Ton message est gardé, réessaie dans un moment."));
});

$('#search').addEventListener('input', (e) => { state.query = e.target.value; render(); });

// ---------- Mise à jour de Hangar ----------
const UPD_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>';
const RESTART_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
let lastUpdErr = null;
// Libellé long, et une version courte affichée quand la fenêtre est étroite
const updLabel = (long, short) => [el('span', { class: 'upd-long' }, long), el('span', { class: 'upd-short' }, short)];
function renderAppUpdate(u) {
  const b = $('#app-update');
  if (!b || !u) return;
  b.hidden = !['available', 'downloading', 'ready'].includes(u.status);
  b.className = 'app-update ' + u.status;
  b.style.setProperty('--p', `${u.percent || 0}%`);
  if (u.status === 'available') { b.replaceChildren(svg(UPD_ICON), ...updLabel(`Mise à jour ${u.version}`, 'Mise à jour')); b.title = `Hangar ${u.version} est disponible : clique pour la télécharger`; }
  else if (u.status === 'downloading') { b.replaceChildren(el('span', { class: 'ring', 'aria-hidden': 'true' }), ...updLabel(`Téléchargement ${u.percent || 0} %`, `${u.percent || 0} %`)); b.title = 'Téléchargement de la mise à jour'; }
  else if (u.status === 'ready') { b.replaceChildren(svg(RESTART_ICON), ...updLabel('Redémarrer et installer', 'Redémarrer')); b.title = `Hangar ${u.version} est prêt : redémarre pour l'installer`; }
  if (u.failed && u.error && u.error !== lastUpdErr) {
    toast(/sha512|checksum/i.test(u.error)
      ? 'La mise à jour téléchargée est invalide (fichiers de la release incohérents). Réessaie plus tard.'
      : `La mise à jour n'a pas pu être téléchargée : ${u.error}`);
  }
  lastUpdErr = u.error;
}
// Nouveautés : le texte de la release GitHub, nettoyé (seules les balises de mise en forme sont gardées)
const NOTE_TAGS = new Set(['P', 'UL', 'OL', 'LI', 'STRONG', 'B', 'EM', 'I', 'H1', 'H2', 'H3', 'H4', 'BR', 'HR', 'CODE', 'A', 'BLOCKQUOTE']);
function cleanNotes(html) {
  const src = new DOMParser().parseFromString(String(html || ''), 'text/html').body;
  const copy = (node, out) => {
    for (const n of node.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) { out.append(n.textContent); continue; }
      if (n.nodeType !== Node.ELEMENT_NODE) continue;
      if (['SCRIPT', 'STYLE', 'IMG', 'IFRAME', 'VIDEO'].includes(n.tagName)) continue;
      if (!NOTE_TAGS.has(n.tagName)) { copy(n, out); continue; }
      const e = document.createElement(n.tagName);
      if (n.tagName === 'A') {
        const href = n.getAttribute('href') || '';
        if (/^https:\/\//.test(href)) { e.href = href; e.target = '_blank'; e.rel = 'noreferrer'; }
      }
      copy(n, e);
      out.append(e);
    }
  };
  const frag = document.createDocumentFragment();
  copy(src, frag);
  return frag;
}
function showWhatsNew(u) {
  const d = $('#whats-new');
  $('#wn-title').textContent = `Quoi de neuf dans Hangar ${u.version}`;
  const box = $('#wn-notes');
  const notes = cleanNotes(u.notes);
  if (notes.textContent.trim()) box.replaceChildren(notes);
  else box.replaceChildren(el('p', {}, 'Améliorations et corrections pour rendre Hangar plus rapide et plus fiable.'));
  box.scrollTop = 0;
  d.returnValue = '';
  d.showModal();
  d.addEventListener('close', () => { if (d.returnValue === 'update') api.appUpdate.download(); }, { once: true });
}

$('#open-diag')?.addEventListener('click', () => api.openDiagnostic());

// ---------- Présentation au premier lancement ----------
const ob = { step: 0, max: 2 };
function obFound() {
  const n = (src) => state.games.filter((g) => g.source === src && (g.installed || src === 'steam' || src === 'epic')).length;
  const parts = [['steam', 'Steam'], ['epic', 'Epic'], ['ubisoft', 'Ubisoft'], ['ea', 'EA'], ['xbox', 'Xbox'], ['gog', 'GOG']]
    .map(([k, label]) => [label, n(k)]).filter(([, c]) => c > 0);
  const total = state.games.length;
  $('#ob-found').replaceChildren(...(total && !state.status.demo
    ? [el('span', {}, el('b', {}, String(total)), ` jeu${total > 1 ? 'x' : ''} trouvé${total > 1 ? 's' : ''}`), ...parts.map(([l, c]) => el('span', {}, `${l} · ${c}`))]
    : [el('span', {}, 'Aucun jeu trouvé pour l\'instant : vérifie les dossiers dans les Réglages.')]));
}
function obShow(step) {
  ob.step = Math.max(0, Math.min(ob.max, step));
  document.querySelectorAll('.ob-step').forEach((s) => { s.hidden = Number(s.dataset.step) !== ob.step; });
  document.querySelectorAll('.ob-steps i').forEach((d, i) => d.classList.toggle('on', i <= ob.step));
  $('#ob-back').hidden = ob.step === 0;
  $('#ob-skip').hidden = ob.step === ob.max;
  $('#ob-next').textContent = ob.step === ob.max ? "C'est parti !" : ob.step === 1 && !$('#ob-key').value.trim() ? 'Plus tard' : 'Suivant';
}
async function obFinish() {
  $('#onboarding').close();
  await api.setSettings({ onboarded: true });
}
async function obSaveKey() {
  const key = $('#ob-key').value.trim();
  if (!key) return true;
  if (!/^[0-9A-Fa-f]{32}$/.test(key)) {
    const m = $('#ob-key-msg'); m.className = 'small ob-key-msg warn';
    m.textContent = 'Cette clé ne ressemble pas à une clé Steam (32 caractères, chiffres et lettres de A à F).';
    return false;
  }
  await api.setSettings({ steamApiKey: key });
  const m = $('#ob-key-msg'); m.className = 'small ob-key-msg ok'; m.textContent = 'Clé enregistrée ✓ Ta bibliothèque se complète en arrière-plan.';
  load(true).then(() => { refreshFriends?.(); });
  return true;
}
async function openOnboarding() {
  obFound();
  const s = await api.getSettings();
  $('#ob-key').value = s.steamApiKey || '';
  $('#ob-key-msg').textContent = s.steamApiKey ? 'Une clé est déjà enregistrée ✓' : '';
  $('#ob-key-msg').className = 'small ob-key-msg' + (s.steamApiKey ? ' ok' : '');
  obShow(0);
  $('#onboarding').showModal();
  $('#ob-next').focus();
}
$('#ob-next').addEventListener('click', async () => {
  if (ob.step === 1 && !(await obSaveKey())) return;
  if (ob.step === ob.max) return obFinish();
  obShow(ob.step + 1);
});
$('#ob-back').addEventListener('click', () => obShow(ob.step - 1));
$('#ob-skip').addEventListener('click', obFinish);
$('#ob-key').addEventListener('input', () => { $('#ob-key-msg').textContent = ''; obShow(ob.step); });
$('#onboarding').addEventListener('cancel', (e) => { e.preventDefault(); obFinish(); }); // Échap = passer
$('#replay-onboarding')?.addEventListener('click', () => { $('#settings').close(); openOnboarding(); });

// ---------- Boutons de fenêtre ----------
document.querySelectorAll('.win-btn').forEach((b) => b.addEventListener('click', async () => {
  const st = await api.windowAction?.(b.dataset.win);
  if (st) document.body.classList.toggle('maximized', st.maximized);
}));
api.onWindowState?.((st) => document.body.classList.toggle('maximized', st.maximized));


// ---------- Amis Steam ----------
const friendsState = { data: null, open: false };
const FRIEND_LABEL = { online: 'En ligne', away: 'Absent', busy: 'Occupé' };
function friendRow(f) {
  const sub = f.state === 'playing' ? f.game : f.state === 'offline'
    ? (f.lastOnline ? `Vu ${relative(f.lastOnline).toLowerCase()}` : 'Hors ligne')
    : FRIEND_LABEL[f.state] || 'En ligne';
  return el('button', { type: 'button', class: 'friend', 'data-state': f.state, title: `Discuter avec ${f.name} dans Steam`,
    onclick: () => api.openFriend(f.id, 'chat'),
    oncontextmenu: (e) => { e.preventDefault(); api.openFriend(f.id, 'profile'); } },
    el('span', { class: 'friend-avatar' }, f.avatar ? el('img', { src: f.avatar, alt: '', loading: 'lazy' }) : el('img', { alt: '' })),
    el('span', { class: 'friend-text' }, el('span', { class: 'friend-name' }, f.name), el('span', { class: 'friend-sub' }, sub)));
}
function renderFriends() {
  const d = friendsState.data;
  const list = d?.friends || [];
  const playing = list.filter((f) => f.state === 'playing');
  const online = list.filter((f) => f.state !== 'offline' && f.state !== 'playing');
  const offline = list.filter((f) => f.state === 'offline');
  // bulle : visages des amis en jeu puis en ligne
  const faces = [...playing, ...online].slice(0, 3);
  $('#friends-faces').replaceChildren(...(faces.length ? faces.map((f) => el('img', { src: f.avatar || '', alt: '' }))
    : [el('span', { class: 'ff-empty' }, svg('<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/></svg>'))]));
  const count = $('#friends-count');
  count.className = playing.length ? 'live' : '';
  count.textContent = d?.status !== 'ok' ? '' : playing.length ? `${playing.length} en jeu` : `${online.length} en ligne`;
  $('#friends-sub').textContent = d?.status === 'ok' ? `${playing.length + online.length} en ligne sur ${list.length}` : '';
  $('#friends-bubble').setAttribute('aria-label', d?.status === 'ok' ? `Amis : ${playing.length} en jeu, ${online.length} en ligne` : 'Amis');

  const body = $('#friends-body');
  if (!d) { body.replaceChildren(el('p', { class: 'friends-empty' }, 'Chargement de tes amis…')); return; }
  if (d.status === 'nokey') {
    body.replaceChildren(el('div', { class: 'friends-empty' },
      el('p', { style: 'margin:0' }, "Pour voir tes amis Steam et ce qu'ils jouent, ajoute ta clé API Steam dans les Réglages."),
      el('button', { type: 'button', class: 'pill', onclick: () => { toggleFriends(false); openSettings(); } }, 'Ouvrir les Réglages')));
    return;
  }
  if (d.status === 'private') { body.replaceChildren(el('p', { class: 'friends-empty' }, "Steam ne partage pas ta liste d'amis. Dans Steam : Profil, Modifier le profil, Paramètres de confidentialité, puis mets « Visibilité de ma liste d'amis » sur « tout le monde ».")); return; }
  if (d.status === 'nouser') { body.replaceChildren(el('p', { class: 'friends-empty' }, 'Connecte-toi à Steam sur ce PC pour voir tes amis.')); return; }
  if (d.status === 'error' && !list.length) { body.replaceChildren(el('p', { class: 'friends-empty' }, "Impossible de joindre Steam pour l'instant. Nouvel essai dans une minute.")); return; }
  if (!list.length) { body.replaceChildren(el('p', { class: 'friends-empty' }, "Aucun ami dans ta liste Steam pour l'instant.")); return; }
  const group = (title, items) => items.length ? el('section', { class: 'friends-group' }, el('h3', {}, `${title} · ${items.length}`), ...items.map(friendRow)) : null;
  const off = offline.length ? el('details', { class: 'friends-group' }, el('summary', {}, `Hors ligne · ${offline.length}`), ...offline.map(friendRow)) : null;
  body.replaceChildren(...[group('En jeu', playing), group('En ligne', online), off].filter(Boolean));
}
async function refreshFriends() {
  if (!api.friends) return;
  try { friendsState.data = await api.friends(); } catch { /* garde l'ancienne liste */ }
  renderFriends();
}
function toggleFriends(force) {
  friendsState.open = force ?? !friendsState.open;
  $('#friends-panel').hidden = !friendsState.open;
  $('#friends-bubble').setAttribute('aria-expanded', String(friendsState.open));
  if (friendsState.open) refreshFriends();
}
$('#friends-bubble').addEventListener('click', () => toggleFriends());
$('#friends-close').addEventListener('click', () => toggleFriends(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && friendsState.open && !document.querySelector('dialog[open]')) toggleFriends(false); });
renderFriends();
refreshFriends();
setInterval(() => { if (document.visibilityState === 'visible') refreshFriends(); }, 60_000);

if (api.appUpdate) {
  api.appUpdate.onChange(renderAppUpdate);
  api.appUpdate.state().then((u) => { renderAppUpdate(u); const v = $('#app-version'); if (v) v.textContent = `Version ${u.current}`; });
  $('#app-update').addEventListener('click', async () => {
    const u = await api.appUpdate.state();
    if (u.status === 'available') showWhatsNew(u);
    else if (u.status === 'ready') api.appUpdate.install();
  });
  $('#check-update').addEventListener('click', async () => {
    const btn = $('#check-update');
    btn.textContent = 'Recherche…';
    const u = await api.appUpdate.check();
    if (!u.enabled) toast("Les mises à jour ne fonctionnent que dans l'appli installée.");
    else if (u.status === 'available' || u.status === 'ready' || u.status === 'downloading') toast(`Hangar ${u.version} est disponible : utilise le bouton en haut à droite.`);
    else if (u.error) toast(`Recherche impossible : ${u.error}`);
    else toast('Hangar est à jour.');
    btn.textContent = 'Rechercher une mise à jour';
  });
}

if (api.info) api.info().then((i) => {
  if (!i.preview) return;
  $('#preview-badge').hidden = false;
  $('#preview-badge').title = `Version d'aperçu ${i.version} : rien n'est installé, tes données sont une copie`;
  document.title = 'Hangar — Aperçu';
});

// Retour au premier plan après une partie : on rafraîchit tout de suite (temps de jeu, état « Jouer »)
if (api.onGameEnded) api.onGameEnded((key) => {
  state.running.delete(key);
  load(true).then(pollUpdates);
  const g = state.games.find((x) => x.key === key);
  if (g) toast(`Bon retour ! Fin de la partie sur ${g.title}.`);
});

// Un jeu installé, désinstallé ou ajouté au compte : la bibliothèque se met à jour toute seule
if (api.onLibraryChanged) api.onLibraryChanged(async () => {
  const before = new Set(state.games.filter((g) => g.installed).map((g) => g.key));
  await load(false);
  const added = state.games.filter((g) => g.installed && !before.has(g.key));
  if (added.length === 1) toast(`${added[0].title} est maintenant dans ta bibliothèque.`);
  else if (added.length > 1) toast(`${added.length} nouveaux jeux dans ta bibliothèque.`);
});

// Prévient Hangar quand l'accueil est vraiment prêt (bibliothèque, calendrier et images affichés) :
// c'est à ce moment que l'écran de chargement s'efface et que la fenêtre apparaît
async function signalReady() {
  try {
    if (releases.loading) await Promise.race([releases.loading, new Promise((r) => setTimeout(r, 4000))]);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const imgs = [...document.querySelectorAll('img')].filter((i) => !i.complete && i.getBoundingClientRect().top < innerHeight).slice(0, 40);
    await Promise.race([Promise.all(imgs.map((i) => i.decode().catch(() => {}))), new Promise((r) => setTimeout(r, 3000))]);
  } finally { api.ready?.(); }
}

load().then(async () => {
  pollUpdates();
  await signalReady();
  // Premier lancement : présentation de Hangar (une seule fois)
  try { const s = await api.getSettings(); if (!s.onboarded && !state.status.demo) setTimeout(openOnboarding, 1700); } catch { /* ignore */ }
}, () => api.ready?.());
