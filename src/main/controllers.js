// Manette prête dès le lancement d'un jeu.
// Avant chaque lancement, Hangar vérifie la configuration de l'émulateur : si le joueur 1 n'a aucune
// manette assignée (réglages d'origine, clavier seul), il y écrit une configuration manette standard
// (Xbox, et les manettes reconnues par SDL : PlayStation, Switch Pro…). Une configuration manette déjà
// faite par le joueur n'est jamais modifiée ; le fichier d'origine est gardé en .avant-hangar.
//  - RetroArch, PPSSPP, mGBA : détection automatique déjà intégrée ; Hangar ajoute seulement « Start + Select
//    pour quitter » à RetroArch.
//  - DuckStation, PCSX2 : manette SDL n° 1 sur le port 1.
//  - Dolphin : manette GameCube n° 1 sur la manette Xbox (XInput) n° 1.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const exists = (p) => { try { return !!p && fs.existsSync(p); } catch { return false; } };
const env = (k) => process.env[k] || '';

// ---------- Petit lecteur/écrivain de fichiers .ini (garde l'ordre et les commentaires) ----------
function readIni(file) {
  const out = { sections: [], text: '' };
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { /* fichier absent */ }
  out.text = text;
  let cur = { name: '', lines: [] };
  out.sections.push(cur);
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*\[([^\]]+)\]\s*$/);
    if (m) { cur = { name: m[1], lines: [] }; out.sections.push(cur); } else cur.lines.push(line);
  }
  return out;
}
const keyOf = (line) => { const m = line.match(/^\s*([^=;#]+?)\s*=/); return m ? m[1] : null; };
const valOf = (line) => line.slice(line.indexOf('=') + 1).trim();
function sectionValues(ini, name) {
  const s = ini.sections.find((x) => x.name.toLowerCase() === name.toLowerCase());
  return s ? s.lines.filter(keyOf).map((l) => [keyOf(l), valOf(l)]) : [];
}
function setValues(ini, name, entries) {
  let s = ini.sections.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!s) {
    const last = ini.sections[ini.sections.length - 1];
    if (last.lines.length && last.lines[last.lines.length - 1].trim() !== '') last.lines.push('');
    s = { name, lines: [] }; ini.sections.push(s);
  }
  for (const [k, v] of entries) {
    const i = s.lines.findIndex((l) => keyOf(l)?.toLowerCase() === k.toLowerCase());
    if (i >= 0) s.lines[i] = `${k} = ${v}`; else {
      let at = s.lines.length;
      while (at > 0 && s.lines[at - 1].trim() === '') at--; // avant les lignes vides de fin de section
      s.lines.splice(at, 0, `${k} = ${v}`);
    }
  }
}
function writeIni(file, ini) {
  const text = ini.sections.map((s) => (s.name ? [`[${s.name}]`, ...s.lines] : s.lines).join('\r\n')).filter((t, i) => i > 0 || t.trim()).join('\r\n');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (ini.text && !exists(file + '.avant-hangar')) try { fs.writeFileSync(file + '.avant-hangar', ini.text); } catch { /* ignore */ }
  fs.writeFileSync(file, text.endsWith('\r\n') ? text : text + '\r\n');
}
// Le joueur 1 a-t-il déjà une manette (et pas seulement le clavier) ?
const hasPad = (values) => values.some(([k, v]) => k !== 'Type' && /(SDL-|XInput-|DInput-|XInput\/|SDL\/|DInput\/0\/(?!Keyboard))/i.test(v));

// ---------- DuckStation (PS1) et PCSX2 (PS2) : même format de raccourcis SDL ----------
const PS_PAD = (type) => [
  ['Type', type],
  ['Up', 'SDL-0/DPadUp'], ['Right', 'SDL-0/DPadRight'], ['Down', 'SDL-0/DPadDown'], ['Left', 'SDL-0/DPadLeft'],
  ['Triangle', 'SDL-0/Y'], ['Circle', 'SDL-0/B'], ['Cross', 'SDL-0/A'], ['Square', 'SDL-0/X'],
  ['Select', 'SDL-0/Back'], ['Start', 'SDL-0/Start'],
  ['L1', 'SDL-0/LeftShoulder'], ['R1', 'SDL-0/RightShoulder'], ['L2', 'SDL-0/+LeftTrigger'], ['R2', 'SDL-0/+RightTrigger'],
  ['L3', 'SDL-0/LeftStick'], ['R3', 'SDL-0/RightStick'],
  ['LUp', 'SDL-0/-LeftY'], ['LRight', 'SDL-0/+LeftX'], ['LDown', 'SDL-0/+LeftY'], ['LLeft', 'SDL-0/-LeftX'],
  ['RUp', 'SDL-0/-RightY'], ['RRight', 'SDL-0/+RightX'], ['RDown', 'SDL-0/+RightY'], ['RLeft', 'SDL-0/-RightX'],
  ['Analog', 'SDL-0/Guide'], ['LargeMotor', 'SDL-0/LargeMotor'], ['SmallMotor', 'SDL-0/SmallMotor']
];
function padIni(file, type) {
  const ini = readIni(file);
  if (hasPad(sectionValues(ini, 'Pad1'))) return false;
  setValues(ini, 'InputSources', [['SDL', 'true']]);
  setValues(ini, 'Pad1', PS_PAD(type));
  writeIni(file, ini);
  return true;
}
const docs = () => path.join(env('USERPROFILE'), 'Documents');
function duckstation(exe) {
  const dir = path.dirname(exe);
  const portable = exists(path.join(dir, 'portable.txt')) || exists(path.join(dir, 'settings.ini'));
  const file = portable ? path.join(dir, 'settings.ini') : path.join(docs(), 'DuckStation', 'settings.ini');
  return padIni(file, 'AnalogController');
}
function pcsx2(exe) {
  const dir = path.dirname(exe);
  const portable = exists(path.join(dir, 'portable.txt')) || exists(path.join(dir, 'portable.ini'));
  const file = portable ? path.join(dir, 'inis', 'PCSX2.ini') : path.join(docs(), 'PCSX2', 'inis', 'PCSX2.ini');
  return padIni(file, 'DualShock2');
}

// ---------- Dolphin (GameCube) ----------
const GC_PAD = [
  ['Device', 'XInput/0/Gamepad'],
  ['Buttons/A', '`Button A`'], ['Buttons/B', '`Button X`'], ['Buttons/X', '`Button B`'], ['Buttons/Y', '`Button Y`'],
  ['Buttons/Z', '`Shoulder R`'], ['Buttons/Start', 'Start'],
  ['Main Stick/Up', '`Left Y+`'], ['Main Stick/Down', '`Left Y-`'], ['Main Stick/Left', '`Left X-`'], ['Main Stick/Right', '`Left X+`'],
  ['C-Stick/Up', '`Right Y+`'], ['C-Stick/Down', '`Right Y-`'], ['C-Stick/Left', '`Right X-`'], ['C-Stick/Right', '`Right X+`'],
  ['Triggers/L', '`Trigger L`'], ['Triggers/R', '`Trigger R`'], ['Triggers/L-Analog', '`Trigger L`'], ['Triggers/R-Analog', '`Trigger R`'],
  ['D-Pad/Up', '`Pad N`'], ['D-Pad/Down', '`Pad S`'], ['D-Pad/Left', '`Pad W`'], ['D-Pad/Right', '`Pad E`'],
  ['Rumble/Motor', '`Motor L` | `Motor R`']
];
function dolphinConfigDir(exe) {
  const dir = path.dirname(exe);
  if (exists(path.join(dir, 'portable.txt')) || exists(path.join(dir, 'User'))) return path.join(dir, 'User', 'Config');
  const inDocs = path.join(docs(), 'Dolphin Emulator');
  const inAppData = path.join(env('APPDATA'), 'Dolphin Emulator');
  if (exists(inDocs)) return path.join(inDocs, 'Config');
  return path.join(inAppData, 'Config');
}
function dolphin(exe) {
  const file = path.join(dolphinConfigDir(exe), 'GCPadNew.ini');
  const ini = readIni(file);
  const cur = sectionValues(ini, 'GCPad1');
  const device = (cur.find(([k]) => k === 'Device') || [])[1] || '';
  // déjà une manette (XInput, SDL, DInput autre que clavier) : on ne touche à rien
  if (device && !/Keyboard/i.test(device)) return false;
  setValues(ini, 'GCPad1', GC_PAD);
  writeIni(file, ini);
  return true;
}

// ---------- RetroArch : manettes détectées toutes seules ; Start + Select pour quitter le jeu ----------
function retroarch(exe) {
  const file = path.join(path.dirname(exe), 'retroarch.cfg');
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { /* premier lancement : RetroArch complète le reste */ }
  const want = { input_autodetect_enable: 'true', input_quit_gamepad_combo: '4' };
  let changed = false;
  for (const [k, v] of Object.entries(want)) {
    const re = new RegExp(`^${k}\\s*=\\s*"([^"]*)"`, 'm');
    const m = text.match(re);
    // combinaison pour quitter : seulement si le joueur n'en a pas déjà choisi une
    if (m && (k !== 'input_quit_gamepad_combo' || m[1] !== '0') && (k !== 'input_autodetect_enable' || m[1] === 'true')) continue;
    text = m ? text.replace(re, `${k} = "${v}"`) : `${text}${text && !text.endsWith('\n') ? '\n' : ''}${k} = "${v}"\n`;
    changed = true;
  }
  if (changed) fs.writeFileSync(file, text);
  return changed;
}

// ---------- RPCS3 (PS3) : joueur 1 sur la manette XInput n° 1, si aucune configuration n'existe encore ----------
function rpcs3(exe) {
  const dir = path.dirname(exe);
  const files = [path.join(dir, 'config', 'input_configs', 'global', 'Default.yml'), path.join(dir, 'input_configs', 'global', 'Default.yml')];
  if (files.some(exists)) return false; // déjà configuré (par le joueur ou par RPCS3) : on ne touche à rien
  const file = exists(path.join(dir, 'config')) ? files[0] : files[1];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'Player 1 Input:\n  Handler: XInput\n  Device: XInput Pad #1\n  Profile: Default\n');
  return true;
}

const PREPARE = { duckstation, pcsx2, dolphin, retroarch, rpcs3 };

// Appelé juste avant de lancer un jeu ; ne bloque jamais le lancement
function prepare(emuId, exe) {
  const fn = PREPARE[emuId];
  if (!fn || !exe) return false;
  try { return fn(exe); } catch (e) { console.error('[manette]', emuId, e.message); return false; }
}

module.exports = { prepare, _test: { readIni, setValues, writeIni, hasPad, dolphinConfigDir } };
