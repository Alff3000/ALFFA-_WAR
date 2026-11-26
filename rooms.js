'use strict';
/* Adaptador do núcleo das salas (src/21_net_room.js → server/room-core.js, gerado
 * pelo tools/build.js) para o Node: simulação isolada por sala (vm), aleatoriedade
 * criptográfica, base64 e relógio de alta resolução. */
const crypto = require('crypto');
const { createSim } = require('./sim-loader');
const core = require('./room-core');
Object.assign(core.NetEnv, {
  createSim,
  randHex: n => crypto.randomBytes(n).toString('hex'),
  randInt: n => crypto.randomInt(n),
  b64: u8 => Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64'),
  now: () => Number(process.hrtime.bigint() / 1000n) / 1000,
});
module.exports = { Room: core.NetRoom, RoomManager: core.NetRoomManager, netAttach: core.netAttach };
