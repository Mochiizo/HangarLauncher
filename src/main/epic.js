// Epic Games : pas d'API publique. On lit les fichiers du launcher installé :
//  - Data/Manifests/*.item  → jeux installés (ancien launcher : nom, exécutable, taille, identifiants)
//  - UnrealEngineLauncher/LauncherInstalled.dat → jeux installés (nouveau launcher, fin 2026 : plus de .item)
//    + <dossier du jeu>/.egstore/*.manifest → exécutable de lancement
//  - Data/Catalog/catcache.bin → cache du catalogue (base64 → JSON) : titres et images des jeux
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function defaultEpicDataPath() {
  if (process.platform === 'win32') return path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data');
  if (process.platform === 'darwin') return path.join(require('node:os').homedir(), 'Library/Application Support/Epic/EpicGamesLauncher/Data');
  return '';
}

function readCatalog(dataPath) {
  const byItem = new Map();
  try {
    const raw = fs.readFileSync(path.join(dataPath, 'Catalog', 'catcache.bin'), 'utf8');
    const items = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
    for (const it of items) byItem.set(it.id, it);
  } catch { /* cache absent : pas d'images */ }
  return byItem;
}

function pickImages(item) {
  const imgs = item?.keyImages || [];
  const find = (...types) => imgs.find((k) => types.includes(k.type))?.url;
  const cover = find('DieselGameBoxTall', 'OfferImageTall', 'Thumbnail');
  const hero = find('DieselGameBox', 'OfferImageWide', 'DieselStoreFrontWide', 'featuredMedia');
  return { cover, hero, header: hero };
}

// Le cache du launcher remplace parfois les caractères spéciaux par « ? » (®, ™, –, lettres accentuées).
// On nettoie ce qui peut l'être sans risque.
function cleanTitle(t) {
  return String(t || '')
    .replace(/\s\?\s/g, ' – ')                       // « Firestone ? Idle » → tiret
    .replace(/([A-Za-z0-9])\?(?=\d)/g, '$1 ')           // « Hell?2 » → « Hell 2 »
    .replace(/([A-Za-z0-9.])\?(?=[\s:,]|$)/g, '$1')     // ®/™ en fin de mot
    .replace(/[\p{L}?]*\?[\p{L}?]*/gu, fixAccents)          // « For?t » → « Forêt » si le mot est connu
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// Mots français courants dans les titres de jeux, pour retrouver la lettre accentuée perdue
const FR_WORDS = ['forêt', 'secrète', 'secret', 'héritage', 'légende', 'légendes', 'épée', 'été', 'château', 'rêve', 'rêves', 'ténèbres',
  'éternel', 'éternelle', 'frère', 'frères', 'mystère', 'mystères', 'bête', 'bêtes', 'fête', 'tempête', 'île', 'âme', 'âmes', 'défi', 'réveil',
  'élu', 'épopée', 'royaume', 'héros', 'créatures', 'dernière', 'première', 'à', 'où', 'déchu', 'déchue', 'colère', 'lumière', 'prière',
  'guerrière', 'sorcière', 'étoile', 'étoiles', 'cité', 'vérité', 'liberté', 'éveil', 'reine', 'chevalier', 'mémoire', 'brûlé', 'brûlée'];
const FR_MAP = new Map(FR_WORDS.map((w) => [w.normalize('NFD').replace(/[\u0300-\u036f]/g, ''), w]));

function fixAccents(word) {
  if (!word.includes('?')) return word;
  const re = new RegExp('^' + word.toLowerCase().replace(/\?/g, '.') + '$');
  for (const [plain, accented] of FR_MAP) {
    if (accented.length === word.length && re.test(accented)) {
      // garde la casse d'origine pour la première lettre
      return word[0] === word[0].toUpperCase() && word[0] !== '?' ? accented[0].toUpperCase() + accented.slice(1) : accented;
    }
    void plain;
  }
  return word;
}

// ----- Nouveau launcher Epic : liste des installations + manifeste du jeu -----
function readInstalledList(dataPath) {
  try {
    const file = path.join(dataPath, '..', '..', 'UnrealEngineLauncher', 'LauncherInstalled.dat');
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')).InstallationList || [];
  } catch { return []; }
}

// En-tête du manifeste binaire Epic (.egstore/*.manifest) : on n'en lit que le début (nom de l'appli,
// version, exécutable de lancement). Les données sont le plus souvent compressées (zlib).
function readEgstoreManifest(installDir) {
  try {
    const dir = path.join(installDir, '.egstore');
    const files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.manifest'))
      .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
    if (!files.length) return null;
    const buf = fs.readFileSync(path.join(dir, files[0].f));
    if (buf.readUInt32LE(0) !== 0x44BEC00C) return null;
    const headerSize = buf.readUInt32LE(4);
    const compressed = (buf[36] & 1) === 1;
    const data = compressed ? require('node:zlib').inflateSync(buf.subarray(headerSize)) : buf.subarray(headerSize);
    let o = 4 + 1 + 4 + 1 + 4; // taille, version, niveau, est-un-fichier, id d'appli
    const str = () => {
      const n = data.readInt32LE(o); o += 4;
      if (!n) return '';
      const s = n < 0 ? data.subarray(o, o - 2 * n).toString('utf16le') : data.subarray(o, o + n).toString('utf8');
      o += n < 0 ? -2 * n : n;
      return s.replace(/\0+$/, '');
    };
    const appName = str(), buildVersion = str(), launchExe = str();
    return { appName, buildVersion, launchExe };
  } catch { return null; }
}

// Taille du dossier d'un jeu : calculée une fois, puis gardée tant que le manifeste ne change pas
const sizeCache = new Map();
function dirSize(dir, stamp) {
  const hit = sizeCache.get(dir);
  if (hit && hit.stamp === stamp) return hit.size;
  let size = 0;
  const walk = (d) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) { try { size += fs.statSync(p).size; } catch { /* fichier verrouillé */ } }
    }
  };
  walk(dir);
  sizeCache.set(dir, { stamp, size });
  return size;
}
function manifestStamp(installDir) {
  try {
    const dir = path.join(installDir, '.egstore');
    return fs.readdirSync(dir).map((f) => `${f}:${fs.statSync(path.join(dir, f)).mtimeMs}`).join('|');
  } catch { return ''; }
}

function library(settings) {
  const dataPath = settings.epicPath || defaultEpicDataPath();
  const status = { path: dataPath, found: false, count: 0 };
  if (!dataPath) return { games: [], status };
  let files = [];
  try { files = fs.readdirSync(path.join(dataPath, 'Manifests')).filter((f) => f.endsWith('.item')); status.found = true; } catch { /* nouveau launcher : voir plus bas */ }
  const installedList = readInstalledList(dataPath);
  if (installedList.length) status.found = true;
  if (!status.found) return { games: [], status };

  const catalog = readCatalog(dataPath);
  const games = [];
  for (const f of files) {
    let m;
    try { m = JSON.parse(fs.readFileSync(path.join(dataPath, 'Manifests', f), 'utf8')); } catch { continue; }
    if (m.bIsApplication === false) continue;
    if (m.MainGameAppName && m.MainGameAppName !== m.AppName) continue; // DLC installé séparément
    if ((m.AppCategories || []).some((c) => /addons|plugins|engines/i.test(c))) continue; // Unreal Engine, plugins…
    const item = catalog.get(m.CatalogItemId);
    games.push({
      key: `epic-${m.AppName}`, source: 'epic', id: m.AppName, catalogItemId: m.CatalogItemId,
      title: m.DisplayName || item?.title || m.AppName,
      minutes: 0, minutes2w: 0, lastPlayed: 0,
      installed: true, sizeBytes: Number(m.InstallSize || 0),
      images: pickImages(item),
      exes: m.LaunchExecutable ? [path.basename(m.LaunchExecutable).toLowerCase()] : [],
      installDir: m.InstallLocation || null,
      launchUrl: `com.epicgames.launcher://apps/${encodeURIComponent(`${m.CatalogNamespace}:${m.CatalogItemId}:${m.AppName}`)}?action=launch&silent=true`,
      installUrl: null
    });
  }
  // Nouveau launcher (fin 2026) : les jeux installés ne sont plus dans Manifests/*.item,
  // seulement dans LauncherInstalled.dat (dossier, identifiants) et dans le dossier .egstore du jeu
  const known = new Set(games.flatMap((g) => [g.id, g.catalogItemId]).filter(Boolean));
  for (const inst of installedList) {
    const appName = inst.AppName, itemId = inst.ItemId, dir = inst.InstallLocation;
    if (!appName || known.has(appName) || (itemId && known.has(itemId))) continue;
    if (!dir || !fs.existsSync(dir)) continue;                          // dossier supprimé à la main
    const item = catalog.get(itemId);
    const cats = new Set((item?.categories || []).map((c) => c.path));
    if (item?.mainGameItem?.id || cats.has('addons') || cats.has('engines') || cats.has('plugins')) continue;
    if (/^UE_\d/i.test(appName)) continue;                               // Unreal Engine
    const man = readEgstoreManifest(dir);
    known.add(appName); if (itemId) known.add(itemId);
    games.push({
      key: `epic-${appName}`, source: 'epic', id: appName, catalogItemId: itemId,
      title: cleanTitle(item?.title) || appName,
      minutes: 0, minutes2w: 0, lastPlayed: 0,
      installed: true, sizeBytes: dirSize(dir, manifestStamp(dir)),
      images: pickImages(item),
      exes: man?.launchExe ? [path.basename(man.launchExe).toLowerCase()] : [],
      installDir: dir,
      launchUrl: `com.epicgames.launcher://apps/${encodeURIComponent(`${inst.NamespaceId}:${itemId}:${appName}`)}?action=launch&silent=true`,
      installUrl: null
    });
  }

  // Jeux possédés mais non installés : le cache du catalogue contient toute la bibliothèque du compte
  for (const item of catalog.values()) {
    const cats = new Set((item.categories || []).map((c) => c.path));
    if (!cats.has('games')) continue;                                   // écarte logiciels, moteurs, promos
    if (item.mainGameItem?.id) continue;                                // écarte DLC et extensions
    if (cats.has('addons') || cats.has('digitalextras')) continue;
    const appName = (item.releaseInfo || []).find((r) => r.appId)?.appId;
    if (!appName || known.has(appName) || known.has(item.id)) continue;
    if (!(item.keyImages || []).length) continue;                       // entrées internes sans visuel
    known.add(appName);
    games.push({
      key: `epic-${appName}`, source: 'epic', id: appName, catalogItemId: item.id,
      title: cleanTitle(item.title) || appName,
      minutes: 0, minutes2w: 0, lastPlayed: 0,
      installed: false, sizeBytes: 0,
      images: pickImages(item),
      exes: [],
      launchUrl: null,
      installUrl: `com.epicgames.launcher://apps/${encodeURIComponent(`${item.namespace}:${item.id}:${appName}`)}?action=install`
    });
  }
  status.count = games.filter((g) => g.installed).length;
  status.owned = games.length;
  return { games, status };
}

module.exports = { library, defaultEpicDataPath, _test: { readInstalledList, readEgstoreManifest } };
