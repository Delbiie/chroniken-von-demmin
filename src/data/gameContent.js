/**
 * PHANTOM VON DEMMIN — Roles, Gadgets, Transport Modes & Real Demmin Relics
 * Fully bilingual (German default + English).
 */

export const MAX_ROUNDS = 15;
export const REVEAL_ROUNDS = [3, 6, 9, 12, 15];

export const TRANSPORT_MODES = {
  street: {
    id: 'street',
    icon: '🚶',
    color: '#f59e0b',
    name: { de: 'Straße / Fußweg', en: 'Street / Foot' },
  },
  water: {
    id: 'water',
    icon: '⛵',
    color: '#38bdf8',
    name: { de: 'Peene-Boot', en: 'Peene River Boat' },
  },
  express: {
    id: 'express',
    icon: '🚨',
    color: '#c084fc',
    name: { de: 'Express (B110/B194)', en: 'Express (B110/B194)' },
  },
  fog: {
    id: 'fog',
    icon: '☁️',
    color: '#94a3b8',
    name: { de: 'Peene-Nebel (Verdeckt)', en: 'Peene Fog (Hidden)' },
  },
};

export const DETECTIVES = [
  {
    id: 'det_water',
    icon: '🚤',
    color: '#0284c7',
    lightColor: '#7dd3fc',
    startLocation: 'stadthafen',
    name: { de: 'Käpt’n Peene', en: 'Capt. Peene' },
    role: { de: 'Wasserschutzpolizei', en: 'River Police' },
    gadgetId: 'water_sprint',
    gadgetIcon: '🌊',
    gadgetCooldown: 3,
    gadgetName: { de: 'Fluss-Sprint', en: 'River Sprint' },
    gadgetDesc: {
      de: 'Fahre bis zu 2 Stationen weit über Peene, Tollense oder Trebel!',
      en: 'Dash up to 2 stops along the Peene, Tollense, or Trebel waterways!',
    },
  },
  {
    id: 'det_radar',
    icon: '🕵️',
    color: '#16a34a',
    lightColor: '#86efac',
    startLocation: 'marktplatz',
    name: { de: 'Kommissarin Kähler', en: 'Inspector Kähler' },
    role: { de: 'Altstadt-Kripo', en: 'Old Town CID' },
    gadgetId: 'radar_scan',
    gadgetIcon: '📡',
    gadgetCooldown: 2,
    gadgetName: { de: 'Zeugen-Radar', en: 'Witness Radar' },
    gadgetDesc: {
      de: 'Befragt Zeugen im Umkreis von 2 Stationen: Ist das Phantom in der Nähe?!',
      en: 'Scans witnesses within 2 hops: reveals whether the Phantom is nearby!',
    },
  },
  {
    id: 'det_block',
    icon: '🚨',
    color: '#ea580c',
    lightColor: '#fdba74',
    startLocation: 'bahnhof',
    name: { de: 'Wachtmeister Vogt', en: 'Officer Vogt' },
    role: { de: 'Brücken-Sperrtrupp', en: 'Bridge Lockdown Unit' },
    gadgetId: 'roadblock',
    gadgetIcon: '🚧',
    gadgetCooldown: 3,
    gadgetName: { de: 'Sperre / Klappbrücke', en: 'Bridge Lockdown' },
    gadgetDesc: {
      de: 'Sperrt seinen aktuellen Standort 2 Runden lang – das Phantom kann hier nicht durch!',
      en: 'Locks down his current location for 2 rounds — the Phantom cannot enter or cross!',
    },
  },
];

export const PHANTOM_RELICS = [
  {
    id: 'relic_crown',
    locId: 'marktplatz',
    icon: '👑',
    name: { de: 'Demminer Lilien-Siegel', en: 'Demmin Lily Seal' },
  },
  {
    id: 'relic_organ',
    locId: 'bartholomaei',
    icon: '🎺',
    name: { de: 'Goldene Grüneberg-Pfeife', en: 'Golden Grüneberg Pipe' },
  },
  {
    id: 'relic_castle',
    locId: 'haus_demmin',
    icon: '⚔️',
    name: { de: 'Pommersches Fürstenwappen', en: 'Pomeranian Ducal Crest' },
  },
  {
    id: 'relic_stars',
    locId: 'planetarium',
    icon: '🌟',
    name: { de: 'Zeiss-Sternenatlas', en: 'Zeiss Star Atlas' },
  },
  {
    id: 'relic_amber',
    locId: 'fischerinsel',
    icon: '💎',
    name: { de: 'Peene-Bernstein der Hanse', en: 'Hanseatic Peene Amber' },
  },
  {
    id: 'relic_grain',
    locId: 'luebecker_speicher',
    icon: '📜',
    name: { de: 'Lübecker Geheim-Urkunde', en: 'Secret Lübeck Charter' },
  },
];

export const ESCAPE_POINTS = ['bahnhof', 'trebel_muendung', 'meyenkrebs_ort', 'vorwerker_schweiz'];
