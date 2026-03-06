/**
 * Slug of Life — Conway's Game of Life with 1–4 player slug survival
 * Each slug has 7 random attributes that modify survival rules
 * Always 4 active slugs (human + AI to fill)
 */

// ─── Attribute Pool: mix of slug biology + anthropomorphic traits ───
const ATTRIBUTE_POOL = [
  // Slug traits
  { id: 'sliminess', name: 'Sliminess', desc: 'Spreads to adjacent empty cells', type: 'slug' },
  { id: 'slickness', name: 'Slickness', desc: 'Chance to survive when would die', type: 'slug' },
  { id: 'resilience', name: 'Resilience', desc: 'Survives with more neighbor ranges', type: 'slug' },
  { id: 'speed', name: 'Speed', desc: 'Reproduces with fewer neighbors', type: 'slug' },
  { id: 'adaptability', name: 'Adaptability', desc: 'Tolerates overpopulation', type: 'slug' },
  { id: 'moisture', name: 'Moisture Retention', desc: 'Survives longer in sparse areas', type: 'slug' },
  { id: 'regeneration', name: 'Regeneration', desc: 'Survives with just 1 neighbor', type: 'slug' },
  { id: 'toughness', name: 'Toughness', desc: 'Wins cell conflicts', type: 'slug' },
  { id: 'mucous', name: 'Mucous Production', desc: 'Extra birth chance in crowded areas', type: 'slug' },
  { id: 'camouflage', name: 'Camouflage', desc: 'Avoids predation by blending in', type: 'slug' },
  // Anthropomorphic
  { id: 'charisma', name: 'Charisma', desc: 'Attracts empty cells in competition', type: 'anthropomorphic' },
  { id: 'intelligence', name: 'Intelligence', desc: 'Smarter placement—birth with 3–4 neighbors', type: 'anthropomorphic' },
  { id: 'determination', name: 'Determination', desc: 'Second chance when dying', type: 'anthropomorphic' },
  { id: 'courage', name: 'Courage', desc: 'Expands into risky territory', type: 'anthropomorphic' },
  { id: 'curiosity', name: 'Curiosity', desc: 'Explores—birth in varied neighbor counts', type: 'anthropomorphic' },
  { id: 'resourcefulness', name: 'Resourcefulness', desc: 'Thrives with fewer resources', type: 'anthropomorphic' },
  { id: 'cunning', name: 'Cunning', desc: 'Outcompetes others for cells', type: 'anthropomorphic' },
  { id: 'empathy', name: 'Empathy', desc: 'Coexists—survives in crowded spaces', type: 'anthropomorphic' },
];

// Game constants
const GRID_W = 80;
const GRID_H = 60;
const CELL_SIZE = 20;
const SLUG_SPRITE_SIZE = 48;  // Scaled up for anthropomorphic units
const SLUG_BASE_GRID = 24;    // 24x24 for sharper features and weapons
const INITIAL_PATCH_SIZE = 3;  // Smaller starting groups = distinct warbands
const TOTAL_SLUGS = 4;
const TRAITS_PER_SLUG = 7;
const POINTS_BUDGET = 35;

// Species IDs: 0 = empty, 1–4 = the 4 active slugs
const COLORS = {
  0: [13, 20, 13],      // empty - dark
  1: [255, 107, 157],   // Player 1 - pink
  2: [107, 157, 255],   // Player 2 - blue
  3: [255, 184, 107],   // Player 3 - orange
  4: [107, 255, 157],   // Player 4 - mint
};

let currentAttributes = [];
let numHumanPlayers = 2;
let allSlugs = [];  // 4 entries: { attrs, name, isHuman }; species ID = index + 1
let speciesSprites = {};  // speciesId -> sprite sheet canvas (4 frames: idle0, idle1, combat, death)
let grid = [];
let nextGrid = [];
let generation = 0;
let speciesExtinct = {};
let lastExtinctionYear = {};
let simRunning = false;
let simSpeed = 0.25;  // generations per second (default: 1 step every 4 sec)
let animationId = null;
let lastStepTime = 0;
let simHistory = [];  // for replay
let replayMode = false;
let replayFrame = 0;

// Battle effects (driven by grid state)
let projectiles = [];   // { x, y, dx, dy, speciesId, life }
let deathEffects = [];  // { gx, gy, progress }
let birthEffects = [];  // { gx, gy, speciesId, progress }
let prevGridForEffects = null;

// ─── Utility: pick N random from array ───
function pickRandom(arr, n) {
  const shuffled = [...arr].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, n);
}

// ─── Get random attribute set (must have mix) ───
function getRandomAttributes() {
  const slugTraits = ATTRIBUTE_POOL.filter(a => a.type === 'slug');
  const anthropo = ATTRIBUTE_POOL.filter(a => a.type === 'anthropomorphic');
  const fromSlug = pickRandom(slugTraits, Math.min(4, TRAITS_PER_SLUG));
  const fromAnthro = pickRandom(anthropo, TRAITS_PER_SLUG - fromSlug.length);
  return [...fromSlug, ...fromAnthro].sort(() => Math.random() - 0.5);
}

// ─── Compute species rules from attributes ───
function getSpeciesRules(attrs) {
  const v = (id) => attrs[id] ?? 5;
  return {
    // Survival: [min, max] neighbor count to survive (base 2-3)
    surviveMin: Math.max(0, 2 - Math.floor((v('resilience') + v('moisture') + v('regeneration') / 2 + v('resourcefulness') / 4) / 7)),
    surviveMax: Math.min(8, 3 + Math.floor((v('resilience') + v('adaptability') + v('empathy') / 2) / 5)),
    surviveOnOne: v('regeneration') >= 7,
    birthNeighbors: v('speed') >= 8 ? 2 : v('speed') >= 5 ? 3 : 4,
    birthAlsoFour: v('intelligence') >= 7,
    birthFlexible: v('curiosity') >= 6,
    spreadChance: (v('sliminess') / 10) * 0.4,
    deathEscapeChance: (v('slickness') + v('determination')) / 20,
    surviveOverpop: v('adaptability') >= 6 || v('empathy') >= 7,
    competition: (v('toughness') + v('charisma') + v('cunning')) / 3,
    mucousBirth: v('mucous') >= 6,
    courageBirth: v('courage') >= 7,
    // Camouflage: small bonus to escape death
    camouflageBonus: (v('camouflage') / 10) * 0.1,
  };
}

// ─── Initialize game ───
function initGame() {
  currentAttributes = getRandomAttributes();
  generation = 0;
  speciesExtinct = {};
  lastExtinctionYear = {};
  grid = Array(GRID_H).fill(null).map(() => Array(GRID_W).fill(0));
  nextGrid = grid.map(row => [...row]);
}

// ─── Place initial colony in corner for species 1–4 ───
const CORNER_REGIONS = [
  { x0: 0, y0: 0, x1: 9, y1: 9 },                    // top-left (species 1)
  { x0: GRID_W - 10, y0: 0, x1: GRID_W - 1, y1: 9 }, // top-right (species 2)
  { x0: 0, y0: GRID_H - 10, x1: 9, y1: GRID_H - 1 }, // bottom-left (species 3)
  { x0: GRID_W - 10, y0: GRID_H - 10, x1: GRID_W - 1, y1: GRID_H - 1 }, // bottom-right (species 4)
];

function placeColony(speciesId) {
  const idx = speciesId - 1;
  if (idx < 0 || idx >= 4) return;
  const r = CORNER_REGIONS[idx];
  const cx = Math.floor((r.x0 + r.x1) / 2);
  const cy = Math.floor((r.y0 + r.y1) / 2);
  const half = Math.floor(INITIAL_PATCH_SIZE / 2);
  for (let dy = -half; dy <= half; dy++) {
    for (let dx = -half; dx <= half; dx++) {
      const nx = cx + dx, ny = cy + dy;
      if (nx >= 0 && nx < GRID_W && ny >= 0 && ny < GRID_H && Math.random() < 0.6) {
        grid[ny][nx] = speciesId;
      }
    }
  }
}

// ─── Count neighbors by species ───
function countNeighbors(g, x, y) {
  const counts = {};
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = (x + dx + GRID_W) % GRID_W;
      const ny = (y + dy + GRID_H) % GRID_H;
      const s = g[ny][nx];
      counts[s] = (counts[s] || 0) + 1;
    }
  }
  return counts;
}

function totalNeighbors(counts) {
  return Object.entries(counts).reduce((s, [k, v]) => k !== '0' ? s + v : s, 0);
}

function sameSpeciesNeighbors(counts, speciesId) {
  return counts[speciesId] || 0;
}

// ─── Pick weapon type from top traits (returns weapon id or null) ───
const WEAPON_TRAITS = [
  { id: 'sword', attrs: ['toughness', 'courage'], priority: 1 },
  { id: 'club', attrs: ['toughness', 'determination'], priority: 2 },
  { id: 'dagger', attrs: ['cunning', 'speed'], priority: 1 },
  { id: 'spear', attrs: ['courage', 'speed'], priority: 2 },
  { id: 'scepter', attrs: ['charisma'], priority: 1 },
  { id: 'staff', attrs: ['intelligence', 'resourcefulness'], priority: 1 },
  { id: 'goo', attrs: ['sliminess', 'mucous'], priority: 1 },
  { id: 'mace', attrs: ['determination', 'toughness'], priority: 2 },
  { id: 'shield', attrs: ['resilience', 'adaptability'], priority: 1 },
  { id: 'branch', attrs: ['resourcefulness', 'curiosity'], priority: 2 },
  { id: 'lantern', attrs: ['curiosity'], priority: 1 },
  { id: 'vine', attrs: ['regeneration', 'empathy'], priority: 2 },
];

function pickWeapon(attrs) {
  const v = (id) => attrs[id] ?? 0;
  let best = { weapon: null, score: 0 };
  for (const w of WEAPON_TRAITS) {
    let score = 0;
    for (const a of w.attrs) score += v(a) * (2 - w.priority * 0.3);
    if (score > best.score && score >= 6) best = { weapon: w.id, score };
  }
  return best.weapon;
}

// ─── Pick body shape from dominant trait ───
function scaleBodyTemplate(template16, outSize) {
  const inSize = 16;
  const out = Array(outSize).fill(null).map(() => Array(outSize).fill(0));
  for (let y = 0; y < outSize; y++) {
    for (let x = 0; x < outSize; x++) {
      const sy = Math.floor(y * inSize / outSize);
      const sx = Math.floor(x * inSize / outSize);
      if (template16[sy] && template16[sy][sx]) out[y][x] = 1;
    }
  }
  return out;
}

function pickBodyShape(attrs) {
  const v = (id) => attrs[id] ?? 0;
  const shapes = [
    { id: 'blocky', score: v('toughness') + v('determination') },
    { id: 'lean', score: v('speed') + v('cunning') * 0.8 },
    { id: 'thick', score: v('resilience') + v('adaptability') },
    { id: 'round', score: v('sliminess') + v('empathy') * 0.8 },
    { id: 'upright', score: v('courage') + v('charisma') },
    { id: 'compact', score: v('resourcefulness') + v('curiosity') * 0.8 },
  ];
  return shapes.reduce((a, b) => a.score >= b.score ? a : b).id;
}

// Frame IDs for sprite sheet
const FRAME_IDLE0 = 0;
const FRAME_IDLE1 = 1;
const FRAME_COMBAT = 2;
const FRAME_DEATH = 3;
const FRAME_COUNT = 4;

// ─── Generate anthropomorphic pixel-art slug sprite ───
// frameId: 0=idle0, 1=idle1, 2=combat, 3=death
function generateSlugPixelArt(attrs, baseColor, outputSize = SLUG_SPRITE_SIZE, frameId = 0) {
  const v = (id) => attrs[id] ?? 5;
  const S = SLUG_BASE_GRID;
  const pix = Array(S).fill(null).map(() => Array(S).fill(0)); // 0=transparent, 1=body, 2=dark, 3=highlight, 4=arm, 5=weapon

  const topAttrs = Object.entries(attrs || {})
    .filter(([, val]) => val > 0)
    .sort((a, b) => (b[1] || 0) - (a[1] || 0))
    .slice(0, 4)
    .map(([id]) => id);

  const hasCharisma = topAttrs.includes('charisma') || v('charisma') >= 7;
  const hasToughness = topAttrs.includes('toughness') || v('toughness') >= 7;
  const hasCunning = topAttrs.includes('cunning') || v('cunning') >= 7;
  const hasSpeed = topAttrs.includes('speed') || v('speed') >= 7;
  const hasResilience = topAttrs.includes('resilience') || v('resilience') >= 7;
  const hasSliminess = topAttrs.includes('sliminess') || v('sliminess') >= 6;
  const hasRegen = topAttrs.includes('regeneration') || v('regeneration') >= 6;
  const hasCamouflage = topAttrs.includes('camouflage') || v('camouflage') >= 6;
  const bigEyes = v('intelligence') >= 6 || v('curiosity') >= 6;
  const determined = v('determination') >= 7 || v('courage') >= 7;

  const bodyShape = pickBodyShape(attrs);
  const weapon = pickWeapon(attrs);

  // Frame-specific overrides
  const isCombat = frameId === FRAME_COMBAT;
  const isDeath = frameId === FRAME_DEATH;
  const isIdle1 = frameId === FRAME_IDLE1;

  // Scale factor from 16 to S (24)
  const scaleCoord = (v) => Math.round(v * S / 16);

  // ─── Variable body templates by shape (16x16 base, scaled to S) ───
  const bodyTemplates = {
    blocky: [  // broad, square shoulders, thick
      [0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],
    ],
    lean: [  // narrow, streamlined
      [0,0,0,0,0,0,1,1,1,1,0,0,0,0,0,0],
      [0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],
      [0,0,0,0,0,0,1,1,1,1,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,1,1,0,0,0,0,0,0,0],
    ],
    thick: [  // sturdy, wide torso
      [0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],
      [0,0,0,0,0,0,1,1,1,1,0,0,0,0,0,0],
    ],
    round: [  // blobby, soft
      [0,0,0,0,0,0,1,1,1,1,0,0,0,0,0,0],
      [0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],
      [0,0,0,0,0,0,1,1,1,1,0,0,0,0,0,0],
    ],
    upright: [  // tall, proud
      [0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],
      [0,0,0,0,0,0,1,1,1,1,0,0,0,0,0,0],
    ],
    compact: [  // squat, efficient
      [0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],
      [0,0,0,0,0,0,1,1,1,1,0,0,0,0,0,0],
    ],
  };
  const body16 = bodyTemplates[bodyShape] || bodyTemplates.upright;
  const body = scaleBodyTemplate(body16, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (body[y] && body[y][x]) pix[y][x] = 1;
    }
  }

  // ─── Variable antenna: length and style ───
  const longAntenna = v('curiosity') >= 7 || v('intelligence') >= 7;
  const singleAntenna = hasCunning;
  const c7 = scaleCoord(7), c8 = scaleCoord(8), c5 = scaleCoord(5), c10 = scaleCoord(10);
  const c6 = scaleCoord(6), c9 = scaleCoord(9);
  if (singleAntenna) {
    pix[0][c7] = 2; pix[0][c8] = 2; pix[1][c7] = 1; pix[1][c8] = 1;
    if (longAntenna) { pix[0][c6] = 2; pix[0][c9] = 2; pix[0][c5] = 2; pix[0][c10] = 2; }
  } else {
    const l = Math.floor(S/2) - 1, r = Math.floor(S/2) + 2;
    pix[0][l] = 2; pix[0][r] = 2; pix[1][l] = 1; pix[1][r] = 1;
    pix[0][Math.max(0,l-1)] = 2; pix[0][Math.min(S-1,r+1)] = 2;
    if (longAntenna) { pix[0][Math.max(0,l-2)] = 2; pix[0][Math.min(S-1,r+2)] = 2; }
  }

  // ─── Arms: position varies (raised for combat traits or combat frame) ───
  const armsRaised = isDeath ? false : (isCombat || determined || weapon);
  const armRow = armsRaised ? scaleCoord(5) : scaleCoord(7);
  const armL0 = scaleCoord(0), armL1 = scaleCoord(1), armR0 = scaleCoord(14), armR1 = scaleCoord(15);
  pix[armRow][armL0] = 4; pix[armRow][armL1] = 4; pix[armRow+1][armL0] = 4;
  pix[armRow][armR0] = 4; pix[armRow][armR1] = 4; pix[armRow+1][armR1] = 4;
  if ((bodyShape === 'blocky' || bodyShape === 'thick') && armRow + 2 < S) {
    pix[armRow+2][armL0] = 4; pix[armRow+2][armR1] = 4;
  }

  // ─── Eyes: size and style ───
  const eyeColL = hasCunning ? scaleCoord(4) : scaleCoord(3);
  const eyeColR = hasCunning ? scaleCoord(11) : scaleCoord(12);
  const eyeVal = 2;
  const eyeRow = scaleCoord(2);
  if (bigEyes) {
    for (let dy = 0; dy <= 1; dy++)
      for (let dx = 0; dx <= 1; dx++) {
        if (eyeRow+dy < S && eyeColL+dx < S) pix[eyeRow+dy][eyeColL+dx] = eyeVal;
        if (eyeRow+dy < S && eyeColR+dx < S) pix[eyeRow+dy][eyeColR+dx] = eyeVal;
      }
    if (hasCharisma && eyeRow < S) pix[eyeRow][eyeColL] = 0;
  } else {
    pix[eyeRow][eyeColL] = eyeVal; if (eyeColL+1 < S) pix[eyeRow][eyeColL+1] = eyeVal;
    pix[eyeRow][eyeColR] = eyeVal; if (eyeColR+1 < S) pix[eyeRow][eyeColR+1] = eyeVal;
  }

  // ─── Expression ───
  const mouthRow = bodyShape === 'compact' ? scaleCoord(5) : scaleCoord(6);
  const m5 = scaleCoord(5), m10 = scaleCoord(10), m6 = scaleCoord(6), m7 = scaleCoord(7), m8 = scaleCoord(8), m9 = scaleCoord(9);
  if (hasCharisma && mouthRow < S) {
    for (let mx = m5; mx <= m10 && mx < S; mx++) pix[mouthRow][mx] = 2;
  } else if (determined || hasToughness) {
    for (let mx = m6; mx <= m9 && mx < S; mx++) pix[mouthRow][mx] = 2;
  } else if (hasCunning) {
    if (mouthRow < S && m7 < S) pix[mouthRow][m7] = 2;
    if (mouthRow < S && m8 < S) pix[mouthRow][m8] = 2;
  }

  // Regeneration / tough spots
  const r7 = scaleCoord(7), r2 = scaleCoord(2), r13 = scaleCoord(13);
  if ((hasRegen || hasToughness) && r7 < S) {
    pix[r7][r2] = pix[r7][r2] === 1 ? 2 : pix[r7][r2];
    pix[r7][r13] = pix[r7][r13] === 1 ? 2 : pix[r7][r13];
  }

  // Sliminess highlights
  const s2 = scaleCoord(2), s4r = scaleCoord(4), s6 = scaleCoord(6), s9 = scaleCoord(9), s11 = scaleCoord(11);
  if (hasSliminess) {
    if (s2 < S && s6 < S) pix[s2][s6] = pix[s2][s6] === 1 ? 3 : pix[s2][s6];
    if (s2 < S && s9 < S) pix[s2][s9] = pix[s2][s9] === 1 ? 3 : pix[s2][s9];
    if (s4r < S && s4r < S) pix[s4r][s4r] = pix[s4r][s4r] === 1 ? 3 : pix[s4r][s4r];
    if (s4r < S && s11 < S) pix[s4r][s11] = pix[s4r][s11] === 1 ? 3 : pix[s4r][s11];
  }

  // ─── Color definitions (needed for weapon and draw) ───
  const [r, g, b] = baseColor;
  const dark = hasCamouflage
    ? [Math.floor(r * 0.5), Math.floor(g * 0.5), Math.floor(b * 0.5)]
    : [Math.floor(r * 0.4), Math.floor(g * 0.4), Math.floor(b * 0.4)];
  const highlight = hasSliminess
    ? [Math.min(255, r + 60), Math.min(255, g + 60), Math.min(255, b + 60)]
    : [Math.min(255, r + 40), Math.min(255, g + 40), Math.min(255, b + 40)];
  const weaponColor = [Math.floor(r * 0.6), Math.floor(g * 0.6), Math.floor(b * 0.6)];

  // ─── Pixel weapons (held in right arm, drawn last; hidden in death frame) ───
  if (weapon && !isDeath) {
    const wx = scaleCoord(12); const wy = armRow;
    if (weapon === 'sword') {
      pix[wy][wx] = 5; pix[wy][wx+1] = 5; pix[wy][wx+2] = 5;
      pix[wy+1][wx+1] = 5; pix[wy+2][wx+1] = 5; pix[wy+3][wx+1] = 5;
      pix[wy-1][wx+1] = 5;  // crossguard
    } else if (weapon === 'club') {
      pix[wy][wx+1] = 5; pix[wy+1][wx] = 5; pix[wy+1][wx+1] = 5; pix[wy+1][wx+2] = 5;
      pix[wy+2][wx+1] = 5; pix[wy+3][wx+1] = 5; pix[wy+4][wx+1] = 5;
    } else if (weapon === 'dagger') {
      pix[wy][wx+1] = 5; pix[wy+1][wx+1] = 5; pix[wy+2][wx+1] = 5;
    } else if (weapon === 'spear') {
      pix[wy][wx+1] = 5; pix[wy+1][wx+1] = 5; pix[wy+2][wx+1] = 5;
      pix[wy+3][wx+1] = 5; pix[wy+4][wx+1] = 5; pix[wy+5][wx+1] = 5;
    } else if (weapon === 'scepter') {
      pix[wy][wx+1] = 5; pix[wy+1][wx+1] = 5; pix[wy+2][wx+1] = 5;
      pix[wy+3][wx] = 5; pix[wy+3][wx+1] = 5; pix[wy+3][wx+2] = 5;  // orb
    } else if (weapon === 'staff') {
      pix[wy][wx+1] = 5; pix[wy+1][wx+1] = 5; pix[wy+2][wx+1] = 5;
      pix[wy+3][wx+1] = 5; pix[wy+4][wx+1] = 5;
      pix[wy+2][wx] = 5; pix[wy+2][wx+2] = 5;  // node
    } else if (weapon === 'goo') {
      pix[wy][wx] = 5; pix[wy][wx+1] = 5; pix[wy][wx+2] = 5;
      pix[wy+1][wx] = 5; pix[wy+1][wx+1] = 5; pix[wy+1][wx+2] = 5;
      pix[wy+2][wx+1] = 5;  // blob
    } else if (weapon === 'mace') {
      pix[wy][wx] = 5; pix[wy][wx+1] = 5; pix[wy][wx+2] = 5;
      pix[wy+1][wx+1] = 5; pix[wy+2][wx+1] = 5; pix[wy+3][wx+1] = 5;
    } else if (weapon === 'shield') {
      const sx = scaleCoord(1);  // shield on left arm
      pix[armRow][sx] = 5; pix[armRow][sx+1] = 5;
      pix[armRow+1][sx] = 5; pix[armRow+1][sx+1] = 5; pix[armRow+1][sx+2] = 5;
      pix[armRow+2][sx+1] = 5; pix[armRow+2][sx+2] = 5;
    } else if (weapon === 'branch') {
      pix[wy][wx+1] = 5; pix[wy+1][wx] = 5; pix[wy+1][wx+1] = 5;
      pix[wy+2][wx+1] = 5; pix[wy+3][wx+2] = 5;
    } else if (weapon === 'lantern') {
      pix[wy][wx] = 5; pix[wy][wx+1] = 5; pix[wy][wx+2] = 5;
      pix[wy+1][wx] = 5; pix[wy+1][wx+1] = 3; pix[wy+1][wx+2] = 5;  // glow center
      pix[wy+2][wx+1] = 5;
    } else if (weapon === 'vine') {
      pix[wy][wx+1] = 5; pix[wy+1][wx] = 5; pix[wy+1][wx+1] = 5;
      pix[wy+2][wx+2] = 5; pix[wy+3][wx+1] = 5;
    }
  }

  // Draw to canvas
  const cvs = document.createElement('canvas');
  cvs.width = outputSize;
  cvs.height = outputSize;
  const c = cvs.getContext('2d');
  const scale = outputSize / S;
  const armColor = dark;

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const p = pix[y][x];
      if (p === 0) continue;
      if (p === 1) c.fillStyle = `rgb(${r},${g},${b})`;
      else if (p === 2 || p === 4) c.fillStyle = `rgb(${armColor[0]},${armColor[1]},${armColor[2]})`;
      else if (p === 3) c.fillStyle = `rgb(${highlight[0]},${highlight[1]},${highlight[2]})`;
      else if (p === 5) {
        const wc = weapon === 'goo' ? highlight : weaponColor;
        c.fillStyle = `rgb(${wc[0]},${wc[1]},${wc[2]})`;
      }
      c.fillRect(x * scale, y * scale, Math.ceil(scale), Math.ceil(scale));
    }
  }

  // Outline pass: dark 1px border for readability on busy backgrounds
  const outlineColor = [Math.max(0, r - 80), Math.max(0, g - 80), Math.max(0, b - 80)];
  applyPixelOutline(cvs, outlineColor);
  return cvs;
}

// Generate sprite sheet: horizontal strip [idle0, idle1, combat, death]
function generateSlugSpriteSheet(attrs, baseColor, outputSize = SLUG_SPRITE_SIZE) {
  const frameW = outputSize;
  const cvs = document.createElement('canvas');
  cvs.width = frameW * FRAME_COUNT;
  cvs.height = frameW;
  const ctx = cvs.getContext('2d');
  for (let f = 0; f < FRAME_COUNT; f++) {
    const frame = generateSlugPixelArt(attrs, baseColor, outputSize, f);
    ctx.drawImage(frame, f * frameW, 0);
  }
  return cvs;
}

// Add dark 1px outline around non-transparent pixels (outline drawn behind sprite)
function applyPixelOutline(cvs, outlineColor) {
  const ctx = cvs.getContext('2d');
  const w = cvs.width, h = cvs.height;
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const outline = new Uint8Array(w * h);

  // Mark transparent pixels adjacent to opaque pixels as outline
  const dx = [0, 1, 0, -1], dy = [1, 0, -1, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] > 0) continue;
      for (let d = 0; d < 4; d++) {
        const nx = x + dx[d], ny = y + dy[d];
        if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
          const ni = (ny * w + nx) * 4;
          if (data[ni + 3] > 0) {
            outline[y * w + x] = 1;
            break;
          }
        }
      }
    }
  }

  const temp = document.createElement('canvas');
  temp.width = w;
  temp.height = h;
  temp.getContext('2d').drawImage(cvs, 0, 0);
  ctx.fillStyle = `rgb(${outlineColor[0]},${outlineColor[1]},${outlineColor[2]})`;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (outline[y * w + x]) ctx.fillRect(x, y, 1, 1);
    }
  }
  ctx.drawImage(temp, 0, 0);
}

// ─── Game of Life step with attribute-modified rules ───
function step() {
  const allSpecies = allSlugs.map((s, i) => ({
    id: i + 1,
    rules: getSpeciesRules(s.attrs),
    name: s.name,
  }));

  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const current = grid[y][x];
      const counts = countNeighbors(grid, x, y);
      const total = totalNeighbors(counts);

      if (current > 0) {
        // Live cell — survival
        const sp = allSpecies.find(s => s.id === current);
        if (!sp) { nextGrid[y][x] = 0; continue; }
        const r = sp.rules;

        let survive = total >= r.surviveMin && total <= r.surviveMax;
        if (r.surviveOnOne && total === 1) survive = true;
        if (r.surviveOverpop && total >= 4) survive = true;
        const escapeChance = r.deathEscapeChance + (r.camouflageBonus || 0);
        if (!survive && Math.random() < escapeChance) survive = true;

        nextGrid[y][x] = survive ? current : 0;
      } else {
        // Dead cell — birth
        const candidates = [];
        for (const sp of allSpecies) {
          const r = sp.rules;
          const same = sameSpeciesNeighbors(counts, sp.id);
          let canBirth = false;
          if (same === r.birthNeighbors) canBirth = true;
          if (r.birthAlsoFour && same === 4) canBirth = true;
          if (r.birthFlexible && (same === 2 || same === 4)) canBirth = true;
          if (r.courageBirth && same === 2) canBirth = true;
          if (r.mucousBirth && same >= 4) canBirth = true;
          if (canBirth) candidates.push({ id: sp.id, score: r.competition });
        }
        if (candidates.length > 0) {
          candidates.sort((a, b) => b.score - a.score);
          nextGrid[y][x] = candidates[0].id;
        } else {
          nextGrid[y][x] = 0;
        }
      }
    }
  }

  // Sliminess spread: each live cell can spread to adjacent empty
  for (const sp of allSpecies) {
    const r = sp.rules;
    if (r.spreadChance <= 0) continue;
    for (let y = 0; y < GRID_H; y++) {
      for (let x = 0; x < GRID_W; x++) {
        if (grid[y][x] !== sp.id) continue;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = (x + dx + GRID_W) % GRID_W;
            const ny = (y + dy + GRID_H) % GRID_H;
            if (nextGrid[ny][nx] === 0 && Math.random() < r.spreadChance) {
              nextGrid[ny][nx] = sp.id;
            }
          }
        }
      }
    }
  }

  const tmp = grid;
  grid = nextGrid;
  nextGrid = tmp.map(row => [...row]);
  generation++;

  // Store snapshot for replay
  simHistory.push(grid.map(row => [...row]));

  // Track extinction
  const alive = new Set();
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      if (grid[y][x] > 0) alive.add(grid[y][x]);
    }
  }
  for (const sp of allSpecies) {
    if (!alive.has(sp.id) && !speciesExtinct[sp.id]) {
      speciesExtinct[sp.id] = true;
      lastExtinctionYear[sp.id] = generation;
    }
  }
}

// ─── Render ───
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

function resizeCanvas() {
  const w = GRID_W * CELL_SIZE;
  const h = GRID_H * CELL_SIZE;
  canvas.width = w;
  canvas.height = h;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
}

// Convert grid coords to pixel coords
function cellToPixel(gx, gy, jitter = 0) {
  const px = gx * CELL_SIZE;
  const py = gy * CELL_SIZE;
  if (jitter > 0) {
    const seed = (gx * 7 + gy * 13) % 100;
    const jx = ((seed % 5) - 2) * jitter;
    const jy = (((seed * 3) % 5) - 2) * jitter;
    return { x: px + jx, y: py + jy };
  }
  return { x: px, y: py };
}

// ─── Cluster cells into warbands (connected components, 8-adjacent) ───
// Returns [{ speciesId, cells: [{x,y}], cx, cy, count }]
function findWarbands(displayGrid) {
  const visited = Array(GRID_H).fill(null).map(() => Array(GRID_W).fill(false));
  const dirs = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
  const warbands = [];

  function flood(speciesId, startX, startY) {
    const cells = [];
    const stack = [[startX, startY]];
    visited[startY][startX] = true;
    let sumX = 0, sumY = 0;

    while (stack.length > 0) {
      const [x, y] = stack.pop();
      cells.push({ x, y });
      sumX += x;
      sumY += y;

      for (const [dx, dy] of dirs) {
        const nx = (x + dx + GRID_W) % GRID_W;
        const ny = (y + dy + GRID_H) % GRID_H;
        if (!visited[ny][nx] && displayGrid[ny][nx] === speciesId) {
          visited[ny][nx] = true;
          stack.push([nx, ny]);
        }
      }
    }
    const n = cells.length;
    return { speciesId, cells, cx: sumX / n, cy: sumY / n, count: n };
  }

  for (let gy = 0; gy < GRID_H; gy++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      const speciesId = displayGrid[gy][gx];
      if (speciesId === 0 || visited[gy][gx]) continue;
      warbands.push(flood(speciesId, gx, gy));
    }
  }
  return warbands;
}

// Check if warband is adjacent to enemy (for combat animation)
function warbandInCombat(wb, displayGrid) {
  const dirs = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
  for (const { x, y } of wb.cells) {
    for (const [dx, dy] of dirs) {
      const nx = (x + dx + GRID_W) % GRID_W;
      const ny = (y + dy + GRID_H) % GRID_H;
      const neighbor = displayGrid[ny][nx];
      if (neighbor > 0 && neighbor !== wb.speciesId) return true;
    }
  }
  return false;
}

// Animation time for idle bob and combat
let animTime = 0;

function render(displayGrid = grid, effects = true) {
  const w = GRID_W * CELL_SIZE;
  const h = GRID_H * CELL_SIZE;
  const [emptyR, emptyG, emptyB] = COLORS[0];
  animTime += 0.06;

  // Battlefield background (war arena)
  const gradient = ctx.createRadialGradient(w/2, h/2, 0, w/2, h/2, Math.max(w,h)*0.8);
  gradient.addColorStop(0, `rgb(${emptyR+5},${emptyG+8},${emptyB+5})`);
  gradient.addColorStop(0.5, `rgb(${emptyR},${emptyG},${emptyB})`);
  gradient.addColorStop(1, `rgb(${Math.max(0,emptyR-3)},${Math.max(0,emptyG-5)},${Math.max(0,emptyB-3)})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);

  // Draw death effects (death-frame sprite + red burst as warband dissolves)
  if (effects && deathEffects.length > 0) {
    for (const d of deathEffects) {
      const { x, y } = cellToPixel(d.gx, d.gy);
      const cx = x + CELL_SIZE/2;
      const cy = y + CELL_SIZE/2;
      const size = SLUG_SPRITE_SIZE * 0.8 * (1 - d.progress);
      const alpha = 1 - d.progress;
      const sprite = speciesSprites[d.speciesId];
      if (sprite) {
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite, FRAME_DEATH * SLUG_SPRITE_SIZE, 0, SLUG_SPRITE_SIZE, SLUG_SPRITE_SIZE,
          cx - size/2, cy - size/2, size, size);
        ctx.globalAlpha = 1;
      }
      const radius = (1 - d.progress) * CELL_SIZE * 2;
      ctx.globalAlpha = alpha * 0.7;
      ctx.fillStyle = `rgba(255, 80, 80, 0.6)`;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 150, 150, 0.4)`;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  // Draw birth effects (warband emerges)
  if (effects && birthEffects.length > 0) {
    for (const b of birthEffects) {
      const { x, y } = cellToPixel(b.gx, b.gy);
      const [r, g, bl] = COLORS[b.speciesId] || COLORS[0];
      const scale = 0.2 + b.progress * 0.8;
      const alpha = 0.6 + (1 - b.progress) * 0.4;
      const size = SLUG_SPRITE_SIZE * 0.8 * scale;
      const offset = (CELL_SIZE - size) / 2;
      ctx.globalAlpha = alpha;
      const sprite = speciesSprites[b.speciesId];
      if (sprite) {
        ctx.drawImage(sprite, FRAME_IDLE0 * SLUG_SPRITE_SIZE, 0, SLUG_SPRITE_SIZE, SLUG_SPRITE_SIZE, x + offset, y + offset, size, size);
      } else {
        ctx.fillStyle = `rgba(${r},${g},${bl},0.9)`;
        ctx.fillRect(x + offset, y + offset, size, size);
      }
      ctx.globalAlpha = 1;
    }
  }

  // ─── Draw slug warbands (one anthropomorphic slug per cluster) ───
  const warbands = findWarbands(displayGrid);
  ctx.imageSmoothingEnabled = false;

  const minUnitSize = 24;
  const maxUnitSize = 56;
  const sizeScale = (count) => Math.min(maxUnitSize, minUnitSize + Math.sqrt(count) * 6);

  for (const wb of warbands) {
    const sprite = speciesSprites[wb.speciesId];
    const size = sizeScale(wb.count);
    const px = wb.cx * CELL_SIZE - size / 2;
    const py = wb.cy * CELL_SIZE - size / 2;

    // Idle bob: subtle vertical float
    const bob = Math.sin(animTime + wb.cx * 0.5 + wb.cy * 0.3) * 2;
    // Combat: slight scale up + horizontal squash (battle stance)
    const inCombat = effects && warbandInCombat(wb, displayGrid);
    const combatScale = inCombat ? 1.08 : 1;
    const combatSquash = inCombat ? 0.92 : 1;

    // Frame selection: idle0/idle1 cycle, combat when adjacent to enemy
    const frameIndex = inCombat ? FRAME_COMBAT : (Math.floor(animTime * 2) % 2);
    const frameX = frameIndex * SLUG_SPRITE_SIZE;

    ctx.save();
    ctx.translate(px + size / 2, py + size / 2 + bob);
    ctx.scale(combatScale * combatSquash, combatScale / combatSquash);
    ctx.translate(-(px + size / 2), -(py + size / 2 + bob));

    if (sprite) {
      ctx.drawImage(sprite, frameX, 0, SLUG_SPRITE_SIZE, SLUG_SPRITE_SIZE, px, py + bob, size, size);
    } else {
      const [r, g, b] = COLORS[wb.speciesId] || COLORS[0];
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(px, py + bob, size, size);
    }
    ctx.restore();
  }

  // Projectiles (slugs at war - projectiles between warbands)
  if (effects && projectiles.length > 0) {
    for (const p of projectiles) {
      const [r, g, b] = COLORS[p.speciesId] || COLORS[0];
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.shadowColor = `rgb(${Math.min(255,r+80)},${Math.min(255,g+80)},${Math.min(255,b+80)})`;
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }
}

const SPECIES_COLORS = ['#ff6b9d', '#6b9dff', '#ffb86b', '#6bff9d'];

function getStatsFromGrid(displayGrid) {
  const allSpecies = allSlugs.map((s, i) => ({
    id: i + 1,
    name: s.name,
    color: SPECIES_COLORS[i],
  }));
  const alive = new Set();
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      if (displayGrid[y][x] > 0) alive.add(displayGrid[y][x]);
    }
  }
  return { allSpecies, counts: allSpecies.map(sp => {
    let count = 0;
    for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) if (displayGrid[y][x] === sp.id) count++;
    return { ...sp, count, extinct: count === 0 };
  }) };
}

function updateSimUI(displayGrid, year) {
  document.getElementById('yearCount').textContent = year;
  const { counts } = getStatsFromGrid(displayGrid);
  const statsEl = document.getElementById('simStats');
  statsEl.innerHTML = counts.map(sp =>
    `<span class="stat"><span class="stat-dot" style="background:${sp.color}"></span>${sp.name}: ${sp.extinct ? 'Extinct' : sp.count}</span>`
  ).join('');
}

// Spawn projectiles from cells adjacent to enemies (visual only)
function spawnProjectiles() {
  const dirs = [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]];
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const mySpecies = grid[y][x];
      if (mySpecies === 0) continue;
      for (const [dx, dy] of dirs) {
        const nx = (x + dx + GRID_W) % GRID_W;
        const ny = (y + dy + GRID_H) % GRID_H;
        const neighbor = grid[ny][nx];
        if (neighbor > 0 && neighbor !== mySpecies && Math.random() < 0.04) {
          const { x: sx, y: sy } = cellToPixel(x, y);
          const { x: tx, y: ty } = cellToPixel(nx, ny);
          const cx = sx + CELL_SIZE/2;
          const cy = sy + CELL_SIZE/2;
          const tcxx = tx + CELL_SIZE/2;
          const tcy = ty + CELL_SIZE/2;
          const dist = Math.hypot(tcxx - cx, tcy - cy) || 1;
          projectiles.push({
            x: cx, y: cy,
            dx: ((tcxx - cx) / dist) * 12,
            dy: ((tcy - cy) / dist) * 12,
            speciesId: mySpecies,
            life: 1
          });
          break; // one projectile per cell per frame
        }
      }
    }
  }
}

function updateBattleEffects(dt) {
  // Update projectiles
  projectiles = projectiles.filter(p => {
    p.x += p.dx;
    p.y += p.dy;
    p.life -= dt * 2;
    return p.life > 0;
  });

  // Update death effects
  deathEffects = deathEffects.filter(d => {
    d.progress += dt * 3;
    return d.progress < 1;
  });

  // Update birth effects
  birthEffects = birthEffects.filter(b => {
    b.progress += dt * 3;
    return b.progress < 1;
  });
}

// ─── Simulation loop ───
function simLoop(timestamp = 0) {
  if (!simRunning) return;

  if (replayMode) {
    const msPerStep = 1000 / simSpeed;
    if (lastStepTime === 0) lastStepTime = timestamp;
    const elapsed = timestamp - lastStepTime;
    if (elapsed >= msPerStep) {
      replayFrame = Math.min(replayFrame + Math.floor(elapsed / msPerStep), simHistory.length);
      lastStepTime = timestamp;
    }
    const frameIdx = Math.min(replayFrame, simHistory.length - 1);
    render(simHistory[frameIdx], false);
    updateSimUI(simHistory[frameIdx], frameIdx);
    if (replayFrame >= simHistory.length) {
      simRunning = false;
      if (animationId) cancelAnimationFrame(animationId);
      document.getElementById('replayStatus').textContent = 'Replay complete';
      return;
    }
  } else {
    // Live simulation: time-throttled steps
    const msPerStep = 1000 / simSpeed;
    const elapsed = timestamp - lastStepTime;
    if (elapsed >= msPerStep) {
      const steps = Math.min(Math.floor(elapsed / msPerStep), 3);
      for (let i = 0; i < steps; i++) {
        prevGridForEffects = grid.map(row => [...row]);
        step();
        // Detect deaths and births
        for (let y = 0; y < GRID_H; y++) {
          for (let x = 0; x < GRID_W; x++) {
            const was = prevGridForEffects[y][x];
            const now = grid[y][x];
            if (was > 0 && now === 0) deathEffects.push({ gx: x, gy: y, speciesId: was, progress: 0 });
            if (was === 0 && now > 0) birthEffects.push({ gx: x, gy: y, speciesId: now, progress: 0 });
          }
        }
      }
      lastStepTime = timestamp;
    }
    spawnProjectiles();
    updateBattleEffects(0.016); // ~60fps
    render(grid, true);
    updateSimUI(grid, generation);

    const aliveCount = [1, 2, 3, 4].filter(id => !speciesExtinct[id]).length;
    if (aliveCount <= 1) {
      simRunning = false;
      if (animationId) cancelAnimationFrame(animationId);
      showResults();
      return;
    }
  }

  animationId = requestAnimationFrame(simLoop);
}

// ─── UI: create attribute inputs (35 points total per player) ───
function getSlugTotal(attrs) {
  return currentAttributes.reduce((sum, a) => sum + (attrs[a.id] ?? 5), 0);
}

function updatePointsDisplay(slotIndex) {
  const attrs = allSlugs[slotIndex]?.attrs ?? {};
  const total = getSlugTotal(attrs);
  const el = document.getElementById(`player${slotIndex + 1}-points`);
  if (el) {
    el.textContent = `${total} / ${POINTS_BUDGET}`;
    el.classList.toggle('over-budget', total > POINTS_BUDGET);
  }
}

function buildAttributeInputs(containerId, slotIndex) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = '';
  const attrs = allSlugs[slotIndex]?.attrs ?? {};

  for (const attr of currentAttributes) {
    const val = attrs[attr.id] ?? 5;
    const card = document.createElement('div');
    card.className = 'attr-card';
    card.innerHTML = `
      <label>${attr.name}</label>
      <div class="attr-desc">${attr.desc}</div>
      <input type="range" min="1" max="10" value="${val}" data-attr="${attr.id}" data-slot="${slotIndex}">
      <div class="attr-value">${val}</div>
    `;
    card.querySelector('input').addEventListener('input', (e) => {
      const attrId = e.target.dataset.attr;
      const slotIdx = +e.target.dataset.slot;
      const slugAttrs = allSlugs[slotIdx].attrs;
      const otherTotal = currentAttributes
        .filter(a => a.id !== attrId)
        .reduce((sum, a) => sum + (slugAttrs[a.id] ?? 5), 0);
      const maxAllowed = Math.min(10, POINTS_BUDGET - otherTotal);
      let v = Math.min(maxAllowed, Math.max(1, +e.target.value));
      slugAttrs[attrId] = v;
      e.target.value = v;
      e.target.nextElementSibling.textContent = v;
      updatePointsDisplay(slotIdx);
    });
    container.appendChild(card);
  }
  updatePointsDisplay(slotIndex);
}

// ─── Generate AI slug (also 35 points total) ───
function createAISlug(index) {
  const names = ['Rusty', 'Slither', 'Goo', 'Mucus', 'Squish', 'Dribble', 'Ooze', 'Glob'];
  const attrs = {};
  const ids = currentAttributes.map(a => a.id);
  // Start with 1 each (7 points), then randomly add remaining 28
  ids.forEach(id => { attrs[id] = 1; });
  let remaining = POINTS_BUDGET - ids.length;
  while (remaining > 0) {
    const id = ids[Math.floor(Math.random() * ids.length)];
    if (attrs[id] < 10) {
      attrs[id]++;
      remaining--;
    }
  }
  return { name: names[index % names.length] + ' the AI', attrs };
}

// ─── Phase switching ───
function showPhase(id) {
  document.querySelectorAll('.phase').forEach(p => p.classList.remove('active'));
  document.getElementById('phase-' + id).classList.add('active');
}

function showResults() {
  const allSpecies = allSlugs.map((s, i) => ({ id: i + 1, name: s.name }));

  // Winner = still alive, or last to go extinct (survived longest)
  let winner = null;
  const stillAlive = allSpecies.filter(sp => !speciesExtinct[sp.id]);
  if (stillAlive.length > 0) {
    winner = stillAlive[0].name;
    if (stillAlive.length > 1) winner = stillAlive.map(s => s.name).join(' & ');
  } else {
    let maxYear = 0;
    const lastExtinct = [];
    for (const sp of allSpecies) {
      const ext = lastExtinctionYear[sp.id] || 0;
      if (ext > maxYear) {
        maxYear = ext;
        lastExtinct.length = 0;
        lastExtinct.push(sp.name);
      } else if (ext === maxYear && maxYear > 0) {
        lastExtinct.push(sp.name);
      }
    }
    winner = lastExtinct.length > 0 ? lastExtinct.join(' & ') : 'Nobody';
  }
  if (!winner) winner = 'Nobody';

  document.getElementById('winnerName').textContent = winner;
  document.getElementById('survivedYears').textContent = `Simulation ran ${generation} years`;
  showPhase('results');
}

// ─── Event handlers ───
document.getElementById('btn-start').addEventListener('click', () => {
  initGame();
  allSlugs = [];
  for (let i = 0; i < TOTAL_SLUGS; i++) {
    const attrs = {};
    for (const a of currentAttributes) attrs[a.id] = 5;
    allSlugs.push({
      attrs,
      name: `Player ${i + 1}`,
      isHuman: i < numHumanPlayers,
    });
  }
  for (let i = 0; i < numHumanPlayers; i++) {
    buildAttributeInputs(`player${i + 1}-attrs`, i);
    document.getElementById(`player-section-${i + 1}`).style.display = 'block';
  }
  for (let i = numHumanPlayers; i < TOTAL_SLUGS; i++) {
    document.getElementById(`player-section-${i + 1}`).style.display = 'none';
  }
  showPhase('create');
});

document.getElementById('btn-simulate').addEventListener('click', () => {
  // Show confirm phase with large slug previews
  const container = document.getElementById('confirm-slug-previews');
  container.innerHTML = '';
  const PREVIEW_SIZE = 96;
  for (let i = 0; i < numHumanPlayers; i++) {
    const slug = allSlugs[i];
    const baseColor = COLORS[i + 1];
    const spriteCanvas = generateSlugPixelArt(slug.attrs, baseColor, PREVIEW_SIZE);
    const card = document.createElement('div');
    card.className = 'confirm-preview-card';
    const colorVar = ['player1', 'player2', 'player3', 'player4'][i];
    card.style.borderColor = `var(--${colorVar})`;
    card.innerHTML = `<div class="preview-name" style="color: var(--${colorVar})">${slug.name}</div>`;
    card.insertBefore(spriteCanvas, card.firstChild);
    container.appendChild(card);
  }
  showPhase('confirm');
});

document.getElementById('btn-back-create').addEventListener('click', () => {
  showPhase('create');
});

document.getElementById('btn-confirm-start').addEventListener('click', () => {
  const numAI = TOTAL_SLUGS - numHumanPlayers;
  for (let i = numHumanPlayers; i < TOTAL_SLUGS; i++) {
    const ai = createAISlug(i - numHumanPlayers);
    allSlugs[i] = { attrs: ai.attrs, name: ai.name, isHuman: false };
  }

  initGame();
  for (let id = 1; id <= TOTAL_SLUGS; id++) {
    placeColony(id);
  }

  speciesSprites = {};
  for (let i = 0; i < TOTAL_SLUGS; i++) {
    const baseColor = COLORS[i + 1];
    speciesSprites[i + 1] = generateSlugSpriteSheet(allSlugs[i].attrs, baseColor, SLUG_SPRITE_SIZE);
  }

  simHistory = [grid.map(row => [...row])];
  lastStepTime = 0;
  replayMode = false;
  document.getElementById('replayStatus').textContent = '';
  projectiles = [];
  deathEffects = [];
  birthEffects = [];

  resizeCanvas();
  render();
  simRunning = true;
  showPhase('sim');
  animationId = requestAnimationFrame(simLoop);
});

document.getElementById('speedSlider').addEventListener('input', (e) => {
  const sliderVal = +e.target.value;
  simSpeed = 0.25 + (sliderVal - 1) * 0.25;  // 0.25 to 5 gen/sec
  document.getElementById('speedLabel').textContent = simSpeed.toFixed(2) + '/s';
});

document.getElementById('btn-play-again').addEventListener('click', () => {
  initGame();
  allSlugs = [];
  for (let i = 0; i < TOTAL_SLUGS; i++) {
    const attrs = {};
    for (const a of currentAttributes) attrs[a.id] = 5;
    allSlugs.push({
      attrs,
      name: `Player ${i + 1}`,
      isHuman: i < numHumanPlayers,
    });
  }
  for (let i = 0; i < numHumanPlayers; i++) {
    buildAttributeInputs(`player${i + 1}-attrs`, i);
    document.getElementById(`player-section-${i + 1}`).style.display = 'block';
  }
  for (let i = numHumanPlayers; i < TOTAL_SLUGS; i++) {
    document.getElementById(`player-section-${i + 1}`).style.display = 'none';
  }
  showPhase('create');
});

document.getElementById('btn-back-intro').addEventListener('click', () => {
  showPhase('intro');
});

document.getElementById('btn-replay').addEventListener('click', () => {
  replayMode = true;
  replayFrame = 0;
  lastStepTime = 0;
  simRunning = true;
  projectiles = [];
  deathEffects = [];
  birthEffects = [];
  document.getElementById('replayStatus').textContent = '';
  showPhase('sim');
  resizeCanvas();
  render(simHistory[0], false);
  updateSimUI(simHistory[0], 0);
  animationId = requestAnimationFrame(simLoop);
});

// Player count selector
const countDescs = {
  1: '1 human + 3 AI',
  2: '2 human + 2 AI',
  3: '3 human + 1 AI',
  4: '4 human (no AI)',
};
document.querySelectorAll('.btn-count').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.btn-count').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    numHumanPlayers = +btn.dataset.count;
    document.getElementById('player-count-desc').textContent = countDescs[numHumanPlayers];
  });
});
document.querySelector('.btn-count[data-count="2"]')?.classList.add('selected');

// Init speed label from slider
document.getElementById('speedSlider').dispatchEvent(new Event('input'));

// Resize on load
window.addEventListener('resize', () => {
  if (document.getElementById('phase-sim').classList.contains('active')) {
    resizeCanvas();
    if (replayMode) {
      const frameIdx = Math.min(replayFrame, simHistory.length - 1);
      render(simHistory[frameIdx] || grid, false);
    } else {
      render(grid, true);
    }
  }
});
