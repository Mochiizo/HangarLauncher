'use strict';
/* global api, state, el, t, art, nf, LANG, LOCALE, SOURCES, byKey, setView, toast, $ */
// Chargé avant app.js (l'Accueil affiche son bandeau dès le premier rendu) : n'utilise app.js que dans ses fonctions.
// ---------- Ton année sur Hangar : la rétrospective de chaque joueur, façon « Wrapped » ----------
// Tout est calculé sur le PC, à partir de l'historique jour par jour que Hangar garde (temps de jeu par jeu).
// Disponible en décembre pour l'année en cours, et en janvier pour l'année qui vient de finir.

const WR_MIN_DAYS = 3, WR_MIN_MINUTES = 60;
const wrYear = (now = new Date()) => (now.getMonth() === 11 ? now.getFullYear() : now.getMonth() === 0 ? now.getFullYear() - 1 : null);
const wrH = (m) => Math.round(m / 60);
const wrDay = (key) => new Date(`${key}T12:00:00`);
const wrDate = (key, opts = { day: 'numeric', month: 'long' }) => wrDay(key).toLocaleDateString(LOCALE, opts);
const WEEKDAYS_FR = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const WEEKDAYS_EN = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// Toutes les statistiques de l'année, ou null s'il n'y a pas assez de parties
function wrappedData(year, history) {
  const H = history?.days || {};
  const games = byKey();
  const perGame = new Map(), gameDays = new Map(), perDay = new Map(), firstSeen = new Map();
  for (const d of Object.keys(H).sort()) for (const k of Object.keys(H[d])) if (!firstSeen.has(k)) firstSeen.set(k, d);
  for (const [d, m] of Object.entries(H)) {
    if (!d.startsWith(`${year}-`)) continue;
    let tot = 0;
    for (const [k, v] of Object.entries(m)) {
      if (!games.has(k) || !(v > 0)) continue;
      perGame.set(k, (perGame.get(k) || 0) + v); gameDays.set(k, (gameDays.get(k) || 0) + 1); tot += v;
    }
    if (tot > 0) perDay.set(d, tot);
  }
  const total = [...perDay.values()].reduce((a, b) => a + b, 0);
  if (perDay.size < WR_MIN_DAYS || total < WR_MIN_MINUTES) return null;

  const top = [...perGame.entries()].sort((a, b) => b[1] - a[1]).map(([key, minutes]) => ({ game: games.get(key), minutes, days: gameDays.get(key) || 0 }));
  const daysSorted = [...perDay.keys()].sort();
  // plus grosse journée, et le jeu qui l'a remplie
  const [bigDayKey, bigDayMin] = [...perDay.entries()].sort((a, b) => b[1] - a[1])[0];
  const bigDayGame = games.get(Object.entries(H[bigDayKey]).filter(([k]) => games.has(k)).sort((a, b) => b[1] - a[1])[0]?.[0]);
  // plus longue série de jours d'affilée
  let streak = 0, run = 0, prev = null;
  for (const d of daysSorted) {
    const next = prev ? new Date(wrDay(prev).getTime() + 86400000).toLocaleDateString('sv-SE') : null;
    run = next === d ? run + 1 : 1; streak = Math.max(streak, run); prev = d;
  }
  // jour de la semaine préféré, part du week-end
  const wd = Array(7).fill(0);
  for (const [d, m] of perDay) wd[(wrDay(d).getDay() + 6) % 7] += m;
  const favWeekday = wd.indexOf(Math.max(...wd));
  const weekendShare = (wd[5] + wd[6]) / total;
  // plateformes
  const plats = new Map();
  for (const { game, minutes } of top) plats.set(game.source, (plats.get(game.source) || 0) + minutes);
  const platforms = [...plats.entries()].sort((a, b) => b[1] - a[1]).map(([source, minutes]) => ({ source, minutes, share: minutes / total }));
  // découvertes : jeux lancés pour la première fois cette année (après la première semaine de suivi)
  const since = history.since || daysSorted[0];
  const settle = new Date(wrDay(since).getTime() + 7 * 86400000).toLocaleDateString('sv-SE');
  const discoveries = [...firstSeen.entries()].filter(([k, d]) => d.startsWith(`${year}-`) && d > settle && perGame.has(k))
    .sort((a, b) => a[1].localeCompare(b[1])).map(([k, d]) => ({ game: games.get(k), day: d }));
  // mois le plus joué (seulement si l'année suivie couvre plusieurs mois)
  const months = new Map();
  for (const [d, m] of perDay) months.set(d.slice(0, 7), (months.get(d.slice(0, 7)) || 0) + m);
  const favMonth = months.size >= 3 ? [...months.entries()].sort((a, b) => b[1] - a[1])[0][0] : null;

  const data = {
    year, total, daysPlayed: perDay.size, gamesPlayed: perGame.size, top, top5: top.slice(0, 5),
    bigDay: { day: bigDayKey, minutes: bigDayMin, game: bigDayGame }, streak, favWeekday, weekendShare,
    platforms, discoveries, favMonth,
    since: since && since.startsWith(`${year}-`) && since > `${year}-01-07` ? since : null,
    name: state.status.steam?.user?.name || null,
  };
  data.persona = wrPersona(data);
  return data;
}

// Profil de joueur : le premier trait qui ressort vraiment
function wrPersona(d) {
  const first = d.top[0];
  const emu = d.platforms.find((p) => p.source === 'emu')?.share || 0;
  const share = first.minutes / d.total;
  if (emu >= 0.2) return { id: 'retro', title: 'Le Nostalgique', text: t('{p} % de ton temps sur les consoles d’avant. Les classiques ne meurent jamais.', { p: Math.round(emu * 100) }) };
  if (share >= 0.5) return { id: 'loyal', title: 'Le Fidèle', text: t('Un jeu, une passion : {g} a eu {p} % de ton temps de jeu.', { g: first.game.title, p: Math.round(share * 100) }) };
  if (d.bigDay.minutes >= 300) return { id: 'marathon', title: 'Le Marathonien', text: t('Ta plus grosse journée : {h} h de jeu. Rien ne t’arrête.', { h: nf.format(Math.round(d.bigDay.minutes / 6) / 10) }) };
  if (d.streak >= 7) return { id: 'regular', title: 'Le Régulier', text: t('{n} jours de jeu d’affilée. La constance, c’est ton truc.', { n: d.streak }) };
  if (d.gamesPlayed >= 12) return { id: 'explorer', title: 'L’Explorateur', text: t('{n} jeux différents lancés. Tu ne tiens pas en place.', { n: d.gamesPlayed }) };
  if (d.weekendShare >= 0.6) return { id: 'weekend', title: 'Le Joueur du week-end', text: t('{p} % de ton temps de jeu le samedi et le dimanche.', { p: Math.round(d.weekendShare * 100) }) };
  return { id: 'balanced', title: 'L’Équilibré', text: t('Un peu de tout, un peu tous les jours : ton année de jeu est bien dosée.') };
}

// ---------- Affichage plein écran, diapo par diapo ----------
const wr = { data: null, i: 0, slides: [], timer: null, paused: false, root: null };
const WR_SLIDE_MS = 6500;

function wrCount(node, to, fmt = (v) => nf.format(Math.round(v))) {
  const start = performance.now(), dur = 1100;
  const step = (now) => {
    const k = Math.min(1, (now - start) / dur), e = 1 - (1 - k) ** 3;
    node.textContent = fmt(to * e);
    if (k < 1 && node.isConnected) requestAnimationFrame(step);
  };
  node.textContent = fmt(0);
  requestAnimationFrame(step);
}

function wrCover(g, cls = '') {
  const box = el('div', { class: `wr-cover no-tr ${cls}` }, art(g, ['cover', 'header']));
  return box;
}

function wrSlides(d) {
  const S = [];
  const hoursTotal = d.total / 60;
  const weekday = (LANG === 'en' ? WEEKDAYS_EN : WEEKDAYS_FR)[d.favWeekday];
  const first = d.top[0];

  // 1. Ouverture
  S.push({ theme: 'intro', node: el('div', { class: 'wr-center' },
    el('div', { class: 'wr-kicker' }, d.name ? t('{n}, voici', { n: d.name }) : t('Voici')),
    el('h1', { class: 'wr-mega' }, t('Ton année')),
    el('div', { class: 'wr-year' }, String(d.year)),
    el('p', { class: 'wr-sub' }, t('sur Hangar')),
    d.since ? el('p', { class: 'wr-note' }, t('Depuis que Hangar suit ton temps de jeu, le {d}.', { d: wrDate(d.since) })) : null) });

  // 2. Temps total
  const big = el('span', {});
  const equiv = hoursTotal >= 48 ? t('soit {n} jours entiers, sans dormir', { n: nf.format(Math.floor(hoursTotal / 24)) })
    : t('soit l’équivalent de {n} films', { n: nf.format(Math.max(1, Math.round(hoursTotal / 2))) });
  S.push({ theme: 'time', node: el('div', { class: 'wr-center' },
    el('div', { class: 'wr-kicker' }, t('Cette année, tu as joué')),
    el('div', { class: 'wr-number' }, big, el('small', {}, ' h')),
    el('p', { class: 'wr-sub' }, equiv),
    el('p', { class: 'wr-note' }, t('{d} jours de jeu · {g} jeux différents', { d: d.daysPlayed, g: d.gamesPlayed }))),
  enter: () => wrCount(big, hoursTotal, (v) => nf.format(Math.round(v))) });

  // 3. Le jeu de l'année
  S.push({ theme: 'top1', bg: first.game, node: el('div', { class: 'wr-split' },
    wrCover(first.game, 'wr-cover-xl'),
    el('div', {},
      el('div', { class: 'wr-kicker' }, t('Ton jeu de l’année')),
      el('h2', { class: 'wr-title no-tr' }, first.game.title),
      el('p', { class: 'wr-sub' }, t('{h} h de jeu, sur {d} jours', { h: nf.format(Math.round(first.minutes / 6) / 10), d: first.days })),
      el('p', { class: 'wr-note' }, t('{p} % de ton année de jeu', { p: Math.round((first.minutes / d.total) * 100) })))) });

  // 4. Top 5
  if (d.top5.length >= 3) {
    S.push({ theme: 'top5', node: el('div', { class: 'wr-col' },
      el('div', { class: 'wr-kicker' }, t('Tes jeux les plus joués')),
      el('ol', { class: 'wr-top' }, ...d.top5.map((x, i) => el('li', { style: `--i:${i}` },
        el('span', { class: 'wr-rank' }, String(i + 1)),
        wrCover(x.game, 'wr-cover-s'),
        el('span', { class: 'wr-top-t no-tr' }, x.game.title),
        el('span', { class: 'wr-top-h' }, `${nf.format(Math.round(x.minutes / 6) / 10)} h`))))) });
  }

  // 5. Records
  S.push({ theme: 'records', node: el('div', { class: 'wr-col' },
    el('div', { class: 'wr-kicker' }, t('Tes records')),
    el('div', { class: 'wr-tiles' },
      el('div', { class: 'wr-tile', style: '--i:0' }, el('b', {}, `${nf.format(Math.round(d.bigDay.minutes / 6) / 10)} h`),
        el('span', {}, t('ta plus grosse journée, le {d}', { d: wrDate(d.bigDay.day) })),
        d.bigDay.game ? el('small', { class: 'no-tr' }, d.bigDay.game.title) : null),
      el('div', { class: 'wr-tile', style: '--i:1' }, el('b', {}, String(d.streak)), el('span', {}, t(d.streak > 1 ? 'jours de jeu d’affilée' : 'jour de jeu d’affilée'))),
      el('div', { class: 'wr-tile', style: '--i:2' }, el('b', { class: 'wr-cap' }, weekday), el('span', {}, t('ton jour préféré pour jouer'))),
      d.favMonth ? el('div', { class: 'wr-tile', style: '--i:3' }, el('b', { class: 'wr-cap' }, wrDay(`${d.favMonth}-15`).toLocaleDateString(LOCALE, { month: 'long' })), el('span', {}, t('ton mois le plus joué'))) : null)) });

  // 6. Plateformes
  if (d.platforms.length) {
    const p0 = d.platforms[0];
    S.push({ theme: 'platforms', node: el('div', { class: 'wr-col' },
      el('div', { class: 'wr-kicker' }, t('Ta plateforme préférée')),
      el('h2', { class: 'wr-title' }, t(SOURCES[p0.source]?.long || p0.source)),
      el('div', { class: 'wr-bars' }, ...d.platforms.slice(0, 5).map((p, i) => el('div', { class: 'wr-bar', style: `--i:${i}` },
        el('span', { class: 'wr-bar-n' }, t(SOURCES[p.source]?.long || p.source)),
        el('span', { class: 'wr-bar-track' }, el('i', { style: `--w:${Math.max(3, Math.round(p.share * 100))}%` })),
        el('span', { class: 'wr-bar-p' }, `${Math.round(p.share * 100)} %`))))) });
  }

  // 7. Découvertes
  if (d.discoveries.length) {
    S.push({ theme: 'new', node: el('div', { class: 'wr-col' },
      el('div', { class: 'wr-kicker' }, t('Tes découvertes')),
      el('h2', { class: 'wr-title' }, t(d.discoveries.length > 1 ? '{n} nouveaux jeux' : '{n} nouveau jeu', { n: d.discoveries.length })),
      el('p', { class: 'wr-sub' }, t('lancés pour la première fois cette année')),
      el('div', { class: 'wr-covers' }, ...d.discoveries.slice(0, 6).map((x, i) => el('div', { style: `--i:${i}` }, wrCover(x.game, 'wr-cover-m'))))) });
  }

  // 8. Profil de joueur
  S.push({ theme: 'persona', node: el('div', { class: 'wr-center' },
    el('div', { class: 'wr-kicker' }, t('Ton profil de joueur')),
    el('h1', { class: 'wr-persona' }, t(d.persona.title)),
    el('p', { class: 'wr-sub wr-narrow' }, d.persona.text)) });

  // 9. Récap à partager
  S.push({ theme: 'share', final: true, node: wrShareSlide(d) });
  return S;
}

function wrShareSlide(d) {
  const first = d.top[0];
  const card = el('div', { class: 'wr-card' },
    el('div', { class: 'wr-card-head' }, el('span', {}, 'HANGAR'), el('span', {}, String(d.year))),
    el('div', { class: 'wr-card-main' },
      wrCover(first.game, 'wr-cover-l'),
      el('div', {},
        el('div', { class: 'wr-card-k' }, t('Jeux les plus joués')),
        el('ol', {}, ...d.top5.map((x) => el('li', { class: 'no-tr' }, x.game.title))))),
    el('div', { class: 'wr-card-stats' },
      el('div', {}, el('b', {}, nf.format(Math.round(d.total / 60))), el('span', {}, t('heures'))),
      el('div', {}, el('b', {}, String(d.daysPlayed)), el('span', {}, t('jours joués'))),
      el('div', {}, el('b', {}, String(d.gamesPlayed)), el('span', {}, t('jeux')))),
    el('div', { class: 'wr-card-persona' }, t(d.persona.title)));
  const busy = (b, on) => { b.disabled = on; };
  const share = async (mode, b) => {
    busy(b, true);
    const r = await api.wrappedShare(wrCardPayload(d), mode).catch(() => ({ ok: false }));
    busy(b, false);
    if (r?.ok) toast(mode === 'copy' ? t('Image copiée : colle-la où tu veux.') : t('Image enregistrée.'));
    else if (!r?.canceled) toast(t('Impossible de créer l’image.'));
  };
  return el('div', { class: 'wr-share' },
    el('div', { class: 'wr-kicker' }, t('Ton année {y}, en une image', { y: d.year })),
    card,
    el('div', { class: 'wr-actions' },
      el('button', { type: 'button', class: 'btn btn-play', onclick: (e) => share('save', e.currentTarget) }, t('Enregistrer l’image')),
      el('button', { type: 'button', class: 'pill', onclick: (e) => share('copy', e.currentTarget) }, t('Copier')),
      el('button', { type: 'button', class: 'pill', onclick: () => wrGo(0) }, t('Revoir'))));
}

// Ce qu'il faut à la carte haute définition (fenêtre invisible côté Hangar)
function wrCardPayload(d) {
  const img = (g) => [].concat(g?.images?.cover || [], g?.images?.header || [])[0] || null;
  return {
    lang: LANG, year: d.year, name: d.name,
    labels: { top: t('Jeux les plus joués'), hours: t('heures'), days: t('jours joués'), games: t('jeux'), title: t('Ton année'), streak: t('jours d’affilée'), profile: t('Profil') },
    hours: nf.format(Math.round(d.total / 60)), days: d.daysPlayed, games: d.gamesPlayed, streak: d.streak,
    persona: t(d.persona.title),
    top: d.top5.map((x) => ({ title: x.game.title, hours: nf.format(Math.round(x.minutes / 6) / 10), img: img(x.game) })),
  };
}

function wrRender() {
  const s = wr.slides[wr.i];
  wr.stage.replaceChildren(s.node);
  wr.root.dataset.theme = s.theme;
  wr.bg.replaceChildren(s.bg ? art(s.bg, ['hero', 'header', 'cover']) : '');
  s.node.classList.remove('wr-in'); void s.node.offsetWidth; s.node.classList.add('wr-in');
  s.enter?.();
  wr.bars.forEach((b, k) => { b.classList.toggle('done', k < wr.i); b.classList.toggle('on', k === wr.i); b.style.setProperty('--ms', `${WR_SLIDE_MS}ms`); });
  wr.prevBtn.hidden = wr.i === 0;
  wr.nextBtn.hidden = !!s.final;
  clearTimeout(wr.timer);
  if (!s.final && !wr.paused) wr.timer = setTimeout(() => wrGo(wr.i + 1), WR_SLIDE_MS);
  wr.root.classList.toggle('paused', wr.paused);
}
function wrGo(i) { if (i < 0 || i >= wr.slides.length) return; wr.i = i; wrRender(); }
function wrPause(on = !wr.paused) {
  wr.paused = on;
  wr.pauseBtn.setAttribute('aria-pressed', String(on));
  wr.pauseBtn.setAttribute('aria-label', t(on ? 'Reprendre' : 'Pause'));
  wrRender();
}
function wrKeys(e) {
  if (!wr.root?.isConnected) return;
  if (e.key === 'Escape') { e.preventDefault(); closeWrapped(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); wrGo(wr.i + 1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); wrGo(wr.i - 1); }
  else if (e.key === ' ' && e.target === document.body) { e.preventDefault(); wrPause(); }
}
function closeWrapped() {
  clearTimeout(wr.timer);
  wr.root?.remove(); wr.root = null;
  document.removeEventListener('keydown', wrKeys, true);
  wr.opener?.focus?.();
}

async function openWrapped(year = wrYear() || new Date().getFullYear()) {
  const history = await api.history().catch(() => null);
  const d = wrappedData(year, history);
  wr.opener = document.activeElement;
  wr.data = d; wr.i = 0; wr.paused = false;
  if (!d) {
    toast(t('Pas encore assez de parties en {y} pour ta rétrospective. Joue un peu, elle se remplira toute seule.', { y: year }));
    return;
  }
  wr.slides = wrSlides(d);
  wr.bars = wr.slides.map(() => el('span', { class: 'wr-prog' }, el('i')));
  wr.stage = el('div', { class: 'wr-stage' });
  wr.bg = el('div', { class: 'wr-bg', 'aria-hidden': 'true' });
  wr.prevBtn = el('button', { type: 'button', class: 'wr-nav wr-prev', 'aria-label': t('Précédent'), onclick: () => wrGo(wr.i - 1) }, '‹');
  const next = wr.nextBtn = el('button', { type: 'button', class: 'wr-nav wr-next', 'aria-label': t('Suivant'), onclick: () => wrGo(wr.i + 1) }, '›');
  wr.pauseBtn = el('button', { type: 'button', class: 'wr-icon', 'aria-pressed': 'false', 'aria-label': t('Pause'), onclick: () => wrPause() }, el('span', { class: 'wr-pause-i', 'aria-hidden': 'true' }));
  wr.root = el('div', { class: 'wrapped', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('Ton année {y} sur Hangar', { y: year }) },
    wr.bg,
    el('div', { class: 'wr-blobs', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')),
    el('div', { class: 'wr-top-bar' },
      el('div', { class: 'wr-progs' }, ...wr.bars),
      el('div', { class: 'wr-tools' }, wr.pauseBtn,
        el('button', { type: 'button', class: 'wr-icon', 'aria-label': t('Fermer'), onclick: closeWrapped }, '✕'))),
    wr.stage, wr.prevBtn, next);
  // clic sur la moitié gauche ou droite de l'écran : diapo précédente ou suivante
  wr.stage.addEventListener('click', (e) => {
    if (e.target.closest('button, a, .wr-card')) return;
    wrGo(wr.i + (e.clientX < innerWidth / 3 ? -1 : 1));
  });
  document.body.append(wr.root);
  document.addEventListener('keydown', wrKeys, true);
  wrRender();
  next.focus();
}

// Accès : bandeau sur l'Accueil, bouton dans Statistiques, Ctrl+K
// Bandeau de l'Accueil : du 20 décembre au 1er janvier inclus (retiré le 2 janvier)
function wrBannerVisible(now = new Date()) {
  return (now.getMonth() === 11 && now.getDate() >= 20) || (now.getMonth() === 0 && now.getDate() < 2);
}
function wrappedBanner() {
  const y = wrYear();
  if (!y || !wrBannerVisible()) return null;
  return el('button', { type: 'button', class: 'wr-banner', onclick: () => openWrapped(y) },
    el('span', { class: 'wr-banner-y', 'aria-hidden': 'true' }, String(y)),
    el('span', { class: 'wr-banner-t' }, el('b', {}, t('Ton année {y} sur Hangar est prête', { y })), el('span', {}, t('Tes jeux, tes heures, tes records : ta rétrospective rien qu’à toi.'))),
    el('span', { class: 'wr-banner-go' }, t('Découvrir'), ' ›'));
}
