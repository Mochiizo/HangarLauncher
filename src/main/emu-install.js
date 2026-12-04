// Installation des émulateurs depuis Hangar.
// Hangar télécharge la dernière version officielle (site ou GitHub de chaque émulateur), la décompresse
// dans son dossier de données (%APPDATA%\Hangar\emulateurs\<nom>) et la retient dans les Réglages.
// Pour RetroArch, il ajoute aussi les cœurs des consoles les plus courantes (NES, SNES, N64, Game Boy…).
// Aucune ROM ni aucun BIOS n'est jamais téléchargé.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const UA = { 'User-Agent': 'Hangar-Launcher', Accept: 'application/vnd.github+json' };

async function json(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
  return r.json();
}
async function text(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA['User-Agent'] } });
  if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
  return r.text();
}
// Fichier d'une version publiée sur GitHub, choisi d'après son nom
async function githubAsset(repo, re, tag = null) {
  const rel = await json(`https://api.github.com/repos/${repo}/releases/${tag ? `tags/${tag}` : 'latest'}`);
  const a = (rel.assets || []).find((x) => re.test(x.name));
  if (!a) throw new Error(`Aucun fichier Windows trouvé pour ${repo} (${rel.tag_name})`);
  return { url: a.browser_download_url, version: rel.tag_name };
}
const latestTag = async (repo) => String((await json(`https://api.github.com/repos/${repo}/releases/latest`)).tag_name || '').replace(/^v/, '');

// Où trouver chaque émulateur (Windows 64 bits)
const SOURCES = {
  retroarch: async () => {
    const v = await latestTag('libretro/RetroArch');
    return { url: `https://buildbot.libretro.com/stable/${v}/windows/x86_64/RetroArch.7z`, version: v };
  },
  duckstation: () => githubAsset('stenzek/duckstation', /^duckstation-windows-x64-release\.zip$/i, 'latest'),
  pcsx2: () => githubAsset('PCSX2/pcsx2', /windows-x64-Qt\.7z$/i),
  ppsspp: async () => {
    const v = await latestTag('hrydgard/ppsspp');
    return { url: `https://www.ppsspp.org/files/${v.replace(/\./g, '_')}/ppsspp_win.zip`, version: v };
  },
  dolphin: async () => {
    // pas de version Windows sur GitHub : on prend le lien de la dernière version stable sur dolphin-emu.org
    const html = await text('https://dolphin-emu.org/download/');
    const m = html.match(/https:\/\/dl\.dolphin-emu\.org\/releases\/[^"'\s]+?-x64\.7z/i);
    if (!m) throw new Error('Lien de téléchargement de Dolphin introuvable');
    return { url: m[0], version: (m[0].match(/dolphin-([\w.-]+?)-x64\.7z/i) || [])[1] || '' };
  },
  melonds: () => githubAsset('melonDS-emu/melonDS', /win.*\.zip$/i),
  mgba: () => githubAsset('mgba-emu/mgba', /win64\.7z$/i),
  cemu: () => githubAsset('cemu-project/Cemu', /windows-x64\.zip$/i),
  rpcs3: () => githubAsset('RPCS3/rpcs3-binaries-win', /win64.*\.7z$/i),
  shadps4: () => githubAsset('shadps4-emu/shadPS4', /win64[-_]qt.*\.zip$/i)
};
const installable = (id) => !!SOURCES[id];

// Cœurs RetroArch installés avec lui : un par console courante
const DEFAULT_CORES = ['mesen', 'snes9x', 'mupen64plus_next', 'gambatte', 'mgba', 'genesis_plus_gx', 'swanstation', 'melondsds'];

// 7-Zip (fourni avec Hangar) : décompresse les .7z et les .zip
function sevenZip() {
  const p = require('7zip-bin').path7za;
  return p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
}
function extract(archive, dir) {
  fs.mkdirSync(dir, { recursive: true });
  return new Promise((resolve, reject) => {
    const p = spawn(sevenZip(), ['x', archive, `-o${dir}`, '-y', '-bso0', '-bsp0'], { windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`Décompression impossible (${code}) ${err.slice(0, 200)}`))));
  });
}

async function download(url, file, onProgress) {
  const r = await fetch(url, { headers: { 'User-Agent': UA['User-Agent'] } });
  if (!r.ok || !r.body) throw new Error(`Téléchargement impossible : HTTP ${r.status}`);
  const total = Number(r.headers.get('content-length')) || 0;
  let got = 0, last = 0;
  const body = Readable.fromWeb(r.body);
  body.on('data', (c) => {
    got += c.length;
    if (Date.now() - last > 200) { last = Date.now(); onProgress?.(total ? got / total : null, got); }
  });
  await pipeline(body, fs.createWriteStream(file));
  onProgress?.(1, got);
}

// Premier fichier qui porte l'un des noms donnés (l'archive peut contenir un sous-dossier)
function findFile(dir, names, depth = 0) {
  if (depth > 3) return null;
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  const want = names.map((n) => n.toLowerCase());
  for (const e of list) if (e.isFile() && want.includes(e.name.toLowerCase())) return path.join(dir, e.name);
  for (const e of list) if (e.isDirectory()) { const f = findFile(path.join(dir, e.name), names, depth + 1); if (f) return f; }
  return null;
}

// Un cœur RetroArch (…\cores\snes9x_libretro.dll)
async function installCore(retroarchExe, core, tmpDir, onProgress) {
  const coresDir = path.join(path.dirname(retroarchExe), 'cores');
  const zip = path.join(tmpDir, `${core}.zip`);
  await download(`https://buildbot.libretro.com/nightly/windows/x86_64/latest/${core}_libretro.dll.zip`, zip, onProgress);
  await extract(zip, coresDir);
  fs.rmSync(zip, { force: true });
  return path.join(coresDir, `${core}_libretro.dll`);
}

// Installe un émulateur ; onProgress({ phase, percent, text }) ; renvoie le chemin de son .exe
async function install(id, { baseDir, exes, onProgress }) {
  if (!SOURCES[id]) throw new Error('Cet émulateur ne peut pas être installé depuis Hangar');
  const say = (phase, percent, txt) => onProgress?.({ id, phase, percent, text: txt });
  say('search', null, 'Recherche de la dernière version…');
  const { url, version } = await SOURCES[id]();
  const target = path.join(baseDir, id);
  const tmp = path.join(baseDir, '_telechargements');
  fs.mkdirSync(tmp, { recursive: true });
  const archive = path.join(tmp, path.basename(new URL(url).pathname));
  await download(url, archive, (p) => say('download', p, `Téléchargement${version ? ` de la version ${version}` : ''}…`));
  say('extract', null, 'Installation…');
  fs.rmSync(target, { recursive: true, force: true });
  await extract(archive, target);
  fs.rmSync(archive, { force: true });
  const exe = findFile(target, exes);
  if (!exe) throw new Error("Programme introuvable après l'installation");
  // DuckStation, PCSX2, Dolphin : un fichier « portable.txt » garde leurs réglages à côté du programme
  if (id === 'duckstation' || id === 'pcsx2' || id === 'dolphin') try { fs.writeFileSync(path.join(path.dirname(exe), 'portable.txt'), ''); } catch { /* ignore */ }
  if (id === 'retroarch') {
    for (let i = 0; i < DEFAULT_CORES.length; i++) {
      const c = DEFAULT_CORES[i];
      say('cores', i / DEFAULT_CORES.length, `Ajout des consoles (${i + 1}/${DEFAULT_CORES.length})…`);
      try { await installCore(exe, c, tmp, null); } catch (e) { console.error('[emu-install] cœur', c, e.message); }
    }
  }
  say('done', 1, 'Installé');
  return { exe, version };
}

module.exports = { install, installCore, installable, DEFAULT_CORES };
