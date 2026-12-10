'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, Tray, Menu, nativeImage, protocol, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const telemetry = require('./telemetry');
const { createStore, dayKey } = require('./store');
const steam = require('./steam');
const epic = require('./epic');
const more = require('./more');
const custom = require('./custom');
const emulation = require('./emulation');
const emuInstall = require('./emu-install');
const friends = require('./friends');
const achievements = require('./achievements');
const demo = require('./demo');
const { startTracker, runningGames, gameState, pidAlive } = require('./tracker');
const { steamNews } = require('./news');
const artwork = require('./artwork');
const updater = require('./updater');
const { getReleases, details: releaseDetails } = require('./releases');

// Version « Aperçu » : construite avec `npm run preview`, portable, sans installation.
// Elle a son propre dossier de données (copie de celles de Hangar) et ne touche pas à l'appli installée.
const PREVIEW = !!require('../../package.json').hangarPreview;
// Mode dev (`npm run dev`) : pas d'intro, et Hangar se met à jour tout seul quand un fichier change
//  - interface (src/renderer) : la fenêtre se recharge ;
//  - cœur de l'appli (src/main) : Hangar redémarre.
const DEV = !app.isPackaged && process.argv.includes('--dev');

// Protocole interne pour afficher les images locales (cache Steam, images perso)
protocol.registerSchemesAsPrivileged([{ scheme: 'libimg', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

// Le mode dev a son propre dossier de données (copie de celles de Hangar) : il s'ouvre même si
// Hangar installé tourne déjà dans la zone de notification, sans toucher à ses données.
if (DEV) app.setPath('userData', path.join(app.getPath('appData'), 'Hangar Dev'));

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
let tray = null;
let quitting = false;
let store;
let cache = { games: [], status: {}, at: 0 };
const REFRESH_MS = 10 * 60_000;
const ICON = path.join(__dirname, '..', '..', 'build', 'icon.png');
const coversDir = () => path.join(app.getPath('userData'), 'covers');

function registerProtocol() {
  protocol.handle('libimg', (req) => {
    try { return serveImage(req); } catch (e) { console.error('[libimg]', req.url, e); return new Response('', { status: 500 }); }
  });
}

function serveImage(req) {
  {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname.replace(/^\//, ''));
    let file = null;
    if (u.host === 'steam') file = artwork.localSteamFile(store.settings().steamPath || steam.defaultSteamPath(), rel);
    else if (u.host === 'emu') file = emulation.localImagePath(path.basename(rel));
    else if (u.host === 'custom') {
      const p = path.resolve(coversDir(), path.basename(rel));
      if (p.startsWith(coversDir())) file = p;
    }
    if (!file || !fs.existsSync(file)) return new Response('', { status: 404 });
    const type = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[path.extname(file).toLowerCase()] || 'application/octet-stream';
    return new Response(fs.readFileSync(file), { headers: { 'Content-Type': type, 'Cache-Control': 'max-age=3600', 'Access-Control-Allow-Origin': '*' } });
  }
}

// ---------- Hangar se cache pendant la partie, puis revient ----------
// Après un clic sur Jouer :
//  - on cherche le jeu toutes les 3 s ; dès qu'il tourne → la fenêtre se cache (zone de notification)
//    ou se réduit (aperçu, sans icône) ;
//  - pendant la partie, on surveille ses processus chaque seconde (vérification instantanée, sans PowerShell),
//    avec un contrôle complet toutes les 15 s pour suivre un éventuel changement de processus ;
//  - quand ils disparaissent, on confirme par un contrôle complet puis la fenêtre revient en ~2 s.
//    Pendant les 90 premières secondes, on attend 20 s : un lanceur ou écran de chargement peut passer la main
//    au vrai jeu (Rocket League…). Une vérification incomplète n'est jamais prise pour une fin de partie.
const GONE_EARLY_MS = 20_000, GONE_MS = 2_000, EARLY_PHASE_MS = 90_000;
let session = null;

// Journal des parties (fin de partie détectée, etc.) pour comprendre un retour trop tôt : %APPDATA%\Hangar\parties.log
function sessionLog(msg) {
  try {
    const file = path.join(app.getPath('userData'), 'parties.log');
    if (fs.existsSync(file) && fs.statSync(file).size > 512 * 1024) fs.renameSync(file, file + '.old');
    fs.appendFileSync(file, `${new Date().toISOString()} ${msg}\n`);
  } catch { /* ignore */ }
}

function watchGameSession(key) {
  if (session) clearInterval(session.timer);
  if (store.settings().hideWhilePlaying === false) return;
  session = { key, started: Date.now(), running: false, runningSince: 0, pids: [], lastScan: 0, goneSince: 0, goneScans: 0, hidden: false, busy: false, timer: null };
  const s = session;
  const g0 = cache.games.find((x) => x.key === key);
  sessionLog(`[${key}] Jouer : ${g0?.title || '?'} · dossier=${g0?.installDir || '-'} · exe=${(g0?.exes || []).join(',') || '-'}`);
  const finish = (why) => {
    clearInterval(s.timer);
    if (session === s) session = null;
    sessionLog(`[${key}] fin de surveillance : ${why}`);
  };
  const scan = async () => {
    s.lastScan = Date.now();
    const g = cache.games.find((x) => x.key === key);
    if (!g) return { running: false, pids: [], sure: false, procs: [] };
    if (g.source === 'emu') return emulation.gameState(key);
    return gameState(g, cache.games).catch((e) => ({ running: false, pids: [], sure: false, procs: [], err: String(e?.message || e) }));
  };
  s.timer = setInterval(async () => {
    if (s.busy || session !== s) return;
    s.busy = true;
    try {
      const now = Date.now();
      if (!s.running) {
        // en attente du démarrage du jeu
        if (now - s.lastScan < 2900) return;
        const st = await scan();
        if (st.running) {
          s.running = true; s.runningSince = Date.now(); s.pids = st.pids;
          sessionLog(`[${key}] jeu détecté après ${Math.round((Date.now() - s.started) / 1000)} s · processus=${st.procs.join(',') || 'registre Steam'}`);
          if (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized()) {
            if (tray) win.hide(); else win.minimize();
            s.hidden = true;
          }
        } else if (now - s.started > 180_000) finish('jeu jamais détecté en 3 min');
        return;
      }
      // en partie : un processus connu tourne encore → le jeu tourne, point
      const alive = s.pids.some(pidAlive);
      if (alive) {
        if (s.goneSince) { sessionLog(`[${key}] fausse alerte : le jeu tourne toujours`); s.goneSince = 0; s.goneScans = 0; }
        if (now - s.lastScan < 15_000) return;
      } else if (!s.pids.length && !s.goneSince && now - s.lastScan < 2900) return; // jeu repéré seulement via Steam
      const st = await scan();
      if (st.running) {
        if (s.goneSince) sessionLog(`[${key}] le jeu est revenu (${st.procs.join(',') || 'registre Steam'}) après ${Math.round((Date.now() - s.goneSince) / 1000)} s`);
        s.goneSince = 0; s.goneScans = 0; s.pids = st.pids;
        return;
      }
      // liste des processus incomplète (PowerShell trop lent ou en échec) : ce n'est pas une preuve que le jeu est fermé
      if (!st.sure) { sessionLog(`[${key}] vérification incomplète, ignorée${st.err ? ` (${st.err})` : ''}`); return; }
      if (!s.goneSince) { s.goneSince = Date.now(); sessionLog(`[${key}] plus aucun processus du jeu après ${Math.round((Date.now() - s.runningSince) / 1000)} s de jeu`); }
      s.goneScans++;
      const wait = Date.now() - s.runningSince < EARLY_PHASE_MS ? GONE_EARLY_MS : GONE_MS;
      if (Date.now() - s.goneSince < wait || s.goneScans < 2) return;
      finish(`jeu fermé (confirmé en ${Math.round((Date.now() - s.goneSince) / 1000)} s)`);
      if (s.hidden && win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        win.webContents.send('game-ended', key);
      }
    } finally { s.busy = false; }
  }, 1000);
}

// Liens externes : une page de jeu du magasin Steam s'ouvre dans l'appli Steam si elle est installée,
// le reste dans le navigateur
function openLink(url) {
  if (!/^https:\/\//.test(url)) return;
  const m = url.match(/^https:\/\/store\.steampowered\.com\/app\/(\d+)/);
  const steamPath = store.settings().steamPath || steam.defaultSteamPath();
  const hasSteam = steamPath && fs.existsSync(steamPath);
  if (m && hasSteam) shell.openExternal(`steam://store/${m[1]}`);
  // Pages de la communauté Steam (confidentialité, clé API, profils…) : dans l'appli Steam, où l'on est déjà connecté
  else if (hasSteam && /^https:\/\/steamcommunity\.com\//.test(url)) shell.openExternal(`steam://openurl/${url}`);
  else shell.openExternal(url);
}

function launchGame(key, action) {
  const g = cache.games.find((x) => x.key === key);
  if (!g) return false;
  if (action === 'uninstall') {
    if (!g.installed) return false;
    // Steam : ouvre sa fenêtre de confirmation de désinstallation.
    // Epic : pas de commande de désinstallation, on ouvre la bibliothèque du launcher.
    if (g.source === 'steam' && /^\d+$/.test(g.id)) { shell.openExternal(`steam://uninstall/${g.id}`); return 'steam'; }
    if (g.source === 'epic') { shell.openExternal('com.epicgames.launcher://library'); return 'epic'; }
    // Ubisoft, EA, Xbox : désinstallation depuis les paramètres Windows (Applications installées)
    if (['ubisoft', 'ea', 'xbox', 'gog'].includes(g.source)) { shell.openExternal('ms-settings:appsfeatures'); return 'windows'; }
    return false;
  }
  if (action === 'update' && g.source === 'steam') {
    // Steam n'autorise pas une autre appli à démarrer une mise à jour :
    // on ouvre sa page Téléchargements, où la mise à jour attend avec son bouton.
    shell.openExternal('steam://open/downloads');
    return true;
  }
  // Émulation : l'émulateur trouvé pour la console est lancé avec le jeu
  if (g.source === 'emu') return action === 'play' ? emulation.launch(g.key) : false;
  if (action === 'play' && g.source === 'custom') return custom.launch(g);
  if (action === 'play' && (g.launchExe || g.appUserModelId || g.source === 'gog')) return more.launch(g);
  const url = action === 'install' ? g.installUrl : g.launchUrl;
  if (typeof url !== 'string' || !LAUNCH_RE.test(url)) return false;
  shell.openExternal(url);
  return true;
}

// Empreinte légère de la bibliothèque : jeux Steam installés (toutes les bibliothèques, disques externes compris),
// manifestes Epic et cache du catalogue Epic (mis à jour quand un jeu est ajouté au compte)
function librarySignature() {
  const settings = store.settings();
  const parts = [];
  try {
    const sp = settings.steamPath || steam.defaultSteamPath();
    if (sp && fs.existsSync(sp)) {
      parts.push([...steam.installedApps(sp).keys()].sort().join(','));
      // un jeu ajouté à la bibliothèque Steam (même sans l'installer) crée un dossier dans librarycache
      parts.push(`lib:${steam.libraryCacheIds(sp).size}`);
    }
  } catch { /* ignore */ }
  const ep = settings.epicPath || epic.defaultEpicDataPath();
  if (ep) {
    try { parts.push(fs.readdirSync(path.join(ep, 'Manifests')).filter((f) => f.endsWith('.item')).sort().join(',')); } catch { /* ignore */ }
    try { const st = fs.statSync(path.join(ep, 'Catalog', 'catcache.bin')); parts.push(`${st.size}:${st.mtimeMs | 0}`); } catch { /* ignore */ }
  }
  return parts.join('|');
}

// Vérifie toutes les 15 s si un jeu a été installé, désinstallé ou ajouté, et prévient l'interface
function watchLibrary() {
  let last = null, busy = false, tick = 0;
  setInterval(async () => {
    if (busy) return;
    // Ubisoft, EA, Xbox : lecture plus lourde (PowerShell), toutes les 3 min et jamais pendant une partie
    if (++tick % 12 === 0 && !session) {
      busy = true;
      try {
        const o = await more.library();
        const now = o.games.map((g) => g.key).sort().join(',');
        const before = cache.games.filter((g) => ['ubisoft', 'ea', 'xbox', 'gog'].includes(g.source)).map((g) => g.key).sort().join(',');
        // un jeu Ubisoft/EA déjà fourni par Steam/Epic n'est pas dans cache : on compare seulement les nouveaux venus
        const added = o.games.some((g) => !cache.games.some((c) => c.key === g.key || (c.installDir && g.installDir && c.installDir.toLowerCase() === g.installDir.toLowerCase())));
        const removed = before && before.split(',').some((k) => !now.split(',').includes(k));
        if (added || removed) {
          await loadLibrary(true);
          if (win && !win.isDestroyed()) win.webContents.send('library-changed');
        }
      } catch { /* ignore */ } finally { busy = false; }
      return;
    }
    const sig = librarySignature();
    if (last === null) { last = sig; return; }
    if (sig === last) return;
    last = sig; busy = true;
    try {
      await loadLibrary(true);
      if (win && !win.isDestroyed()) win.webContents.send('library-changed');
    } catch { /* ignore */ } finally { busy = false; }
  }, 15_000);
}

// Un seul chargement à la fois : un second appel pendant un chargement attend le même résultat
let libInflight = null;
function loadLibrary(force = false, onStep) {
  if (!force && cache.at && Date.now() - cache.at < REFRESH_MS) return Promise.resolve(cache);
  if (libInflight) return libInflight;
  libInflight = loadLibraryNow(onStep).finally(() => { libInflight = null; });
  return libInflight;
}

async function loadLibraryNow(onStep) {
  const step = (name) => (r) => { try { onStep?.(name); } catch { /* ignore */ } return r; };
  const settings = store.settings();
  // Ancienne version : un échec réseau était mémorisé comme « pas un jeu ». On oublie ces réponses une fois.
  if (!store.db.nameCacheV2) {
    for (const [id, n] of Object.entries(store.db.nameCache)) if (!n) delete store.db.nameCache[id];
    store.db.nameCacheV2 = true;
  }
  const [s, e, o, em] = await Promise.all([
    steam.library(settings, store.db.nameCache).then(step('steam')),
    Promise.resolve(epic.library(settings)).then(step('epic')),
    more.library().catch(() => ({ games: [], status: {} })).then(step('more')),
    // Émulation : jeux des dossiers de ROMs choisis dans les Réglages
    Promise.resolve().then(() => emulation.library(settings)).catch((err) => { console.error('[emulation]', err); return { games: [], status: {} }; }).then(step('emu'))
  ]);
  // Diagnostic Ubisoft / EA / Xbox : %APPDATA%\Hangar\plateformes.json
  try {
    const diag = { version: app.getVersion(), at: new Date().toISOString(), steam: steam.diagnostic(settings.steamPath), epic: { count: e.games.length, installed: e.games.filter((g) => g.installed).map((g) => g.title), status: e.status }, autres: more.diagnostic() };
    fs.writeFileSync(path.join(app.getPath('userData'), 'diagnostic.json'), JSON.stringify(diag, null, 2));
  } catch { /* ignore */ }
  // Ubisoft, EA, Xbox : un jeu déjà présent via Steam ou Epic (même dossier) n'est pas ajouté une deuxième fois
  const dirKey = (d) => String(d || '').toLowerCase().replace(/[\\/]+$/, '');
  const knownDirs = new Set([...s.games, ...e.games].filter((g) => g.installDir).map((g) => dirKey(g.installDir)));
  const others = o.games.filter((g) => !g.installDir || !knownDirs.has(dirKey(g.installDir)));
  // Jeux ajoutés à la main (Roblox, Soulframe…)
  others.push(...custom.library(store.db.customGames));
  others.push(...em.games);
  // Epic, Ubisoft, EA, Xbox : temps de jeu issu du suivi des processus
  for (const g of [...e.games, ...others]) Object.assign(g, store.epicStats(g.key));

  let games = [...s.games, ...e.games, ...others];
  const isDemo = games.length === 0;
  if (isDemo) games = demo.games();
  else {
    store.recordSnapshot(games);
    step('art')();
    await artwork.enrichSteam(games, s.status.path, store.db.assetCache).catch(() => {});
    await artwork.enrichByTitle(others.filter((g) => g.source !== 'emu'), store.db.titleCache, store.db.assetCache).catch(() => {});
    // Jeux rétro : jaquettes GameTDB / libretro (listes mises en cache)
    store.db.emuArtCache ??= {};
    await within(emulation.enrichArt(em.games, store.db.emuArtCache), 10000);
  }
  // Images choisies par l'utilisateur : prioritaires partout
  for (const g of games) {
    const file = store.db.customCovers[g.key];
    if (file && fs.existsSync(path.join(coversDir(), file))) {
      const url = `libimg://custom/${encodeURIComponent(file)}?v=${fs.statSync(path.join(coversDir(), file)).mtimeMs | 0}`;
      g.images = { ...g.images, cover: [url], hero: [url], header: [url] };
      g.customCover = true;
    }
  }
  store.save();

  // Jeux Steam de la bibliothèque dont on ne connaît pas encore le nom : recherche en arrière-plan,
  // la bibliothèque se complète au fur et à mesure
  const pendingNames = s.status.pendingNames || [];
  delete s.status.pendingNames;
  s.status.pendingCount = pendingNames.length;
  if (pendingNames.length && !isDemo) {
    steam.resolveNames(pendingNames, store.db.nameCache, {
      onProgress: async () => {
        store.save();
        await loadLibrary(true).catch(() => {});
        if (win && !win.isDestroyed()) win.webContents.send('library-changed');
      }
    }).catch(() => {});
  }

  cache = { games, at: Date.now(), status: { demo: isDemo, steam: s.status, epic: e.status, more: o.status, emu: em.status } };
  return cache;
}

function week(isDemo) {
  const data = isDemo ? demo.week() : null;
  // Jour de la dernière session de chaque jeu : affiché même sans durée connue
  const lastByDay = {};
  if (!isDemo) for (const g of cache.games) if (g.lastPlayed) (lastByDay[dayKey(new Date(g.lastPlayed))] ??= []).push(g.key);
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const key = dayKey(d);
    const played = isDemo ? data[key] || {} : store.playedOn(key);
    const sessions = Object.entries(played).map(([gameKey, minutes]) => ({ gameKey, minutes }));
    for (const k of lastByDay[key] || []) if (!(k in played)) sessions.push({ gameKey: k, minutes: null });
    sessions.sort((a, b) => (b.minutes ?? -1) - (a.minutes ?? -1));
    days.push({ date: key, sessions });
  }
  return { days, trackingSince: isDemo ? null : store.firstSnapshotDay() };
}

function createWindow(show = true) {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 600, show,
    backgroundColor: '#0F1115', title: DEV ? 'Hangar — Dev' : PREVIEW ? tm('Hangar — Aperçu') : 'Hangar', icon: ICON, autoHideMenuBar: true,
    // Pas de barre de titre Windows : la barre du haut de Hangar en tient lieu (déplacement, boutons de fenêtre)
    titleBarStyle: 'hidden',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), { query: { lang: uiLang() } });
  // Les liens externes s'ouvrent dans le navigateur, jamais dans l'appli
  win.webContents.setWindowOpenHandler(({ url }) => { openLink(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // Fermer la fenêtre la cache dans la zone de notification : le suivi du temps de jeu continue
  win.on('close', (e) => { if (!quitting && tray) { e.preventDefault(); win.hide(); } });
  const sendMax = () => { if (!win.isDestroyed()) win.webContents.send('window-state', { maximized: win.isMaximized() }); };
  win.on('maximize', sendMax);
  win.on('unmaximize', sendMax);
}

// ---------- Écran de chargement ----------
// À l'ouverture de Hangar (appli complètement fermée), une petite fenêtre montre le chargement réel :
// bibliothèque de toutes les plateformes, jaquettes, prochaines sorties, amis, succès des derniers jeux.
// La fenêtre principale n'apparaît qu'une fois tout prêt et affiché, puis la fusée décolle.
// Le clip d'ouverture se joue en entier (ou jusqu'à « Passer ») : Hangar s'ouvre quand le clip ET le chargement sont finis.
let splash = null, splashLast = null, introDone = Promise.resolve();
function createSplash() {
  introDone = new Promise((resolve) => ipcMain.once('splash:finished', resolve));
  splash = new BrowserWindow({
    width: 960, height: 540, frame: false, resizable: false, maximizable: false, fullscreenable: false,
    show: false, center: true, backgroundColor: '#07080B', title: 'Hangar', icon: ICON, skipTaskbar: false,
    webPreferences: { preload: path.join(__dirname, 'splash-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, autoplayPolicy: 'no-user-gesture-required' }
  });
  splash.loadFile(path.join(__dirname, '..', 'renderer', 'splash.html'), { query: { v: app.getVersion(), lang: uiLang() } });
  // L'intro passe au premier plan, même par-dessus une appli en plein écran
  splash.once('ready-to-show', () => {
    if (!splash) return;
    splash.setAlwaysOnTop(true, 'screen-saver');
    splash.show(); splash.moveTop(); splash.focus();
  });
  // une étape envoyée avant que la page soit prête n'est pas perdue
  splash.webContents.on('did-finish-load', () => { if (splashLast) splash?.webContents.send('splash-progress', splashLast); });
  splash.on('closed', () => { splash = null; });
}
// Langue de l'interface : choisie dans les Réglages, sinon celle de Windows (français ou anglais)
function uiLang() {
  const l = store?.settings().lang;
  if (l === 'fr' || l === 'en') return l;
  return /^fr/i.test(app.getLocale() || '') ? 'fr' : 'en';
}
const MAIN_EN = {
  'Démarrage…': 'Starting…', 'Lecture de ta bibliothèque…': 'Reading your library…', 'Bibliothèque Steam chargée…': 'Steam library loaded…',
  'Epic Games…': 'Epic Games…', 'Ubisoft, EA, Xbox et GOG…': 'Ubisoft, EA, Xbox and GOG…', 'Chargement des jaquettes…': 'Loading covers…',
  'Prochaines sorties…': 'Upcoming releases…', 'Tes amis…': 'Your friends…', 'Tes succès…': 'Your achievements…',
  "Préparation de l'interface…": 'Preparing the interface…', 'Prêt !': 'Ready!', 'Ouvrir Hangar': 'Open Hangar', 'Quitter': 'Quit',
  'Choisir une image': 'Choose an image', 'Images': 'Images', 'Choisir le jeu à ajouter': 'Choose the game to add', 'Jeux et raccourcis': 'Games and shortcuts',
  'Hangar — Aperçu': 'Hangar — Preview', 'Enregistrer ton année': 'Save your year', 'Choisir un dossier de ROMs': 'Choose a ROM folder', 'Où créer le dossier ROMs ?': 'Where should the ROMs folder be created?', 'Où se trouve {n} ?': 'Where is {n}?'
};
const tm = (fr) => (uiLang() === 'en' && MAIN_EN[fr]) || fr;

function splashProgress(percent, text) {
  text = text && tm(text);
  splashLast = { percent, text };
  if (splash && !splash.isDestroyed()) splash.webContents.send('splash-progress', { percent, text });
}
const within = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise((r) => setTimeout(r, ms))]);

async function warmup() {
  splashProgress(6, 'Démarrage…');
  splashProgress(12, 'Lecture de ta bibliothèque…');
  const steps = { steam: [30, 'Bibliothèque Steam chargée…'], epic: [38, 'Epic Games…'], more: [46, 'Ubisoft, EA, Xbox et GOG…'], art: [54, 'Chargement des jaquettes…'] };
  await within(loadLibrary(true, (name) => steps[name] && splashProgress(...steps[name])), 30000);
  if (cache.status?.demo) return;
  const settings = store.settings();
  const steamId = settings.steamId || cache.status?.steam?.user?.steamId || null;

  splashProgress(64, 'Prochaines sorties…');
  const owned = new Set(cache.games.filter((g) => g.source === 'steam').map((g) => g.id));
  await within(getReleases({ steamId, cache: store.db.releaseCache, ownedIds: owned }), 8000);

  if (settings.steamApiKey && steamId) {
    splashProgress(76, 'Tes amis…');
    await within(friends.list(settings.steamApiKey, steamId), 6000);
    // Succès des jeux Steam joués récemment : prêts dès l'ouverture de leur fiche
    splashProgress(84, 'Tes succès…');
    const recent = cache.games.filter((g) => g.source === 'steam' && g.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 4);
    await within(Promise.all(recent.map((g) => achievements.forGame(settings.steamApiKey, steamId, g.id))), 8000);
  }
  try { store.save(); } catch { /* ignore */ }
}

// Ouverture : écran de chargement → préchargement → fenêtre principale prête → décollage
async function startWithSplash() {
  createSplash();
  // « Passer » : Hangar s'ouvre tout de suite, le chargement continue en arrière-plan
  // (la fenêtre attend la même lecture de la bibliothèque et se remplit dès qu'elle est prête)
  let done = false;
  const openNow = () => {
    if (done) return;
    done = true;
    if (!win || win.isDestroyed()) createWindow(true);
    else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
    if (splash && !splash.isDestroyed()) splash.close();
  };
  ipcMain.removeAllListeners('splash:skip');
  ipcMain.once('splash:skip', openNow);
  const t0 = Date.now();
  await warmup();
  if (done) return;
  splashProgress(92, "Préparation de l'interface…");
  // La fenêtre principale se construit cachée ; elle prévient quand l'accueil et ses images sont affichés
  const ready = new Promise((resolve) => ipcMain.once('app:ready', resolve));
  createWindow(false);
  await within(ready, 8000);
  if (done) return;
  // Au moins ~1,2 s d'écran de chargement, pour que l'animation ne « clignote » pas
  const wait = 1200 - (Date.now() - t0);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  splashProgress(100, 'Prêt !');
  await new Promise((r) => setTimeout(r, 350));
  // on attend la fin du clip (30 s maximum, au cas où la vidéo resterait bloquée)
  await within(introDone, 30000);
  if (done) return;
  done = true;
  if (splash && !splash.isDestroyed()) splash.webContents.send('splash-done');
  await new Promise((r) => setTimeout(r, 650)); // décollage de la fusée
  if (win && !win.isDestroyed()) {
    // Hangar prend le relais au premier plan, puis redevient une fenêtre normale
    win.setAlwaysOnTop(true, 'screen-saver');
    win.show(); win.moveTop(); win.focus();
    setTimeout(() => { if (win && !win.isDestroyed()) win.setAlwaysOnTop(false); }, 800);
  }
  if (splash && !splash.isDestroyed()) splash.close();
}

async function renderWrappedCard(card) {
  const w = new BrowserWindow({
    show: false, width: 1080, height: 1350, useContentSize: true, frame: false, resizable: false,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  try {
    w.webContents.setZoomFactor(1);
    const ready = new Promise((resolve) => {
      const done = () => resolve();
      w.webContents.on('page-title-updated', (_e, title) => { if (title === 'ready') done(); });
      setTimeout(done, 7000);
    });
    await w.loadFile(path.join(__dirname, '..', 'renderer', 'wrapped-card.html'), { hash: encodeURIComponent(JSON.stringify(card || {})) });
    await ready;
    await new Promise((r) => setTimeout(r, 150));
    const img = await w.webContents.capturePage({ x: 0, y: 0, width: 1080, height: 1350 });
    const s = img.getSize();
    return s.width === 1080 ? img : img.resize({ width: 1080, height: 1350, quality: 'best' });
  } finally {
    w.destroy();
  }
}

function createTray() {
  try {
    // icône simplifiée (toit + fusée), lisible en 16 px près de l'horloge
    const trayIcon = nativeImage.createFromPath(path.join(__dirname, '..', '..', 'build', 'tray.png'));
    tray = new Tray(trayIcon.isEmpty() ? nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }) : trayIcon.resize({ width: 16, height: 16, quality: 'best' }));
    tray.setToolTip('Hangar');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: tm('Ouvrir Hangar'), click: () => { if (win && !splash) { win.show(); win.focus(); } } },
      { type: 'separator' },
      { label: tm('Quitter'), click: () => { quitting = true; app.quit(); } }
    ]));
    tray.on('click', () => { if (win && !splash) { win.show(); win.focus(); } });
  } catch { tray = null; }
}

const LAUNCH_RE = /^(steam:\/\/(rungameid|install)\/\d+|com\.epicgames\.launcher:\/\/apps\/[^\s]+|uplay:\/\/launch\/\d+\/\d+)$/;

function registerIpc() {
  ipcMain.handle('library:get', async (_e, force) => {
    const lib = await loadLibrary(!!force);
    const fav = store.db.favorites;
    return { status: lib.status, games: lib.games.map((g) => ({ ...g, exes: undefined, installDir: undefined, favorite: !!fav[g.key] })) };
  });
  ipcMain.handle('online:get', () => telemetry.online());
  // « Ton année sur Hangar » : la carte à partager est rendue en 1080 × 1350 dans une fenêtre invisible
  ipcMain.handle('wrapped:share', async (_e, card, mode) => {
    let png;
    try { png = await renderWrappedCard(card); } catch { return { ok: false }; }
    if (!png || png.isEmpty()) return { ok: false };
    if (mode === 'copy') { clipboard.writeImage(png); return { ok: true }; }
    const year = Number(card?.year) || new Date().getFullYear();
    const r = await dialog.showSaveDialog(win, {
      title: tm('Enregistrer ton année'), defaultPath: path.join(app.getPath('pictures'), `Hangar-${year}.png`),
      filters: [{ name: 'PNG', extensions: ['png'] }]
    });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    await fs.promises.writeFile(r.filePath, png.toPNG());
    return { ok: true, path: r.filePath };
  });
  ipcMain.handle('feedback:send', (_e, f) => {
    const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
    return telemetry.feedback({
      kind: str(f?.kind, 10), message: str(f?.message, 4000), email: str(f?.email, 200),
      withInfo: !!f?.withInfo, version: app.getVersion(), lang: uiLang(),
    });
  });
  ipcMain.handle('week:get', async () => week((await loadLibrary()).status.demo));
  // Statistiques : temps joué jour par jour depuis le début du suivi
  ipcMain.handle('history:get', async () => {
    const isDemo = (await loadLibrary()).status.demo;
    if (isDemo) return { days: demo.week(), since: null, demo: true };
    const days = store.history();
    const first = [Object.keys(days).sort()[0], store.firstSnapshotDay()].filter(Boolean).sort()[0] || null;
    return { days, since: first };
  });
  // Succès Steam débloqués depuis une date, sur une liste de jeux (les plus joués de la période)
  ipcMain.handle('stats:achievements', async (_e, keys, since) => {
    const settings = store.settings();
    const steamId = settings.steamId || cache.status?.steam?.user?.steamId || null;
    if (!settings.steamApiKey) return { status: 'nokey' };
    if (!steamId) return { status: 'nouser' };
    const games = new Map(cache.games.map((g) => [g.key, g]));
    const list = (Array.isArray(keys) ? keys : []).map((k) => games.get(String(k))).filter((g) => g?.source === 'steam').slice(0, 15);
    const results = await Promise.all(list.map((g) => achievements.forGame(settings.steamApiKey, steamId, g.id).then((d) => ({ g, d })).catch(() => null)));
    let count = 0, rare = 0, rarest = null;
    for (const r of results) {
      if (!r || r.d.status !== 'ok') continue;
      for (const a of r.d.items) {
        if (!a.achieved || !a.unlockTime || a.unlockTime < (Number(since) || 0)) continue;
        count++;
        if (a.percent != null && a.percent < 5) rare++;
        if (a.percent != null && (!rarest || a.percent < rarest.percent)) rarest = { name: a.name, percent: a.percent, gameKey: r.g.key };
      }
    }
    return { status: 'ok', count, rare, rarest, games: list.length };
  });
  ipcMain.handle('news:get', async (_e, appid) => {
    try { return { items: await steamNews(appid) }; } catch (e) { return { items: [], error: e.message }; }
  });
  ipcMain.handle('favorite:toggle', (_e, key) => store.toggleFavorite(String(key)));
  ipcMain.handle('collections:get', () => store.collections());
  ipcMain.handle('collections:save', (_e, c) => store.saveCollection({ id: c?.id ? String(c.id) : '', name: c?.name, color: c?.color, add: c?.add }));
  ipcMain.handle('collections:delete', (_e, id) => store.deleteCollection(String(id)));
  ipcMain.handle('collections:toggle', (_e, id, key) => store.toggleInCollection(String(id), String(key)));
  ipcMain.handle('game:launch', (_e, key, action) => {
    const act = ['install', 'update', 'uninstall'].includes(action) ? action : 'play';
    const r = launchGame(String(key), act);
    if (r && act === 'play') watchGameSession(String(key));
    return r;
  });
  ipcMain.handle('releases:get', async () => {
    if (cache.status.demo) return { games: [], demo: true };
    try {
      const owned = new Set(cache.games.filter((g) => g.source === 'steam').map((g) => g.id));
      const r = await getReleases({ steamId: store.settings().steamId || cache.status.steam?.user?.steamId, cache: store.db.releaseCache, ownedIds: owned });
      // on ne garde en cache que les fiches récentes
      for (const [id, v] of Object.entries(store.db.releaseCache)) if (Date.now() - v.at > 7 * 86400000) delete store.db.releaseCache[id];
      store.save();
      return r;
    } catch (e) { return { games: [], error: e.message }; }
  });
  ipcMain.handle('release:details', async (_e, id) => {
    const d = await releaseDetails(String(id), store.db.releaseCache).catch(() => null);
    store.save();
    return d;
  });
  ipcMain.handle('running:get', async () => (cache.status.demo ? [] : runningGames(cache.games).then((r) => [...r, ...emulation.runningKeys()]).catch(() => emulation.runningKeys())));
  ipcMain.handle('updates:get', () => {
    if (cache.status.demo) return {};
    try { return steam.updateStates(store.settings().steamPath); } catch { return {}; }
  });
  ipcMain.handle('steam:downloads', () => shell.openExternal('steam://open/downloads'));
  ipcMain.handle('cover:pick', async (_e, key) => {
    key = String(key);
    if (!cache.games.some((g) => g.key === key)) return false;
    const r = await dialog.showOpenDialog(win, { title: tm('Choisir une image'), properties: ['openFile'], filters: [{ name: tm('Images'), extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
    if (r.canceled || !r.filePaths[0]) return false;
    const ext = path.extname(r.filePaths[0]).toLowerCase();
    const name = key.replace(/[^a-z0-9_-]/gi, '_') + ext;
    fs.mkdirSync(coversDir(), { recursive: true });
    const old = store.db.customCovers[key];
    if (old && old !== name) fs.rmSync(path.join(coversDir(), old), { force: true });
    fs.copyFileSync(r.filePaths[0], path.join(coversDir(), name));
    store.db.customCovers[key] = name;
    store.save();
    await loadLibrary(true);
    return true;
  });
  // Jeux ajoutés à la main : choix du fichier → nom proposé → ajout / retrait
  ipcMain.handle('custom:pick', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: tm('Choisir le jeu à ajouter'), properties: ['openFile'],
      filters: [{ name: tm('Jeux et raccourcis'), extensions: ['exe', 'lnk', 'url'] }]
    });
    if (r.canceled || !r.filePaths[0]) return null;
    return custom.suggest(r.filePaths[0]);
  });
  ipcMain.handle('custom:add', async (_e, file, title) => {
    file = String(file || ''); title = String(title || '').trim().slice(0, 120);
    if (!/\.(exe|lnk|url)$/i.test(file) || !fs.existsSync(file) || !title) return null;
    const dup = store.db.customGames.find((c) => c.file.toLowerCase() === file.toLowerCase());
    if (dup) { dup.title = title; store.save(); await loadLibrary(true); return dup.key; }
    const key = `custom-${Date.now().toString(36)}`;
    store.db.customGames.push({ key, title, file });
    store.save();
    await loadLibrary(true);
    return key;
  });
  ipcMain.handle('custom:remove', async (_e, key) => {
    key = String(key);
    const before = store.db.customGames.length;
    store.db.customGames = store.db.customGames.filter((c) => c.key !== key);
    if (store.db.customGames.length === before) return false;
    const cover = store.db.customCovers[key];
    if (cover) fs.rmSync(path.join(coversDir(), path.basename(cover)), { force: true });
    delete store.db.customCovers[key];
    delete store.db.favorites[key];
    store.forgetGame(key);
    store.save();
    await loadLibrary(true);
    return true;
  });
  ipcMain.handle('cover:reset', async (_e, key) => {
    key = String(key);
    const old = store.db.customCovers[key];
    if (old) fs.rmSync(path.join(coversDir(), path.basename(old)), { force: true });
    delete store.db.customCovers[key];
    store.save();
    await loadLibrary(true);
    return true;
  });
  ipcMain.handle('settings:get', () => ({
    ...store.settings(),
    lang: uiLang(),
    telemetry: store.settings().telemetry !== false,
    defaults: { steamPath: steam.defaultSteamPath(), epicPath: epic.defaultEpicDataPath() },
    openAtLogin: app.getLoginItemSettings().openAtLogin
  }));
  ipcMain.handle('settings:set', async (_e, patch) => {
    const allowed = ['steamPath', 'epicPath', 'steamApiKey', 'steamId', 'accent'];
    const clean = {};
    for (const k of allowed) if (typeof patch?.[k] === 'string') clean[k] = patch[k].trim();
    if (typeof patch?.hideWhilePlaying === 'boolean') clean.hideWhilePlaying = patch.hideWhilePlaying;
    if (typeof patch?.onboarded === 'boolean') clean.onboarded = patch.onboarded;
    if (patch?.lang === 'fr' || patch?.lang === 'en') clean.lang = patch.lang;
    if (typeof patch?.telemetry === 'boolean') {
      clean.telemetry = patch.telemetry;
      // coupé : Hangar n'apparaît plus « en ligne » ; réactivé : signal tout de suite
      if (!patch.telemetry && store.settings().telemetry !== false) telemetry.leave();
      if (patch.telemetry && store.settings().telemetry === false) setTimeout(() => telemetry.beat(), 500);
    }
    const langChanged = clean.lang && clean.lang !== uiLang();
    store.setSettings(clean);
    // nouvelle langue : l'interface se recharge, le menu de la zone de notification aussi
    if (langChanged) {
      if (tray) { tray.destroy(); tray = null; if (!PREVIEW && !DEV) createTray(); }
      setTimeout(() => { if (win && !win.isDestroyed()) win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), { query: { lang: uiLang() } }); }, 150);
    }
    if (typeof patch?.openAtLogin === 'boolean') app.setLoginItemSettings({ openAtLogin: patch.openAtLogin, args: ['--hidden'] });
    return true;
  });
  // ---------- Émulation : dossiers de ROMs et émulateurs ----------
  const emuInfo = () => ({
    folders: store.settings().romFolders || [],
    emulators: emulation.emulatorList(store.settings()).map((e) => ({ ...e, installable: emuInstall.installable(e.id), installing: emuBusy.has(e.id) })),
    status: cache.status.emu || {}
  });
  // Installation d'un émulateur (ou d'un cœur RetroArch) depuis Hangar, avec la progression envoyée à l'interface
  const emuBusy = new Set();
  const emuSend = (p) => { if (win && !win.isDestroyed()) win.webContents.send('emu-progress', p); };
  ipcMain.handle('emu:install', async (_e, id) => {
    id = String(id);
    if (!emulation.EMULATORS[id] || !emuInstall.installable(id) || emuBusy.has(id)) return { error: 'Installation impossible' };
    emuBusy.add(id);
    try {
      const { exe, version } = await emuInstall.install(id, { baseDir: path.join(app.getPath('userData'), 'emulateurs'), exes: emulation.EMULATORS[id].exes, onProgress: emuSend });
      store.setSettings({ emuPaths: { ...(store.settings().emuPaths || {}), [id]: exe } });
      emuBusy.delete(id);
      emuSend({ id, phase: 'done', percent: 1, text: 'Installé' });
      return { ok: true, version, info: await emuReload() };
    } catch (e) {
      emuBusy.delete(id);
      console.error('[emu-install]', id, e);
      emuSend({ id, phase: 'error', percent: null, text: String(e.message || e) });
      return { error: String(e.message || e) };
    }
  });
  ipcMain.handle('emu:open', (_e, id) => emulation.openEmulator(String(id), store.settings()));
  ipcMain.handle('emu:install-core', async (_e, core) => {
    core = String(core).replace(/[^a-z0-9_]/gi, '');
    const ra = emulation.emulatorList(store.settings()).find((e) => e.id === 'retroarch')?.path;
    if (!core || !ra || emuBusy.has('core:' + core)) return { error: 'RetroArch introuvable' };
    emuBusy.add('core:' + core);
    try {
      const tmp = path.join(app.getPath('userData'), 'emulateurs', '_telechargements');
      fs.mkdirSync(tmp, { recursive: true });
      emuSend({ id: 'core:' + core, phase: 'download', percent: null, text: 'Téléchargement…' });
      await emuInstall.installCore(ra, core, tmp, (p) => emuSend({ id: 'core:' + core, phase: 'download', percent: p, text: 'Téléchargement…' }));
      emuSend({ id: 'core:' + core, phase: 'done', percent: 1, text: 'Installé' });
      return { ok: true, info: await emuReload() };
    } catch (e) {
      emuSend({ id: 'core:' + core, phase: 'error', percent: null, text: String(e.message || e) });
      return { error: String(e.message || e) };
    } finally { emuBusy.delete('core:' + core); }
  });
  const emuReload = async () => {
    await loadLibrary(true).catch(() => {});
    if (win && !win.isDestroyed()) win.webContents.send('library-changed');
    return emuInfo();
  };
  ipcMain.handle('emu:get', () => emuInfo());
  ipcMain.handle('emu:add-folder', async () => {
    const r = await dialog.showOpenDialog(win, { title: tm('Choisir un dossier de ROMs'), properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const list = store.settings().romFolders || [];
    if (!list.some((f) => f.toLowerCase() === r.filePaths[0].toLowerCase())) store.setSettings({ romFolders: [...list, r.filePaths[0]] });
    return emuReload();
  });
  // Crée ROMs\<console> à l'endroit choisi, l'ajoute aux dossiers suivis et l'ouvre dans l'Explorateur
  ipcMain.handle('emu:create-folder', async () => {
    const r = await dialog.showOpenDialog(win, { title: tm('Où créer le dossier ROMs ?'), defaultPath: app.getPath('documents'), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    let root;
    try { root = emulation.createRomFolder(r.filePaths[0]); } catch (e) { return { error: String(e.message || e) }; }
    const list = store.settings().romFolders || [];
    if (!list.some((f) => f.toLowerCase() === root.toLowerCase())) store.setSettings({ romFolders: [...list, root] });
    shell.openPath(root);
    return { root, info: await emuReload() };
  });
  ipcMain.handle('emu:remove-folder', (_e, folder) => {
    store.setSettings({ romFolders: (store.settings().romFolders || []).filter((f) => f !== String(folder)) });
    return emuReload();
  });
  ipcMain.handle('emu:pick-exe', async (_e, id) => {
    id = String(id);
    if (!emulation.EMULATORS[id]) return null;
    const r = await dialog.showOpenDialog(win, { title: tm('Où se trouve {n} ?').replace('{n}', emulation.EMULATORS[id].name), properties: ['openFile'], filters: [{ name: 'Programme', extensions: ['exe'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    store.setSettings({ emuPaths: { ...(store.settings().emuPaths || {}), [id]: r.filePaths[0] } });
    return emuReload();
  });
  ipcMain.handle('emu:reset-exe', (_e, id) => {
    const paths = { ...(store.settings().emuPaths || {}) };
    delete paths[String(id)];
    store.setSettings({ emuPaths: paths });
    return emuReload();
  });
  ipcMain.handle('dialog:folder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
}

// L'appli s'appelait « Bibliothèque » : on reprend ses données (temps de jeu, favoris, images) au premier lancement
function migrateFromOldName() {
  try {
    const newDir = app.getPath('userData');
    if (fs.existsSync(path.join(newDir, 'library-data.json'))) return;
    // Aperçu : on part des données de Hangar installé ; sinon de l'ancienne « Bibliothèque »
    const oldDir = [...(PREVIEW || DEV ? ['Hangar'] : []), 'Bibliothèque'].map((n) => path.join(app.getPath('appData'), n))
      .find((d) => fs.existsSync(path.join(d, 'library-data.json')));
    if (!oldDir) return;
    fs.mkdirSync(newDir, { recursive: true });
    fs.copyFileSync(path.join(oldDir, 'library-data.json'), path.join(newDir, 'library-data.json'));
    if (fs.existsSync(path.join(oldDir, 'covers'))) fs.cpSync(path.join(oldDir, 'covers'), path.join(newDir, 'covers'), { recursive: true });
  } catch { /* migration facultative */ }
}

function devWatch() {
  let t = null;
  const soon = (fn) => { clearTimeout(t); t = setTimeout(fn, 200); };
  fs.watch(path.join(__dirname, '..', 'renderer'), { recursive: true }, () => soon(() => {
    if (win && !win.isDestroyed()) win.webContents.reloadIgnoringCache();
  }));
  fs.watch(__dirname, { recursive: true }, () => soon(() => { quitting = true; app.relaunch(); app.exit(0); }));
  console.log('[dev] Hangar se recharge à chaque modification de src/');
}

app.on('second-instance', () => { if (win && !splash) { win.show(); win.focus(); } else if (splash) splash.focus(); });
app.on('before-quit', () => { quitting = true; });

app.whenReady().then(() => {
  // Le nom de l'appli (« Bibliothèque ») finit dans le User-Agent ; un caractère accentué y casse
  // les requêtes internes (protocole libimg). On garde un User-Agent ASCII.
  app.userAgentFallback = app.userAgentFallback.normalize('NFD').replace(/[^\x20-\x7E]/g, '');
  migrateFromOldName();
  store = createStore(app.getPath('userData'));
  registerProtocol();
  registerIpc();
  if (!PREVIEW) updater.setup(() => win, () => { quitting = true; });
  ipcMain.handle('app:info', () => ({ preview: PREVIEW, version: app.getVersion() }));
  // Boutons de fenêtre dessinés par Hangar (réduire, agrandir, fermer)
  // Big Picture (émulation) : plein écran
  ipcMain.handle('window:fullscreen', (_e, on) => {
    if (!win || win.isDestroyed()) return false;
    win.setFullScreen(!!on);
    return win.isFullScreen();
  });
  ipcMain.handle('window:action', (_e, action) => {
    if (!win || win.isDestroyed()) return null;
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') { if (win.isMaximized()) win.unmaximize(); else win.maximize(); }
    else if (action === 'close') win.close();
    return { maximized: win.isMaximized() };
  });
  // Amis Steam (clé API) : statut, jeu en cours ; un clic ouvre la discussion dans Steam
  ipcMain.handle('friends:get', () => {
    const settings = store.settings();
    const steamId = settings.steamId || cache.status?.steam?.user?.steamId || null;
    return friends.list(settings.steamApiKey, steamId);
  });
  // Succès Steam d'un jeu (clé API)
  ipcMain.handle('achievements:get', (_e, key) => {
    const g = cache.games.find((x) => x.key === key);
    if (!g || g.source !== 'steam') return { status: 'none', items: [] };
    const settings = store.settings();
    const steamId = settings.steamId || cache.status?.steam?.user?.steamId || null;
    return achievements.forGame(settings.steamApiKey, steamId, g.id);
  });
  ipcMain.handle('friends:open', (_e, id, action) => {
    if (!/^\d{17}$/.test(String(id))) return false;
    shell.openExternal(action === 'profile' ? `steam://url/SteamIDPage/${id}` : `steam://friends/message/${id}`);
    return true;
  });
  // Montre le fichier de diagnostic dans l'Explorateur (à envoyer quand un jeu manque)
  ipcMain.handle('diag:open', () => {
    const file = path.join(app.getPath('userData'), 'diagnostic.json');
    if (fs.existsSync(file)) shell.showItemInFolder(file); else shell.openPath(app.getPath('userData'));
    return true;
  });
  if (!PREVIEW && !DEV) createTray();
  // Ouverture à la main comme au démarrage de Windows : intro, chargement, puis Hangar s'ouvre
  if (DEV) { createWindow(); devWatch(); }
  else startWithSplash().catch(() => { if (!win) createWindow(); else win.show(); });
  // Signal anonyme une fois par jour (compte les utilisateurs actifs ; jamais dans l'aperçu)
  telemetry.start({ store, version: app.getVersion(), disabled: PREVIEW || !app.isPackaged });
  setInterval(() => loadLibrary(true).then(() => { if (win && !win.isDestroyed()) win.webContents.send('library-changed'); }).catch(() => {}), REFRESH_MS);
  watchLibrary();
  startTracker(() => cache.games, (key) => store.addTrackedMinute(key));
  emulation.startTracking((key) => store.addTrackedMinute(key));
  app.on('activate', () => { if (win) win.show(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin' && !tray) app.quit(); });
