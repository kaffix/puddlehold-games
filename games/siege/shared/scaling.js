// Multiplayer scaling: every extra hero makes enemies tougher and pays a bit more gold.
// One table, one function, applied in one place (Game.spawnCreep and the wave size), so no
// other code scales by player count on its own.
export const PARTY_SCALING = {
  hp: 0.40, // enemy HP: base * (1 + 0.40 * (N - 1))
  dmg: 0.15, // enemy damage: base * (1 + 0.15 * (N - 1)); hero HP is not scaled, so keep this low
  spawn: 0.20, // wave size: base * (1 + 0.20 * (N - 1))
  reward: 0.15, // gold per kill: base * (1 + 0.15 * (N - 1))
  bossCdFrom: 3, // from this many heroes on ...
  bossCd: 0.85, // ... boss abilities recharge 15 % faster
};

export function partyScale(n, cfg = PARTY_SCALING) {
  const k = Math.max(1, n) - 1;
  return {
    n: Math.max(1, n),
    hp: 1 + cfg.hp * k,
    dmg: 1 + cfg.dmg * k,
    spawn: 1 + cfg.spawn * k,
    reward: 1 + cfg.reward * k,
    bossCd: Math.max(1, n) >= cfg.bossCdFrom ? cfg.bossCd : 1,
  };
}
