// Émulation : jeux rétro lancés avec les émulateurs déjà installés sur le PC.
// Hangar ne fournit ni ROM ni BIOS. Il parcourt les dossiers de ROMs choisis dans les Réglages,
// reconnaît la console (nom du dossier, sinon extension du fichier), trouve un émulateur installé
// pour cette console et le lance avec le jeu. Le temps de jeu est suivi grâce au processus lancé.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const controllers = require('./controllers');

const exists = (p) => { try { return !!p && fs.existsSync(p); } catch { return false; } };
const env = (k) => process.env[k] || '';
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');

// ---------- Consoles ----------
// run : émulateurs à essayer dans l'ordre (RetroArch avec ses cœurs, ou émulateur autonome)
// hints : noms de dossier qui désignent la console (comparés sans espaces ni accents)
// thumbs : nom du système dans la base d'images libretro (jaquettes)
const RA = (...cores) => ({ emu: 'retroarch', cores });
const SYSTEMS = {
  nes: { name: 'NES', chip: 'NES', exts: ['nes', 'fds', 'unf'], cart: true, hints: ['nes', 'famicom', 'nintendoentertainmentsystem', 'nintendonesfamicom'], thumbs: 'Nintendo - Nintendo Entertainment System', run: [RA('mesen', 'fceumm', 'nestopia')] },
  snes: { name: 'Super Nintendo', chip: 'SNES', exts: ['sfc', 'smc'], cart: true, hints: ['snes', 'supernes', 'supernintendo', 'superfamicom', 'sfc', 'supernintendoentertainmentsystem'], thumbs: 'Nintendo - Super Nintendo Entertainment System', run: [RA('snes9x', 'bsnes', 'bsnes_hd_beta')] },
  n64: { name: 'Nintendo 64', chip: 'N64', exts: ['z64', 'n64', 'v64'], cart: true, hints: ['n64', 'nintendo64'], thumbs: 'Nintendo - Nintendo 64', run: [RA('mupen64plus_next', 'parallel_n64'), { emu: 'project64' }] },
  gb: { name: 'Game Boy', chip: 'GB', exts: ['gb'], cart: true, hints: ['gb', 'gameboy'], thumbs: 'Nintendo - Game Boy', run: [RA('gambatte', 'sameboy', 'mgba'), { emu: 'mgba' }] },
  gbc: { name: 'Game Boy Color', chip: 'GBC', exts: ['gbc'], cart: true, hints: ['gbc', 'gameboycolor'], thumbs: 'Nintendo - Game Boy Color', run: [RA('gambatte', 'sameboy', 'mgba'), { emu: 'mgba' }] },
  gba: { name: 'Game Boy Advance', chip: 'GBA', exts: ['gba'], cart: true, hints: ['gba', 'gameboyadvance'], thumbs: 'Nintendo - Game Boy Advance', run: [RA('mgba', 'vba_next', 'vbam'), { emu: 'mgba' }] },
  nds: { name: 'Nintendo DS', chip: 'DS', exts: ['nds'], cart: true, hints: ['nds', 'ds', 'nintendods'], thumbs: 'Nintendo - Nintendo DS', run: [{ emu: 'melonds' }, RA('melondsds', 'melonds', 'desmume')] },
  md: { name: 'Mega Drive', chip: 'MD', exts: ['md', 'gen', 'smd'], cart: true, hints: ['md', 'megadrive', 'genesis', 'megadrivegenesis', 'segagenesis', 'segamegadrive'], thumbs: 'Sega - Mega Drive - Genesis', run: [RA('genesis_plus_gx', 'picodrive')] },
  sms: { name: 'Master System', chip: 'SMS', exts: ['sms'], cart: true, hints: ['sms', 'mastersystem', 'segamastersystem'], thumbs: 'Sega - Master System - Mark III', run: [RA('genesis_plus_gx', 'picodrive')] },
  ps1: { name: 'PlayStation', chip: 'PS1', exts: ['cue', 'chd', 'pbp', 'm3u', 'iso'], hints: ['ps1', 'psx', 'psone', 'playstation', 'playstation1'], thumbs: 'Sony - PlayStation', run: [{ emu: 'duckstation' }, RA('swanstation', 'mednafen_psx_hw', 'pcsx_rearmed')] },
  ps2: { name: 'PlayStation 2', chip: 'PS2', exts: ['iso', 'chd', 'cso'], hints: ['ps2', 'playstation2'], thumbs: 'Sony - PlayStation 2', run: [{ emu: 'pcsx2' }] },
  ps3: { name: 'PlayStation 3', chip: 'PS3', exts: ['iso'], hints: ['ps3', 'playstation3'], thumbs: 'Sony - PlayStation 3', run: [{ emu: 'rpcs3' }] },
  ps4: { name: 'PlayStation 4', chip: 'PS4', exts: [], hints: ['ps4', 'playstation4'], thumbs: null, run: [{ emu: 'shadps4' }] },
  psp: { name: 'PSP', chip: 'PSP', exts: ['cso', 'iso'], hints: ['psp', 'playstationportable'], thumbs: 'Sony - PlayStation Portable', run: [{ emu: 'ppsspp' }, RA('ppsspp')] },
  gc: { name: 'GameCube', chip: 'GC', exts: ['rvz', 'gcm', 'gcz', 'iso', 'ciso'], hints: ['gc', 'ngc', 'gamecube'], thumbs: 'Nintendo - GameCube', run: [{ emu: 'dolphin' }] },
  wii: { name: 'Wii', chip: 'WII', exts: ['wbfs', 'wia', 'rvz', 'iso'], hints: ['wii'], thumbs: 'Nintendo - Wii', run: [{ emu: 'dolphin' }] },
  wiiu: { name: 'Wii U', chip: 'WIIU', exts: ['wua', 'wux', 'rpx'], hints: ['wiiu'], thumbs: null, run: [{ emu: 'cemu' }] },
  switch: { name: 'Switch', chip: 'SWITCH', exts: ['nsp', 'xci'], hints: ['switch', 'nintendoswitch'], thumbs: null, run: [{ emu: 'ryujinx' }] }
};
// Extension présente sur plusieurs consoles et pas de nom de dossier parlant : console la plus probable
const DEFAULT_FOR_EXT = { cue: 'ps1', chd: 'ps1', pbp: 'ps1', m3u: 'ps1', cso: 'psp', rvz: 'gc' };
const ARCHIVES = ['zip', '7z'];

// ---------- Émulateurs ----------
const PF = () => [env('ProgramFiles'), env('ProgramFiles(x86)'), env('ProgramW6432')].filter(Boolean);
const LOCAL = () => env('LOCALAPPDATA');
const HOME = () => env('USERPROFILE') || env('HOME');
const EMULATORS = {
  retroarch: { name: 'RetroArch', exes: ['retroarch.exe'], dirs: () => ['C:\\RetroArch-Win64', 'C:\\RetroArch', path.join(env('APPDATA'), 'RetroArch'), ...PF().flatMap((p) => [path.join(p, 'RetroArch'), path.join(p, 'RetroArch-Win64')]), ...PF().map((p) => path.join(p, 'Steam', 'steamapps', 'common', 'RetroArch'))], args: (rom, core) => ['-L', core, rom] },
  duckstation: { name: 'DuckStation', exes: ['duckstation-qt-x64-ReleaseLTCG.exe', 'duckstation-qt.exe'], dirs: () => [path.join(LOCAL(), 'Programs', 'DuckStation'), ...PF().map((p) => path.join(p, 'DuckStation'))], args: (rom) => ['-batch', '--', rom] },
  pcsx2: { name: 'PCSX2', exes: ['pcsx2-qt.exe', 'pcsx2.exe'], dirs: () => [path.join(LOCAL(), 'Programs', 'PCSX2'), ...PF().map((p) => path.join(p, 'PCSX2'))], args: (rom) => ['-batch', '--', rom] },
  dolphin: { name: 'Dolphin', exes: ['Dolphin.exe'], dirs: () => PF().flatMap((p) => [path.join(p, 'Dolphin'), path.join(p, 'Dolphin-x64'), path.join(p, 'Dolphin Emulator')]), args: (rom) => ['-b', '-e', rom] },
  ppsspp: { name: 'PPSSPP', exes: ['PPSSPPWindows64.exe', 'PPSSPPWindows.exe'], dirs: () => PF().map((p) => path.join(p, 'PPSSPP')), args: (rom) => [rom] },
  melonds: { name: 'melonDS', exes: ['melonDS.exe'], dirs: () => PF().map((p) => path.join(p, 'melonDS')), args: (rom) => [rom] },
  mgba: { name: 'mGBA', exes: ['mGBA.exe'], dirs: () => PF().map((p) => path.join(p, 'mGBA')), args: (rom) => [rom] },
  project64: { name: 'Project64', exes: ['Project64.exe'], dirs: () => PF().flatMap((p) => [path.join(p, 'Project64 3.0'), path.join(p, 'Project64')]), args: (rom) => [rom] },
  cemu: { name: 'Cemu', exes: ['Cemu.exe'], dirs: () => [path.join(LOCAL(), 'Programs', 'Cemu'), ...PF().map((p) => path.join(p, 'Cemu'))], args: (rom) => ['-g', rom] },
  ryujinx: { name: 'Ryujinx', exes: ['Ryujinx.exe'], dirs: () => [path.join(LOCAL(), 'Programs', 'Ryujinx'), ...PF().map((p) => path.join(p, 'Ryujinx'))], args: (rom) => [rom] },
  // PS3 : on lance l'EBOOT.BIN du jeu (ou son .iso) sans l'interface de RPCS3
  rpcs3: { name: 'RPCS3', exes: ['rpcs3.exe'], dirs: () => [path.join(LOCAL(), 'Programs', 'RPCS3'), ...PF().map((p) => path.join(p, 'RPCS3')), 'C:\\RPCS3'], args: (rom) => ['--no-gui', rom] },
  // PS4 : on lance l'eboot.bin du jeu
  shadps4: { name: 'shadPS4', exes: ['shadPS4.exe', 'shadps4.exe'], dirs: () => [path.join(LOCAL(), 'Programs', 'shadPS4'), ...PF().map((p) => path.join(p, 'shadPS4')), 'C:\\shadPS4'], args: (rom) => ['-g', rom] }
};

// Dossiers où l'on range souvent ses émulateurs « portables » (un sous-dossier par émulateur)
function looseRoots(romFolders) {
  const h = HOME();
  const roots = ['C:\\Emulators', 'C:\\Emulateurs', 'C:\\Emulation', 'D:\\Emulators', 'D:\\Emulateurs', 'D:\\Emulation',
    h && path.join(h, 'Emulators'), h && path.join(h, 'Emulateurs'), h && path.join(h, 'Documents', 'Emulators'), h && path.join(h, 'Documents', 'Emulateurs'),
    h && path.join(h, 'Downloads'), h && path.join(h, 'Desktop')];
  // …\Retro\ROMs → …\Retro (les émulateurs sont souvent à côté des ROMs)
  for (const f of romFolders || []) roots.push(path.dirname(f));
  return [...new Set(roots.filter(Boolean))];
}

function findExe(dir, exes) {
  for (const x of exes) { const p = path.join(dir, x); if (exists(p)) return p; }
  return null;
}

// Emplacement de chaque émulateur : choisi dans les Réglages, sinon cherché aux endroits habituels
function detectEmulators(settings = {}) {
  const chosen = settings.emuPaths || {};
  const out = {};
  let loose = null; // sous-dossiers des dossiers « portables », lus une seule fois
  for (const [id, e] of Object.entries(EMULATORS)) {
    if (chosen[id] && exists(chosen[id])) { out[id] = chosen[id]; continue; }
    let found = null;
    for (const d of e.dirs()) if ((found = findExe(d, e.exes))) break;
    if (!found) {
      // Scoop (gestionnaire de paquets) : ~\scoop\apps\<nom>\current
      const sc = HOME() && path.join(HOME(), 'scoop', 'apps', id, 'current');
      if (sc) found = findExe(sc, e.exes);
    }
    if (!found) {
      if (!loose) {
        loose = [];
        for (const r of looseRoots(settings.romFolders)) {
          loose.push(r);
          try {
            for (const s of fs.readdirSync(r, { withFileTypes: true })) {
              if (!s.isDirectory()) continue;
              const sub = path.join(r, s.name);
              loose.push(sub);
              // …\Retro\Emulateurs\RetroArch : un niveau de plus sous un dossier « Emulateurs »
              if (/emul/i.test(s.name)) try { for (const t of fs.readdirSync(sub, { withFileTypes: true })) if (t.isDirectory()) loose.push(path.join(sub, t.name)); } catch { /* ignore */ }
            }
          } catch { /* ignore */ }
        }
      }
      for (const d of loose) if ((found = findExe(d, e.exes))) break;
    }
    out[id] = found;
  }
  return out;
}

// Cœurs RetroArch installés (…\RetroArch\cores\snes9x_libretro.dll → snes9x)
function retroarchCores(exe) {
  if (!exe) return new Map();
  const dir = path.join(path.dirname(exe), 'cores');
  const map = new Map();
  try { for (const f of fs.readdirSync(dir)) { const m = f.match(/^(.+)_libretro\.(dll|so|dylib)$/i); if (m) map.set(m[1].toLowerCase(), path.join(dir, f)); } } catch { /* ignore */ }
  return map;
}

// Émulateur à utiliser pour une console : le premier disponible dans l'ordre de préférence
// RPCS3 a besoin du firmware officiel de la PS3 (installé une fois depuis RPCS3)
const ps3FirmwareOk = (exe) => exists(path.join(path.dirname(exe), 'dev_flash', 'vsh', 'module', 'vsh.self'));
function planFor(sysId, emus, cores) {
  const sys = SYSTEMS[sysId];
  for (const r of sys.run) {
    const exe = emus[r.emu];
    if (!exe) continue;
    if (r.emu !== 'retroarch') return { emu: r.emu, exe };
    const core = r.cores.map((c) => cores.get(c)).find(Boolean);
    if (core) return { emu: 'retroarch', exe, core, coreName: path.basename(core).replace(/_libretro\.\w+$/i, '') };
  }
  return null;
}
// Ce qu'il manque pour jouer (affiché à la place du bouton Jouer)
// { text, emu, core } : emu = émulateur à installer, core = cœur RetroArch à ajouter
function missingFor(sysId, emus) {
  const sys = SYSTEMS[sysId];
  const first = sys.run[0];
  if (first.emu === 'retroarch' && emus.retroarch) return { text: `Ajouter le cœur ${first.cores[0]}`, emu: null, core: first.cores[0] };
  return { text: `Installer ${EMULATORS[first.emu].name}`, emu: first.emu, core: null };
}

// ---------- Dossiers de ROMs ----------
// Console d'après le chemin : le dossier le plus proche du fichier qui porte un nom de console
const BRANDS = /^(sony|nintendo|sega|microsoft)/;
const HINTS = new Map();
for (const [id, s] of Object.entries(SYSTEMS)) for (const h of s.hints) HINTS.set(h, id);
// Nom de dossier → console : le nom entier (« Sony - PlayStation 2 »), sinon un de ses mots
// ou plusieurs mots qui se suivent (« ROM Gamecube », « Jeux Super Nintendo », « PS2 Jeux »)
function systemFromName(name) {
  const n = norm(name);
  const whole = HINTS.get(n) || HINTS.get(n.replace(BRANDS, ''));
  if (whole) return whole;
  const words = String(name).toLowerCase().normalize('NFD').split(/[^a-z0-9]+/).filter(Boolean);
  const cands = [];
  for (let len = Math.min(4, words.length); len >= 1; len--) for (let i = 0; i + len <= words.length; i++) cands.push(words.slice(i, i + len).join(''));
  for (const c of cands) { const id = HINTS.get(c); if (id) return id; }
  return null;
}
function systemFromPath(file, root) {
  let dir = path.dirname(file);
  const stop = path.dirname(root);
  for (let i = 0; i < 6 && dir && dir !== stop && dir !== path.dirname(dir); i++) {
    const id = systemFromName(path.basename(dir));
    if (id) return id;
    dir = path.dirname(dir);
  }
  return null;
}

// Console d'un .iso d'après son contenu (marques présentes dans l'en-tête du disque)
function sniffIso(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(0x20);
    fs.readSync(fd, head, 0, 0x20, 0);
    if (head.readUInt32BE(0x1C) === 0xC2339F3D) return 'gc';
    if (head.readUInt32BE(0x18) === 0x5D1C9EA3) return 'wii';
    // disque ISO 9660 : identifiant du système en 0x8008 (PLAYSTATION, PSP GAME)
    const pvd = Buffer.alloc(0x48);
    fs.readSync(fd, pvd, 0, 0x48, 0x8000);
    if (pvd.toString('latin1', 1, 6) === 'CD001') {
      const sys = pvd.toString('latin1', 8, 40).trim();
      if (/^PS3VOLUME/.test(pvd.toString('latin1', 40, 72).trim()) || /^PS3/.test(sys)) return 'ps3';
      if (/^PSP GAME/.test(sys)) return 'psp';
      if (/^PLAYSTATION/.test(sys)) return fs.fstatSync(fd).size > 900 * 1024 * 1024 ? 'ps2' : 'ps1';
    }
  } catch { /* fichier illisible */ } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ignore */ } }
  return null;
}
const ONLY_EXT = new Map();
{
  const count = new Map();
  for (const s of Object.values(SYSTEMS)) for (const e of s.exts) count.set(e, (count.get(e) || 0) + 1);
  for (const [id, s] of Object.entries(SYSTEMS)) for (const e of s.exts) if (count.get(e) === 1) ONLY_EXT.set(e, id);
}
function systemFor(file, root) {
  const ext = path.extname(file).slice(1).toLowerCase();
  if (ext === 'iso' || ext === 'gcm') { const sniffed = sniffIso(file); if (sniffed) return sniffed; }
  const hinted = systemFromPath(file, root);
  if (hinted) {
    const s = SYSTEMS[hinted];
    if (s.exts.includes(ext) || (s.cart && ARCHIVES.includes(ext)) || (hinted === 'md' && ext === 'bin')) return hinted;
    return null;
  }
  return ONLY_EXT.get(ext) || DEFAULT_FOR_EXT[ext] || null;
}

// Nom lisible : « Legend of Zelda, The - A Link to the Past (Europe) (Rev 1) » → « The Legend of Zelda - A Link to the Past »
// Région et langues collées au nom (« Mario-Smash-Football-Europe-En-Fr-De-Es-It »)
const REGION_WORDS = /^(europe|eur|pal|usa|us|ntsc|japan|jap|jpn|france|fr|en|de|es|it|nl|pt|sv|no|da|fi|pl|ru|ja|ko|zh|multi\d*|rev\s?\d+|v\d+(\.\d+)*)$/i;
function cleanTitle(stem) {
  let t = stem.replace(/_/g, ' ');
  // nom sans espaces, mots séparés par des tirets ou des points : on remet des espaces,
  // et on retire la région et les langues collées à la fin (« …-Europe-En-Fr-De »)
  const glued = !/\s/.test(t) && /[-.]/.test(t);
  if (glued) t = t.replace(/[-.]+/g, ' ');
  t = t.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+/g, ' ').trim();
  if (glued) {
    const words = t.split(' ');
    while (words.length > 1 && REGION_WORDS.test(words[words.length - 1])) words.pop();
    t = words.join(' ');
  }
  t = t.replace(/^(.+?), (The|A|An|Les|Le|La)( - .*)?$/i, (_m, a, art, rest = '') => `${art} ${a}${rest}`);
  return t || stem;
}

const ROM_EXTS = new Set([...Object.values(SYSTEMS).flatMap((s) => s.exts), ...ARCHIVES, 'bin']);
// Jeux PS3 / PS4 rangés en dossier :
//  - PS3 (copie de disque) : <jeu>\PS3_GAME\USRDIR\EBOOT.BIN
//  - PS3 (jeu PSN)          : <jeu>\USRDIR\EBOOT.BIN + PARAM.SFO
//  - PS4                     : <jeu>\eboot.bin + sce_sys\param.sfo
function folderGame(dir) {
  const j = (...p) => path.join(dir, ...p);
  if (exists(j('PS3_GAME', 'USRDIR', 'EBOOT.BIN'))) return { sys: 'ps3', target: j('PS3_GAME', 'USRDIR', 'EBOOT.BIN'), sfo: j('PS3_GAME', 'PARAM.SFO'), icon: j('PS3_GAME', 'ICON0.PNG'), hero: j('PS3_GAME', 'PIC1.PNG') };
  if (exists(j('USRDIR', 'EBOOT.BIN')) && exists(j('PARAM.SFO'))) return { sys: 'ps3', target: j('USRDIR', 'EBOOT.BIN'), sfo: j('PARAM.SFO'), icon: j('ICON0.PNG'), hero: j('PIC1.PNG') };
  if (exists(j('eboot.bin')) && exists(j('sce_sys', 'param.sfo'))) return { sys: 'ps4', target: j('eboot.bin'), sfo: j('sce_sys', 'param.sfo'), icon: j('sce_sys', 'icon0.png'), hero: j('sce_sys', 'pic1.png') };
  return null;
}
// Fichier PARAM.SFO (PS3, PS4, PSP) : titre du jeu, code du jeu…
function readSfo(file) {
  try {
    const b = fs.readFileSync(file);
    if (b.length < 20 || b.readUInt32BE(0) !== 0x00505346) return {};
    const keys = b.readUInt32LE(8), data = b.readUInt32LE(12), n = b.readUInt32LE(16), out = {};
    for (let i = 0; i < n; i++) {
      const e = 20 + i * 16;
      const ko = b.readUInt16LE(e), fmt = b.readUInt16LE(e + 2), len = b.readUInt32LE(e + 4), off = b.readUInt32LE(e + 12);
      let k = '';
      for (let x = keys + ko; x < b.length && b[x]; x++) k += String.fromCharCode(b[x]);
      if (fmt === 0x0404) out[k] = b.readUInt32LE(data + off);
      else out[k] = b.toString('utf8', data + off, data + off + len).replace(/\0+$/, '');
    }
    return out;
  } catch { return {}; }
}
// Images locales des jeux (icône, fond) servies par Hangar via libimg://emu/<code>
const localImages = new Map();
function localImage(file) {
  if (!exists(file)) return null;
  const tok = crypto.createHash('sha1').update(file.toLowerCase()).digest('hex').slice(0, 16);
  localImages.set(tok, file);
  return `libimg://emu/${tok}${path.extname(file).toLowerCase()}`;
}
const localImagePath = (name) => localImages.get(String(name).replace(/\.[a-z0-9]+$/i, '')) || null;
// Jaquettes PS3 sur GameTDB, d'après le code du jeu (BLES00680, NPUB31154…)
function ps3Covers(id) {
  if (!/^[A-Z]{4}\d{5}$/.test(id || '')) return [];
  const r = id[2] === 'U' || id[3] === 'U' ? ['US', 'EN'] : id[2] === 'J' || id[3] === 'J' ? ['JA', 'US'] : ['EN', 'FR', 'US'];
  return r.flatMap((reg) => [`https://art.gametdb.com/ps3/cover/${reg}/${id}.jpg`, `https://art.gametdb.com/ps3/cover/${reg}/${id}.png`]);
}

function scanFolder(root, onFile, onFolderGame = () => {}) {
  let seen = 0;
  const walk = (dir, depth) => {
    if (depth > 6 || seen > 40000) return;
    if (depth > 0) { const fg = folderGame(dir); if (fg) { onFolderGame(dir, fg); return; } }
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (++seen > 40000) return;
      if (e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (ROM_EXTS.has(path.extname(e.name).slice(1).toLowerCase())) onFile(p);
    }
  };
  walk(root, 0);
}

// Jaquette depuis la base d'images libretro (marche quand le fichier porte le nom « officiel » No-Intro / Redump)
function boxart(sysId, file) {
  const s = SYSTEMS[sysId];
  if (!s.thumbs) return [];
  const stem = path.basename(file, path.extname(file)).replace(/[&*/:`<>?\\|"]/g, '_');
  return [`https://thumbnails.libretro.com/${encodeURIComponent(s.thumbs)}/Named_Boxarts/${encodeURIComponent(stem)}.png`];
}

// ---------- Dossier de ROMs tout prêt ----------
// ROMs\<console> : un sous-dossier par console, nommé pour être reconnu par Hangar
const CONSOLE_FOLDERS = ['NES', 'SNES', 'Nintendo 64', 'GameCube', 'Wii', 'Wii U', 'Switch', 'Game Boy', 'Game Boy Color', 'Game Boy Advance', 'Nintendo DS',
  'PlayStation', 'PlayStation 2', 'PlayStation 3', 'PlayStation 4', 'PSP', 'Mega Drive', 'Master System'];
const README = `Dossier de ROMs pour Hangar
===========================

Range chaque jeu dans le dossier de sa console : Hangar reconnaît la console grâce au nom du dossier
et lance le jeu avec le bon émulateur.

  SNES\\Super Mario World (Europe).sfc
  PlayStation\\Final Fantasy VII (Europe) (Disc 1).cue (+ ses fichiers .bin)
  GameCube\\Metroid Prime (Europe).iso

Conseils
- Garde le nom « officiel » du fichier (avec la région entre parenthèses) : Hangar trouve alors sa jaquette tout seul.
- Un jeu sur plusieurs disques n'apparaît qu'une fois dans Hangar.
- PS3 et PS4 : mets le dossier complet du jeu (avec PS3_GAME, ou avec eboot.bin et sce_sys) dans PlayStation 3 / PlayStation 4.
  Pour la PS3, installe une fois le firmware officiel dans RPCS3 (Fichier › Installer le firmware).
- Les dossiers vides ne gênent pas : supprime ceux des consoles que tu n'as pas si tu préfères.

Hangar ne fournit ni ROM ni BIOS : utilise les copies de tes propres jeux et consoles.
`;
function createRomFolder(parent) {
  const root = path.join(parent, 'ROMs');
  fs.mkdirSync(root, { recursive: true });
  for (const c of CONSOLE_FOLDERS) fs.mkdirSync(path.join(root, c), { recursive: true });
  const readme = path.join(root, 'LISEZ-MOI.txt');
  if (!exists(readme)) fs.writeFileSync(readme, README.replace(/\n/g, '\r\n'), 'utf8');
  return root;
}

// ---------- Jaquettes ----------
// 1. GameCube / Wii : code du jeu inscrit au début du disque (GZ2P01…) → jaquette GameTDB (comme Dolphin)
// 2. Autres consoles : liste des jaquettes libretro de la console, comparée au titre (même si le nom du
//    fichier n'est pas exactement le nom « officiel »), mise en cache 30 jours
// Code du jeu (6 caractères) ; son emplacement dépend du format : .iso/.gcm au début,
// .rvz/.wia dans leur en-tête (0x58), .ciso après sa table (0x8000), .wbfs après son premier secteur
function discId(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const read = (pos, len) => { const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, pos); return b; };
    const magic = read(0, 4).toString('latin1');
    let at = 0;
    if (magic === 'RVZ\x01' || magic === 'WIA\x01') at = 0x58;
    else if (magic === 'CISO') at = 0x8000;
    else if (magic === 'WBFS') at = 1 << read(8, 1)[0];
    const id = read(at, 6).toString('latin1');
    return /^[A-Z0-9]{6}$/.test(id) ? id : null;
  } catch { return null; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ignore */ } }
}
function gametdbCovers(id) {
  const regions = { E: ['US', 'EN'], P: ['EN', 'FR', 'US'], J: ['JA', 'US'], K: ['KO', 'US'] }[id[3]] || ['EN', 'US'];
  return regions.map((r) => `https://art.gametdb.com/wii/cover/${r}/${id}.png`);
}
const libretroUrl = (thumbs, name) => `https://thumbnails.libretro.com/${encodeURIComponent(thumbs)}/Named_Boxarts/${encodeURIComponent(name)}.png`;

// Comparaison de titres : mots sans les articles ; les numéros (2, II, VII…) doivent être les mêmes
const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'le', 'la', 'les', 'l', 'de', 'des', 'du', 'd', 'et']);
const NUM = /^(\d+|[ivx]+)$/;
function titleWords(t) {
  return String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s*[([][^)\]]*[)\]]/g, ' ')
    .replace(/^(.+?), (the|a|an)\b/, '$2 $1').split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w));
}
function similarity(a, b) {
  if (!a.length || !b.length) return 0;
  const na = a.filter((w) => NUM.test(w)).sort().join(' '), nb = b.filter((w) => NUM.test(w)).sort().join(' ');
  if (na !== nb) return 0;
  if (a.join(' ') === b.join(' ')) return 1;
  const B = new Set(b);
  const inter = a.filter((w) => B.has(w)).length;
  return (2 * inter) / (a.length + b.length);
}
const REGION_RANK = (name) => (/\((?:[^)]*\b)?(France|Europe)\b/i.test(name) ? 0 : /\((?:[^)]*\b)?USA\b/i.test(name) ? 1 : /\(World\)/i.test(name) ? 2 : 3);
function bestThumb(title, names) {
  const words = titleWords(title);
  let best = null, bestScore = 0;
  for (const n of names) {
    const sc = similarity(words, titleWords(n));
    if (sc > bestScore || (sc === bestScore && best && REGION_RANK(n) < REGION_RANK(best))) { best = n; bestScore = sc; }
  }
  return bestScore >= 0.75 ? best : null;
}
// Liste des jaquettes d'une console (page d'index du serveur libretro)
async function thumbIndex(thumbs, cache) {
  const hit = cache[thumbs];
  if (hit && Date.now() - hit.at < 30 * 86400000 && hit.names?.length) return hit.names;
  const r = await fetch(`https://thumbnails.libretro.com/${encodeURIComponent(thumbs)}/Named_Boxarts/`, { headers: { 'User-Agent': 'Hangar-Launcher' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const html = await r.text();
  const names = [...html.matchAll(/href="([^"?/]+)\.png"/gi)].map((m) => { try { return decodeURIComponent(m[1]); } catch { return m[1]; } });
  if (names.length) cache[thumbs] = { at: Date.now(), names };
  return names;
}
// Complète les jaquettes des jeux rétro ; cache = objet gardé dans les données de Hangar
async function enrichArt(games, cache) {
  const bySys = new Map();
  for (const g of games) if (g.source === 'emu' && SYSTEMS[g.system]?.thumbs) (bySys.get(g.system) || bySys.set(g.system, []).get(g.system)).push(g);
  await Promise.all([...bySys].map(async ([sysId, list]) => {
    const thumbs = SYSTEMS[sysId].thumbs;
    let names;
    try { names = await thumbIndex(thumbs, cache); } catch (e) { console.error('[jaquettes]', thumbs, e.message); return; }
    const set = new Set(names);
    for (const g of list) {
      const stem = g.romStem.replace(/[&*/:`<>?\\|"]/g, '_');
      const name = set.has(stem) ? stem : bestThumb(g.title, names);
      if (!name) continue;
      const url = libretroUrl(thumbs, name);
      const covers = (g.images.cover || []).filter((u) => !u.includes('thumbnails.libretro.com'));
      // GameTDB d'abord pour GameCube/Wii (code du disque, toujours exact), sinon libretro
      g.images.cover = g.discId ? [...covers, url] : [url, ...covers];
    }
  }));
}

// ---------- Bibliothèque ----------
const plans = new Map(); // clé du jeu → { exe, args, rom }
let lastStatus = { folders: 0, games: 0, emulators: {}, systems: {} };

function library(settings = {}) {
  const folders = (settings.romFolders || []).filter(exists);
  const emus = detectEmulators(settings);
  const cores = retroarchCores(emus.retroarch);
  const games = [];
  const seen = new Set();
  const systems = {};
  plans.clear();
  for (const root of folders) {
    const files = [], folderGames = [];
    scanFolder(root, (f) => files.push(f), (dir, fg) => folderGames.push([dir, fg]));
    files.sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
    const dirsWithCue = new Set(files.filter((f) => /\.(cue|m3u)$/i.test(f)).map((f) => path.dirname(f).toLowerCase()));
    for (const file of files) {
      const ext = path.extname(file).slice(1).toLowerCase();
      // pistes d'un jeu en .cue/.bin : seul le .cue compte ; disques d'un .m3u : seul le .m3u compte
      if (ext === 'bin' && dirsWithCue.has(path.dirname(file).toLowerCase())) continue;
      const sysId = systemFor(file, root);
      if (!sysId) continue;
      const title = cleanTitle(path.basename(file, path.extname(file)));
      // un jeu sur plusieurs disques (Disc 1, Disc 2…) n'apparaît qu'une fois
      const dedupe = `${sysId}|${norm(title)}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      const sys = SYSTEMS[sysId];
      const id = (sysId === 'gc' || sysId === 'wii') && /\.(iso|gcm|rvz|wia|ciso|wbfs)$/i.test(file) ? discId(file) : null;
      const key = 'emu-' + crypto.createHash('sha1').update(file.toLowerCase()).digest('hex').slice(0, 12);
      let plan = planFor(sysId, emus, cores);
      let miss = plan ? null : missingFor(sysId, emus);
      if (plan && plan.emu === 'rpcs3' && !ps3FirmwareOk(plan.exe)) { miss = { text: 'Installer le firmware PS3', emu: null, core: null, firmware: 'rpcs3' }; plan = null; }
      if (plan) plans.set(key, { emu: plan.emu, exe: plan.exe, rom: file, args: EMULATORS[plan.emu].args(file, plan.core) });
      systems[sysId] = (systems[sysId] || 0) + 1;
      games.push({
        key, source: 'emu', id: key, title,
        system: sysId, systemName: sys.name, chip: sys.chip,
        emulator: plan ? (plan.emu === 'retroarch' ? `RetroArch · ${plan.coreName}` : EMULATORS[plan.emu].name) : null,
        missing: miss?.text || null, missingEmu: miss?.emu || null, missingCore: miss?.core || null, missingFirmware: miss?.firmware || null,
        romFile: path.basename(file),
        minutes: 0, minutes2w: 0, lastPlayed: 0,
        sizeBytes: (() => { try { return fs.statSync(file).size; } catch { return 0; } })(),
        romStem: path.basename(file, path.extname(file)),
        discId: id,
        images: { cover: [...(id ? gametdbCovers(id) : []), ...boxart(sysId, file)] },
        installed: true, canPlay: !!plan, installUrl: null
      });
    }
    // Jeux PS3 / PS4 en dossier : titre et code lus dans PARAM.SFO, icône du jeu
    for (const [dir, fg] of folderGames) {
      const sfo = readSfo(fg.sfo);
      const title = cleanTitle(String(sfo.TITLE || path.basename(dir)).replace(/[\r\n]+/g, ' ').replace(/[®™©]/g, ''));
      const dedupe = `${fg.sys}|${norm(title)}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      const sys = SYSTEMS[fg.sys];
      const titleId = String(sfo.TITLE_ID || '').trim();
      const key = 'emu-' + crypto.createHash('sha1').update(dir.toLowerCase()).digest('hex').slice(0, 12);
      let plan = planFor(fg.sys, emus, cores);
      let miss = plan ? null : missingFor(fg.sys, emus);
      // PS3 : sans firmware, RPCS3 ne lance rien
      if (plan && plan.emu === 'rpcs3' && !ps3FirmwareOk(plan.exe)) { miss = { text: 'Installer le firmware PS3', emu: null, core: null, firmware: 'rpcs3' }; plan = null; }
      if (plan) plans.set(key, { emu: plan.emu, exe: plan.exe, rom: fg.target, args: EMULATORS[plan.emu].args(fg.target) });
      systems[fg.sys] = (systems[fg.sys] || 0) + 1;
      const icon = localImage(fg.icon), hero = localImage(fg.hero);
      games.push({
        key, source: 'emu', id: key, title,
        system: fg.sys, systemName: sys.name, chip: sys.chip,
        emulator: plan ? EMULATORS[plan.emu].name : null,
        missing: miss?.text || null, missingEmu: miss?.emu || null, missingCore: miss?.core || null, missingFirmware: miss?.firmware || null,
        romFile: titleId ? `${titleId} · ${path.basename(dir)}` : path.basename(dir),
        minutes: 0, minutes2w: 0, lastPlayed: 0, sizeBytes: 0,
        romStem: title, discId: titleId || null, folderGame: true,
        images: { cover: [...(fg.sys === 'ps3' ? ps3Covers(titleId) : []), ...(icon ? [icon] : [])], hero: hero ? [hero] : [], header: icon ? [icon] : [] },
        installed: true, canPlay: !!plan, installUrl: null
      });
    }
  }
  lastStatus = {
    folders: folders.length, games: games.length, systems,
    emulators: Object.fromEntries(Object.entries(emus).map(([id, p]) => [id, p ? { path: p } : null])),
    cores: [...cores.keys()]
  };
  return { games, status: lastStatus };
}

// Liste pour les Réglages : chaque émulateur, trouvé ou non, et les consoles qu'il fait tourner
function emulatorList(settings = {}) {
  const emus = detectEmulators(settings);
  return Object.entries(EMULATORS).map(([id, e]) => ({
    id, name: e.name, path: emus[id], chosen: !!settings.emuPaths?.[id],
    systems: Object.values(SYSTEMS).filter((s) => s.run.some((r) => r.emu === id)).map((s) => s.name)
  }));
}

// ---------- Lancement et suivi ----------
const running = new Map(); // clé → { pid, exe }
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// Ouvre l'émulateur lui-même, sans jeu (par exemple pour installer le firmware PS3 dans RPCS3)
function openEmulator(id, settings = {}) {
  const exe = detectEmulators(settings)[id];
  if (!exe) return false;
  try { const c = spawn(exe, [], { cwd: path.dirname(exe), detached: true, stdio: 'ignore' }); c.on('error', () => {}); c.unref(); return true; } catch { return false; }
}

function launch(key) {
  const p = plans.get(key);
  if (!p || !exists(p.exe) || !exists(p.rom)) return false;
  // Manette prête dès le lancement (configuration écrite seulement si aucune manette n'est déjà réglée)
  if (controllers.prepare(p.emu, p.exe)) console.log('[manette] configuration manette ajoutée pour', p.emu);
  try {
    const child = spawn(p.exe, p.args, { cwd: path.dirname(p.exe), detached: true, stdio: 'ignore', windowsHide: false });
    child.on('error', (e) => { console.error('[emulation] lancement', e); running.delete(key); });
    child.on('exit', () => { if (running.get(key)?.pid === child.pid) running.delete(key); });
    child.unref();
    if (child.pid) running.set(key, { pid: child.pid, exe: path.basename(p.exe).toLowerCase() });
    return true;
  } catch (e) { console.error('[emulation] lancement', e); return false; }
}

function runningKeys() {
  for (const [k, r] of running) if (!alive(r.pid)) running.delete(k);
  return [...running.keys()];
}

// Même forme que tracker.gameState, pour la surveillance de fin de partie
function gameState(key) {
  const r = running.get(key);
  const on = !!r && alive(r.pid);
  return { running: on, pids: on ? [r.pid] : [], sure: true, procs: on ? [r.exe] : [] };
}

// +1 minute de jeu par minute où l'émulateur lancé par Hangar tourne
function startTracking(onMinute) {
  const t = setInterval(() => { for (const k of runningKeys()) onMinute(k); }, 60_000);
  return () => clearInterval(t);
}

module.exports = { library, enrichArt, emulatorList, createRomFolder, CONSOLE_FOLDERS, launch, openEmulator, localImagePath, runningKeys, gameState, startTracking, status: () => lastStatus, EMULATORS, SYSTEMS, _test: { systemFor, cleanTitle, boxart, systemFromName, sniffIso, discId, bestThumb, titleWords, readSfo, folderGame } };
