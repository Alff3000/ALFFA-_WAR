'use strict';
/* Carrega a simulação do jogo (o MESMO código do cliente: mundo, agentes,
 * armas, habilidades, bots) dentro de um contexto isolado do Node (vm).
 * Cada sala recebe o seu próprio contexto: CONFIG, contadores e estado nunca
 * se misturam entre salas diferentes. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SIM_FILE = path.join(__dirname, 'sim.js');
let script = null;

function compile() {
  const code = fs.readFileSync(SIM_FILE, 'utf8');
  script = new vm.Script(code, { filename: 'sim.js' });
}

/** cria um contexto novo com todas as classes do jogo */
function createSim() {
  if (!script) compile();
  const sandbox = { console, Math, Date, JSON, performance: { now: () => Number(process.hrtime.bigint() / 1000n) / 1000 } };
  const ctx = vm.createContext(sandbox);
  const api = script.runInContext(ctx);
  return api;
}

module.exports = { createSim };
