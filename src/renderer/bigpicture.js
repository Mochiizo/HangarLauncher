'use strict';
/* global LOCALE, state, api, el, svg, art, emuGames, hours, relative, play, emuInstall, emuInstallCore, emuInstallFirmware, EMU_INSTALLABLE, emuProgressText, setView, renderEmuView */
// Émulation en « Big Picture » (façon RetroBat / EmulationStation) :
// plein écran, carrousel des consoles, puis liste des jeux avec une grande jaquette.
// Tout se pilote à la manette (A choisir/jouer, B retour, Y favori, croix ou stick pour se déplacer),
// au clavier (flèches, Entrée, Échap, F) ou à la souris.
// Sons d'interface, synthétisés (aucun fichier audio) ; coupables depuis la barre du haut
const SFX = (() => {
  let ctx = null, last = 0;
  let on = true;
  try { on = localStorage.getItem('hangar.bp.sound') !== 'off'; } catch { /* ignore */ }
  function ac() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  // une note courte : fréquence, durée, forme, volume, décalage, glissement (rapport de fréquence)
  function tone(freq, dur, { type = 'sine', vol = 0.06, at = 0, slide = 0 } = {}) {
    const c = ac();
    const t = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.03);
  }
  const SOUNDS = {
    move: () => tone(1500, 0.035, { type: 'triangle', vol: 0.035 }),
    slide: () => { tone(420, 0.11, { vol: 0.05, slide: 1.6 }); tone(1260, 0.05, { type: 'triangle', vol: 0.015, at: 0.02 }); },
    select: () => { tone(660, 0.09, { vol: 0.055 }); tone(990, 0.12, { vol: 0.05, at: 0.06 }); },
    back: () => { tone(740, 0.08, { vol: 0.05 }); tone(494, 0.12, { vol: 0.045, at: 0.05 }); },
    bump: () => tone(150, 0.07, { type: 'triangle', vol: 0.08, slide: 0.8 }),
    fav: () => { tone(988, 0.07, { vol: 0.045 }); tone(1480, 0.12, { vol: 0.04, at: 0.05 }); },
    launch: () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.5 - i * 0.06, { vol: 0.04, at: i * 0.045 })); },
    open: () => { tone(392, 0.9, { vol: 0.035, at: 0.15 }); tone(587, 0.9, { vol: 0.03, at: 0.3 }); tone(784, 0.8, { vol: 0.022, at: 0.45 }); }
  };
  function play(name) {
    if (!on || !SOUNDS[name]) return;
    // déplacements rapides (stick maintenu) : pas plus d'un « tic » toutes les 45 ms
    const now = performance.now();
    if ((name === 'move' || name === 'slide') && now - last < 45) return;
    last = now;
    try { SOUNDS[name](); } catch { /* audio indisponible */ }
  }
  function toggle() {
    on = !on;
    try { localStorage.setItem('hangar.bp.sound', on ? 'on' : 'off'); } catch { /* ignore */ }
    if (on) play('select');
    return on;
  }
  return { play, toggle, isOn: () => on };
})();

// Musique d'ambiance (esprit menus de console) composée en direct : nappes d'accords qui évoluent
// lentement, quelques notes de clochette au hasard, réverbération et écho. Jamais deux fois la même.
const MUSIC = (() => {
  let ctx = null, master = null, bus = null, timer = null, next = 0, step = 0, playing = false;
  let on = true;
  try { on = localStorage.getItem('hangar.bp.music') !== 'off'; } catch { /* ignore */ }
  const VOLUME = 0.5;
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  // Do maj9 → La m9 → Fa maj9 → Sol 6sus (notes MIDI)
  const CHORDS = [[48, 55, 59, 62, 64], [45, 52, 55, 60, 64], [41, 48, 52, 57, 60], [43, 50, 55, 57, 62]];
  const BAR = 8; // secondes par accord

  function setup() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.0001; master.connect(ctx.destination);
    // réverbération : réponse impulsionnelle de bruit qui s'éteint en ~4 s
    const len = ctx.sampleRate * 4, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    const rev = ctx.createConvolver(); rev.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.55;
    const dry = ctx.createGain(); dry.gain.value = 0.6;
    // écho doux
    const delay = ctx.createDelay(2); delay.delayTime.value = 0.42;
    const fb = ctx.createGain(); fb.gain.value = 0.32;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 2200;
    delay.connect(dlp).connect(fb).connect(delay);
    bus = ctx.createGain();
    bus.connect(dry).connect(master);
    bus.connect(rev).connect(wet).connect(master);
    bus.connect(delay); dlp.connect(rev);
  }

  // Nappe : deux oscillateurs légèrement désaccordés par note, filtre doux, longue montée et descente
  function pad(chord, t) {
    const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.Q.value = 0.4;
    filt.frequency.setValueAtTime(500, t);
    filt.frequency.linearRampToValueAtTime(1100, t + BAR * 0.6);
    filt.frequency.linearRampToValueAtTime(600, t + BAR + 3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.05, t + 2.5);
    g.gain.setValueAtTime(0.05, t + BAR - 0.5);
    g.gain.linearRampToValueAtTime(0.0001, t + BAR + 3);
    filt.connect(g).connect(bus);
    for (const m of chord) for (const det of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = det < 0 ? 'triangle' : 'sine';
      o.frequency.value = hz(m); o.detune.value = det;
      o.connect(filt); o.start(t); o.stop(t + BAR + 3.2);
    }
  }
  // Clochette : sinus + harmonique, attaque nette, longue extinction
  function bell(m, t, vol) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3);
    g.connect(bus);
    [[1, 1], [2.01, 0.25], [3.98, 0.08]].forEach(([mul, amp]) => {
      const o = ctx.createOscillator(), a = ctx.createGain();
      o.frequency.value = hz(m) * mul; a.gain.value = amp;
      o.connect(a).connect(g); o.start(t); o.stop(t + 3.1);
    });
  }
  // Basse très douce sur la fondamentale
  function bass(m, t) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = hz(m - 12);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.045, t + 1.5);
    g.gain.linearRampToValueAtTime(0.0001, t + BAR + 1);
    o.connect(g).connect(bus); o.start(t); o.stop(t + BAR + 1.2);
  }
  function scheduleBar(t) {
    const chord = CHORDS[step % CHORDS.length];
    step++;
    pad(chord, t);
    bass(chord[0], t);
    // 2 à 5 notes de clochette, prises dans l'accord une ou deux octaves plus haut
    const n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const m = chord[1 + Math.floor(Math.random() * (chord.length - 1))] + (Math.random() < 0.5 ? 12 : 24);
      bell(m, t + 0.8 + Math.random() * (BAR - 1.5), 0.018 + Math.random() * 0.02);
    }
  }
  function tick() {
    if (!playing) return;
    while (next < ctx.currentTime + BAR) { scheduleBar(next); next += BAR; }
  }

  function start() {
    if (!on || playing || document.hidden) return;
    if (!ctx) setup();
    if (ctx.state === 'suspended') ctx.resume();
    playing = true;
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(Math.max(master.gain.value, 0.0001), t);
    master.gain.exponentialRampToValueAtTime(VOLUME, t + 3);
    if (next < t + 0.1) next = t + 0.1;
    tick();
    clearInterval(timer);
    timer = setInterval(tick, 1000);
  }
  function stop(fade = 1.2) {
    if (!ctx || !playing) return;
    playing = false;
    clearInterval(timer);
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(Math.max(master.gain.value, 0.0001), t);
    master.gain.exponentialRampToValueAtTime(0.0001, t + fade);
    // on laisse finir le fondu, puis on met l'audio en pause (aucune charge pendant le jeu)
    setTimeout(() => { if (!playing && ctx.state === 'running') { ctx.suspend(); next = 0; } }, fade * 1000 + 200);
  }
  function toggle() {
    on = !on;
    try { localStorage.setItem('hangar.bp.music', on ? 'on' : 'off'); } catch { /* ignore */ }
    if (on && typeof BP !== 'undefined' && BP.isOn()) start(); else stop(0.6);
    return on;
  }
  // Hangar caché pendant une partie : la musique s'arrête ; elle reprend au retour
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop(0.4);
    else if (typeof BP !== 'undefined' && BP.isOn()) start();
  });
  return { start, stop, toggle, isOn: () => on };
})();

const BP = (() => {
  const COLORS = {
    nes: '#B4232A', snes: '#5C4FB8', n64: '#1E8A4C', gc: '#5A3EA6', wii: '#2E9AD0', wiiu: '#1595B8', switch: '#D2102A',
    ps3: '#1C2C5A', ps4: '#0A3C8E', gb: '#7C8C3A', gbc: '#7A4FC0', gba: '#3F3AAE', nds: '#4E5866', ps1: '#6E7A8C', ps2: '#24398A', psp: '#3A3D44', md: '#1B3E96', sms: '#A82424',
    recent: '#C98A2B', fav: '#C98A2B', manage: '#3A3F4B'
  };
  const ORDER = ['nes', 'snes', 'n64', 'gc', 'wii', 'wiiu', 'switch', 'gb', 'gbc', 'gba', 'nds', 'ps1', 'ps2', 'ps3', 'ps4', 'psp', 'md', 'sms'];
  const s = { on: false, screen: 'systems', sys: 0, game: 0, sig: '', list: [] };
  let root = null;

  // ---------- Données ----------
  function systems() {
    const games = emuGames();
    const out = [];
    const recent = games.filter((g) => g.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 30);
    if (recent.length) out.push({ id: 'recent', name: 'Récents', games: recent });
    const fav = games.filter((g) => g.favorite).sort((a, b) => a.title.localeCompare(b.title, 'fr', { numeric: true }));
    if (fav.length) out.push({ id: 'fav', name: 'Favoris', games: fav });
    const by = new Map();
    for (const g of games) (by.get(g.system) || by.set(g.system, []).get(g.system)).push(g);
    const rank = (id) => (ORDER.includes(id) ? ORDER.indexOf(id) : 99);
    for (const id of [...by.keys()].sort((a, b) => rank(a) - rank(b))) {
      const gs = by.get(id).sort((a, b) => a.title.localeCompare(b.title, 'fr', { numeric: true }));
      out.push({ id, name: gs[0].systemName, games: gs });
    }
    out.push({ id: 'manage', name: 'Gérer', games: [], manage: true });
    return out;
  }
  const cur = () => s.list[s.sys];
  const curGame = () => cur()?.games[s.game];

  // ---------- Entrée / sortie ----------
  function enter() {
    if (s.on) return;
    s.on = true;
    s.list = systems();
    s.screen = 'systems';
    s.sys = Math.min(s.sys, s.list.length - 1);
    // fiche demandée ailleurs (Accueil, Statistiques) : on ouvre directement sur ce jeu
    if (state.emuSelected) {
      const i = s.list.findIndex((x) => !['recent', 'fav'].includes(x.id) && x.games.some((g) => g.key === state.emuSelected));
      if (i >= 0) { s.sys = i; s.game = s.list[i].games.findIndex((g) => g.key === state.emuSelected); s.screen = 'games'; }
      state.emuSelected = null;
    }
    root = el('div', { class: 'bp bp-entering', role: 'application', 'aria-label': 'Émulation, mode Big Picture' });
    setTimeout(() => root?.classList.remove('bp-entering'), 2400);
    document.body.append(root);
    playIntro();
    document.body.classList.add('bp-open');
    api.windowFullscreen?.(true);
    s.sig = '';
    paint(true);
    loop();
  }
  // Ouverture sobre, façon Steam : logo en fondu, barre de chargement, puis l'interface apparaît.
  // N'importe quel bouton (ou un clic) la passe.
  function playIntro() {
    const intro = el('div', { class: 'bp-intro', 'aria-hidden': 'true', onclick: skipIntro },
      el('div', { class: 'bp-intro-mark' },
        el('img', { class: 'bp-intro-logo', src: 'assets/logo.svg', alt: '' }),
        el('div', { class: 'bp-intro-name' }, el('b', {}, 'Hangar'), el('span', {}, 'Big Picture')),
        el('div', { class: 'bp-intro-bar' }, el('i'))));
    document.body.append(intro);
    s.intro = intro;
    SFX.play('open');
    setTimeout(() => { if (s.on) MUSIC.start(); }, 900);
    s.introTimer = setTimeout(() => endIntro(), 1500);
  }
  function endIntro() {
    clearTimeout(s.introTimer);
    s.intro?.remove();
    s.intro = null;
  }
  function skipIntro() {
    const i = s.intro;
    if (!i) return;
    clearTimeout(s.introTimer);
    s.intro = null;
    i.classList.add('skip');
    // les cartes arrivent tout de suite
    root?.classList.add('bp-skipped');
    setTimeout(() => i.remove(), 250);
  }

  function exit(toClassic = false) {
    if (!s.on) return;
    s.on = false;
    endIntro();
    MUSIC.stop(0.8);
    api.windowFullscreen?.(false);
    const r = root; root = null;
    r?.classList.add('bp-leaving');
    setTimeout(() => r?.remove(), 260);
    document.body.classList.remove('bp-open');
    if (toClassic) { state.emuClassic = true; renderEmuView(); return; }
    setView(state.prevView && state.prevView !== 'emu' ? state.prevView : 'home');
  }

  // ---------- Rendu ----------
  const BTN = { A: '#5FBF5F', B: '#E2574C', Y: '#E8B53A', X: '#3F8FE0' };
  const hint = (b, label) => el('span', { class: 'bp-hint' }, el('i', { style: `--c:${BTN[b] || '#8890A0'}`, 'data-b': b }, b), label);
  const arrows = (label) => el('span', { class: 'bp-hint' }, el('i', { class: 'arrows' }, '✥'), label);

  function signature() {
    const g = curGame();
    return [s.screen, s.sys, s.game, s.list.map((x) => x.id + x.games.length).join(','), g?.key, g?.favorite, g?.canPlay,
      g && state.running.has(g.key), g && !!state.launching[g.key], Object.keys(state.emuProgress).join(',')].join('|');
  }
  // Rendu : l'écran n'est reconstruit qu'en changeant d'écran (consoles ↔ jeux) ; sinon on met à jour
  // sur place (carrousel qui glisse, ligne sélectionnée, fiche du jeu qui s'anime)
  function paint(force = false) {
    if (!s.on || !root) return;
    const sig = signature();
    if (!force && sig === s.sig) return;
    s.sig = sig;
    const sys = cur();
    root.style.setProperty('--bp-c', COLORS[sys?.id] || '#3A3F4B');
    const domKey = s.screen === 'systems' ? `systems|${s.list.map((x) => x.id + x.games.length).join(',')}` : `games|${sys?.id}|${sys?.games.map((g) => g.key + (g.favorite ? '*' : '')).join(',')}`;
    const main = root.querySelector('main');
    if (!force && main && s.domKey === domKey) {
      updateInPlace();
      root.querySelector('.bp-foot')?.replaceWith(footer());
      return;
    }
    const screenChanged = s.domScreen !== s.screen;
    root.dataset.anim = screenChanged ? (s.screen === 'games' ? 'in' : 'out') : '';
    s.domKey = domKey; s.domScreen = s.screen; s.domGame = curGame()?.key;
    root.replaceChildren(topBar(), s.screen === 'systems' ? systemsScreen() : gamesScreen(), footer());
    root.querySelector('.bp-row[aria-current="true"]')?.scrollIntoView({ block: 'center' });
  }
  function updateInPlace() {
    if (s.screen === 'systems') {
      root.querySelectorAll('.bp-sys').forEach((c, i) => {
        c.style.setProperty('--d', i - s.sys);
        c.classList.toggle('on', i === s.sys);
        c.setAttribute('aria-current', String(i === s.sys));
      });
      return;
    }
    root.querySelectorAll('.bp-row').forEach((r, i) => r.setAttribute('aria-current', String(i === s.game)));
    root.querySelector('.bp-row[aria-current="true"]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const g = curGame();
    const changed = g?.key !== s.domGame;
    s.domGame = g?.key;
    const old = root.querySelector('.bp-detail');
    if (old && g) {
      const next = detailEl(g);
      if (changed) next.classList.add('swap', s.dir === 'up' ? 'from-up' : 'from-down');
      old.replaceWith(next);
    }
    // fond : la nouvelle jaquette apparaît en fondu par-dessus l'ancienne
    if (changed && g) {
      const box = root.querySelector('.bp-bgs');
      const bg = bgEl(g);
      box?.append(bg);
      const olds = box ? [...box.children].slice(0, -1) : [];
      setTimeout(() => olds.forEach((o) => o.remove()), 700);
    }
  }
  // Retour visuel quand on appuie sur un bouton (pastille A, B, Y du bas d'écran)
  function flash(a) {
    const b = { a: 'A', b: 'B', y: 'Y' }[a];
    const i = b && root?.querySelector(`.bp-hint i[data-b="${b}"]`);
    if (!i) return;
    i.classList.remove('press'); void i.offsetWidth; i.classList.add('press');
  }

  function topBar() {
    const now = new Date();
    return el('header', { class: 'bp-top' },
      el('span', { class: 'bp-brand' }, el('b', {}, 'HANGAR'), el('span', {}, 'Émulation')),
      el('span', { class: 'bp-clock' }, now.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })),
      musicButton(),
      soundButton(),
      el('button', { type: 'button', class: 'bp-quit', onclick: () => exit() }, 'Quitter'));
  }
  function musicButton() {
    const on = MUSIC.isOn();
    const icon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>' + (on ? '' : '<path d="M3 3l18 18"/>') + '</svg>';
    const b = el('button', { type: 'button', class: 'bp-sound', 'aria-pressed': String(on), 'aria-label': on ? 'Couper la musique' : 'Activer la musique', title: on ? 'Couper la musique' : 'Activer la musique',
      onclick: () => { MUSIC.toggle(); b.replaceWith(musicButton()); } }, svg(icon));
    return b;
  }
  function soundButton() {
    const on = SFX.isOn();
    const icon = on
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M16 9l6 6M22 9l-6 6"/></svg>';
    const b = el('button', { type: 'button', class: 'bp-sound', 'aria-pressed': String(on), 'aria-label': on ? 'Couper les sons' : 'Activer les sons', title: on ? 'Couper les sons' : 'Activer les sons',
      onclick: () => { SFX.toggle(); b.replaceWith(soundButton()); } }, svg(icon));
    return b;
  }
  function footer() {
    return el('footer', { class: 'bp-foot' }, s.screen === 'systems'
      ? [arrows('Naviguer'), hint('A', 'Choisir'), hint('B', 'Quitter')]
      : [arrows('Naviguer'), hint('A', 'Jouer'), hint('Y', curGame()?.favorite ? 'Retirer des favoris' : 'Favori'), hint('B', 'Retour')]);
  }

  function systemsScreen() {
    const cards = s.list.map((x, i) => {
      const covers = x.games.slice(0, 3);
      return el('button', {
        type: 'button', class: 'bp-sys' + (i === s.sys ? ' on' : ''), style: `--c:${COLORS[x.id] || '#3A3F4B'}; --d:${i - s.sys}; --i:${i}`,
        'aria-current': String(i === s.sys),
        onclick: () => { if (i === s.sys) open(); else { s.sys = i; paint(); } }
      },
      el('span', { class: 'bp-sys-covers', 'aria-hidden': 'true' }, covers.map((g) => art(g, ['cover', 'header']))),
      el('span', { class: 'bp-sys-name' }, x.name),
      el('span', { class: 'bp-sys-count' }, x.manage ? 'Dossiers et émulateurs' : `${x.games.length} jeu${x.games.length > 1 ? 'x' : ''}`));
    });
    return el('main', { class: 'bp-systems' },
      el('div', { class: 'bp-blobs', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')),
      el('div', { class: 'bp-track' }, cards));
  }

  const bgEl = (g) => el('div', { class: 'bp-bg' }, art(g, ['cover', 'header']));
  function detailEl(g) {
    return el('section', { class: 'bp-detail' },
      el('div', { class: 'bp-cover' }, art(g, ['cover', 'header']), el('span', { class: 'bp-shine', 'aria-hidden': 'true' })),
      el('div', { class: 'bp-info' },
        el('span', { class: 'bp-kicker' }, [g.systemName, g.emulator].filter(Boolean).join(' · ')),
        el('h2', {}, g.title),
        el('div', { class: 'bp-meta' },
          el('span', {}, el('b', {}, g.minutes ? `${hours(g.minutes)} h` : '—'), 'Temps de jeu'),
          el('span', {}, el('b', {}, relative(g.lastPlayed)), 'Dernière session')),
        playButton(g)));
  }
  function gamesScreen() {
    const sys = cur();
    const g = curGame();
    const rows = sys.games.map((x, i) => el('button', {
      type: 'button', class: 'bp-row', style: `--i:${Math.min(i, 14)}`, 'aria-current': String(i === s.game),
      onclick: () => { if (i === s.game) launch(); else { s.dir = i < s.game ? 'up' : 'down'; s.game = i; paint(); } }
    },
    el('span', { class: 'bp-row-t' }, x.title),
    x.favorite ? el('span', { class: 'bp-star', 'aria-label': 'Favori' }, '★') : null,
    ['recent', 'fav'].includes(sys.id) ? el('span', { class: 'bp-row-chip' }, x.chip) : null));
    return el('main', { class: 'bp-games' },
      el('div', { class: 'bp-bgs', 'aria-hidden': 'true' }, g ? bgEl(g) : null),
      el('section', { class: 'bp-list' },
        el('h1', {}, sys.name),
        el('span', { class: 'bp-sub' }, `${sys.games.length} jeu${sys.games.length > 1 ? 'x' : ''}`),
        el('div', { class: 'bp-rows', role: 'listbox', 'aria-label': sys.name }, rows)),
      g ? detailEl(g) : null);
  }
  function playButton(g) {
    const p = state.emuProgress[g.missingCore ? 'core:' + g.missingCore : g.missingEmu];
    if (state.running.has(g.key)) return el('span', { class: 'bp-play running' }, el('span', { class: 'live-dot' }), 'En cours');
    if (state.launching[g.key]) return el('span', { class: 'bp-play' }, el('span', { class: 'spinner' }), 'Lancement…');
    if (p) return el('span', { class: 'bp-play wait' }, el('span', { class: 'spinner' }), el('span', { 'data-emu-progress': g.missingCore ? 'core:' + g.missingCore : g.missingEmu }, emuProgressText(p)));
    if (!g.canPlay) return el('button', { type: 'button', class: 'bp-play install', onclick: launch }, el('i', { style: `--c:${BTN.A}` }, 'A'), g.missing || 'Émulateur manquant');
    return el('button', { type: 'button', class: 'bp-play', onclick: launch }, el('i', { style: `--c:${BTN.A}` }, 'A'), 'Jouer');
  }

  // ---------- Actions ----------
  function open() {
    const sys = cur();
    if (sys.manage) return exit(true);
    if (!sys.games.length) return;
    s.screen = 'games';
    s.game = Math.min(s.game, sys.games.length - 1);
    if (s.lastSys !== s.sys) s.game = 0;
    s.lastSys = s.sys;
    paint();
  }
  function launch() {
    const g = curGame();
    if (!g || state.running.has(g.key) || state.launching[g.key]) return;
    if (g.canPlay) { SFX.play('launch'); MUSIC.stop(1.5); play(g).then(() => paint()); paint(); return; }
    SFX.play('select');
    if (g.missingFirmware) return emuInstallFirmware(g.missingFirmware);
    if (g.missingCore) return emuInstallCore(g.missingCore).then(() => refresh());
    if (g.missingEmu && EMU_INSTALLABLE.has(g.missingEmu)) return emuInstall(g.missingEmu, g.missing.replace(/^Installer /, '')).then(() => refresh());
    exit(true);
  }
  async function favorite() {
    const g = curGame();
    if (!g) return;
    g.favorite = await api.toggleFavorite(g.key);
    refresh(true);
  }
  // Bibliothèque rechargée (jeu ajouté, favori, émulateur installé) : on garde la même console et le même jeu
  function refresh(force = false) {
    if (!s.on) return;
    const sysId = cur()?.id, key = curGame()?.key;
    s.list = systems();
    const i = s.list.findIndex((x) => x.id === sysId);
    s.sys = i >= 0 ? i : Math.min(s.sys, s.list.length - 1);
    const j = cur()?.games.findIndex((g) => g.key === key);
    s.game = j >= 0 ? j : Math.min(s.game, Math.max(0, (cur()?.games.length || 1) - 1));
    if (s.screen === 'games' && !cur()?.games.length) s.screen = 'systems';
    paint(force);
  }

  function input(a) {
    if (!s.on || document.hidden || document.querySelector('dialog[open]')) return;
    if (s.intro) { skipIntro(); return; }
    flash(a);
    if (s.screen === 'systems') {
      const before = s.sys;
      if (a === 'left') s.sys = Math.max(0, s.sys - 1);
      else if (a === 'right') s.sys = Math.min(s.list.length - 1, s.sys + 1);
      else if (a === 'a') { SFX.play('select'); return open(); }
      else if (a === 'b') { SFX.play('back'); return exit(); }
      else return;
      SFX.play(s.sys === before ? 'bump' : 'slide');
    } else {
      const n = cur().games.length;
      const before = s.game;
      if (a === 'up' || a === 'left') s.dir = 'up'; else if (a === 'down' || a === 'right') s.dir = 'down';
      if (a === 'up') s.game = (s.game - 1 + n) % n;
      else if (a === 'down') s.game = (s.game + 1) % n;
      else if (a === 'left') s.game = Math.max(0, s.game - 10);
      else if (a === 'right') s.game = Math.min(n - 1, s.game + 10);
      else if (a === 'a') return launch();
      else if (a === 'y') { SFX.play('fav'); return favorite(); }
      else if (a === 'b') { SFX.play('back'); s.screen = 'systems'; }
      else return;
      if (a !== 'b') SFX.play(s.game === before ? 'bump' : 'move');
    }
    paint();
  }

  // Clavier
  document.addEventListener('keydown', (e) => {
    if (!s.on) return;
    const map = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Enter: 'a', ' ': 'a', Escape: 'b', Backspace: 'b', f: 'y', F: 'y' };
    const a = map[e.key];
    if (!a) return;
    e.preventDefault();
    input(a);
  });

  // Manette (API Gamepad) : boutons « standard » ; maintien d'une direction = défilement
  const held = {};
  function loop() {
    if (!s.on) return;
    const now = performance.now();
    const pads = [...(navigator.getGamepads?.() || [])].filter(Boolean);
    const press = { a: false, b: false, y: false, up: false, down: false, left: false, right: false };
    for (const p of pads) {
      const b = (i) => !!p.buttons[i]?.pressed;
      const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
      press.a ||= b(0); press.b ||= b(1); press.y ||= b(3);
      press.up ||= b(12) || ay < -0.6; press.down ||= b(13) || ay > 0.6;
      press.left ||= b(14) || ax < -0.6; press.right ||= b(15) || ax > 0.6;
    }
    for (const [k, on] of Object.entries(press)) {
      const h = held[k];
      if (!on) { delete held[k]; continue; }
      if (!h) { held[k] = { next: now + 380 }; input(k); }
      else if (['up', 'down', 'left', 'right'].includes(k) && now >= h.next) { h.next = now + 90; input(k); }
    }
    // l'horloge se met à jour toute seule
    if (now - (s.clockAt || 0) > 15000) { s.clockAt = now; const c = root?.querySelector('.bp-clock'); if (c) c.textContent = new Date().toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' }); }
    requestAnimationFrame(loop);
  }

  return { enter, exit, refresh, paint, isOn: () => s.on };
})();
