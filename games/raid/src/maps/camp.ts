// The siege camp in front of Castle Mumpitz: backdrop for the title screen and the camp menus.
import type { MapDef } from "../engine/map";

export const CAMP: MapDef = {
  id: "camp",
  theme: "meadow",
  goal: "exit",
  rows: [
    "OOOOOOOOOOOOOOOOOOOOOOOO",
    "O..T....T......T.....TO",
    "O.....v.....v.......t.O",
    "O..t.....,,,,..........O",
    "O.......,,.x.,,....T...O",
    "O..v...,,..P..,,.......O",
    "O......,,.....,,..v....O",
    "O..b....,,,,,,,..h.....O",
    "O....c.......,,....u...O",
    "O..T.....f.f..,,.....T.O",
    "O.............,,.......O",
    "OOOOOOOOOOOOOOOOOOOOOOOO",
  ],
};
