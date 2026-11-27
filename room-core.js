/* GERADO por tools/build.js a partir de src/21_net_room.js — não edite aqui */
/* ======================== 21 NET · SALAS (núcleo) ========================
 * Lógica das salas, compartilhada por DOIS hospedeiros:
 *  - o servidor Node (server.js / Render), com WebSocket;
 *  - o navegador do anfitrião no modo "sem servidor" (22_net_p2p.js), com WebRTC.
 * Cada sala tem: lobby -> seleção de agentes -> partida (rodadas) -> resultado.
 * O hospedeiro é a autoridade: roda a simulação (60 Hz) com o mesmo código do
 * jogo, recebe apenas COMANDOS e envia snapshots (20 Hz) filtrados pela visão.
 * As dependências do ambiente ficam em NetEnv (o servidor Node troca por versões próprias).
 * ======================================================================= */
const NetEnv = {
  /** "simulação" da sala: no navegador são as próprias classes do jogo */
  createSim: () => ({ CONFIG, NET, World, Match, Agent, BotBrain, OPERATORS, OPERATOR_BY_ID, OperatorReservationService, defaultLoadout, randomLoadout,
    secList, botsPickOperators, NetEncoder, sanitizeCmd, sanitizeName, emptyCmd, WEAPONS, ABILITIES, TEAM_NAMES, SIDE_NAMES }),
  randHex: n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, '0')).join(''); },
  randInt: n => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; },
  b64: u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); },
  now: () => performance.now(),
  log: (...a) => console.error(...a),
};
const NET_TICK_MS = 1000 / 60;
const netRid = (n = 8) => NetEnv.randHex(n);
/** assinatura para detectar mudança: primitivos comparados direto, objetos via JSON */
const NET_EXTRA_KEYS = new Set(['hid', 'w', 'ab', 'vis', 'ms', 'trail', 'dmgDirs', 'prompt']);
const netSig = v => (v !== null && typeof v === 'object') ? '\u0001' + JSON.stringify(v) : v;

class NetRoom {
  constructor(code, manager) {
    this.code = code; this.manager = manager;
    this.players = new Map();       // pid -> jogador
    this.hostId = null; this.phase = 'lobby';
    this.settings = { map: 'posto', mode: 'defuse', roundsToWin: 3, bots: 'fill5', difficulty: 'normal', friendlyFire: false, startSide: 'atk' };
    this.sim = NetEnv.createSim();   // contexto isolado desta sala (lobby/seleção usam o catálogo e o serviço de reservas)
    this.service = new this.sim.OperatorReservationService(this.sim.OPERATORS);
    this.parts = null;               // participantes da partida (humanos + bots)
    this.match = null; this.world = null; this.tickN = 0; this.timer = null; this.acc = 0; this.lastT = 0;
    this.selectEnd = 0; this.nextRoundAt = 0; this.resultsEnd = 0; this.emptySince = null;
    this.evBuf = []; this.hist = new Map(); this.mapJSON = { a: '', b: '' };
    this.created = Date.now();
    this.access = '';               // código de acesso (só o anfitrião vê; vazio = sala aberta)
    this.bad = { t: 0, n: 0 };       // tentativas com código errado (trava contra adivinhação)
  }
  /* ----------------------------- utilidades ----------------------------- */
  get S() { return this.sim; }
  list() { return [...this.players.values()]; }
  connected() { return this.list().filter(p => p.connected); }
  send(p, msg) { if (p.ws && p.connected && p.ws.readyState === 1) { try { p.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); } catch (_) { } } }
  broadcast(msg) { const s = JSON.stringify(msg); for (const p of this.players.values()) this.send(p, s); }
  teamCount(team) { return this.list().filter(p => p.team === team).length; }
  pickTeam() { const a = this.teamCount('alfa'), o = this.teamCount('omega'); return a <= o ? 'alfa' : 'omega'; }
  publicState() {
    return {
      code: this.code, phase: this.phase, hostId: this.hostId, settings: this.settings, locked: !!this.access,
      players: this.list().map(p => ({ id: p.id, name: p.name, team: p.team, ready: p.ready, connected: p.connected, ping: Math.round(p.rtt || 0), op: p.operatorId, loadout: p.loadout })),
      parts: this.parts ? this.parts.map(q => ({ id: q.id, name: q.name, teamId: q.teamId, isHuman: q.isHuman, operatorId: q.operatorId })) : null,
      reservations: this.service.snapshot().reservations,
      selectLeft: this.phase === 'select' ? Math.max(0, Math.ceil((this.selectEnd - Date.now()) / 1000)) : 0,
      match: this.match ? { round: this.match.round, score: this.match.score, over: this.match.over, winner: this.match.winner } : null,
    };
  }
  pushState() {
    this.broadcast({ t: 'room', room: this.publicState() });
    const h = this.players.get(this.hostId); if (h) this.send(h, { t: 'access', access: this.access }); // o código de acesso só vai para o anfitrião
  }
  /** código de acesso: 4 a 8 dígitos; '' deixa a sala aberta */
  static cleanAccess(v) { const s = String(v == null ? '' : v).replace(/\D/g, '').slice(0, 8); return s.length >= 4 ? s : ''; }
  newAccess() { let s = ''; for (let i = 0; i < 4; i++) s += NetEnv.randInt(10); return s; }
  /** confere o código de quem quer entrar (com trava contra tentativas em série) */
  checkAccess(v) {
    if (!this.access) return null;
    const now = Date.now(); if (now - this.bad.t > 10 * 60000) this.bad = { t: now, n: 0 };
    if (this.bad.n >= 15) return 'Muitas tentativas com código errado nesta sala. Aguarde alguns minutos.';
    if (!v) return 'Esta sala tem código de acesso. Peça o código ao anfitrião.';
    if (String(v || '') === this.access) return null;
    this.bad.n++; return 'Código de acesso incorreto.';
  }

  /* ----------------------------- conexão ----------------------------- */
  addPlayer(ws, name) {
    if (this.players.size >= 10) return { err: 'A sala está cheia (10 jogadores).' };
    if (this.phase !== 'lobby') return { err: 'A partida já começou. Aguarde voltar ao lobby.' };
    const team = this.pickTeam(); if (this.teamCount(team) >= 5) return { err: 'As duas equipes estão completas.' };
    const p = { id: 'p_' + netRid(4), token: netRid(16), name, team, ready: false, ws, connected: true, dropAt: 0, rtt: 0, q: [], last: null, ack: 0, operatorId: null, loadout: null, net: null, msgs: 0, msgWin: Date.now() };
    this.players.set(p.id, p); if (!this.hostId) this.hostId = p.id; this.emptySince = null;
    return { p };
  }
  resume(ws, token) {
    for (const p of this.players.values()) if (p.token === token) {
      if (p.ws && p.ws !== ws) { try { p.ws.close(4000, 'replaced'); } catch (_) { } }
      p.ws = ws; p.connected = true; p.dropAt = 0; p.q = []; p.net = null; this.emptySince = null;
      const a = this.agentOf(p); if (a && a.brain && p.botTook) { a.brain = null; p.botTook = false; }
      return p;
    }
    return null;
  }
  onDisconnect(p) {
    p.connected = false; p.dropAt = Date.now(); p.q = []; p.ws = null;
    if (this.phase === 'lobby' || this.phase === 'results') { /* mantém a vaga pelo período de reconexão */ }
    this.pushState();
  }
  removePlayer(p, reason) {
    this.players.delete(p.id);
    if (this.phase === 'lobby' || this.phase === 'select') {
      this.service.release(p.id);
      if (this.parts) { const i = this.parts.findIndex(q => q.id === p.id); if (i >= 0) this.parts.splice(i, 1); }
    } else if (this.parts) { // em partida: um bot assume o participante
      const q = this.parts.find(q => q.id === p.id); if (q) { q.isHuman = false; q.name = q.name + ' (bot)'; }
      const a = this.agentOf(p); if (a) { a.isHuman = false; a.p.isHuman = false; if (!a.brain) a.brain = new this.S.BotBrain(a, this.world); }
    }
    if (this.hostId === p.id) { const next = this.connected()[0] || this.list()[0]; this.hostId = next ? next.id : null; }
    if (p.ws) { try { p.ws.close(4001, reason || 'removed'); } catch (_) { } }
    if (!this.players.size) this.emptySince = Date.now();
    this.pushState();
  }
  agentOf(p) { return this.world ? this.world.agents.find(a => a.pid === p.id) : null; }

  /* ----------------------------- mensagens ----------------------------- */
  onMessage(p, m) {
    const host = p.id === this.hostId;
    switch (m.t) {
      case 'in': return this.onInput(p, m);
      case 'ping': this.send(p, { t: 'pong', c: m.c, s: Date.now() }); if (typeof m.rtt === 'number' && m.rtt >= 0 && m.rtt < 5000) p.rtt = m.rtt; return;
      case 'name': if (this.phase === 'lobby') { p.name = this.S.sanitizeName(m.name); this.pushState(); } return;
      case 'team': if (this.phase === 'lobby' && (m.team === 'alfa' || m.team === 'omega') && m.team !== p.team && this.teamCount(m.team) < 5) { p.team = m.team; p.ready = false; this.pushState(); } return;
      case 'ready': if (this.phase === 'lobby') { p.ready = !!m.ready; this.pushState(); } return;
      case 'settings': if (host && this.phase === 'lobby') { this.applySettings(m.settings); this.pushState(); } return;
      case 'access': if (host) { this.access = m.mode === 'off' ? '' : m.mode === 'set' ? (NetRoom.cleanAccess(m.code) || this.access) : this.newAccess(); this.bad = { t: 0, n: 0 }; this.pushState(); } return;
      case 'kick': if (host && m.pid !== p.id) { const k = this.players.get(m.pid); if (k) { this.send(k, { t: 'kicked' }); this.removePlayer(k, 'kicked'); } } return;
      case 'start':
        if (!host) return;
        if (this.phase === 'lobby') return this.startSelect(p);
        if (this.phase === 'select') return this.startMatch(p);
        return;
      case 'pick': if (this.phase === 'select') this.onPick(p, m); return;
      case 'loadout': if (this.phase === 'select' && p.operatorId) { p.loadout = this.validLoadout(p.operatorId, m.loadout); this.syncPart(p); this.pushState(); } return;
      case 'lobby': if (host && this.phase === 'results') this.toLobby(); return;
      case 'leave': this.removePlayer(p, 'left'); return;
    }
  }
  applySettings(s) {
    if (!s || typeof s !== 'object') return;
    const S = this.settings;
    if ([2, 3, 4].includes(s.roundsToWin)) S.roundsToWin = s.roundsToWin;
    if (['off', 'balance', 'fill5'].includes(s.bots)) S.bots = s.bots;
    if (['facil', 'normal', 'dificil'].includes(s.difficulty)) S.difficulty = s.difficulty;
    if (typeof s.friendlyFire === 'boolean') S.friendlyFire = s.friendlyFire;
    if (['atk', 'def'].includes(s.startSide)) S.startSide = s.startSide;
    if (s.map === 'posto') S.map = s.map; if (s.mode === 'defuse') S.mode = s.mode;
    for (const p of this.players.values()) p.ready = false;
  }
  validLoadout(opId, lo) {
    const op = this.S.OPERATOR_BY_ID[opId]; const base = this.S.defaultLoadout(op); if (!lo || typeof lo !== 'object') return base;
    if (op.primary.includes(lo.primary)) base.primary = lo.primary;
    if (this.S.secList(op).includes(lo.secondary)) base.secondary = lo.secondary;
    if (op.equipment.some(e => e.id === lo.equipment)) base.equipment = lo.equipment;
    return base;
  }

  /* ----------------------------- lobby -> seleção ----------------------------- */
  startSelect(host) {
    const humans = this.list();
    const others = humans.filter(p => p.id !== host.id && p.connected);
    if (others.some(p => !p.ready)) return this.send(host, { t: 'err', msg: 'Aguarde todos marcarem PRONTO.' });
    const counts = { alfa: this.teamCount('alfa'), omega: this.teamCount('omega') };
    const target = this.settings.bots === 'fill5' ? 5 : this.settings.bots === 'balance' ? Math.max(counts.alfa, counts.omega, 1) : 0;
    const total = { alfa: Math.max(counts.alfa, target), omega: Math.max(counts.omega, target) };
    if (!total.alfa || !total.omega) return this.send(host, { t: 'err', msg: 'Cada equipe precisa de pelo menos 1 participante (ative os bots ou troque alguém de equipe).' });
    // participantes da partida
    this.sim = NetEnv.createSim(); const S = this.S;
    this.service = new S.OperatorReservationService(S.OPERATORS);
    S.CONFIG.ROUND.roundsToWin = this.settings.roundsToWin; S.CONFIG.FRIENDLY_FIRE = this.settings.friendlyFire; S.CONFIG.DIFFICULTY = this.settings.difficulty; S.CONFIG.AUTOPLAY = false;
    const parts = [];
    for (const p of humans) { p.operatorId = null; p.loadout = null; parts.push({ id: p.id, name: p.name, isHuman: true, teamId: p.team }); }
    for (const team of ['alfa', 'omega']) for (let i = counts[team]; i < total[team]; i++) parts.push({ id: `bot_${team}_${i}`, name: `Bot ${team === 'alfa' ? 'Alfa' : 'Ômega'} ${i + 1}`, isHuman: false, teamId: team });
    for (const q of parts) { q.operatorId = null; q.loadout = null; q.total = { kills: 0, deaths: 0, damage: 0, downs: 0 }; q.round = { kills: 0, deaths: 0, damage: 0, downs: 0 }; }
    this.parts = parts; this.phase = 'select'; this.selectEnd = Date.now() + 75000;
    this.pushState();
  }
  onPick(p, m) {
    const S = this.S, op = S.OPERATOR_BY_ID[m.op]; if (!op) return;
    const r = this.service.request(p.id, op.id);
    if (!r.ok) { const by = this.parts.find(q => q.id === r.by); return this.send(p, { t: 'pickFail', op: op.id, by: by ? by.name : null, msg: r.reason }); }
    p.operatorId = op.id; p.loadout = this.validLoadout(op.id, m.loadout); this.syncPart(p);
    this.pushState();
  }
  syncPart(p) { const q = this.parts && this.parts.find(q => q.id === p.id); if (q) { q.operatorId = p.operatorId; q.loadout = p.loadout; } }

  /* ----------------------------- partida ----------------------------- */
  startMatch(host) {
    const S = this.S;
    if (host && this.list().some(p => p.connected && !p.operatorId) && Date.now() < this.selectEnd) return this.send(host, { t: 'err', msg: 'Aguarde todos escolherem um agente (ou o tempo acabar).' });
    // quem não escolheu recebe um agente aleatório; depois os bots escolhem
    for (const q of this.parts) if (q.isHuman && !this.service.operatorOf(q.id)) {
      const avail = this.service.available(); const op = avail[Math.floor(Math.random() * avail.length)];
      this.service.request(q.id, op.id); q.operatorId = op.id; q.loadout = S.randomLoadout(op);
      const p = this.players.get(q.id); if (p) { p.operatorId = op.id; p.loadout = q.loadout; }
    }
    S.botsPickOperators(this.parts, this.service);
    this.service.lock();
    this.match = new S.Match({ ...this.settings, teamSize: 5 }, this.parts);
    this.phase = 'match'; this.startRound(); this.pushState();
  }
  startRound() {
    const S = this.S;
    this.world = this.match.startRound(); this.hist.clear(); this.evBuf = []; this.mapJSON = { a: '', b: '' };
    this.enc = new S.NetEncoder(); this.evEnc = new S.NetEncoder();
    const W = this.world;
    W.lagComp = (a, c, dt) => this.lagComp(a, c, dt);
    for (const p of this.players.values()) {
      p.q = []; p.last = null; p.ack = 0; p.net = null;
      const a = this.agentOf(p); if (!a) continue;
      if (!p.connected && Date.now() - p.dropAt > S.NET.BOT_TAKEOVER * 1000) { a.brain = new S.BotBrain(a, W); p.botTook = true; }
    }
    for (const p of this.players.values()) this.sendRoundInit(p);
    this.nextRoundAt = 0;
  }
  sendRoundInit(p) {
    if (!this.world || !p.connected) return;
    const W = this.world, m = this.match, a = this.agentOf(p);
    p.net = null; // força snapshot completo
    this.send(p, {
      t: 'round', round: m.round, score: m.score, settings: { ...this.settings },
      parts: this.parts.map(q => ({ id: q.id, name: q.name, teamId: q.teamId, isHuman: q.isHuman, operatorId: q.operatorId, loadout: q.loadout, round: q.round, total: q.total })),
      agents: W.agents.map(x => ({ id: x.id, pid: x.pid, side: x.side, pet: x.pet ? { teamId: x.teamId, petOf: x.petOf } : undefined })), you: a ? a.id : null,
      attackSpawn: W.attackSpawn, map: this.mapState(true), time: W.time,
    });
  }
  /** passo do servidor (chamado ~60x/s pelo gerenciador) */
  update(dtMs) {
    if (this.phase === 'select' && Date.now() > this.selectEnd) this.startMatch(null);
    if (this.phase === 'results' && Date.now() > this.resultsEnd) this.toLobby();
    // jogadores que não voltaram
    for (const p of [...this.players.values()]) if (!p.connected && Date.now() - p.dropAt > this.S.NET.RECONNECT_GRACE * 1000) this.removePlayer(p, 'timeout');
    if (this.phase !== 'match' || !this.world) return;
    for (const p of this.players.values()) if (!p.connected && !p.botTook && Date.now() - p.dropAt > this.S.NET.BOT_TAKEOVER * 1000) {
      const a = this.agentOf(p); if (a && a.state !== 'dead') { a.brain = new this.S.BotBrain(a, this.world); p.botTook = true; }
    }
    this.acc += dtMs; let n = 0;
    while (this.acc >= NET_TICK_MS && n < 4) { this.acc -= NET_TICK_MS; n++; this.step(); }
    if (this.acc > NET_TICK_MS * 8) this.acc = 0; // servidor atrasado: descarta (evita espiral)
  }
  step() {
    const S = this.S, W = this.world, cmds = new Map();
    for (const p of this.players.values()) {
      const a = this.agentOf(p); if (!a || a.brain) continue;
      if (!p.connected) continue; // parado até reconectar (ou um bot assumir)
      cmds.set(a.id, this.nextCmd(p));
    }
    W.step(S.NET.TICK, cmds);
    // histórico de posições para compensação de latência
    for (const a of W.agents) { let h = this.hist.get(a.id); if (!h) this.hist.set(a.id, h = []); h.push([W.time, a.x, a.y]); if (h.length > 30) h.shift(); }
    // eventos
    if (W.events.length) { for (const e of W.events) { const x = this.evEnc.enc(e, 1); if (x) this.evBuf.push(x); } W.events = []; }
    this.tickN++;
    if (this.tickN % S.NET.SNAP_EVERY === 0) this.sendSnapshots();
    // fim de rodada
    if (W.phase === 'ended' && W.endT <= 0 && !W.finalized) {
      W.finalized = true; this.match.finishRound(W.result); this.sendSnapshots();
      this.broadcast({ t: 'roundEnd', result: W.result, score: this.match.score, round: this.match.round, over: this.match.over, winner: this.match.winner,
        parts: this.parts.map(q => ({ id: q.id, round: q.round, total: q.total })), next: this.match.over ? 0 : 7 });
      if (this.match.over) { this.phase = 'results'; this.resultsEnd = Date.now() + 45000; this.pushState(); }
      else this.nextRoundAt = Date.now() + 7000;
    }
    if (this.nextRoundAt && Date.now() > this.nextRoundAt) { this.startRound(); this.pushState(); }
  }
  /** próximo comando do jogador: fila de entradas (1 por passo), mantendo o último se a rede atrasar */
  nextCmd(p) {
    const S = this.S;
    if (p.q.length > 8) { // cliente adiantado/rajada: junta os toques de botão e descarta o excesso
      const drop = p.q.splice(0, p.q.length - 3); const keep = p.q[0];
      for (const [, c] of drop) for (const k of ['reload', 'grenade', 'special', 'ultimate', 'vault']) if (c[k]) keep[1][k] = true;
      for (const [, c] of drop) if (c.slot && !keep[1].slot) keep[1].slot = c.slot;
      for (const [, c] of drop) if (c.dogCmd && !keep[1].dogCmd) { keep[1].dogCmd = c.dogCmd; keep[1].dogX = c.dogX; keep[1].dogY = c.dogY; }
    }
    if (p.q.length) { const [seq, c] = p.q.shift(); p.ack = seq; p.last = c; return c; }
    if (!p.last) return S.emptyCmd();
    const c = Object.assign({}, p.last, { reload: false, grenade: false, special: false, ultimate: false, vault: false, slot: null, dogCmd: 0 });
    p.last = c; return c;
  }
  onInput(p, m) {
    if (this.phase !== 'match' || !Array.isArray(m.l)) return;
    for (const it of m.l.slice(0, 12)) {
      if (!Array.isArray(it) || typeof it[0] !== 'number' || it[0] <= p.ack) continue;
      if (p.q.length && it[0] <= p.q[p.q.length - 1][0]) continue;
      p.q.push([it[0], this.unpackCmd(it[1])]);
    }
    if (p.q.length > 30) p.q.splice(0, p.q.length - 30);
  }
  /** comando compacto do cliente: [mx,my,aimX,aimY,aimH,bits,slot,[comandoBolth,x,y]|0] */
  unpackCmd(a) {
    if (!Array.isArray(a)) return this.S.emptyCmd();
    const b = a[5] | 0, F = ['fire', 'ads', 'sprint', 'crouch', 'leanL', 'leanR', 'interact', 'reload', 'grenade', 'special', 'ultimate', 'vault'];
    const c = { mx: a[0], my: a[1], aimX: a[2], aimY: a[3], aimH: a[4], slot: a[6] === 1 ? 'primary' : a[6] === 2 ? 'secondary' : null };
    if (Array.isArray(a[7])) { c.dogCmd = a[7][0]; c.dogX = a[7][1]; c.dogY = a[7][2]; } // comando do Bolth
    F.forEach((k, i) => { c[k] = !!(b & (1 << i)); });
    return this.S.sanitizeCmd(c);
  }
  /** compensação de latência: os outros agentes voltam para onde o atirador os via */
  lagComp(a, c, dt) {
    const S = this.S, W = this.world, p = this.players.get(a.pid);
    const back = p ? Math.min(S.NET.MAX_REWIND, (p.rtt || 0) / 2000 + S.NET.INTERP + S.NET.TICK * S.NET.SNAP_EVERY / 2) : 0;
    if (back <= 0.02) { a.update(c, dt); return; }
    const tt = W.time - back, saved = [];
    for (const b of W.agents) {
      if (b === a || b.state === 'dead') continue; const h = this.hist.get(b.id); if (!h || !h.length) continue;
      let best = h[0]; for (const e of h) if (Math.abs(e[0] - tt) < Math.abs(best[0] - tt)) best = e;
      saved.push([b, b.x, b.y]); b.x = best[1]; b.y = best[2];
    }
    try { a.update(c, dt); } finally { for (const [b, x, y] of saved) { b.x = x; b.y = y; } }
  }
  toLobby() {
    this.phase = 'lobby'; this.match = null; this.world = null; this.parts = null;
    this.service = new this.S.OperatorReservationService(this.S.OPERATORS);
    for (const p of this.players.values()) { p.ready = false; p.operatorId = null; p.loadout = null; p.botTook = false; }
    this.pushState();
  }

  /* ----------------------------- snapshots ----------------------------- */
  mapState(full) {
    const m = this.world.map, enc = this.evEnc;
    const ice = []; for (let i = 0; i < m.ice.length; i++) if (m.ice[i] > 0) ice.push(i, Math.round(m.ice[i]));
    const b = { st: [...m.state.entries()].map(([i, s]) => [i, enc.enc(s, 1)]), ice, v: m.version, sv: m.structVersion || 0 };
    const a = { obj: NetEnv.b64(m.obj), floor: NetEnv.b64(m.floor),
      arch: [...m.arch], broken: [...(m.broken || [])], rubble: enc.enc(m.rubble || [], 1) };
    return { a, b };
  }
  sendSnapshots() {
    const S = this.S, W = this.world, E = this.enc;
    // 1) entidades e agentes codificados uma vez (compartilhado entre clientes)
    for (const name of S.NET.ENTITY_ARRAYS) for (const o of W[name]) E.track(o);
    // codificação preguiçosa (só se algum cliente precisar do array) e cacheada para entidades imutáveis
    const encCache = this.encCache || (this.encCache = new WeakMap()), entsMemo = {};
    const ents = name => {
      if (entsMemo[name]) return entsMemo[name];
      const st = S.NET.STATIC_ENTITIES.has(name);
      return (entsMemo[name] = W[name].map(o => {
        if (st) { const c = encCache.get(o); if (c) return c; }
        const nid = E.nid(o), f = E.plain(o, 0); const js = {}; for (const k in f) js[k] = netSig(f[k]); const r = { o, nid, f, js };
        if (st) encCache.set(o, r); return r;
      }));
    };
    const agents = W.agents.map(a => {
      const f = E.plain(a, 0, S.NET.AGENT_SKIP);
      const js = {}; for (const k in f) js[k] = netSig(f[k]);
      // campos extras calculados só quando algum cliente precisa (memorizados neste snapshot)
      const mk = {
        wFull: () => { const w = { $full: 1 }; for (const k in a.weapons) w[k] = E.enc(a.weapons[k], 1); return w; },
        wCur: () => ({ [a.slot]: E.enc(a.weapons[a.slot], 1) || null }),
        ab: () => ({ special: E.ability(a.abilities.special), ultimate: E.ability(a.abilities.ultimate) }),
        vis: () => [...a.visible], ms: () => a.motionSeen ? a.motionSeen.map(b => b.id) : null, trail: () => E.enc(a.trail, 1),
        dmgDirs: () => E.enc(a.dmgDirs, 1), prompt: () => E.enc(a.prompt || null, 1),
      };
      const extra = {}, xjs = {};
      const X = k => { if (!(k in extra)) { extra[k] = mk[k](); xjs[k] = netSig(extra[k]); } return extra[k]; };
      return { a, f, js, extra, xjs, X };
    });
    // 2) mapa (só quando muda)
    let mapMsg = null;
    if (this.tickN % 6 === 0 || !this.mapJSON.a) {
      const ms = this.mapState(); const ja = JSON.stringify(ms.a), jb = JSON.stringify(ms.b);
      if (ja !== this.mapJSON.a || jb !== this.mapJSON.b) { mapMsg = {}; if (ja !== this.mapJSON.a) mapMsg.a = ms.a; if (jb !== this.mapJSON.b) mapMsg.b = ms.b; this.mapJSON = { a: ja, b: jb }; }
    }
    const worldF = { time: W.time, phase: W.phase, timer: W.timer, endT: W.endT, result: W.result, bomb: this.evEnc.enc(W.bomb, 1), killfeed: this.evEnc.enc(W.killfeed, 1) };
    const worldJ = {}; for (const k in worldF) worldJ[k] = netSig(worldF[k]);
    const events = this.evBuf; this.evBuf = [];
    // 3) por cliente: filtro de visão + delta
    for (const p of this.players.values()) {
      if (!p.connected) continue;
      const me = this.agentOf(p); if (!me) continue;
      if (!p.net) p.net = { agents: new Map(), ents: new Map(), world: {}, mapSent: false };
      const N = p.net, team = me.teamId;
      const allies = W.agents.filter(x => x.teamId === team);
      const aliveAllies = allies.filter(x => x.state !== 'dead');
      const viewers = me.state !== 'dead' ? [me] : (aliveAllies.length ? aliveAllies : [me]); // morto: vê pelos aliados (espectador)
      const seen = new Set(), ms = new Set();
      for (const v of viewers) { for (const id of v.visible) seen.add(id); for (const b of (v.motionSeen || [])) ms.add(b.id); }
      for (const x of W.agents) if (x.teamId !== team && x.marked > 0 && x.markedTeam === team) seen.add(x.id);
      const eyes = viewers.map(v => v.eye());
      const pointVis = (x, y) => eyes.some(e => Math.hypot(e.x - x, e.y - y) <= S.CONFIG.VIEW_RANGE && W.map.los3D(e.x, e.y, Math.max(e.z, 1.2), x, y, 0.6, 'vision'));
      const prey = viewers.some(v => v.preyVision);
      const msg = { t: 's', k: this.tickN, st: Math.round(W.time * 1000) / 1000, ack: p.ack };
      // mundo
      const wd = {}; let wn = 0; for (const k in worldF) if (N.world[k] !== worldJ[k]) { wd[k] = worldF[k]; N.world[k] = worldJ[k]; wn++; }
      if (wn) msg.w = wd;
      // agentes
      const al = [];
      for (const r of agents) {
        const a = r.a, rel = a === me ? 'self' : a.teamId === team ? 'ally' : (seen.has(a.id) || a.state === 'dead') ? 'enemy' : 'hidden';
        let last = N.agents.get(a.id); if (!last) N.agents.set(a.id, last = {});
        const out = {}; let n = 0;
        const put = (k, v, j) => { if (last[k] !== j) { out[k] = v; last[k] = j; n++; } };
        const px = (key, k) => { const v = r.X(k); put(key, v, r.xjs[k]); };
        if (rel === 'hidden') { put('hid', 1, 1); put('state', r.f.state, r.js.state); if (ms.has(a.id)) px('trail', 'trail'); if (a.pet) { put('pet', true, true); put('teamId', a.teamId, a.teamId); put('side', a.side, a.side); put('petOf', a.petOf, a.petOf); } } // o cão existe para todos (posição só quando visível)
        else {
          put('hid', 0, 0);
          for (const k in r.f) put(k, r.f[k], r.js[k]);
          for (const k in last) if (!(k in r.f) && !NET_EXTRA_KEYS.has(k) && last[k] !== undefined) { out[k] = { $u: 1 }; last[k] = undefined; n++; }
          if (rel === 'enemy') { px('w', 'wCur'); if (ms.has(a.id)) px('trail', 'trail'); }
          else { px('w', 'wFull'); px('vis', 'vis'); px('ms', 'ms'); }
          if (rel === 'self') { px('ab', 'ab'); px('dmgDirs', 'dmgDirs'); px('prompt', 'prompt'); }
        }
        if (n) al.push([a.id, out]);
      }
      if (al.length) msg.a = al;
      // entidades
      const eu = {}, er = {}; let anyE = false;
      for (const name of S.NET.ENTITY_ARRAYS) {
        let sent = N.ents.get(name); if (!sent) N.ents.set(name, sent = new Map());
        const present = new Set(), ups = [];
        const needed = name !== 'footprints' || prey;
        for (const r of (needed && W[name].length ? ents(name) : [])) {
          const o = r.o, owner = o.owner && o.owner.teamId, tm = o.team != null ? o.team : owner;
          let ok = true;
          if (name === 'footprints') ok = tm !== team && prey && W.time - o.t < 20;
          else if (name === 'projectiles') ok = owner === team || pointVis(o.x, o.y);
          else if (['wires', 'boxes', 'traps', 'drones', 'snakes', 'alarms', 'turrets', 'emitters', 'cryos'].includes(name)) ok = tm === team || pointVis(o.x, o.y);
          else if (name === 'mines') ok = tm === team || o.kind === 'paralyze' || pointVis(o.x, o.y);
          if (!ok) continue;
          present.add(r.nid);
          let last = sent.get(r.nid); const out = {}; let n = 0;
          if (!last) { sent.set(r.nid, last = {}); }
          for (const k in r.f) if (last[k] !== r.js[k]) { out[k] = r.f[k]; last[k] = r.js[k]; n++; }
          if (n) ups.push([r.nid, out]);
        }
        const rem = []; for (const nid of sent.keys()) if (!present.has(nid)) { rem.push(nid); sent.delete(nid); }
        if (ups.length) { eu[name] = ups; anyE = true; } if (rem.length) { er[name] = rem; anyE = true; }
      }
      if (anyE) { msg.e = eu; msg.r = er; }
      // mapa
      if (!N.mapSent) { msg.m = this.mapState(); N.mapSent = true; } else if (mapMsg) msg.m = mapMsg;
      if (events.length) msg.ev = events;
      this.send(p, msg);
    }
  }
}

/* =============================== GERENCIADOR =============================== */
class NetRoomManager {
  constructor() {
    this.rooms = new Map(); this.last = NetEnv.now();
    this.timer = setInterval(() => this.loop(), NET_TICK_MS / 2);
    this.ipJoins = new Map();
  }
  newCode() {
    const C = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let k = 0; k < 1000; k++) { let s = ''; for (let i = 0; i < 6; i++) s += C[NetEnv.randInt(C.length)]; if (!this.rooms.has(s)) return s; }
    throw new Error('sem códigos');
  }
  create() { const code = this.newCode(); const r = new NetRoom(code, this); this.rooms.set(code, r); return r; }
  get(code) { return this.rooms.get(String(code || '').toUpperCase().trim()); }
  /** encerra o gerenciador (anfitrião sem servidor saindo) */
  destroy() { clearInterval(this.timer); this.rooms.clear(); }
  loop() {
    const t = NetEnv.now(), dt = Math.min(250, t - this.last); this.last = t;
    for (const [code, r] of this.rooms) {
      try { r.update(dt); } catch (e) { NetEnv.log('[sala ' + code + ']', e); r.broadcast({ t: 'err', msg: 'Erro no servidor da sala: ' + e.message }); r.toLobby(); }
      if (!r.players.size && r.emptySince && Date.now() - r.emptySince > 60000) this.rooms.delete(code);
    }
  }
  /** limite simples de tentativas de entrar em salas por IP (evita força bruta nos códigos) */
  allowJoin(ip) {
    const n = Date.now(); const e = this.ipJoins.get(ip) || { t: n, c: 0 };
    if (n - e.t > 60000) { e.t = n; e.c = 0; } e.c++; this.ipJoins.set(ip, e); return e.c <= 30;
  }
}

/* ============================ CONEXÕES ============================
 * Liga uma conexão qualquer (WebSocket, canal WebRTC ou "loopback" do anfitrião)
 * ao gerenciador de salas. conn: { readyState (1 = aberta), send(texto), close(código, motivo) }.
 * Devolve { message(texto), closed() } para o transporte chamar.
 * single: no modo sem servidor há uma única sala (o código digitado não importa). */
function netAttach(manager, conn, ip, single) {
  let room = null, player = null, bucket = 240, lastFill = Date.now();
  const send = m => { if (conn.readyState === 1) try { conn.send(JSON.stringify(m)); } catch (_) { } };
  const find = code => single ? [...manager.rooms.values()][0] : manager.get(code);
  return {
    message(text) {
      const t = Date.now(); bucket = Math.min(240, bucket + (t - lastFill) * 0.2); lastFill = t; // ~200 msg/s sustentado
      if (--bucket < 0) { if (bucket < -400) try { conn.close(4008, 'flood'); } catch (_) { } return; }
      if (typeof text !== 'string' || text.length > 16384) return;
      let m; try { m = JSON.parse(text); } catch (_) { return; }
      if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
      if (!player) {
        if (m.t !== 'hello') return;
        if (m.proto !== 1) { send({ t: 'err', fatal: true, msg: 'Versão do jogo diferente da do anfitrião. Recarregue a página.' }); return; }
        if (!manager.allowJoin(ip)) { send({ t: 'err', fatal: true, msg: 'Muitas tentativas. Aguarde um minuto.' }); return; }
        if (m.action === 'resume') {
          const r = find(m.code); const p = r && r.resume(conn, String(m.token || ''));
          if (!p) { send({ t: 'err', fatal: !single, resumeFail: true, msg: 'Não foi possível voltar para a sala (ela pode ter acabado).' }); return; }
          room = r; player = p;
        } else if (m.action === 'create') {
          if (single && manager.rooms.size) return;
          room = manager.create(); room.access = m.access === '' ? '' : (NetRoom.cleanAccess(m.access) || room.newAccess());
          const res = room.addPlayer(conn, room.S.sanitizeName(m.name)); player = res.p;
        } else if (m.action === 'join') {
          const r = find(m.code); if (!r) { send({ t: 'err', fatal: true, msg: 'Sala não encontrada. Confira o código.' }); return; }
          const bad = single ? null : r.checkAccess(m.access); // sem servidor o anfitrião já aprova cada amigo pelos códigos
          if (bad) { send({ t: 'err', fatal: true, accessFail: true, msg: bad }); return; }
          const res = r.addPlayer(conn, r.S.sanitizeName(m.name)); if (res.err) { send({ t: 'err', fatal: true, msg: res.err }); return; }
          room = r; player = res.p;
        } else return;
        send({ t: 'welcome', you: player.id, token: player.token, code: room.code, p2p: !!single });
        room.pushState();
        if (room.phase === 'match') room.sendRoundInit(player);
        return;
      }
      try { room.onMessage(player, m); } catch (e) { NetEnv.log('[msg]', e); }
    },
    closed() { if (room && player && player.ws === conn && room.players.has(player.id)) room.onDisconnect(player); },
  };
}
if (typeof module !== 'undefined' && module.exports) module.exports = { NetRoom, NetRoomManager, netAttach, NetEnv };
