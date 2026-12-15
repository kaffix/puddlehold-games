import { H, W, SPAWN, EXIT } from './config';
import { field } from './path';

export type Rng = () => number;
export type ObstType = 'pond' | 'tree' | 'rock' | 'hedge';
export interface Obstacle { x: number; y: number; t: ObstType }

export interface Biome {
  name: string;
  ground: number[];
  gvar: number[];
  tuft: string;
  dots: string[];
  road: string[];
  water: string;
  water2: string;
  shore: string;
  frame: string;
  tree: string;
  rock: string[];
  trim: string;
  weather: string;
  counts: { tree: number[]; rock: number[]; pool: number };
  names: Record<string, string>;
  titles: Record<string, string>;
  pal: Record<string, Record<string, string | number>>;
  /** Theme maps only: special ground patches (see FLOOR) */
  floor?: FloorKind;
}

/** Special ground of the theme maps: speed factor for creeps and the hero standing on it */
export type FloorKind = 'mud' | 'ice' | 'rubble';
export const FLOOR: Record<FloorKind, { id: number; speed: number }> = {
  mud: { id: 1, speed: 0.6 },
  ice: { id: 2, speed: 1.5 },
  rubble: { id: 3, speed: 0.45 },
};
export const FLOOR_SPEED = [1, FLOOR.mud.speed, FLOOR.ice.speed, FLOOR.rubble.speed];

/* Gebiete: Aussehen (reine Daten), Gegnernamen, Farben */
export const BIOMES: Record<string, Biome> = {
  wald: {name:'Waldgebiet',ground:[66,118,48],gvar:[16,26,12],tuft:'#3f7233',dots:['#f4e27a','#f2f2f2'],
    road:['#6b5233','#a58659','rgba(224,204,156,.35)'],water:'#5a8497',water2:'rgba(150,210,235,.55)',shore:'#8c7a4a',frame:'#4a3524',
    tree:'mix',rock:['#8b8d91','#a9acb1','#74767a'],trim:'',weather:'leaves',
    counts:{tree:[7,10],rock:[3,4],pool:1},
    names:{bettler:'Bettler',raeuber:'Räuber',haendler:'Händler',soldat:'Soldat',krieger:'Krieger',ritter:'Ritter',hauptmann:'Hauptmann',rabe:'Rabe',boss1:'Steuereintreiber',boss2:'Graf Gierig',boss3:'König Hohlkopf'},
    titles:{bettler:'Hungrige Bettler',raeuber:'Flinke Räuber',haendler:'Gierige Händler',soldat:'Müde Soldaten',krieger:'Wilde Krieger',ritter:'Rostige Ritter',hauptmann:'Hauptmann und Gefolge',rabe:'Wütende Raben',boss1:'Der Steuereintreiber',boss2:'Graf Gierig',boss3:'König Hohlkopf'},
    pal:{}},
  winter: {name:'Wintergebiet',ground:[214,224,234],gvar:[-14,-10,-4],tuft:'#b9c6d3',dots:['#ffffff','#dbe8f5'],
    road:['#7d7366','#a99a86','rgba(240,240,240,.35)'],water:'#bfe0ef',water2:'rgba(255,255,255,.7)',shore:'#8fa3b4',frame:'#3b4a5c',
    tree:'snow',rock:['#7f8a94','#9aa6b1','#66707a'],trim:'fur',weather:'snow',
    counts:{tree:[6,9],rock:[3,5],pool:1},
    names:{bettler:'Holzfäller',raeuber:'Wilderer',haendler:'Pelzhändler',soldat:'Nordmann',krieger:'Berserker',ritter:'Eisritter',hauptmann:'Jarl',rabe:'Schnee-Eule',boss1:'Winterzöllner',boss2:'Gräfin Frostig',boss3:'Eiskönig Kaltherz'},
    titles:{bettler:'Frierende Holzfäller',raeuber:'Heimliche Wilderer',haendler:'Zähe Pelzhändler',soldat:'Raue Nordmänner',krieger:'Tobende Berserker',ritter:'Klirrende Eisritter',hauptmann:'Jarl und Gefolge',rabe:'Lautlose Schnee-Eulen',boss1:'Der Winterzöllner',boss2:'Gräfin Frostig',boss3:'Eiskönig Kaltherz'},
    pal:{bettler:{a:'#6d6f7a',hat:'#8a7f72',leg:'#4a4d58',b:'#c9c2b5'},raeuber:{a:'#2d3a4e',hat:'#1f2a3a',b:'#5a6a7a'},haendler:{a:'#3f5a8a',hat:'#2f3f5a',b:'#c9c2b5'},
      soldat:{a:'#5a7a9a',hat:'#c3ccd6',b:'#e3e9ed',acc:'#2f3f5a'},krieger:{a:'#4a3a5a',b:'#f1eee6',hat:'#9aa5b1',hair:'#e8d9b0'},ritter:{a:'#d3dde8',b:'#2a4a7a',acc:'#8ec5ff'},
      hauptmann:{a:'#2f3f5a',b:'#4a6a9a',hat:'#c9d1d9'},rabe:{a:'#d8dde3',b:'#eef2f5',acc:'#f0c060',skin:'#eef2f5',owl:1},
      boss1:{a:'#2f4a6a',hat:'#15171c'},boss2:{a:'#2a4a8a',hat:'#bfe0ef'},boss3:{a:'#1f3a6a',b:'#8ec5ff',hat:'#bfe0ef'}}},
  sand: {name:'Sandgebiet',ground:[214,186,120],gvar:[14,12,8],tuft:'#b89a5a',dots:['#8a7050','#f6ecd2'],
    road:['#a07c44','#d2b47a','rgba(255,240,200,.3)'],water:'#5a8f93',water2:'rgba(200,245,250,.6)',shore:'#6f8a4a',frame:'#6b4a24',
    tree:'palm',rock:['#b89a6a','#d2b48a','#9a7a4a'],trim:'scarf',weather:'dust',
    counts:{tree:[4,6],rock:[5,7],pool:1},
    names:{bettler:'Pilger',raeuber:'Wegelagerer',haendler:'Karawanenhändler',soldat:'Wüstenwache',krieger:'Säbelkämpfer',ritter:'Sandritter',hauptmann:'Scheich',rabe:'Geier',boss1:'Salzsteuerer',boss2:'Emir Habgier',boss3:'Sultan Sandkopf'},
    titles:{bettler:'Durstige Pilger',raeuber:'Flinke Wegelagerer',haendler:'Gierige Karawanenhändler',soldat:'Müde Wüstenwache',krieger:'Wilde Säbelkämpfer',ritter:'Glühende Sandritter',hauptmann:'Scheich und Gefolge',rabe:'Kreisende Geier',boss1:'Der Salzsteuerer',boss2:'Emir Habgier',boss3:'Sultan Sandkopf'},
    pal:{bettler:{a:'#c9b58a',hat:'#a88a52',leg:'#7a6a4a'},raeuber:{a:'#5a3a2a',hat:'#3a2a1a',b:'#d9a441'},haendler:{a:'#b8422a',hat:'#f0c867',b:'#c9a45a'},
      soldat:{a:'#c9a45a',hat:'#d9a441',b:'#8b1e2d',acc:'#8b1e2d'},krieger:{a:'#7a2a1a',b:'#f0d8a0',hat:'#d9a441',hair:'#2a1a0a'},ritter:{a:'#e8d8b0',b:'#8b1e2d',acc:'#f0c867'},
      hauptmann:{a:'#8b1e2d',b:'#f0c867',hat:'#d9a441'},rabe:{a:'#5a3a22',b:'#7a5a3a',acc:'#f0e0a0',skin:'#d14a3a'},
      boss1:{a:'#7a4a1a',hat:'#f0c867'},boss2:{a:'#b8422a',hat:'#f0c867'},boss3:{a:'#5a1a5a',b:'#f0c867'}}},
  herbst: {name:'Herbstgebiet',ground:[150,118,52],gvar:[22,18,10],tuft:'#8a6a2a',dots:['#d14a3a','#f0a020'],
    road:['#5a3a22','#9a7a4a','rgba(240,210,150,.35)'],water:'#4f6d78',water2:'rgba(200,220,220,.5)',shore:'#7a5a3a',frame:'#5a2e1a',
    tree:'autumn',rock:['#7a6a5a','#9a8a7a','#5a4a3a'],trim:'',weather:'fall',
    counts:{tree:[8,11],rock:[2,4],pool:1},
    names:{bettler:'Landstreicher',raeuber:'Kürbisdieb',haendler:'Weinhändler',soldat:'Erntewache',krieger:'Vogelscheuche',ritter:'Kürbisritter',hauptmann:'Erntevogt',rabe:'Krähe',boss1:'Zehnteintreiber',boss2:'Gräfin Kürbis',boss3:'König Laubkopf'},
    titles:{bettler:'Müde Landstreicher',raeuber:'Freche Kürbisdiebe',haendler:'Beschwipste Weinhändler',soldat:'Strenge Erntewache',krieger:'Wandelnde Vogelscheuchen',ritter:'Knorrige Kürbisritter',hauptmann:'Erntevogt und Gefolge',rabe:'Krächzende Krähen',boss1:'Der Zehnteintreiber',boss2:'Gräfin Kürbis',boss3:'König Laubkopf'},
    pal:{bettler:{a:'#7a5a3a',hat:'#4a3a2a',b:'#c9a45a'},raeuber:{a:'#4a3a2a',hat:'#e07a20',b:'#2a4a2a'},haendler:{a:'#7a1e3a',hat:'#4a2a1a',b:'#c9a45a',acc:'#f0a020'},
      soldat:{a:'#8a5a2a',b:'#f0c867',hat:'#6a4a2a',acc:'#5a3a1a'},krieger:{a:'#c9a45a',b:'#f0a020',hat:'#8a6a2a',hair:'#e07a20',leg:'#8a6a3a',skin:'#d9b27a'},ritter:{a:'#b07a3a',b:'#e07a20',acc:'#2a5a2a'},
      hauptmann:{a:'#5a2a1a',b:'#e07a20',hat:'#d9a441'},rabe:{a:'#1a1a22',b:'#2a2a33',acc:'#5a5a66',skin:'#2a2a33'},
      boss1:{a:'#4a3a2a',hat:'#2a1a0a'},boss2:{a:'#e07a20',hat:'#2a5a2a',b:'#f0c867'},boss3:{a:'#8a2a1a',b:'#e07a20',hat:'#d14a3a'}}},
  wasser: {name:'Wassergebiet',ground:[72,112,78],gvar:[12,18,14],tuft:'#5a9a7a',dots:['#9ad0c8','#f2f2f2'],
    road:['#5a4126','#8a6a3f','rgba(240,220,170,.3)'],water:'#53768e',water2:'rgba(170,220,245,.55)',shore:'#6a7a4a',frame:'#2f4a3a',
    tree:'reed',rock:['#6f7a7a','#8a9696','#5a6464'],trim:'bandana',weather:'rain',
    counts:{tree:[6,9],rock:[2,3],pool:2},
    names:{bettler:'Schiffbrüchiger',raeuber:'Schmuggler',haendler:'Fischhändler',soldat:'Matrose',krieger:'Seeräuber',ritter:'Hafenwache',hauptmann:'Admiral',rabe:'Möwe',boss1:'Hafenmeister',boss2:'Kapitän Knurrhahn',boss3:'Meereskönig Salzbart'},
    titles:{bettler:'Nasse Schiffbrüchige',raeuber:'Leise Schmuggler',haendler:'Stinkende Fischhändler',soldat:'Schwankende Matrosen',krieger:'Wilde Seeräuber',ritter:'Rostige Hafenwache',hauptmann:'Admiral und Gefolge',rabe:'Kreischende Möwen',boss1:'Der Hafenmeister',boss2:'Kapitän Knurrhahn',boss3:'Meereskönig Salzbart'},
    pal:{bettler:{a:'#4a6a6a',hat:'#2a4a5a'},raeuber:{a:'#2a3a3a',b:'#d14a3a',hat:'#d14a3a'},haendler:{a:'#2f6a8a',hat:'#1f3a4a',b:'#8a9aa0'},
      soldat:{a:'#2f5d9e',b:'#f1eee6',hat:'#2a3a4a',acc:'#1f3a4a'},krieger:{a:'#6a1a1a',b:'#f1eee6',hat:'#2a2a2a',hair:'#1a1a1a'},ritter:{a:'#8a9aa8',b:'#1f5a7a',acc:'#6fe3f5'},
      hauptmann:{a:'#1f3a5a',b:'#d9a441',hat:'#2a2a2a'},rabe:{a:'#c9d1d9',b:'#f4f6f8',acc:'#f0a020',skin:'#f4f6f8'},
      boss1:{a:'#1f4a5a'},boss2:{a:'#2a5a7a',hat:'#6fe3f5'},boss3:{a:'#1a3a6a',b:'#6fe3f5'}}},
  keller: {name:'Burgkeller',ground:[104,98,90],gvar:[10,10,10],tuft:'#5a544c',dots:['#8a8478','#3a3530'],
    road:['#4a4038','#7a6a58','rgba(220,200,170,.25)'],water:'#3d4f5a',water2:'rgba(150,190,210,.4)',shore:'#5a544c',frame:'#2a2420',
    tree:'cellar',rock:['#7a746a','#948e84','#5e5850'],trim:'',weather:'',floor:'rubble',
    counts:{tree:[7,10],rock:[3,5],pool:1},
    names:{bettler:'Kellerassel',raeuber:'Weindieb',haendler:'Mundschenk',soldat:'Kerkerwache',krieger:'Folterknecht',ritter:'Rostritter',hauptmann:'Kastellan',rabe:'Fledermaus',boss1:'Kerkermeister',boss2:'Baronin Moder',boss3:'König Gruftbart'},
    titles:{bettler:'Krabbelnde Kellerasseln',raeuber:'Durstige Weindiebe',haendler:'Torkelnde Mundschenke',soldat:'Gähnende Kerkerwachen',krieger:'Grimmige Folterknechte',ritter:'Quietschende Rostritter',hauptmann:'Kastellan und Gefolge',rabe:'Flatternde Fledermäuse',boss1:'Der Kerkermeister',boss2:'Baronin Moder',boss3:'König Gruftbart'},
    pal:{}},
  sumpf: {name:'Sumpfgebiet',ground:[84,98,56],gvar:[12,14,10],tuft:'#4a5a2a',dots:['#a0b060','#d8d0a0'],
    road:['#4a3a22','#7a6a42','rgba(220,210,160,.3)'],water:'#4a5a48',water2:'rgba(170,200,160,.45)',shore:'#5a5a32',frame:'#2f3a22',
    tree:'reed',rock:['#6a6a5a','#848470','#50503f'],trim:'',weather:'rain',floor:'mud',
    counts:{tree:[7,10],rock:[3,4],pool:1},
    names:{bettler:'Moorbauer',raeuber:'Torfstecher',haendler:'Kräuterweib',soldat:'Moorwache',krieger:'Sumpfschrat',ritter:'Moosritter',hauptmann:'Moorvogt',rabe:'Stechmücke',boss1:'Sumpfzöllner',boss2:'Gräfin Morast',boss3:'Unkenkönig'},
    titles:{bettler:'Nasse Moorbauern',raeuber:'Krumme Torfstecher',haendler:'Murmelnde Kräuterweiber',soldat:'Klamme Moorwachen',krieger:'Zottelige Sumpfschrate',ritter:'Bemooste Ritter',hauptmann:'Moorvogt und Gefolge',rabe:'Sirrende Stechmücken',boss1:'Der Sumpfzöllner',boss2:'Gräfin Morast',boss3:'Der Unkenkönig'},
    pal:{}},
  eis: {name:'Eishöhle',ground:[188,212,228],gvar:[-10,-8,-4],tuft:'#9ab8cc',dots:['#ffffff','#cfe6f5'],
    road:['#6a7480','#9aa8b4','rgba(240,250,255,.35)'],water:'#bfe0ef',water2:'rgba(255,255,255,.7)',shore:'#7f98ac',frame:'#2a3a4c',
    tree:'snow',rock:['#7f9aac','#a0bccc','#62788a'],trim:'fur',weather:'snow',floor:'ice',
    counts:{tree:[3,5],rock:[7,9],pool:1},
    names:{bettler:'Eissammler',raeuber:'Schneedieb',haendler:'Eishändler',soldat:'Höhlenwache',krieger:'Frostschrat',ritter:'Kristallritter',hauptmann:'Höhlenfürst',rabe:'Eisfledermaus',boss1:'Frostvogt',boss2:'Gräfin Glitzer',boss3:'Gletscherkönig'},
    titles:{bettler:'Bibbernde Eissammler',raeuber:'Flinke Schneediebe',haendler:'Frierende Eishändler',soldat:'Steife Höhlenwachen',krieger:'Wütende Frostschrate',ritter:'Klirrende Kristallritter',hauptmann:'Höhlenfürst und Gefolge',rabe:'Lautlose Eisfledermäuse',boss1:'Der Frostvogt',boss2:'Gräfin Glitzer',boss3:'Der Gletscherkönig'},
    pal:{}},
  fruehling: {name:'Frühlingswiese',ground:[96,150,62],gvar:[14,22,12],tuft:'#5a9a3a',dots:['#f4b6c8','#fff4a0'],
    road:['#6b5233','#a58659','rgba(224,204,156,.35)'],water:'#5a8fa7',water2:'rgba(170,225,245,.6)',shore:'#7a8a4a',frame:'#4a3524',
    tree:'blossom',rock:['#8b8d91','#a9acb1','#74767a'],trim:'',weather:'petals',
    counts:{tree:[7,10],rock:[2,3],pool:2},
    names:{bettler:'Bettler',raeuber:'Nesträuber',haendler:'Blumenhändler',soldat:'Maiwache',krieger:'Raufbold',ritter:'Blütenritter',hauptmann:'Maigraf',rabe:'Hummel',boss1:'Kräuterzöllner',boss2:'Gräfin Pollen',boss3:'König Lenzbart'},
    titles:{bettler:'Hungrige Bettler',raeuber:'Freche Nesträuber',haendler:'Duftende Blumenhändler',soldat:'Verschlafene Maiwachen',krieger:'Übermütige Raufbolde',ritter:'Geschmückte Blütenritter',hauptmann:'Maigraf und Gefolge',rabe:'Brummende Hummeln',boss1:'Der Kräuterzöllner',boss2:'Gräfin Pollen',boss3:'König Lenzbart'},
    pal:{}},
  tundra: {name:'Tundra',ground:[150,160,132],gvar:[12,12,10],tuft:'#7f8a6a',dots:['#e8ecef','#b8a070'],
    road:['#6a6052','#958a78','rgba(235,235,225,.3)'],water:'#9fc4d6',water2:'rgba(255,255,255,.6)',shore:'#7a8a7a',frame:'#3a4048',
    tree:'tundra',rock:['#7f8a94','#9aa6b1','#66707a'],trim:'fur',weather:'snow',
    counts:{tree:[3,5],rock:[6,9],pool:1},
    names:{bettler:'Rentierhirte',raeuber:'Pelzdieb',haendler:'Tranhändler',soldat:'Grenzwache',krieger:'Eisbär-Reiter',ritter:'Frostritter',hauptmann:'Steppenfürst',rabe:'Schneehuhn',boss1:'Pelzzöllner',boss2:'Gräfin Raureif',boss3:'Zar Eisbart'},
    titles:{bettler:'Frierende Rentierhirten',raeuber:'Flinke Pelzdiebe',haendler:'Stinkende Tranhändler',soldat:'Steife Grenzwachen',krieger:'Wilde Eisbär-Reiter',ritter:'Bereifte Frostritter',hauptmann:'Steppenfürst und Gefolge',rabe:'Gackernde Schneehühner',boss1:'Der Pelzzöllner',boss2:'Gräfin Raureif',boss3:'Zar Eisbart'},
    pal:{}},
  dungeon: {name:'Verlies',ground:[70,68,72],gvar:[8,8,8],tuft:'#3a383c',dots:['#5a5660','#2a282c'],
    road:['#3a3430','#6a5e52','rgba(220,200,170,.2)'],water:'#2f3d48',water2:'rgba(130,170,200,.35)',shore:'#4a4650',frame:'#1e1c20',
    tree:'dungeon',rock:['#6a666e','#848088','#504c54'],trim:'',weather:'',
    counts:{tree:[6,9],rock:[4,6],pool:1},
    names:{bettler:'Gefangener',raeuber:'Ausbrecher',haendler:'Schlüsselhändler',soldat:'Verlieswache',krieger:'Kettenknecht',ritter:'Knochenritter',hauptmann:'Kerkervogt',rabe:'Fledermaus',boss1:'Henker',boss2:'Baronin Finster',boss3:'König Moderzahn'},
    titles:{bettler:'Ausgehungerte Gefangene',raeuber:'Flinke Ausbrecher',haendler:'Klimpernde Schlüsselhändler',soldat:'Mürrische Verlieswachen',krieger:'Rasselnde Kettenknechte',ritter:'Klappernde Knochenritter',hauptmann:'Kerkervogt und Gefolge',rabe:'Flatternde Fledermäuse',boss1:'Der Henker',boss2:'Baronin Finster',boss3:'König Moderzahn'},
    pal:{}},
};
export const BIOORDER = ['wald', 'winter', 'sand', 'wasser', 'herbst'];
/** Theme maps with special ground; picked in the menu or by the daily maze, never at random */
export const THEMES = ['keller', 'sumpf', 'eis'];
/** Further worlds: offered in the menu and by Zaunwacht, not picked at random in classic games */
export const WORLDS = ['fruehling', 'tundra', 'dungeon'];
/** Menu order: seasons first, then the special worlds */
export const ALLBIOMES = ['fruehling', 'wald', 'herbst', 'winter', 'sand', 'tundra', 'wasser', 'sumpf', 'eis', 'keller', 'dungeon'];
/** Frozen ponds and icy look (winter and the ice cave) */
export const frozen = (bk: string): boolean => bk === 'winter' || bk === 'eis' || bk === 'tundra';

/* Zufällige Karte: Wasser, Bäume, Felsen; Tor, Burg und Heldenplatz bleiben frei, ein Weg muss existieren */
export function genMap(rng: Rng, b: Pick<Biome, 'counts'>): Obstacle[] {
  const c = b.counts;
  let list: Obstacle[] = [];
  let used: Record<number, number> = {};
  function free(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= W || y >= H || used[y * W + x]) return false;
    if (Math.abs(x - SPAWN.x) <= 1 && Math.abs(y - SPAWN.y) <= 1) return false;
    if (Math.abs(x - EXIT.x) <= 1 && Math.abs(y - EXIT.y) <= 1) return false;
    if (Math.abs(x - 5) <= 1 && Math.abs(y - 7) <= 1) return false;
    return true;
  }
  function put(x: number, y: number, t: ObstType): void { used[y * W + x] = 1; list.push({ x, y, t }); }
  function ri(a: number, b2: number): number { return a + Math.floor(rng() * (b2 - a + 1)); }
  for (let tries = 0; tries < 120; tries++) {
    list = []; used = {};
    let x: number, y: number, ok: boolean, n: number, i: number;
    for (let p = 0; p < c.pool; p++) {
      const pw = rng() < 0.65 ? 2 : 1, ph = rng() < 0.65 ? 2 : 1;
      for (i = 0; i < 30; i++) {
        x = ri(1, W - 2 - pw); y = ri(2, H - 3 - ph); ok = true;
        for (let yy = y; yy < y + ph; yy++) for (let xx = x; xx < x + pw; xx++) if (!free(xx, yy)) ok = false;
        if (ok) { for (let yy = y; yy < y + ph; yy++) for (let xx = x; xx < x + pw; xx++) put(xx, yy, 'pond'); break; }
      }
    }
    n = ri(c.tree[0]!, c.tree[1]!);
    for (i = 0; i < n * 4 && n > 0; i++) {
      x = rng() < 0.55 ? (rng() < 0.5 ? 0 : W - 1) : ri(0, W - 1); y = ri(0, H - 1);
      if (free(x, y)) { put(x, y, 'tree'); n--; }
    }
    n = ri(c.rock[0]!, c.rock[1]!);
    for (i = 0; i < n * 4 && n > 0; i++) {
      x = ri(1, W - 2); y = ri(1, H - 2);
      if (free(x, y)) { put(x, y, 'rock'); n--; }
    }
    const grid = new Uint8Array(W * H);
    list.forEach((o) => { grid[o.y * W + o.x] = 1; });
    const D = field(grid);
    let reach = 0;
    for (i = 0; i < D.length; i++) if (D[i]! >= 0) reach++;
    if (D[SPAWN.y * W + SPAWN.x]! >= 0 && D[7 * W + 5]! >= 0 && reach >= W * H - list.length - 2) return list;
  }
  return [{ x: 0, y: 2, t: 'tree' }, { x: 10, y: 3, t: 'tree' }, { x: 0, y: 8, t: 'tree' }, { x: 10, y: 10, t: 'tree' }, { x: 8, y: 3, t: 'rock' }, { x: 2, y: 10, t: 'rock' }, { x: 5, y: 10, t: 'pond' }, { x: 6, y: 10, t: 'pond' }];
}

/* Biotop wählen: Karte aus Startwert erzeugen (setBiome ohne DOM) */
export function setBiome(k: string, seed: number, rng: (seed: number) => Rng): { biome: Biome; obst: Obstacle[]; obstMap: Record<number, ObstType> } {
  const biome = BIOMES[k]!;
  const obst = genMap(rng(seed), biome);
  const obstMap: Record<number, ObstType> = {};
  obst.forEach((o) => { obstMap[o.y * W + o.x] = o.t; });
  return { biome, obst, obstMap };
}

/** Theme maps: patches of special ground on free cells (own rng stream, so the obstacle layout stays as before).
 *  Returns per cell 0 = normal or a FLOOR id. Gate, castle and the hero spot stay normal. */
export function genFloor(rng: Rng, b: Pick<Biome, 'floor'>, obst: ArrayLike<number>): Uint8Array {
  const g = new Uint8Array(W * H);
  if (!b.floor) return g;
  const id = FLOOR[b.floor].id, patches = 4 + Math.floor(rng() * 3);
  for (let p = 0; p < patches; p++) {
    let x = 1 + Math.floor(rng() * (W - 2)), y = 2 + Math.floor(rng() * (H - 4));
    const n = 3 + Math.floor(rng() * 4);
    for (let i = 0; i < n; i++) {
      const near = (Math.abs(x - SPAWN.x) <= 1 && Math.abs(y - SPAWN.y) <= 1) || (Math.abs(x - EXIT.x) <= 1 && Math.abs(y - EXIT.y) <= 1);
      if (!near && !obst[y * W + x]) g[y * W + x] = id;
      const d = Math.floor(rng() * 4);
      x = Math.max(0, Math.min(W - 1, x + (d === 0 ? 1 : d === 1 ? -1 : 0)));
      y = Math.max(1, Math.min(H - 2, y + (d === 2 ? 1 : d === 3 ? -1 : 0)));
    }
  }
  return g;
}
