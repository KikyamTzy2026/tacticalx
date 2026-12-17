// Weapon definitions shared by the authoritative server and the client (HUD, prediction, effects).
// Angles are radians. Times are seconds. Damage is per bullet/pellet at point blank.
export const WEAPONS = {
  ak47: {
    id: 'ak47', name: 'AK-47', slot: 'primary', auto: true,
    damage: 36, rate: 0.1, mag: 30, reserve: 90, reload: 2.4, headshot: 4, rangeMod: 0.98, pellets: 1,
    spread: 0.0025, moveSpread: 0.02, airSpread: 0.06, bloom: 0.0035, bloomMax: 0.028,
    recoil: 0.016, recoilYaw: 0.006, speed: 0.93, adsSpeed: 0.8, zoom: 1.3, scope: false, draw: 0.45,
  },
  m4a1: {
    id: 'm4a1', name: 'M4A1', slot: 'primary', auto: true,
    damage: 33, rate: 0.09, mag: 30, reserve: 90, reload: 2.2, headshot: 4, rangeMod: 0.97, pellets: 1,
    spread: 0.002, moveSpread: 0.018, airSpread: 0.055, bloom: 0.003, bloomMax: 0.024,
    recoil: 0.013, recoilYaw: 0.004, speed: 0.95, adsSpeed: 0.8, zoom: 1.3, scope: false, draw: 0.4,
  },
  awp: {
    id: 'awp', name: 'AWP Sniper', slot: 'primary', auto: false,
    damage: 115, rate: 1.45, mag: 5, reserve: 20, reload: 3.6, headshot: 1, rangeMod: 0.99, pellets: 1,
    spread: 0.0005, unscoped: 0.09, moveSpread: 0.06, airSpread: 0.15, bloom: 0, bloomMax: 0,
    recoil: 0.05, recoilYaw: 0, speed: 0.8, adsSpeed: 0.6, zoom: 4, scope: true, draw: 0.8,
  },
  shotgun: {
    id: 'shotgun', name: 'Shotgun', slot: 'primary', auto: false,
    damage: 15, rate: 0.9, mag: 8, reserve: 32, reload: 2.8, headshot: 2, rangeMod: 0.7, pellets: 8,
    spread: 0.038, moveSpread: 0.01, airSpread: 0.02, bloom: 0, bloomMax: 0,
    recoil: 0.05, recoilYaw: 0.008, speed: 0.9, adsSpeed: 0.85, zoom: 1.15, scope: false, draw: 0.6,
  },
  deagle: {
    id: 'deagle', name: 'Desert Eagle', slot: 'secondary', auto: false,
    damage: 53, rate: 0.25, mag: 7, reserve: 35, reload: 2.2, headshot: 3.5, rangeMod: 0.81, pellets: 1,
    spread: 0.003, moveSpread: 0.03, airSpread: 0.08, bloom: 0.012, bloomMax: 0.04,
    recoil: 0.04, recoilYaw: 0.01, speed: 1.0, adsSpeed: 0.9, zoom: 1.2, scope: false, draw: 0.35,
  },
  glock: {
    id: 'glock', name: 'Glock-18', slot: 'secondary', auto: false,
    damage: 20, rate: 0.15, mag: 20, reserve: 120, reload: 2.0, headshot: 4, rangeMod: 0.9, pellets: 1,
    spread: 0.004, moveSpread: 0.025, airSpread: 0.07, bloom: 0.006, bloomMax: 0.03,
    recoil: 0.012, recoilYaw: 0.005, speed: 1.0, adsSpeed: 0.9, zoom: 1.2, scope: false, draw: 0.3,
  },
};

export const WEAPON_ORDER = Object.keys(WEAPONS);
export const PRIMARIES = WEAPON_ORDER.filter((id) => WEAPONS[id].slot === 'primary');
export const SECONDARIES = WEAPON_ORDER.filter((id) => WEAPONS[id].slot === 'secondary');
export const DEFAULT_LOADOUT = { primary: 'ak47', secondary: 'deagle' };
export const LEG_MULTIPLIER = 0.75;
export const MAX_HEALTH = 100;

/** Movement speed multiplier for a weapon (shared so client prediction matches the server). */
export function speedMul(id, ads) {
  const w = WEAPONS[id];
  if (!w) return 1;
  return w.speed * (ads ? w.adsSpeed : 1);
}
