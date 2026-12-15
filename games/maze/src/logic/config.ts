/* Konstanten und Spieldaten, 1:1 aus reference/legacy.html */
export const W = 11, H = 15, MAXW = 30;
export const SPAWN = { x: 1, y: 0 }, EXIT = { x: 9, y: 14 };
export const DIRS: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 0], [-1, 0], [0, -1]];
export const AURA_R = 3.2, HMAX = 10, SKMAX = 5, TMAX = 10;
/** Lives at the start and the most the feast or a card can heal to (ZAU-06) */
export const LIVES_MAX = 20;

export interface TowerType {
  name: string; cost: number; dmg: number; range: number; cd: number; color: string; desc: string; spd: number;
  splash?: number; slow?: number; poison?: number;
  /** Melee: hits up to this many creeps in range at once, no projectile */
  cleave?: number;
  /** Fence: blocks the path, never shoots, cannot be upgraded */
  wall?: boolean;
}
export type TowerKind = 'bogen' | 'katapult' | 'netz' | 'gift' | 'moench' | 'lands' | 'zaun';
export const TYPES: Record<TowerKind, TowerType> = {
  bogen: { name: 'Bogenturm', cost: 8, dmg: 6, range: 2.6, cd: 0.45, color: '#8ec5ff', desc: 'Schnell, ein Ziel', spd: 14 },
  katapult: { name: 'Katapult', cost: 15, dmg: 10, range: 2.3, cd: 1.1, color: '#ff8a3d', splash: 0.95, desc: 'Flächenschaden', spd: 7 },
  netz: { name: 'Netzwerfer', cost: 12, dmg: 3, range: 2.4, cd: 0.8, color: '#6fe3f5', slow: 0.4, desc: 'Verlangsamt Gegner', spd: 10 },
  gift: { name: 'Alchemist', cost: 14, dmg: 3, range: 2.6, cd: 1.0, color: '#a4e35f', poison: 1.6, desc: 'Gift über Zeit', spd: 8 },
  // Zaunwacht only (build bar ZORDER)
  moench: { name: 'Mönch', cost: 11, dmg: 5, range: 1.9, cd: 0.75, color: '#c9a45a', splash: 0.7, desc: 'Flaschen, kleine Fläche', spd: 9 },
  lands: { name: 'Landsknecht', cost: 16, dmg: 9, range: 1.3, cd: 0.8, color: '#d14a3a', cleave: 3, desc: 'Nahkampf, trifft bis zu drei', spd: 0 },
  zaun: { name: 'Zaun', cost: 2, dmg: 0, range: 0, cd: 1, color: '#8a6a3f', wall: true, desc: 'Versperrt den Weg', spd: 0 },
};
/** Classic Maze towers (multiplayer protocol, menu demo) */
export const ORDER: TowerKind[] = ['bogen', 'katapult', 'netz', 'gift'];
/** Zaunwacht build bar: fence first, then the guards; Landsknecht and catapult come with a card */
export const ZORDER: TowerKind[] = ['zaun', 'bogen', 'moench', 'netz', 'gift', 'lands', 'katapult'];
export const ALL_TOWERS = Object.keys(TYPES) as TowerKind[];
/** Waves of a Zaunwacht game */
export const ZAUN_WAVES = 15;
export const SKILLS: Array<{ k: string; short?: string; desc?: string }> = [
  { k: 'str', short: 'Stärke', desc: '+30 % Schaden' }, { k: 'spd', short: 'Tempo', desc: '+12 % Tempo' }, { k: 'a1' }, { k: 'a2' }, { k: 'pas' },
];

/* Gegner: Stufen steigen mit den Wellen */
export interface CreepDef {
  name: string; hp: number; sp: number; rew: number; sc: number; count?: number; fly?: number; boss?: number;
  /** Zaunwacht foes: flat armor per hit, lives lost at the castle, gold stolen at the castle, atlas figure of another kind */
  armor?: number; harm?: number; steal?: number; fig?: string; gap?: number;
}
export const CREEPS: Record<string, CreepDef> = {
  bettler: {name:'Bettler',hp:0.8,sp:1.2,rew:1,sc:0.9,count:12},
  raeuber: {name:'Räuber',hp:0.6,sp:2.1,rew:1,sc:0.95,count:14},
  // wave 9 used to triple the hp of wave 8 (ZAU-16): fewer, lighter traders, a lighter first boss
  haendler: {name:'Händler',hp:1.2,sp:0.9,rew:3,sc:1.05,count:6},
  soldat: {name:'Soldat',hp:1.2,sp:1.3,rew:1,sc:1.0,count:12},
  krieger: {name:'Krieger',hp:1.6,sp:1.4,rew:1.2,sc:1.1,count:12},
  ritter: {name:'Ritter',hp:2.6,sp:0.9,rew:1.5,sc:1.2,count:8},
  hauptmann: {name:'Hauptmann',hp:3.2,sp:1.1,rew:1.5,sc:1.15,count:10},
  rabe: {name:'Rabe',hp:0.7,sp:1.7,rew:1.2,sc:0.9,count:0,fly:1},
  boss1: {name:'Steuereintreiber',hp:7,sp:0.75,rew:30,sc:1.7,boss:1},
  boss2: {name:'Graf Gierig',hp:14,sp:0.75,rew:50,sc:1.8,boss:1},
  boss3: {name:'König Hohlkopf',hp:18,sp:0.7,rew:80,sc:2.0,boss:1},
  // hunter variant only (never in a wave): stats come from variants.ts hunterOf
  jaeger: {name:'Jäger',hp:1,sp:1.6,rew:1,sc:1.0},
  // Zaunwacht foes (never in a classic wave); wilderer, wolf and raubritter share the figures of raeuber, jaeger and ritter
  ratte: {name:'Ratte',hp:0.7,sp:1.5,rew:0.6,sc:0.7,gap:0.45},
  huhn: {name:'Kampfhuhn',hp:0.45,sp:2.3,rew:0.4,sc:0.7,gap:0.25},
  wilderer: {name:'Wilderer',hp:1.2,sp:1.1,rew:1.1,sc:0.95,fig:'raeuber',gap:0.7},
  wolf: {name:'Wolf',hp:0.9,sp:1.9,rew:1,sc:1.0,fig:'jaeger',gap:0.45},
  schwein: {name:'Schwein',hp:2.2,sp:0.9,rew:1.5,sc:0.9,armor:1,harm:2,gap:0.9},
  raubritter: {name:'Raubritter',hp:3.5,sp:0.8,rew:2,sc:1.2,armor:3,harm:2,fig:'ritter',gap:1.1},
  zehntgraf: {name:'Zehntgraf',hp:2.8,sp:1.1,rew:2.2,sc:1.1,armor:1,harm:2,steal:8,gap:1.1},
  troll: {name:'Höhlentroll',hp:9,sp:0.6,rew:5,sc:1.5,armor:2,harm:3,gap:2.2},
  schwarzritter: {name:'Schwarzer Ritter',hp:30,sp:0.55,rew:60,sc:1.8,boss:1,armor:4,harm:10,gap:1}
};
/** Atlas frame prefix of a creep kind (Zaunwacht foes may borrow another kind's figure) */
export function figOf(kind: string): string { return CREEPS[kind]?.fig ?? kind; }
export const TIERS: Array<{ from: number; k: string }> = [{ from: 1, k: 'bettler' }, { from: 5, k: 'raeuber' }, { from: 9, k: 'haendler' }, { from: 13, k: 'soldat' }, { from: 17, k: 'krieger' }, { from: 21, k: 'ritter' }, { from: 26, k: 'hauptmann' }];

/* Helden: vier Klassen */
export interface HeroAbility { name: string; short?: string; icon?: string; desc: string }
export interface HeroDef {
  name: string; style: string; range: number; dmg: number; cd: number; speed: number; atk: string; snd: string; fx?: string;
  a1?: HeroAbility; a2?: HeroAbility; pas: HeroAbility;
}
export type HeroKind = 'zauberer' | 'ritter' | 'amazone' | 'koch';
export const HEROES: Record<HeroKind, HeroDef> = {
  zauberer: {name:'Zauberer',style:'Zauberblitze auf Entfernung',range:2.5,dmg:1.0,cd:0.7,speed:2.4,atk:'bolt',snd:'zap',
    a1:{name:'Schock',icon:'bolt',desc:'Welle um ihn, Schaden und Bremse'},
    a2:{name:'Feuerball',short:'Feuer',icon:'fire',desc:'Explosion beim stärksten Gegner'},
    pas:{name:'Arkan',desc:'Türme in der Nähe +10 % Schaden'}},
  ritter: {name:'Ritter',style:'Schwert, harter Nahkampf',range:1.4,dmg:1.7,cd:0.75,speed:2.2,atk:'melee',snd:'hero_atk',fx:'#ffffff',
    a1:{name:'Wirbel',icon:'whirl',desc:'Schwerthieb im Kreis'},
    a2:{name:'Ansturm',icon:'charge',desc:'Springt zum stärksten Gegner, betäubt'},
    pas:{name:'Banner',desc:'Türme in der Nähe +10 % Schaden'}},
  amazone: {name:'Bannerträgerin',style:'Schnelle Wurfpfeile, große Reichweite',range:3.2,dmg:0.7,cd:0.45,speed:2.8,atk:'spear',snd:'speer',
    a1:{name:'Speerhagel',short:'Hagel',icon:'spears',desc:'Speere auf mehrere Gegner'},
    a2:{name:'Jagdrausch',short:'Rausch',icon:'rage',desc:'Doppeltes Tempo, mehr Schaden'},
    pas:{name:'Adlerauge',desc:'Türme in der Nähe +6 % Reichweite'}},
  koch: {name:'Kräuterfrau',style:'Kräuterstab im Nahkampf',range:1.5,dmg:1.3,cd:0.8,speed:2.3,atk:'melee',snd:'pan',fx:'#c9d1d9',
    a1:{name:'Pfefferwolke',short:'Pfeffer',icon:'pepper',desc:'Wolke bremst und brennt'},
    a2:{name:'Festmahl',icon:'feast',desc:'+1 Leben und Gold'},
    pas:{name:'Proviant',desc:'Mehr Gold für Gegner in seiner Nähe'}}
};
export const HORDER: HeroKind[] = ['zauberer', 'ritter', 'amazone', 'koch'];

/* Mehrspieler: Creeps, die man dem Gegner schicken kann */
export interface SendDef { k: string; cost: number; hp: number; limit: number }
export const SENDS: SendDef[] = [
  { k: 'bettler', cost: 4, hp: 0.9, limit: 12 },
  { k: 'raeuber', cost: 6, hp: 0.75, limit: 10 },
  { k: 'rabe', cost: 9, hp: 0.9, limit: 8 },
  { k: 'haendler', cost: 11, hp: 2.2, limit: 8 },
  { k: 'krieger', cost: 15, hp: 1.9, limit: 6 },
  { k: 'ritter', cost: 24, hp: 3.2, limit: 5 },
  { k: 'hauptmann', cost: 45, hp: 7, limit: 2 },
];
export const SENDMAP: Record<string, SendDef> = Object.fromEntries(SENDS.map((s) => [s.k, s]));
export function sendCost(s: SendDef, w: number): number { return Math.round(s.cost * (1 + 0.12 * (Math.max(1, w) - 1))); }
