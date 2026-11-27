/* GERADO por tools/build.js — não edite: altere os arquivos em src/ */
'use strict';
/* =========================================================================
 * ALFFA WAR — protótipo jogável
 * Arquitetura (cada arquivo = um módulo, concatenados no build):
 *   00 util        · funções matemáticas
 *   01 config      · regras e parâmetros ajustáveis
 *   02 weapons     · catálogo de armas + sprites de armas (camada separada)
 *   03 operators   · catálogo de operadores (independente de equipe) + habilidades
 *   04 sprites     · registro de sprites (atlas enviados + gerador provisório)
 *   05 reservation · serviço de reserva global de operadores (pronto p/ servidor)
 *   06 map         · mapa "Posto de Segurança", colisões, raycast 2D/3D, navegação
 *   07 agent       · entidade operador (movimento, postura, vida, armas)
 *   08 combat      · balística 3D, granadas, projéteis, chamas, equipamentos
 *   09 abilities   · habilidades especiais e máximas
 *   10 ai          · bots (estados comportamentais, A*, percepção sem atravessar paredes)
 *   11 world       · estado da simulação + gerenciamento da rodada
 *   12 match       · partida, placar, troca de lados, participantes
 *   13 input       · teclado/mouse -> comandos
 *   14 audio       · efeitos sonoros sintetizados
 *   15 render      · câmera 2.5D, névoa de visão, efeitos
 *   16 hud         · interface em jogo
 *   17 ui          · menus, seleção de operadores, telas de rodada
 *   18 main        · loop principal
 * A simulação (06–12) não toca no DOM: recebe "comandos" e emite "eventos".
 * ========================================================================= */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
const dist2 = (ax, ay, bx, by) => (bx - ax) * (bx - ax) + (by - ay) * (by - ay);
function angDiff(a, b) { let d = b - a; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; }
function gauss() { return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5; }
function dirFromAngle(a) {
  const c = Math.cos(a), s = Math.sin(a);
  if (Math.abs(c) > Math.abs(s) * 1.05) return c > 0 ? 'right' : 'left';
  return s > 0 ? 'down' : 'up';
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
let _uid = 1; const uid = () => _uid++;
function fmtTime(t) { t = Math.max(0, Math.ceil(t)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); }
/** distância de um ponto a um segmento + parâmetro t */
function raySegCircle(ox, oy, dx, dy, cx, cy, r) {
  // raio paramétrico (dx,dy normalizado). Retorna [tEnter, tExit] ou null
  const fx = ox - cx, fy = oy - cy;
  const b = fx * dx + fy * dy, c = fx * fx + fy * fy - r * r;
  const disc = b * b - c;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  return [-b - s, -b + s];
}

/* ============================ 01 CONFIG ============================ */
const CONFIG = {
  TILE: 32,                 // px por tile (1 tile ≈ 1 metro)
  PX_PER_M: 32,             // conversão horizontal px -> metros (balística)
  ZPX: 29,                  // px de tela por metro de altura (projeção 2.5D) ≈ altura do sprite / 1,8 m
  SPRITE_SCALE: 0.82,       // sprites de 64px -> ~52px na tela
  ROUND: {
    prep: 15, action: 180, fuse: 35, plant: 5, defuse: 7,
    revive: 4, bleedout: 20, roundsToWin: 3, swapEvery: 2, endDelay: 2.2,
  },
  // Pontos físicos (1..4)
  HEALTH_PTS: [100, 115, 130, 145],
  SPEED_PTS: [1.0, 1.15, 1.30, 1.45],
  BASE_SPEED: 96,           // px/s andando com velocidade 1
  RUN_MULT: 1.55, CROUCH_MULT: 0.5, CRAWL_SPEED: 22,
  RADIUS: 9,
  DMG_MULT: { head: 2.5, torso: 1.0, limb: 0.75 },
  // Alturas do corpo em metros por postura
  BODY: {
    stand:  { h: 1.80, head: 1.52, legs: 0.86, eye: 1.66, muzzle: 1.42, aim: 1.35 },
    crouch: { h: 1.20, head: 0.95, legs: 0.50, eye: 1.08, muzzle: 0.98, aim: 0.85 },
    down:   { h: 0.42, head: 0.30, legs: 0.12, eye: 0.35, muzzle: 0.30, aim: 0.30 },
  },
  VIEW_RANGE: 1000,
  AI_FOV: 150 * Math.PI / 180,
  FRIENDLY_FIRE: false,     // configurável no menu (desativado por padrão)
  DIFFICULTY: 'normal',
  ULT: { passive: 0.85, perDamage: 0.3, perKill: 18 }, // carga da habilidade máxima (%)
  NOISE: { shot: 950, run: 260, walk: 120, door: 320, explode: 1200, glass: 450, barricade: 450, flame: 400 },
  OVERKILL_DEATH: 45,       // dano excedente acima disso mata direto (sem incapacitar)
};
const DIFFICULTY = {
  facil:  { react: [0.55, 0.85], aimErr: 1.6, turn: 4.0, headChance: 0.05 },
  normal: { react: [0.32, 0.55], aimErr: 1.0, turn: 6.0, headChance: 0.15 },
  dificil:{ react: [0.18, 0.32], aimErr: 0.6, turn: 9.0, headChance: 0.3 },
};

/* ============================ 02 WEAPONS ============================
 * Cada arma tem parâmetros independentes. As armas são objetos gráficos
 * separados dos sprites do corpo (WeaponSprites), posicionados na mão,
 * rotacionados pela mira e afetados pelo recuo.
 * ================================================================== */
const WEAPONS = {
  rifle: {
    id: 'rifle', name: 'Fuzil de Assalto', short: 'FUZIL', slot: 'primary',
    dmg: 31, rpm: 640, auto: true, mag: 30, reserve: 120, reload: 2.4,
    recoil: 0.018, kick: 3.2, spreadHip: 0.05, spreadAds: 0.01, spreadMove: 0.05, bloomMax: 0.07,
    range: 950, falloff: 520, minMult: 0.7, pellets: 1, adsMove: 0.6, sound: 'rifle',
  },
  smg: {
    id: 'smg', name: 'Submetralhadora', short: 'SMG', slot: 'primary',
    dmg: 23, rpm: 830, auto: true, mag: 32, reserve: 160, reload: 2.0,
    recoil: 0.011, kick: 2.2, spreadHip: 0.06, spreadAds: 0.018, spreadMove: 0.03, bloomMax: 0.05,
    range: 650, falloff: 280, minMult: 0.6, pellets: 1, adsMove: 0.75, sound: 'smg',
  },
  shotgun: {
    id: 'shotgun', name: 'Escopeta', short: 'ESCOPETA', slot: 'primary',
    dmg: 15, rpm: 72, auto: false, mag: 7, reserve: 28, reload: 3.0,
    recoil: 0.03, kick: 6, spreadHip: 0.03, spreadAds: 0.018, spreadMove: 0.03, bloomMax: 0.04,
    pelletSpread: 0.11, range: 460, falloff: 190, minMult: 0.3, pellets: 8, closeRange: 190, closeMult: 1.6, adsMove: 0.65, sound: 'shotgun',
  },
  pistol: {
    id: 'pistol', name: 'Pistola', short: 'PISTOLA', slot: 'secondary',
    dmg: 28, rpm: 400, auto: false, mag: 12, reserve: 48, reload: 1.6,
    recoil: 0.03, kick: 2.5, spreadHip: 0.035, spreadAds: 0.01, spreadMove: 0.025, bloomMax: 0.06,
    range: 650, falloff: 260, minMult: 0.6, pellets: 1, adsMove: 0.85, sound: 'pistol',
  },
  battle: {
    id: 'battle', name: 'Fuzil de Combate', short: 'F. COMBATE', slot: 'primary',
    dmg: 54, rpm: 230, auto: false, mag: 15, reserve: 60, reload: 2.6,
    recoil: 0.035, kick: 4.5, spreadHip: 0.035, spreadAds: 0.004, spreadMove: 0.04, bloomMax: 0.06,
    range: 1150, falloff: 750, minMult: 0.85, pellets: 1, adsMove: 0.55, sound: 'revolver',
  },
  revolver: {
    id: 'revolver', name: 'Revólver', short: 'REVÓLVER', slot: 'secondary',
    dmg: 44, rpm: 160, auto: false, mag: 6, reserve: 30, reload: 2.3,
    recoil: 0.04, kick: 4, spreadHip: 0.03, spreadAds: 0.006, spreadMove: 0.03, bloomMax: 0.07,
    range: 750, falloff: 320, minMult: 0.65, pellets: 1, adsMove: 0.85, sound: 'revolver',
  },
  lmg: {
    id: 'lmg', name: 'Metralhadora', short: 'METRALH.', slot: 'primary',
    dmg: 27, rpm: 760, auto: true, mag: 100, reserve: 200, reload: 4.6,
    recoil: 0.016, kick: 3, spreadHip: 0.075, spreadAds: 0.016, spreadMove: 0.07, bloomMax: 0.09,
    range: 950, falloff: 480, minMult: 0.7, pellets: 1, adsMove: 0.5, moveMult: 0.92, sound: 'rifle',
  },
  // Armas de habilidade
  catagado: {
    id: 'catagado', name: 'Cata-Gado', short: 'CATA-GADO', slot: 'ability',
    rpm: 70, auto: false, projectile: 'bola', mag: 6, reserve: 0, reload: 0, recoil: 0, kick: 3,
    spreadHip: 0.02, spreadAds: 0.008, spreadMove: 0.02, bloomMax: 0, range: 520, adsMove: 0.8, sound: 'bola',
  },
  gauntlet: {
    id: 'gauntlet', name: 'Manoplas Demolidoras', short: 'MANOPLA', slot: 'ability', melee: true,
    rpm: 85.7, auto: true, mag: 20, reserve: 0, reload: 0, recoil: 0, kick: 7,
    spreadHip: 0, spreadAds: 0, spreadMove: 0, bloomMax: 0, range: 44, adsMove: 0.9, sound: 'punch',
  },
  trovochok: {
    id: 'trovochok', name: 'TROVO-CHOK', short: 'TROVO-CHOK', slot: 'ability',
    rpm: 60, auto: false, projectile: 'mine', mag: 6, reserve: 0, reload: 0, recoil: 0, kick: 3,
    spreadHip: 0.01, spreadAds: 0.005, spreadMove: 0.01, bloomMax: 0, range: 330, adsMove: 0.8, sound: 'bola',
  },
  vulca: {
    id: 'vulca', name: 'Basuca VULCA', short: 'VULCA', slot: 'ability',
    rpm: 45, auto: false, projectile: 'orb', mag: 4, reserve: 0, reload: 0, recoil: 0, kick: 9,
    spreadHip: 0.015, spreadAds: 0.006, spreadMove: 0.02, bloomMax: 0, range: 950, adsMove: 0.6, sound: 'vulca',
  },
  salvador: {
    id: 'salvador', name: 'Escudo Salvador', short: 'ESCUDO', slot: 'ability', melee: true, shieldWeapon: true, spr: 'shield', sideFacesLeft: true, block: 1.2, bashDmg: 80, bashPush: 560,
    rpm: 60, auto: true, mag: Infinity, reserve: 0, reload: 0, recoil: 0, kick: 0,
    spreadHip: 0, spreadAds: 0, spreadMove: 0, bloomMax: 0, range: 44, adsMove: 0.9, moveMult: 0.85, sound: 'punch',
  },
  flower6: {
    id: 'flower6', name: 'Flower-6', short: 'FLOWER-6', slot: 'ability',
    rpm: 70, auto: false, projectile: 'flw', mag: 6, reserve: 0, reload: 0, recoil: 0, kick: 4,
    spreadHip: 0.01, spreadAds: 0.004, spreadMove: 0.015, bloomMax: 0, range: 520, adsMove: 0.8, sound: 'bola',
  },
  hshield: {
    id: 'hshield', name: 'Escudo Hipersônico', short: 'ESCUDO', slot: 'primary', melee: true, shieldWeapon: true, spr: 'hs', block: 1.0, bashDmg: 35, bashPush: 380, sprScale: 0.85,
    dmg: 35, rpm: 70, auto: true, mag: Infinity, reserve: 0, reload: 0, recoil: 0, kick: 0,
    spreadHip: 0, spreadAds: 0, spreadMove: 0, bloomMax: 0, range: 44, adsMove: 0.9, moveMult: 0.92, sound: 'punch',
  },
  fenix: {
    id: 'fenix', name: 'FENIX-+', short: 'FENIX-+', slot: 'ability',
    rpm: 80, auto: false, projectile: 'dart', mag: 5, reserve: 0, reload: 0, recoil: 0, kick: 2,
    spreadHip: 0.01, spreadAds: 0.004, spreadMove: 0.01, bloomMax: 0, range: 700, adsMove: 0.8, sound: 'dart',
  },
  inferno: {
    id: 'inferno', name: 'INFERNO MK-1', short: 'INFERNO', slot: 'ability',
    auto: true, flame: true, drums: 4, fuel: 15, reload: 1.6, range: 215, cone: 0.2,
    dps: 62, burnDps: 8, adsMove: 0.7, spreadHip: 0, spreadAds: 0, spreadMove: 0, kick: 0.6, sound: 'flame',
  },
  cryox: { // habilidade máxima do Glazor: 3 cargas de 7 s de jato congelante (não causa dano)
    id: 'cryox', name: 'CRYO-X', short: 'CRYO-X', slot: 'ability',
    auto: true, flame: true, cryo: true, drums: 3, fuel: 7, reload: 1.6, range: 230, cone: 0.2,
    dps: 0, freeze: 3.0, adsMove: 0.7, spreadHip: 0, spreadAds: 0, spreadMove: 0, kick: 0.4, sound: 'cryo',
  },
};
const EQUIPMENT = {
  frag:   { id: 'frag', name: 'Granada de fragmentação', short: 'FRAG' },
  smoke:  { id: 'smoke', name: 'Granada de fumaça', short: 'FUMAÇA' },
  flash:  { id: 'flash', name: 'Granada de luz', short: 'LUZ' },
  alarm:  { id: 'alarm', name: 'Alarme de Movimento', short: 'ALARME' },
  shield: { id: 'shield', name: 'Escudo Fixo', short: 'ESCUDO' },
  wire:   { id: 'wire', name: 'Tapete de Arame', short: 'ARAME' },
};

/** Instância de arma (munição, cadência, estado) */
class WeaponInstance {
  constructor(defId) {
    this.def = WEAPONS[defId];
    this.mag = this.def.mag || 0;
    this.reserve = this.def.reserve || 0;
    this.cooldown = 0; this.bloom = 0; this.reloadT = 0;
    if (this.def.flame) { this.drums = this.def.drums - 1; this.fuel = this.def.fuel; this.special = 0; this.specialFuel = 0; }
  }
  get id() { return this.def.id; }
  get reloading() { return this.reloadT > 0; }
  canReload() {
    const d = this.def;
    if (d.flame) return this.fuel < d.fuel && (this.drums > 0);
    return !d.projectile && !d.melee && this.mag < d.mag && this.reserve > 0;
  }
  finishReload() {
    const d = this.def;
    if (d.flame) { if (this.drums > 0) { this.drums--; this.fuel = d.fuel; } return; }
    const need = d.mag - this.mag, take = Math.min(need, this.reserve);
    this.mag += take; this.reserve -= take;
  }
}

/* -------- Sprites de armas (provisórios, desenhados em pixel art) --------
 * Para substituir por imagens: WeaponSprites.override('rifle', img, gripX, gripY, muzzleX)
 */
const WeaponSprites = (() => {
  const cache = {};
  const C = { dk: '#24262a', dk2: '#34373c', mid: '#4b4f55', tan: '#a28a62', tan2: '#8a734f', wood: '#7a4a26', wood2: '#5e3819',
    wh: '#e7e7ea', gr: '#9aa0a8', red: '#c9302c', red2: '#8e1f1c', grn: '#59ff6a', yel: '#f6c519', yel2: '#c99a0c', org: '#ff8a1c', blk: '#101113' };
  const DEFS = {
    rifle: { w: 33, h: 11, grip: [10, 6], muzzle: 33, rects: [
      [0, 3, 7, 4, C.tan], [1, 2, 4, 1, C.tan2], [7, 2, 13, 4, C.dk], [12, 0, 6, 2, C.dk2], [13, 0, 1, 1, '#6ad'],
      [12, 6, 3, 4, C.dk2], [13, 9, 3, 2, C.dk2], [9, 6, 2, 3, C.tan], [20, 3, 8, 3, C.tan], [20, 3, 8, 1, C.tan2],
      [28, 3, 5, 2, C.dk], [26, 1, 1, 2, C.dk], [32, 2, 1, 4, C.blk]] },
    smg: { w: 25, h: 11, grip: [8, 6], muzzle: 25, rects: [
      [0, 3, 1, 4, C.dk], [0, 3, 6, 1, C.dk], [0, 6, 6, 1, C.dk], [5, 2, 11, 5, C.dk], [7, 1, 6, 1, C.dk2],
      [10, 7, 3, 4, C.dk2], [7, 7, 2, 3, C.dk2], [16, 3, 6, 3, C.mid], [22, 3, 3, 2, C.dk], [24, 2, 1, 4, C.blk]] },
    shotgun: { w: 33, h: 10, grip: [11, 6], muzzle: 33, rects: [
      [0, 3, 9, 4, C.wood], [0, 5, 5, 3, C.wood2], [8, 6, 3, 3, C.wood2], [9, 2, 8, 4, C.gr], [9, 2, 8, 1, '#777b80'],
      [17, 2, 16, 2, C.mid], [17, 4, 11, 2, C.dk2], [19, 4, 6, 3, C.wood], [32, 1, 1, 4, C.blk]] },
    pistol: { w: 14, h: 10, grip: [4, 4], muzzle: 14, rects: [
      [0, 0, 14, 3, C.dk], [1, 0, 12, 1, C.dk2], [2, 3, 9, 1, C.dk2], [2, 4, 4, 6, C.dk], [6, 4, 2, 2, C.dk2]] },
    trovochok: {
    id: 'trovochok', name: 'TROVO-CHOK', short: 'TROVO-CHOK', slot: 'ability',
    rpm: 60, auto: false, projectile: 'mine', mag: 6, reserve: 0, reload: 0, recoil: 0, kick: 3,
    spreadHip: 0.01, spreadAds: 0.005, spreadMove: 0.01, bloomMax: 0, range: 330, adsMove: 0.8, sound: 'bola',
  },
  vulca: {
    id: 'vulca', name: 'Basuca VULCA', short: 'VULCA', slot: 'ability',
    rpm: 45, auto: false, projectile: 'orb', mag: 4, reserve: 0, reload: 0, recoil: 0, kick: 9,
    spreadHip: 0.015, spreadAds: 0.006, spreadMove: 0.02, bloomMax: 0, range: 950, adsMove: 0.6, sound: 'vulca',
  },
  salvador: {
    id: 'salvador', name: 'Escudo Salvador', short: 'ESCUDO', slot: 'ability', melee: true, shieldWeapon: true, spr: 'shield', sideFacesLeft: true, block: 1.2, bashDmg: 80, bashPush: 560,
    rpm: 60, auto: true, mag: Infinity, reserve: 0, reload: 0, recoil: 0, kick: 0,
    spreadHip: 0, spreadAds: 0, spreadMove: 0, bloomMax: 0, range: 44, adsMove: 0.9, moveMult: 0.85, sound: 'punch',
  },
  flower6: {
    id: 'flower6', name: 'Flower-6', short: 'FLOWER-6', slot: 'ability',
    rpm: 70, auto: false, projectile: 'flw', mag: 6, reserve: 0, reload: 0, recoil: 0, kick: 4,
    spreadHip: 0.01, spreadAds: 0.004, spreadMove: 0.015, bloomMax: 0, range: 520, adsMove: 0.8, sound: 'bola',
  },
  hshield: {
    id: 'hshield', name: 'Escudo Hipersônico', short: 'ESCUDO', slot: 'primary', melee: true, shieldWeapon: true, spr: 'hs', block: 1.0, bashDmg: 35, bashPush: 380, sprScale: 0.85,
    dmg: 35, rpm: 70, auto: true, mag: Infinity, reserve: 0, reload: 0, recoil: 0, kick: 0,
    spreadHip: 0, spreadAds: 0, spreadMove: 0, bloomMax: 0, range: 44, adsMove: 0.9, moveMult: 0.92, sound: 'punch',
  },
  fenix: { w: 18, h: 12, grip: [5, 7], muzzle: 18, rects: [
      [2, 1, 11, 6, C.wh], [2, 0, 6, 2, C.red], [4, 1, 2, 1, C.wh], [9, 1, 5, 5, '#2e3a30'], [10, 2, 3, 3, C.grn],
      [14, 2, 4, 3, C.gr], [17, 2, 1, 3, C.blk], [3, 7, 4, 5, C.blk], [3, 8, 1, 3, C.red], [7, 6, 3, 1, C.gr]] },
    inferno: { w: 30, h: 15, grip: [7, 9], muzzle: 30, rects: [
      [2, 1, 17, 7, C.red], [2, 1, 17, 1, '#e2504a'], [6, 2, 3, 2, C.red2], [11, 2, 2, 2, C.org], [19, 2, 10, 4, C.blk], [21, 3, 1, 1, C.dk2],
      [24, 3, 1, 1, C.dk2], [29, 2, 1, 4, C.org], [4, 8, 5, 6, C.blk], [11, 8, 7, 7, C.yel], [12, 9, 5, 5, C.yel2], [13, 10, 3, 3, C.yel]] },
    inferno_ult: null,
    battle: {
    id: 'battle', name: 'Fuzil de Combate', short: 'F. COMBATE', slot: 'primary',
    dmg: 54, rpm: 230, auto: false, mag: 15, reserve: 60, reload: 2.6,
    recoil: 0.035, kick: 4.5, spreadHip: 0.035, spreadAds: 0.004, spreadMove: 0.04, bloomMax: 0.06,
    range: 1150, falloff: 750, minMult: 0.85, pellets: 1, adsMove: 0.55, sound: 'revolver',
  },
  revolver: { w: 16, h: 9, grip: [3, 5], muzzle: 16, rects: [[0, 1, 16, 3, C.gr], [5, 0, 5, 5, C.mid], [1, 4, 4, 5, C.wood]] },
    lmg: { w: 36, h: 12, grip: [11, 7], muzzle: 36, rects: [[0, 3, 9, 4, '#4d5a35'], [9, 2, 16, 5, C.dk], [25, 3, 11, 2, C.dk], [13, 7, 5, 5, '#4d5a35'], [10, 7, 3, 4, C.dk]] },
    catagado: { w: 22, h: 13, grip: [5, 8], muzzle: 22, rects: [[3, 1, 17, 6, C.tan], [10, 2, 5, 4, '#a0723a'], [4, 7, 4, 6, C.wood]] },
    trovochok: { w: 24, h: 16, grip: [11, 2], muzzle: 24, rects: [[3, 0, 16, 2, C.org], [1, 3, 22, 12, C.dk], [7, 5, 9, 6, C.wh], [20, 7, 3, 3, C.org]] },
    vulca: { w: 46, h: 18, grip: [19, 13], muzzle: 46, rects: [[0, 3, 46, 10, '#5a3424'], [40, 2, 6, 12, '#3a2218'], [44, 5, 2, 6, C.org], [18, 13, 4, 5, '#3a2218'], [20, 0, 8, 3, '#3a2218']] },
    salvador: { w: 13, h: 22, grip: [6, 11], muzzle: 13, rects: [[0, 0, 13, 22, '#3a3a40'], [2, 2, 9, 3, '#8cc8f0'], [4, 9, 5, 5, '#d4a23a']] },
    battle: { w: 40, h: 12, grip: [14, 7], muzzle: 40, rects: [[0, 3, 12, 5, '#a28a62'], [12, 2, 18, 5, '#24262a'], [30, 3, 10, 2, '#34373c'], [14, 7, 3, 5, '#a28a62'], [16, 0, 10, 2, '#24262a']] },
    flower6: { w: 30, h: 16, grip: [20, 11], muzzle: 30, rects: [[0, 2, 30, 8, '#4a5232'], [0, 2, 4, 8, '#c8282a'], [24, 2, 4, 8, '#c8282a'], [18, 10, 4, 6, '#3a4028']] },
    hshield: { w: 12, h: 19, grip: [6, 9], muzzle: 12, rects: [[0, 0, 12, 19, '#7a7d84'], [2, 2, 8, 2, '#2a3038'], [4, 8, 4, 4, '#4a4d54']] },
    gauntlet: { w: 18, h: 11, grip: [6, 5], muzzle: 18, rects: [[0, 1, 18, 9, C.dk], [4, 2, 8, 6, '#2a6cff']] },
    cryox: { w: 30, h: 19, grip: [6, 13], muzzle: 30, rects: [[2, 2, 26, 9, '#d8dde2'], [8, 4, 10, 5, '#3fd6ff'], [26, 3, 4, 7, '#2a3348'], [4, 11, 5, 8, '#2a3348'], [10, 13, 12, 5, '#9fe8ff']] },
  };
  function build(id) {
    let def = DEFS[id];
    if (id === 'inferno_ult') { def = JSON.parse(JSON.stringify(DEFS.inferno)); def.rects = def.rects.map(r => r[4] === C.yel ? [...r.slice(0, 4), C.org] : r[4] === C.yel2 ? [...r.slice(0, 4), '#b85a00'] : r); }
    const S = 2; // super-amostragem para rotação mais limpa
    const cv = document.createElement('canvas'); cv.width = (def.w + 2) * S; cv.height = (def.h + 2) * S;
    const g = cv.getContext('2d');
    // contorno escuro
    g.fillStyle = '#08090a';
    for (const r of def.rects) g.fillRect((r[0]) * S, (r[1]) * S, (r[2] + 2) * S, (r[3] + 2) * S);
    for (const r of def.rects) { g.fillStyle = r[4]; g.fillRect((r[0] + 1) * S, (r[1] + 1) * S, r[2] * S, r[3] * S); }
    // brilho/contorno amarelo (habilidades do Alffa)
    const glow = document.createElement('canvas'); glow.width = cv.width + 8; glow.height = cv.height + 8;
    const gg = glow.getContext('2d');
    for (const [ox, oy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, 2], [-2, 2], [2, -2]]) gg.drawImage(cv, 4 + ox, 4 + oy);
    gg.globalCompositeOperation = 'source-in'; gg.fillStyle = '#ffd21a'; gg.fillRect(0, 0, glow.width, glow.height);
    return { img: cv, glow, S, gripX: (def.grip[0] + 1) * S, gripY: (def.grip[1] + 1) * S, muzzle: (def.muzzle + 1) * S, w: cv.width, h: cv.height };
  }
  return {
    get(id) { if (!cache[id]) cache[id] = build(id); return cache[id]; },
    override(id, img, gripX, gripY, muzzle) { cache[id] = { img, glow: img, S: 1, gripX, gripY, muzzle, w: img.width, h: img.height }; },
    /** usa uma imagem enviada pelo usuário (já em escala 2x), com pontos relativos de empunhadura e cano */
    fromImage(id, img, gfx, gfy, mfx) {
      const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; cv.getContext('2d').drawImage(img, 0, 0);
      const glow = document.createElement('canvas'); glow.width = cv.width + 8; glow.height = cv.height + 8;
      const gg = glow.getContext('2d');
      for (const [ox, oy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, 2], [-2, 2], [2, -2]]) gg.drawImage(cv, 4 + ox, 4 + oy);
      gg.globalCompositeOperation = 'source-in'; gg.fillStyle = '#ffd21a'; gg.fillRect(0, 0, glow.width, glow.height);
      const og = document.createElement('canvas'); og.width = glow.width; og.height = glow.height; const o2 = og.getContext('2d');
      o2.drawImage(glow, 0, 0); o2.globalCompositeOperation = 'source-in'; o2.fillStyle = '#ff7a1a'; o2.fillRect(0, 0, og.width, og.height);
      cache[id] = { img: cv, glow, glowOrange: og, S: 2, gripX: cv.width * gfx, gripY: cv.height * gfy, muzzle: cv.width * mfx, w: cv.width, h: cv.height };
    },
    icon(id, w, h) { // canvas pequeno p/ HUD
      const s = this.get(id); const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const g = cv.getContext('2d'); g.imageSmoothingEnabled = false;
      const k = Math.min(w / s.w, h / s.h); g.drawImage(s.img, (w - s.w * k) / 2, (h - s.h * k) / 2, s.w * k, s.h * k); return cv;
    },
  };
})();

/* -------- Sprites de equipamentos enviados (boleadeira, cobra, manopla, armas) -------- */
const Gadgets = (() => {
  const img = {};
  // [id da arma, empunhadura x, y, cano x] em frações da imagem
  const WEAPON_IMG = { hshield: ['hs_front', 0.5, 0.5, 1], flower6: ['flower6', 0.62, 0.7, 1], battle: ['bat', 0.36, 0.62, 1], salvador: ['shield_front', 0.5, 0.5, 1], trovochok: ['trovochok', 0.45, 0.14, 1], vulca: ['vulca', 0.42, 0.72, 1], rifle: ['w_rifle', 0.36, 0.64, 1], smg: ['w_smg', 0.36, 0.6, 1], shotgun: ['w_shotgun', 0.3, 0.62, 1], pistol: ['w_pistol', 0.28, 0.5, 1], revolver: [0.18, 0.62, 1], lmg: [0.33, 0.62, 1], catagado: [0.2, 0.7, 1], gauntlet: ['manopla', 0.35, 0.5, 1], cryox: ['cryox', 0.2, 0.74, 1] };
  function load(done) {
    const list = (typeof GADGET_SPRITES !== 'undefined') ? Object.entries(GADGET_SPRITES) : [];
    let n = list.length; if (!n) { done(); return; }
    for (const [k, d] of list) {
      const im = new Image();
      im.onload = () => { img[k] = im; if (--n === 0) finish(); };
      im.onerror = () => { if (--n === 0) finish(); };
      im.src = d.src;
    }
    function finish() {
      for (const [id, cfg] of Object.entries(WEAPON_IMG)) {
        const key = typeof cfg[0] === 'string' ? cfg[0] : id; const c = typeof cfg[0] === 'string' ? cfg.slice(1) : cfg;
        if (img[key]) WeaponSprites.fromImage(id, img[key], c[0], c[1], c[2]);
      }
      done();
    }
  }
  return { load, get: k => img[k] };
})();

/* ============================ 03 OPERATORS ============================
 * Catálogo universal: nenhum operador possui equipe fixa. A equipe é uma
 * propriedade do participante na partida. Para adicionar um operador basta
 * incluir um objeto de configuração aqui (e, opcionalmente, um atlas de sprites).
 * hpPts/spdPts: Pontos Físicos de 1 a 4.
 * ==================================================================== */
const ABILITIES = {
  alffa_war: { name: 'Alffa War', type: 'special', uses: 4, duration: 6,
    desc: 'Contorno e brilho amarelos na arma: +20% de dano por segundo por 6 s. Até 4 usos.' },
  total_war: { name: 'Total War', type: 'ultimate', uses: 1, duration: 5,
    desc: '+25% de dano por segundo por 5 s, com brilho amarelo intenso na arma.' },
  medical_support: { name: 'Suporte Médico', type: 'special', uses: 5,
    desc: 'Saca a FENIX-+ (5 cargas): injeções que reanimam e curam todo o HP de aliados. Mire em você mesmo para se curar.' },
  max_support: { name: 'Suporte Máximo', type: 'ultimate', uses: 1, duration: 10,
    desc: 'Próxima injeção da FENIX-+ concede sobrevida igual a 100% da vida máxima por 10 s. 1 uso.' },
  adrenaline: { name: 'Pico de Adrenalina', type: 'special', uses: 3, duration: 6,
    desc: 'Velocidade ×2,03 (o +50% anterior aumentado em 35%) e 50 de sobrevida por 6 s. Até 3 usos.' },
  primordial_justice: { name: 'Justiça Primordial', type: 'ultimate', uses: 1, duration: 8, radius: 230,
    desc: 'Rugido: inimigos na área ficam 20% mais lentos e aliados 20% mais rápidos (8 s). Ele ganha a mesma velocidade do Pico de Adrenalina e 65 de sobrevida.' },
  burning_fire: { name: 'Fogo Ardente', type: 'special', uses: 1,
    desc: 'Saca a INFERNO MK-1: rajada contínua de fogo. 4 tambores de até 15 s de disparo cada.' },
  infernal_trail: { name: 'Rastro Infernal', type: 'ultimate', uses: 1,
    desc: 'Adiciona 2 tambores laranja: cada rajada única deixa um rastro de fogo no chão que dura 15 s.' },
  motion_vision: { name: 'Visão por Movimento', type: 'special', energy: true, drain: 8, recharge: 6,
    desc: 'Amplia a visão frontal e revela, através de paredes, rastros azuis de inimigos em movimento. 8 s contínuos, recarrega em 6 s. Não pode atirar.' },
  rat_hunt: { name: 'Caça aos Ratos', type: 'ultimate', uses: 2, radius: 820,
    desc: 'Pulso enorme por 2 s que marca inimigos em movimento para todos os aliados durante 6 s. 2 usos.' },
  cata_gado: { name: 'Cata-Gado', type: 'special', uses: 6,
    desc: 'Saca o ejetor Cata-Gado (6 boleadeiras): a boleadeira se enrosca no inimigo atingido e o prende por 6 s.' },
  duelo_final: { name: 'Duelo Final', type: 'ultimate', uses: 2,
    desc: 'Carrega o revólver com 6 balas explosivas: +60% de dano e explosão de área maior no impacto (raio ~3,5 tiles). Até 2 vezes.' },
  prey_trail: { name: 'Rastro de Presa', type: 'special', energy: true, drain: 18, recharge: 4,
    desc: 'Visão esverdeada que revela, através de paredes, por onde os inimigos passaram. Até 18 s, recarrega em 4 s.' },
  taipan_strike: { name: 'Bote da Taipan', type: 'ultimate', uses: 1,
    desc: 'Solta uma cobra robótica que segue o rastro do inimigo até alcançá-lo e se enrolar nele: 15 de dano, −50% de mobilidade e visão clareada por 3 s.' },
  demolish_fist: { name: 'Punho Demolidor', type: 'special', uses: 20,
    desc: 'Manoplas hidráulicas (20 golpes, 1 a cada 0,7 s): 1 golpe destrói portas, janelas, madeira e objetos; 2 golpes abrem uma parede. 1 golpe elimina um inimigo.' },
  shock_mine: { name: 'Mina de Choque', type: 'special', uses: 6,
    desc: 'Saca o TROVO-CHOK e arremessa minas elétricas (160 HP, 6 minas). As ondas de choque deixam inimigos 60% mais lentos e os travam por 1 s a cada onda; equipamentos elétricos inimigos no chão dentro do campo (torretas, emissores, traps, alarmes, cápsulas, dispositivos de fogo) ficam travados.' },
  paralyzing_thunder: { name: 'Trovão Paralisador', type: 'ultimate', uses: 1,
    desc: 'Mina grande de brilho vermelho, indestrutível por armas comuns: o campo elétrico derruba e incapacita inimigos no raio; fora dele, levam 4 s para se levantar. Também trava equipamentos elétricos inimigos no chão dentro do campo.' },
  concentrated_blast: { name: 'Explosão Concentrada', type: 'special', uses: 4,
    desc: 'Saca a basuca VULCA (4 cargas): esfera de energia que explode ao tocar material ou inimigo, capaz de destruir uma parede por explosão.' },
  thermal_eruption: { name: 'Erupção Térmica', type: 'ultimate', uses: 1,
    desc: 'Lança o CALDEIRA-V (indestrutível): campo de calor por 20 s, 8 de dano/s e visão turva e alaranjada; depois explode em fumaça preta (7 s) que turva a visão de quem passar por 3 s.' },
  shield_savior: { name: 'Escudo Salvador', type: 'special', uses: 0,
    desc: 'Saca o escudo que cobre toda a frente do corpo: à prova de balas e de explosões comuns. Golpeia para frente: 80 de dano e arremessa o inimigo para trás.' },
  divine_guardian: { name: 'Guardião Divino', type: 'ultimate', uses: 1,
    desc: 'Acopla o escudo no chão e estende duas placas blindadas (3 de largura, com visor): proteção maior, mas o escudo fica fixo. Z perto dele para recolher.' },
  tactical_drone: { name: 'Drone Tático', type: 'special', uses: 2,
    desc: 'Pilota um drone (600 HP, velocidade 300%) que solta granadas de fragmentação pelo caminho (6 por drone). 2 drones: quando as granadas acabam, X manda o próximo. X também alterna entre drone e Piloto.' },
  vant_falcon: { name: 'VANT-Falcão', type: 'ultimate', uses: 1,
    desc: 'Drone mais rápido (500%, 250 HP) que explode quando você quiser (até 12 s): 100 de dano em uma boa área.' },
  resupply_box: { name: 'Caixa de Reabastecimento', type: 'special', uses: 1,
    desc: 'Coloca uma caixa laranja no chão. Cada aliado pode usá-la uma vez [F]: recupera toda a munição das armas comuns e reabastece todos os equipamentos.' },
  torret_enger: { name: 'Torret-Enger', type: 'ultimate', uses: 1,
    desc: 'Instala uma torreta (900 HP, munição infinita) que, ao detectar inimigos, se arma em 2 s e atira com a cadência e o dano de uma metralhadora.' },
  sonic_trap: { name: 'Trap Sônica', type: 'special', uses: 4,
    desc: 'Instala uma armadilha (4 unidades, 100 HP). Fechada, resiste a tiros comuns; quando um inimigo se aproxima, abre e emite ondas de baixa frequência: −50% de velocidade, visão prejudicada e zumbido.' },
  shock_wave: { name: 'Onda de Choque', type: 'ultimate', uses: 2,
    desc: 'Lança um explosivo sonoro que detona ao tocar um objeto ou inimigo: grande área que empurra os inimigos, causa 20 de dano e os deixa caídos por 2,5 s. 2 usos.' },
  tox_g3: { name: 'TOX-G3', type: 'special', uses: 3,
    desc: 'Arremessa bombas de gás tóxico (3): nuvem por 14 s que causa 15 de dano por segundo e deixa a visão verde e enfumaçada. O Toxino é imune.' },
  toxic_z: { name: 'TOXIC-Z', type: 'ultimate', uses: 1,
    desc: 'Monta um emissor direcional (700 HP) que lança um grande jato de gás tóxico para a frente por 22 s: 20 de dano por segundo.' },
  flaming_bloom: { name: 'Florescimento Flamejante', type: 'special', uses: 6,
    desc: 'Saca o Flower-6: dispositivos indestrutíveis atravessam a parede e, do outro lado, soltam um jato concentrado de fogo roxo por 16 s, que mata rápido e bloqueia tiros comuns. 6 dispositivos.' },
  incandescent_plant: { name: 'Plantio Incandescente', type: 'ultimate', uses: 2,
    desc: 'Põe o FLW-I3 no chão na direção em que você olha: três jatos de fogo roxo (frente e duas diagonais), indestrutível, por 20 s. 2 usos.' },
  eclipse: { name: 'Eclipse', type: 'special', energy: true, drain: 28, recharge: 7,
    desc: 'Fica invisível para drones, torretas, alarmes, traps e qualquer rastreamento (pegadas, pulsos, visão por movimento) por até 28 s. Recarrega em 7 s.' },
  shadow_camo: { name: 'Camuflagem nas Sombras', type: 'ultimate', uses: 1, duration: 20,
    desc: 'Traje espelhado por 20 s: 90% transparente o tempo todo, difícil de ver. Atirar revela por 2 s. 1 uso.' },
  meca_impact: { name: 'Meca-Impacto', type: 'special', cooldown: 7,
    desc: 'Investida rápida (até 3,4 s): destrói portas, barricadas, janelas e objetos; 40 de dano, empurra e derruba inimigos por 1,6 s; +30 de sobrevida durante a investida. X de novo para parar. Recarrega em 7 s.' },
  steel_bison: { name: 'Bisão de Aço', type: 'ultimate', uses: 1,
    desc: 'Armadura brilha em amarelo: +100 de sobrevida e investida por até 7 s, capaz de derrubar 1 parede; 70 de dano, empurra e derruba inimigos por 3 s.' },
  hyper_sound: { name: 'Hiper Som', type: 'special', uses: 4, cooldown: 4,
    desc: 'Pulso sonoro curto pelo escudo, à frente: inimigos ficam atordoados, com a visão borrada e zumbido por 3,6 s. 4 usos, 4 s entre cada.' },
  sonic_boom: { name: 'Estrondo Sonoro', type: 'ultimate', uses: 1,
    desc: 'Pulso devastador à frente: derruba até 2 paredes e arremessa os inimigos, deixando-os caídos, com visão borrada e zumbido por 4 s. 1 uso.' },
  cryo_capsule: { name: 'Cápsula CRYO', type: 'special', uses: 3,
    desc: 'Arremessa uma cápsula congelante (3) que gela uma boa área por 12 s: inimigos ficam 60% mais lentos para andar e virar, recarregam 35% mais devagar; torretas e drones ficam 25% mais lentos. Quem fica 2,6 s colado na cápsula é congelado por 4 s.' },
  cryo_x: { name: 'CRYO-X', type: 'ultimate', uses: 1,
    desc: 'Saca o CRYO-X: jato congelante por até 7 s (3 cargas) que congela por 3 s os inimigos atingidos e cobre portas, janelas e paredes com gelo resistente; num vão de parede quebrada, ergue uma parede de gelo. O gelo tem 700 HP e racha conforme apanha.' },
  war_companion: { name: 'Companheiro de Guerra', type: 'special', uses: 1,
    desc: 'Chama o Bolth, cão de combate (160 HP, velocidade 4, máscara blindada indestrutível), que fica até o fim da partida ou até morrer. 1 vez por partida. Depois, X abre o menu de comandos: Acompanhar, Escudo, Atacar alvo, Guardar posição e Retornar.' },
  elite_command: { name: 'Comando de Elite', type: 'ultimate', uses: 1, duration: 12,
    desc: 'Bolth entra em desempenho máximo por 12 s: +25% de velocidade, mordida a cada 0,5 s, imobilização a cada 4 s e −25% de dano no corpo. Só com o Bolth vivo. 1 vez por partida.' },
  colossus: { name: 'Modo Colosso', type: 'ultimate', uses: 1, duration: 15,
    desc: 'Potência máxima: destrói paredes e objetos apenas passando por eles (até 4).' },
};

const OPERATORS = [
  { id: 'alffa', name: 'Alffa', role: 'Operador versátil (referência)', hpPts: 2, spdPts: 2,
    primary: ['rifle', 'shotgun'], secondary: 'pistol', equipment: [{ id: 'frag', count: 2 }],
    special: 'alffa_war', ultimate: 'total_war', sprite: 'alffa', color: '#5b6b33', accent: '#f2c200' },
  { id: 'doctor', name: 'Doctor', role: 'Médico de combate', hpPts: 3, spdPts: 2,
    primary: ['smg'], secondary: 'pistol', equipment: [{ id: 'smoke', count: 2 }],
    special: 'medical_support', ultimate: 'max_support', sprite: 'doctor', color: '#d8d8dc', accent: '#d52a2a' },
  { id: 'vigilante', name: 'Vigilante', role: 'Agressor', hpPts: 2, spdPts: 2,
    primary: ['shotgun'], secondary: 'pistol', equipment: [{ id: 'flash', count: 2 }, { id: 'smoke', count: 2 }],
    special: 'adrenaline', ultimate: 'primordial_justice', sprite: 'vigilante', color: '#26262a', accent: '#d42020' },
  { id: 'forchukan', name: 'Forchukan', role: 'Operativo de assalto', hpPts: 4, spdPts: 1,
    primary: ['rifle'], primaryNote: 'arma primária provisória (não informada)', secondary: 'pistol',
    equipment: [{ id: 'alarm', count: 2 }, { id: 'flash', count: 2 }],
    special: 'burning_fire', ultimate: 'infernal_trail', sprite: 'forchukan', color: '#6b1a1c', accent: '#ff2a2a' },
  { id: 'vigia', name: 'Vigia', role: 'Reconhecimento', hpPts: 1, spdPts: 4,
    primary: ['rifle'], secondary: 'pistol', equipment: [{ id: 'shield', count: 1 }],
    special: 'motion_vision', ultimate: 'rat_hunt', sprite: 'vigia2', color: '#55585e', accent: '#2a8cff' },
  { id: 'legendary', name: 'Legendary', role: 'Tática e versatilidade', hpPts: 3, spdPts: 2,
    primary: ['shotgun'], secondary: 'revolver', equipment: [{ id: 'frag', count: 2 }],
    special: 'cata_gado', ultimate: 'duelo_final', sprite: 'legendary', color: '#b08a5a', accent: '#c0302a' },
  { id: 'taipan', name: 'Taipan', role: 'Operações táticas · rastreador', hpPts: 1, spdPts: 4,
    primary: ['smg'], secondary: 'pistol', equipment: [{ id: 'flash', count: 2 }],
    special: 'prey_trail', ultimate: 'taipan_strike', sprite: 'taipan', color: '#7a7a2a', accent: '#59ff3a' },
  { id: 'arremator', name: 'Arremator', role: 'Demolição e ruptura', hpPts: 3, spdPts: 2,
    primary: ['lmg'], secondary: 'pistol', equipment: [{ id: 'frag', count: 2 }, { id: 'smoke', count: 2 }],
    special: 'demolish_fist', ultimate: 'colossus', sprite: 'arremator', color: '#2a3070', accent: '#2a6cff' },
  { id: 'choker', name: 'Choker', role: 'Controle elétrico', hpPts: 3, spdPts: 2,
    primary: ['lmg', 'rifle'], secondary: 'pistol', equipment: [{ id: 'frag', count: 2 }, { id: 'flash', count: 2 }],
    special: 'shock_mine', ultimate: 'paralyzing_thunder', sprite: 'choker', color: '#d8d8d8', accent: '#ff8a1c' },
  { id: 'vulcan', name: 'Vulcan', role: 'Agente de assalto', hpPts: 4, spdPts: 1,
    primary: ['lmg', 'smg'], secondary: 'pistol', equipment: [{ id: 'smoke', count: 2 }, { id: 'shield', count: 1 }],
    special: 'concentrated_blast', ultimate: 'thermal_eruption', sprite: 'vulcan', color: '#4a2a1c', accent: '#ff7a1a' },
  { id: 'castol', name: 'Castol', role: 'Guardião blindado', hpPts: 4, spdPts: 1,
    primary: [], secondary: ['pistol', 'revolver'], equipment: [{ id: 'smoke', count: 2 }],
    special: 'shield_savior', ultimate: 'divine_guardian', sprite: 'castol', color: '#3a3a40', accent: '#d4a23a' },
  { id: 'piloto', name: 'Piloto', role: 'Operador de drones', hpPts: 2, spdPts: 3,
    primary: ['smg'], secondary: 'pistol', equipment: [{ id: 'flash', count: 2 }, { id: 'shield', count: 1 }],
    special: 'tactical_drone', ultimate: 'vant_falcon', sprite: 'piloto', color: '#e8eef5', accent: '#2a8cff' },
  { id: 'enger', name: 'Enger', role: 'Engenheiro tático', hpPts: 3, spdPts: 2,
    primary: ['lmg', 'battle'], secondary: 'pistol', equipment: [{ id: 'shield', count: 1 }, { id: 'wire', count: 2 }],
    special: 'resupply_box', ultimate: 'torret_enger', sprite: 'enger', color: '#ff7a1a', accent: '#1a1a1a' },
  { id: 'batrani', name: 'Batrani', role: 'Operador especial', hpPts: 2, spdPts: 3,
    primary: ['battle', 'rifle'], secondary: 'pistol', equipment: [{ id: 'wire', count: 2 }, { id: 'shield', count: 1 }],
    special: 'sonic_trap', ultimate: 'shock_wave', sprite: 'batrani', color: '#2a2833', accent: '#9a86c8' },
  { id: 'toxino', name: 'Toxino', role: 'Guerra química', hpPts: 2, spdPts: 3,
    primary: ['smg', 'shotgun'], secondary: 'pistol', equipment: [{ id: 'wire', count: 2 }, { id: 'flash', count: 2 }],
    special: 'tox_g3', ultimate: 'toxic_z', sprite: 'toxino', color: '#222', accent: '#7cff1a' },
  { id: 'flawer', name: 'Flawer', role: 'Incendiário tático', hpPts: 2, spdPts: 3,
    primary: ['rifle'], secondary: 'pistol', equipment: [{ id: 'smoke', count: 2 }, { id: 'alarm', count: 2 }],
    special: 'flaming_bloom', ultimate: 'incandescent_plant', sprite: 'flawer', color: '#b01e22', accent: '#9a3cff' },
  { id: 'meianoite', name: 'Meia-Noite', role: 'Reconhecimento e infiltração', hpPts: 1, spdPts: 4,
    primary: ['battle', 'shotgun'], secondary: 'pistol', equipment: [{ id: 'flash', count: 2 }],
    special: 'eclipse', ultimate: 'shadow_camo', sprite: 'meianoite', color: '#1c1f1c', accent: '#5a7a3a' },
  { id: 'taurus', name: 'Taurus', role: 'Aríete blindado', hpPts: 4, spdPts: 2,
    primary: ['lmg', 'shotgun'], secondary: 'pistol', equipment: [{ id: 'smoke', count: 2 }, { id: 'frag', count: 2 }],
    special: 'meca_impact', ultimate: 'steel_bison', sprite: 'taurus', color: '#5a2a22', accent: '#ffcc22' },
  { id: 'hipersom', name: 'Hipersom', role: 'Mobilidade e choque sônico', hpPts: 2, spdPts: 3,
    primary: ['hshield'], secondary: ['revolver'], equipment: [{ id: 'flash', count: 2 }],
    special: 'hyper_sound', ultimate: 'sonic_boom', sprite: 'hipersom', color: '#8a8d94', accent: '#2a6cff' },
  { id: 'glazor', name: 'Glazor', role: 'Controle criogênico', hpPts: 3, spdPts: 2,
    primary: ['smg', 'battle'], secondary: 'pistol', equipment: [{ id: 'frag', count: 2 }, { id: 'alarm', count: 2 }],
    special: 'cryo_capsule', ultimate: 'cryo_x', sprite: 'glazor', color: '#d9cfc0', accent: '#3fd6ff' },
  { id: 'canis', name: 'Canis', role: 'Controle territorial · proteção · suporte ofensivo', hpPts: 3, spdPts: 2,
    primary: ['smg', 'rifle'], secondary: 'pistol', equipment: [{ id: 'smoke', count: 2 }, { id: 'flash', count: 2 }, { id: 'shield', count: 1 }],
    special: 'war_companion', ultimate: 'elite_command', sprite: 'canis', color: '#2e3a55', accent: '#c8ccd4' },
  // (operadores provisórios removidos: o elenco definitivo já preenche as 10 vagas do 5v5)
];
const OPERATOR_BY_ID = Object.fromEntries(OPERATORS.map(o => [o.id, o]));
/** Bolth, o cão do Canis: unidade da partida, não é um operador selecionável */
const BOLTH_OP = { id: 'bolth', name: 'Bolth', role: 'Cão de combate', hpPts: 3, spdPts: 4, primary: [], secondary: 'pistol', equipment: [{ id: 'smoke', count: 0 }],
  special: null, ultimate: null, sprite: 'bolth', color: '#e8e4dc', accent: '#ffd21a', pet: true };
OPERATOR_BY_ID.bolth = BOLTH_OP;
function opMaxHp(op) { return CONFIG.HEALTH_PTS[op.hpPts - 1]; }
function opSpeed(op) { return CONFIG.SPEED_PTS[op.spdPts - 1]; }
/** carga escolhida: {primary, equipment} (índices de opção) */
const secList = op => Array.isArray(op.secondary) ? op.secondary : [op.secondary || 'pistol'];
function defaultLoadout(op) { return { primary: op.primary[0] || null, secondary: secList(op)[0], equipment: op.equipment[0].id }; }
function randomLoadout(op) { return { primary: op.primary.length ? pick(op.primary) : null, secondary: pick(secList(op)), equipment: pick(op.equipment).id }; }

/* ============================ 05 RESERVATION ============================
 * Serviço de reserva GLOBAL de operadores (ambas as equipes).
 * Projetado como uma autoridade única: no multiplayer futuro, esta classe
 * roda no servidor e os clientes apenas enviam "request(participantId, opId)".
 * A resposta é a fonte da verdade; o estado é serializável via snapshot().
 * ======================================================================= */
class OperatorReservationService {
  constructor(catalog) {
    this.catalog = catalog;              // array de operadores
    this.owner = new Map();              // opId -> participantId
    this.byParticipant = new Map();      // participantId -> opId
    this.locked = false;                 // travado após início da partida
    this.listeners = [];
  }
  onChange(fn) { this.listeners.push(fn); }
  _emit() { const s = this.snapshot(); for (const fn of this.listeners) fn(s); }
  ownerOf(opId) { return this.owner.get(opId) || null; }
  operatorOf(pid) { return this.byParticipant.get(pid) || null; }
  isAvailable(opId, pid) { const o = this.owner.get(opId); return !o || o === pid; }
  /** Pedido atômico de reserva. Retorna {ok, reason} */
  request(pid, opId) {
    if (this.locked) return { ok: false, reason: 'A seleção está travada durante a partida.' };
    if (!this.catalog.some(o => o.id === opId)) return { ok: false, reason: 'Operador inexistente.' };
    const cur = this.owner.get(opId);
    if (cur && cur !== pid) return { ok: false, reason: 'Operador já reservado.', by: cur };
    const prev = this.byParticipant.get(pid);
    if (prev && prev !== opId) this.owner.delete(prev);      // troca: libera o anterior
    this.owner.set(opId, pid); this.byParticipant.set(pid, opId);
    this._emit(); return { ok: true };
  }
  release(pid) {
    if (this.locked) return;
    const prev = this.byParticipant.get(pid);
    if (prev) { this.owner.delete(prev); this.byParticipant.delete(pid); this._emit(); }
  }
  available() { return this.catalog.filter(o => !this.owner.has(o.id)); }
  /** valida que todos têm operador e que não há repetidos */
  validate(participants) {
    const seen = new Set();
    for (const p of participants) {
      const op = this.byParticipant.get(p.id);
      if (!op) return { ok: false, reason: `${p.name} ainda não escolheu um operador.` };
      if (seen.has(op)) return { ok: false, reason: 'Operadores repetidos detectados.' };
      seen.add(op);
    }
    return { ok: true };
  }
  lock() { this.locked = true; }
  reset() { this.owner.clear(); this.byParticipant.clear(); this.locked = false; this._emit(); }
  snapshot() { return { locked: this.locked, reservations: [...this.owner.entries()].map(([op, pid]) => ({ op, pid })) }; }
}

/* ============================ 06 MAP ============================
 * Grade de tiles com duas camadas: piso (visual) e objeto (colisão/altura).
 * Cada objeto tem altura em metros: a balística e a linha de visão são
 * calculadas em 3D (X, Y, Z), mesmo com renderização 2D.
 * ================================================================ */
const FL = { GRASS: 0, ASPHALT: 1, SIDEWALK: 2, CORRIDOR: 3, SECURITY: 4, CARPET: 5, METAL: 6, WAREHOUSE: 7, LOBBY: 8 };
const OB = { NONE: 0, WALL: 1, FENCE: 2, WINDOW: 3, DOOR: 4, BARRICADE: 5, TABLE: 6, LOW: 7, CRATE: 8, SHELF: 9, CAR: 10, CONTAINER: 11, SHIELD: 12, GUARD: 13 };
// h: altura (m) · vis: bloqueia visão 2D · move: bloqueia movimento · vault: pode ser saltado (Espaço) · px: altura visual
const OBJ_PROPS = {
  [OB.NONE]: { h: 0, vis: false, move: false },
  [OB.WALL]: { h: 3.0, vis: true, move: true, px: 40, name: 'Parede' },
  [OB.FENCE]: { h: 2.4, vis: false, move: true, px: 24, name: 'Cerca' },
  [OB.WINDOW]: { h: 3.0, vis: false, move: true, px: 40, name: 'Janela' },
  [OB.DOOR]: { h: 3.0, vis: true, move: true, px: 40, name: 'Porta' },
  [OB.BARRICADE]: { h: 3.0, vis: true, move: true, px: 36, name: 'Barricada' },
  [OB.TABLE]: { h: 0.8, vis: false, move: true, vault: true, px: 12, name: 'Mesa' },
  [OB.LOW]: { h: 1.0, vis: false, move: true, vault: true, px: 15, name: 'Cobertura baixa' },
  [OB.CRATE]: { h: 1.25, vis: false, move: true, px: 20, name: 'Caixa' },
  [OB.SHELF]: { h: 2.2, vis: true, move: true, px: 34, name: 'Estante' },
  [OB.CAR]: { h: 1.4, vis: false, move: true, px: 20, name: 'Veículo' },
  [OB.CONTAINER]: { h: 2.6, vis: true, move: true, px: 42, name: 'Contêiner' },
  [OB.SHIELD]: { h: 1.35, vis: false, move: true, px: 20, name: 'Escudo Fixo' },
  [OB.GUARD]: { h: 1.9, vis: false, move: true, px: 30, name: 'Guardião Divino' },
};
const WINDOW_SILL = 0.9, WINDOW_TOP = 2.1;
const ICE_HP = 700; // camada/parede de gelo do CRYO-X

class GameMap {
  constructor() {
    this.W = 56; this.H = 38; this.T = CONFIG.TILE;
    const n = this.W * this.H;
    this.floor = new Uint8Array(n); this.obj = new Uint8Array(n);
    this.state = new Map();   // idx -> {hp, open, intact, orient, under, team}
    this.arch = new Set();    // vãos que aceitam barricada
    this.version = 0;         // muda quando objetos dinâmicos mudam
    this.ice = new Float32Array(n); // camada de gelo do CRYO-X (HP por tile; > 0 = bloqueado)
    this.broken = new Set();  // vãos abertos por destruição de paredes/portas/janelas
    this.build();
  }
  idx(tx, ty) { return ty * this.W + tx; }
  inside(tx, ty) { return tx >= 0 && ty >= 0 && tx < this.W && ty < this.H; }
  objAt(tx, ty) { return this.inside(tx, ty) ? this.obj[this.idx(tx, ty)] : OB.WALL; }
  st(tx, ty) { return this.state.get(this.idx(tx, ty)); }
  tileOf(x) { return Math.floor(x / this.T); }
  center(tx, ty) { return { x: (tx + 0.5) * this.T, y: (ty + 0.5) * this.T }; }

  /* ------------------------- construção do mapa ------------------------- */
  build() {
    const F = (x0, y0, x1, y1, f) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.floor[this.idx(x, y)] = f; };
    const O = (x0, y0, x1, y1, o) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.obj[this.idx(x, y)] = o; };
    const box = (x0, y0, x1, y1, o) => { O(x0, y0, x1, y0, o); O(x0, y1, x1, y1, o); O(x0, y0, x0, y1, o); O(x1, y0, x1, y1, o); };
    const door = (x, y) => { this.obj[this.idx(x, y)] = OB.DOOR; this.state.set(this.idx(x, y), { open: false, hp: 120 }); };
    const win = (x, y) => { this.obj[this.idx(x, y)] = OB.WINDOW; this.state.set(this.idx(x, y), { intact: true }); };
    const arch = (x, y) => { this.obj[this.idx(x, y)] = OB.NONE; this.arch.add(this.idx(x, y)); };
    // exterior
    F(0, 0, 55, 37, FL.GRASS);
    F(1, 32, 54, 36, FL.ASPHALT);
    F(9, 5, 46, 31, FL.SIDEWALK);
    F(22, 31, 29, 33, FL.SIDEWALK);
    box(0, 0, 55, 37, OB.FENCE);
    // edifício
    F(11, 7, 24, 15, FL.SECURITY); F(26, 7, 44, 15, FL.METAL); F(11, 17, 44, 19, FL.CORRIDOR);
    F(11, 21, 21, 29, FL.CARPET); F(23, 21, 28, 29, FL.LOBBY); F(30, 21, 44, 29, FL.WAREHOUSE);
    box(10, 6, 45, 30, OB.WALL);
    O(25, 7, 25, 15, OB.WALL); O(10, 16, 45, 16, OB.WALL); O(10, 20, 45, 20, OB.WALL);
    O(22, 21, 22, 29, OB.WALL); O(29, 21, 29, 29, OB.WALL);
    for (const x of [22, 25, 29]) this.floor[this.idx(x, 16)] = this.floor[this.idx(x, 20)] = FL.CORRIDOR;
    // portas e vãos
    door(17, 16); arch(22, 16); door(35, 16); arch(41, 16); door(25, 11);
    door(15, 20); arch(25, 20); arch(26, 20); door(33, 20); arch(40, 20);
    door(22, 25); door(29, 24);
    door(25, 30); door(26, 30);           // entrada principal (porta dupla)
    door(45, 18);                         // entrada secundária (leste)
    door(40, 30);                         // doca de carga (armazenamento)
    for (const [x, y] of [[25, 30], [26, 30], [40, 30], [45, 18], [17, 16], [35, 16], [15, 20], [33, 20], [22, 25], [29, 24], [25, 11]])
      this.floor[this.idx(x, y)] = this.floor[this.idx(x, y)] || FL.CORRIDOR;
    // janelas
    for (const [x, y] of [[14, 6], [20, 6], [31, 6], [39, 6], [45, 10], [45, 12], [10, 18], [10, 24], [10, 26], [14, 30], [18, 30], [35, 30], [45, 24], [45, 26]]) win(x, y);
    // mobília — Sala de segurança (A)
    O(12, 8, 16, 8, OB.TABLE); O(11, 12, 11, 14, OB.SHELF); O(19, 11, 21, 11, OB.TABLE); O(24, 8, 24, 8, OB.CRATE); O(15, 14, 15, 14, OB.LOW);
    // Sala de equipamentos
    O(28, 9, 28, 13, OB.SHELF); O(31, 9, 31, 13, OB.SHELF); O(37, 8, 38, 8, OB.CRATE); O(43, 13, 44, 13, OB.CRATE); O(44, 14, 44, 14, OB.CRATE);
    O(36, 12, 40, 12, OB.TABLE); O(33, 14, 33, 14, OB.LOW);
    // Corredor
    O(30, 17, 30, 17, OB.CRATE); O(20, 19, 20, 19, OB.LOW); O(37, 19, 37, 19, OB.LOW);
    // Escritório
    O(13, 23, 14, 23, OB.TABLE); O(17, 23, 18, 23, OB.TABLE); O(13, 27, 14, 27, OB.TABLE); O(17, 27, 18, 27, OB.TABLE); O(11, 21, 12, 21, OB.SHELF);
    // Recepção
    O(24, 23, 27, 23, OB.TABLE); O(23, 28, 23, 28, OB.LOW); O(28, 28, 28, 28, OB.LOW);
    // Armazenamento (B)
    O(32, 22, 37, 22, OB.SHELF); O(42, 22, 42, 25, OB.SHELF); O(31, 27, 31, 28, OB.CRATE); O(32, 28, 32, 28, OB.CRATE);
    O(37, 26, 37, 27, OB.CRATE); O(40, 24, 40, 25, OB.LOW); O(43, 28, 44, 28, OB.LOW);
    // Exterior
    O(14, 33, 17, 34, OB.CAR); O(36, 34, 39, 35, OB.CAR); O(46, 33, 49, 34, OB.CAR);
    O(22, 33, 22, 33, OB.LOW); O(29, 33, 29, 33, OB.LOW);
    O(6, 17, 6, 19, OB.LOW); O(4, 13, 5, 13, OB.CRATE); O(4, 23, 4, 23, OB.CRATE);
    O(20, 3, 21, 3, OB.CRATE); O(34, 3, 36, 3, OB.LOW); O(50, 9, 51, 14, OB.CONTAINER); O(48, 20, 48, 21, OB.LOW);
    O(8, 30, 8, 31, OB.CRATE); O(47, 27, 47, 27, OB.CRATE);

    // orientação de portas/janelas (h = dentro de parede horizontal)
    for (const [i, s] of this.state) { const x = i % this.W, y = (i / this.W) | 0; const l = this.obj[this.idx(x - 1, y)], r = this.obj[this.idx(x + 1, y)]; s.orient = ([OB.WALL, OB.DOOR, OB.WINDOW].includes(l) || [OB.WALL, OB.DOOR, OB.WINDOW].includes(r)) ? 'h' : 'v'; }
    for (const i of this.arch) { const x = i % this.W, y = (i / this.W) | 0; this.archOrient = this.archOrient || new Map(); const l = this.obj[this.idx(x - 1, y)]; this.archOrient.set(i, (l === OB.WALL || this.arch.has(this.idx(x - 1, y)) || this.arch.has(this.idx(x + 1, y))) ? 'h' : 'v'); }

    const T = this.T;
    const R = (x0, y0, x1, y1) => ({ x: x0 * T, y: y0 * T, w: (x1 - x0 + 1) * T, h: (y1 - y0 + 1) * T });
    this.sites = [
      { id: 'A', name: 'Sala de Segurança', ...R(13, 10, 21, 14) },
      { id: 'B', name: 'Armazenamento', ...R(34, 24, 40, 28) },
    ];
    this.rooms = [
      { name: 'Sala de Segurança', ...R(11, 7, 24, 15) }, { name: 'Sala de Equipamentos', ...R(26, 7, 44, 15) },
      { name: 'Corredor Central', ...R(11, 17, 44, 19) }, { name: 'Escritório', ...R(11, 21, 21, 29) },
      { name: 'Recepção', ...R(23, 21, 28, 29) }, { name: 'Armazenamento', ...R(30, 21, 44, 29) },
      { name: 'Estacionamento', ...R(1, 31, 54, 36) }, { name: 'Pátio Oeste', ...R(1, 1, 9, 31) },
      { name: 'Pátio Leste', ...R(46, 1, 54, 31) }, { name: 'Pátio Norte', ...R(10, 1, 45, 5) },
    ];
    this.attackSpawns = [
      { name: 'Estacionamento Sul', ...R(18, 35, 33, 36) },
      { name: 'Pátio Oeste', ...R(1, 14, 4, 24) },
      { name: 'Pátio Leste', ...R(52, 16, 54, 25) },
    ];
    this.defendSpawns = [[16, 12], [20, 13], [23, 10], [36, 26], [39, 27], [33, 25], [27, 18], [18, 18], [34, 10], [24, 26]];
    // pontos de defesa para IA (tile + alvos para vigiar)
    this.holdSpots = {
      A: [{ t: [12, 15], watch: [[17, 16], [22, 16]] }, { t: [23, 9], watch: [[25, 11], [20, 6]] }, { t: [17, 10], watch: [[22, 16], [14, 6]] }, { t: [23, 14], watch: [[17, 16], [25, 11]] }],
      B: [{ t: [43, 27], watch: [[40, 21], [45, 26]] }, { t: [33, 25], watch: [[29, 24], [33, 21]] }, { t: [39, 28], watch: [[40, 30], [35, 30]] }, { t: [44, 22], watch: [[40, 21], [45, 24]] }],
      roam: [{ t: [27, 18], watch: [[25, 21], [45, 18]] }, { t: [12, 18], watch: [[10, 18], [17, 17]] }, { t: [25, 27], watch: [[25, 30], [22, 25]] }, { t: [38, 10], watch: [[35, 16], [39, 6]] }],
    };
    this.barricadeSpots = { A: [[22, 16]], B: [[40, 20]] };
    this.entries = [
      { name: 'Entrada principal', out: [25, 32], inT: [25, 29] },
      { name: 'Entrada secundária', out: [47, 18], inT: [44, 18] },
      { name: 'Doca de carga', out: [40, 31], inT: [40, 29] },
    ];
    this.lights = [[17, 11], [35, 11], [18, 18], [32, 18], [16, 25], [26, 25], [37, 25]];
  }
  roomAt(x, y) { for (const r of this.rooms) if (x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h) return r.name; return 'Exterior'; }
  siteAt(x, y) { for (const s of this.sites) if (x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h) return s; return null; }

  /* ------------------------- consultas ------------------------- */
  blocksMove(tx, ty) { if (this.iced(tx, ty)) return true; const o = this.objAt(tx, ty); if (o === OB.DOOR) return !this.st(tx, ty).open; return OBJ_PROPS[o].move; }
  blocksVision2D(tx, ty) { if (this.iced(tx, ty)) return true; const o = this.objAt(tx, ty); if (o === OB.DOOR) return !this.st(tx, ty).open; return OBJ_PROPS[o].vis; }
  isVaultable(tx, ty) { if (this.iced(tx, ty)) return false; const o = this.objAt(tx, ty); if (o === OB.WINDOW) return !this.st(tx, ty).intact; return !!OBJ_PROPS[o].vault; }
  /* ---------- gelo (CRYO-X) ---------- */
  iced(tx, ty) { return this.inside(tx, ty) && this.ice[this.idx(tx, ty)] > 0; }
  /** portas, janelas, barricadas, paredes e vãos de paredes/portas quebradas aceitam gelo */
  canIce(tx, ty) {
    if (tx <= 0 || ty <= 0 || tx >= this.W - 1 || ty >= this.H - 1) return false;
    const i = this.idx(tx, ty), o = this.obj[i];
    if (o === OB.WALL || o === OB.DOOR || o === OB.WINDOW || o === OB.BARRICADE) return true;
    return o === OB.NONE && (this.broken.has(i) || this.arch.has(i));
  }
  /** cria (700 HP de uma vez) ou reforça a camada de gelo */
  addIce(tx, ty, repair, world) {
    const i = this.idx(tx, ty), was = this.ice[i] > 0;
    this.ice[i] = was ? Math.min(ICE_HP, this.ice[i] + repair) : ICE_HP;
    if (!was) { this.version++; this.structVersion = (this.structVersion || 0) + 1; const c = this.center(tx, ty); world && world.emit({ type: 'iceForm', x: c.x, y: c.y }); }
  }
  /** dano na camada de gelo; retorna true se havia gelo */
  damageIce(tx, ty, amount, world) {
    if (!this.iced(tx, ty)) return false;
    const i = this.idx(tx, ty); this.ice[i] -= amount;
    if (this.ice[i] <= 0) { this.ice[i] = 0; this.version++; this.structVersion = (this.structVersion || 0) + 1; const c = this.center(tx, ty); world && world.emit({ type: 'iceBreak', x: c.x, y: c.y }); world && world.noise(c.x, c.y, CONFIG.NOISE.glass, null); }
    return true;
  }
  /** obstáculo para um segmento 3D dentro do tile com faixa de z [zA,zB]. mode: 'bullet'|'vision' */
  zBlock(tx, ty, zA, zB, mode) {
    if (!this.inside(tx, ty)) return 'solid';
    if (this.ice[this.idx(tx, ty)] > 0) return 'ice';
    const o = this.obj[this.idx(tx, ty)]; if (o === OB.NONE) return null;
    const lo = Math.min(zA, zB), hi = Math.max(zA, zB);
    switch (o) {
      case OB.DOOR: { const s = this.st(tx, ty); if (s.open) return null; return mode === 'vision' ? 'solid' : 'soft'; }
      case OB.BARRICADE: return mode === 'vision' ? 'solid' : 'soft';
      case OB.WINDOW: { const s = this.st(tx, ty); if (lo < WINDOW_SILL || hi > WINDOW_TOP) return 'solid'; return (s.intact && mode === 'bullet') ? 'glass' : null; }
      case OB.SHIELD: return lo < OBJ_PROPS[o].h ? 'shield' : null;
      case OB.GUARD: return lo < OBJ_PROPS[o].h ? 'shield' : null;
      case OB.FENCE: return (mode === 'vision') ? null : (lo < OBJ_PROPS[o].h && Math.random() < 0.25 ? 'solid' : null);
      default: return lo < OBJ_PROPS[o].h ? 'solid' : null;
    }
  }
  /** Percorre tiles ao longo de um raio 2D (Amanatides–Woo). fn(tx,ty,t0,t1) => true para parar */
  traverse(ox, oy, dx, dy, maxT, fn) {
    const T = this.T; let tx = Math.floor(ox / T), ty = Math.floor(oy / T);
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(T / dx) : Infinity, tdy = dy !== 0 ? Math.abs(T / dy) : Infinity;
    let tmx = dx > 0 ? ((tx + 1) * T - ox) / dx : dx < 0 ? (tx * T - ox) / dx : Infinity;
    let tmy = dy > 0 ? ((ty + 1) * T - oy) / dy : dy < 0 ? (ty * T - oy) / dy : Infinity;
    let t0 = 0, guard = 0;
    while (t0 < maxT && guard++ < 400) {
      const t1 = Math.min(tmx, tmy, maxT);
      if (fn(tx, ty, t0, t1)) return true;
      if (tmx < tmy) { tx += sx; t0 = tmx; tmx += tdx; } else { ty += sy; t0 = tmy; tmy += tdy; }
      if (!this.inside(tx, ty)) return true;
    }
    return false;
  }
  /** distância visível 2D (para o polígono de visão) */
  rayVision(ox, oy, a, maxD) {
    const dx = Math.cos(a), dy = Math.sin(a); let hit = maxD;
    const otx = this.tileOf(ox), oty = this.tileOf(oy);
    this.traverse(ox, oy, dx, dy, maxD, (tx, ty, t0) => {
      if ((tx !== otx || ty !== oty) && this.blocksVision2D(tx, ty)) { hit = t0; return true; } return false;
    });
    return hit;
  }
  /** linha de visão 3D entre dois pontos (sem atravessar paredes/portas/estantes) */
  los3D(ax, ay, az, bx, by, bz, mode = 'vision') {
    const L = Math.hypot(bx - ax, by - ay); if (L < 1) return true;
    const dx = (bx - ax) / L, dy = (by - ay) / L, slope = (bz - az) / L;
    const atx = this.tileOf(ax), aty = this.tileOf(ay), btx = this.tileOf(bx), bty = this.tileOf(by);
    let ok = true;
    this.traverse(ax, ay, dx, dy, L, (tx, ty, t0, t1) => {
      if ((tx === atx && ty === aty) || (tx === btx && ty === bty)) return false;
      const b = this.zBlock(tx, ty, az + slope * t0, az + slope * t1, mode);
      if (b && b !== 'glass') { ok = false; return true; } return false;
    });
    return ok;
  }
  /** caminho 2D livre para movimento (linha reta) */
  walkable(ax, ay, bx, by) {
    const L = Math.hypot(bx - ax, by - ay); if (L < 1) return true;
    const steps = Math.ceil(L / 8);
    for (let i = 1; i <= steps; i++) {
      const x = ax + (bx - ax) * i / steps, y = ay + (by - ay) * i / steps;
      for (const [ox, oy] of [[-7, -7], [7, -7], [-7, 7], [7, 7]]) if (this.blocksMove(this.tileOf(x + ox), this.tileOf(y + oy))) return false;
    }
    return true;
  }
  /* ------------------------- objetos dinâmicos ------------------------- */
  damageTile(tx, ty, amount, world) {
    if (this.damageIce(tx, ty, Math.max(amount, 1), world)) return; // o gelo protege o que está por baixo
    const o = this.objAt(tx, ty), i = this.idx(tx, ty), s = this.state.get(i);
    if (!s) return;
    if (o === OB.WINDOW && s.intact) { s.intact = false; this.version++; world && world.emit({ type: 'glass', x: (tx + .5) * this.T, y: (ty + .5) * this.T }); world && world.noise((tx + .5) * this.T, (ty + .5) * this.T, CONFIG.NOISE.glass, null); return; }
    if (o === OB.DOOR || o === OB.BARRICADE || o === OB.SHIELD) {
      s.hp -= amount;
      if (s.hp <= 0) this.destroyTile(tx, ty, world);
    }
  }
  destroyTile(tx, ty, world) {
    const o = this.objAt(tx, ty), i = this.idx(tx, ty), s = this.state.get(i); const c = this.center(tx, ty);
    if (o === OB.DOOR) { s.open = true; s.broken = true; this.version++; world && world.emit({ type: 'debris', x: c.x, y: c.y, color: '#6b4a2b' }); }
    else if (o === OB.BARRICADE) { if (s.under) { this.obj[i] = OB.DOOR; this.state.set(i, s.under); } else { this.obj[i] = OB.NONE; this.state.delete(i); } this.version++; world && world.emit({ type: 'debris', x: c.x, y: c.y, color: '#8a6a3a' }); world && world.noise(c.x, c.y, CONFIG.NOISE.barricade, null); }
    else if (o === OB.SHIELD) { this.obj[i] = OB.NONE; this.state.delete(i); this.version++; world && world.emit({ type: 'debris', x: c.x, y: c.y, color: '#6f7784' }); }
  }
  /** objetos que o Punho Demolidor / Modo Colosso conseguem destruir; retorna golpes necessários (0 = indestrutível) */
  smashHits(tx, ty) {
    if (tx <= 0 || ty <= 0 || tx >= this.W - 1 || ty >= this.H - 1) return 0;
    const o = this.objAt(tx, ty);
    if (o === OB.WALL || o === OB.GUARD) return 2;
    if (o === OB.DOOR) return this.st(tx, ty).broken ? 0 : 1;
    if ([OB.WINDOW, OB.BARRICADE, OB.CRATE, OB.TABLE, OB.SHELF, OB.LOW, OB.SHIELD].includes(o)) return 1;
    return 0;
  }
  /** golpe estrutural: retorna 'destroyed' | 'damaged' | null */
  smash(tx, ty, world, force) {
    if (this.iced(tx, ty)) { // camada de gelo absorve o golpe estrutural primeiro
      this.damageIce(tx, ty, force ? ICE_HP : ICE_HP / 2, world);
      const c = this.center(tx, ty); world && world.emit({ type: 'debris', x: c.x, y: c.y, color: '#bfeaff' }); return 'damaged';
    }
    const need = this.smashHits(tx, ty); if (!need) return null;
    const i = this.idx(tx, ty), o = this.obj[i];
    if (o === OB.GUARD) { const s0 = this.state.get(i); s0.hits = (s0.hits || 0) + 1; if (s0.hits < 2 && !force) { const c = this.center(tx, ty); world && world.emit({ type: 'debris', x: c.x, y: c.y, color: '#d4a23a' }); return 'damaged'; }
      const own = s0.owner; this.removeGuard(own); if (own) own.guardDeployed = null; this.structVersion = (this.structVersion || 0) + 1; const c = this.center(tx, ty); world && world.emit({ type: 'smash', x: c.x, y: c.y, o, color: '#6f7784' }); return 'destroyed'; }
    if (o === OB.WALL && !force) {
      const s = this.state.get(i) || {}; s.hits = (s.hits || 0) + 1; this.state.set(i, s);
      if (s.hits < need) { const c = this.center(tx, ty); world && world.emit({ type: 'debris', x: c.x, y: c.y, color: '#8a8e93' }); return 'damaged'; }
    }
    const c = this.center(tx, ty);
    if (o === OB.DOOR) { this.obj[i] = OB.NONE; this.state.delete(i); }
    else if (o === OB.BARRICADE) { this.obj[i] = OB.NONE; this.state.delete(i); }
    else { this.obj[i] = OB.NONE; this.state.delete(i); }
    this.rubble = this.rubble || []; this.rubble.push({ x: c.x, y: c.y, o });
    if (o === OB.WALL || o === OB.DOOR || o === OB.WINDOW || o === OB.BARRICADE) this.broken.add(i);
    this.version++; this.structVersion = (this.structVersion || 0) + 1;
    world && world.emit({ type: 'smash', x: c.x, y: c.y, o, color: o === OB.WALL ? '#8a8e93' : o === OB.DOOR || o === OB.BARRICADE || o === OB.CRATE || o === OB.TABLE ? '#7a5a34' : '#6f7784' });
    world && world.noise(c.x, c.y, CONFIG.NOISE.explode * 0.6, null);
    return 'destroyed';
  }
  canBarricade(tx, ty) {
    const i = this.idx(tx, ty), o = this.objAt(tx, ty);
    if (this.arch.has(i) && o === OB.NONE) return true;
    if (o === OB.DOOR) { const s = this.st(tx, ty); return s.open && !s.broken; }
    return false;
  }
  placeBarricade(tx, ty) {
    const i = this.idx(tx, ty), o = this.obj[i];
    const orient = o === OB.DOOR ? this.state.get(i).orient : (this.archOrient.get(i) || 'h');
    const under = o === OB.DOOR ? this.state.get(i) : null;
    this.obj[i] = OB.BARRICADE; this.state.set(i, { hp: 90, orient, under }); this.version++;
  }
  placeGuard(tiles, orient, facing, team, owner) {
    for (const [tx, ty, center] of tiles) { const i = this.idx(tx, ty); this.obj[i] = OB.GUARD; this.state.set(i, { orient, facing, team, owner, center }); }
    this.version++;
  }
  removeGuard(owner) {
    for (const [i, s] of [...this.state]) if (s.owner === owner && this.obj[i] === OB.GUARD) { this.obj[i] = OB.NONE; this.state.delete(i); }
    this.version++;
  }
  placeShield(tx, ty, orient, team) { const i = this.idx(tx, ty); this.obj[i] = OB.SHIELD; this.state.set(i, { hp: 450, orient, team }); this.version++; }
  reset() { this.floor.fill(0); this.obj.fill(0); this.state.clear(); this.arch.clear(); this.ice.fill(0); this.broken.clear(); this.build(); this.version++; }

  /* ------------------------- navegação (A*) ------------------------- */
  navCost(tx, ty, side) {
    if (!this.inside(tx, ty)) return -1;
    if (this.ice[this.idx(tx, ty)] > 0) return -1;
    const o = this.obj[this.idx(tx, ty)];
    switch (o) {
      case OB.NONE: return 1;
      case OB.DOOR: return this.st(tx, ty).open ? 1 : 2.5;
      case OB.BARRICADE: return side === 'atk' ? 7 : -1;
      case OB.TABLE: case OB.LOW: return 4;
      case OB.WINDOW: return this.st(tx, ty).intact ? -1 : 5;
      default: return -1;
    }
  }
  findPath(sx, sy, gx, gy, side, danger) {
    const W = this.W, N = W * this.H;
    if (!this.inside(gx, gy) || this.navCost(gx, gy, side) < 0) { const alt = this.nearestOpen(gx, gy, side); if (!alt) return null; [gx, gy] = alt; }
    const g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    const heap = []; const push = (i, f) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break;[heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (; ;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break;[heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    const s = sy * W + sx, goal = gy * W + gx; g[s] = 0; push(s, 0);
    const H = (x, y) => Math.hypot(x - gx, y - gy);
    let it = 0;
    while (heap.length && it++ < 6000) {
      const [, cur] = pop(); if (closed[cur]) continue; closed[cur] = 1;
      if (cur === goal) break;
      const cx = cur % W, cy = (cur / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; const nx = cx + dx, ny = cy + dy;
        const c = this.navCost(nx, ny, side); if (c < 0) continue;
        if (dx && dy) { if (this.navCost(cx + dx, cy, side) !== 1 || this.navCost(cx, cy + dy, side) !== 1 || c !== 1) continue; }
        const ni = ny * W + nx; const ng = g[cur] + c * (dx && dy ? 1.414 : 1) + (danger ? danger[ni] * 0.08 : 0);
        if (ng < g[ni]) { g[ni] = ng; from[ni] = cur; push(ni, ng + H(nx, ny)); }
      }
    }
    if (from[goal] < 0 && goal !== s) return null;
    const path = []; let c = goal; while (c !== s && c >= 0) { path.push([c % W, (c / W) | 0]); c = from[c]; }
    return path.reverse();
  }
  nearestOpen(tx, ty, side) {
    for (let r = 1; r < 6; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (this.navCost(tx + dx, ty + dy, side) === 1) return [tx + dx, ty + dy];
    return null;
  }
}

/* ============================ 07 AGENT ============================
 * Entidade de um participante em campo. Recebe um objeto "comando" por tick
 * (mesmo formato para humano, bot ou rede futuramente).
 * Estados: parado, andando, correndo, agachado, andando agachado, mirando,
 * atirando, recarregando, incapacitado, morto.
 * =================================================================== */
function emptyCmd() {
  return { mx: 0, my: 0, aimX: 0, aimY: 0, aimH: null, fire: false, ads: false, sprint: false, crouch: false,
    leanL: false, leanR: false, interact: false, reload: false, slot: null, grenade: false, special: false, ultimate: false, vault: false,
    dogCmd: 0, dogX: 0, dogY: 0 }; // dogCmd: comando para o Bolth (1..5) e ponto escolhido
}
const CHILL_TURN = 4.8; // rad/s (base 12 rad/s com -60%)
class Agent {
  constructor(world, p, side) {
    this.world = world; this.id = uid(); this.p = p; this.pid = p.id; this.name = p.name; this.isHuman = p.isHuman;
    this.teamId = p.teamId; this.side = side; this.op = OPERATOR_BY_ID[p.operatorId]; this.loadout = p.loadout;
    this.maxHp = opMaxHp(this.op); this.hp = this.maxHp; this.speedMult = opSpeed(this.op);
    this.x = 0; this.y = 0; this.aim = 0; this.aimHeight = CONFIG.BODY.stand.aim; this.aimDist = 100;
    this.posture = 'stand'; this.running = false; this.ads = false; this.lean = 0; this.moveSpeed = 0;
    this.state = 'alive'; this.bleed = 0; this.groundDir = 'down';
    this.weapons = { secondary: new WeaponInstance(this.loadout.secondary || secList(this.op)[0]) };
    if (this.loadout.primary) this.weapons.primary = new WeaponInstance(this.loadout.primary);
    this.slot = this.mainSlot(); this.switchT = 0; this.prevFire = false;
    const eq = this.op.equipment.find(e => e.id === this.loadout.equipment) || this.op.equipment[0];
    this.equip = { id: eq.id, count: eq.count, max: eq.count };
    this.barricades = side === 'def' ? 2 : 0;
    this.buffs = []; this.shields = [];
    this.blindT = 0; this.blindMax = 1; this.burnT = 0; this.burnBy = null;
    this.animT = 0; this.vault = null; this.action = null; this.interactHeld = 0;
    this.ult = 0; this.carrying = false; this.recoil = 0; this.flashT = 0;
    this.visible = new Set();   // ids de inimigos vistos neste momento
    this.trail = [];            // histórico de posições (Visão por Movimento)
    this.noiseT = 0; this.lastHitBy = null; this.dmgDirs = [];
    this.marked = 0;            // marcado para os inimigos (s)
    this.rootT = 0; this.snareT = 0; this.hazeT = 0; this.colosso = 0; this.stepT = 0; this.preyVision = false;
    this.stats = p.round;       // estatísticas da rodada
    this.abilities = createAbilities(this);
    this.cmd = emptyCmd();
  }
  mainSlot() { return this.weapons.primary ? 'primary' : 'secondary'; }
  /** o escudo (em mãos ou Guardião) protege contra o ponto (x,y)? */
  shieldBlocks(x, y) {
    const d = this.weapon && this.weapon.def; if (this.state !== 'alive' || !d || !d.shieldWeapon || this.knockT > 0 || this.switchT > 0) return false;
    return Math.abs(angDiff(this.aim, Math.atan2(y - this.y, x - this.x))) < (d.block || 1.2);
  }
  /** opacidade da Camuflagem nas Sombras (1 = totalmente visível) */
  camoAlpha() { if (!(this.camoT > 0) || this.revealT > 0 || this.state !== 'alive') return 1; return 0.1; }
  get up() { return this.state === 'alive'; }
  get alive() { return this.state !== 'dead'; }
  get knocked() { return this.knockT > 0 && this.state === 'alive'; }
  get body() { return CONFIG.BODY[(this.state === 'down' || this.knockT > 0) ? 'down' : this.posture]; }
  get weapon() { return this.weapons[this.slot]; }
  isEnemy(o) { return o.teamId !== this.teamId; }
  pierce() { for (const b of this.buffs) if (b.pierce) return true; return false; }
  dmgMult() { let m = 1; for (const b of this.buffs) if (b.dmg) m *= b.dmg; return m; }
  glow() { let g = 0; for (const b of this.buffs) if (b.glow) g = Math.max(g, b.glow); return g; }
  overshield() { let s = 0; for (const o of this.shields) s += o.amt; return s; }
  addShield(amt, t) { this.shields.push({ amt, t, max: amt }); }
  leanOffset() {
    const L = this.lean * 11; if (!L) return [0, 0];
    let ox = -Math.sin(this.aim) * L, oy = Math.cos(this.aim) * L;
    const m = this.world.map; if (m.blocksMove(m.tileOf(this.x + ox), m.tileOf(this.y + oy))) { ox *= 0.3; oy *= 0.3; }
    return [ox, oy];
  }
  eye() { const d = this.droneCtl; if (d && !d.dead) return { x: d.x, y: d.y, z: 1.6 }; const [ox, oy] = this.leanOffset(); return { x: this.x + ox, y: this.y + oy, z: this.body.eye }; }
  hitCenter() { const [ox, oy] = this.leanOffset(); return { x: this.x + ox * 0.5, y: this.y + oy * 0.5 }; }
  muzzle() {
    const [ox, oy] = this.leanOffset(); const m = this.world.map;
    const bx = this.x + ox, by = this.y + oy;
    const mx = bx + Math.cos(this.aim) * 14, my = by + Math.sin(this.aim) * 14;
    if (m.blocksMove(m.tileOf(mx), m.tileOf(my)) && m.objAt(m.tileOf(mx), m.tileOf(my)) !== OB.TABLE && m.objAt(m.tileOf(mx), m.tileOf(my)) !== OB.LOW) return { x: bx, y: by, z: this.body.muzzle, blocked: true };
    return { x: mx, y: my, z: this.body.muzzle };
  }
  speedNow() {
    if (this.rootT > 0 || this.stunT > 0 || this.freezeT > 0) return 0;
    if (this.knockT > 0) return CONFIG.CRAWL_SPEED;
    if (this.state === 'down') return CONFIG.CRAWL_SPEED * (this.snareT > 0 ? 0.5 : 1);
    let s = CONFIG.BASE_SPEED * this.speedMult;
    if (this.posture === 'crouch') s *= CONFIG.CROUCH_MULT;
    else if (this.running) s *= CONFIG.RUN_MULT;
    if (this.ads) s *= (this.weapon.def.adsMove || 0.7);
    if (this.action) s = 0;
    s *= (this.weapon.def.moveMult || 1);
    if (this.snareT > 0) s *= 0.5;
    if (this.shockSlowT > 0) s *= 0.4;
    if (this.wireT > 0) s *= 0.3;
    if (this.sonicT > 0) s *= 0.5;
    if (this.blurT > 0) s *= 0.6;
    if (this.chillT > 0) s *= 0.4; // Cápsula CRYO: -60%
    if (this.heldT > 0) s *= BOLTH.HOLD_SLOW; // preso pela mandíbula do Bolth: -85%
    for (const b of this.buffs) if (b.speed) s *= b.speed;
    for (const a of this.world.auras) if (a.active && a.owner !== this && dist2(a.x, a.y, this.x, this.y) < a.r * a.r) s *= (a.team === this.teamId ? a.ally : a.enemy);
    return s;
  }
  equipSlot(slot) {
    if (slot === 'primary' && !this.weapons.primary) slot = 'secondary';
    if (!this.weapons[slot] || this.slot === slot) return;
    const w = this.weapon; w.reloadT = 0;
    this.slot = slot; this.switchT = 0.38; this.world.emit({ type: 'switch', a: this });
  }
  startReload() {
    const w = this.weapon; if (w.reloadT > 0 || !w.canReload()) return;
    w.reloadT = w.def.reload; this.world.emit({ type: 'reload', a: this });
  }
  /* ------------------------- tick principal ------------------------- */
  update(cmd, dt) {
    this.cmd = cmd;
    if (this.state === 'dead') return;
    const W = this.world;
    // timers gerais
    this.switchT = Math.max(0, this.switchT - dt); this.recoil *= Math.pow(0.0005, dt); this.flashT -= dt;
    this.blindT = Math.max(0, this.blindT - dt); this.marked = Math.max(0, this.marked - dt);
    this.blurT = Math.max(0, (this.blurT || 0) - dt);
    this.camoT = Math.max(0, (this.camoT || 0) - dt); this.revealT = Math.max(0, (this.revealT || 0) - dt);
    this.wireT = Math.max(0, (this.wireT || 0) - dt); this.sonicT = Math.max(0, (this.sonicT || 0) - dt); this.toxHazeT = Math.max(0, (this.toxHazeT || 0) - dt);
    this.chillT = Math.max(0, (this.chillT || 0) - dt); this.freezeT = Math.max(0, (this.freezeT || 0) - dt);
    this.stunT = Math.max(0, (this.stunT || 0) - dt); this.heldT = Math.max(0, (this.heldT || 0) - dt); this.shockSlowT = Math.max(0, (this.shockSlowT || 0) - dt);
    this.knockT = Math.max(0, (this.knockT || 0) - dt); this.heatHazeT = Math.max(0, (this.heatHazeT || 0) - dt); this.blackHazeT = Math.max(0, (this.blackHazeT || 0) - dt);
    this.punchT = Math.max(0, (this.punchT || 0) - dt); this.rootT = Math.max(0, this.rootT - dt); this.snareT = Math.max(0, this.snareT - dt); this.hazeT = Math.max(0, this.hazeT - dt);
    for (const w of Object.values(this.weapons)) { w.cooldown -= dt; w.bloom = Math.max(0, w.bloom - dt * 0.18); }
    this.buffs = this.buffs.filter(b => (b.t -= dt) > 0);
    this.shields = this.shields.filter(s => (s.t -= dt) > 0 && s.amt > 0.01);
    if (this.burnT > 0) { this.burnT -= dt; this.takeDamage(CONFIG_BURN_DPS * dt, this.burnBy, { region: 'torso', burn: true }); if (this.state === 'dead') return; }
    if (W.phase !== 'ended') this.ult = Math.min(100, this.ult + CONFIG.ULT.passive * dt);
    this.abilities.update(dt, cmd);
    // incapacitado
    if (this.state === 'down') {
      this.bleed -= dt; if (this.bleed <= 0) { this.die(this.lastHitBy, { bleed: true }); return; }
      this.posture = 'stand'; this.running = false; this.ads = false; this.lean = 0;
      if (this.slot !== 'secondary') this.equipSlot('secondary');
      // Doctor: pode se reanimar com a FENIX-+ mesmo incapacitado
      if (cmd.special && this.abilities.special.downUse) { this.abilities.special.downUse(); if (this.state !== 'down') { this.animT += dt; return; } }
    }
    // mira
    if (this.rootT > 0) { this.aim = this.rootAim != null ? this.rootAim : this.aim; }
    else if (this.stunT > 0) { this.aim = this.stunAim != null ? this.stunAim : this.aim; }
    else if (this.knockT > 0) { this.aim = this.knockAim != null ? this.knockAim : this.aim; }
    else if (this.freezeT > 0) { this.aim = this.freezeAim != null ? this.freezeAim : this.aim; }
    else {
      const want = Math.atan2(cmd.aimY - this.y, cmd.aimX - this.x);
      // frio da Cápsula CRYO: vira 60% mais devagar (12 → 4,8 rad/s)
      if (this.chillT > 0) this.aim += clamp(angDiff(this.aim, want), -CHILL_TURN * dt, CHILL_TURN * dt); else this.aim = want;
    }
    this.aimDist = Math.max(24, dist(this.x, this.y, cmd.aimX, cmd.aimY));
    if (cmd.aimH != null) this.aimHeight = clamp(cmd.aimH, 0, 2.6);
    // salto (vault)
    if (this.vault) { this.updateVault(dt); this.animT += dt; return; }
    const up = this.state === 'alive' && !(this.knockT > 0) && !(this.stunT > 0) && !(this.freezeT > 0);
    if (up) {
      if (cmd.crouch && this.posture === 'stand') this.posture = 'crouch';
      else if (!cmd.crouch && this.posture === 'crouch') this.posture = 'stand';
    }
    let mx = cmd.mx, my = cmd.my; const ml = Math.hypot(mx, my);
    if (ml > 1) { mx /= ml; my /= ml; }
    const moving = ml > 0.1;
    const firing = cmd.fire && this.canShoot();
    this.running = up && cmd.sprint && moving && !cmd.ads && this.posture === 'stand' && !firing && !this.action && !(this.heldT > 0);
    this.ads = up && cmd.ads && !this.running;
    const leanT = (up && !this.running) ? (cmd.leanL ? -1 : cmd.leanR ? 1 : 0) : 0;
    this.lean += (leanT - this.lean) * Math.min(1, dt * 12);
    // preparação: atacantes presos na área de spawn
    if (this.push && this.push.t > 0) { this.push.t -= dt; this.moveBy(this.push.vx * dt, this.push.vy * dt); }
    // Taurus: investida (sem arma, direção pela mira)
    if (this.charge) {
      if (cmd.special) this.abilities.special.activate(); if (cmd.ultimate) this.abilities.ultimate.activate();
      if (this.charge) { W.updateCharge(this, cmd, dt); this.prevFire = cmd.fire; this.animT += dt; return; }
    }
    // pilotando drone: o corpo fica parado e os comandos vão para o drone
    if (this.droneCtl) {
      const d = this.droneCtl;
      if (d.dead || this.state !== 'alive' || W.phase === 'ended') { this.droneCtl = null; W.emit({ type: 'droneEnd', a: this }); }
      else {
        W.pilotDrone(this, d, cmd, mx, my, dt);
        if (cmd.special && this.abilities.special.id === 'tactical_drone' && d.kind === 'tactical') {
          const ab = this.abilities.special;
          if (d.nades <= 0 && ab.uses > 0) { this.droneCtl = null; ab.use(); W.emit({ type: 'ability', a: this, id: ab.id, name: 'Próximo drone', ult: false }); } // drone vazio: lança o próximo
          else { this.droneCtl = null; W.emit({ type: 'droneEnd', a: this }); }
        }
        this.moveSpeed = 0; this.running = false; this.prevFire = cmd.fire; this.animT += dt;
        return;
      }
    }
    let sp = this.speedNow();
    if (W.frozen(this)) sp = 0;
    const vx = mx * sp, vy = my * sp;
    this.moveSpeed = Math.hypot(vx, vy);
    if (this.moveSpeed > 0) { this.moveBy(vx * dt, vy * dt); if (this.action && this.action.cancelOnMove) W.cancelAction(this); }
    W.restrictPrep(this);
    // ruído de passos
    this.noiseT -= dt;
    if (this.moveSpeed > 5 && this.noiseT <= 0 && up) {
      const r = this.running ? CONFIG.NOISE.run : this.posture === 'crouch' ? 0 : CONFIG.NOISE.walk;
      if (r) W.noise(this.x, this.y, r, this); this.noiseT = 0.35;
    }
    // trilha (para Visão por Movimento)
    this.stepT -= dt;
    if (this.moveSpeed > 20 && this.stepT <= 0 && !this.eclipse) { this.stepT = 0.3; this.stepSide = !this.stepSide; W.footprints.push({ x: this.x, y: this.y, t: W.time, id: this.id, team: this.teamId, a: Math.atan2(my, mx), side: this.stepSide }); }
    if (this.moveSpeed > 20) { this.trail.push({ x: this.x, y: this.y, t: W.time, dir: dirFromAngle(this.aim), crouch: this.posture === 'crouch' }); }
    while (this.trail.length && W.time - this.trail[0].t > 1.4) this.trail.shift();
    // ações
    if (up && cmd.vault && !this.action && this.rootT <= 0) this.tryVault(mx, my);
    W.handleInteract(this, cmd, dt);
    if (cmd.slot && up && !this.action) { if (cmd.slot === 'primary' || cmd.slot === 'secondary') { this.abilities.holster(); this.equipSlot(cmd.slot); } }
    if (cmd.reload && !this.action) { if (this.weapon.def.flame) this.startReload(); else this.startReload(); }
    if (cmd.grenade && up && !this.action && this.switchT <= 0) W.useEquipment(this);
    if (cmd.special && up && !this.action) this.abilities.special.activate();
    if (cmd.ultimate && up && !this.action) this.abilities.ultimate.activate();
    // recarga
    const w = this.weapon;
    if (w.reloadT > 0) { w.reloadT -= dt * (this.chillT > 0 ? 0.65 : 1); if (w.reloadT <= 0) { w.reloadT = 0; w.finishReload(); this.world.emit({ type: 'reloaded', a: this }); } }
    // recarga automática ao esvaziar
    else if (this.switchT <= 0 && !this.action && !this.vault && !w.def.projectile && !w.def.melee) {
      if (w.def.flame) { if (w.fuel <= 0 && !(w.special > 0) && w.drums > 0) this.startReload(); }
      else if (w.mag === 0 && w.reserve > 0) this.startReload();
    }
    // disparo
    if (cmd.fire) this.tryFire(dt); else if (w.def.flame) w.firing = false;
    this.prevFire = cmd.fire;
    this.animT += dt;
  }
  canShoot() {
    if (this.switchT > 0 || this.vault || this.action || this.blockFire || this.charge || this.rootT > 0 || this.stunT > 0 || this.knockT > 0 || this.freezeT > 0) return false;
    if (this.weapon.reloadT > 0) return false;
    return true;
  }
  tryFire(dt) {
    const w = this.weapon, d = w.def, W = this.world;
    if (!this.canShoot()) { if (d.flame) w.firing = false; return; }
    if (this.running) this.running = false;
    if (d.flame) {
      const special = w.special > 0 && w.trailMode;
      const fuelLeft = special ? w.specialFuel : w.fuel;
      if (fuelLeft <= 0) { w.firing = false; if (!special && w.drums > 0) this.startReload(); return; }
      w.firing = true;
      if (special) { w.specialFuel -= dt; if (w.specialFuel <= 0) { w.special--; w.specialFuel = w.special > 0 ? 3 : 0; if (w.special <= 0) { w.trailMode = false; this.world.emit({ type: 'trailEnd', a: this }); } } }
      else w.fuel -= dt;
      if (d.cryo) W.cryoJet(this, dt); else W.flame(this, dt, special);
      return;
    }
    if (!d.auto && this.prevFire) return;
    if (w.cooldown > 0) return;
    if (w.mag <= 0) { if (!this.prevFire) W.emit({ type: 'empty', a: this }); this.startReload(); return; }
    if (d.projectile) W.fireProjectile(this, w); else if (d.melee) W.punch(this, w); else W.fireBullets(this, w);
    w.mag--; w.cooldown = 60 / d.rpm;
    w.bloom = Math.min(d.bloomMax || 0, w.bloom + (d.recoil || 0));
    this.recoil = d.kick; this.flashT = 0.05;
    if (!d.projectile && !d.melee) W.noise(this.x, this.y, CONFIG.NOISE.shot, this);
    if (this.camoT > 0) this.revealT = 2; // atirar revela a camuflagem por 2 s
  }
  currentSpread() {
    const w = this.weapon, d = w.def;
    let s = this.ads ? d.spreadAds : d.spreadHip;
    const maxSp = CONFIG.BASE_SPEED * this.speedMult;
    s += (d.spreadMove || 0) * clamp(this.moveSpeed / maxSp, 0, 1.5);
    if (this.running) s += 0.08;
    if (this.posture === 'crouch') s *= 0.75;
    if (this.state === 'down') s = s * 2 + 0.04;
    s += w.bloom;
    if (this.blindT > 0) s += 0.15 * (this.blindT / this.blindMax);
    if (this.blurT > 0) s += 0.12;
    if (this.heldT > 0) s += 0.1; // preso pelo Bolth: mira bem pior
    return s;
  }
  /* ------------------------- movimento e colisão ------------------------- */
  moveBy(dx, dy) {
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 6);
    for (let i = 0; i < steps; i++) { this.x += dx / steps; this.resolve(); this.y += dy / steps; this.resolve(); }
  }
  resolve() {
    const m = this.world.map, T = m.T, r = CONFIG.RADIUS;
    for (let pass = 0; pass < 2; pass++) {
      const tx0 = m.tileOf(this.x - r), tx1 = m.tileOf(this.x + r), ty0 = m.tileOf(this.y - r), ty1 = m.tileOf(this.y + r);
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
        if (!m.blocksMove(tx, ty)) continue;
        if (this.colosso > 0 && this.world.colossoSmash(this, tx, ty)) continue;
        if (this.charge && this.world.chargeSmash(this, tx, ty)) continue;
        const cx = clamp(this.x, tx * T, tx * T + T), cy = clamp(this.y, ty * T, ty * T + T);
        let dx = this.x - cx, dy = this.y - cy; const d = Math.hypot(dx, dy);
        if (d < r) {
          if (d < 0.001) { // centro dentro do tile: empurra pelo eixo mais curto
            const l = this.x - tx * T, rr = tx * T + T - this.x, t = this.y - ty * T, b = ty * T + T - this.y; const mn = Math.min(l, rr, t, b);
            if (mn === l) this.x = tx * T - r; else if (mn === rr) this.x = tx * T + T + r; else if (mn === t) this.y = ty * T - r; else this.y = ty * T + T + r;
          } else { this.x = cx + dx / d * r; this.y = cy + dy / d * r; }
        }
      }
    }
  }
  tryVault(mx, my) {
    const m = this.world.map, T = m.T;
    let a = (Math.abs(mx) + Math.abs(my) > 0.1) ? Math.atan2(my, mx) : this.aim;
    let dx = 0, dy = 0; if (Math.abs(Math.cos(a)) > Math.abs(Math.sin(a))) dx = Math.sign(Math.cos(a)); else dy = Math.sign(Math.sin(a));
    const tx = m.tileOf(this.x), ty = m.tileOf(this.y);
    const vx = tx + dx, vy = ty + dy;
    // precisa estar perto da borda
    const edge = dx ? Math.abs((dx > 0 ? (tx + 1) * T : tx * T) - this.x) : Math.abs((dy > 0 ? (ty + 1) * T : ty * T) - this.y);
    if (edge > CONFIG.RADIUS + 8) return false;
    if (!m.isVaultable(vx, vy) || m.blocksMove(vx + dx, vy + dy)) return false;
    const tx2 = dx ? (vx + dx + 0.5) * T : this.x, ty2 = dy ? (vy + dy + 0.5) * T : this.y;
    this.vault = { fx: this.x, fy: this.y, tx: tx2, ty: ty2, t: 0, dur: 0.42 };
    this.world.emit({ type: 'vault', a: this });
    this.world.noise(this.x, this.y, CONFIG.NOISE.walk * 1.5, this);
    return true;
  }
  updateVault(dt) {
    const v = this.vault; v.t += dt; const k = Math.min(1, v.t / v.dur);
    this.x = lerp(v.fx, v.tx, k); this.y = lerp(v.fy, v.ty, k);
    if (k >= 1) { this.vault = null; this.resolve(); }
  }
  /* ------------------------- dano / estados ------------------------- */
  heal(full) { if (this.state === 'dead') return; this.hp = full ? this.maxHp : Math.min(this.maxHp, this.hp + full); }
  revive(hp) {
    if (this.state !== 'down') return;
    this.state = 'alive'; this.hp = hp; this.posture = 'crouch'; this.bleed = 0;
    this.world.emit({ type: 'revive', a: this });
  }
  takeDamage(amount, by, info = {}) {
    if (this.state === 'dead' || amount <= 0) return 0;
    let dmg = amount;
    // sobrevida absorve primeiro
    for (const s of this.shields) { const k = Math.min(s.amt, dmg); s.amt -= k; dmg -= k; if (dmg <= 0) break; }
    const dealt = amount;
    if (by && by !== this) { this.lastHitBy = by; this.lastHitT = this.world.time; this.dmgDirs.push({ a: Math.atan2(by.y - this.y, by.x - this.x), t: 1.2 }); }
    if (dmg <= 0) return dealt;
    this.hp -= dmg;
    if (this.state === 'down') { if (this.hp <= 0) this.die(by, info); return dealt; }
    if (this.hp <= 0) {
      const over = -this.hp;
      if (info.region === 'head' || over > CONFIG.OVERKILL_DEATH || info.explosive && over > 25 || !this.world.teamHasOtherUp(this)) this.die(by, info);
      else this.goDown(by, info);
    }
    return dealt;
  }
  goDown(by, info) {
    this.state = 'down'; this.hp = 22; this.bleed = CONFIG.ROUND.bleedout; this.groundDir = dirFromAngle(this.aim);
    this.posture = 'stand'; this.running = this.ads = false; this.vault = null; this.world.cancelAction(this);
    this.abilities.holster(true);
    if (this.carrying) this.world.dropBomb(this);
    this.world.onDown(this, by, info);
  }
  die(by, info = {}) {
    if (this.state === 'dead') return;
    const wasDown = this.state === 'down';
    if (this.state !== 'down') this.groundDir = dirFromAngle(this.aim);
    this.state = 'dead'; this.hp = 0; this.vault = null; this.world.cancelAction(this); this.shields = []; this.buffs = [];
    this.abilities.holster(true);
    if (this.carrying) this.world.dropBomb(this);
    this.world.onDeath(this, by, info, wasDown);
  }
}
const CONFIG_BURN_DPS = 8;

/* ============================ 07b BOLTH (cão do Canis) ============================
 * Bolth é um Agent especial (pet = true): usa o mesmo corpo, colisão, efeitos de
 * status (gás, fogo, gelo, choque, som, arame, atordoamento...), visão e rede dos
 * agentes. Não carrega arma: ataca com mordidas e imobiliza com a mandíbula.
 * A máscara blindada é indestrutível e bloqueia os tiros que acertam a frente da
 * cabeça (fechada) — aberta, o rosto fica exposto. Não conta como sobrevivente.
 * A IA (DogBrain) fica em 10d_ai_dog.js; os comandos chegam do treinador atual.
 * ================================================================================= */
const BOLTH = {
  HP: 160, BITE: 25, BITE_INT: 0.75, ELITE_BITE_INT: 0.5,
  HOLD_MAX: 3.5, HOLD_CD: 8, ELITE_HOLD_CD: 4, HOLD_SLOW: 0.15,
  ELITE_T: 12, ELITE_SPEED: 1.25, ELITE_DMG: 0.75,
  REACH: 30,            // distância (centro a centro) para morder
  BITE_ANIM: 0.36,      // 3 quadros: preparar · levantar a máscara · morder (dano no 3º)
  GUARD_R: 260,         // alcance de detecção guardando posição
  MASK_ARC: 1.0,        // meia-abertura (rad) da máscara vista de frente
  KICKS: 2, KICK_DMG: 12,
};
const BOLTH_MODES = ['follow', 'shield', 'attack', 'guard', 'return'];
const BOLTH_MODE_NAMES = { follow: 'Acompanhar', shield: 'Escudo', attack: 'Atacar alvo', guard: 'Guardar posição', return: 'Retornar' };
// alturas do corpo de um cão grande (m): a cabeça fica entre 0,5 e 0,9 m
const DOG_BODY = {
  stand: { h: 0.9, head: 0.55, legs: 0.3, eye: 0.75, muzzle: 0.6, aim: 0.5 },
  crouch: { h: 0.7, head: 0.42, legs: 0.22, eye: 0.6, muzzle: 0.45, aim: 0.4 },
  down: { h: 0.35, head: 0.25, legs: 0.1, eye: 0.3, muzzle: 0.25, aim: 0.25 },
};
/** registro do Bolth na partida (fica no participante do Canis) */
function bolthRec(p) { if (!p.bolth) p.bolth = { state: 'none', eliteUsed: false }; return p.bolth; }

class Dog extends Agent {
  constructor(world, owner, p) {
    super(world, p, owner.side);
    this.pet = true; this.petOf = owner.pid; this.trainerId = owner.id;
    this.maxHp = this.hp = BOLTH.HP; this.speedMult = CONFIG.SPEED_PTS[3]; this.barricades = 0; this.equip = { id: 'smoke', count: 0, max: 0 };
    this.mode = 'follow'; this.tgtId = 0; this.gx = 0; this.gy = 0;
    this.biteA = 0; this.biteIdx = 0; this.biteTgt = 0; this.biteDone = true; this.biteCd = 0;
    this.holdId = 0; this.holdT = 0; this.holdCd = 0; this.kicks = 0; this.maskOpen = false; this.eliteT = 0;
    this.brain = new DogBrain(this, world);
  }
  get body() { return DOG_BODY[(this.state === 'down' || this.knockT > 0) ? 'down' : this.posture]; }
  get elite() { return this.eliteT > 0; }
  trainer() { return this.world.agentById(this.trainerId); }
  setMode(m, extra = {}) {
    if (m !== 'attack' && m !== 'guard') this.releaseHold();
    if (m === 'return') this.releaseHold();
    this.mode = m; this.tgtId = extra.tgtId || 0; if (extra.x != null) { this.gx = extra.x; this.gy = extra.y; }
    if (this.brain) this.brain.reset();
  }
  startElite() { this.eliteT = BOLTH.ELITE_T; this.buffs.push({ speed: BOLTH.ELITE_SPEED, t: BOLTH.ELITE_T, elite: true }); this.world.emit({ type: 'dogElite', a: this }); }
  /** a máscara bloqueia o tiro vindo de (x,y) na altura z? (explosões e efeitos de área não passam por aqui) */
  shieldBlocks(x, y, z) {
    if (this.state !== 'alive' || z == null) return false;
    const front = Math.abs(angDiff(this.aim, Math.atan2(y - this.y, x - this.x))) < BOLTH.MASK_ARC;
    const b = this.body, lo = this.maskOpen ? b.h - 0.08 : b.head - 0.12, hi = b.h + 0.06; // aberta: a máscara fica sobre a cabeça
    return front && z >= lo && z <= hi;
  }
  speedNow() {
    if (this.posture === 'crouch' && this.mode === 'shield') { // protegendo: acompanha o ritmo do treinador
      const t = this.trainer(); this.posture = 'stand'; let s = super.speedNow(); this.posture = 'crouch';
      return t && t.state === 'alive' ? Math.min(s, Math.max(60, t.speedNow() * 1.25)) : s * 0.6;
    }
    return super.speedNow();
  }
  update(cmd, dt) {
    if (this.state === 'dead') return;
    this.biteCd -= dt; this.holdCd -= dt; this.eliteT = Math.max(0, this.eliteT - dt);
    super.update(cmd, dt);
    if (this.state !== 'alive') { this.releaseHold(); return; }
    this.combat(dt);
  }
  incapacitated() { return this.knockT > 0 || this.stunT > 0 || this.freezeT > 0 || this.rootT > 0; }
  combat(dt) {
    const W = this.world, inc = this.incapacitated();
    if (inc) { this.releaseHold(); this.biteA = 0; this.biteDone = true; }
    if (this.biteA > 0) {
      this.biteA = Math.max(0, this.biteA - dt);
      const k = 1 - this.biteA / BOLTH.BITE_ANIM; this.biteIdx = k < 0.34 ? 0 : k < 0.67 ? 1 : 2;
      if (!this.biteDone && k >= 0.67) { this.biteDone = true; this.doBite(); } // dano uma única vez, no quadro da mordida
    }
    if (this.holdId) {
      const t = W.agentById(this.holdId); this.holdT -= dt;
      if (!t || t.state !== 'alive' || this.holdT <= 0 || dist(this.x, this.y, t.x, t.y) > 52) this.releaseHold();
      else {
        t.heldT = this.holdT; t.heldBy = this.id;
        const ang = Math.atan2(t.y - this.y, t.x - this.x), d = dist(this.x, this.y, t.x, t.y);
        if (d > 22) this.moveBy(Math.cos(ang) * Math.min(d - 22, 260 * dt), Math.sin(ang) * Math.min(d - 22, 260 * dt));
        this.aim = ang;
        if (this.biteA <= 0 && this.biteCd <= 0 && !inc) this.startBite(t);
      }
    }
    this.maskOpen = (this.biteA > 0 && this.biteIdx >= 1) || !!this.holdId;
    if (this.holdId && this.biteA <= 0) this.biteIdx = 2;
  }
  canBite(t) { return t && t.state === 'alive' && t.teamId !== this.teamId && !this.incapacitated() && this.biteA <= 0 && this.biteCd <= 0 && dist(this.x, this.y, t.x, t.y) <= BOLTH.REACH; }
  startBite(t) {
    this.biteA = BOLTH.BITE_ANIM; this.biteIdx = 0; this.biteDone = false; this.biteTgt = t.id;
    this.biteCd = this.elite ? BOLTH.ELITE_BITE_INT : BOLTH.BITE_INT; this.aim = Math.atan2(t.y - this.y, t.x - this.x);
    this.world.emit({ type: 'dogBite', a: this });
  }
  doBite() {
    const W = this.world, t = W.agentById(this.biteTgt);
    if (!t || t.state !== 'alive' || dist(this.x, this.y, t.x, t.y) > BOLTH.REACH + 16) return;
    if (t.shieldBlocks(this.x, this.y)) { // escudo do Castol / Hipersom entre os dois
      W.emit({ type: 'impact', x: (this.x + t.x) / 2, y: (this.y + t.y) / 2, z: 0.6, kind: 'shield' });
      if (t.weapon && t.weapon.def.id === 'hshield') { const a = Math.atan2(this.y - t.y, this.x - t.x); this.push = { vx: Math.cos(a) * 420, vy: Math.sin(a) * 420, t: 0.25 }; this.knockT = 0.5; this.knockAim = this.aim; this.releaseHold(); }
      return;
    }
    W.applyDamage(t, BOLTH.BITE, this, { region: 'torso', weapon: 'bite', melee: true });
    W.emit({ type: 'blood', x: t.x, y: t.y, z: 0.7, ang: this.aim, region: 'torso' });
    if (!this.holdId && this.holdCd <= 0 && t.state === 'alive') {
      // só um alvo por vez: não prende quem já está preso por outro cão
      if (!(t.heldT > 0)) { this.holdId = t.id; this.holdT = BOLTH.HOLD_MAX; this.kicks = 0; t.heldT = this.holdT; t.heldBy = this.id; W.emit({ type: 'dogHold', a: this, b: t }); W.cancelAction(t); }
    }
  }
  releaseHold() {
    if (!this.holdId) return;
    const t = this.world.agentById(this.holdId);
    if (t && t.heldBy === this.id) { t.heldT = 0; t.heldBy = 0; }
    this.holdId = 0; this.holdCd = this.elite ? BOLTH.ELITE_HOLD_CD : BOLTH.HOLD_CD; this.maskOpen = this.biteA > 0 && this.biteIdx >= 1;
    this.world.emit({ type: 'dogRelease', a: this });
  }
  takeDamage(amount, by, info = {}) {
    if (this.eliteT > 0 && !info.explosive) amount *= BOLTH.ELITE_DMG; // −25% no corpo durante o Comando de Elite
    if (info.melee && by && by.id === this.holdId) { // quem está preso pode se soltar no corpo a corpo
      if (info.kick) { if (++this.kicks >= BOLTH.KICKS) this.releaseHold(); } else this.releaseHold();
    }
    return super.takeDamage(amount, by, info);
  }
  goDown(by, info) { this.die(by, info); } // o cão não fica incapacitado por dano: morre
  die(by, info = {}) {
    if (this.state === 'dead') return;
    this.releaseHold(); this.biteA = 0; this.eliteT = 0; this.maskOpen = false; this.mode = 'follow';
    const p = this.world.match.participants.find(q => q.id === this.petOf); if (p) bolthRec(p).state = 'dead';
    super.die(by, info);
    this.world.emit({ type: 'dogDead', a: this });
  }
}

/* ============================ 08 COMBAT ============================
 * Simulação de disparos em 3D: origem no cano (x,y,z), direção horizontal,
 * elevação (inclinação), distância, obstáculos com altura e regiões do corpo.
 * Mixin aplicado ao World.
 * ================================================================== */
const CRYO = { R: 150, CORE: 58, LIFE: 12, FREEZE_AFTER: 2.6, FREEZE_T: 4 }; // Cápsula CRYO (Glazor)
const CombatMixin = {
  /** inclinação (m por px) para acertar a altura mirada na distância do cursor */
  aimSlope(a, mz) { return (a.aimHeight - mz) / Math.max(40, a.aimDist); },
  fireBullets(a, w) {
    const d = w.def, m = a.muzzle(), spread = a.currentSpread(), base = this.aimSlope(a, m.z);
    const explosive = w.explosive > 0;
    const dmg = d.dmg * a.dmgMult() * (explosive ? 1.6 : 1);
    if (explosive) w.explosive--;
    for (let i = 0; i < (d.pellets || 1); i++) {
      const ang = a.aim + gauss() * spread + (d.pellets > 1 ? gauss() * d.pelletSpread : 0);
      const sl = base + gauss() * (spread * 0.55 + (d.pellets > 1 ? d.pelletSpread * 0.4 : 0)) / CONFIG.PX_PER_M;
      const r = this.traceBullet(a, m.x, m.y, m.z, ang, sl, d.range, dmg, d);
      this.emit({ type: 'tracer', x0: m.x, y0: m.y, z0: m.z, x1: r.x, y1: r.y, z1: r.z, w: d.id, team: a.teamId, explosive });
      if (explosive) this.miniExplosion(r.x, r.y, r.z, a, r.agent);
    }
    this.emit({ type: 'shot', a, w: d.id, x: m.x, y: m.y, z: m.z, ang: a.aim });
  },
  /** traça um projétil instantâneo. Retorna ponto final. */
  traceBullet(shooter, ox, oy, oz, ang, slope, range, dmg, def, opts = {}) {
    const map = this.map, dx = Math.cos(ang), dy = Math.sin(ang), R = CONFIG.RADIUS + 1.5;
    const events = [];
    // alvos (agentes vivos ou caídos)
    for (const b of this.agents) {
      if (b === shooter || b.state === 'dead') continue;
      const c = b.hitCenter(); const hit = raySegCircle(ox, oy, dx, dy, c.x, c.y, b.state === 'down' ? R + 4 : R);
      if (!hit || hit[1] < 0 || hit[0] > range) continue;
      events.push({ t: Math.max(0, hit[0]), t2: hit[1], agent: b, cx: c.x, cy: c.y });
    }
    for (const j of this.pjets) {
      // interseção do raio do tiro com o jato (segmento)
      const ex = Math.cos(j.ang), ey = Math.sin(j.ang), den = dx * ey - dy * ex; if (Math.abs(den) < 1e-6) continue;
      const qx = j.x - ox, qy = j.y - oy, t = (qx * ey - qy * ex) / den, u = (qx * dy - qy * dx) / den;
      if (t > 0 && t < range && u >= 0 && u <= j.len) events.push({ t, t2: t, pjet: j });
    }
    for (const tp of this.traps) {
      if (!tp.open || tp.team === (shooter && shooter.teamId)) continue;
      const hit = raySegCircle(ox, oy, dx, dy, tp.x, tp.y, 10); if (!hit || hit[1] < 0 || hit[0] > range) continue;
      events.push({ t: Math.max(0, hit[0]), t2: hit[1], trap: tp });
    }
    for (const em of this.emitters) {
      if (em.team === (shooter && shooter.teamId)) continue;
      const hit = raySegCircle(ox, oy, dx, dy, em.x, em.y, 12); if (!hit || hit[1] < 0 || hit[0] > range) continue;
      events.push({ t: Math.max(0, hit[0]), t2: hit[1], emitter: em });
    }
    for (const tu of this.turrets) {
      if (tu.team === (shooter && shooter.teamId)) continue;
      const hit = raySegCircle(ox, oy, dx, dy, tu.x, tu.y, 12); if (!hit || hit[1] < 0 || hit[0] > range) continue;
      events.push({ t: Math.max(0, hit[0]), t2: hit[1], turret: tu });
    }
    for (const dr of this.drones) {
      if (dr.dead || dr.team === (shooter && shooter.teamId)) continue;
      const hit = raySegCircle(ox, oy, dx, dy, dr.x, dr.y, 11); if (!hit || hit[1] < 0 || hit[0] > range) continue;
      events.push({ t: Math.max(0, hit[0]), t2: hit[1], drone: dr });
    }
    for (const mn of this.mines) {
      if (mn.indestructible) continue;
      const hit = raySegCircle(ox, oy, dx, dy, mn.x, mn.y, 9); if (!hit || hit[1] < 0 || hit[0] > range) continue;
      events.push({ t: Math.max(0, hit[0]), t2: hit[1], mine: mn });
    }
    for (const al of this.alarms) {
      const hit = raySegCircle(ox, oy, dx, dy, al.x, al.y, 6); if (!hit || hit[1] < 0 || hit[0] > range) continue;
      events.push({ t: Math.max(0, hit[0]), t2: hit[1], alarm: al });
    }
    // tiles
    let tStop = range, stopKind = 'air';
    if (slope < 0) { const tg = oz / -slope; if (tg < tStop) { tStop = tg; stopKind = 'ground'; } }
    if (slope > 0) { const tc = (3.0 - oz) / slope; if (tc < tStop && map.floor[map.idx(map.tileOf(ox), map.tileOf(oy))] >= FL.CORRIDOR) { tStop = tc; stopKind = 'ceiling'; } }
    const otx = map.tileOf(ox), oty = map.tileOf(oy);
    map.traverse(ox, oy, dx, dy, tStop, (tx, ty, t0, t1) => {
      if (tx === otx && ty === oty) return false;
      const k = map.zBlock(tx, ty, oz + slope * t0, oz + slope * t1, 'bullet');
      if (!k) return false;
      if (k === 'solid') {
        // entrada no topo de obstáculo baixo descendo
        const h = OBJ_PROPS[map.objAt(tx, ty)].h; let te = t0;
        const z0 = oz + slope * t0; if (z0 > h && slope < 0) te = t0 + (z0 - h) / -slope;
        if (te < tStop) { tStop = te; stopKind = 'solid'; } return true;
      }
      if (k === 'shield') { events.push({ t: t0, tile: [tx, ty], kind: 'shield' }); tStop = Math.min(tStop, t0); stopKind = 'shield'; return true; }
      if (k === 'ice') { events.push({ t: t0, tile: [tx, ty], kind: 'ice' }); tStop = Math.min(tStop, t0); stopKind = 'ice'; return true; }
      events.push({ t: t0, tile: [tx, ty], kind: k }); return false;
    });
    events.sort((p, q) => p.t - q.t);
    let pen = 1, pens = 0, pierced = false;
    const endAt = (t, kind, extra) => {
      const p = { x: ox + dx * t, y: oy + dy * t, z: Math.max(0, oz + slope * t) };
      if (kind !== 'air' && kind !== 'agent') this.emit({ type: 'impact', x: p.x, y: p.y, z: p.z, kind, ...extra });
      return p;
    };
    for (const e of events) {
      if (e.t > tStop) break;
      if (e.tile) {
        const [tx, ty] = e.tile;
        if (e.kind === 'shield') { map.damageTile(tx, ty, dmg * pen, this); return endAt(e.t, 'shield'); }
        if (e.kind === 'ice') { map.damageIce(tx, ty, dmg * pen, this); return endAt(e.t, 'ice'); }
        if (e.kind === 'glass') { map.damageTile(tx, ty, 1, this); pen *= 0.9; continue; }
        if (e.kind === 'soft') { map.damageTile(tx, ty, dmg * pen * 0.6, this); this.emit({ type: 'impact', x: ox + dx * e.t, y: oy + dy * e.t, z: oz + slope * e.t, kind: 'wood' }); pen *= 0.55; if (++pens > 2) return endAt(e.t, 'wood'); continue; }
      }
      if (e.pjet) { const z = oz + slope * e.t; if (z < 2.2 && z > 0) { this.emit({ type: 'impact', x: ox + dx * e.t, y: oy + dy * e.t, z, kind: 'pfire' }); return endAt(e.t, 'air'); } continue; }
      if (e.trap) { const z = oz + slope * e.t; if (z < 0.7) { e.trap.hp -= dmg * pen; if (e.trap.hp <= 0) { e.trap.dead = true; this.emit({ type: 'debris', x: e.trap.x, y: e.trap.y, color: '#6a5a8a' }); } this.emit({ type: 'impact', x: e.trap.x, y: e.trap.y, z: 0.3, kind: 'shield' }); return endAt(e.t, 'air'); } continue; }
      if (e.emitter) { const z = oz + slope * e.t; if (z < 1.15) { e.emitter.hp -= dmg * pen; this.emit({ type: 'impact', x: e.emitter.x, y: e.emitter.y, z: 0.6, kind: 'shield' }); return endAt(e.t, 'air'); } continue; }
      if (e.turret) { const z = oz + slope * e.t; if (z < 1.15) { this.damageTurret(e.turret, dmg * pen); this.emit({ type: 'impact', x: e.turret.x, y: e.turret.y, z: 0.7, kind: 'shield' }); return endAt(e.t, 'air'); } continue; }
      if (e.drone) { this.damageDrone(e.drone, dmg * pen, shooter); this.emit({ type: 'impact', x: e.drone.x, y: e.drone.y, z: 1.6, kind: 'shield' }); return endAt(e.t, 'air'); }
      if (e.mine) { const z = oz + slope * e.t; if (z < 0.45) { e.mine.hp -= dmg * pen; this.emit({ type: 'impact', x: e.mine.x, y: e.mine.y, z: 0.2, kind: 'shield' }); if (e.mine.hp <= 0) this.destroyMine(e.mine); return endAt(e.t, 'solid'); } continue; }
      if (e.alarm) { const z = oz + slope * e.t; if (z < 0.35) { e.alarm.hp -= dmg; if (e.alarm.hp <= 0) this.destroyAlarm(e.alarm); return endAt(e.t, 'solid'); } continue; }
      const b = e.agent, body = b.body;
      const zIn = oz + slope * e.t, zOut = oz + slope * e.t2;
      if (Math.min(zIn, zOut) > body.h || Math.max(zIn, zOut) < 0) continue; // passou por cima/baixo
      let tHit = e.t, zHit = zIn;
      if (zIn > body.h) { tHit = e.t + (zIn - body.h) / -slope; zHit = body.h - 0.02; }
      if (zIn < 0) { continue; }
      if (!this.canDamage(shooter, b)) continue;  // fogo amigo desativado: atravessa aliados
      if (b.shieldBlocks(ox, oy, zHit)) { this.emit({ type: 'impact', x: ox + dx * e.t, y: oy + dy * e.t, z: zIn, kind: 'shield' }); return endAt(e.t, 'air'); }
      let region = zHit >= body.head ? 'head' : zHit < body.legs ? 'limb' : 'torso';
      if (region === 'torso' && b.state !== 'down') { // braços: lateral do tronco
        const perp = Math.abs((e.cx - ox) * dy - (e.cy - oy) * dx);
        if (perp > CONFIG.RADIUS * 0.68) region = 'limb';
      }
      const t = tHit; let fall = 1;
      if (def && def.falloff && t > def.falloff) fall = lerp(1, def.minMult, clamp((t - def.falloff) / (def.range - def.falloff), 0, 1));
      if (def && def.closeRange && t < def.closeRange) fall *= lerp(def.closeMult, 1, clamp((t - def.closeRange * 0.5) / (def.closeRange * 0.5), 0, 1)); // bônus a curta distância
      const amount = dmg * fall * pen * CONFIG.DMG_MULT[region];
      this.applyDamage(b, amount, shooter, { region, weapon: def ? def.id : '?' });
      const hp = { x: ox + dx * tHit, y: oy + dy * tHit };
      this.emit({ type: 'blood', x: hp.x, y: hp.y, z: zHit, ang, region });
      if (shooter && shooter.pierce && shooter.pierce()) { pen *= 0.85; pierced = true; continue; } // atravessa o inimigo
      const p = endAt(tHit, 'agent'); p.z = zHit; p.agent = b;
      return p;
    }
    return endAt(tStop, stopKind);
  },
  canDamage(by, b) { return !by || by === b || by.teamId !== b.teamId || CONFIG.FRIENDLY_FIRE; },
  applyDamage(b, amount, by, info) {
    if (b.state === 'dead') return;
    if (!this.canDamage(by, b)) return;
    if (info.explosive && info.from && b.shieldBlocks(info.from.x, info.from.y)) { this.emit({ type: 'impact', x: b.x + Math.cos(b.aim) * 12, y: b.y + Math.sin(b.aim) * 12, z: 1, kind: 'shield' }); return; }
    const wasUp = b.state;
    const dealt = Math.min(amount, b.hp + b.overshield() + (b.state === 'down' ? 0 : 0));
    b.takeDamage(amount, by, info);
    if (by && by !== b && by.teamId !== b.teamId) {
      by.stats.damage += Math.round(dealt); by.ult = Math.min(100, by.ult + dealt * CONFIG.ULT.perDamage);
      this.emit({ type: 'hit', by, b, region: info.region, kill: b.state !== wasUp && b.state === 'dead', down: wasUp === 'alive' && b.state === 'down' });
    }
    this.emit({ type: 'hurt', b, amount, by });
  },
  /* ---------------- dardo da FENIX-+ ---------------- */
  fireProjectile(a, w) {
    if (w.def.projectile === 'flw') {
      const m = a.muzzle(), ang = a.aim + gauss() * a.currentSpread();
      this.projectiles.push({ kind: 'flw', x: m.x, y: m.y, z: 1.3, vx: Math.cos(ang) * 820, vy: Math.sin(ang) * 820, ang, owner: a, life: w.def.range / 820 });
      this.emit({ type: 'bolaShot', a }); return;
    }
    if (w.def.projectile === 'mine') { this.throwItem(a, 'shockmine', 99, w.def.range); this.emit({ type: 'throw', a, item: 'shockmine' }); return; }
    if (w.def.projectile === 'orb') {
      const m = a.muzzle(), ang = a.aim + gauss() * a.currentSpread();
      this.projectiles.push({ kind: 'orb', x: m.x, y: m.y, z: m.z, vx: Math.cos(ang) * 720, vy: Math.sin(ang) * 720, owner: a, life: w.def.range / 720 });
      this.emit({ type: 'orbShot', a }); this.noise(a.x, a.y, 600, a); return;
    }
    if (w.def.projectile === 'bola') {
      const m = a.muzzle(); const sp = a.currentSpread(); const ang = a.aim + gauss() * sp;
      this.projectiles.push({ kind: 'bola', x: m.x, y: m.y, z: m.z, vx: Math.cos(ang) * 1000, vy: Math.sin(ang) * 1000, owner: a, life: w.def.range / 1000, spin: 0 });
      this.emit({ type: 'bolaShot', a }); this.noise(a.x, a.y, 260, a); return;
    }
    this.fireDart(a, w);
  },
  /** munição explosiva do revólver (Duelo Final): dano em área no impacto */
  miniExplosion(x, y, z, by, direct) {
    this.damageMines(x, y, 95, true);
    const R = 115; this.emit({ type: 'miniExplosion', x, y, z }); this.iceBlast(x, y, 60, 120);
    this.noise(x, y, 700, by);
    for (const b of this.agents) {
      if (b.state === 'dead' || b === direct) continue; const c = b.hitCenter(); const d = dist(x, y, c.x, c.y); if (d > R) continue;
      if (!this.map.los3D(x, y, Math.max(0.3, z), c.x, c.y, 0.9, 'vision') && d > 14) continue;
      this.applyDamage(b, 50 * (1 - d / R) + 12, by, { region: 'torso', weapon: 'revolver', explosive: true, from: { x, y } });
    }
    const tx = this.map.tileOf(x), ty = this.map.tileOf(y);
    for (let yy = ty - 1; yy <= ty + 1; yy++) for (let xx = tx - 1; xx <= tx + 1; xx++) { const o = this.map.objAt(xx, yy); if (o === OB.WINDOW || o === OB.DOOR || o === OB.BARRICADE) { const c = this.map.center(xx, yy); if (dist(c.x, c.y, x, y) < 56) this.map.damageTile(xx, yy, 90, this); } }
  },
  /** Escudo Salvador: golpe frontal (35 de dano + empurrão) */
  shieldBash(a) {
    const sd = a.weapon.def, bd = sd.bashDmg || 80, bp = sd.bashPush || 560;
    const ca = Math.cos(a.aim), sa = Math.sin(a.aim); a.punchT = 0.25;
    this.emit({ type: 'punch', a, x: a.x + ca * 20, y: a.y + sa * 20 }); this.noise(a.x, a.y, 400, a);
    let hit = false;
    for (const b of this.agents) {
      if (b === a || b.state === 'dead' || !this.canDamage(a, b)) continue;
      const d = dist(a.x, a.y, b.x, b.y); if (d > 44) continue;
      if (Math.abs(angDiff(a.aim, Math.atan2(b.y - a.y, b.x - a.x))) > 0.95 && d > 14) continue;
      this.applyDamage(b, bd * a.dmgMult(), a, { region: 'torso', weapon: sd.id, melee: true });
      b.push = { vx: ca * bp, vy: sa * bp, t: 0.3 }; this.cancelAction(b); hit = true;
    }
    if (!hit) for (const dr of this.drones) if (!dr.dead && dr.team !== a.teamId && dist(a.x + ca * 22, a.y + sa * 22, dr.x, dr.y) < 26) this.damageDrone(dr, bd, a);
  },
  /* ---------------- Taurus: investidas ---------------- */
  startCharge(a, ult) {
    a.charge = { t: 0, max: ult ? 7 : 3.4, ult, hit: new Set(), walls: ult ? 1 : 0, still: 0 };
    a.abilities.special.holster && a.abilities.special.holster(true);
    a.addShield(ult ? 100 : 30, ult ? 7 : 3.4); a.shields[a.shields.length - 1].charge = true;
    a.weapon.reloadT = 0; a.action = null; a.vault = null;
    this.emit({ type: 'chargeStart', a, ult }); this.noise(a.x, a.y, 600, a);
  },
  endCharge(a) {
    const c = a.charge; if (!c) return; a.charge = null; a.running = false;
    a.shields = a.shields.filter(s => !s.charge);
    if (!c.ult) a.abilities.special.cd = 7;
    this.emit({ type: 'chargeEnd', a });
  },
  updateCharge(a, cmd, dt) {
    const c = a.charge; c.t += dt;
    if (c.t >= c.max || a.state !== 'alive' || a.rootT > 0 || a.stunT > 0 || a.knockT > 0 || this.phase === 'ended') { this.endCharge(a); return; }
    const sp = CONFIG.BASE_SPEED * a.speedMult * (c.ult ? 2.7 : 2.5);
    const x0 = a.x, y0 = a.y; a.moveBy(Math.cos(a.aim) * sp * dt, Math.sin(a.aim) * sp * dt);
    const moved = dist(x0, y0, a.x, a.y); a.moveSpeed = moved / dt; a.running = true;
    if (moved < sp * dt * 0.25) { c.still += dt; if (c.still > 0.25) { this.endCharge(a); this.emit({ type: 'impact', x: a.x + Math.cos(a.aim) * 14, y: a.y + Math.sin(a.aim) * 14, z: 1, kind: 'solid' }); a.world.shakeAt = { x: a.x, y: a.y }; return; } } else c.still = 0;
    c.dust = (c.dust || 0) - dt; if (c.dust <= 0) { c.dust = 0.08; this.emit({ type: 'chargeDust', a }); }
    for (const b of this.agents) {
      if (b === a || b.state === 'dead' || c.hit.has(b.id) || !this.canDamage(a, b) || b.teamId === a.teamId) continue;
      if (dist(a.x, a.y, b.x, b.y) > CONFIG.RADIUS * 2 + 8) continue;
      c.hit.add(b.id); const ang = Math.atan2(b.y - a.y, b.x - a.x);
      this.applyDamage(b, (c.ult ? 70 : 40) * a.dmgMult(), a, { region: 'torso', weapon: c.ult ? 'bison' : 'meca', melee: true });
      b.push = { vx: Math.cos(ang) * 620, vy: Math.sin(ang) * 620, t: 0.3 };
      if (b.state === 'alive') { b.groundDir = dirFromAngle(b.aim); b.knockAim = b.aim; b.knockT = c.ult ? 3 : 1.6; b.vault = null; this.cancelAction(b); this.emit({ type: 'knocked', b, ram: true }); }
      this.emit({ type: 'ram', a, b, x: b.x, y: b.y });
    }
    for (const t of this.turrets) if (t.team !== a.teamId && dist(a.x, a.y, t.x, t.y) < 24) this.damageTurret(t, c.ult ? 400 : 150);
  },
  /** colisão durante a investida: destrói portas/objetos (e paredes no Bisão de Aço) */
  chargeSmash(a, tx, ty) {
    const m = this.map, need = m.smashHits(tx, ty); if (!need) return false;
    const o = m.objAt(tx, ty);
    if (o === OB.WALL || o === OB.GUARD) { if (a.charge.walls <= 0) return false; a.charge.walls--; }
    m.smash(tx, ty, this, true); return true;
  },
  /* ---------------- Hipersom: pulsos sônicos ---------------- */
  sonicPulse(a, big) {
    const R = big ? 290 : 190, cone = big ? 0.85 : 0.7, map = this.map;
    const ox = a.x + Math.cos(a.aim) * 12, oy = a.y + Math.sin(a.aim) * 12;
    this.emit({ type: 'hyperPulse', a, x: ox, y: oy, ang: a.aim, r: R, cone, big }); this.noise(a.x, a.y, CONFIG.NOISE.explode, a);
    for (const b of this.agents) {
      if (b === a || b.state === 'dead' || b.teamId === a.teamId) continue;
      const d = dist(ox, oy, b.x, b.y); if (d > R) continue;
      const ang = Math.atan2(b.y - oy, b.x - ox); if (Math.abs(angDiff(a.aim, ang)) > cone && d > 26) continue;
      if (!map.los3D(ox, oy, 1.2, b.x, b.y, 1.0, 'vision') && !big) continue;
      const dur = big ? 4 : 3.6;
      b.blurT = dur; b.blurMax = dur;
      if (big) { b.push = { vx: Math.cos(ang) * 900 * (1 - d / R * 0.4), vy: Math.sin(ang) * 900 * (1 - d / R * 0.4), t: 0.35 };
        if (b.state === 'alive') { b.groundDir = dirFromAngle(b.aim); b.knockAim = b.aim; b.knockT = 4; b.vault = null; this.cancelAction(b); } }
      else { b.stunT = Math.max(b.stunT || 0, 1.2); b.stunAim = b.aim; this.cancelAction(b); }
      this.emit({ type: 'hyperHit', b, t: dur });
    }
    if (big) { // derruba até 2 paredes à frente
      let walls = 2; const ca = Math.cos(a.aim), sa = Math.sin(a.aim);
      for (let dd = 14; dd < 430 && walls > 0; dd += 8) {
        for (const off of [0]) {
          const tx = map.tileOf(a.x + ca * dd), ty = map.tileOf(a.y + sa * dd);
          const o = map.objAt(tx, ty);
          if (map.smashHits(tx, ty)) { if (o === OB.WALL || o === OB.GUARD) walls--; map.smash(tx, ty, this, true); }
          else if (map.blocksMove(tx, ty) && OBJ_PROPS[o].h >= 1.5) { walls = 0; }
        }
      }
      this.damageMines(ox + ca * 60, oy + sa * 60, 90, true);
    }
  },
  /** Punho Demolidor: golpe corpo a corpo */
  punch(a, w) {
    if (w.def.shieldWeapon) return this.shieldBash(a);
    const map = this.map, ca = Math.cos(a.aim), sa = Math.sin(a.aim);
    this.emit({ type: 'punch', a, x: a.x + ca * 22, y: a.y + sa * 22 }); a.punchT = 0.25;
    this.noise(a.x, a.y, 500, a);
    // inimigo à frente: um golpe elimina
    let best = null, bd = 1e9;
    for (const b of this.agents) {
      if (b === a || b.state === 'dead' || !this.canDamage(a, b)) continue;
      const d = dist(a.x, a.y, b.x, b.y); if (d > 46) continue;
      if (Math.abs(angDiff(a.aim, Math.atan2(b.y - a.y, b.x - a.x))) > 0.9 && d > 16) continue;
      if (d < bd) { bd = d; best = b; }
    }
    if (best) { this.applyDamage(best, 999, a, { region: 'torso', weapon: 'gauntlet', melee: true }); this.emit({ type: 'blood', x: best.x, y: best.y, z: 1.1, ang: a.aim, region: 'torso' }); return; }
    // estrutura à frente (raio central e laterais, alcance de ~1,5 tile)
    const mt = map.tileOf(a.x), mty = map.tileOf(a.y); let blocked = null;
    for (const off of [0, -0.4, 0.4]) {
      const c2 = Math.cos(a.aim + off), s2 = Math.sin(a.aim + off);
      for (let d = 6; d <= 46; d += 4) {
        const tx = map.tileOf(a.x + c2 * d), ty = map.tileOf(a.y + s2 * d);
        if (tx === mt && ty === mty) continue;
        if (map.smashHits(tx, ty)) { map.smash(tx, ty, this); return; }
        if (map.blocksMove(tx, ty)) { if (!blocked) blocked = [tx, ty]; break; }
      }
    }
    if (blocked) { const c = map.center(...blocked); this.emit({ type: 'impact', x: c.x, y: c.y, z: 1, kind: 'solid' }); this.emit({ type: 'deny', a, msg: 'Este material não pode ser quebrado' }); }
    for (const al of this.alarms) if (dist(al.x, al.y, a.x + ca * 24, a.y + sa * 24) < 20) this.destroyAlarm(al);
  },
  /** Modo Colosso: destrói o que tocar */
  colossoSmash(a, tx, ty) {
    if (!this.map.smashHits(tx, ty)) return false;
    this.map.smash(tx, ty, this, true); a.colosso--;
    if (a.colosso <= 0) { a.colosso = 0; this.emit({ type: 'colossoEnd', a }); }
    return true;
  },
  /** Bote da Taipan: cobra robótica que segue o rastro do inimigo */
  spawnSnake(a) {
    let best = null, bd = 1e9;
    for (const f of this.footprints) {
      if (f.team === a.teamId || this.time - f.t > 22) continue;
      const b = this.agentById(f.id); if (!b || b.state === 'dead') continue;
      const d = dist(a.x, a.y, f.x, f.y); if (d < bd) { bd = d; best = f; }
    }
    let target, pts;
    if (best && bd < 1100) {
      target = this.agentById(best.id);
      pts = this.footprints.filter(f => f.id === best.id && f.t >= best.t).sort((p, q) => p.t - q.t).map(f => ({ x: f.x, y: f.y }));
      // caminho do Taipan até o início do rastro
      const head = this.map.findPath(this.map.tileOf(a.x), this.map.tileOf(a.y), this.map.tileOf(best.x), this.map.tileOf(best.y), 'atk') || [];
      pts = head.map(([x, y]) => this.map.center(x, y)).concat(pts);
    } else {
      const enemies = this.agents.filter(b => b.state !== 'dead' && b.teamId !== a.teamId);
      if (!enemies.length) return false;
      target = enemies.sort((p, q) => dist2(a.x, a.y, p.x, p.y) - dist2(a.x, a.y, q.x, q.y))[0];
      const path = this.map.findPath(this.map.tileOf(a.x), this.map.tileOf(a.y), this.map.tileOf(target.x), this.map.tileOf(target.y), 'atk') || [];
      pts = path.map(([x, y]) => this.map.center(x, y));
    }
    this.snakes.push({ owner: a, team: a.teamId, target, x: a.x, y: a.y, pts, pi: 0, life: 16, state: 'move', ang: a.aim, t: 0, repath: 0 });
    this.emit({ type: 'snake', a }); return true;
  },
  updateSnakes(dt) {
    for (const s of this.snakes) {
      s.t += dt; s.life -= dt;
      const tg = s.target;
      if (s.state === 'coil') { s.coil -= dt; if (tg) { s.x = tg.x; s.y = tg.y; } if (s.coil <= 0 || !tg || tg.state === 'dead') s.dead = true; continue; }
      if (s.life <= 0 || !tg || tg.state === 'dead') { s.dead = true; this.emit({ type: 'debris', x: s.x, y: s.y, color: '#c9b21a' }); continue; }
      let goal;
      if (s.pi < s.pts.length) { goal = s.pts[s.pi]; if (dist(s.x, s.y, goal.x, goal.y) < 10) { s.pi++; continue; } }
      else {
        goal = { x: tg.x, y: tg.y };
        s.repath -= dt;
        if (!this.map.walkable(s.x, s.y, tg.x, tg.y) && s.repath <= 0) {
          s.repath = 0.6; const path = this.map.findPath(this.map.tileOf(s.x), this.map.tileOf(s.y), this.map.tileOf(tg.x), this.map.tileOf(tg.y), 'atk');
          if (path && path.length > 1) { s.pts = path.slice(1).map(([x, y]) => this.map.center(x, y)); s.pi = 0; continue; }
        }
      }
      const d = dist(s.x, s.y, goal.x, goal.y) || 1, sp = 250 * dt;
      s.ang = Math.atan2(goal.y - s.y, goal.x - s.x);
      s.x += (goal.x - s.x) / d * Math.min(sp, d); s.y += (goal.y - s.y) / d * Math.min(sp, d);
      if (dist(s.x, s.y, tg.x, tg.y) < 16) {
        s.state = 'coil'; s.coil = 3; tg.snareT = 3; tg.hazeT = 3;
        this.applyDamage(tg, 15, s.owner, { region: 'torso', weapon: 'snake' });
        this.emit({ type: 'snakeBite', b: tg, x: tg.x, y: tg.y });
      }
    }
    this.snakes = this.snakes.filter(s => !s.dead);
  },
  launchDrone(a, kind) {
    const fal = kind === 'falcon';
    // nasce no centro do Piloto e avança só se houver espaço (evita nascer dentro da parede)
    let sx = a.x, sy = a.y; const fx = a.x + Math.cos(a.aim) * 14, fy = a.y + Math.sin(a.aim) * 14;
    if (!this.droneBlocked(this.map.tileOf(fx), this.map.tileOf(fy))) { sx = fx; sy = fy; }
    const d = { id: uid(), kind, owner: a, team: a.teamId, x: sx, y: sy, ang: a.aim, nades: kind === 'tactical' ? 6 : 0,
      hp: fal ? 250 : 600, max: fal ? 250 : 600, speed: CONFIG.BASE_SPEED * (fal ? 5 : 3), life: fal ? 12 : Infinity, buzz: 0, t: 0 };
    this.drones.push(d); this.emit({ type: 'droneStart', a, kind }); return d;
  },
  droneBlocked(tx, ty) {
    const m = this.map, o = m.objAt(tx, ty);
    if (o === OB.NONE) return false;
    if (o === OB.DOOR) return !m.st(tx, ty).open;
    if (o === OB.WINDOW) return m.st(tx, ty).intact;
    return OBJ_PROPS[o].h >= 1.5; // sobrevoa mesas, caixas e coberturas baixas
  },
  pilotDrone(a, d, cmd, mx, my, dt) {
    const m = this.map, r = 6;
    const dsp = d.speed * (d.chillT > 0 ? 0.75 : 1); // frio da Cápsula CRYO: -25%
    const vx = mx * dsp, vy = my * dsp;
    if (mx || my) d.ang = Math.atan2(my, mx);
    const blockedAt = (x, y) => { for (const [ox, oy] of [[-r, -r], [r, -r], [-r, r], [r, r]]) if (this.droneBlocked(m.tileOf(x + ox), m.tileOf(y + oy))) return true; return false; };
    const tryMove = (nx, ny) => {
      if (!blockedAt(nx, ny)) return true;
      // preso encostado em parede: permite sair desde que o centro não entre em tile bloqueado
      return blockedAt(d.x, d.y) && !this.droneBlocked(m.tileOf(nx), m.tileOf(ny));
    };
    const steps = Math.ceil(Math.max(Math.abs(vx), Math.abs(vy)) * dt / 6) || 1;
    for (let i = 0; i < steps; i++) { const nx = d.x + vx * dt / steps; if (tryMove(nx, d.y)) d.x = nx; const ny = d.y + vy * dt / steps; if (tryMove(d.x, ny)) d.y = ny; }
    const pressed = cmd.fire && !a.prevFire;
    if (d.kind === 'tactical') {
      const ab = a.abilities.special;
      if (pressed) {
        if (d.nades > 0) { d.nades--; this.projectiles.push({ kind: 'grenade', type: 'frag', x: d.x, y: d.y, vx: 0, vy: 0, air: 0.35, airMax: 0.35, fuse: 1.6, owner: a, z: 1.5 }); this.emit({ type: 'throw', a, item: 'frag' }); }
        else this.emit({ type: 'deny', a, msg: ab.uses > 0 ? 'Drone sem granadas · X manda o próximo drone' : 'Drone sem granadas' });
      }
    } else if (pressed || cmd.ultimate) this.explodeDrone(d);
  },
  damageDrone(d, amt, by) { if (d.dead) return; d.hp -= amt; if (d.hp <= 0) { d.hp = 0; if (d.kind === 'falcon') this.explodeDrone(d); else this.destroyDrone(d); } },
  retireDrone(d) { if (d.dead) return; d.dead = true; this.emit({ type: 'droneDown', d, retired: true }); },
  destroyDrone(d) { if (d.dead) return; d.dead = true; this.emit({ type: 'debris', x: d.x, y: d.y, color: '#2a8cff' }); this.emit({ type: 'droneDown', d }); },
  explodeDrone(d) {
    if (d.dead) return; d.dead = true;
    const R = 160, map = this.map;
    this.emit({ type: 'explosion', x: d.x, y: d.y }); this.noise(d.x, d.y, CONFIG.NOISE.explode, d.owner); if (d.kind === 'falcon') this.iceBlast(d.x, d.y, 90, 180);
    for (const b of this.agents) {
      if (b.state === 'dead') continue; const c = b.hitCenter(); const dd = dist(d.x, d.y, c.x, c.y); if (dd > R) continue;
      if (!map.los3D(d.x, d.y, 1.4, c.x, c.y, 1.0, 'vision') && dd > 24) continue;
      this.applyDamage(b, dd < R * 0.45 ? 100 : 100 * (1 - (dd - R * 0.45) / (R * 0.55)) + 20, d.owner, { region: 'torso', weapon: 'falcon', explosive: true, from: { x: d.x, y: d.y } });
    }
    const tx0 = map.tileOf(d.x), ty0 = map.tileOf(d.y);
    for (let ty = ty0 - 2; ty <= ty0 + 2; ty++) for (let tx = tx0 - 2; tx <= tx0 + 2; tx++) { if (!map.inside(tx, ty)) continue; const c = map.center(tx, ty); if (dist(c.x, c.y, d.x, d.y) < 70) map.damageTile(tx, ty, 220, this); }
    this.damageMines(d.x, d.y, 100, true);
  },
  updateDrones(dt) {
    for (const d of this.drones) {
      if (d.dead) continue; d.t += dt; d.life -= dt; d.buzz -= dt; d.chillT = Math.max(0, (d.chillT || 0) - dt);
      if (d.life <= 0) { this.explodeDrone(d); continue; }
      if (d.owner.state === 'dead' && d.kind === 'falcon') { this.explodeDrone(d); continue; }
      if (d.buzz <= 0) { d.buzz = 0.5; this.noise(d.x, d.y, 160, d.owner); }
    }
    this.drones = this.drones.filter(d => !d.dead);
  },
  fireDart(a, w) {
    const ab = a.abilities.ultimate;
    const superDart = a.superDart;
    // mirar em si mesmo = autoinjeção
    if (dist(a.cmd.aimX, a.cmd.aimY, a.x, a.y - 14) < 18 || dist(a.cmd.aimX, a.cmd.aimY, a.x, a.y) < 14) {
      this.applyHeal(a, a, superDart); this.emit({ type: 'dart', a, self: true }); return;
    }
    const m = a.muzzle();
    this.projectiles.push({ kind: 'dart', x: m.x, y: m.y, z: m.z, vx: Math.cos(a.aim) * 900, vy: Math.sin(a.aim) * 900, owner: a, life: 0.8, superDart });
    if (superDart) a.superDart = false;
    this.emit({ type: 'dart', a });
  },
  applyHeal(target, by, superDart) {
    if (target.state === 'dead') return;
    if (target.state === 'down') target.revive(target.maxHp); else target.hp = target.maxHp;
    target.burnT = 0;
    if (superDart) { target.addShield(target.maxHp, 10); if (by === target) by.superDart = false; }
    this.emit({ type: 'heal', a: target, by, superDart });
  },
  /* ---------------- INFERNO MK-1 ---------------- */
  flame(a, dt, special) {
    const def = WEAPONS.inferno, map = this.map; const m = a.muzzle();
    // alcance até obstáculo
    let reach = def.range; const dx = Math.cos(a.aim), dy = Math.sin(a.aim);
    const otx = map.tileOf(m.x), oty = map.tileOf(m.y);
    map.traverse(m.x, m.y, dx, dy, def.range, (tx, ty, t0) => {
      if (tx === otx && ty === oty) return false;
      const o = map.objAt(tx, ty);
      if (map.blocksMove(tx, ty) && OBJ_PROPS[o].h >= 1.2) { reach = t0; if (o === OB.DOOR || o === OB.BARRICADE) map.damageTile(tx, ty, 45 * dt, this); return true; }
      return false;
    });
    const mult = a.dmgMult();
    for (const b of this.agents) {
      if (b === a || b.state === 'dead' || !this.canDamage(a, b)) continue;
      const c = b.hitCenter(); const d = dist(m.x, m.y, c.x, c.y);
      if (d > reach + 10) continue;
      const ad = Math.abs(angDiff(a.aim, Math.atan2(c.y - m.y, c.x - m.x)));
      if (ad > def.cone + 8 / Math.max(d, 20)) continue;
      if (!map.los3D(m.x, m.y, 1.0, c.x, c.y, 1.0, 'vision')) continue;
      this.applyDamage(b, def.dps * dt * mult, a, { region: 'torso', weapon: 'inferno' });
      b.burnT = 2; b.burnBy = a;
    }
    a.flameAcc = (a.flameAcc || 0) + dt;
    if (a.flameAcc > 0.05) { a.flameAcc = 0; this.emit({ type: 'flame', a, x: m.x, y: m.y, z: m.z, ang: a.aim, reach, special }); this.noise(a.x, a.y, CONFIG.NOISE.flame, a); }
    if (special) {
      // fila contínua de fogo (somente Rastro Infernal): amostra todo o jato a cada 10 px
      a.trailAcc = (a.trailAcc || 0) + dt;
      if (a.trailAcc > 0.05) {
        a.trailAcc = 0;
        for (let k = 22; k <= reach + 1; k += 10) {
          const px = m.x + dx * Math.min(k, reach), py = m.y + dy * Math.min(k, reach);
          if (map.blocksMove(map.tileOf(px), map.tileOf(py)) && OBJ_PROPS[map.objAt(map.tileOf(px), map.tileOf(py))].h >= 1.2) break;
          if (this.fires.some(f => dist2(f.x, f.y, px, py) < 64)) continue;
          this.fires.push({ x: px, y: py, r: 12, t: 15, max: 15, team: a.teamId, owner: a, seed: Math.random() * 100 });
        }
      }
    }
  },
  /* ---------------- equipamentos (G) ---------------- */
  useEquipment(a) {
    const e = a.equip; if (e.count <= 0) { this.emit({ type: 'deny', a, msg: 'Sem equipamento' }); return; }
    const map = this.map;
    if (e.id === 'frag' || e.id === 'smoke' || e.id === 'flash') {
      this.throwItem(a, e.id, e.id === 'frag' ? 2.4 : e.id === 'flash' ? 1.7 : 1.5, 380);
      e.count--; this.emit({ type: 'throw', a, item: e.id });
      return;
    }
    if (e.id === 'alarm') {
      const x = a.x + Math.cos(a.aim) * 14, y = a.y + Math.sin(a.aim) * 14;
      if (map.blocksMove(map.tileOf(x), map.tileOf(y))) { this.emit({ type: 'deny', a, msg: 'Local inválido' }); return; }
      this.alarms.push({ id: uid(), x, y, team: a.teamId, owner: a, r: 150, hp: 15, cool: 0, ping: 0 });
      e.count--; this.emit({ type: 'place', a, item: 'alarm' }); return;
    }
    if (e.id === 'wire') {
      let dx = 0, dy = 0; if (Math.abs(Math.cos(a.aim)) > Math.abs(Math.sin(a.aim))) dx = Math.sign(Math.cos(a.aim)); else dy = Math.sign(Math.sin(a.aim));
      const c = map.center(map.tileOf(a.x) + dx, map.tileOf(a.y) + dy);
      if (map.blocksMove(map.tileOf(c.x), map.tileOf(c.y))) { this.emit({ type: 'deny', a, msg: 'Não é possível estender o arame aqui' }); return; }
      this.wires.push({ x: c.x, y: c.y, orient: dx ? 'v' : 'h', team: a.teamId, owner: a, hp: 120 });
      e.count--; this.emit({ type: 'place', a, item: 'wire' }); return;
    }
    if (e.id === 'shield') {
      const tx = map.tileOf(a.x), ty = map.tileOf(a.y);
      let dx = 0, dy = 0; if (Math.abs(Math.cos(a.aim)) > Math.abs(Math.sin(a.aim))) dx = Math.sign(Math.cos(a.aim)); else dy = Math.sign(Math.sin(a.aim));
      const sx = tx + dx, sy = ty + dy;
      const free = map.objAt(sx, sy) === OB.NONE && !map.arch.has(map.idx(sx, sy)) && !this.agents.some(b => b.alive && map.tileOf(b.x) === sx && map.tileOf(b.y) === sy);
      if (!free || (this.bomb.state === 'planted' && map.tileOf(this.bomb.x) === sx && map.tileOf(this.bomb.y) === sy)) { this.emit({ type: 'deny', a, msg: 'Não é possível fixar o escudo aqui' }); return; }
      map.placeShield(sx, sy, dx ? 'v' : 'h', a.teamId); e.count--; this.emit({ type: 'place', a, item: 'shield' });
    }
  },
  /** arremessa um objeto (granadas, minas, CALDEIRA-V) em direção ao ponto mirado */
  throwItem(a, type, fuse, maxD) {
    const d = clamp(dist(a.x, a.y, a.cmd.aimX, a.cmd.aimY), 40, maxD);
    const fl = 0.45 + d / 900, sp = d / fl * 0.92;
    this.projectiles.push({ kind: 'grenade', type, x: a.x + Math.cos(a.aim) * 10, y: a.y + Math.sin(a.aim) * 10, vx: Math.cos(a.aim) * sp, vy: Math.sin(a.aim) * sp,
      air: fl, airMax: fl, fuse, owner: a, z: 1.3, deploy: fuse > 50 });
  },
  /** Explosão Concentrada (VULCA): explode e pode abrir uma parede */
  orbExplode(p, hitTile) {
    const map = this.map, R = 115;
    this.emit({ type: 'explosion', x: p.x, y: p.y, orb: true }); this.noise(p.x, p.y, CONFIG.NOISE.explode, p.owner); this.iceBlast(p.x, p.y, 70, 320);
    for (const b of this.agents) {
      if (b.state === 'dead') continue; const c = b.hitCenter(); const d = dist(p.x, p.y, c.x, c.y); if (d > R) continue;
      if (!map.los3D(p.x, p.y, 0.8, c.x, c.y, 0.9, 'vision') && d > 20) continue;
      this.applyDamage(b, 15 + 95 * Math.pow(1 - d / R, 1.2), p.owner, { region: 'torso', weapon: 'vulca', explosive: true, from: { x: p.x, y: p.y } });
    }
    if (hitTile && map.smashHits(...hitTile)) map.smash(...hitTile, this, true);
    const tx0 = map.tileOf(p.x), ty0 = map.tileOf(p.y);
    for (let ty = ty0 - 2; ty <= ty0 + 2; ty++) for (let tx = tx0 - 2; tx <= tx0 + 2; tx++) {
      if (!map.inside(tx, ty)) continue; const c = map.center(tx, ty); const d = dist(c.x, c.y, p.x, p.y);
      const o = map.objAt(tx, ty);
      if (d < 60 && (o === OB.DOOR || o === OB.BARRICADE || o === OB.WINDOW || o === OB.SHIELD)) map.damageTile(tx, ty, 300, this);
    }
    this.damageMines(p.x, p.y, 100, true);
  },
  damageTurret(t, amt) { if (t.dead) return; t.hp -= amt; if (t.hp <= 0) { t.dead = true; this.emit({ type: 'explosion', x: t.x, y: t.y, orb: true }); this.emit({ type: 'turretDown', t }); } },
  /** torretas, arames e caixas do Enger */
  updateEnger(dt) {
    const map = this.map;
    for (const t0 of this.turrets) {
      const t = t0; if (t.dead) continue;
      t.flashT -= dt;
      if (t.jamT > 0) { t.jamT -= dt; continue; } // travada pela mina do Choker
      t.chillT = Math.max(0, (t.chillT || 0) - dt);
      const tdt = t.chillT > 0 ? dt * 0.75 : dt; // frio: -25% na velocidade total
      t.cool -= tdt;
      // alvo: inimigo visível mais próximo (sem atravessar paredes nem fumaça)
      let best = null, bd = 720;
      for (const b of this.agents) {
        if (b.state === 'dead' || b.teamId === t.team || b.eclipse) continue;
        const c = b.hitCenter(), d = dist(t.x, t.y, c.x, c.y); if (d > bd) continue;
        if (!map.los3D(t.x, t.y, 0.9, c.x, c.y, b.body.h * 0.6, 'vision') || this.smokeBlocks(t.x, t.y, c.x, c.y)) continue;
        bd = d; best = b;
      }
      if (best) {
        t.target = best; t.lostT = 0;
        if (t.state === 'off') { t.state = 'arming'; t.armT = 2; this.emit({ type: 'turretArm', t }); }
        const want = Math.atan2(best.y - t.y, best.x - t.x), dd = angDiff(t.aim, want); t.aim += clamp(dd, -7 * tdt, 7 * tdt);
      } else { t.lostT += dt; if (t.lostT > 3 && t.state !== 'off') { t.state = 'off'; t.target = null; } }
      if (t.state === 'arming') { t.armT -= tdt; if (t.armT <= 0) t.state = 'on'; }
      if (t.state === 'on' && best && Math.abs(angDiff(t.aim, Math.atan2(best.y - t.y, best.x - t.x))) < 0.15 && t.cool <= 0) {
        const def = WEAPONS.lmg; t.cool = 60 / def.rpm; t.flashT = 0.06;
        const c = best.hitCenter(), z0 = 0.95, slope = (best.body.h * 0.6 - z0) / Math.max(40, dist(t.x, t.y, c.x, c.y));
        const ang = t.aim + gauss() * 0.035; const ox = t.x + Math.cos(t.aim) * 14, oy = t.y + Math.sin(t.aim) * 14;
        const r = this.traceBullet(t.owner, ox, oy, z0, ang, slope, def.range, def.dmg, def);
        this.emit({ type: 'tracer', x0: ox, y0: oy, z0, x1: r.x, y1: r.y, z1: r.z, w: 'lmg', team: t.team });
        this.emit({ type: 'turretShot', t, x: ox, y: oy }); this.noise(t.x, t.y, CONFIG.NOISE.shot, t.owner);
      }
    }
    this.turrets = this.turrets.filter(t => !t.dead);
    for (const w of this.wires) {
      for (const b of this.agents) {
        if (b.state === 'dead' || b.teamId === w.team) continue;
        const hw = w.orient === 'h' ? 48 : 16, hh = w.orient === 'h' ? 16 : 48;
        if (Math.abs(b.x - w.x) > hw || Math.abs(b.y - w.y) > hh) continue;
        b.wireT = 0.15; this.applyDamage(b, 6 * dt, w.owner, { region: 'limb', weapon: 'wire' });
      }
    }
    this.wires = this.wires.filter(w => !w.dead);
    for (const bx of this.boxes) bx.openT = Math.max(0, bx.openT - dt);
  },
  resupply(a, box) {
    for (const k of ['primary', 'secondary']) { const w = a.weapons[k]; if (!w) continue; w.mag = w.def.mag; w.reserve = w.def.reserve; w.reloadT = 0; }
    a.equip.count = a.equip.max; box.used.add(a.id); box.openT = 1.2;
    this.emit({ type: 'resupplied', a });
  },
  sonicBlast(p) {
    const R = 210, map = this.map;
    this.emit({ type: 'sonicBlast', x: p.x, y: p.y }); this.noise(p.x, p.y, CONFIG.NOISE.explode, p.owner);
    for (const b of this.agents) {
      if (b.state === 'dead' || b.teamId === p.owner.teamId) continue;
      const d = dist(p.x, p.y, b.x, b.y); if (d > R || (!map.los3D(p.x, p.y, 1.0, b.x, b.y, 1.0, 'vision') && d > 40)) continue;
      const a = Math.atan2(b.y - p.y, b.x - p.x);
      b.push = { vx: Math.cos(a) * 520 * (1 - d / R * 0.5), vy: Math.sin(a) * 520 * (1 - d / R * 0.5), t: 0.3 };
      this.applyDamage(b, 20, p.owner, { region: 'torso', weapon: 'sonic' });
      if (b.state === 'alive') { b.groundDir = dirFromAngle(b.aim); b.knockAim = b.aim; b.knockT = 2.5; b.knockFixed = true; b.vault = null; this.cancelAction(b); this.emit({ type: 'knocked', b, sonic: true }); }
    }
    for (const tp of this.traps) if (tp.team !== p.owner.teamId && dist(tp.x, tp.y, p.x, p.y) < R * 0.5) { tp.dead = true; }
  },
  damageMines(x, y, r, explosive) {
    for (const m of this.mines) if (dist(m.x, m.y, x, y) < r && (!m.indestructible || (explosive && m.kind === 'paralyze'))) this.destroyMine(m);
    for (const tp of this.traps) if (explosive && dist(tp.x, tp.y, x, y) < r) { tp.hp -= 120 * (1 - dist(tp.x, tp.y, x, y) / r) + 20; if (tp.hp <= 0) { tp.dead = true; this.emit({ type: 'debris', x: tp.x, y: tp.y, color: '#6a5a8a' }); } }
    for (const em of this.emitters) if (explosive && dist(em.x, em.y, x, y) < r * 1.2) em.hp -= 140 * (1 - dist(em.x, em.y, x, y) / (r * 1.2)) + 30;
    for (const w of this.wires) if (explosive && dist(w.x, w.y, x, y) < r * 0.9) { w.dead = true; this.emit({ type: 'debris', x: w.x, y: w.y, color: '#9a9ea6' }); }
    for (const t of this.turrets) if (explosive && dist(t.x, t.y, x, y) < r * 1.2) this.damageTurret(t, 140 * (1 - dist(t.x, t.y, x, y) / (r * 1.2)) + 30);
    for (const al of this.alarms) if (dist(al.x, al.y, x, y) < r) this.destroyAlarm(al);
  },
  destroyMine(m) { if (m.dead) return; m.dead = true; this.emit({ type: 'debris', x: m.x, y: m.y, color: '#ff8a1c' }); this.emit({ type: 'mineDown', x: m.x, y: m.y }); },
  /** campos: minas de choque, Trovão Paralisador e CALDEIRA-V */
  /* ---------------- Glazor: frio, congelamento, CRYO-X e gelo ---------------- */
  freeze(b, t) {
    if (b.state !== 'alive') return;
    if (!(b.freezeT > 0)) { b.freezeAim = b.aim; b.running = false; b.vault = null; this.cancelAction(b); this.emit({ type: 'frozen', b, t }); }
    b.freezeT = Math.max(b.freezeT || 0, t);
  },
  /** jato do CRYO-X: congela quem está no jato (até 1 s) e cobre estruturas com gelo */
  cryoJet(a, dt) {
    const def = WEAPONS.cryox, map = this.map, m = a.muzzle();
    const dx = Math.cos(a.aim), dy = Math.sin(a.aim), otx = map.tileOf(m.x), oty = map.tileOf(m.y), T = map.T;
    let reach = def.range, hit = null;
    map.traverse(m.x, m.y, dx, dy, def.range, (tx, ty, t0) => {
      if (tx === otx && ty === oty) return false;
      if (map.iced(tx, ty)) { reach = t0; hit = [tx, ty]; return true; }
      const o = map.objAt(tx, ty), solid = map.blocksMove(tx, ty);
      if (map.canIce(tx, ty)) {
        if (solid) { reach = t0; hit = [tx, ty]; return true; }
        // vão aberto (parede quebrada, porta aberta/quebrada, arco): ergue parede de gelo se ninguém estiver nele
        const c = map.center(tx, ty);
        const occ = this.agents.some(q => q.state !== 'dead' && Math.abs(q.x - c.x) < T / 2 + CONFIG.RADIUS && Math.abs(q.y - c.y) < T / 2 + CONFIG.RADIUS);
        if (!occ && t0 > 14) { reach = t0; hit = [tx, ty]; return true; }
        return false;
      }
      if (solid && OBJ_PROPS[o].h >= 1.2) { reach = t0; return true; }
      return false;
    });
    if (hit) map.addIce(hit[0], hit[1], 350 * dt, this);
    for (const b of this.agents) {
      if (b === a || b.state === 'dead' || !this.canDamage(a, b) || (b.teamId === a.teamId && !CONFIG.FRIENDLY_FIRE)) continue;
      const c = b.hitCenter(), d = dist(m.x, m.y, c.x, c.y); if (d > reach + 10) continue;
      if (Math.abs(angDiff(a.aim, Math.atan2(c.y - m.y, c.x - m.x))) > def.cone + 8 / Math.max(d, 20)) continue;
      if (!map.los3D(m.x, m.y, 1.0, c.x, c.y, 1.0, 'vision')) continue;
      b.chillT = Math.max(b.chillT || 0, 0.3); this.freeze(b, def.freeze);
    }
    const inJet = (o) => { const d = dist(m.x, m.y, o.x, o.y); return d <= reach + 10 && Math.abs(angDiff(a.aim, Math.atan2(o.y - m.y, o.x - m.x))) < def.cone + 14 / Math.max(d, 20); };
    for (const t of this.turrets) if (t.team !== a.teamId && inJet(t)) t.chillT = 0.3;
    for (const d of this.drones) if (d.team !== a.teamId && inJet(d)) d.chillT = 0.3;
    a.flameAcc = (a.flameAcc || 0) + dt;
    if (a.flameAcc > 0.05) { a.flameAcc = 0; this.emit({ type: 'cryoJet', a, x: m.x, y: m.y, z: m.z, ang: a.aim, reach }); this.noise(a.x, a.y, CONFIG.NOISE.flame, a); }
  },
  /** explosões danificam o gelo próximo */
  iceBlast(x, y, R, dmg) {
    const map = this.map, T = map.T;
    for (let ty = map.tileOf(y - R); ty <= map.tileOf(y + R); ty++) for (let tx = map.tileOf(x - R); tx <= map.tileOf(x + R); tx++) {
      if (!map.iced(tx, ty)) continue; const c = map.center(tx, ty), d = dist(c.x, c.y, x, y); if (d > R + T * 0.5) continue;
      map.damageIce(tx, ty, dmg * (1 - Math.min(1, d / (R + T * 0.5))) + dmg * 0.25, this);
    }
  },
  /** Choker: o campo das minas trava equipamentos elétricos inimigos no chão */
  jamDevices(m) {
    const map = this.map, R2 = m.r * m.r;
    const near = o => !o.dead && o.team !== m.team && dist2(o.x, o.y, m.x, m.y) < R2 && map.los3D(m.x, m.y, 0.4, o.x, o.y, 0.5, 'vision');
    const jam = o => { if (!(o.jamT > 0)) this.emit({ type: 'jammed', x: o.x, y: o.y }); o.jamT = 0.3; };
    for (const t of this.turrets) if (near(t)) jam(t);
    for (const e of this.emitters) if (near(e)) jam(e);
    for (const tp of this.traps) if (near(tp)) jam(tp);
    for (const al of this.alarms) if (near(al)) jam(al);
    for (const c of this.cryos) if (near(c)) jam(c);
    for (const inc of this.incinerators) if (near(inc)) jam(inc);
    for (const j of this.pjets) if (j.ground && near(j)) jam(j);
  },
  updateCryos(dt) {
    const map = this.map;
    for (const c of this.cryos) {
      c.t += dt; c.life -= dt;
      if (c.life <= 0) { c.dead = true; this.emit({ type: 'cryoEnd', x: c.x, y: c.y }); continue; }
      if (c.jamT > 0) { c.jamT -= dt; continue; }
      for (const b of this.agents) {
        if (b.state !== 'alive' || b.teamId === c.team) continue;
        const d = dist(b.x, b.y, c.x, c.y);
        if (d > c.r || !map.los3D(c.x, c.y, 0.6, b.x, b.y, 0.8, 'vision')) { c.expo.delete(b.id); continue; }
        b.chillT = Math.max(b.chillT || 0, 0.2);
        if (d < c.core && !(b.freezeT > 0)) {
          const e = (c.expo.get(b.id) || 0) + dt;
          if (e >= CRYO.FREEZE_AFTER) { c.expo.set(b.id, 0); this.freeze(b, CRYO.FREEZE_T); } else c.expo.set(b.id, e);
        } else if (d >= c.core) c.expo.delete(b.id);
      }
      for (const t of this.turrets) if (t.team !== c.team && dist2(t.x, t.y, c.x, c.y) < c.r * c.r) t.chillT = 0.2;
      for (const d of this.drones) if (d.team !== c.team && dist2(d.x, d.y, c.x, c.y) < c.r * c.r) d.chillT = 0.2;
    }
    this.cryos = this.cryos.filter(c => !c.dead);
  },
  updateFieldsEx(dt) {
    const map = this.map;
    this.updateCryos(dt);
    for (const m of this.mines) {
      m.t += dt;
      if (m.kind === 'shock') {
        m.waveT -= dt;
        const wave = m.waveT <= 0; if (wave) { m.waveT = 2; this.emit({ type: 'shockWave', x: m.x, y: m.y, r: m.r, team: m.team }); }
        this.jamDevices(m);
        for (const b of this.agents) {
          if (b.state === 'dead' || b.teamId === m.team) continue;
          if (dist2(b.x, b.y, m.x, m.y) > m.r * m.r || !map.los3D(m.x, m.y, 0.4, b.x, b.y, 0.6, 'vision')) continue;
          b.shockSlowT = 0.15;
          if (wave) { b.stunT = 1; b.stunAim = b.aim; this.cancelAction(b); this.applyDamage(b, 3, m.owner, { region: 'torso', weapon: 'trovochok' }); }
        }
      } else if (m.kind === 'paralyze') {
        m.life -= dt; if (m.life <= 0) { m.dead = true; this.emit({ type: 'mineDown', x: m.x, y: m.y }); continue; }
        this.jamDevices(m);
        for (const b of this.agents) {
          if (b.state !== 'alive' || b.teamId === m.team) continue;
          if (dist2(b.x, b.y, m.x, m.y) > m.r * m.r) continue;
          if (!(b.knockT > 0)) { b.groundDir = dirFromAngle(b.aim); b.knockAim = b.aim; b.running = false; b.vault = null; this.cancelAction(b); this.emit({ type: 'knocked', b }); }
          b.knockT = 4;
        }
      }
    }
    this.mines = this.mines.filter(m => !m.dead);
    for (const h of this.heats) {
      h.life -= dt;
      for (const b of this.agents) {
        if (b.state === 'dead' || b.teamId === h.team) continue;
        if (dist2(b.x, b.y, h.x, h.y) > h.r * h.r) continue;
        this.applyDamage(b, 8 * dt, h.owner, { region: 'torso', weapon: 'caldeira' }); b.heatHazeT = Math.max(b.heatHazeT || 0, 0.8);
      }
      if (h.life <= 0) {
        h.dead = true; this.emit({ type: 'explosion', x: h.x, y: h.y }); this.noise(h.x, h.y, CONFIG.NOISE.explode, h.owner); this.iceBlast(h.x, h.y, 90, 200);
        for (const b of this.agents) { if (b.state === 'dead') continue; const d = dist(b.x, b.y, h.x, h.y); if (d < 130 && map.los3D(h.x, h.y, 0.5, b.x, b.y, 0.9, 'vision')) this.applyDamage(b, 20 + 40 * (1 - d / 130), h.owner, { region: 'torso', weapon: 'caldeira', explosive: true, from: { x: h.x, y: h.y } }); }
        this.damageMines(h.x, h.y, 130, true);
        this.smokes.push({ x: h.x, y: h.y, r: 20, rMax: 125, t: 7, max: 7, black: true, team: h.team });
      }
    }
    this.heats = this.heats.filter(h => !h.dead);
    for (const s of this.smokes) if (s.toxic) for (const b of this.agents) {
      if (b.state === 'dead' || b === s.owner || !this.canDamage(s.owner, b) || b.teamId === s.team && !CONFIG.FRIENDLY_FIRE) continue;
      if (dist2(b.x, b.y, s.x, s.y) < (s.r * 0.85) ** 2) { b.toxHazeT = 1.2; this.applyDamage(b, 15 * dt, s.owner, { region: 'torso', weapon: 'toxg3' }); }
    }
    // emissor TOXIC-Z: jato direcional
    for (const e of this.emitters) {
      e.t += dt; e.life -= dt; if (e.life <= 0 || e.hp <= 0) { e.dead = true; this.emit({ type: 'debris', x: e.x, y: e.y, color: '#7cff1a' }); continue; }
      if (e.jamT > 0) { e.jamT -= dt; e.len = Math.max(0, e.len - dt * 900); continue; }
      e.len = Math.min(330, e.t * 220, map.rayVision(e.x, e.y, e.ang, 330));
      const ca = Math.cos(e.ang), sa = Math.sin(e.ang);
      for (const b of this.agents) {
        if (b.state === 'dead' || b === e.owner || !this.canDamage(e.owner, b) || b.teamId === e.team && !CONFIG.FRIENDLY_FIRE) continue;
        const rx = b.x - e.x, ry = b.y - e.y, along = rx * ca + ry * sa, side = Math.abs(-rx * sa + ry * ca);
        if (along < 0 || along > e.len || side > 18 + along * 0.22) continue;
        b.toxHazeT = 1.2; this.applyDamage(b, 20 * dt, e.owner, { region: 'torso', weapon: 'toxicz' });
      }
    }
    this.emitters = this.emitters.filter(e => !e.dead);
    // jatos de fogo roxo (Flawer)
    for (const j of this.pjets) {
      j.life -= dt; if (j.life <= 0) { j.dead = true; continue; }
      if (j.jamT > 0 || (j.src && j.src.jamT > 0)) { j.jamT = Math.max(0, (j.jamT || 0) - dt); j.len = Math.max(0, j.len - dt * 1400); continue; }
      j.len = Math.min(j.maxLen, j.len + dt * 700, map.rayVision(j.x, j.y, j.ang, j.maxLen));
      const ca = Math.cos(j.ang), sa = Math.sin(j.ang);
      for (const b of this.agents) {
        if (b.state === 'dead' || !this.canDamage(j.owner, b) || (b.teamId === j.team && !CONFIG.FRIENDLY_FIRE)) continue;
        const rx = b.x - j.x, ry = b.y - j.y, along = rx * ca + ry * sa, side = Math.abs(-rx * sa + ry * ca);
        if (along < -6 || along > j.len + 4 || side > 15) continue;
        this.applyDamage(b, 130 * dt, j.owner, { region: 'torso', weapon: 'flower' }); b.burnT = Math.max(b.burnT, 0.6); b.burnBy = j.owner;
      }
    }
    this.pjets = this.pjets.filter(j => !j.dead);
    for (const inc of this.incinerators) { inc.life -= dt; if (inc.jamT > 0) inc.jamT -= dt; }
    this.incinerators = this.incinerators.filter(i => i.life > 0);
    // Traps Sônicas
    for (const tp of this.traps) {
      tp.t += dt; let near = false;
      if (tp.jamT > 0) { tp.jamT -= dt; tp.open = false; continue; }
      for (const b of this.agents) {
        if (b.state === 'dead' || b.teamId === tp.team) continue;
        const d = dist(b.x, b.y, tp.x, tp.y);
        if (!b.eclipse && d < (tp.open ? 150 : 110) && map.los3D(tp.x, tp.y, 0.3, b.x, b.y, 1.0, 'vision')) {
          near = true;
          if (tp.open) { if (!(b.sonicT > 0)) this.emit({ type: 'sonicHit', b }); b.sonicT = 1.0; }
        }
      }
      if (near) { if (!tp.open) { tp.open = true; this.emit({ type: 'trapOpen', tp }); } tp.idle = 0; }
      else if (tp.open) { tp.idle += dt; if (tp.idle > 3) tp.open = false; }
      if (tp.open) { tp.wave -= dt; if (tp.wave <= 0) { tp.wave = 0.6; this.emit({ type: 'sonicWave', x: tp.x, y: tp.y, team: tp.team }); } }
    }
    this.traps = this.traps.filter(t => !t.dead);
    for (const s of this.smokes) if (s.black) for (const b of this.agents) {
      if (b.state === 'dead' || b.teamId === s.team) continue;
      if (dist2(b.x, b.y, s.x, s.y) < (s.r * 0.85) ** 2) b.blackHazeT = 3;
    }
  },
  updateProjectiles(dt) {
    const map = this.map;
    for (const p of this.projectiles) {
      if (p.kind === 'flw') {
        const steps = 6; p.life -= dt; let landed = false;
        const wallish = (tx, ty) => { const o = map.objAt(tx, ty); if (o === OB.NONE) return false; if (o === OB.DOOR) return !map.st(tx, ty).open; if (o === OB.WINDOW) return map.st(tx, ty).intact; return OBJ_PROPS[o].h >= 1.5; };
        for (let s2 = 0; s2 < steps && !p.dead; s2++) {
          const nx = p.x + p.vx * dt / steps, ny = p.y + p.vy * dt / steps;
          if (wallish(map.tileOf(nx), map.tileOf(ny))) {
            // atravessa a parede e surge do outro lado
            const ca = Math.cos(p.ang), sa = Math.sin(p.ang); let ex = null;
            for (let d = 2; d <= 3.2 * map.T; d += 2) { const qx = nx + ca * d, qy = ny + sa * d; if (!map.inside(map.tileOf(qx), map.tileOf(qy))) break; if (!wallish(map.tileOf(qx), map.tileOf(qy))) { ex = { x: qx, y: qy }; break; } }
            p.dead = true; this.emit({ type: 'impact', x: nx, y: ny, z: 1.3, kind: 'solid' });
            if (ex) { this.pjets.push({ x: ex.x, y: ex.y, ang: p.ang, maxLen: 200, len: 0, life: 16, max: 16, team: p.owner.teamId, owner: p.owner, wall: { x: nx, y: ny } }); this.emit({ type: 'pjet', x: ex.x, y: ex.y }); }
            break;
          }
          p.x = nx; p.y = ny;
        }
        if (!p.dead && p.life <= 0) { p.dead = true; this.pjets.push({ x: p.x, y: p.y, ang: p.ang, maxLen: 200, len: 0, life: 16, max: 16, team: p.owner.teamId, owner: p.owner, ground: true }); this.emit({ type: 'pjet', x: p.x, y: p.y }); }
        continue;
      }
      if (p.kind === 'sonic') {
        const steps = 5; p.life -= dt; p.spin += dt * 12;
        for (let s2 = 0; s2 < steps && !p.dead; s2++) {
          p.x += p.vx * dt / steps; p.y += p.vy * dt / steps;
          const tx = map.tileOf(p.x), ty = map.tileOf(p.y); const k = map.zBlock(tx, ty, p.z, p.z, 'bullet');
          if (k && k !== 'glass') { p.x -= p.vx * dt / steps; p.y -= p.vy * dt / steps; p.dead = true; break; }
          for (const b of this.agents) { if (b === p.owner || b.state === 'dead' || b.teamId === p.owner.teamId) continue; const c = b.hitCenter(); if (dist2(c.x, c.y, p.x, p.y) < (CONFIG.RADIUS + 6) ** 2) { p.dead = true; break; } }
        }
        if (p.life <= 0) p.dead = true;
        if (p.dead) this.sonicBlast(p);
        continue;
      }
      if (p.kind === 'orb') {
        const steps = 6; p.life -= dt;
        for (let s2 = 0; s2 < steps && !p.dead; s2++) {
          p.x += p.vx * dt / steps; p.y += p.vy * dt / steps;
          const tx = map.tileOf(p.x), ty = map.tileOf(p.y); const k = map.zBlock(tx, ty, p.z, p.z, 'bullet');
          if (k) { p.dead = true; p.x -= p.vx * dt / steps * 0.5; p.y -= p.vy * dt / steps * 0.5; this.orbExplode(p, [tx, ty]); break; }
          for (const b of this.agents) {
            if (b === p.owner || b.state === 'dead' || !this.canDamage(p.owner, b) || b.teamId === p.owner.teamId) continue;
            const c = b.hitCenter(); if (dist2(c.x, c.y, p.x, p.y) > (CONFIG.RADIUS + 6) ** 2) continue;
            p.dead = true; this.orbExplode(p, null); break;
          }
          if (!p.dead) for (const m of this.mines) if (!m.indestructible && m.team !== p.owner.teamId && dist2(m.x, m.y, p.x, p.y) < 200) { p.dead = true; this.orbExplode(p, null); break; }
        }
        if (p.life <= 0 && !p.dead) { p.dead = true; this.orbExplode(p, null); }
        continue;
      }
      if (p.kind === 'bola') {
        p.spin += dt * 22;
        const steps = 6;
        for (let s2 = 0; s2 < steps && !p.dead; s2++) {
          p.x += p.vx * dt / steps; p.y += p.vy * dt / steps;
          const tx = map.tileOf(p.x), ty = map.tileOf(p.y); const k = map.zBlock(tx, ty, p.z, p.z, 'bullet');
          if (k && k !== 'glass') { p.dead = true; this.emit({ type: 'bolaDrop', x: p.x, y: p.y }); break; }
          for (const b of this.agents) {
            if (b === p.owner || b.state === 'dead' || b.teamId === p.owner.teamId) continue;
            const c = b.hitCenter(); if (dist2(c.x, c.y, p.x, p.y) > (CONFIG.RADIUS + 18) ** 2) continue;
            p.dead = true; b.rootT = 6; b.rootAim = b.aim; b.running = false; b.vault = null; this.cancelAction(b);
            this.emit({ type: 'rooted', b, by: p.owner }); this.applyDamage(b, 5, p.owner, { region: 'limb', weapon: 'catagado' });
            break;
          }
        }
        p.life -= dt; if (p.life <= 0 && !p.dead) { p.dead = true; this.emit({ type: 'bolaDrop', x: p.x, y: p.y }); }
        continue;
      }
      if (p.kind === 'dart') {
        const steps = 3;
        for (let s = 0; s < steps && !p.dead; s++) {
          p.x += p.vx * dt / steps; p.y += p.vy * dt / steps;
          const tx = map.tileOf(p.x), ty = map.tileOf(p.y);
          if (map.zBlock(tx, ty, p.z, p.z, 'bullet') && map.zBlock(tx, ty, p.z, p.z, 'bullet') !== 'glass') { p.dead = true; this.emit({ type: 'impact', x: p.x, y: p.y, z: p.z, kind: 'dart' }); break; }
          for (const b of this.agents) {
            if (b === p.owner || b.state === 'dead') continue;
            const c = b.hitCenter(); if (dist2(c.x, c.y, p.x, p.y) > (CONFIG.RADIUS + 4) ** 2) continue;
            p.dead = true;
            if (b.teamId === p.owner.teamId) this.applyHeal(b, p.owner, p.superDart);
            else this.emit({ type: 'impact', x: p.x, y: p.y, z: p.z, kind: 'dart' });
            break;
          }
        }
        p.life -= dt; if (p.life <= 0) p.dead = true;
        continue;
      }
      // granadas
      p.fuse -= dt;
      const airborne = p.air > 0; p.air -= dt;
      const nx = p.x + p.vx * dt, ny = p.y + p.vy * dt;
      const blocks = (tx, ty) => {
        if (!map.blocksMove(tx, ty)) return false;
        const o = map.objAt(tx, ty);
        if (o === OB.WINDOW && map.st(tx, ty).intact && airborne) { map.damageTile(tx, ty, 1, this); return false; }
        if (o === OB.WINDOW && !map.st(tx, ty).intact && airborne) return false;
        if (airborne && OBJ_PROPS[o].h < 1.3) return false;
        return true;
      };
      if (blocks(map.tileOf(nx), map.tileOf(p.y))) { p.vx *= -0.45; p.vy *= 0.7; } else p.x = nx;
      if (blocks(map.tileOf(p.x), map.tileOf(ny))) { p.vy *= -0.45; p.vx *= 0.7; } else p.y = ny;
      if (p.air <= 0) { const f = Math.pow(0.02, dt); p.vx *= f; p.vy *= f; if (airborne) this.emit({ type: 'bounce', x: p.x, y: p.y }); }
      const k = clamp(1 - p.air / p.airMax, 0, 1); p.z = p.air > 0 ? 1.3 + Math.sin(k * Math.PI) * 1.2 - k * 1.2 : 0.08;
      if (p.deploy) { if (p.air <= -0.15 && Math.hypot(p.vx, p.vy) < 30) { p.dead = true; this.deployItem(p); } }
      else if (p.fuse <= 0) { p.dead = true; this.detonate(p); }
      else if (p.type === 'smoke' && p.air <= -0.3 && Math.hypot(p.vx, p.vy) < 20) { p.dead = true; this.detonate(p); }
    }
    this.projectiles = this.projectiles.filter(p => !p.dead);
  },
  deployItem(p) {
    if (p.type === 'shockmine') this.mines.push({ kind: 'shock', x: p.x, y: p.y, team: p.owner.teamId, owner: p.owner, hp: 160, r: 115, waveT: 0.5, t: 0 });
    else if (p.type === 'bigmine') this.mines.push({ kind: 'paralyze', x: p.x, y: p.y, team: p.owner.teamId, owner: p.owner, r: 150, life: 12, t: 0, indestructible: true });
    else if (p.type === 'cryo') this.cryos.push({ x: p.x, y: p.y, team: p.owner.teamId, owner: p.owner, r: CRYO.R, core: CRYO.CORE, life: CRYO.LIFE, max: CRYO.LIFE, t: 0, expo: new Map() });
    else if (p.type === 'caldeira') this.heats.push({ x: p.x, y: p.y, team: p.owner.teamId, owner: p.owner, r: 165, life: 20, max: 20 });
    this.emit({ type: 'deployed', item: p.type, x: p.x, y: p.y, a: p.owner });
  },
  detonate(g) {
    const map = this.map;
    if (g.type === 'toxg3') { this.smokes.push({ x: g.x, y: g.y, r: 12, rMax: 112, t: 14, max: 14, toxic: true, team: g.owner.teamId, owner: g.owner }); this.emit({ type: 'smoke', x: g.x, y: g.y }); this.noise(g.x, g.y, 300, g.owner); return; }
    if (g.type === 'smoke') { this.smokes.push({ x: g.x, y: g.y, r: 10, rMax: 96, t: 12, max: 12 }); this.emit({ type: 'smoke', x: g.x, y: g.y }); this.noise(g.x, g.y, 300, g.owner); return; }
    if (g.type === 'flash') {
      this.emit({ type: 'flashbang', x: g.x, y: g.y });
      for (const b of this.agents) {
        if (!b.alive) continue; const e = b.eye(); const d = dist(g.x, g.y, e.x, e.y); if (d > 320) continue;
        if (!map.los3D(g.x, g.y, 0.4, e.x, e.y, e.z, 'vision') && d > 50) continue;
        const facing = Math.abs(angDiff(b.aim, Math.atan2(g.y - e.y, g.x - e.x))) < 1.2 ? 1 : 0.55;
        const k = (1 - d / 320) * facing; const t = 0.6 + 3.8 * k;
        if (t > b.blindT) { b.blindT = t; b.blindMax = t; }
        this.emit({ type: 'blinded', b, t });
      }
      this.noise(g.x, g.y, CONFIG.NOISE.explode, g.owner); return;
    }
    // fragmentação
    this.emit({ type: 'explosion', x: g.x, y: g.y }); this.iceBlast(g.x, g.y, 90, 220);
    this.noise(g.x, g.y, CONFIG.NOISE.explode, g.owner);
    const R = 190;
    for (const b of this.agents) {
      if (b.state === 'dead') continue; const c = b.hitCenter(); const d = dist(g.x, g.y, c.x, c.y); if (d > R) continue;
      if (!map.los3D(g.x, g.y, 0.3, c.x, c.y, 0.8, 'vision')) continue;
      const amt = 10 + 125 * Math.pow(1 - d / R, 1.3);
      this.applyDamage(b, amt * (g.owner ? g.owner.dmgMult() : 1), g.owner, { region: 'torso', weapon: 'frag', explosive: true, from: { x: g.x, y: g.y } });
    }
    const tx0 = map.tileOf(g.x), ty0 = map.tileOf(g.y);
    for (let ty = ty0 - 3; ty <= ty0 + 3; ty++) for (let tx = tx0 - 3; tx <= tx0 + 3; tx++) {
      if (!map.inside(tx, ty)) continue; const c = map.center(tx, ty); const d = dist(c.x, c.y, g.x, g.y);
      if (d < 70) map.damageTile(tx, ty, 220, this); else if (d < 100 && map.objAt(tx, ty) === OB.WINDOW) map.damageTile(tx, ty, 1, this);
    }
    this.damageMines(g.x, g.y, 90, true);
  },
  destroyAlarm(al) { al.dead = true; this.emit({ type: 'debris', x: al.x, y: al.y, color: '#c33' }); },
};

/* ============================ 09 ABILITIES ============================
 * Habilidades especiais [X] e máximas [Z]. Funcionam igual em ataque e defesa.
 * Habilidade máxima: exige carga de 100% (tempo + dano + eliminações) e
 * respeita o número de usos por rodada definido no catálogo.
 * ==================================================================== */
const VIGILANTE_SPEED = 1.5 * 1.35; // +50% anterior aumentado em mais 35% (≈ +103%)
class Ability {
  constructor(a, id) { this.a = a; this.id = id; this.def = ABILITIES[id] || { name: '—', uses: 0 }; this.uses = this.def.uses || 0; this.active = 0; }
  get isUlt() { return this.def.type === 'ultimate'; }
  get name() { return this.def.name; }
  // habilidades máximas: disponíveis desde o início, limitadas apenas pelos usos por rodada
  ready() { return this.uses > 0; }
  consume() { this.uses--; }
  activate() {
    if (!this.ready() || (this.active > 0 && !this.toggle)) { this.a.world.emit({ type: 'deny', a: this.a, msg: this.active > 0 ? 'Habilidade já está ativa' : 'Sem usos restantes' }); return false; }
    if (this.use() === false) return false;
    this.a.world.emit({ type: 'ability', a: this.a, id: this.id, name: this.def.name, ult: this.isUlt });
    return true;
  }
  use() { return false; }
  update(dt) { if (this.active > 0) this.active = Math.max(0, this.active - dt); }
  holster() { }
  hud() { return { name: this.def.name, uses: this.uses, maxUses: this.def.uses || 0, active: this.active, dur: this.def.duration || 0 }; }
}
class NoAbility extends Ability { activate() { this.a.world.emit({ type: 'deny', a: this.a, msg: 'Operador sem habilidade' }); return false; } hud() { return { name: 'Nenhuma', none: true }; } }

const ABILITY_IMPL = {
  alffa_war: class extends Ability { use() { this.consume(); this.active = 6; this.a.buffs.push({ dmg: 1.2, glow: 1, t: 6, pierce: true }); } },
  total_war: class extends Ability { use() { this.consume(); this.active = 5; this.a.buffs.push({ dmg: 1.25, glow: 2, t: 5, pierce: true }); } },
  adrenaline: class extends Ability { use() { this.consume(); this.active = 6; this.a.buffs.push({ speed: VIGILANTE_SPEED, t: 6 }); this.a.addShield(50, 6); } },
  primordial_justice: class extends Ability {
    use() { this.consume(); this.active = 8; const a = this.a; a.addShield(65, 8);
      a.buffs.push({ speed: VIGILANTE_SPEED, t: 8 }); // mesma velocidade do Pico de Adrenalina
      a.world.auras.push({ owner: a, team: a.teamId, x: a.x, y: a.y, r: this.def.radius, t: 8, ally: 1.2, enemy: 0.8, active: true });
      a.world.noise(a.x, a.y, 700, a); }
  },
  medical_support: class extends Ability {
    constructor(a, id) { super(a, id); this.toggle = true; this.gun = new WeaponInstance('fenix'); }
    ready() { return true; }
    use() {
      const a = this.a;
      if (a.slot === 'fenix') { a.equipSlot('primary'); delete a.weapons.fenix; return false; }
      if (this.gun.mag <= 0) { a.world.emit({ type: 'deny', a, msg: 'FENIX-+ sem cargas' }); return false; }
      a.weapons.fenix = this.gun; a.equipSlot('fenix');
    }
    holster(force) { const a = this.a; if (a.slot === 'fenix') { if (force) a.slot = a.mainSlot(); else a.equipSlot('primary'); } delete a.weapons.fenix; }
    update(dt) { if (this.a.slot === 'fenix' && this.gun.mag <= 0 && this.gun.cooldown <= 0) this.holster(); }
    /** incapacitado: autoinjeção imediata da FENIX-+ (reanima com vida cheia) */
    downUse() {
      const a = this.a;
      if (this.gun.mag <= 0) { a.world.emit({ type: 'deny', a, msg: 'FENIX-+ sem cargas' }); return; }
      this.gun.mag--; a.world.emit({ type: 'dart', a, self: true }); a.world.applyHeal(a, a, a.superDart);
      a.world.emit({ type: 'ability', a, id: this.id, name: 'Autorreanimação', ult: false });
    }
    hud() { return { name: this.def.name, uses: this.gun.mag, maxUses: 5, active: this.a.slot === 'fenix' ? 1 : 0, toggle: true }; }
  },
  max_support: class extends Ability {
    use() {
      const a = this.a; this.consume(); a.superDart = true;
      const med = a.abilities.special; if (med.gun && med.gun.mag <= 0) med.gun.mag = 1;
      if (a.slot !== 'fenix' && med.gun) { a.weapons.fenix = med.gun; a.equipSlot('fenix'); }
    }
    hud() { const h = super.hud(); h.armed = !!this.a.superDart; return h; }
  },
  burning_fire: class extends Ability {
    constructor(a, id) { super(a, id); this.toggle = true; this.gun = new WeaponInstance('inferno'); }
    ready() { return true; }
    use() {
      const a = this.a;
      if (a.slot === 'inferno') { a.equipSlot('primary'); delete a.weapons.inferno; return false; }
      if (this.gun.fuel <= 0 && this.gun.drums <= 0 && this.gun.special <= 0) { a.world.emit({ type: 'deny', a, msg: 'INFERNO sem combustível' }); return false; }
      this.gun.trailMode = false; // X = apenas a rajada de fogo
      a.weapons.inferno = this.gun; a.equipSlot('inferno');
    }
    holster(force) { const a = this.a; if (a.slot === 'inferno') { this.gun.firing = false; if (force) a.slot = a.mainSlot(); else a.equipSlot('primary'); } delete a.weapons.inferno; }
    hud() { const g = this.gun; return { name: this.def.name, uses: g.drums + (g.fuel > 0 ? 1 : 0), maxUses: 4, fuel: g.fuel / 15, active: this.a.slot === 'inferno' && !g.trailMode ? 1 : 0, toggle: true }; }
  },
  infernal_trail: class extends Ability {
    // Z: modo Rastro Infernal com tambores laranja próprios; Z de novo alterna o modo enquanto houver tambores laranja
    ready() { return this.uses > 0 || this.a.abilities.special.gun.special > 0; }
    use() {
      const a = this.a, g = a.abilities.special.gun;
      if (g.special > 0) { g.trailMode = !(g.trailMode && a.slot === 'inferno'); }
      else { this.consume(); g.special = 2; g.specialFuel = 3; g.trailMode = true; }
      if (a.slot !== 'inferno') { a.weapons.inferno = g; a.equipSlot('inferno'); }
    }
    hud() { const h = super.hud(); const g = this.a.abilities.special.gun; h.armed = g.trailMode && g.special > 0; h.orange = g.special; if (g.special > 0) h.uses = Math.max(h.uses, 1); return h; }
  },
  motion_vision: class extends Ability {
    constructor(a, id) { super(a, id); this.toggle = true; this.energy = 1; this.on = false; }
    ready() { return this.on || this.energy > 0.15; }
    use() { this.on = !this.on; this.a.blockFire = this.on; if (!this.on) return false; }
    update(dt) {
      if (this.on) { this.energy -= dt / this.def.drain; if (this.energy <= 0 || this.a.state !== 'alive') { this.energy = Math.max(0, this.energy); this.on = false; this.a.blockFire = false; } }
      else this.energy = Math.min(1, this.energy + dt / this.def.recharge);
      this.active = this.on ? 1 : 0;
    }
    holster() { this.on = false; this.a.blockFire = false; }
    hud() { return { name: this.def.name, energy: this.energy, active: this.on ? 1 : 0, toggle: true }; }
  },
  rat_hunt: class extends Ability {
    use() { const a = this.a; this.consume(); this.active = 2; a.world.pulses.push({ owner: a, team: a.teamId, x: a.x, y: a.y, r: this.def.radius, t: 2, max: 2 }); }
  },
};
/** habilidade que saca uma arma especial (alternar com X) */
class GunAbility extends Ability {
  constructor(a, id, weaponId, slot) { super(a, id); this.toggle = true; this.slot = slot; this.gun = new WeaponInstance(weaponId); }
  ready() { return true; }
  use() {
    const a = this.a;
    if (a.slot === this.slot) { a.equipSlot('primary'); delete a.weapons[this.slot]; return false; }
    if (this.gun.mag <= 0) { a.world.emit({ type: 'deny', a, msg: `${this.gun.def.name} sem cargas` }); return false; }
    a.weapons[this.slot] = this.gun; a.equipSlot(this.slot);
  }
  holster(force) { const a = this.a; if (a.slot === this.slot) { if (force) a.slot = a.mainSlot(); else a.equipSlot('primary'); } delete a.weapons[this.slot]; }
  update() { if (this.a.slot === this.slot && this.gun.mag <= 0 && this.gun.cooldown <= 0) this.holster(); }
  hud() { return { name: this.def.name, uses: this.gun.mag, maxUses: this.gun.def.mag, active: this.a.slot === this.slot ? 1 : 0, toggle: true, count: true }; }
}
Object.assign(ABILITY_IMPL, {
  cata_gado: class extends GunAbility { constructor(a, id) { super(a, id, 'catagado', 'catagado'); } },
  demolish_fist: class extends GunAbility { constructor(a, id) { super(a, id, 'gauntlet', 'gauntlet'); } },
  duelo_final: class extends Ability {
    use() {
      const a = this.a, rev = a.weapons.secondary; if (!rev || rev.def.id !== 'revolver') return false;
      this.consume(); rev.explosive = 6; rev.mag = rev.def.mag; rev.reloadT = 0;
      a.abilities.special.holster(true); if (a.slot !== 'secondary') a.equipSlot('secondary');
    }
    hud() { const h = super.hud(); const rev = this.a.weapons.secondary; h.armed = rev && rev.explosive > 0; return h; }
  },
  prey_trail: class extends Ability {
    constructor(a, id) { super(a, id); this.toggle = true; this.energy = 1; this.on = false; }
    ready() { return this.on || this.energy > 0.1; }
    use() { this.on = !this.on; this.a.preyVision = this.on; if (!this.on) return false; }
    update(dt) {
      if (this.on) { this.energy -= dt / this.def.drain; if (this.energy <= 0 || this.a.state === 'dead') { this.energy = Math.max(0, this.energy); this.on = false; } }
      else this.energy = Math.min(1, this.energy + dt / this.def.recharge);
      this.a.preyVision = this.on; this.active = this.on ? 1 : 0;
    }
    holster() { }
    hud() { return { name: this.def.name, energy: this.energy, active: this.on ? 1 : 0, toggle: true }; }
  },
  taipan_strike: class extends Ability {
    use() { const a = this.a; if (!a.world.spawnSnake(a)) { a.world.emit({ type: 'deny', a, msg: 'Nenhum rastro inimigo encontrado' }); return false; } this.consume(); }
  },
  shock_mine: class extends GunAbility { constructor(a, id) { super(a, id, 'trovochok', 'trovochok'); } },
  concentrated_blast: class extends GunAbility { constructor(a, id) { super(a, id, 'vulca', 'vulca'); } },
  paralyzing_thunder: class extends Ability { use() { this.consume(); this.a.world.throwItem(this.a, 'bigmine', 99, 340); this.a.world.emit({ type: 'throw', a: this.a, item: 'bigmine' }); } },
  thermal_eruption: class extends Ability { use() { this.consume(); this.a.world.throwItem(this.a, 'caldeira', 99, 360); this.a.world.emit({ type: 'throw', a: this.a, item: 'caldeira' }); } },
  shield_savior: class extends GunAbility {
    constructor(a, id) { super(a, id, 'salvador', 'salvador'); }
    use() { if (this.a.guardDeployed) { this.a.world.emit({ type: 'deny', a: this.a, msg: 'O escudo está acoplado (Guardião Divino)' }); return false; } return super.use(); }
    update() { }
    hud() { return { name: this.def.name, active: this.a.slot === 'salvador' ? 1 : 0, toggle: true, infinite: true, uses: this.a.guardDeployed ? 0 : 1, maxUses: 1 }; }
  },
  divine_guardian: class extends Ability {
    ready() { return this.uses > 0 || this.a.guardDeployed; }
    use() {
      const a = this.a, W = a.world, m = W.map;
      if (a.guardDeployed) { // recolher
        const g = a.guardDeployed; if (dist(a.x, a.y, g.x, g.y) > 70) { W.emit({ type: 'deny', a, msg: 'Aproxime-se do escudo para recolher' }); return false; }
        m.removeGuard(a); a.guardDeployed = null; W.emit({ type: 'guardUp', a }); return;
      }
      const tx = m.tileOf(a.x), ty = m.tileOf(a.y);
      let dx = 0, dy = 0; if (Math.abs(Math.cos(a.aim)) > Math.abs(Math.sin(a.aim))) dx = Math.sign(Math.cos(a.aim)); else dy = Math.sign(Math.sin(a.aim));
      const cx = tx + dx, cy = ty + dy, px = dy ? 1 : 0, py = dx ? 1 : 0;
      const tiles = [[cx, cy, true], [cx - px, cy - py, false], [cx + px, cy + py, false]].filter(([x, y]) => m.objAt(x, y) === OB.NONE && !m.arch.has(m.idx(x, y)) && !W.agents.some(b => b.alive && m.tileOf(b.x) === x && m.tileOf(b.y) === y));
      if (!tiles.some(t => t[2])) { W.emit({ type: 'deny', a, msg: 'Sem espaço para acoplar o escudo' }); return false; }
      this.consume(); a.abilities.special.holster(true);
      const facing = dx ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      m.placeGuard(tiles, dx ? 'v' : 'h', facing, a.teamId, a); const c = m.center(cx, cy);
      a.guardDeployed = { x: c.x, y: c.y }; W.emit({ type: 'guardDown', a, x: c.x, y: c.y });
    }
    hud() { const h = super.hud(); if (this.a.guardDeployed) { h.armed = true; } return h; }
  },
  tactical_drone: class extends Ability {
    constructor(a, id) { super(a, id); this.toggle = true; this.drone = null; }
    /** granadas do drone atual (cada drone leva 6) */
    get nades() { const d = this.drone; if (d && !d.dead && d.nades > 0) return d.nades; return this.uses > 0 ? 6 : (d && !d.dead ? d.nades : 0); }
    ready() { return true; }
    use() {
      const a = this.a, W = a.world, d = this.drone, alive = d && !d.dead;
      // drone atual ainda com granadas: retoma o controle
      if (alive && d.nades > 0) { a.droneCtl = d; W.emit({ type: 'droneStart', a }); return; }
      // granadas esgotadas (ou drone destruído): manda o próximo drone
      if (this.uses > 0) {
        if (alive) W.retireDrone(d);
        this.uses--; this.drone = W.launchDrone(a, 'tactical'); a.droneCtl = this.drone; return;
      }
      if (alive) { a.droneCtl = d; W.emit({ type: 'droneStart', a }); return; }
      W.emit({ type: 'deny', a, msg: 'Sem drones restantes' }); return false;
    }
    hud() { const d = this.drone && !this.drone.dead ? this.drone : null; return { name: this.def.name, uses: this.uses + (d ? 1 : 0), maxUses: 2, active: this.a.droneCtl && this.a.droneCtl.kind === 'tactical' ? 1 : 0, toggle: true, extra: this.nades }; }
  },
  vant_falcon: class extends Ability {
    use() {
      const a = this.a, W = a.world;
      if (a.droneCtl && a.droneCtl.kind === 'falcon') { W.explodeDrone(a.droneCtl); return; }
      if (this.uses <= 0) return false;
      this.consume(); a.droneCtl = W.launchDrone(a, 'falcon');
    }
    ready() { return this.uses > 0 || (this.a.droneCtl && this.a.droneCtl.kind === 'falcon'); }
  },
  resupply_box: class extends Ability {
    use() {
      const a = this.a, W = a.world, m = W.map, x = a.x + Math.cos(a.aim) * 22, y = a.y + Math.sin(a.aim) * 22;
      if (m.blocksMove(m.tileOf(x), m.tileOf(y))) { W.emit({ type: 'deny', a, msg: 'Sem espaço para a caixa' }); return false; }
      this.consume(); W.boxes.push({ x, y, team: a.teamId, owner: a, used: new Set(), openT: 0 }); W.emit({ type: 'place', a, item: 'box' });
    }
  },
  torret_enger: class extends Ability {
    use() {
      const a = this.a, W = a.world, m = W.map, x = a.x + Math.cos(a.aim) * 24, y = a.y + Math.sin(a.aim) * 24;
      if (m.blocksMove(m.tileOf(x), m.tileOf(y))) { W.emit({ type: 'deny', a, msg: 'Sem espaço para a torreta' }); return false; }
      this.consume(); W.turrets.push({ x, y, team: a.teamId, owner: a, hp: 900, max: 900, aim: a.aim, state: 'off', armT: 0, lostT: 0, cool: 0, flashT: 0, target: null });
      W.emit({ type: 'place', a, item: 'turret' });
    }
  },
  sonic_trap: class extends Ability {
    use() {
      const a = this.a, W = a.world, m = W.map, x = a.x + Math.cos(a.aim) * 20, y = a.y + Math.sin(a.aim) * 20;
      if (m.blocksMove(m.tileOf(x), m.tileOf(y))) { W.emit({ type: 'deny', a, msg: 'Sem espaço para a Trap Sônica' }); return false; }
      this.consume(); W.traps.push({ x, y, team: a.teamId, owner: a, hp: 100, open: false, idle: 0, wave: 0, t: 0 }); W.emit({ type: 'place', a, item: 'trap' });
    }
  },
  shock_wave: class extends Ability {
    use() {
      const a = this.a, W = a.world, m = a.muzzle(), ang = a.aim;
      this.consume(); W.projectiles.push({ kind: 'sonic', x: m.x, y: m.y, z: 1.2, vx: Math.cos(ang) * 560, vy: Math.sin(ang) * 560, owner: a, life: 1.3, spin: 0 });
      W.emit({ type: 'throw', a, item: 'sonic' });
    }
  },
  tox_g3: class extends Ability {
    use() { const a = this.a; this.consume(); a.world.throwItem(a, 'toxg3', 1.4, 380); a.world.emit({ type: 'throw', a, item: 'toxg3' }); }
  },
  toxic_z: class extends Ability {
    use() {
      const a = this.a, W = a.world, m = W.map, x = a.x + Math.cos(a.aim) * 22, y = a.y + Math.sin(a.aim) * 22;
      if (m.blocksMove(m.tileOf(x), m.tileOf(y))) { W.emit({ type: 'deny', a, msg: 'Sem espaço para o emissor' }); return false; }
      this.consume(); W.emitters.push({ x, y, ang: a.aim, team: a.teamId, owner: a, hp: 700, max: 700, life: 22, len: 0, t: 0 });
      W.emit({ type: 'place', a, item: 'emitter' });
    }
  },
  flaming_bloom: class extends GunAbility { constructor(a, id) { super(a, id, 'flower6', 'flower6'); } },
  /* ---------------- Glazor ---------------- */
  cryo_capsule: class extends Ability {
    use() { const a = this.a; this.consume(); a.world.throwItem(a, 'cryo', 99, 360); a.world.emit({ type: 'throw', a, item: 'cryo' }); }
  },
  cryo_x: class extends Ability {
    // Z saca/guarda o CRYO-X; 3 cargas de 7 s de jato (a recarga troca a carga)
    constructor(a, id) { super(a, id); this.toggle = true; this.gun = new WeaponInstance('cryox'); }
    ready() { const g = this.gun; return g.fuel > 0 || g.drums > 0; }
    use() {
      const a = this.a;
      if (a.slot === 'cryox') { this.holster(); return false; }
      a.weapons.cryox = this.gun; a.equipSlot('cryox');
    }
    holster(force) { const a = this.a; if (a.slot === 'cryox') { this.gun.firing = false; if (force) a.slot = a.mainSlot(); else a.equipSlot(a.weapons.primary ? 'primary' : 'secondary'); } delete a.weapons.cryox; }
    update() { const g = this.gun; if (this.a.slot === 'cryox' && g.fuel <= 0 && g.drums <= 0 && g.reloadT <= 0) this.holster(); }
    hud() { const g = this.gun; return { name: this.def.name, uses: g.drums + (g.fuel > 0 ? 1 : 0), maxUses: 3, fuel: g.fuel / 7, active: this.a.slot === 'cryox' ? 1 : 0, toggle: true }; }
  },
  incandescent_plant: class extends Ability {
    use() {
      const a = this.a, W = a.world, m = W.map, x = a.x + Math.cos(a.aim) * 20, y = a.y + Math.sin(a.aim) * 20;
      if (m.blocksMove(m.tileOf(x), m.tileOf(y))) { W.emit({ type: 'deny', a, msg: 'Sem espaço para o FLW-I3' }); return false; }
      this.consume(); const inc = { x, y, ang: a.aim, life: 20, team: a.teamId, owner: a }; W.incinerators.push(inc);
      for (const da of [0, -Math.PI / 4, Math.PI / 4]) W.pjets.push({ x: x + Math.cos(a.aim + da) * 10, y: y + Math.sin(a.aim + da) * 10, ang: a.aim + da, maxLen: 230, len: 0, life: 20, max: 20, team: a.teamId, owner: a, src: inc });
      W.emit({ type: 'place', a, item: 'incinerator' });
    }
  },
  eclipse: class extends Ability {
    constructor(a, id) { super(a, id); this.toggle = true; this.energy = 1; this.on = false; }
    ready() { return this.on || this.energy > 0.1; }
    use() { this.on = !this.on; this.a.eclipse = this.on; if (!this.on) return false; }
    update(dt) {
      if (this.on) { this.energy -= dt / this.def.drain; if (this.energy <= 0 || this.a.state === 'dead') { this.energy = Math.max(0, this.energy); this.on = false; } }
      else this.energy = Math.min(1, this.energy + dt / this.def.recharge);
      this.a.eclipse = this.on; this.active = this.on ? 1 : 0;
    }
    holster() { }
    hud() { return { name: this.def.name, energy: this.energy, active: this.on ? 1 : 0, toggle: true }; }
  },
  shadow_camo: class extends Ability {
    use() { this.consume(); this.active = 20; this.a.camoT = 20; this.a.revealT = 0; }
  },
  meca_impact: class extends Ability {
    constructor(a, id) { super(a, id); this.toggle = true; this.cd = 0; }
    ready() { return (this.a.charge && !this.a.charge.ult) || (this.cd <= 0 && !this.a.charge); }
    use() {
      const a = this.a;
      if (a.charge && !a.charge.ult) { a.world.endCharge(a); return false; }
      a.world.startCharge(a, false);
    }
    activate() { if (this.cd > 0 && !this.a.charge) { this.a.world.emit({ type: 'deny', a: this.a, msg: `Meca-Impacto recarregando (${Math.ceil(this.cd)} s)` }); return false; } return super.activate(); }
    update(dt) { if (!this.a.charge) this.cd = Math.max(0, this.cd - dt); this.active = this.a.charge && !this.a.charge.ult ? 1 : 0; }
    hud() { return { name: this.def.name, energy: 1 - this.cd / 7, active: this.active, toggle: true }; }
  },
  steel_bison: class extends Ability {
    ready() { return this.uses > 0 || (this.a.charge && this.a.charge.ult); }
    use() {
      const a = this.a;
      if (a.charge && a.charge.ult) { a.world.endCharge(a); return false; }
      if (a.charge) a.world.endCharge(a);
      this.consume(); a.world.startCharge(a, true);
    }
    update() { this.active = this.a.charge && this.a.charge.ult ? 1 : 0; }
    hud() { const h = super.hud(); h.armed = !!(this.a.charge && this.a.charge.ult); return h; }
  },
  hyper_sound: class extends Ability {
    constructor(a, id) { super(a, id); this.cd = 0; }
    ready() { return this.uses > 0 && this.cd <= 0; }
    activate() { if (this.uses > 0 && this.cd > 0) { this.a.world.emit({ type: 'deny', a: this.a, msg: `Hiper Som recarregando (${this.cd.toFixed(1)} s)` }); return false; } return super.activate(); }
    use() { this.consume(); this.cd = 4; const a = this.a; if (a.slot !== 'primary') { a.slot = 'primary'; a.switchT = 0; } a.world.sonicPulse(a, false); }
    update(dt) { this.cd = Math.max(0, this.cd - dt); }
    hud() { const h = super.hud(); h.extra = this.cd; return h; }
  },
  sonic_boom: class extends Ability {
    use() { this.consume(); const a = this.a; if (a.slot !== 'primary') { a.slot = 'primary'; a.switchT = 0; } a.world.sonicPulse(a, true); }
  },
  /* ---------------- Canis ----------------
   * 1 vez por PARTIDA: o estado fica no participante (p.bolth, só na autoridade).
   * st/eu são cópias sincronizadas para o cliente (HUD, botões). */
  war_companion: class extends Ability {
    constructor(a, id) { super(a, id); this.st = a.p && a.p.bolth ? a.p.bolth.state : 'none'; }
    get rec() { return bolthRec(this.a.p); }
    ready() { return this.st === 'none'; }
    activate() {
      const W = this.a.world; this.st = this.rec.state;
      if (this.st === 'alive') return false; // com o Bolth em campo o X abre o menu de comandos (no cliente)
      if (this.st === 'dead') { W.emit({ type: 'deny', a: this.a, msg: 'Bolth foi eliminado nesta partida' }); return false; }
      return super.activate();
    }
    use() { const d = this.a.world.spawnDog(this.a); if (!d) return false; this.rec.state = this.st = 'alive'; this.uses = 0; }
    update(dt) { super.update(dt); this.st = this.rec.state; }
    hud() { return { name: this.def.name, uses: this.st === 'none' ? 1 : 0, maxUses: 1, active: 0, dur: 0, dog: this.st }; }
  },
  elite_command: class extends Ability {
    constructor(a, id) { super(a, id); this.eu = !!(a.p && a.p.bolth && a.p.bolth.eliteUsed); }
    get rec() { return bolthRec(this.a.p); }
    dog() { return this.a.world.dogOf ? this.a.world.dogOf(this.a.p) : null; }
    ready() { const d = this.dog(); return !this.eu && !!d && d.state === 'alive'; }
    activate() {
      const d = this.dog();
      if (!this.eu && (!d || d.state !== 'alive')) { this.a.world.emit({ type: 'deny', a: this.a, msg: d ? 'Bolth foi eliminado' : 'Chame o Bolth primeiro' }); return false; }
      return super.activate();
    }
    use() { const d = this.dog(); this.rec.eliteUsed = this.eu = true; this.uses = 0; this.active = BOLTH.ELITE_T; d.startElite(); }
    update(dt) { super.update(dt); this.eu = this.rec.eliteUsed; const d = this.active > 0 && this.dog(); if (this.active > 0 && (!d || d.state !== 'alive')) this.active = 0; }
    hud() { return { name: this.def.name, uses: this.eu ? 0 : 1, maxUses: 1, active: this.active, dur: BOLTH.ELITE_T }; }
  },
  colossus: class extends Ability {
    use() { this.consume(); this.active = 15; this.a.colosso = 4; }
    update(dt) { if (this.active > 0) { this.active -= dt; if (this.active <= 0 || this.a.colosso <= 0) { this.active = 0; this.a.colosso = 0; } } }
    hud() { const h = super.hud(); if (this.a.colosso > 0) h.armed = true, h.extra = this.a.colosso; return h; }
  },
});
function makeAbility(id, a) { if (!id || !ABILITY_IMPL[id]) return new NoAbility(a, id); return new ABILITY_IMPL[id](a, id); }
function createAbilities(a) {
  const special = makeAbility(a.op.special, a), ultimate = makeAbility(a.op.ultimate, a);
  return {
    special, ultimate,
    update(dt, cmd) { special.update(dt, cmd); ultimate.update(dt, cmd); },
    holster(force) { special.holster(force); ultimate.holster(force); },
  };
}

/* ============================ 10 AI ============================
 * Bots produzem o mesmo "comando" que o jogador humano.
 * Percepção: somente o que o agente vê (linha de visão 3D, campo de visão,
 * fumaça, cegueira), o que ouve (ruídos) e o que a equipe informa.
 * O comportamento depende da EQUIPE (ataque/defesa), nunca do operador.
 * ============================================================== */
class BotBrain {
  constructor(a, w) {
    this.a = a; this.w = w; this.d = DIFFICULTY[CONFIG.DIFFICULTY] || DIFFICULTY.normal;
    this.aimAng = a.aim; this.path = null; this.pi = 0; this.goalKey = null; this.repathT = 0;
    this.target = null; this.react = 0; this.engageT = 0; this.err = { x: 0, y: 0, h: 0 }; this.errT = 0; this.region = 'torso';
    this.burst = 0.4; this.pause = 0; this.strafe = 0; this.strafeT = 0; this.crouchEngage = false;
    this.mem = null; this.heard = null; this.lastNoise = 0;
    this.watchI = 0; this.lookT = 0; this.holdT = rand(18, 40); this.lookAway = 0;
    this.stuckT = 0; this.checkT = 0; this.lx = a.x; this.ly = a.y; this.nudge = 0; this.nudgeA = 0;
    this.doorT = 0; this.semiT = 0; this.nadeT = rand(4, 10); this.scanT = rand(8, 16); this.thrownEntry = false;
    this.tasks = []; this.taskT = 0; this.stage = 0; this.hold = null;
    this.plan();
  }
  plan() {
    const a = this.a, w = this.w, m = w.map;
    if (a.side === 'atk') {
      this.site = w.targetSite; this.entry = pick(m.entries);
      this.plantSpot = this.freeTileIn(this.site); this.guardSpot = this.freeTileIn(this.site);
    } else {
      const defs = w.agents.filter(x => x.side === 'def');
      const i = defs.indexOf(a);
      this.siteId = i % 2 === 0 ? 'A' : 'B';
      const list = i >= 4 ? m.holdSpots.roam : m.holdSpots[this.siteId];
      this.spotList = list; this.hold = list[Math.floor(i / 2) % list.length];
      if (i < 2 && a.barricades > 0) for (const t of m.barricadeSpots[this.siteId]) this.tasks.push({ type: 'barricade', tile: t });
      if (a.equip.id === 'shield' || a.equip.id === 'wire') this.tasks.push({ type: 'shield' });
      if (a.op.special === 'resupply_box') this.tasks.push({ type: 'ability', key: 'special' });
      if (a.op.special === 'sonic_trap') { this.tasks.push({ type: 'ability', key: 'special' }); this.tasks.push({ type: 'ability', key: 'special', watch: 1 }); }
      if (a.op.ultimate === 'toxic_z' || a.op.ultimate === 'incandescent_plant') this.tasks.push({ type: 'ability', key: 'ultimate' });
      if (a.op.ultimate === 'torret_enger') this.tasks.push({ type: 'ability', key: 'ultimate' });
      if (a.equip.id === 'alarm') { this.tasks.push({ type: 'alarm', w: 0 }); this.tasks.push({ type: 'alarm', w: 1 }); }
      if (a.op.special === 'shock_mine') { this.tasks.push({ type: 'gun', slot: 'trovochok', watch: 0 }); this.tasks.push({ type: 'gun', slot: 'trovochok', watch: 1 }); }
      if (a.op.ultimate === 'cryo_x') { this.tasks.push({ type: 'ice', watch: 0 }); this.tasks.push({ type: 'ice', watch: 1 }); }
    }
  }
  freeTileIn(r) {
    const m = this.w.map;
    for (let k = 0; k < 60; k++) { const tx = m.tileOf(r.x + rand(8, r.w - 8)), ty = m.tileOf(r.y + rand(8, r.h - 8)); if (m.objAt(tx, ty) === OB.NONE) return m.center(tx, ty); }
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  }
  /* ------------------------------------------------------------ */
  think(dt) {
    const a = this.a, w = this.w, cmd = emptyCmd();
    cmd.crouch = a.posture === 'crouch';
    this.lookDist = 160; cmd.aimH = a.body.aim; this.desired = this.aimAng;
    if (a.state === 'dead') return this.finish(cmd, dt, a.aim);
    if (a.droneCtl && !a.droneCtl.dead) return this.pilot(cmd, dt);
    this.repathT -= dt; this.doorT -= dt; this.nadeT -= dt; this.scanT -= dt; this.lookAway -= dt;
    // ---------- percepção ----------
    let vis = [];
    for (const id of a.visible) { const b = w.agentById(id); if (b && b.state !== 'dead') vis.push(b); }
    let tgt = null;
    this.visEnemies = vis;
    if (vis.length) tgt = this.pickTarget(vis);
    if (tgt !== this.target) {
      if (tgt) {
        this.react = rand(...this.d.react) * (this.target ? 0.4 : 1); this.engageT = 0; this.errT = 0;
        const wd = a.weapon && a.weapon.def;
        this.crouchEngage = Math.random() < (wd && (wd.id === 'lmg' || wd.id === 'battle') ? 0.65 : 0.4);
        this.region = Math.random() < this.d.headChance * (AI_PRECISE(wd) ? 1.6 : 1) ? 'head' : 'torso';
      }
      this.target = tgt;
    }
    if (tgt) { this.mem = { x: tgt.x, y: tgt.y, t: w.time }; this.lastTgtT = w.time; }
    for (const n of w.noises) {
      if (n.t <= this.lastNoise || !n.team || n.team === a.teamId) continue;
      if (dist2(n.x, n.y, a.x, a.y) < n.r * n.r) this.heard = { x: n.x + rand(-40, 40), y: n.y + rand(-40, 40), t: w.time };
    }
    this.lastNoise = w.time;
    if (!this.mem || w.time - this.mem.t > 2) {
      let best = null; for (const [, v] of w.intel[a.teamId]) if (w.time - v.t < 3 && (!best || v.t > best.t)) best = v;
      if (best) this.mem = { x: best.x, y: best.y, t: best.t, intel: true };
    }
    if (a.preyVision && (!this.mem || w.time - this.mem.t > 1.5)) {
      let best = null; for (let i = w.footprints.length - 1; i >= 0; i--) { const f = w.footprints[i]; if (w.time - f.t > 2) break; if (f.team !== a.teamId) { best = f; break; } }
      if (best) this.mem = { x: best.x, y: best.y, t: best.t, intel: true };
    }
    // ---------- estados ----------
    if (a.state === 'down') return this.downed(cmd, dt, tgt);
    if (w.phase === 'ended') return this.finish(cmd, dt, this.aimAng);
    if (a.blindT > 0.4) { cmd.mx = Math.cos(this.nudgeA += dt) * 0.4; cmd.my = Math.sin(this.nudgeA) * 0.4; if (this.mem) { this.look(this.mem.x, this.mem.y); cmd.fire = Math.random() < 0.3; } return this.finish(cmd, dt, this.desired); }
    if (w.phase === 'prep') { this.prep(cmd, dt); return this.finish(cmd, dt, this.desired); }
    // perigos imediatos: granada aos pés, fogo, gás, minas, arame (continua atirando enquanto sai)
    if (this.dodge(cmd) || this.hazardEscape(cmd)) {
      if (tgt) { const mx = cmd.mx, my = cmd.my; this.engage(cmd, dt, tgt, true); cmd.mx = mx; cmd.my = my; cmd.sprint = false; }
      return this.finish(cmd, dt, this.desired, !!tgt);
    }
    let tur = this.turretThreat();
    // torreta: no máximo 4 s escondido; depois segue o objetivo por 6 s (a rota já evita a mira dela)
    if (tur) { if (!this.turHideT) this.turHideT = w.time; if (w.time - this.turHideT > 4 || this.objectiveUrgent()) { if (w.time - this.turHideT > 10) this.turHideT = 0; tur = null; if (this.reposition && this.reposition.kind === 'turret') this.reposition = null; } }
    else if (this.turHideT && w.time - this.turHideT > 10) this.turHideT = 0;
    if (tur && !tgt && this.handleTurret(cmd, dt, tur)) return this.finish(cmd, dt, this.desired, true);
    if (tur && tgt && !this.reposition) this.handleTurret(cmd, dt, tur, true);
    if (tgt) {
      this.engage(cmd, dt, tgt); this.abilitiesCombat(cmd, tgt);
      const rp = this.reposition;
      if (rp && rp.kind !== 'ambush') { if (w.time > rp.until) this.reposition = null; else this.moveTo(cmd, rp.x, rp.y, { tol: 8, keepLook: true }); }
      return this.finish(cmd, dt, this.desired, true);
    }
    this.target = null;
    const wpn = a.weapon;
    if (a.slot === 'inferno' && !this.mem) cmd.slot = 'primary';
    if (!wpn.def.projectile && !wpn.def.flame && wpn.mag < wpn.def.mag * 0.5 && wpn.reserve > 0 && !wpn.reloading) cmd.reload = true;
    if (a.slot === 'secondary' && a.weapons.primary && a.weapons.primary.mag + a.weapons.primary.reserve > 0 && w.time - (this.lastTgtT || -9) > 1.5 && !this.dev) cmd.slot = 'primary';
    if (this.holdReposition(cmd, dt)) return this.finish(cmd, dt, this.desired);
    if (!a.action && !(a.carrying && w.map.siteAt(a.x, a.y))) {
      const dv = this.deviceTarget();
      if (dv) { this.engageDevice(cmd, dt, dv); return this.finish(cmd, dt, this.desired, true); }
    }
    if (this.medic(cmd)) return this.finish(cmd, dt, this.desired);
    if (this.reviveAlly(cmd)) return this.finish(cmd, dt, this.desired);
    if (this.resupplyRun(cmd)) return this.finish(cmd, dt, this.desired);
    this.abilitiesIdle(cmd);
    if (this.utility(cmd, dt)) return this.finish(cmd, dt, this.desired);
    if (this.grenades(cmd)) return this.finish(cmd, dt, this.desired);
    if (a.side === 'atk') this.attack(cmd, dt); else this.defend(cmd, dt);
    return this.finish(cmd, dt, this.desired);
  }
  finish(cmd, dt, desired, combat) {
    const a = this.a;
    this.dogPlan(cmd);
    const ff = this.flashFrom;
    if (this.holsterAt && this.w.time > this.holsterAt && !cmd.special && !cmd.fire && !this.util) {
      if (a.slot !== 'primary' && a.slot !== 'secondary' && a.slot !== 'salvador' && a.slot !== 'inferno') cmd.slot = a.weapons.primary ? 'primary' : 'secondary';
      this.holsterAt = null;
    }
    if (ff && this.w.time < ff.t) { desired = Math.atan2(a.y - ff.y, a.x - ff.x); combat = true; cmd.fire = false; cmd.special = false; cmd.ultimate = false; cmd.grenade = false; }
    if (desired != null) {
      const rate = combat ? this.d.turn : 5;
      const dd = angDiff(this.aimAng, desired); const step = rate * dt * (1 + Math.min(2, Math.abs(dd)));
      this.aimAng += clamp(dd, -step, step);
    }
    cmd.aimX = a.x + Math.cos(this.aimAng) * this.lookDist; cmd.aimY = a.y + Math.sin(this.aimAng) * this.lookDist;
    // detecção de travamento
    this.checkT -= dt;
    if (this.checkT <= 0) {
      const wants = Math.hypot(cmd.mx, cmd.my) > 0.2 && !a.action;
      const moved = dist(a.x, a.y, this.lx, this.ly);
      if (wants && moved < 5) { this.stuckT += 0.5; if (this.stuckT > 1) { this.path = null; this.nudge = 0.5; this.nudgeA = rand(0, TAU); this.stuckT = 0; cmd.vault = true; } } else this.stuckT = 0;
      this.lx = a.x; this.ly = a.y; this.checkT = 0.5;
    }
    if (this.nudge > 0) { this.nudge -= dt; cmd.mx = Math.cos(this.nudgeA); cmd.my = Math.sin(this.nudgeA); }
    return cmd;
  }
  /** pilotagem de drone pelos bots */
  pilot(cmd, dt) {
    const a = this.a, w = this.w, m = w.map, d = a.droneCtl;
    this.droneT = (this.droneT || 0) + dt; cmd.aimX = d.x; cmd.aimY = d.y;
    let best = null, bd = 1e9;
    for (const [id, v] of w.intel[a.teamId]) { if (w.time - v.t > 6) continue; const b = w.agentById(id); if (!b || b.state === 'dead') continue; const dd = dist(d.x, d.y, v.x, v.y); if (dd < bd) { bd = dd; best = v; } }
    const seen = [...a.visible].map(id => w.agentById(id)).filter(b => b && b.state !== 'dead').sort((p, q) => dist2(d.x, d.y, p.x, p.y) - dist2(d.x, d.y, q.x, q.y))[0];
    let tgt = seen ? { x: seen.x, y: seen.y } : best;
    const done = () => { this.droneT = 0; this.dPath = null; if (d.kind === 'tactical') cmd.special = true; else cmd.fire = true; return cmd; };
    // reconhecimento: sem alvo, o drone de ataque voa até o ponto para revelar defensores
    if (!tgt && d.kind === 'tactical' && a.side === 'atk' && this.droneT < 9 && w.targetSite) { const s = w.targetSite; tgt = { x: s.x + s.w / 2, y: s.y + s.h / 2, scout: true }; }
    if (!tgt) { if (this.droneT > 3) return done(); return cmd; }
    const td = dist(d.x, d.y, tgt.x, tgt.y);
    if (tgt.scout && td < 40) return done();
    if (d.kind === 'falcon' && seen && td < 70) { cmd.fire = true; return cmd; }
    if (d.kind === 'tactical') {
      this.dropT = (this.dropT || 0) - dt;
      if (td < 45 && this.dropT <= 0 && !tgt.scout) { cmd.fire = true; this.dropT = 1.4; }
      if (this.droneT > 12 || d.nades <= 0) return done();
    }
    this.dRepath = (this.dRepath || 0) - dt;
    if (!this.dPath || this.dRepath <= 0) { this.dPath = m.findPath(m.tileOf(d.x), m.tileOf(d.y), m.tileOf(tgt.x), m.tileOf(tgt.y), 'def') || []; this.dPi = 0; this.dRepath = 0.8; }
    let goal = tgt;
    while (this.dPi < this.dPath.length) { const c = m.center(...this.dPath[this.dPi]); if (dist(d.x, d.y, c.x, c.y) < 12) this.dPi++; else { goal = c; break; } }
    const gd = dist(d.x, d.y, goal.x, goal.y) || 1; cmd.mx = (goal.x - d.x) / gd; cmd.my = (goal.y - d.y) / gd;
    return cmd;
  }
  look(x, y) { this.desired = Math.atan2(y - this.a.y, x - this.a.x); }
  /* ------------------------- movimento ------------------------- */
  moveTo(cmd, gx, gy, opts = {}) {
    const a = this.a, m = this.w.map;
    const gtx = m.tileOf(gx), gty = m.tileOf(gy), key = gtx + ',' + gty;
    if (dist(a.x, a.y, gx, gy) < (opts.tol || 12)) { this.path = null; this.goalKey = null; return true; }
    if (this.goalKey !== key || this.repathT <= 0 || !this.path) {
      this.path = m.findPath(m.tileOf(a.x), m.tileOf(a.y), gtx, gty, a.side, this.danger()); this.pi = 0; this.goalKey = key; this.repathT = 1.1 + Math.random() * 0.4;
    }
    let tx, ty;
    if (!this.path || !this.path.length) { tx = gx; ty = gy; }
    else {
      while (this.pi < this.path.length - 1) { const c = m.center(...this.path[this.pi]); if (dist(a.x, a.y, c.x, c.y) < 14) this.pi++; else break; }
      let k = this.pi;
      for (let j = this.pi + 1; j < Math.min(this.path.length, this.pi + 5); j++) {
        if (m.navCost(...this.path[j], a.side) !== 1 || m.navCost(...this.path[j - 1], a.side) !== 1) break;
        const c = m.center(...this.path[j]); if (m.walkable(a.x, a.y, c.x, c.y)) k = j; else break;
      }
      const last = k === this.path.length - 1; const c = m.center(...this.path[k]);
      tx = last ? gx : c.x; ty = last ? gy : c.y;
      // obstáculos no próximo tile
      const [nx, ny] = this.path[this.pi]; const o = m.objAt(nx, ny); const nc = m.center(nx, ny); const nd = dist(a.x, a.y, nc.x, nc.y);
      if (o === OB.DOOR && !m.st(nx, ny).open && nd < 40) { if (this.doorT <= 0) { cmd.interact = true; this.doorT = 0.6; } tx = nc.x; ty = nc.y; }
      if (o === OB.BARRICADE && nd < 42) { cmd.interact = true; this.look(nc.x, nc.y); cmd.mx = (nc.x - a.x) / nd * 0.3; cmd.my = (nc.y - a.y) / nd * 0.3; return false; }
      if ((o === OB.TABLE || o === OB.LOW || o === OB.WINDOW) && nd < 34) { cmd.vault = true; tx = nc.x; ty = nc.y; }
    }
    const d = dist(a.x, a.y, tx, ty) || 1;
    cmd.mx = (tx - a.x) / d; cmd.my = (ty - a.y) / d;
    if (opts.run) cmd.sprint = true;
    if (!opts.keepLook) this.desired = Math.atan2(cmd.my, cmd.mx);
    return false;
  }
  outside() { const m = this.w.map; return m.floor[m.idx(m.tileOf(this.a.x), m.tileOf(this.a.y))] <= FL.SIDEWALK; }
  /* ------------------------- combate ------------------------- */
  engage(cmd, dt, t, escaping) {
    const a = this.a, c = t.hitCenter(); const d = dist(a.x, a.y, c.x, c.y);
    this.engageT += dt; this.react -= dt; this.errT -= dt;
    const vuln = aiVulnerable(t);
    if (this.errT <= 0) {
      const sc = (8 + d * 0.03) * this.d.aimErr * Math.max(0.22, 1 - this.engageT * 0.8) * (a.moveSpeed > 40 ? 1.3 : 1) * (t.rootT > 0 || t.knockT > 0 || t.stunT > 0 ? 0.7 : 1);
      this.err = { x: gauss() * sc, y: gauss() * sc, h: gauss() * 0.12 * this.d.aimErr };
      this.errT = 0.28;
      // alvo travado/atordoado: procura a cabeça
      if (t.state === 'alive' && (t.rootT > 0.4 || t.stunT > 0.3 || t.knockT > 0.4 || t.freezeT > 0.3) && Math.random() < 0.5) this.region = 'head';
    }
    const tb = t.body; const hz = this.region === 'head' && t.state === 'alive' ? tb.h - 0.13 : (tb.legs + tb.head) / 2;
    const px = c.x + this.err.x, py = c.y + this.err.y;
    this.desired = Math.atan2(py - a.y, px - a.x); this.lookDist = Math.max(30, d);
    cmd.aimH = hz + this.err.h;
    this.weaponByRange(cmd, d, dt);
    const w = a.weapon, def = w.def, prof = aiRange(def), close = AI_CLOSE(def);
    cmd.ads = d > 170 && !close;
    // gerência de arma
    if (!cmd.slot && !def.flame && !def.projectile && !def.melee && w.mag === 0) { if (w.reserve > 0) cmd.reload = true; else if (a.slot === 'primary') cmd.slot = 'secondary'; }
    if (a.slot === 'fenix') cmd.slot = 'primary';
    if (a.slot === 'catagado' && t.rootT > 0) cmd.slot = 'primary';
    if (a.hazeT > 0 || a.blurT > 0) { this.err.x *= 1.04; this.err.y *= 1.04; }
    const aligned = Math.abs(angDiff(this.aimAng, this.desired)) < 0.05 + 12 / Math.max(d, 30);
    // escopeta não desperdiça cartuchos fora do alcance (a não ser em alvo indefeso)
    const tooFar = def.id === 'shotgun' && d > prof[1] * 1.3 && !vuln;
    if (this.react <= 0 && aligned && !w.reloading && !tooFar) {
      if (def.flame) cmd.fire = d < def.range + 20;
      else if (def.auto) {
        if (this.pause > 0) this.pause -= dt;
        else { cmd.fire = true; this.burst -= dt; if (this.burst <= 0) { this.burst = d < 260 ? rand(0.6, 1.2) : rand(0.2, 0.45); this.pause = d < 260 ? rand(0.03, 0.1) : rand(0.15, 0.35); } }
      } else { this.semiT -= dt; if (this.semiT <= 0) { cmd.fire = true; this.semiT = def.id === 'shotgun' ? rand(0.85, 1.05) : AI_PRECISE(def) ? rand(0.26, 0.42) : rand(0.2, 0.36); } }
    }
    if (def.melee || def.shieldWeapon) cmd.fire = d < 46 && aligned;
    if (escaping) return;
    // ---------- decisões de posição ----------
    const W = this.w, tdef = t.weapon && t.weapon.def, facing = aiFacing(t, a);
    const hpR = (a.hp + a.overshield()) / a.maxHp, thpR = t.hp / t.maxHp;
    this.retreatCd = (this.retreatCd || 0) - dt;
    if (t.state === 'alive' && this.retreatCd <= 0 && !this.objectiveCritical() && !this.objectiveUrgent() && !(a.charge)) {
      const lowHp = hpR < 0.32 && !vuln && thpR > hpR + 0.1;
      const sec = a.weapons.secondary;
      const dry = w.mag === 0 && w.reloading && d > 140 && !(a.slot === 'primary' && sec && sec.mag > 0 && d < aiRange(sec.def)[1]);
      if (lowHp || dry) {
        const cv = this.coverFrom(t, 6);
        if (cv) { this.reposition = { x: cv.x, y: cv.y, until: W.time + (lowHp ? 4 : 2.5), look: { x: t.x, y: t.y }, kind: lowHp ? 'retreat' : 'reload' }; this.retreatCd = lowHp ? 9 : 5; aistat(lowHp ? 'retreat' : 'reloadCover'); }
      }
    }
    let move = 'strafe';
    if (def.melee || def.shieldWeapon) move = d > 30 ? 'push' : 'strafe';
    else if (close) {
      if (d > prof[1]) {
        const canWait = W.time > (this.pushT || 0) && !this.objectiveUrgent() && !vuln && facing && t.state === 'alive' && !t.action;
        move = canWait ? 'ambush' : 'push';
      } else if (d > prof[0]) move = 'push';
    } else if (d > prof[1]) move = 'push';
    else if (tdef && AI_CLOSE(tdef) && d < aiRange(tdef)[1] && !vuln && t.state === 'alive' && prof[0] > 150) move = 'kite';
    else if (vuln && t.state === 'alive' && d > prof[0] * 1.4 && hpR > 0.4) move = 'push';
    if (this.reposition && this.reposition.kind === 'ambush' && (d <= prof[1] || move !== 'ambush')) { this.reposition = null; this.pushT = W.time + 5; }
    this.strafeT -= dt;
    if (this.strafeT <= 0) { this.strafe = pick([-1, 0, 1, 1, -1]); this.strafeT = rand(0.5, 1.3); }
    if (move === 'ambush') {
      if (!this.reposition || this.reposition.kind !== 'ambush') {
        const cv = this.coverFrom(t, 5);
        if (cv) { this.reposition = { x: cv.x, y: cv.y, until: W.time + (a.side === 'def' ? 7 : 4), look: { x: t.x, y: t.y }, kind: 'ambush' }; aistat('ambush'); }
        else { move = 'push'; this.pushT = W.time + 4; }
      }
      if (move === 'ambush') { const rp = this.reposition; this.moveTo(cmd, rp.x, rp.y, { tol: 8, keepLook: true }); cmd.crouch = false; return; }
    }
    if (move === 'push') { this.moveTo(cmd, t.x, t.y, { keepLook: true }); cmd.crouch = false; return; }
    if (move === 'kite') {
      const ang = Math.atan2(a.y - t.y, a.x - t.x) + this.strafe * 0.6, px = a.x + Math.cos(ang) * 60, py = a.y + Math.sin(ang) * 60;
      if (W.map.walkable(a.x, a.y, px, py)) { cmd.mx = Math.cos(ang); cmd.my = Math.sin(ang); cmd.crouch = false; return; }
    }
    if (this.crouchEngage && d > 180 && !a.action) { cmd.crouch = true; }
    else {
      cmd.crouch = false; const ang = Math.atan2(c.y - a.y, c.x - a.x) + Math.PI / 2;
      cmd.mx = Math.cos(ang) * this.strafe * 0.8; cmd.my = Math.sin(ang) * this.strafe * 0.8;
    }
  }
  abilitiesCombat(cmd, t) {
    const a = this.a, W = this.w, d = dist(a.x, a.y, t.x, t.y), sp = a.abilities.special, ul = a.abilities.ultimate, id = a.op.special, uid_ = a.op.ultimate;
    if (this.engageT < 0.3 || a.action) return;
    const alive = t.state === 'alive', vuln = aiVulnerable(t), facing = aiFacing(t, a), hpR = (a.hp + a.overshield()) / a.maxHp;
    const many = this.nearCount(340) >= 2, clear = W.map.walkable(a.x, a.y, t.x, t.y), def = a.weapon.def, R = Math.random();
    const ultOk = ul.ready && ul.ready();
    // ---------- Alffa ----------
    if (id === 'alffa_war' && sp.uses > 0 && sp.active <= 0 && alive && d < aiRange(def)[1] && (t.hp > 50 || many) && R < 0.06) cmd.special = true;
    if (uid_ === 'total_war' && ultOk && ul.active <= 0 && alive && (many || (t.hp > 70 && hpR > 0.5)) && R < 0.05) cmd.ultimate = true;
    // ---------- Vigilante ----------
    if (id === 'adrenaline' && sp.uses > 0 && sp.active <= 0 && ((AI_CLOSE(def) && d > 150 && d < 450 && (vuln || !facing)) || (hpR < 0.4 && facing)) && R < 0.07) cmd.special = true;
    if (uid_ === 'primordial_justice' && ultOk && this.nearCount(240) >= 1 && (many || hpR < 0.6 || AI_CLOSE(def)) && R < 0.05) cmd.ultimate = true;
    // ---------- Forchukan ----------
    if (id === 'burning_fire') {
      const g = sp.gun, has = g.fuel > 0 || g.drums > 0 || g.special > 0;
      if (a.slot !== 'inferno' && d < 185 && has && a.switchT <= 0) cmd.special = true;
      if (a.slot === 'inferno' && (d > 250 || !has)) cmd.slot = 'primary';
    }
    if (uid_ === 'infernal_trail' && ultOk && a.slot === 'inferno' && d < 200 && R < 0.04) cmd.ultimate = true;
    // ---------- Vigia ----------
    if (id === 'motion_vision' && sp.on) cmd.special = true;
    // ---------- Legendary ----------
    if (id === 'cata_gado' && a.slot !== 'catagado' && sp.gun.mag > 0 && alive && t.rootT <= 0 && !(t.knockT > 0) && d > 110 && d < 420 && a.switchT <= 0 && (facing || AI_CLOSE(def)) && R < 0.06) cmd.special = true;
    if (t.rootT > 0.8 && AI_CLOSE(def) && d < 420) this.pushT = W.time + 3; // preso: avança com a escopeta
    if (uid_ === 'duelo_final' && ultOk && alive && (a.slot === 'secondary' || d > 230) && !(a.weapons.secondary && a.weapons.secondary.explosive > 0) && R < 0.05) cmd.ultimate = true;
    // ---------- Arremator ----------
    if (id === 'demolish_fist') {
      if (a.slot !== 'gauntlet' && sp.gun.mag > 0 && a.switchT <= 0 && (d < 70 || (vuln && d < 220))) cmd.special = true;
      if (a.slot === 'gauntlet' && d > 140 && !vuln) cmd.slot = 'primary';
    }
    if (uid_ === 'colossus' && ultOk && (d < 160 || (a.side === 'atk' && this.stage >= 2 && many)) && R < 0.04) cmd.ultimate = true;
    // ---------- Choker ----------
    if (id === 'shock_mine') {
      const near = W.mines.some(m => m.owner === a && dist(m.x, m.y, t.x, t.y) < 110);
      if (a.slot !== 'trovochok' && sp.gun.mag > 0 && !near && d > 90 && d < 320 && a.switchT <= 0 && R < 0.04) cmd.special = true;
      if (a.slot === 'trovochok' && (sp.gun.cooldown > 0 || near || d > 340)) cmd.slot = 'primary';
    }
    if (uid_ === 'paralyzing_thunder' && ultOk && d < 330 && (many || t.action || (alive && facing && d < 260)) && R < 0.05) cmd.ultimate = true;
    // ---------- Vulcan ----------
    if (id === 'concentrated_blast') {
      if (a.slot !== 'vulca' && sp.gun.mag > 0 && d > 120 && a.switchT <= 0 && (many || t.hp > 80 || t.posture === 'crouch' || R < 0.3) && R < 0.04) cmd.special = true;
      if (a.slot === 'vulca' && (d < 95 || sp.gun.mag <= 0)) cmd.slot = 'primary';
    }
    if (uid_ === 'thermal_eruption' && ultOk && d < 360 && d > 80 && (t.action || t.moveSpeed < 20 || many) && R < 0.04) cmd.ultimate = true;
    // ---------- Castol ----------
    if (id === 'shield_savior' && a.slot !== 'salvador' && !a.guardDeployed && a.switchT <= 0 && (d < 260 || hpR < 0.6 || facing)) cmd.special = true;
    if (uid_ === 'divine_guardian' && ultOk && a.side === 'def' && d > 220 && facing && R < 0.012) cmd.ultimate = true;
    // ---------- Piloto ----------
    if (id === 'tactical_drone' && !a.droneCtl && (sp.uses > 0 || (sp.drone && !sp.drone.dead)) && d > 250 && sp.nades > 0 && !clear && R < 0.02) cmd.special = true;
    if (uid_ === 'vant_falcon' && ultOk && !a.droneCtl && d > 220 && (many || t.posture === 'crouch' || !facing) && R < 0.015) cmd.ultimate = true;
    // ---------- Enger ----------
    if (uid_ === 'torret_enger' && ultOk && d > 200 && R < 0.02) cmd.ultimate = true;
    if (id === 'resupply_box' && sp.uses > 0 && a.side === 'atk' && R < 0.004) cmd.special = true;
    // ---------- Batrani ----------
    if (id === 'sonic_trap' && sp.uses > 0 && alive && facing && d > 140 && d < 320 && R < 0.012) cmd.special = true;
    if (uid_ === 'shock_wave' && ultOk && d < 380 && (many || t.action || (alive && facing && d < 300 && hpR < 0.7)) && R < 0.04) cmd.ultimate = true;
    // ---------- Toxino ----------
    if (id === 'tox_g3' && sp.uses > 0 && d > 110 && d < 360 && (t.moveSpeed < 30 || many || t.action || R < 0.4) && R < 0.03) cmd.special = true;
    if (uid_ === 'toxic_z' && ultOk && d > 160 && d < 330 && (a.side === 'atk' || facing) && R < 0.012) cmd.ultimate = true;
    // ---------- Flawer ----------
    if (id === 'flaming_bloom') {
      if (a.slot !== 'flower6' && sp.gun.mag > 0 && d > 140 && d < 450 && a.switchT <= 0 && (t.moveSpeed < 30 || many) && R < 0.025) cmd.special = true;
      if (a.slot === 'flower6' && (sp.gun.cooldown > 0.3 || d < 120)) cmd.slot = 'primary';
    }
    if (uid_ === 'incandescent_plant' && ultOk && d > 160 && d < 400 && (a.side === 'atk' || facing) && R < 0.012) cmd.ultimate = true;
    // ---------- Meia-Noite ----------
    if (uid_ === 'shadow_camo' && ultOk && ul.active <= 0 && (hpR < 0.5 || (!facing && d > 200)) && R < 0.03) cmd.ultimate = true;
    if (id === 'eclipse' && !sp.on && sp.energy > 0.5 && (W.turrets.some(x => x.team !== a.teamId && !x.dead) || W.drones.some(x => x.team !== a.teamId && !x.dead))) cmd.special = true;
    // ---------- Taurus ----------
    if (id === 'meca_impact' && !a.charge && sp.cd <= 0 && alive && d > 60 && d < 260 && clear && R < 0.08) cmd.special = true;
    if (uid_ === 'steel_bison' && ultOk && !a.charge && d < 340 && (many || t.hp > 100 || hpR < 0.5) && R < 0.04) cmd.ultimate = true;
    // ---------- Glazor ----------
    if (id === 'cryo_capsule' && sp.uses > 0 && alive && d > 90 && d < 370 && !(t.freezeT > 0) && !W.cryos.some(c => c.owner === a && dist(c.x, c.y, t.x, t.y) < 150) &&
      W.map.los3D(a.x, a.y, 1.6, t.x, t.y, 1.0, 'vision') && R < 0.05) cmd.special = true;
    if (uid_ === 'cryo_x') {
      const g = ul.gun, has = g.fuel > 0 || g.drums > 0;
      // congela com o jato e troca para a arma para atirar no alvo congelado
      if (a.slot !== 'cryox' && has && alive && d < 220 && !(t.freezeT > 0.3) && W.time > (this.cryoT || 0) && a.switchT <= 0 && R < 0.1) cmd.ultimate = true;
      if (a.slot === 'cryox' && (d > 260 || !has || t.freezeT > 0.5 || !alive)) { cmd.slot = 'primary'; this.cryoT = W.time + 2.5; }
    }
    // ---------- Hipersom ----------
    if (id === 'hyper_sound' && sp.uses > 0 && sp.cd <= 0 && d < 180 && alive && (facing || many) && R < 0.12) cmd.special = true;
    if (uid_ === 'sonic_boom' && ultOk && ((this.coneCount(260, 0.6) >= 2) || (d < 200 && alive && facing && hpR < 0.6)) && R < 0.05) cmd.ultimate = true;
  }
  abilitiesIdle(cmd) {
    const a = this.a, sp = a.abilities.special, ul = a.abilities.ultimate;
    if (a.op.special === 'motion_vision') {
      if (sp.on && (this.scanT < -3 || sp.energy < 0.3)) { cmd.special = true; this.scanT = rand(10, 18); }
      else if (!sp.on && this.scanT <= 0 && sp.energy > 0.9) { cmd.special = true; }
    }
    if (a.op.ultimate === 'rat_hunt' && ul.ready() && this.w.phase === 'action') {
      // sem informação recente sobre o inimigo: pulso para achar quem está se movendo
      let fresh = false; for (const [, v] of this.w.intel[a.teamId]) if (this.w.time - v.t < 6) { fresh = true; break; }
      const key = this.w.bomb.state === 'planted' || (a.side === 'atk' ? this.stage >= 1 : this.w.timer < 150);
      if (!fresh && key && this.w.time - (this.ratT || -99) > 20 && Math.random() < 0.02) { cmd.ultimate = true; this.ratT = this.w.time; }
    }
    if (a.op.special === 'eclipse') {
      const devices = this.w.turrets.length + this.w.alarms.length + this.w.traps.length + this.w.drones.length + this.w.agents.filter(b => b.teamId !== a.teamId && (b.op.special === 'motion_vision' || b.op.special === 'prey_trail')).length;
      if (!sp.on && sp.energy > 0.95 && devices && this.w.phase === 'action') cmd.special = true;
    }
    if (a.op.ultimate === 'shadow_camo' && ul.uses > 0 && a.side === 'atk' && this.w.phase === 'action' && this.stage >= 1 && Math.random() < 0.01) cmd.ultimate = true;
    if (a.op.ultimate === 'vant_falcon' && ul.ready() && !a.droneCtl && this.w.phase === 'action' && this.mem && this.w.time - this.mem.t < 5 && Math.random() < 0.01) cmd.ultimate = true;
    if (a.op.special === 'tactical_drone' && !a.droneCtl && this.w.phase === 'action' && sp.nades > 0 && (sp.uses > 0 || (sp.drone && !sp.drone.dead))) {
      // intel recente ou reconhecimento antes de entrar (ataque)
      const scout = a.side === 'atk' && this.stage === 0 && !this.scouted && this.w.timer < CONFIG.ROUND.action - 4;
      if (scout) aistat('droneScout');
      if (scout || (this.mem && this.w.time - this.mem.t < 5 && Math.random() < 0.006)) { cmd.special = true; if (scout) this.scouted = true; }
    }
    if (a.op.ultimate === 'taipan_strike' && ul.ready() && this.w.phase === 'action' && Math.random() < 0.01) cmd.ultimate = true;
    if (a.op.special === 'prey_trail') {
      if (sp.on && sp.energy < 0.15) cmd.special = true;
      else if (!sp.on && sp.energy > 0.95 && this.scanT <= 0) { cmd.special = true; this.scanT = rand(6, 12); }
    }
    if (['catagado', 'gauntlet', 'trovochok', 'vulca', 'flower6', 'cryox'].includes(a.slot) && !this.mem && !this.util && !this.tasks.length) cmd.slot = a.weapons.primary ? 'primary' : 'secondary';
    if (a.op.special === 'burning_fire' && a.slot === 'inferno') cmd.slot = 'primary';
  }
  grenades(cmd) {
    const a = this.a, w = this.w, e = a.equip;
    if (e.count <= 0 || this.nadeT > 0 || !this.mem || a.switchT > 0) return false;
    const age = w.time - this.mem.t, d = dist(a.x, a.y, this.mem.x, this.mem.y);
    if ((e.id === 'frag' || e.id === 'flash') && age > 0.6 && age < 5 && d > 110 && d < 360) {
      this.desired = Math.atan2(this.mem.y - a.y, this.mem.x - a.x); this.lookDist = d;
      if (Math.abs(angDiff(this.aimAng, this.desired)) < 0.12) { cmd.grenade = true; this.nadeT = rand(10, 18); if (e.id === 'flash') this.lookAway = 1.8; }
      return true;
    }
    if (e.id === 'smoke' && a.side === 'atk' && a.carrying && w.map.siteAt(a.x, a.y) && age < 6) {
      this.desired = Math.atan2(this.mem.y - a.y, this.mem.x - a.x); this.lookDist = 70; cmd.grenade = true; this.nadeT = 15; return true;
    }
    return false;
  }
  /* ------------------------- suporte ------------------------- */
  medic(cmd) {
    const a = this.a, w = this.w; if (a.op.special !== 'medical_support') return false;
    const gun = a.abilities.special.gun; const ul = a.abilities.ultimate;
    let pat = null;
    for (const o of w.agents) if (o.teamId === a.teamId && o !== a && o.state === 'down' && dist(a.x, a.y, o.x, o.y) < 480 && w.map.los3D(a.x, a.y, 1.0, o.x, o.y, 0.3)) pat = o;
    const self = !pat && a.hp < a.maxHp * 0.5 && (!this.mem || w.time - this.mem.t > 2);
    if ((!pat && !self) || gun.mag <= 0) { if (a.slot === 'fenix') cmd.special = true; return false; }
    if (ul.ready() && !a.superDart) cmd.ultimate = true;
    if (a.slot !== 'fenix') { if (a.switchT <= 0 && !cmd.ultimate) cmd.special = true; return true; }
    if (self) { cmd.aimX = a.x; cmd.aimY = a.y; this.desired = this.aimAng; this.lookDist = 1; cmd.fire = this.semiToggle(); return true; }
    this.desired = Math.atan2(pat.y - a.y, pat.x - a.x); this.lookDist = dist(a.x, a.y, pat.x, pat.y); cmd.aimH = 0.3;
    if (Math.abs(angDiff(this.aimAng, this.desired)) < 0.06) cmd.fire = this.semiToggle();
    return true;
  }
  semiToggle() { this._st = !this._st; return this._st; }
  /** usa caixa de reabastecimento aliada quando a munição está baixa */
  resupplyRun(cmd) {
    const a = this.a, w = this.w; if (!w.boxes.length) return false;
    const pw = a.weapons.primary || a.weapons.secondary; if (pw.mag + pw.reserve > pw.def.mag * 1.5 && a.equip.count >= a.equip.max) return false;
    const bx = w.boxes.find(b => b.team === a.teamId && !b.used.has(a.id) && dist(a.x, a.y, b.x, b.y) < 500); if (!bx) return false;
    if (dist(a.x, a.y, bx.x, bx.y) < 28) { cmd.interact = !a._fPrev; return true; }
    this.moveTo(cmd, bx.x, bx.y, { tol: 20 }); return true;
  }
  reviveAlly(cmd) {
    const a = this.a, w = this.w; if (this.mem && w.time - this.mem.t < 2.5) return false;
    let best = null, bd = 520;
    for (const o of w.agents) if (o.teamId === a.teamId && o !== a && o.state === 'down') { const d = dist(a.x, a.y, o.x, o.y); if (d < bd) { bd = d; best = o; } }
    if (!best) return false;
    // o portador do desativador continua plantando se estiver no ponto
    if (a.carrying && w.map.siteAt(a.x, a.y)) return false;
    if (bd < 26) { cmd.interact = true; cmd.crouch = true; this.look(best.x, best.y); return true; }
    this.moveTo(cmd, best.x, best.y, { tol: 20 });
    return true;
  }
  downed(cmd, dt, tgt) {
    const a = this.a, w = this.w;
    if (a.abilities.special.downUse && a.abilities.special.gun.mag > 0 && Math.random() < 0.08) { cmd.special = true; return this.finish(cmd, dt, this.desired); }
    if (tgt) { this.engage(cmd, dt, tgt); cmd.mx = cmd.my = 0; cmd.ads = false; cmd.crouch = false; return this.finish(cmd, dt, this.desired, true); }
    let best = null, bd = 1e9; for (const o of w.agents) if (o.teamId === a.teamId && o.state === 'alive') { const d = dist(a.x, a.y, o.x, o.y); if (d < bd) { bd = d; best = o; } }
    if (best && bd > 30) this.moveTo(cmd, best.x, best.y, { tol: 26 });
    cmd.crouch = false;
    return this.finish(cmd, dt, this.desired);
  }
  /* ------------------------- preparação ------------------------- */
  prep(cmd, dt) {
    const a = this.a;
    if (a.side === 'atk') { const T = this.w.map.T; this.look(28 * T, 19 * T); if (Math.random() < 0.01) this.wander = rand(0, TAU); return; }
    this.defend(cmd, dt, true);
  }
  doTasks(cmd, dt) {
    const a = this.a, w = this.w, m = w.map;
    while (this.tasks.length) {
      const t = this.tasks[0];
      if (t.type === 'barricade') {
        if (a.barricades <= 0 || !m.canBarricade(...t.tile)) { this.tasks.shift(); continue; }
        if (!t.stand) { // tile vizinho do lado do ponto
          const site = m.sites.find(s => s.id === this.siteId); let best = null, bd = 1e9;
          for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const nx = t.tile[0] + dx, ny = t.tile[1] + dy; if (m.objAt(nx, ny) !== OB.NONE || m.arch.has(m.idx(nx, ny))) continue; const c = m.center(nx, ny); const d = dist(c.x, c.y, site.x + site.w / 2, site.y + site.h / 2); if (d < bd) { bd = d; best = c; } }
          t.stand = best; t.tries = 0;
        }
        if (!t.stand) { this.tasks.shift(); continue; }
        if (this.moveTo(cmd, t.stand.x, t.stand.y, { tol: 8 })) {
          const c = m.center(...t.tile); this.look(c.x, c.y); cmd.interact = true; t.tries += dt;
          if (t.tries > 4) this.tasks.shift();
        }
        return true;
      }
      if (t.type === 'ability') {
        const c = m.center(...this.hold.t);
        if (!this.moveTo(cmd, c.x, c.y, { tol: 10 })) return true;
        const wt = m.center(...this.hold.watch[(t.watch || 0) % this.hold.watch.length]); this.look(wt.x, wt.y); t.wait = (t.wait || 0) + dt;
        if (t.wait > 0.6 && Math.abs(angDiff(this.aimAng, this.desired)) < 0.15) { cmd[t.key] = true; this.tasks.shift(); }
        if (t.wait > 3) this.tasks.shift();
        return true;
      }
      if (t.type === 'ice') { // CRYO-X: congela as entradas vigiadas (portas/janelas/vãos) durante a preparação
        const g = a.abilities.ultimate.gun; if (!g || (g.fuel <= 0 && g.drums <= 0)) { this.tasks.shift(); continue; }
        const wt = m.center(...this.hold.watch[(t.watch || 0) % this.hold.watch.length]);
        t.wait = (t.wait || 0) + dt;
        if (dist(a.x, a.y, wt.x, wt.y) > 120 && t.wait < 6) { this.moveTo(cmd, wt.x, wt.y, { tol: 110 }); return true; }
        this.aimAt(wt.x, wt.y);
        if (a.slot !== 'cryox') { if (a.switchT <= 0 && !t.drawn) { cmd.ultimate = true; t.drawn = true; } }
        else if (this.aligned(0.1)) { cmd.fire = true; t.fireT = (t.fireT || 0) + dt; }
        if ((t.fireT || 0) > 0.5 || t.wait > 8) { this.tasks.shift(); if (!this.tasks.some(x => x.type === 'ice')) this.holsterAt = w.time + 0.3; }
        return true;
      }
      if (t.type === 'gun') { // dispositivo arremessado por arma especial (minas do Choker) nos acessos
        const g = a.abilities.special.gun; if (!g || g.mag <= 0) { this.tasks.shift(); continue; }
        const c = m.center(...this.hold.t);
        if (!this.moveTo(cmd, c.x, c.y, { tol: 10 })) return true;
        const wt = m.center(...this.hold.watch[(t.watch || 0) % this.hold.watch.length]);
        this.aimAt(wt.x, wt.y); this.lookDist = Math.min(this.lookDist, 300); t.wait = (t.wait || 0) + dt;
        if (a.slot !== t.slot) { if (a.switchT <= 0 && !t.drawn) { cmd.special = true; t.drawn = true; } }
        else if (t.wait > 0.6 && this.aligned(0.1) && a.weapon.cooldown <= 0 && a.switchT <= 0) { cmd.fire = true; t.fired = true; }
        if (t.fired || t.wait > 4) { this.tasks.shift(); if (!this.tasks.some(x => x.type === 'gun')) this.holsterAt = w.time + 0.5; }
        return true;
      }
      if (t.type === 'shield' || t.type === 'alarm') {
        if (a.equip.count <= 0) { this.tasks.shift(); continue; }
        const c = m.center(...this.hold.t);
        if (!this.moveTo(cmd, c.x, c.y, { tol: 10 })) return true;
        const wt = m.center(...this.hold.watch[t.type === 'alarm' ? t.w % this.hold.watch.length : 0]);
        this.look(wt.x, wt.y); t.wait = (t.wait || 0) + dt;
        if (t.wait > 0.5 && Math.abs(angDiff(this.aimAng, this.desired)) < 0.1) {
          if (t.type === 'shield') { // fixa o escudo um tile à frente, depois volta
            cmd.grenade = true; this.tasks.shift();
          } else { cmd.grenade = true; this.tasks.shift(); }
        }
        if (t.wait > 3) this.tasks.shift();
        return true;
      }
      this.tasks.shift();
    }
    return false;
  }
  /* ------------------------- defesa ------------------------- */
  defend(cmd, dt, prep) {
    const a = this.a, w = this.w, m = w.map;
    if (w.bomb.state === 'planted') {
      const b = w.bomb, dB = dist(a.x, a.y, b.x, b.y);
      // desativador coberto por fogo/gás/campo: espera na borda enquanto ainda há tempo
      const hz = this.dangerAt(b.x, b.y), need = hz >= 30 ? 11 : hz >= 14 ? 15 : 99;
      if (b.timer > need && dB < 260) {
        if (!this.bombWait || w.time - this.bombWait.t > 2) { const g = this.danger(); this.bombWait = { t: w.time, p: this.findTile(7, (c, nx, ny) => g[m.idx(nx, ny)] < 8 && dist(c.x, c.y, b.x, b.y) < 240) }; }
        const p = this.bombWait.p;
        if (p) { aistat('defuseWait'); if (this.moveTo(cmd, p.x, p.y, { tol: 10 })) { this.look(b.x, b.y); this.lookDist = dist(a.x, a.y, b.x, b.y); cmd.ads = true; } return; }
      }
      if (dB < 30) { cmd.interact = true; cmd.crouch = true; this.look(b.x, b.y); return; }
      this.moveTo(cmd, b.x, b.y, { tol: 22, run: dist(a.x, a.y, b.x, b.y) > 300 }); return;
    }
    if (this.doTasks(cmd, dt)) return;
    // investigação (limitada à área próxima do ponto)
    const spot = m.center(...this.hold.t);
    const cue = (this.mem && w.time - this.mem.t < 5) ? this.mem : (this.heard && w.time - this.heard.t < 4) ? this.heard : null;
    if (cue && !prep) {
      const far = dist(cue.x, cue.y, spot.x, spot.y);
      if (far < 300 || this.spotList === m.holdSpots.roam) {
        cmd.ads = true; if (this.moveTo(cmd, cue.x, cue.y, { keepLook: true, tol: 30 })) { this.mem = null; this.heard = null; }
        this.look(cue.x, cue.y); this.lookDist = dist(a.x, a.y, cue.x, cue.y); return;
      }
      this.look(cue.x, cue.y); this.lookDist = dist(a.x, a.y, cue.x, cue.y);
      if (!this.moveTo(cmd, spot.x, spot.y, { keepLook: true, tol: 10 })) return;
      cmd.ads = true; cmd.crouch = this.coverNear(); return;
    }
    if (!this.moveTo(cmd, spot.x, spot.y, { tol: 10 })) return;
    // segurando posição
    this.holdT -= dt; this.lookT -= dt;
    if (this.lookT <= 0) { this.watchI++; this.lookT = rand(2.5, 5); }
    const wt = m.center(...this.hold.watch[this.watchI % this.hold.watch.length]);
    this.look(wt.x, wt.y); this.lookDist = dist(a.x, a.y, wt.x, wt.y);
    cmd.crouch = this.coverNear(); cmd.ads = !prep && Math.random() < 0.9;
    if (this.holdT <= 0 && !prep) { this.holdT = rand(18, 40); const alt = pick(this.spotList); this.hold = alt; }
  }
  coverNear() {
    const a = this.a, m = this.w.map, tx = m.tileOf(a.x), ty = m.tileOf(a.y);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const o = m.objAt(tx + dx, ty + dy); if (o === OB.LOW || o === OB.TABLE || o === OB.CRATE || o === OB.SHIELD) return true; }
    return false;
  }
  /* ------------------------- ataque ------------------------- */
  attack(cmd, dt) {
    const a = this.a, w = this.w, m = w.map, b = w.bomb;
    // desativador caído: o atacante mais próximo busca
    if (b.state === 'dropped') {
      const atk = w.agents.filter(o => o.side === 'atk' && o.state === 'alive');
      const near = atk.sort((p, q) => dist2(p.x, p.y, b.x, b.y) - dist2(q.x, q.y, b.x, b.y))[0];
      if (near === a || dist(a.x, a.y, b.x, b.y) < 500 || w.timer < 60) { this.reposition = null; if (dist(a.x, a.y, b.x, b.y) < 24) { cmd.interact = !a._fPrev; return; } this.moveTo(cmd, b.x, b.y, { tol: 16, run: true }); return; }
    }
    if (b.state === 'planted') { // guardar o desativador
      if (!this.guardBomb) { for (let k = 0; k < 30; k++) { const x = b.x + rand(-120, 120), y = b.y + rand(-120, 120); if (!m.blocksMove(m.tileOf(x), m.tileOf(y)) && m.los3D(x, y, 1.0, b.x, b.y, 0.3)) { this.guardBomb = { x, y }; break; } } this.guardBomb = this.guardBomb || { x: b.x, y: b.y }; }
      if (this.moveTo(cmd, this.guardBomb.x, this.guardBomb.y, { tol: 12 })) { this.look(b.x + (b.x - a.x), b.y + (b.y - a.y)); cmd.crouch = true; cmd.ads = true; }
      if (this.mem && w.time - this.mem.t < 4) { this.look(this.mem.x, this.mem.y); this.lookDist = dist(a.x, a.y, this.mem.x, this.mem.y); }
      return;
    }
    // portador: plantar
    if (a.carrying) {
      const s = m.siteAt(a.x, a.y);
      if (s && w.phase === 'action') { cmd.interact = true; cmd.crouch = true; if (this.mem) this.look(this.mem.x, this.mem.y); return; }
      this.advance(cmd, this.plantSpot); return;
    }
    // procurar inimigo recente
    if (this.mem && w.time - this.mem.t < 4 && dist(a.x, a.y, this.mem.x, this.mem.y) < 500) {
      cmd.ads = true; if (this.moveTo(cmd, this.mem.x, this.mem.y, { keepLook: true, tol: 30 })) this.mem = null;
      else { this.look(this.mem.x, this.mem.y); this.lookDist = dist(a.x, a.y, this.mem.x, this.mem.y); }
      return;
    }
    // escolta: acompanha o portador se estiver vivo, senão vai ao ponto
    const carrier = w.bomb.carrier;
    const goal = (carrier && carrier !== a && this.stage >= 2 && dist(a.x, a.y, carrier.x, carrier.y) > 140) ? { x: carrier.x, y: carrier.y } : this.guardSpot;
    if (this.advance(cmd, goal)) {
      this.lookT -= dt; if (this.lookT <= 0) { this.lookAng = rand(0, TAU); this.lookT = rand(1.5, 3.5); }
      this.desired = this.lookAng; cmd.crouch = true; cmd.ads = true;
    }
  }
  advance(cmd, goal) {
    const a = this.a, m = this.w.map;
    if (this.stage === 0) { const c = m.center(...this.entry.out); if (this.moveTo(cmd, c.x, c.y, { tol: 26, run: !this.mem })) this.stage = 1; return false; }
    if (this.stage === 1) { const c = m.center(...this.entry.inT); if (this.moveTo(cmd, c.x, c.y, { tol: 26 })) this.stage = 2; return false; }
    const away = this.lookAway > 0;
    const r = this.moveTo(cmd, goal.x, goal.y, { tol: 14, run: this.outside() && !this.mem, keepLook: away });
    if (away) this.desired = Math.atan2(cmd.my, cmd.mx) + Math.PI;
    return r;
  }
}

/* ============================ 10b AI · TÁTICA ============================
 * Camada tática dos bots:
 *  - perfil de distância de cada arma (troca primária/secundária pela distância)
 *  - escolha de alvo (quem planta/desarma, vulneráveis, feridos, quem mira em mim)
 *  - cobertura: recuar ferido, recarregar protegido, emboscar com armas de curta distância
 *  - perigos: sair de fogo, gás, minas, traps, arame e granadas; fugir da mira de torretas
 *  - dispositivos inimigos: derrubar drones, minas, traps abertas, emissores, alarmes e torretas
 *  - jogadas de objetivo com habilidades (proteger o desativador plantado / preparar o desarme)
 * ======================================================================= */
const AISTAT = {}; const aistat = k => { AISTAT[k] = (AISTAT[k] || 0) + 1; };
const AI_RANGE = {
  shotgun: [110, 230], smg: [200, 380], pistol: [220, 430], revolver: [260, 520], rifle: [330, 900], battle: [420, 1100], lmg: [330, 900],
  catagado: [250, 480], trovochok: [200, 320], vulca: [300, 900], flower6: [250, 500], fenix: [0, 0],
};
function aiRange(def) {
  if (!def) return [0, 0];
  if (def.melee || def.shieldWeapon) return [30, 60];
  if (def.flame) return [120, 190];
  return AI_RANGE[def.id] || [250, Math.min(700, def.range || 600)];
}
const AI_CLOSE = def => !!def && (def.id === 'shotgun' || !!def.melee || !!def.shieldWeapon || !!def.flame);
const AI_PRECISE = def => !!def && (def.id === 'battle' || def.id === 'revolver' || def.id === 'pistol');
/** alvo em situação ruim: preso, atordoado, caído, cego, recarregando ou ocupado com o objetivo */
function aiVulnerable(b) {
  return b.state === 'down' || b.rootT > 0.4 || b.stunT > 0.3 || b.knockT > 0.4 || b.freezeT > 0.3 || b.blindT > 0.6 || b.blurT > 0.6 || b.sonicT > 0.3 ||
    b.snareT > 0.3 || !!(b.weapon && b.weapon.reloading) || !!b.action;
}
/** b está mirando em a? */
const aiFacing = (b, a) => Math.abs(angDiff(b.aim, Math.atan2(a.y - b.y, a.x - b.x))) < 0.6;

Object.assign(BotBrain.prototype, {
  /* ---------------- percepção auxiliar ---------------- */
  danger() { const a = this.a; return this.w.dangerFor(a.teamId, a.op.id === 'toxino', !!a.eclipse); },
  dangerAt(x, y) { const m = this.w.map, tx = m.tileOf(x), ty = m.tileOf(y); return m.inside(tx, ty) ? this.danger()[m.idx(tx, ty)] : 0; },
  seesPoint(x, y, z, range = 700) {
    const a = this.a, w = this.w, e = a.eye(), d = dist(e.x, e.y, x, y);
    if (d > range || a.blindT > 0.5) return false;
    if (d > 90 && Math.abs(angDiff(a.aim, Math.atan2(y - e.y, x - e.x))) > CONFIG.AI_FOV / 2) return false;
    if (w.smokeBlocks(e.x, e.y, x, y)) return false;
    return w.map.los3D(e.x, e.y, e.z, x, y, z, 'vision');
  },
  aimAt(x, y) { const a = this.a; this.desired = Math.atan2(y - a.y, x - a.x); this.lookDist = Math.max(30, dist(a.x, a.y, x, y)); },
  aligned(tol = 0.07) { return Math.abs(angDiff(this.aimAng, this.desired)) < tol; },
  nearCount(r, x = this.a.x, y = this.a.y) { return (this.visEnemies || []).filter(b => b.state === 'alive' && dist(x, y, b.x, b.y) < r).length; },
  coneCount(r, half) { const a = this.a; return (this.visEnemies || []).filter(b => b.state === 'alive' && dist(a.x, a.y, b.x, b.y) < r && Math.abs(angDiff(a.aim, Math.atan2(b.y - a.y, b.x - a.x))) < half).length; },
  /** ação de objetivo em andamento que não deve ser abandonada */
  objectiveCritical() {
    const a = this.a, b = this.w.bomb;
    if (a.action) return true;
    if (a.side === 'def' && b.state === 'planted' && dist(a.x, a.y, b.x, b.y) < 160) return true;
    if (a.side === 'atk' && a.carrying && this.w.map.siteAt(a.x, a.y)) return true;
    return false;
  },
  /** inimigo desarmando o desativador (visto ou ouvido) */
  defuserNear() {
    const a = this.a, w = this.w, b = w.bomb; if (b.state !== 'planted' || a.side !== 'atk') return null;
    for (const o of w.agents) if (o.teamId !== a.teamId && o.state === 'alive' && o.action && o.action.type === 'defuse' && (a.visible.has(o.id) || dist(a.x, a.y, o.x, o.y) < 650)) return o;
    return null;
  },
  /** inimigos conhecidos (informação recente da equipe) perto de um ponto */
  knownEnemiesNear(x, y, r, age = 4) {
    const a = this.a, w = this.w, out = [];
    for (const [id, v] of w.intel[a.teamId]) { if (w.time - v.t > age) continue; const b = w.agentById(id); if (!b || b.state === 'dead') continue; if (dist(v.x, v.y, x, y) < r) out.push(v); }
    return out;
  },
  /* ---------------- escolha de alvo ---------------- */
  scoreTarget(b) {
    const a = this.a; const d = dist(a.x, a.y, b.x, b.y); let s = d;
    if (b.state === 'down') s += 650;
    if (b.action) s -= 450;
    if (aiVulnerable(b)) s -= 140;
    if (b.hp < 45) s -= 90;
    if (aiFacing(b, a)) s -= 70;
    if (b.weapon && AI_CLOSE(b.weapon.def) && d < 200) s -= 80;
    return s;
  },
  pickTarget(vis) {
    let best = null, bs = 1e9;
    for (const b of vis) { const s = this.scoreTarget(b); if (s < bs) { bs = s; best = b; } }
    if (this.target && vis.includes(this.target) && this.scoreTarget(this.target) < bs + 110) return this.target;
    return best;
  },
  /* ---------------- busca de posições ---------------- */
  findTile(maxR, pred) {
    const a = this.a, m = this.w.map, tx = m.tileOf(a.x), ty = m.tileOf(a.y); let best = null, bd = 1e9;
    for (let dy = -maxR; dy <= maxR; dy++) for (let dx = -maxR; dx <= maxR; dx++) {
      const d = Math.hypot(dx, dy); if (d > maxR || d >= bd) continue;
      const nx = tx + dx, ny = ty + dy; if (m.navCost(nx, ny, a.side) !== 1) continue;
      const c = m.center(nx, ny); if (!pred(c, nx, ny)) continue; bd = d; best = c;
    }
    return best;
  },
  /** tile próximo sem linha de visão a partir de um ponto de ameaça (agente ou torreta) */
  coverFrom(src, maxR = 6) {
    const m = this.w.map, g = this.danger();
    const e = src.eye ? src.eye() : { x: src.x, y: src.y, z: src.z || 1.0 };
    return this.findTile(maxR, (c, nx, ny) => g[m.idx(nx, ny)] < 10 && dist(c.x, c.y, src.x, src.y) > 70 &&
      !m.los3D(e.x, e.y, e.z, c.x, c.y, 1.0) && !m.los3D(e.x, e.y, e.z, c.x, c.y, 1.55));
  },
  /* ---------------- perigos ---------------- */
  hazardEscape(cmd) {
    const a = this.a, m = this.w.map, g = this.danger(); const here = g[m.idx(m.tileOf(a.x), m.tileOf(a.y))];
    if (here < 14) { this.escapeTo = null; return false; }
    if (here < 40 && this.objectiveCritical()) return false;
    if (!this.escapeTo) aistat('hazardEscape');
    if (!this.escapeTo || this.w.time - this.escapeT > 0.6) { this.escapeTo = this.findTile(7, (c, nx, ny) => g[m.idx(nx, ny)] < 6); this.escapeT = this.w.time; }
    if (!this.escapeTo) return false;
    this.moveTo(cmd, this.escapeTo.x, this.escapeTo.y, { tol: 8, run: true, keepLook: !!this.target });
    return true;
  },
  /** granadas: foge de fragmentação, vira o rosto para granadas de luz */
  dodge(cmd) {
    const a = this.a, w = this.w, m = w.map; let flee = null;
    for (const p of w.projectiles) {
      if (p.kind !== 'grenade' || p.deploy || p.dead) continue;
      const d = dist(a.x, a.y, p.x, p.y);
      if (p.type === 'flash' && p.owner.teamId !== a.teamId && d < 340 && p.fuse < 1.0 && m.los3D(p.x, p.y, 0.4, a.x, a.y, 1.5)) { if (!this.flashFrom || this.flashFrom.t < w.time) aistat('flashTurn'); this.flashFrom = { x: p.x, y: p.y, t: w.time + p.fuse + 0.25 }; }
      if (p.type === 'frag' && d < 215 && p.fuse < 2.6 && m.los3D(p.x, p.y, 0.3, a.x, a.y, 0.8)) flee = p;
    }
    if (!flee) { this.fleeFrom = null; return false; }
    if (this.objectiveCritical() && a.action && a.action.t > a.action.need * 0.75) return false;
    if (this.fleeFrom !== flee || !this.fleeTo) {
      aistat('fragDodge');
      this.fleeFrom = flee;
      this.fleeTo = this.findTile(8, c => { const dd = dist(c.x, c.y, flee.x, flee.y); return dd > 215 || (dd > 110 && !m.los3D(flee.x, flee.y, 0.3, c.x, c.y, 0.5) && !m.los3D(flee.x, flee.y, 0.3, c.x, c.y, 1.2)); });
    }
    if (!this.fleeTo) return false;
    this.moveTo(cmd, this.fleeTo.x, this.fleeTo.y, { tol: 8, run: true, keepLook: !!this.target });
    return true;
  },
  turretThreat() {
    const a = this.a; if (a.eclipse) return null;
    for (const t of this.w.turrets) if (!t.dead && t.team !== a.teamId && t.target === a && t.state !== 'off' && dist(a.x, a.y, t.x, t.y) < 720) return t;
    return null;
  },
  /** reação a torreta mirando em mim: explosivo se tiver, fumaça na frente dela, senão sair da linha de visão */
  handleTurret(cmd, dt, t, coverOnly) {
    const a = this.a, d = dist(a.x, a.y, t.x, t.y);
    if (coverOnly) {
      const cv = this.coverFrom({ x: t.x, y: t.y, z: 0.9 }, 7);
      if (cv) this.reposition = { x: cv.x, y: cv.y, until: this.w.time + 3, look: { x: t.x, y: t.y }, kind: 'turret' };
      return false;
    }
    const canBlast = (a.op.special === 'concentrated_blast' && a.abilities.special.gun.mag > 0) || (a.equip.id === 'frag' && a.equip.count > 0 && d > 100 && d < 380 && this.nadeT <= 0);
    if (canBlast || t.hp < 260) { aistat('turret:attack'); this.engageDevice(cmd, dt, { kind: 'turret', x: t.x, y: t.y, z: 0.9, hp: t.hp, ref: t }); return true; }
    if (a.equip.id === 'smoke' && a.equip.count > 0 && d < 380 && this.nadeT <= 0 && a.switchT <= 0) {
      const sx = a.x + (t.x - a.x) * 0.55, sy = a.y + (t.y - a.y) * 0.55; this.aimAt(sx, sy);
      if (this.aligned(0.1)) { cmd.grenade = true; this.nadeT = 8; aistat('turret:smoke'); }
      return true;
    }
    if (!this.reposition || this.reposition.kind !== 'turret') {
      const cv = this.coverFrom({ x: t.x, y: t.y, z: 0.9 }, 7);
      if (cv) { this.reposition = { x: cv.x, y: cv.y, until: this.w.time + 4, look: { x: t.x, y: t.y }, kind: 'turret' }; aistat('turret:cover'); }
    }
    return false;
  },
  /* ---------------- dispositivos inimigos ---------------- */
  hostileDevices() {
    const a = this.a, w = this.w, T = a.teamId, out = [];
    for (const d of w.drones) if (!d.dead && d.team !== T) out.push({ kind: d.kind, x: d.x, y: d.y, z: 1.2, hp: d.hp, prio: d.kind === 'falcon' ? 100 : d.nades > 0 ? 85 : 55, ref: d });
    for (const t of w.turrets) if (!t.dead && t.team !== T) out.push({ kind: 'turret', x: t.x, y: t.y, z: 0.9, hp: t.hp, prio: 60, ref: t });
    for (const e of w.emitters) if (!e.dead && e.team !== T) out.push({ kind: 'emitter', x: e.x, y: e.y, z: 0.5, hp: e.hp, prio: 80, ref: e });
    for (const mn of w.mines) if (!mn.dead && !mn.indestructible && mn.team !== T) out.push({ kind: 'mine', x: mn.x, y: mn.y, z: 0.15, hp: mn.hp, prio: 70, ref: mn });
    for (const tp of w.traps) if (!tp.dead && tp.open && tp.team !== T) out.push({ kind: 'trap', x: tp.x, y: tp.y, z: 0.3, hp: tp.hp, prio: 65, ref: tp });
    for (const al of w.alarms) if (!al.dead && al.team !== T) out.push({ kind: 'alarm', x: al.x, y: al.y, z: 0.5, hp: al.hp, prio: 35, ref: al });
    return out;
  },
  deviceTarget() {
    const a = this.a, w = this.w;
    if (this.dev && (this.dev.ref.dead || this.dev.ref.hp <= 0)) this.dev = null;
    if (w.time - (this.devT || -9) < 0.25) return this.dev;
    this.devT = w.time; let best = null, bs = -1e9;
    const explosive = (a.equip.id === 'frag' && a.equip.count > 0) || (a.op.special === 'concentrated_blast' && a.abilities.special.gun.mag > 0);
    for (const dv of this.hostileDevices()) {
      const d = dist(a.x, a.y, dv.x, dv.y); if (d > 700) continue;
      if (dv.kind === 'turret' && dv.hp > 380 && !explosive) continue; // torreta inteira sem explosivo: não troca tiro com ela
      if (this.devIgnore && (this.devIgnore.get(dv.ref) || 0) > w.time) continue; // não conseguiu acertar: desiste por um tempo
      if (!this.seesPoint(dv.x, dv.y, dv.z, 700)) continue;
      const s = dv.prio - d * 0.05; if (s > bs) { bs = s; best = dv; }
    }
    if (best && best !== this.dev && (!this.dev || best.ref !== this.dev.ref)) aistat('device:' + best.kind);
    this.dev = best; return best;
  },
  engageDevice(cmd, dt, dv) {
    const a = this.a, w = this.w, d = dist(a.x, a.y, dv.x, dv.y);
    // progresso: se o dispositivo não perde vida em 3 s, desiste dele por 15 s (evita ficar travado)
    const tr = this.devTrack;
    if (!tr || tr.ref !== dv.ref) this.devTrack = { ref: dv.ref, hp: dv.ref.hp, t: w.time };
    else if (dv.ref.hp < tr.hp - 0.5) { tr.hp = dv.ref.hp; tr.t = w.time; }
    else if (w.time - tr.t > 3) { (this.devIgnore = this.devIgnore || new Map()).set(dv.ref, w.time + 15); this.dev = null; this.devTrack = null; return; }
    if (d < 40) { const ang = Math.atan2(a.y - dv.y, a.x - dv.x); cmd.mx = Math.cos(ang); cmd.my = Math.sin(ang); } // drone em cima: abre distância para mirar
    this.aimAt(dv.x, dv.y); cmd.aimH = dv.z;
    const aligned = this.aligned(0.04 + 10 / Math.max(d, 30));
    if (dv.kind === 'turret' || dv.kind === 'emitter') {
      if (a.op.special === 'concentrated_blast' && a.abilities.special.gun.mag > 0) {
        if (a.slot !== 'vulca') { if (a.switchT <= 0) cmd.special = true; } else if (aligned && a.weapon.cooldown <= 0) cmd.fire = true;
        return;
      }
      if (a.equip.id === 'frag' && a.equip.count > 0 && d > 100 && d < 380 && this.nadeT <= 0 && a.switchT <= 0) { if (aligned) { cmd.grenade = true; this.nadeT = rand(6, 10); } return; }
    }
    if (a.slot !== 'primary' && a.slot !== 'secondary') { cmd.slot = a.weapons.primary ? 'primary' : 'secondary'; return; }
    let def = a.weapon.def;
    if ((def.melee || def.shieldWeapon || (def.id === 'shotgun' && d > 200)) && a.weapons.secondary && a.slot !== 'secondary' && a.weapons.secondary.mag > 0) { cmd.slot = 'secondary'; return; }
    if (def.melee || def.shieldWeapon) return;
    if (a.weapon.mag === 0) { if (!a.weapon.reloading && a.weapon.reserve > 0) cmd.reload = true; return; }
    cmd.ads = d > 150; cmd.crouch = false;
    if (aligned && !a.weapon.reloading) {
      if (def.auto) cmd.fire = true;
      else { this.semiT -= dt; if (this.semiT <= 0) { cmd.fire = true; this.semiT = rand(0.18, 0.3); } }
    }
  },
  /* ---------------- reposicionamento (recuo / emboscada / recarga) ---------------- */
  holdReposition(cmd, dt) {
    const a = this.a, w = this.w, rp = this.reposition;
    if (!rp) return false;
    if (w.time > rp.until || (rp.kind !== 'retreat' && this.objectiveUrgent())) {
      if (rp.kind === 'ambush') this.pushT = w.time + 6;
      this.reposition = null; return false;
    }
    if (rp.kind === 'reload' && a.weapon.mag >= a.weapon.def.mag * 0.8) { this.reposition = null; return false; }
    if (a.op.special === 'medical_support' && this.medic(cmd)) return true;
    const arrived = this.moveTo(cmd, rp.x, rp.y, { tol: 8, run: rp.kind !== 'ambush' });
    const lk = (this.mem && w.time - this.mem.t < 4) ? this.mem : rp.look;
    if (arrived) {
      this.look(lk.x, lk.y); this.lookDist = dist(a.x, a.y, lk.x, lk.y);
      cmd.ads = !AI_CLOSE(a.weapon.def); cmd.crouch = rp.kind !== 'ambush' && this.coverNear();
      const wp = a.weapon; if (!wp.def.projectile && !wp.def.flame && !wp.def.melee && wp.mag < wp.def.mag && wp.reserve > 0 && !wp.reloading) cmd.reload = true;
    }
    return true;
  },
  /** o objetivo exige ação já (o portador precisa plantar, o defensor precisa desarmar) */
  objectiveUrgent() {
    const a = this.a, b = this.w.bomb;
    return (a.side === 'def' && b.state === 'planted') || (a.side === 'atk' && (a.carrying || b.state === 'dropped')) || (a.side === 'atk' && this.w.phase === 'action' && this.w.timer < 30);
  },
  /* ---------------- troca de arma pela distância ---------------- */
  weaponByRange(cmd, d, dt) {
    const a = this.a; this.swapT = (this.swapT || 0) - dt;
    if (this.swapT > 0 || a.action || a.switchT > 0 || (a.slot !== 'primary' && a.slot !== 'secondary')) return;
    const pri = a.weapons.primary, sec = a.weapons.secondary; if (!pri || !sec) return;
    const pr = aiRange(pri.def), sr = aiRange(sec.def), shieldy = pri.def.melee || pri.def.shieldWeapon;
    const secOk = sec.mag + sec.reserve > 0, priOk = pri.mag + pri.reserve > 0;
    let want = null;
    if (a.slot === 'primary') {
      if (secOk && sec.mag > 0 && pri.mag === 0 && d < sr[1] * 1.1) want = 'secondary';                  // sem bala no meio da troca: saca a secundária
      else if (secOk && sec.explosive > 0 && d > 110) want = 'secondary';                                 // Duelo Final carregado
      else if (secOk && sec.mag > 0 && (shieldy ? d > 170 : (AI_CLOSE(pri.def) && d > pr[1] * 1.35 && sr[1] > pr[1]))) want = 'secondary'; // escopeta/escudo: alvo longe demais
    } else if (priOk) {
      if (sec.mag === 0 && pri.mag > 0) want = 'primary';
      else if (sec.explosive > 0 && d > 110) want = null;
      else if (shieldy ? d < 80 : (pri.mag > 0 && (!AI_CLOSE(pri.def) || d < pr[1] * 0.8))) want = 'primary';
    }
    if (want && want !== a.slot) { cmd.slot = want; this.swapT = 1.0; aistat('swap:' + pri.def.id + '>' + want); }
  },
});

/* ============================ 10c AI · UTILITÁRIOS ============================
 * Jogadas planejadas com equipamentos e habilidades fora do combate direto:
 *  - atacantes protegendo o desativador plantado (CALDEIRA-V, TOXIC-Z, FLW-I3,
 *    torreta, trap, mina) e punindo quem tenta desarmar (granada, gás, Trovão...)
 *  - defensores preparando o desarme (fumaça no desativador, luz/frag/gás nos guardas)
 *  - jogadas através de paredes/coberturas contra inimigos conhecidos (Flower-6, TOX-G3)
 * =========================================================================== */
Object.assign(BotBrain.prototype, {
  utility(cmd, dt) {
    const a = this.a, w = this.w;
    if (a.action || a.droneCtl || a.charge) { this.util = null; return false; }
    if (this.util) return this.runUtil(cmd, dt);
    this.utilT = (this.utilT || 0) - dt;
    if (this.utilT > 0 || a.switchT > 0) return false;
    this.utilT = 0.3;
    const plan = this.planUtil();
    if (!plan) return false;
    this.util = Object.assign({ t0: w.time, maxT: 4 }, plan);
    aistat('util:' + a.op.id + ':' + plan.key + (a.side === 'atk' ? ':atk' : ':def') + ':' + w.bomb.state);
    return this.runUtil(cmd, dt);
  },
  runUtil(cmd, dt) {
    const u = this.util, a = this.a, w = this.w;
    if (w.time - u.t0 > u.maxT) { this.util = null; if (u.slot) this.holsterAt = w.time; return false; }
    if (u.walk && !this.moveTo(cmd, u.walk.x, u.walk.y, { tol: 14 })) return true;
    this.aimAt(u.x, u.y); cmd.aimH = u.z != null ? u.z : 0.4;
    if (u.maxD) this.lookDist = Math.min(this.lookDist, u.maxD);
    if (!this.aligned(u.tol || 0.06)) return true;
    if (u.key === 'gun') {
      if (a.slot !== u.slot) { if (a.switchT <= 0 && !u.drawn) { cmd.special = true; u.drawn = true; } return true; }
      if (a.weapon.cooldown <= 0 && a.switchT <= 0) { cmd.fire = true; this.util = null; this.holsterAt = w.time + 0.5; if (u.done) u.done(); }
      return true;
    }
    cmd[u.key] = true; this.util = null; if (u.done) u.done();
    return true;
  },
  planUtil() {
    const a = this.a, w = this.w, m = w.map, b = w.bomb, sp = a.abilities.special, ul = a.abilities.ultimate;
    const id = a.op.special, uid_ = a.op.ultimate, ultOk = ul.ready && ul.ready();
    const eq = a.equip, nade = (type) => eq.id === type && eq.count > 0 && this.nadeT <= (b.state === 'planted' ? 99 : 0); // jogada de objetivo: ignora a espera entre granadas
    const gunOk = (slot) => !!(sp.gun && sp.gun.mag > 0 && sp.slot === slot);
    const lane = (p) => m.los3D(a.x, a.y, 1.6, p.x, p.y, 1.0, 'vision'); // trajetória livre para arremessos
    const mark = (k) => { this.used = this.used || {}; this.used[k] = true; };
    const once = (k) => !(this.used && this.used[k]);
    // ---------------- atacantes com o desativador plantado ----------------
    if (a.side === 'atk' && b.state === 'planted') {
      const dB = dist(a.x, a.y, b.x, b.y), at = { x: b.x, y: b.y };
      const df = this.defuserNear();
      if (df) {
        w.intel[a.teamId].set(df.id, { x: df.x, y: df.y, t: w.time, src: 'heard' });
        if (nade('frag') && dB > 90 && dB < 380 && lane(at)) return { ...at, key: 'grenade', maxD: 380, done: () => { this.nadeT = 6; } };
        if (id === 'tox_g3' && sp.uses > 0 && dB > 90 && dB < 380 && lane(at)) return { ...at, key: 'special' };
        if (uid_ === 'paralyzing_thunder' && ultOk && dB < 340 && lane(at)) return { ...at, key: 'ultimate' };
        if (uid_ === 'shock_wave' && ultOk && dB < 420 && lane(at)) return { ...at, key: 'ultimate' };
        if (id === 'flaming_bloom' && gunOk('flower6') && dB > 120 && dB < 480) return { ...at, key: 'gun', slot: 'flower6' };
        if (id === 'concentrated_blast' && gunOk('vulca') && dB > 110 && dB < 700) return { ...at, key: 'gun', slot: 'vulca', z: 0.6 };
        if (uid_ === 'vant_falcon' && ultOk && !a.droneCtl) return { ...at, key: 'ultimate', tol: 6 };
        if (id === 'cryo_capsule' && sp.uses > 0 && dB > 90 && dB < 360 && lane(at)) return { ...at, key: 'special', maxD: 360 };
      }
      // negação proativa do desarme (uma vez cada)
      if (uid_ === 'thermal_eruption' && ultOk && dB > 80 && dB < 360 && lane(at)) return { ...at, key: 'ultimate', maxD: 360 };
      if (uid_ === 'toxic_z' && ultOk && dB > 70 && dB < 300 && lane(at)) return { ...at, key: 'ultimate' };
      if (uid_ === 'incandescent_plant' && ultOk && dB > 50 && dB < 210 && lane(at)) return { ...at, key: 'ultimate' };
      if (uid_ === 'torret_enger' && ultOk && dB < 320) return { ...at, key: 'ultimate', tol: 1 };
      if (id === 'sonic_trap' && sp.uses > 0 && once('bombTrap')) {
        const ang = Math.atan2(a.y - b.y, a.x - b.x), sx = b.x + Math.cos(ang) * 45, sy = b.y + Math.sin(ang) * 45;
        if (!m.blocksMove(m.tileOf(sx), m.tileOf(sy))) return { ...at, key: 'special', walk: { x: sx, y: sy }, maxT: 6, tol: 1, done: () => mark('bombTrap') };
      }
      if (id === 'shock_mine' && gunOk('trovochok') && once('bombMine') && dB > 90 && dB < 320 && lane(at) && !w.mines.some(x => x.owner === a && dist(x.x, x.y, b.x, b.y) < 110))
        return { ...at, key: 'gun', slot: 'trovochok', maxD: 320, done: () => mark('bombMine') };
    }
    // ---------------- defensores preparando o desarme ----------------
    if (a.side === 'def' && b.state === 'planted') {
      const dB = dist(a.x, a.y, b.x, b.y), at = { x: b.x, y: b.y };
      if (dB < 420) {
        const guards = this.knownEnemiesNear(b.x, b.y, 340, 4);
        if (nade('smoke') && dB > 90 && dB < 380 && lane(at) && once('bombSmoke')) return { ...at, key: 'grenade', maxD: 380, done: () => { mark('bombSmoke'); this.nadeT = 4; } };
        if (guards.length) {
          const g = guards[0], dg = dist(a.x, a.y, g.x, g.y), gat = { x: g.x, y: g.y };
          if (nade('flash') && dg > 110 && dg < 360 && lane(gat)) return { ...gat, key: 'grenade', maxD: 360, done: () => { this.nadeT = 5; this.lookAway = 1.6; } };
          if (nade('frag') && dg > 110 && dg < 380 && lane(gat)) return { ...gat, key: 'grenade', maxD: 380, done: () => { this.nadeT = 6; } };
          if (id === 'cryo_capsule' && sp.uses > 0 && dg > 100 && dg < 360 && lane(gat)) return { ...gat, key: 'special', maxD: 360 };
          if (id === 'tox_g3' && sp.uses > 0 && dg > 100 && dg < 380 && lane(gat)) return { ...gat, key: 'special' };
          if (uid_ === 'shock_wave' && ultOk && dg < 400 && lane(gat)) return { ...gat, key: 'ultimate' };
          if (uid_ === 'paralyzing_thunder' && ultOk && dg < 340 && lane(gat)) return { ...gat, key: 'ultimate' };
          if (uid_ === 'thermal_eruption' && ultOk && dg > 90 && dg < 360 && lane(gat)) return { ...gat, key: 'ultimate', maxD: 360 };
          if (uid_ === 'vant_falcon' && ultOk && !a.droneCtl) return { ...gat, key: 'ultimate', tol: 6 };
          if (id === 'flaming_bloom' && gunOk('flower6') && dg > 140 && dg < 480 && !m.los3D(a.x, a.y, 1.5, g.x, g.y, 1.0)) return { ...gat, key: 'gun', slot: 'flower6' };
        }
      }
    }
    // ---------------- através de paredes/coberturas: inimigo conhecido fora de vista ----------------
    if (this.mem && w.time - this.mem.t < 3 && w.time - (this.wallT || -99) > 7 && w.phase === 'action') {
      const mm = this.mem, dm = dist(a.x, a.y, mm.x, mm.y), hidden = !m.los3D(a.x, a.y, 1.5, mm.x, mm.y, 1.0);
      if (id === 'flaming_bloom' && gunOk('flower6') && hidden && dm > 150 && dm < 470) { this.wallT = w.time; return { x: mm.x, y: mm.y, key: 'gun', slot: 'flower6' }; }
      if (id === 'cryo_capsule' && sp.uses > 1 && dm > 110 && dm < 360 && lane(mm)) { this.wallT = w.time; return { x: mm.x, y: mm.y, key: 'special', maxD: 360 }; }
      if (id === 'tox_g3' && sp.uses > 1 && dm > 110 && dm < 380 && lane(mm)) { this.wallT = w.time; return { x: mm.x, y: mm.y, key: 'special', maxD: 380 }; }
    }
    return null;
  },
});

/* ============================ 10d AI · BOLTH ============================
 * DogBrain: inteligência do Bolth. Produz o mesmo comando (emptyCmd) de qualquer
 * agente e reaproveita a navegação dos bots (A* com mapa de perigo, portas,
 * obstáculos, rota recalculada quando o mapa muda). Só "sabe" o que ele mesmo vê
 * ou o que a equipe sabe (marcações, alarmes, avistamentos recentes).
 * Também: bots que treinam o Bolth (Canis ou quem herdou o comando).
 * ======================================================================= */
class DogBrain {
  constructor(a, w) {
    this.a = a; this.w = w; this.path = null; this.pi = 0; this.goalKey = null; this.repathT = 0; this.doorT = 0;
    this.desired = a.aim; this.lostT = 0; this.stuckT = 0; this.last = null; this.chase = 0; this.seenAt = null;
  }
  reset() { this.path = null; this.goalKey = null; this.lostT = 0; this.chase = 0; this.seenAt = null; }
  danger() { return this.w.dangerFor(this.a.teamId, false, false); }
  look(x, y) { this.desired = Math.atan2(y - this.a.y, x - this.a.x); }
  moveTo(cmd, gx, gy, opts) { return BotBrain.prototype.moveTo.call(this, cmd, gx, gy, opts); }
  /** um inimigo é conhecido se o cão o vê, se o treinador o vê ou se a equipe o avistou há instantes */
  known(b, fresh = 0.6) {
    const d = this.a, t = d.trainer();
    if (!b || b.state !== 'alive' || b.teamId === d.teamId) return null;
    if (d.visible.has(b.id) || (t && t.visible.has(b.id))) return { x: b.x, y: b.y, see: true };
    const i = this.w.intel[d.teamId].get(b.id); if (i && this.w.time - i.t < fresh) return { x: i.x, y: i.y, see: false };
    return null;
  }
  /** escolhe um novo treinador quando o atual é eliminado */
  pickTrainer() {
    const d = this.a, W = this.w; let t = d.trainer();
    if (t && t.state !== 'dead') return t;
    let best = null, bd = 1e9;
    for (const b of W.agents) if (!b.pet && b.teamId === d.teamId && b.state === 'alive') { const dd = dist(d.x, d.y, b.x, b.y); if (dd < bd) { bd = dd; best = b; } }
    if (best) { d.trainerId = best.id; d.setMode('follow'); W.emit({ type: 'dogTrainer', a: d, b: best }); }
    return best;
  }
  think(dt) {
    const d = this.a, W = this.w, cmd = emptyCmd();
    this.repathT -= dt; this.doorT -= dt;
    if (d.state !== 'alive' || W.phase === 'ended') return this.finish(cmd, dt);
    if (d.elite) this.repathT = Math.min(this.repathT, 0.5); // Comando de Elite: resposta imediata
    const t = this.pickTrainer();
    if (d.holdId) { this.look(...this.posOf(d.holdId)); return this.finish(cmd, dt); } // prendendo: o combate cuida da mordida
    // treinador incapacitado: fica por perto e defende quem chegar (a não ser que tenha outra ordem)
    if (t && t.state === 'down' && (d.mode === 'follow' || d.mode === 'shield')) return this.protect(cmd, dt, t);
    switch (d.mode) {
      case 'shield': this.shield(cmd, dt, t); break;
      case 'attack': this.attack(cmd, dt, t); break;
      case 'guard': this.guard(cmd, dt); break;
      case 'return': if (!t || this.moveTo(cmd, t.x, t.y, { tol: 46, run: true })) d.setMode('follow'); else cmd.sprint = true; break;
      default: this.follow(cmd, dt, t);
    }
    return this.finish(cmd, dt);
  }
  posOf(id) { const b = this.w.agentById(id); return b ? [b.x, b.y] : [this.a.x + Math.cos(this.a.aim), this.a.y + Math.sin(this.a.aim)]; }
  /** persegue e morde o alvo; devolve false quando perdeu o alvo de vez */
  pursue(cmd, dt, b, giveUp = 4.5) {
    const d = this.a, k = this.known(b);
    if (!b || b.state !== 'alive') return false;
    if (k) { this.seenAt = { x: k.x, y: k.y }; this.lostT = 0; } else this.lostT += dt;
    if (!this.seenAt || this.lostT > giveUp) return false;
    const dd = dist(d.x, d.y, b.x, b.y);
    if (k && dd <= BOLTH.REACH) { this.look(b.x, b.y); if (d.canBite(b)) d.startBite(b); cmd.mx = (b.x - d.x) / (dd || 1) * 0.2; cmd.my = (b.y - d.y) / (dd || 1) * 0.2; return true; }
    const arrived = this.moveTo(cmd, this.seenAt.x, this.seenAt.y, { tol: k ? 14 : 20, run: true });
    if (!k && arrived) this.lostT += dt * 4; // chegou onde o viu por último e não o encontrou
    // sem rota até o alvo: desiste mais rápido
    if (this.path && this.path.length === 0 && dd > 60) this.lostT += dt * 2;
    if (k && dd < 90) this.look(b.x, b.y);
    cmd.sprint = true;
    return true;
  }
  follow(cmd, dt, t) {
    const d = this.a, W = this.w;
    if (!t) { this.idle(cmd); return; }
    // alguém feriu o treinador: persegue (se for possível detectá-lo)
    if (!this.chase && t.lastHitBy && W.time - (t.lastHitT || -9) < 1.2 && t.lastHitBy.teamId !== d.teamId && this.known(t.lastHitBy)) { this.chase = t.lastHitBy.id; this.lostT = 0; this.seenAt = null; }
    if (this.chase) {
      const b = W.agentById(this.chase);
      if (this.pursue(cmd, dt, b, 3.5) && dist(d.x, d.y, t.x, t.y) < 900) return;
      this.chase = 0; this.seenAt = null; this.path = null;
    }
    // ao lado do treinador, um pouco atrás (sem bloquear portas)
    const side = (d.id % 2 ? 1 : -1), ang = t.aim + Math.PI * 0.75 * side;
    const gx = t.x + Math.cos(ang) * 34, gy = t.y + Math.sin(ang) * 34, far = dist(d.x, d.y, t.x, t.y);
    if (far > 52) { this.moveTo(cmd, W.map.walkable(t.x, t.y, gx, gy) ? gx : t.x, W.map.walkable(t.x, t.y, gx, gy) ? gy : t.y, { tol: 12, run: far > 130 }); }
    else { this.desired = t.aim; if (t.moveSpeed < 5 && far < 30) { cmd.mx = (d.x - t.x) * 0.02; cmd.my = (d.y - t.y) * 0.02; } }
  }
  shield(cmd, dt, t) {
    const d = this.a, W = this.w;
    if (!t || t.state !== 'alive') { this.follow(cmd, dt, t); return; }
    cmd.crouch = true;
    // à frente do treinador, na direção da mira dele, com a máscara voltada para lá
    let gx = t.x + Math.cos(t.aim) * 30, gy = t.y + Math.sin(t.aim) * 30;
    if (!W.map.walkable(t.x, t.y, gx, gy)) { gx = t.x + Math.cos(t.aim) * 18; gy = t.y + Math.sin(t.aim) * 18; }
    const dd = dist(d.x, d.y, gx, gy);
    if (dist(d.x, d.y, t.x, t.y) > 90) { cmd.crouch = false; this.moveTo(cmd, t.x, t.y, { tol: 30, run: true }); return; }
    if (dd > 4) { const k = Math.min(1, dd / 14); cmd.mx = (gx - d.x) / dd * k; cmd.my = (gy - d.y) / dd * k; }
    this.desired = t.aim;
  }
  attack(cmd, dt, t) {
    const d = this.a, b = this.w.agentById(d.tgtId);
    if (!this.pursue(cmd, dt, b, 5)) { d.setMode('follow'); this.w.emit({ type: 'dogLost', a: d, b: t }); }
  }
  guard(cmd, dt) {
    const d = this.a, W = this.w;
    if (this.chase) {
      const b = W.agentById(this.chase);
      if (this.pursue(cmd, dt, b, 2.5) && dist(d.gx, d.gy, d.x, d.y) < 520) return;
      this.chase = 0; this.seenAt = null; this.path = null;
    }
    // inimigos que entram no alcance (e que o cão consegue ver)
    let best = null, bd = BOLTH.GUARD_R;
    for (const id of d.visible) { const b = W.agentById(id); if (!b || b.state !== 'alive') continue; const dd = dist(d.gx, d.gy, b.x, b.y); if (dd < bd) { bd = dd; best = b; } }
    if (best) { this.chase = best.id; this.lostT = 0; this.seenAt = { x: best.x, y: best.y }; this.pursue(cmd, dt, best, 2.5); return; }
    if (this.moveTo(cmd, d.gx, d.gy, { tol: 10, run: dist(d.x, d.y, d.gx, d.gy) > 140 })) this.idle(cmd);
  }
  protect(cmd, dt, t) {
    const d = this.a, W = this.w;
    let best = null, bd = 230;
    for (const id of d.visible) { const b = W.agentById(id); if (!b || b.state !== 'alive') continue; const dd = dist(t.x, t.y, b.x, b.y); if (dd < bd) { bd = dd; best = b; } }
    if (best) { this.pursue(cmd, dt, best, 1.5); return this.finish(cmd, dt); }
    if (dist(d.x, d.y, t.x, t.y) > 36) this.moveTo(cmd, t.x, t.y, { tol: 26, run: true }); else this.idle(cmd);
    return this.finish(cmd, dt);
  }
  idle(cmd) { this.desired += Math.sin(this.w.time * 0.7 + this.a.id) * 0.01; }
  finish(cmd, dt) {
    const d = this.a;
    // travado em algo: força nova rota
    if (Math.hypot(cmd.mx, cmd.my) > 0.3 && d.moveSpeed < 8) { this.stuckT += dt; if (this.stuckT > 0.8) { this.path = null; this.repathT = 0; this.stuckT = 0; cmd.mx += rand(-0.6, 0.6); cmd.my += rand(-0.6, 0.6); } } else this.stuckT = 0;
    const a = this.desired != null ? this.desired : d.aim;
    cmd.aimX = d.x + Math.cos(a) * 100; cmd.aimY = d.y + Math.sin(a) * 100; cmd.aimH = d.body.aim;
    return cmd;
  }
}

/* ---------- bots treinadores: convocam o Bolth, mandam atacar e usam o Comando de Elite ---------- */
Object.assign(BotBrain.prototype, {
  dogPlan(cmd) {
    const a = this.a, W = this.w;
    if (a.heldT > 0) { cmd.interact = !a._fPrev; return; } // preso pelo Bolth inimigo: chuta para se soltar
    if (a.state !== 'alive' || W.phase === 'ended') return;
    if (a.op.special === 'war_companion' && a.abilities.special.ready() && !a.action && (W.phase === 'action' || W.timer < 8)) cmd.special = true;
    const d = W.agents.find(x => x.pet && x.state === 'alive' && x.trainerId === a.id); if (!d) return;
    const t = this.target;
    if (t && t.state === 'alive' && d.mode === 'follow' && !d.holdId && dist(d.x, d.y, t.x, t.y) < 520 && W.time > (this.dogCmdT || 0)) {
      cmd.dogCmd = 3; cmd.dogX = t.x; cmd.dogY = t.y; this.dogCmdT = W.time + 2.5;
      if (a.op.ultimate === 'elite_command' && a.abilities.ultimate.ready() && Math.random() < 0.35) cmd.ultimate = true;
    }
    if (d.mode === 'attack' && a.state === 'alive' && a.hp < a.maxHp * 0.35 && !t && W.time > (this.dogCmdT || 0)) { cmd.dogCmd = 5; this.dogCmdT = W.time + 3; }
  },
});

/* ============================ 11 WORLD ============================
 * Estado completo de UMA rodada + gerenciamento de fases:
 *   prep (15 s) -> action (3 min) -> planted (35 s) -> ended
 * Recebe comandos por agente; emite eventos para render/áudio/HUD.
 * ================================================================= */
class World {
  constructor(match) {
    this.match = match; this.map = new GameMap();
    this.agents = []; this.projectiles = []; this.smokes = []; this.fires = []; this.alarms = [];
    this.auras = []; this.pulses = []; this.noises = []; this.events = []; this.killfeed = [];
    this.footprints = []; this.snakes = []; this.mines = []; this.heats = []; this.drones = []; this.turrets = []; this.wires = []; this.boxes = []; this.traps = []; this.emitters = []; this.pjets = []; this.incinerators = []; this.cryos = [];
    this.time = 0; this.phase = 'prep'; this.timer = CONFIG.ROUND.prep;
    this.bomb = { state: 'carried', carrier: null, x: 0, y: 0, timer: 0, site: null, beep: 0 };
    this.result = null; this.endT = 0; this.visT = 0;
    this.intel = { alfa: new Map(), omega: new Map() };
    this.attackSpawn = pick(this.map.attackSpawns);
    this.targetSite = pick(this.map.sites);   // plano dos bots atacantes
    this.spawn();
  }
  emit(ev) { this.events.push(ev); }
  noise(x, y, r, src) { this.noises.push({ x, y, r, src, team: src ? src.teamId : null, t: this.time }); }
  sideTeam(side) { return this.match.teamOfSide(side); }
  spawn() {
    const map = this.map, T = map.T, z = this.attackSpawn;
    const defSpots = shuffle(map.defendSpawns.slice());
    let di = 0;
    for (const p of this.match.participants) {
      p.round = { kills: 0, deaths: 0, damage: 0, downs: 0 };
      const side = this.match.sideOf(p.teamId);
      const a = new Agent(this, p, side);
      if (side === 'atk') {
        for (let k = 0; k < 50; k++) { const x = z.x + rand(12, z.w - 12), y = z.y + rand(12, z.h - 12); if (!map.blocksMove(map.tileOf(x), map.tileOf(y)) && !this.agents.some(b => dist(b.x, b.y, x, y) < 26)) { a.x = x; a.y = y; break; } a.x = x; a.y = y; }
        a.aim = Math.atan2(19 * T - a.y, 28 * T - a.x);
      } else {
        const [tx, ty] = defSpots[di++ % defSpots.length]; a.x = (tx + 0.5) * T + rand(-4, 4); a.y = (ty + 0.5) * T + rand(-4, 4); a.aim = rand(0, TAU);
      }
      a.cmd.aimX = a.x + Math.cos(a.aim) * 100; a.cmd.aimY = a.y + Math.sin(a.aim) * 100;
      this.agents.push(a);
    }
    const atk = this.agents.filter(a => a.side === 'atk');
    const carrier = atk.find(a => a.isHuman) || pick(atk);
    if (carrier) { carrier.carrying = true; this.bomb.carrier = carrier; }
    for (const a of this.agents) if (!a.isHuman || CONFIG.AUTOPLAY) a.brain = new BotBrain(a, this);
    // Bolth continua na partida enquanto estiver vivo: volta ao lado do Canis em cada rodada
    for (const p of this.match.participants) if (p.bolth && p.bolth.state === 'alive') { const o = this.agents.find(a => a.pid === p.id); if (o) this.spawnDog(o); }
  }
  /* --------------------------- Bolth (cão do Canis) --------------------------- */
  dogOf(p) { return p ? this.agents.find(a => a.pet && a.petOf === p.id) : null; }
  spawnDog(owner) {
    if (this.dogOf(owner.p)) return null;
    const p = owner.p, z = { kills: 0, deaths: 0, damage: 0, downs: 0 };
    const pp = { id: 'bolth_' + p.id, name: 'Bolth', isHuman: false, teamId: p.teamId, operatorId: 'bolth', loadout: { primary: null, secondary: 'pistol', equipment: 'smoke' }, round: z, total: { ...z } };
    const d = new Dog(this, owner, pp), m = this.map;
    let best = null;
    for (let k = 0; k < 16 && !best; k++) {
      const ang = owner.aim + Math.PI + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5, r = 26 + (k > 8 ? 10 : 0), x = owner.x + Math.cos(ang) * r, y = owner.y + Math.sin(ang) * r;
      if (!m.blocksMove(m.tileOf(x), m.tileOf(y)) && m.walkable(owner.x, owner.y, x, y)) best = [x, y];
    }
    [d.x, d.y] = best || [owner.x, owner.y]; d.aim = owner.aim; d.resolve();
    d.cmd.aimX = d.x + Math.cos(d.aim) * 100; d.cmd.aimY = d.y + Math.sin(d.aim) * 100;
    this.agents.push(d);
    this.emit({ type: 'dogSummon', a: d, owner });
    return d;
  }
  /** comando do treinador (validado aqui, na autoridade da partida) */
  dogCommand(a, c) {
    const d = this.agents.find(x => x.pet && x.state === 'alive' && x.trainerId === a.id); if (!d || a.state === 'dead') return;
    const k = c.dogCmd, mode = BOLTH_MODES[k - 1]; if (!mode) return;
    if (mode === 'attack') {
      let best = null, bd = 80;
      for (const b of this.agents) {
        if (b.teamId === a.teamId || b.state !== 'alive') continue;
        const known = a.visible.has(b.id) || d.visible.has(b.id) || (b.marked > 0 && b.markedTeam === a.teamId);
        const dd = dist(b.x, b.y, c.dogX, c.dogY); if (known && dd < bd) { bd = dd; best = b; }
      }
      if (!best) { this.emit({ type: 'deny', a, msg: 'Aponte para um inimigo visível' }); return; }
      d.setMode('attack', { tgtId: best.id });
    } else if (mode === 'guard') {
      const m = this.map, tx = m.tileOf(c.dogX), ty = m.tileOf(c.dogY);
      if (!m.inside(tx, ty) || m.blocksMove(tx, ty)) { this.emit({ type: 'deny', a, msg: 'Escolha um lugar livre no chão' }); return; }
      d.setMode('guard', { x: c.dogX, y: c.dogY });
    } else d.setMode(mode);
    this.emit({ type: 'dogCmd', a, d, mode });
  }
  /* --------------------------- tick --------------------------- */
  step(dt, cmds) {
    this.time += dt;
    const R = CONFIG.ROUND;
    if (this.phase === 'prep') { this.timer -= dt; if (this.timer <= 0) { this.phase = 'action'; this.timer = R.action; this.emit({ type: 'phase', phase: 'action' }); } }
    else if (this.phase === 'action') { this.timer -= dt; if (this.timer <= 0) { this.timer = 0; this.end('def', 'Tempo esgotado sem plantio'); } }
    else if (this.phase === 'planted') {
      this.timer = Math.max(0, this.timer - dt); // relógio principal pode esgotar: o desativador continua
      const b = this.bomb; b.timer -= dt; b.beep -= dt;
      if (b.beep <= 0) { b.beep = b.timer > 10 ? 1 : b.timer > 4 ? 0.5 : 0.22; this.emit({ type: 'beep', x: b.x, y: b.y }); }
      if (b.timer <= 0) { this.emit({ type: 'activated', x: b.x, y: b.y }); this.end('atk', 'Desativador ativado'); }
    } else if (this.phase === 'ended') this.endT -= dt;

    for (const a of this.agents) {
      let c = cmds.get(a.id) || (a.brain ? a.brain.think(dt) : emptyCmd());
      if (c.dogCmd && this.phase !== 'ended') this.dogCommand(a, c);
      if (this.phase === 'ended') { c = Object.assign(emptyCmd(), { aimX: c.aimX, aimY: c.aimY, crouch: a.posture === 'crouch' }); }
      if (this.lagComp && c.fire && a.isHuman && !a.brain) this.lagComp(a, c, dt); // multiplayer: compensação de latência
      else a.update(c, dt);
    }
    this.separate();
    this.updateProjectiles(dt);
    this.updateSnakes(dt);
    this.updateFieldsEx(dt);
    this.updateDrones(dt);
    this.updateEnger(dt);
    if (this.footprints.length > 1500 || (this.footprints.length && this.time - this.footprints[0].t > 25)) this.footprints = this.footprints.filter(f => this.time - f.t < 25).slice(-1500);
    this.updateFields(dt);
    this.visT -= dt; if (this.visT <= 0) { this.visT = 0.1; this.updateVisibility(); }
    for (const a of this.agents) a.dmgDirs = a.dmgDirs.filter(d => (d.t -= dt) > 0);
    this.noises = this.noises.filter(n => this.time - n.t < 0.6);
    this.killfeed = this.killfeed.filter(k => this.time - k.t < 7);
    this.checkWin();
  }
  separate() {
    const L = this.agents;
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j]; if (a.state !== 'alive' || b.state !== 'alive' || a.vault || b.vault) continue;
      const d = dist(a.x, a.y, b.x, b.y), m = CONFIG.RADIUS * 1.8;
      if (d < m && d > 0.01) { const k = (m - d) / 2 / d; const dx = (a.x - b.x) * k, dy = (a.y - b.y) * k; a.x += dx; a.y += dy; b.x -= dx; b.y -= dy; a.resolve(); b.resolve(); }
    }
  }
  frozen(a) { return false; }
  restrictPrep(a) {
    if (this.phase !== 'prep' || a.side !== 'atk') return;
    const z = this.attackSpawn; a.x = clamp(a.x, z.x - 24, z.x + z.w + 24); a.y = clamp(a.y, z.y - 24, z.y + z.h + 24); a.resolve();
  }
  updateFields(dt) {
    for (const s of this.smokes) { s.t -= dt; s.r = Math.min(s.rMax, s.r + dt * 110); }
    this.smokes = this.smokes.filter(s => s.t > 0);
    for (const f of this.fires) {
      f.t -= dt;
      for (const b of this.agents) {
        if (b.state === 'dead' || (b.teamId === f.team && !CONFIG.FRIENDLY_FIRE)) continue;
        if (dist2(b.x, b.y, f.x, f.y) < (f.r + 6) ** 2) { this.applyDamage(b, 25 * dt, f.owner, { region: 'torso', weapon: 'inferno' }); b.burnT = Math.max(b.burnT, 1.5); b.burnBy = f.owner; }
      }
    }
    this.fires = this.fires.filter(f => f.t > 0);
    for (const au of this.auras) { if (au.owner.state === 'dead') au.t = 0; au.x = au.owner.x; au.y = au.owner.y; au.t -= dt; au.active = au.t > 0; }
    this.auras = this.auras.filter(a => a.t > 0);
    for (const p of this.pulses) {
      p.t -= dt;
      for (const b of this.agents) if (b.alive && !b.eclipse && b.teamId !== p.team && b.moveSpeed > 20 && dist2(b.x, b.y, p.x, p.y) < p.r * p.r) { b.marked = 6; b.markedTeam = p.team; this.intel[p.team].set(b.id, { x: b.x, y: b.y, t: this.time, src: 'mark' }); }
    }
    this.pulses = this.pulses.filter(p => p.t > 0);
    for (const b of this.agents) if (b.marked > 0) this.intel[b.markedTeam].set(b.id, { x: b.x, y: b.y, t: this.time, src: 'mark' });
    for (const al of this.alarms) {
      al.cool -= dt; al.ping -= dt;
      if (al.jamT > 0) { al.jamT -= dt; continue; } // travado pela mina do Choker
      if (al.cool > 0) continue;
      for (const b of this.agents) {
        if (!b.alive || b.eclipse || b.teamId === al.team || b.moveSpeed < 30) continue;
        if (dist2(b.x, b.y, al.x, al.y) < al.r * al.r) {
          al.cool = 1.2; al.ping = 2.5; this.intel[al.team].set(b.id, { x: b.x, y: b.y, t: this.time, src: 'alarm' });
          this.emit({ type: 'alarm', al, team: al.team, x: al.x, y: al.y }); break;
        }
      }
    }
    this.alarms = this.alarms.filter(a => !a.dead);
    // Visão por Movimento (Vigia)
    for (const a of this.agents) {
      const mv = a.abilities.special; a.motionSeen = null;
      if (!(mv instanceof ABILITY_IMPL.motion_vision) || !mv.on) continue;
      a.motionSeen = [];
      for (const b of this.agents) {
        if (!b.alive || b.eclipse || b.teamId === a.teamId || b.moveSpeed < 20) continue;
        const d = dist(a.x, a.y, b.x, b.y); if (d > 760) continue;
        if (Math.abs(angDiff(a.aim, Math.atan2(b.y - a.y, b.x - a.x))) > 1.15) continue;
        a.motionSeen.push(b); this.intel[a.teamId].set(b.id, { x: b.x, y: b.y, t: this.time, src: 'motion' });
      }
    }
  }
  smokeBlocks(ax, ay, bx, by) {
    for (const s of this.smokes) {
      if (s.r < 24) continue; const rr = s.r * 0.82 * (s.t < 1.5 ? s.t / 1.5 : 1);
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
      const t = clamp(((s.x - ax) * dx + (s.y - ay) * dy) / L2, 0, 1);
      if (dist2(ax + dx * t, ay + dy * t, s.x, s.y) < rr * rr) return true;
    }
    return false;
  }
  canSee(a, b) {
    const e = a.eye(), c = b.hitCenter(); const d = dist(e.x, e.y, c.x, c.y);
    const vr = a.blurT > 0 ? 170 : a.blackHazeT > 0 ? 300 : a.sonicT > 0 ? 360 : a.toxHazeT > 0 ? 380 : a.hazeT > 0 ? 420 : a.heatHazeT > 0 ? 520 : CONFIG.VIEW_RANGE;
    if (d > vr) return false;
    if (b.eclipse && a.droneCtl && !a.droneCtl.dead) return false; // Eclipse: invisível para drones
    const ca = b.camoAlpha ? b.camoAlpha() : 1;
    if (ca < 1 && !a.isHuman && d > 100) return false; // camuflagem: bots só percebem de perto
    if (!a.isHuman && d > 90 && Math.abs(angDiff(a.aim, Math.atan2(c.y - e.y, c.x - e.x))) > CONFIG.AI_FOV / 2) return false;
    if (this.smokeBlocks(e.x, e.y, c.x, c.y)) return false;
    const m = this.map, h = b.body.h;
    return m.los3D(e.x, e.y, e.z, c.x, c.y, h - 0.12) || m.los3D(e.x, e.y, e.z, c.x, c.y, h * 0.55);
  }
  updateVisibility() {
    for (const a of this.agents) {
      a.visible.clear(); if (a.state === 'dead' || a.blindT > 0.5) continue;
      for (const b of this.agents) {
        if (b.teamId === a.teamId || b.state === 'dead') continue;
        if (this.canSee(a, b)) { a.visible.add(b.id); this.intel[a.teamId].set(b.id, { x: b.x, y: b.y, t: this.time, src: 'seen' }); }
      }
    }
    for (const [, m] of Object.entries(this.intel)) for (const [k, v] of m) if (this.time - v.t > 12) m.delete(k);
  }
  teamHasOtherUp(b) { return this.agents.some(a => a !== b && !a.pet && a.teamId === b.teamId && a.state === 'alive'); }
  /* --------------------------- interações (F) --------------------------- */
  findInteraction(a) {
    if (a.state !== 'alive') return null;
    if (a.heldT > 0) return { type: 'kick', label: 'Chutar o Bolth para se soltar' };
    if (a.pet) return this.findDoor(a);
    const atk = a.side === 'atk', b = this.bomb, map = this.map;
    if (atk && b.state === 'dropped' && dist(a.x, a.y, b.x, b.y) < 30) return { type: 'pickup', label: 'Recolher desativador' };
    for (const bx of this.boxes) if (bx.team === a.teamId && dist(a.x, a.y, bx.x, bx.y) < 36) return bx.used.has(a.id) ? { type: 'none', label: 'Caixa já usada por você' } : { type: 'resupply', box: bx, label: 'Reabastecer munição e equipamentos' };
    if (!atk && b.state === 'planted' && dist(a.x, a.y, b.x, b.y) < 42) return { type: 'defuse', need: CONFIG.ROUND.defuse, label: 'Desarmar desativador' };
    if (atk && a.carrying && this.phase === 'action') { const s = map.siteAt(a.x, a.y); if (s) return { type: 'plant', need: CONFIG.ROUND.plant, label: `Plantar desativador (${s.id})`, site: s }; }
    for (const o of this.agents) if (o !== a && !o.pet && o.teamId === a.teamId && o.state === 'down' && dist(a.x, a.y, o.x, o.y) < 34) return { type: 'revive', need: CONFIG.ROUND.revive, target: o, label: `Reanimar ${o.op.name}` };
    if (a.carrying && atk && this.phase === 'prep') { /* sem plantio na preparação */ }
    const tx0 = map.tileOf(a.x), ty0 = map.tileOf(a.y); let best = null, bd = 1e9; const T = map.T;
    for (let ty = ty0 - 1; ty <= ty0 + 1; ty++) for (let tx = tx0 - 1; tx <= tx0 + 1; tx++) {
      if (!map.inside(tx, ty)) continue;
      const cx = clamp(a.x, tx * T, tx * T + T), cy = clamp(a.y, ty * T, ty * T + T); let d = dist(a.x, a.y, cx, cy);
      if (d > CONFIG.RADIUS + 14) continue;
      const ctr = map.center(tx, ty); d += Math.abs(angDiff(a.aim, Math.atan2(ctr.y - a.y, ctr.x - a.x))) * 6;
      if (map.iced(tx, ty)) continue; // porta/vão congelado pelo CRYO-X
      const o = map.objAt(tx, ty); let cand = null;
      const occupied = this.agents.some(q => q.alive && Math.abs(q.x - ctr.x) < T / 2 + CONFIG.RADIUS - 2 && Math.abs(q.y - ctr.y) < T / 2 + CONFIG.RADIUS - 2);
      if (o === OB.BARRICADE && atk) cand = { type: 'break', need: 1.2, tile: [tx, ty], label: 'Quebrar barricada' };
      else if (!atk && a.barricades > 0 && map.arch.has(map.idx(tx, ty)) && o === OB.NONE && !occupied) cand = { type: 'barricade', need: 1.5, tile: [tx, ty], label: `Barricar vão (${a.barricades})` };
      else if (o === OB.DOOR && !map.st(tx, ty).broken) { const s = map.st(tx, ty); cand = { type: 'door', tile: [tx, ty], label: s.open ? 'Fechar porta' : 'Abrir porta', occupied, barricadable: !atk && a.barricades > 0 && s.open && !occupied }; if (cand.barricadable) cand.label += ' · segure para barricar'; }
      if (cand && d < bd) { bd = d; best = cand; }
    }
    return best;
  }
  /** o cão só abre/fecha portas */
  findDoor(a) {
    const map = this.map, T = map.T, tx0 = map.tileOf(a.x), ty0 = map.tileOf(a.y);
    for (let ty = ty0 - 1; ty <= ty0 + 1; ty++) for (let tx = tx0 - 1; tx <= tx0 + 1; tx++) {
      if (!map.inside(tx, ty) || map.objAt(tx, ty) !== OB.DOOR || map.st(tx, ty).broken || map.iced(tx, ty)) continue;
      const cx = clamp(a.x, tx * T, tx * T + T), cy = clamp(a.y, ty * T, ty * T + T); if (dist(a.x, a.y, cx, cy) > CONFIG.RADIUS + 14) continue;
      const ctr = map.center(tx, ty), occupied = this.agents.some(q => q.alive && Math.abs(q.x - ctr.x) < T / 2 + CONFIG.RADIUS - 2 && Math.abs(q.y - ctr.y) < T / 2 + CONFIG.RADIUS - 2);
      return { type: 'door', tile: [tx, ty], label: '', occupied };
    }
    return null;
  }
  /** preso pela mandíbula do Bolth: F chuta o cão (2 chutes soltam) */
  kickDog(a) {
    const d = this.agentById(a.heldBy); if (!d || d.state !== 'alive' || this.time < (a.kickAt || 0)) return;
    a.kickAt = this.time + 0.55; this.emit({ type: 'punch', a, x: d.x, y: d.y });
    this.applyDamage(d, BOLTH.KICK_DMG, a, { region: 'torso', weapon: 'kick', melee: true, kick: true });
    if (d.holdId !== a.id) { const ang = Math.atan2(d.y - a.y, d.x - a.x); d.push = { vx: Math.cos(ang) * 260, vy: Math.sin(ang) * 260, t: 0.2 }; }
  }
  handleInteract(a, cmd, dt) {
    if (a.heldT > 0 && a.state === 'alive') {
      const h = !!cmd.interact, pr = h && !a._fPrev; a._fPrev = h; a.fHold = 0;
      if (a.isHuman) a.prompt = this.findInteraction(a);
      if (a.action) this.cancelAction(a);
      if (pr) this.kickDog(a);
      return;
    }
    const held = cmd.interact && a.state === 'alive' && !(a.knockT > 0) && !(a.stunT > 0);
    const pressed = held && !a._fPrev, released = !held && a._fPrev;
    a._fPrev = held;
    if (a.isHuman) a.prompt = a.action ? null : this.findInteraction(a);
    if (a.action) {
      if (!held || !this.actionValid(a)) this.cancelAction(a);
      else { a.action.t += dt; if (a.action.t >= a.action.need) this.completeAction(a); }
      return;
    }
    if (held) a.fHold = (a.fHold || 0) + dt;
    if (!held && !released) { a.fHold = 0; return; }
    const t = this.findInteraction(a);
    if (!t) { if (!held) a.fHold = 0; return; }
    if (t.type === 'pickup') { if (pressed) this.pickupBomb(a); }
    else if (t.type === 'resupply') { if (pressed) this.resupply(a, t.box); }
    else if (t.type === 'none') { }
    else if (t.type === 'door') {
      if (t.barricadable && held && a.fHold > 0.32) this.startAction(a, { type: 'barricade', need: 1.5, tile: t.tile, label: 'Barricando porta' });
      else if (released && a.fHold <= 0.32) this.toggleDoor(a, t.tile, t.occupied);
    }
    else if (pressed) this.startAction(a, t);
    if (!held) a.fHold = 0;
  }
  startAction(a, t) { a.action = { ...t, t: 0, cancelOnMove: true }; a.running = false; this.emit({ type: 'actionStart', a, kind: t.type }); }
  cancelAction(a) { if (a.action) { this.emit({ type: 'actionCancel', a, kind: a.action.type }); a.action = null; } }
  actionValid(a) {
    const ac = a.action; if (a.state !== 'alive') return false;
    if (ac.type === 'plant') return this.phase === 'action' && a.carrying && this.map.siteAt(a.x, a.y);
    if (ac.type === 'defuse') return this.bomb.state === 'planted';
    if (ac.type === 'revive') return ac.target.state === 'down' && dist(a.x, a.y, ac.target.x, ac.target.y) < 40;
    if (ac.type === 'break') return this.map.objAt(...ac.tile) === OB.BARRICADE;
    if (ac.type === 'barricade') return this.map.canBarricade(...ac.tile) && a.barricades > 0;
    return true;
  }
  completeAction(a) {
    const ac = a.action; a.action = null; const map = this.map;
    if (ac.type === 'plant') {
      const s = map.siteAt(a.x, a.y);
      Object.assign(this.bomb, { state: 'planted', x: a.x, y: a.y, timer: CONFIG.ROUND.fuse, site: s, carrier: null, plantedBy: a, beep: 0 });
      a.carrying = false; this.phase = 'planted';
      this.emit({ type: 'planted', a, site: s }); a.ult = Math.min(100, a.ult + 15);
    } else if (ac.type === 'defuse') {
      this.bomb.state = 'defused'; this.emit({ type: 'defused', a }); this.end('def', 'Desativador desarmado');
    } else if (ac.type === 'revive') { ac.target.revive(25); }
    else if (ac.type === 'break') { map.destroyTile(...ac.tile, this); }
    else if (ac.type === 'barricade') { map.placeBarricade(...ac.tile); a.barricades--; this.emit({ type: 'barricaded', a }); }
  }
  toggleDoor(a, [tx, ty], occupied) {
    const s = this.map.st(tx, ty); if (!s || s.broken) return;
    if (s.open && occupied) { this.emit({ type: 'deny', a, msg: 'Há alguém na porta' }); return; }
    s.open = !s.open; this.map.version++;
    const c = this.map.center(tx, ty); this.emit({ type: 'door', x: c.x, y: c.y, open: s.open }); this.noise(c.x, c.y, CONFIG.NOISE.door, a);
  }
  pickupBomb(a) { const b = this.bomb; b.state = 'carried'; b.carrier = a; a.carrying = true; this.emit({ type: 'pickup', a }); }
  dropBomb(a) { const b = this.bomb; a.carrying = false; if (b.state !== 'carried') return; Object.assign(b, { state: 'dropped', carrier: null, x: a.x, y: a.y }); this.emit({ type: 'dropped', a }); }
  /* --------------------------- mortes / vitória --------------------------- */
  onDown(b, by, info) {
    if (by && by !== b && by.teamId !== b.teamId) { by.stats.downs++; by.ult = Math.min(100, by.ult + CONFIG.ULT.perKill * 0.5); }
    this.killfeed.push({ t: this.time, by, b, down: true, region: info.region, weapon: info.weapon });
    this.emit({ type: 'down', b, by });
  }
  onDeath(b, by, info, wasDown) {
    b.stats.deaths++;
    const killer = by && by !== b ? by : null;
    if (killer && killer.teamId !== b.teamId && !b.pet) { killer.stats.kills++; killer.ult = Math.min(100, killer.ult + CONFIG.ULT.perKill); }
    this.killfeed.push({ t: this.time, by: killer, b, region: info.region, weapon: info.weapon, bleed: info.bleed });
    this.emit({ type: 'death', b, by: killer, region: info.region });
  }
  checkWin() {
    if (this.phase === 'ended') return;
    const up = side => this.agents.filter(a => a.side === side && !a.pet && a.state === 'alive').length; // o Bolth não conta como sobrevivente
    for (const side of ['atk', 'def']) if (up(side) === 0) for (const a of this.agents) if (a.side === side && a.state === 'down') a.die(a.lastHitBy, { bleed: true });
    const atkUp = up('atk'), defUp = up('def');
    if (defUp === 0) this.end('atk', 'Todos os defensores eliminados');
    else if (atkUp === 0 && this.bomb.state !== 'planted') this.end('def', 'Todos os atacantes eliminados');
  }
  end(side, reason) {
    if (this.phase === 'ended') return;
    this.phase = 'ended'; this.endT = CONFIG.ROUND.endDelay;
    this.result = { side, team: this.sideTeam(side), reason };
    for (const a of this.agents) { a.action = null; }
    this.emit({ type: 'roundEnd', result: this.result });
  }
  agentById(id) { return this.agents.find(a => a.id === id); }
  human() { return this.agents.find(a => a.isHuman); }
}
Object.assign(World.prototype, CombatMixin);

/* ============================ 11b THREAT MAP ============================
 * Mapa de perigo por equipe (custo por tile) usado pelos bots para desviar
 * de fogo, gás, minas, traps, arame, granadas e da linha de visão de torretas.
 * Recalculado no máximo a cada 0,4 s por equipe/variante.
 * Valores >= 14 são perigos temporários dos quais o bot sai; abaixo disso,
 * perigos permanentes (minas, traps, arame, mira de torreta) só encarecem a rota.
 * ====================================================================== */
Object.assign(World.prototype, {
  dangerFor(team, immuneTox, eclipse) {
    const key = team + (immuneTox ? ':t' : '') + (eclipse ? ':e' : '');
    this._danger = this._danger || {};
    const c = this._danger[key];
    if (c && this.time - c.t < 0.4 && c.v === this.map.structVersion) return c.g;
    const m = this.map, W = m.W, H = m.H, T = m.T;
    const g = (c && c.g) || new Float32Array(W * H); g.fill(0);
    const hostile = o => o.team !== team || CONFIG.FRIENDLY_FIRE;
    const disc = (x, y, r, v, losZ) => {
      const r2 = r * r;
      const tx0 = Math.max(0, Math.floor((x - r) / T)), tx1 = Math.min(W - 1, Math.floor((x + r) / T));
      const ty0 = Math.max(0, Math.floor((y - r) / T)), ty1 = Math.min(H - 1, Math.floor((y + r) / T));
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
        const i = ty * W + tx; if (g[i] >= v) continue;
        const cx = (tx + 0.5) * T, cy = (ty + 0.5) * T; if ((cx - x) * (cx - x) + (cy - y) * (cy - y) > r2) continue;
        if (losZ != null && (Math.abs(cx - x) > T || Math.abs(cy - y) > T) && !m.los3D(x, y, losZ, cx, cy, 0.8, 'vision')) continue;
        g[i] = v;
      }
    };
    const line = (x, y, ang, len, w0, w1, v) => {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      for (let s = 0; s <= len; s += 12) disc(x + ca * s, y + sa * s, w0 + (w1 - w0) * (s / Math.max(1, len)), v);
    };
    for (const f of this.fires) if (hostile(f)) disc(f.x, f.y, f.r + 18, 30);
    for (const j of this.pjets) if (hostile(j) && !(j.jamT > 0) && !(j.src && j.src.jamT > 0)) line(j.x, j.y, j.ang, j.len + 12, 20, 20, 70);
    if (!immuneTox) {
      for (const e of this.emitters) if (!e.dead && !(e.jamT > 0) && hostile(e)) line(e.x, e.y, e.ang, e.len + 10, 24, 24 + e.len * 0.22, 40);
      for (const s of this.smokes) if (s.toxic && s.team !== team) disc(s.x, s.y, s.r * 0.9 + 8, 32);
    }
    for (const s of this.smokes) if (s.black && s.team !== team) disc(s.x, s.y, s.r * 0.85, 10);
    for (const h of this.heats) if (h.team !== team) disc(h.x, h.y, h.r, 14);
    for (const c of this.cryos) if (c.team !== team && !(c.jamT > 0)) { disc(c.x, c.y, c.r, 12, 0.6); disc(c.x, c.y, c.core + 6, 24); } // frio: só custo; núcleo: sair
    for (const mn of this.mines) {
      if (mn.dead || mn.team === team) continue;
      if (mn.kind === 'paralyze') disc(mn.x, mn.y, mn.r + 10, 70); else disc(mn.x, mn.y, mn.r, 12, 0.4); // permanentes: só custo de rota (< 14)
    }
    if (!eclipse) for (const tp of this.traps) if (!tp.dead && !(tp.jamT > 0) && tp.team !== team) disc(tp.x, tp.y, tp.open ? 150 : 112, tp.open ? 13 : 10, 0.3);
    for (const w of this.wires) if (!w.dead && w.team !== team) disc(w.x, w.y, w.orient === 'h' ? 50 : 18, 12);
    for (const p of this.projectiles) if (p.kind === 'grenade' && p.type === 'frag' && !p.deploy && !p.dead) disc(p.x, p.y, 195, 55, 0.3);
    if (!eclipse) for (const t of this.turrets) {
      if (t.dead || t.team === team || t.jamT > 0) continue;
      // a linha de visão da torreta (fixa) é calculada uma vez por estado do mapa
      if (!t._los || t._losV !== m.structVersion) {
        const tiles = []; const R = 700, tx0 = Math.max(0, Math.floor((t.x - R) / T)), tx1 = Math.min(W - 1, Math.floor((t.x + R) / T)), ty0 = Math.max(0, Math.floor((t.y - R) / T)), ty1 = Math.min(H - 1, Math.floor((t.y + R) / T));
        for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) { const cx = (tx + 0.5) * T, cy = (ty + 0.5) * T; if ((cx - t.x) ** 2 + (cy - t.y) ** 2 > R * R) continue; if (m.los3D(t.x, t.y, 0.9, cx, cy, 0.8, 'vision')) tiles.push(ty * W + tx); }
        t._los = tiles; t._losV = m.structVersion;
      }
      const v = t.state === 'off' ? 4 : 9; for (const i of t._los) if (g[i] < v) g[i] = v;
    }
    this._danger[key] = { t: this.time, g, v: m.structVersion };
    return g;
  },
});

/* ============================ 12 MATCH ============================
 * Partida = sequência de rodadas. Associa participante -> equipe -> operador.
 * Os lados (ataque/defesa) alternam a cada CONFIG.ROUND.swapEvery rodadas,
 * mas cada participante mantém o MESMO operador durante toda a partida.
 * ================================================================= */
const TEAM_NAMES = { alfa: 'Equipe Alfa', omega: 'Equipe Ômega' };
const SIDE_NAMES = { atk: 'Ataque', def: 'Defesa' };
function createParticipants(teamSize) {
  const list = [{ id: 'p_human', name: 'Você', isHuman: true, teamId: 'alfa' }];
  for (let i = 1; i < teamSize; i++) list.push({ id: 'p_alfa_' + i, name: 'Bot Alfa ' + i, isHuman: false, teamId: 'alfa' });
  for (let i = 1; i <= teamSize; i++) list.push({ id: 'p_omega_' + i, name: 'Bot Ômega ' + i, isHuman: false, teamId: 'omega' });
  for (const p of list) { p.operatorId = null; p.loadout = null; p.total = { kills: 0, deaths: 0, damage: 0, downs: 0 }; p.round = { kills: 0, deaths: 0, damage: 0, downs: 0 }; }
  return list;
}
/** Bots escolhem apenas operadores ainda disponíveis (via serviço de reserva). */
function botsPickOperators(participants, service) {
  for (const p of participants) {
    if (p.isHuman || service.operatorOf(p.id)) continue;
    const avail = service.available();
    const real = avail.filter(o => !o.provisional);
    const choice = pick(real.length ? real : avail);
    if (!choice) continue;
    const r = service.request(p.id, choice.id);
    if (r.ok) { p.operatorId = choice.id; p.loadout = randomLoadout(choice); }
  }
}
class Match {
  constructor(settings, participants) {
    this.settings = settings; this.participants = participants;
    for (const p of participants) p.bolth = null; // Bolth: convocação e Comando de Elite valem 1 vez por partida
    this.round = 0; this.score = { alfa: 0, omega: 0 }; this.history = []; this.world = null; this.over = false; this.winner = null;
  }
  alfaSide(round) { const swaps = Math.floor((round - 1) / CONFIG.ROUND.swapEvery); const s = this.settings.startSide; return swaps % 2 === 0 ? s : (s === 'atk' ? 'def' : 'atk'); }
  sideOf(teamId, round = this.round) { const s = this.alfaSide(round); return teamId === 'alfa' ? s : (s === 'atk' ? 'def' : 'atk'); }
  teamOfSide(side) { return this.sideOf('alfa') === side ? 'alfa' : 'omega'; }
  startRound() { this.round++; this.world = new World(this); return this.world; }
  finishRound(result) {
    this.score[result.team]++;
    for (const p of this.participants) for (const k of Object.keys(p.total)) p.total[k] += p.round[k];
    this.history.push({ round: this.round, ...result });
    const need = CONFIG.ROUND.roundsToWin;
    if (this.score.alfa >= need || this.score.omega >= need) { this.over = true; this.winner = this.score.alfa >= need ? 'alfa' : 'omega'; }
  }
}

/* ========================== 19 NET · COMUM ==========================
 * Código compartilhado entre o cliente (navegador) e o servidor (Node):
 *  - codificação genérica do estado do jogo em JSON compacto
 *    (agentes viram {$a:id}, entidades viram {$e:nid}, Set vira {$s:[..]},
 *     Infinity vira {$n:'inf'}; chaves iniciadas por "_" e funções são ignoradas)
 *  - validação dos comandos enviados pelos jogadores (anti-trapaça básica)
 * Por ser genérico, novos agentes, armas, habilidades e dispositivos entram
 * no multiplayer sem mudar o protocolo: basta usarem os arrays do World.
 * ================================================================== */
const NET = {
  PROTOCOL: 1,
  TICK: 1 / 60,          // passo da simulação no servidor
  SNAP_EVERY: 3,         // snapshot a cada 3 passos (20 Hz)
  INTERP: 0.1,           // atraso de interpolação no cliente (s)
  MAX_REWIND: 0.25,      // compensação de latência máxima (s)
  RECONNECT_GRACE: 90,   // segundos que a vaga fica reservada após cair
  BOT_TAKEOVER: 20,      // segundos desconectado até um bot assumir o agente na rodada
  MAX_PLAYERS: 10, TEAM_MAX: 5,
  /** arrays de entidades do World sincronizados genericamente */
  ENTITY_ARRAYS: ['projectiles', 'smokes', 'fires', 'alarms', 'auras', 'pulses', 'snakes', 'mines', 'heats', 'drones', 'turrets', 'wires', 'boxes', 'traps', 'emitters', 'pjets', 'incinerators', 'cryos', 'footprints'],
  /** campos do agente que nunca vão pela rede (o cliente já tem ou não precisa) */
  AGENT_SKIP: new Set(['world', 'brain', 'p', 'op', 'loadout', 'cmd', 'stats', 'abilities', 'weapons', 'lastHitBy', 'burnBy', 'trail', 'visible', 'motionSeen', 'dmgDirs', 'prompt',
    'noiseT', 'stepT', 'stepSide', 'animT', 'interactHeld', 'fHold', 'pid', 'isHuman', 'biteDone', 'kicks', 'lastHitT', 'kickAt']), /* Bolth: biteDone/kicks/kickAt só no servidor */
  /** campos privados: só para o próprio jogador (e aliados quando indicado) */
  /** entidades que não mudam depois de criadas (codificadas uma única vez) */
  STATIC_ENTITIES: new Set(['footprints']),
  ROOM_CODE_CHARS: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
};

class NetEncoder {
  constructor() { this.ids = new WeakMap(); this.next = 1; this.tracked = new WeakSet(); }
  nid(o) { let n = this.ids.get(o); if (!n) { n = this.next++; this.ids.set(o, n); } return n; }
  track(o) { this.tracked.add(o); return this.nid(o); }
  /** números: timers (chave terminando em T, cooldown, bloom, recoil) param em 0 e usam 0,05 s;
   *  posições com 1 casa; o resto com 2 casas (menos tráfego, mesmas imagens) */
  num(v, k) {
    if (Number.isFinite(v)) {
      let m = k ? NetEncoder.KMODE.get(k) : 0;
      if (m === undefined) { m = (k.charCodeAt(k.length - 1) === 84 || k === 'cooldown' || k === 'bloom' || k === 'recoil' || k === 'cool') ? 1 : (k === 'x' || k === 'y' || k === 'aimDist' || k === 'ult') ? 2 : 0; NetEncoder.KMODE.set(k, m); }
      if (m === 1) return v <= 0 ? 0 : Math.round(v * 20) / 20;
      if (m === 2) return Math.round(v * 10) / 10;
      return Math.round(v * 100) / 100;
    }
    if (v === Infinity) return { $n: 'inf' }; if (v === -Infinity) return { $n: '-inf' }; return 0;
  }
  enc(v, d = 0, k) {
    if (v === null) return null;
    const t = typeof v;
    if (t === 'number') return this.num(v, k);
    if (t === 'string' || t === 'boolean') return v;
    if (t !== 'object') return undefined;
    if (d > 6) return undefined;
    if (typeof Agent !== 'undefined' && v instanceof Agent) return { $a: v.id };
    if (d > 0 && this.tracked.has(v)) return { $e: this.nid(v) };
    if (Array.isArray(v)) { const out = new Array(v.length); for (let i = 0; i < v.length; i++) { const e = this.enc(v[i], d + 1); out[i] = e === undefined ? null : e; } return out; }
    if (v instanceof Set) return { $s: [...v].map(x => this.enc(x, d + 1)) };
    if (v instanceof Map) return undefined;
    if (typeof WeaponInstance !== 'undefined' && v instanceof WeaponInstance) return this.weapon(v, d);
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) return undefined; // instâncias de classes internas (mapa, bots, mundo...)
    return this.plain(v, d);
  }
  plain(v, d, skip) {
    const out = {};
    for (const k in v) {
      if (k.charCodeAt(0) === 95 || (skip && skip.has(k))) continue; // "_"
      const e = this.enc(v[k], d + 1, k); if (e !== undefined) out[k] = e;
    }
    return out;
  }
  weapon(w, d) { const o = this.plain(w, d, NetEncoder.W_SKIP); o.$w = w.def.id; return o; }
  ability(ab) { return ab ? this.plain(ab, 1, NetEncoder.AB_SKIP) : null; }
}
NetEncoder.KMODE = new Map();
NetEncoder.W_SKIP = new Set(['def']);
NetEncoder.AB_SKIP = new Set(['a', 'def']);

class NetDecoder {
  constructor(agentOf) { this.agentOf = agentOf; this.ents = new Map(); }
  ent(n) { let o = this.ents.get(n); if (!o) { o = {}; this.ents.set(n, o); } return o; }
  dec(v) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(x => this.dec(x));
    if (v.$n !== undefined) return v.$n === 'inf' ? Infinity : -Infinity;
    if (v.$a !== undefined) return this.agentOf(v.$a) || null;
    if (v.$e !== undefined) return this.ent(v.$e);
    if (v.$s !== undefined) return new Set(v.$s.map(x => this.dec(x)));
    if (v.$w !== undefined) { const w = Object.create(WeaponInstance.prototype); w.def = WEAPONS[v.$w]; for (const k in v) if (k !== '$w') w[k] = this.dec(v[k]); return w; }
    const o = {}; for (const k in v) o[k] = this.dec(v[k]); return o;
  }
  /** aplica campos decodificados num objeto existente ({$u:1} = remover) */
  assign(obj, fields) {
    for (const k in fields) { const v = fields[k]; if (v && v.$u) delete obj[k]; else obj[k] = this.dec(v); }
    return obj;
  }
}

/** valida/normaliza um comando vindo da rede (nunca confie no cliente) */
function sanitizeCmd(c) {
  const out = emptyCmd(); if (!c || typeof c !== 'object') return out;
  const num = (v, lo, hi, def) => (typeof v === 'number' && Number.isFinite(v)) ? clamp(v, lo, hi) : def;
  out.mx = num(c.mx, -1, 1, 0); out.my = num(c.my, -1, 1, 0);
  const l = Math.hypot(out.mx, out.my); if (l > 1) { out.mx /= l; out.my /= l; }
  out.aimX = num(c.aimX, -5000, 5000, 0); out.aimY = num(c.aimY, -5000, 5000, 0);
  out.aimH = c.aimH == null ? null : num(c.aimH, 0, 2.6, null);
  for (const k of ['fire', 'ads', 'sprint', 'crouch', 'leanL', 'leanR', 'interact', 'reload', 'grenade', 'special', 'ultimate', 'vault']) out[k] = c[k] === true;
  out.slot = (c.slot === 'primary' || c.slot === 'secondary') ? c.slot : null;
  out.dogCmd = (Number.isInteger(c.dogCmd) && c.dogCmd >= 1 && c.dogCmd <= 5) ? c.dogCmd : 0;
  out.dogX = num(c.dogX, -5000, 5000, 0); out.dogY = num(c.dogY, -5000, 5000, 0);
  return out;
}
/** nome de jogador seguro (sem HTML, tamanho limitado) */
function sanitizeName(n) { return String(n || '').replace(/[<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Jogador'; }
function escHTML(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

;({ CONFIG, NET, World, Match, Agent, BotBrain, OPERATORS, OPERATOR_BY_ID, OperatorReservationService, defaultLoadout, randomLoadout, secList, botsPickOperators, NetEncoder, sanitizeCmd, sanitizeName, emptyCmd, WEAPONS, ABILITIES, TEAM_NAMES, SIDE_NAMES });
