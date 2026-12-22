// Mycelium: a pixel idle game. The whole interface is drawn with pixelfx (https://github.com/patch-gg/pixelfx):
// its painter, pixel fonts and UI plates, and its effects for every event in the game.
import { createFrame, clearFrame, createFx, composite, painterFor, hex, rand, textWidth, Rng, WHITE, ease, clamp, smooth, sparkle } from "./pixelfx/core/index.js";
import { panel } from "./pixelfx/fx/ui/_lib.js";
import { sfx, unlock, audio, setSfx, setMusic, setColony, loadVoices, realVoices } from "./sound.js";
import * as BURST from "./pixelfx/fx/pickups/collect-burst.js";
import * as NUM from "./pixelfx/fx/ui/damage-number.js";
import * as CRIT from "./pixelfx/fx/ui/crit-number.js";
import * as MEDAL from "./pixelfx/fx/ui/achievement.js";
import * as SPOREFX from "./pixelfx/fx/nature/spore-burst.js";
import * as BLOOM from "./pixelfx/fx/nature/healing-bloom.js";
import * as FLIES from "./pixelfx/fx/weather/fireflies.js";

/* ================= the game ================= */
const KEY = "mycelium-save-v1";
const T = [
  ["Spore", "Drifts down and wakes in the dark", 15, 0.1],
  ["Hypha", "A single searching thread", 100, 1],
  ["Mushroom", "Fruit that drinks the rain", 1100, 8],
  ["Fairy ring", "A circle that widens each year", 12e3, 47],
  ["Root web", "Trades sugar with the trees", 260e3, 260],
  ["Old grove", "Whole trees join the network", 2.8e6, 1400],
  ["Deep mat", "A colony older than the forest", 4e7, 7800],
  ["World bloom", "Every log, leaf and root, all one", 6.6e8, 44e3],
].map(([name, desc, base, prod], i) => ({ i, name, desc, base, prod }));
const R = 1.17, MS = [10, 25, 50, 100, 150, 200, 250, 300, 400, 500, 600, 700, 800, 900, 1000];

const UP = [];
const add = (id, name, desc, cost, req, eff) => UP.push({ id, name, desc, cost, req, eff });
add("c1", "Thick walls", "Absorbing gives 1 more", 50, () => S.clicks >= 10, { clickAdd: 1 });
add("c2", "Chitin fingers", "Absorbing is twice as strong", 600, () => S.clicks >= 60, { clickMul: 2 });
add("c3", "Enzyme rush", "Absorbing also gives 2% of your per second", 8e3, () => S.owned[1] >= 10, { clickPct: 0.02 });
add("c4", "Spore burst", "Absorbing gives another 3% of your per second", 8e5, () => S.owned[3] >= 10, { clickPct: 0.03 });
add("c5", "Lightning feeder", "Absorbing is 5 times as strong", 5e8, () => S.owned[5] >= 10, { clickMul: 5 });
const ADJ = [["Hardy", 1, 10, 2], ["Vigorous", 15, 120, 2], ["Ancient", 60, 4000, 3], ["Eternal", 150, 4e5, 4]];
T.forEach((t) => ADJ.forEach(([a, need, cm, m], k) => add(`t${t.i}_${k}`, `${a} ${t.name.toLowerCase()}s`, `${t.name} output x${m}`, t.base * cm, () => S.owned[t.i] >= need, { tier: t.i, m })));
T.slice(0, -1).forEach((t) => {
  const n = T[t.i + 1];
  add(`s${t.i}`, `${n.name} feeds ${t.name.toLowerCase()}s`, `${t.name} output +3% for each ${n.name.toLowerCase()}`, n.base * 40, () => S.owned[t.i] >= 25 && S.owned[t.i + 1] >= 10, { syn: t.i });
});
[["g1", "Autumn rain", 2e4, 1.25], ["g2", "Leaf litter", 5e5, 1.5], ["g3", "Fallen oak", 2e7, 1.5], ["g4", "Wet spring", 1e9, 2], ["g5", "Mast year", 5e10, 2], ["g6", "Thousand-year rot", 1e13, 3]]
  .forEach(([id, name, c, m]) => add(id, name, `All production x${m}`, c, () => S.run >= c / 3, { all: m }));
add("tr1", "Truffle nose", "Truffle effects last twice as long", 5e3, () => S.truffles >= 1, {});
add("tr2", "Truffle hound", "Truffles show up twice as often", 5e6, () => S.truffles >= 5, {});

// The spore tree: permanent skills bought with spores. Old perk ids are kept, so saves carry over.
// col 0..4 and row place a node; br is its branch: touch (left), growth (middle), wild (right)
const PK = [
  ["heart", "Spore heart", "All production x1.5. The root of every skill", 1, 2, 0, "root", []],
  ["fist", "Fertile touch", "Absorbing is 5 times as strong", 1, 0, 1, "touch", ["heart"]],
  ["echo", "Echoing touch", "Each absorb also gives 2% of your nutrients per second", 3, 0, 2, "touch", ["fist"]],
  ["longf", "Long hunger", "Feast and frenzy from truffles last twice as long", 6, 0, 3, "touch", ["echo"]],
  ["crit", "Lucky strike", "One absorb in 12 is 10 times as strong", 12, 0, 4, "touch", ["longf"]],
  ["cheap", "Quick germination", "All growth costs 10% less", 2, 2, 1, "grow", ["heart"]],
  ["soil", "Memory of soil", "Each new run starts with 10 spores and 5 hyphae", 3, 2, 2, "grow", ["cheap"]],
  ["web", "Thick web", "Every kind of growth you own adds 10% to all production", 8, 2, 3, "grow", ["soil"]],
  ["rich", "Rich spawn", "All growth costs another 10% less", 15, 1, 4, "grow", ["web"]],
  ["deep", "Deep memory", "Milestones triple output instead of doubling it", 30, 2, 4, "grow", ["web"]],
  ["nose", "Truffle sense", "Truffles show up twice as often", 2, 4, 1, "wild", ["heart"]],
  ["dorm", "Deep dormancy", "Time away counts at 50%, not 25%, for up to 16 hours", 3, 4, 2, "wild", ["nose"]],
  ["auto", "Self-spreading", "Buys the cheapest growth for you every second", 8, 4, 3, "wild", ["dorm"]],
  ["gift", "Golden gifts", "Truffle windfalls are 3 times as big", 10, 3, 4, "wild", ["auto"]],
  ["rain", "Spore rain", "Fruiting gives 25% more spores", 20, 4, 4, "wild", ["auto"]],
  ["great", "Great network", "Every spore ever earned adds 20% instead of 10%", 100, 2, 5, "root", ["crit", "deep", "rain"]],
].map(([id, name, desc, cost, col, row, br, need]) => ({ id, name, desc, cost: cost > 1 ? Math.round(cost * 1.5) : cost, col, row, br, need }));
// the deep tree: 40 more rows of 5 skills below the great network, each column its own kind of skill, with a
// keystone in the middle every 8 rows that needs its three neighbours above it
const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
const DEEP = [
  [["click", 0.25, "Strong grip", "Absorbing +{p}"], ["critC", 0.005, "Lucky spores", "+{c} chance of a lucky absorb, 10 times as strong"], ["click", 0.25, "Hungry hyphae", "Absorbing +{p}"], ["critP", 1, "Sharp spores", "Lucky absorbs are {v} times stronger"]],
  [["tier", 0.5, "", "{t} make +{p}"]],
  [["prod", 0.1, "Rich soil", "All production +{p}"], ["cost", 0.02, "Thrift", "All growth costs {p} less"]],
  [["spore", 0.05, "Spore cloud", "Fruiting gives +{p} spores"], ["truf", 0.05, "Truffle trail", "Truffles show up {p} more often"], ["gift", 0.2, "Golden rot", "Truffle windfalls +{p}"], ["boost", 0.1, "Long feast", "Feasts and frenzies last {p} longer"]],
  [["dmg", 0.2, "Thorns", "Your network and taps deal +{p} damage in fights"], ["petDmg", 0.2, "Wild friends", "Pets deal +{p} damage in fights"], ["hp", 10, "Tough rind", "The network has +{v} health in fights"], ["chitin", 0.1, "Chitin sense", "Fights drop +{p} chitin"]],
];
const KEYS = ["Old growth", "Root council", "Deep time", "Mother tree", "World mycelium"];
const TIERN = ["Spores", "Hyphae", "Mushrooms", "Fairy rings", "Root webs", "Old groves", "Deep mats", "World blooms"];
const seen = {};
for (let row = 6; row < 46; row++) for (let col = 0; col < 5; col++) {
  const k = row - 6, f = 1 + Math.floor(k / 8) * 0.5, cost = Math.round(150 * 1.13 ** k * (1 + col * 0.04)), up = `d${col}_${row - 1}`;
  const keyRow = k % 8 === 4 || row === 45;
  if (col === 2 && keyRow) {
    const ki = Math.min(KEYS.length - 1, Math.floor(k / 8)), last = row === 45, v = last ? 5 : 2;
    PK.push({ id: `d${col}_${row}`, name: KEYS[ki], desc: `All production x${v}${last ? ". The whole forest is one" : ""}`, cost: cost * (last ? 5 : 2), col, row, br: "root", need: last ? [0, 1, 2, 3, 4].map((c) => `d${c}_${row - 1}`) : row === 6 ? ["great"] : [`d1_${row - 1}`, up, `d3_${row - 1}`], eff: ["prodX", v], key: true });
    continue;
  }
  const opts = DEEP[col], [kk, base, nm, say] = opts[k % opts.length], v = +(base * f).toFixed(3), tier = k % 8;
  const name0 = kk === "tier" ? `${T[tier].name} lore` : nm, n = (seen[name0] = (seen[name0] || 0) + 1);
  const desc = say.replace("{p}", `${Math.round(v * 100)}%`).replace("{c}", `${(v * 100).toFixed(1)}%`).replace("{v}", v).replace("{t}", TIERN[tier]);
  PK.push({ id: `d${col}_${row}`, name: `${name0} ${ROMAN[n] || n}`, desc, cost, col, row, br: ["touch", "touch", "grow", "wild", "wild"][col], need: [row === 6 ? "great" : up], eff: [kk, v, tier] });
}
// what all the deep skills you own add up to; worked out again only when the skills change
let pbKey = null, pbVal = null;
function PB() {
  const key = Object.keys(S.perks).length + ":" + (S.perks.d2_45 ? 1 : 0);
  if (S === pbVal?.s && key === pbKey) return pbVal;
  const b = { s: S, click: 0, critC: 0, critP: 0, tier: [0, 0, 0, 0, 0, 0, 0, 0], prod: 1, cost: 1, spore: 0, truf: 0, gift: 0, boost: 0, dmg: 0, petDmg: 0, hp: 0, chitin: 0 };
  let add = 0;
  for (const p of PK) if (p.eff && S.perks[p.id]) {
    const [k, v, i] = p.eff;
    if (k === "tier") b.tier[i] += v; else if (k === "prod") add += v; else if (k === "prodX") b.prod *= v; else if (k === "cost") b.cost *= 1 - v; else b[k] += v;
  }
  b.prod *= 1 + add;
  pbKey = key; pbVal = b;
  return b;
}
const pk = (id) => PK.find((p) => p.id === id);
const canTake = (p) => !S.perks[p.id] && p.need.every((n) => S.perks[n]);
const sporeMul = () => 1 + (S.perks.great ? 0.2 : 0.1) * S.ever;

// Tools: crafted once with nutrients and kept through fruiting. Use one, then it recharges. Levels make it stronger.
const TOOLS = [
  { id: "can", key: "Q", name: "Watering can", cost: 5e4, cd: () => 180, say: (lv) => `Production x4 for ${20 + 5 * (lv - 1)}s`, up: "+5s each level" },
  { id: "trowel", key: "W", name: "Trowel", cost: 1e6, cd: () => 240, say: (lv) => `Dig up ${5 + 2 * (lv - 1)} minutes of production at once`, up: "+2 minutes each level" },
  { id: "lantern", key: "E", name: "Lantern", cost: 2e7, cd: (lv) => Math.round(420 * 0.85 ** (lv - 1)), say: (lv) => `Lure a truffle out right now. Recharges in ${time(Math.round(420 * 0.85 ** (lv - 1)))}`, up: "Recharges 15% faster each level" },
  { id: "bellows", key: "R", name: "Spore bellows", cost: 5e8, cd: () => 150, say: (lv) => `Absorbs by itself 8 times a second for ${10 + 3 * (lv - 1)}s`, up: "+3s each level" },
];
const TOOL_MAX = 5;

// Pets: forest friends adopted with dew once you have fruited enough times. They live in the scene.
const PET_MAX = 5;
const PETS = [
  { id: "snail", name: "Moss snail", fruits: 5, cost: 3, say: (l) => `Absorbs for you ${[0, 0.5, 0.75, 1, 1.5, 2][l]} times a second`, up: "Absorbs more often" },
  { id: "beetle", name: "Dung beetle", fruits: 6, cost: 6, say: (l) => `All production x${(1 + 0.25 * l).toFixed(2)}`, up: "+0.25 production" },
  { id: "firefly", name: "Firefly", fruits: 7, cost: 10, say: (l) => `Truffles stay ${(1.5 + 0.5 * l).toFixed(1)}x as long and show up ${10 + 10 * l}% more often`, up: "Truffles stay longer, show up more" },
  { id: "mole", name: "Star mole", fruits: 9, cost: 20, say: (l) => `Digs up ${1 + (l - 1) * 0.5} minutes of production every ${50 - 5 * l} seconds`, up: "Digs more, more often" },
  { id: "frog", name: "Tree frog", fruits: 11, cost: 35, say: (l) => `Absorbing is ${2 + l} times as strong`, up: "+1x absorbing" },
  { id: "owl", name: "Night owl", fruits: 14, cost: 60, say: (l) => `Time away counts ${5 * l}% more, for up to ${2 * l} hours longer`, up: "+5% and +2 hours away" },
  { id: "fox", name: "Truffle fox", fruits: 20, cost: 120, say: (l) => `Fetches every truffle for you; fetched feasts and frenzies last ${100 + 25 * (l - 1)}% as long`, up: "Fetched boosts last 25% longer" },
];
PETS.forEach((q) => { q.desc = q.say(1); });
const petLv = (id) => (S.pets && S.pets[id]) || 0;
const petCost = (q, lv = petLv(q.id)) => Math.round(q.cost * 1.5 * 2 ** lv);
function levelPet(q) {
  const lv = petLv(q.id), c = petCost(q);
  if (!lv || lv >= PET_MAX || S.dew < c) return;
  S.dew -= c; S.pets[q.id] = lv + 1;
  toast(`${q.name} is level ${lv + 1}`); fx.pet(q, true);
}
const hasPet = (id) => !!(S.pets && S.pets[id]);
function adopt(pt) {
  if (hasPet(pt.id) || S.fruits < pt.fruits || S.dew < petCost(pt)) return;
  S.dew -= petCost(pt); S.pets[pt.id] = 1;
  toast(`${pt.name} moved in`); fx.pet(pt, true);
}

// The wilds: zones of pest waves, each ending in a boss. Wins drop chitin for gear; bosses leave trophies.
const WAVES = 5;
const ZONES = [
  { id: "floor", name: "Forest floor", hp: 6e7, ch: 1, foes: ["mite", "slugling", "springtail"], boss: { id: "slug", name: "Giant slug", kind: "armor", how: "Slime shell: your network and pets do a third of the damage. Taps hit full, and the lantern stuns it", trophy: "Absorbing x2" } },
  { id: "dead", name: "Deadwood", hp: 6e10, ch: 4, foes: ["ant", "mite", "gnat"], boss: { id: "ants", name: "Ant colony", kind: "spawn", how: "Keeps calling in more ants", trophy: "Pets fight twice as hard" } },
  { id: "cave", name: "Dark cave", hp: 6e13, ch: 15, foes: ["mould", "gnat", "slugling"], boss: { id: "queen", name: "Mould queen", kind: "heal", how: "Heals itself and halves your production while it lives", trophy: "All production x1.5" } },
  { id: "swamp", name: "Sunken swamp", hp: 6e16, ch: 50, foes: ["gnat", "springtail", "mould"], boss: { id: "cordy", name: "Rival cordyceps", kind: "drain", how: "Drains 1% of your nutrients every second", trophy: "Chitin drops x2" } },
  { id: "rot", name: "Heart of rot", hp: 6e19, ch: 200, foes: ["mould", "ant", "gnat", "mite"], boss: { id: "rot", name: "The rot", kind: "grow", how: "Shrugs off more damage the longer the fight lasts", trophy: "All production x2" } },
];
const GEAR = [
  { id: "thorn", name: "Thorny hyphae", cost: 5, say: (l) => `Your network deals x${fmt(1.5 ** l)} damage` },
  { id: "dart", name: "Spore darts", cost: 5, say: (l) => `Your taps deal x${fmt(1.5 ** l)} damage` },
  { id: "rind", name: "Thick rind", cost: 8, say: (l) => `The network has ${100 + 50 * l} health` },
  { id: "claws", name: "Pet claws", cost: 10, say: (l) => `Pets deal x${fmt(1.5 ** l)} damage` },
];
const GEAR_MAX = 10;
const W = () => S.wild;
const gearLv = (id) => (W().gear && W().gear[id]) || 0;
const gearCost = (g) => g.cost * 2 ** gearLv(g.id);
const trophy = (id) => !!(W().trophies && W().trophies[id]);
const zoneOpen = (z) => z === 0 || trophy(ZONES[z - 1].boss.id);
function buyGear(g) {
  const c = gearCost(g);
  if (gearLv(g.id) >= GEAR_MAX || W().chitin < c) return;
  W().chitin -= c; W().gear[g.id] = gearLv(g.id) + 1; toast(`${g.name} level ${gearLv(g.id)}`); sfx.upgrade();
}

// Challenges: fruit into a run with a hard rule; reach the goal in that run for a permanent reward
const CH = [
  { id: "still", name: "Still air", rule: "Absorbing does nothing", goal: 1e6, reward: "Every absorb also gives 1% of your nutrients per second" },
  { id: "dry", name: "Dry season", rule: "All production is divided by 10", goal: 1e7, reward: "All production x1.5" },
  { id: "lone", name: "Shallow roots", rule: "Only the first four kinds of growth can be bought", goal: 1e8, reward: "Root webs and everything deeper produce twice as much" },
  { id: "notruf", name: "Barren ground", rule: "No truffles, and tools can't be used", goal: 3e8, reward: "Truffles show up 30% more often" },
  { id: "nomile", name: "Short memory", rule: "Milestones do nothing", goal: 1e9, reward: "Milestones give x2.5 more than before" },
  { id: "hungry", name: "Hungry soil", rule: "Each unit of growth costs 25% more than the last, not 17%", goal: 1e10, reward: "Each unit costs only 16% more than the last" },
];
const inCh = (id) => S.chal === id;
const won = (id) => !!(S.chalDone && S.chalDone[id]);
const rr = () => (inCh("hungry") ? 1.25 : won("hungry") ? 1.16 : R);
// the oldest kinds of growth wait until you beat a boss in the wilds
const TIERBOSS = { 5: 0, 6: 1, 7: 2 };
const tierBoss = (i) => (TIERBOSS[i] === undefined || trophy(ZONES[TIERBOSS[i]].boss.id) ? null : ZONES[TIERBOSS[i]].boss);
// past the fairy ring, each kind of growth needs one more fruiting
const tierFruits = (i) => Math.max(0, i - 3);
const tierLocked = (i) => S.fruits < tierFruits(i) || !!tierBoss(i);
const canBuy = (i) => !(inCh("lone") && i >= 4) && !tierLocked(i);
const chProg = () => { const c = CH.find((x) => x.id === S.chal); return c ? Math.min(1, Math.log10(S.run + 1) / Math.log10(c.goal)) : 0; };
const toolCost = (t, lv = S.tools[t.id] || 0) => t.cost * 20 ** lv;

// id is what saves remember; label is short enough for the pixel medal toast
const ACH = [];
const ach = (id, label, test) => ACH.push({ id, label, test });
[[100, "First meal", "First meal"], [1e4, "Well fed", "Well fed"], [1e6, "Million mouths", "Millionaire"], [1e8, "Rich loam", "Rich loam"], [1e10, "Forest bank", "Forest bank"], [1e12, "Continental", "Continental"], [1e15, "Gaia", "Gaia"]]
  .forEach(([v, id, l]) => ach(id, l, () => S.life >= v));
[[10, "A tangle"], [50, "A mat"], [100, "A colony"], [250, "A kingdom"], [500, "An empire"], [1000, "Everything connects", "All as one"]]
  .forEach(([v, id, l]) => ach(id, l ?? id, () => total() >= v));
const FIRST = ["First spore", "First hypha", "First cap", "First ring", "First web", "First grove", "First mat", "First bloom"];
T.forEach((t) => ach(`First ${t.name.toLowerCase()}`, FIRST[t.i], () => S.owned[t.i] > 0));
[[100, "Hungry"], [1000, "Ravenous"], [5000, "Bottomless"]].forEach(([v, id]) => ach(id, id, () => S.clicks >= v));
[[1, "Lucky find"], [10, "Truffle pig"], [50, "Gold under the oak", "Gold digger"]].forEach(([v, id, l]) => ach(id, l ?? id, () => S.truffles >= v));
[[1, "First fruit"], [5, "Seasons turn", "Seasons"], [20, "Perennial"]].forEach(([v, id, l]) => ach(id, l ?? id, () => S.fruits >= v));
// pets
const petCount = () => Object.keys(S.pets || {}).length;
[[1, "First friend"], [4, "Menagerie"], [7, "Whole forest"]].forEach(([v, id]) => ach(id, id, () => petCount() >= v));
[[25, "Good friend"], [250, "Best friends"]].forEach(([v, id]) => ach(id, id, () => S.petted >= v));
ach("Fetch", "Fetch!", () => S.fetched >= 10);
ach("Top dog", "Top dog", () => PETS.some((q) => petLv(q.id) >= PET_MAX));
ach("Proud keeper", "Proud keeper", () => PETS.every((q) => petLv(q.id) >= PET_MAX));
// challenges
const chWins = () => Object.keys(S.chalDone || {}).length;
[[1, "Challenger"], [3, "Hard way"], [6, "Unbroken"]].forEach(([v, id]) => ach(id, id, () => chWins() >= v));
ach("Quick study", "Quick study", () => !!S.quickWin);
[[1, "First blood"], [100, "Pest control"], [1000, "Exterminator"]].forEach(([v, id]) => ach(id, id, () => S.wild && S.wild.kills >= v));
[["slug", "Slug slayer"], ["ants", "Colony crusher"], ["queen", "Queen's fall"], ["cordy", "Parasite purge"], ["rot", "Rot ender"]].forEach(([b, id]) => ach(id, id, () => S.wild && !!S.wild.trophies[b]));
ach("Fully armed", "Fully armed", () => S.wild && Object.values(S.wild.gear).some((l) => l >= 10));
ach("Hands off", "Hands off", () => !!(S.chalDone && S.chalDone.still && S.chalDone.notruf));

const fresh = () => ({ n: 0, run: 0, life: 0, clicks: 0, owned: T.map(() => 0), ups: {}, spores: 0, ever: 0, perks: {}, ach: {}, truffles: 0, fruits: 0, last: Date.now(), born: Date.now(), runBorn: Date.now(), mode: 1, auto: true, fxProd: 0, fxClick: 0, best: 0, tools: {}, cd: {}, fxCan: 0, fxBel: 0, chal: null, chalDone: {}, pets: {}, dew: 0, dewEver: 0, petted: 0, fetched: 0, chalStart: 0, wild: { best: [0, 0, 0, 0, 0], chitin: 0, chitinEver: 0, gear: {}, trophies: {}, kills: 0, auto: false } });
let S = fresh();

const SUF = ["", "K", "M", "B", "T", "QA", "QI", "SX", "SP", "OC", "NO", "DC"];
function fmt(x) {
  if (!isFinite(x)) return "LOTS";
  if (x < 1000) return x < 100 && x % 1 ? x.toFixed(1) : Math.floor(x).toString();
  const e = Math.floor(Math.log10(x) / 3);
  if (e >= SUF.length) return x.toExponential(2).replace("+", "");
  const v = x / 1000 ** e;
  return (v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : Math.floor(v)) + SUF[e];
}
const time = (s) => (s < 60 ? `${Math.floor(s)}S` : s < 3600 ? `${Math.floor(s / 60)}M ${Math.floor(s % 60)}S` : `${Math.floor(s / 3600)}H ${Math.floor((s % 3600) / 60)}M`);

const total = () => S.owned.reduce((a, b) => a + b, 0);
const achCount = () => ACH.filter((a) => S.ach[a.id]).length;
const costMul = () => (S.perks.cheap ? 0.9 : 1) * (S.perks.rich ? 0.9 : 1) * PB().cost;
const msMul = () => (inCh("nomile") ? 1 : (S.perks.deep ? 3 : 2) + (won("nomile") ? 0.5 : 0));
function tierMul(i) {
  let m = msMul() ** MS.filter((x) => S.owned[i] >= x).length * (1 + PB().tier[i]);
  if (i >= 4 && won("lone")) m *= 2;
  for (const u of UP) if (S.ups[u.id]) { if (u.eff.tier === i) m *= u.eff.m; if (u.eff.syn === i) m *= 1 + 0.03 * S.owned[i + 1]; }
  return m;
}
function globalMul(now = Date.now()) {
  let m = sporeMul() * (1 + 0.01 * achCount());
  if (S.perks.heart) m *= 1.5;
  m *= PB().prod;
  if (won("dry")) m *= 1.5;
  if (hasPet("beetle")) m *= 1 + 0.25 * petLv("beetle");
  if (trophy("queen")) m *= 1.5;
  if (trophy("rot")) m *= 2;
  if (now < (S.surge || 0)) m *= 2;
  if (fight && fight.boss && fight.boss.kind === "heal" && fight.foes.some((f) => f.boss)) m *= 0.5;
  if (inCh("dry")) m /= 10;
  if (S.perks.web) m *= 1 + 0.1 * S.owned.filter((o) => o > 0).length;
  for (const u of UP) if (S.ups[u.id] && u.eff.all) m *= u.eff.all;
  if (now < S.fxProd) m *= 7;
  if (now < S.fxCan) m *= 4;
  return m;
}
const nps = (now) => { const g = globalMul(now); return T.reduce((a, t) => a + S.owned[t.i] * t.prod * tierMul(t.i) * g, 0); };
const baseNps = () => { const was = S.fxProd, can = S.fxCan, sg = S.surge; S.fxProd = 0; S.fxCan = 0; S.surge = 0; const v = nps(); S.fxProd = was; S.fxCan = can; S.surge = sg; return v; };
function clickVal() {
  let add = 1, mul = 1, pct = 0;
  for (const u of UP) if (S.ups[u.id]) { add += u.eff.clickAdd || 0; mul *= u.eff.clickMul || 1; pct += u.eff.clickPct || 0; }
  if (S.perks.fist) mul *= 5;
  mul *= 1 + PB().click;
  if (hasPet("frog")) mul *= 2 + petLv("frog");
  if (trophy("slug")) mul *= 2;
  if (S.perks.echo) pct += 0.02;
  if (won("still")) pct += 0.01;
  const fr = Date.now() < S.fxClick ? 30 : 1;
  return add * mul * fr * sporeMul() + nps() * pct * fr;
}
const unitCost = (i, o = S.owned[i]) => T[i].base * costMul() * rr() ** o;
const costOf = (i, k) => (unitCost(i) * (rr() ** k - 1)) / (rr() - 1);
const maxBuy = (i) => Math.max(0, Math.floor(Math.log((S.n * (rr() - 1)) / unitCost(i) + 1) / Math.log(rr())));
const amount = (i) => (S.mode ? S.mode : Math.max(1, maxBuy(i)));
const visibleTiers = () => T.filter((t) => t.i === 0 || S.owned[t.i] > 0 || S.owned[t.i - 1] > 0 || S.run >= t.base * 0.4);
function gain(v) { S.n += v; S.run += v; S.life += v; }

function buy(i, k = amount(i), quiet = false) {
  if (!canBuy(i)) return false;
  const c = costOf(i, k);
  if (c > S.n) return false;
  const before = S.owned[i];
  S.n -= c; S.owned[i] += k;
  if (MS.some((m) => before < m && S.owned[i] >= m)) fx.milestone(i);
  if (!quiet) fx.bought(i, before === 0);
  return true;
}
function buyUp(u) { if (S.n < u.cost) return; S.n -= u.cost; S.ups[u.id] = 1; toast(u.name); sfx.upgrade(); }
function buyPerk(p) { if (S.spores < p.cost || !canTake(p)) return; S.spores -= p.cost; S.perks[p.id] = 1; toast(p.name); sfx.perk(); }
function craft(t) {
  const lv = S.tools[t.id] || 0, c = toolCost(t);
  if (lv >= TOOL_MAX || S.n < c) return;
  S.n -= c; S.tools[t.id] = lv + 1;
  toast(lv ? `${t.name} level ${lv + 1}` : `Crafted the ${t.name.toLowerCase()}`); sfx.upgrade();
}
const toolLeft = (t, now = Date.now()) => Math.max(0, ((S.cd[t.id] || 0) - now) / 1000);
function useTool(t) {
  const lv = S.tools[t.id], now = Date.now();
  if (!lv || toolLeft(t, now) > 0) return;
  if (inCh("notruf")) { toast("Barren ground: no tools"); return; }
  if (t.id === "lantern" && truffle && !fight) { toast("A truffle is already out"); return; }
  S.cd[t.id] = now + t.cd(lv) * 1000;
  if (t.id === "can") S.fxCan = now + (20 + 5 * (lv - 1)) * 1000;
  if (t.id === "trowel") { const v = Math.max(baseNps() * 60 * (5 + 2 * (lv - 1)), clickVal() * 100); gain(v); fx.dig(v); }
  if (t.id === "lantern") { if (fight) fight.stun = 4; if (!truffle) spawnTruffle(now); }
  if (fight && t.id === "can") fight.health = Math.min(maxHealth(), fight.health + maxHealth() * 0.5);
  if (fight && t.id === "trowel") hitFoe(target(), tapDmg() * 10, true);
  if (t.id === "bellows") S.fxBel = now + (10 + 3 * (lv - 1)) * 1000;
  fx.tool(t);
}
const dewGain = () => Math.floor(Math.cbrt(S.run / 1e6) * (1 + 0.1 * Object.keys(S.pets || {}).length));
const sporeGain = () => Math.floor(Math.cbrt(S.run / 1e6) * (S.perks.rain ? 1.25 : 1) * (1 + PB().spore));
function fruit() {
  const g = sporeGain(), d = dewGain();
  if (!g) return;
  if (Date.now() > ui.confirmFruit) { ui.confirmFruit = Date.now() + 4000; return; }
  ui.confirmFruit = 0;
  const was = S.chal;
  reset(g);
  fx.fruit();
  dialog(was ? "Challenge given up" : "The forest takes your spores", `${was ? "Fruiting ended the challenge. " : ""}You scattered ${g} spore${g > 1 ? "s" : ""}${d ? ` and gathered ${d} dew${tabOpen("pets") ? " for your pets" : ""}` : ""}. All production is now x${sporeMul().toFixed(1)}. Spend spores in the TREE tab.`, 2900);
}
function reset(g) {
  const d = g ? dewGain() : 0;
  S.spores += g; S.ever += g; if (g) S.fruits++;
  S.dew += d; S.dewEver += d;
  S.chal = null;
  S.n = 0; S.run = 0; S.ups = {}; S.owned = T.map(() => 0); S.fxProd = 0; S.fxClick = 0; S.fxCan = 0; S.fxBel = 0; S.runBorn = Date.now();
  if (S.perks.soil) { S.owned[0] = 10; S.owned[1] = 5; }
  truffle = null;
}
function startChallenge(c) {
  if (S.chal || won(c.id)) return;
  if (ui.confirmCh !== c.id || Date.now() > ui.confirmChT) { ui.confirmCh = c.id; ui.confirmChT = Date.now() + 4000; return; }
  ui.confirmCh = null;
  const g = sporeGain();
  reset(g);
  S.chal = c.id; S.chalStart = Date.now();
  fx.fruit();
  dialog(`Challenge: ${c.name}`, `${g ? `You fruited first and kept ${g} spore${g > 1 ? "s" : ""}. ` : ""}This run: ${c.rule.toLowerCase()}. Reach ${fmt(c.goal)} nutrients in this run to win: ${c.reward.toLowerCase()}. Fruiting again gives up.`, 2900);
}
function giveUp() {
  if (ui.confirmCh !== "quit" || Date.now() > ui.confirmChT) { ui.confirmCh = "quit"; ui.confirmChT = Date.now() + 4000; return; }
  ui.confirmCh = null; S.chal = null; toast("Challenge given up");
}
function checkChallenge() {
  const c = CH.find((x) => x.id === S.chal);
  if (!c || S.run < c.goal) return;
  S.chalDone[c.id] = 1; S.chal = null;
  if (S.chalStart && Date.now() - S.chalStart < 15 * 60e3) S.quickWin = 1;
  fx.challenge(c);
  dialog(`${c.name}: won!`, `You beat the challenge. Yours for good: ${c.reward.toLowerCase()}.`, 1600);
}
function absorb(x, y) {
  if (inCh("still")) { if (!(S.fxBel > Date.now())) toast("Still air: absorbing does nothing"); return; }
  const lucky = Math.random() < (S.perks.crit ? 1 / 12 : 0) + PB().critC, v = clickVal() * (lucky ? 10 + PB().critP : 1);
  gain(v); S.clicks++;
  fx.absorb(x, y, v);
}
function collectTruffle(byFox) {
  const tr = truffle; truffle = null; S.truffles++;
  const dur = (S.ups.tr1 ? 2 : 1) * (S.perks.longf ? 2 : 1) * (1 + PB().boost) * (byFox ? 1 + 0.25 * (petLv("fox") - 1) : 1), r = Math.random();
  let label, text;
  if (r < 0.45) { S.fxProd = Date.now() + 30e3 * dur; label = "FEAST"; text = "x7!"; }
  else if (r < 0.75) { const v = Math.max(baseNps() * 600, clickVal() * 40) * (S.perks.gift ? 3 : 1) * (1 + PB().gift); gain(v); label = "WINDFALL"; text = "+" + fmt(v); }
  else { S.fxClick = Date.now() + 12e3 * dur; label = "FRENZY"; text = "x30!"; }
  fx.truffle(tr, label, text);
}

/* saving */
function save() { S.last = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }
// the Android app calls this to save right before it swaps in a downloaded update and reloads
window.myceliumSave = () => { save(); return true; };
function load(d) {
  S = Object.assign(fresh(), d || {});
  S.owned = T.map((_, i) => (d && d.owned && d.owned[i]) || 0);
  S.wild = Object.assign(fresh().wild, (d && d.wild) || {});
  // saves from before dew: a little to start with
  if (d && d.dew === undefined) { S.dew = S.fruits * 2; S.dewEver = S.dew; }
  if (Object.keys(S.perks).length && !S.perks.heart) S.perks.heart = 1;
  const away = (Date.now() - (S.last || Date.now())) / 1000;
  if (away > 60) {
    const cap = ((S.perks.dorm ? 16 : 8) + 2 * petLv("owl")) * 3600, rate = (S.perks.dorm ? 0.5 : 0.25) + 0.05 * petLv("owl");
    const g = baseNps() * Math.min(away, cap) * rate;
    if (g > 0) { gain(g); dialog("While you were away", `You were gone ${time(away)}. The network kept feeding and stored ${fmt(g)} nutrients, counting ${Math.round(rate * 100)}% of up to ${Math.round(cap / 3600)} hours${S.perks.dorm ? "" : ". The deep dormancy skill raises that"}.`); }
  }
}
window.claude?.hot?.snapshot?.(() => S);

/* ================= drawing with pixelfx ================= */
const cv = document.getElementById("cv"), ctx = cv.getContext("2d");
const mk = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, hex(v)]));
const C = mk({ bg: "#0d1511", head: "#080e0b", ink: "#ecf3e2", dim: "#8fa386", glow: "#c8f27a", gold: "#f2c75c", dark: "#14200b", out: "#060908", cap: "#ec6a3f", warn: "#ffb38a", track: "#08100c" });
const GL = ["#0c1806", "#1e3a0a", "#36620e", "#5c9614", "#8cd024", "#c4f060", "#effcc0", "#ffffff"];
const GLc = GL.map(hex);
const DEWC = hex("#8fd8ff");
const GOLD = ["#2a1405", "#5c3008", "#9a5a0e", "#d48e18", "#f5b92c", "#ffde5e", "#fff4bc", "#ffffff"];
const CAP = ["#1e0a08", "#4a1410", "#8a2418", "#c9401f", "#ec6a3f", "#ff9a6a"].map(hex);
const CAP2 = ["#1c0a08", "#401410", "#76221a", "#a8341e", "#c9553a", "#ea8a64"].map(hex);
const RINGC = ["#1e1206", "#4a2c08", "#86520c", "#c48412", "#e0a83a", "#ffd27a"].map(hex);
const STEM = ["#2a2230", "#7a6e70", "#c9bfae", "#efe6cf"].map(hex);
const PAN = {
  card: mk({ outline: "#060908", rim: "#2f4a38", top: "#1d2f25", body: "#18271f", low: "#101a14" }),
  cardH: mk({ outline: "#060908", rim: "#5a8a5e", top: "#243c2e", body: "#1d3126", low: "#121e17" }),
  go: mk({ outline: "#060908", rim: "#e4ffa0", top: "#9ad82c", body: "#74b41c", low: "#3f6e10" }),
  goH: mk({ outline: "#060908", rim: "#ffffff", top: "#b4ee48", body: "#8ccc28", low: "#4f8a14" }),
  off: mk({ outline: "#060908", rim: "#34443a", top: "#242f29", body: "#1f2924", low: "#161e1a" }),
  hot: mk({ outline: "#060908", rim: "#ffc09a", top: "#f07a4a", body: "#d8502a", low: "#8a2418" }),
  hotH: mk({ outline: "#060908", rim: "#ffffff", top: "#ff905e", body: "#e8603a", low: "#9a2c1c" }),
  bar: mk({ outline: "#060908", rim: "#3a2a1c", top: "#2a1c11", body: "#22170e", low: "#170f09" }),
  barH: mk({ outline: "#060908", rim: "#5e4630", top: "#3a2717", body: "#2e1f12", low: "#1c130b" }),
};

const ui = { drawer: 1, tab: "grow", scroll: { grow: 0, ups: 0, tree: 0, pets: 0, wilds: 0, fruit: 0, rec: 0, set: 0, bonus: 0 }, sel: "heart", max: {}, toast: null, dialog: null, confirmFruit: 0, confirmWipe: 0, squish: 0 };
function toast(msg) { ui.toast = { msg, t: 2.2 }; }
function dialog(title, text, delay = 0) { if (delay) ui.later = { title, text, at: Date.now() + delay }; else ui.dialog = { title, text }; }

let K = 2, LW = 0, LH = 0, img, out32, uiF, scF, liF, ovF, scImg, liImg;
const L = {};
const inR = (r, x, y) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;

function resize() {
  const wrap = document.getElementById("wrap"), cw = wrap.clientWidth, ch = wrap.clientHeight;
  if (!cw || !ch) return;
  K = cw >= 1400 && ch >= 820 ? 3 : 2;
  LW = Math.max(160, Math.floor(cw / K)); LH = Math.max(220, Math.floor(ch / K));
  cv.width = LW; cv.height = LH; cv.style.width = LW * K + "px"; cv.style.height = LH * K + "px";
  img = new ImageData(LW, LH); out32 = new Uint32Array(img.data.buffer);
  uiF = createFrame(LW, LH); ovF = createFrame(LW, LH);
  layout();
}
// wide screens: info column | scene | shop. Phones: the scene fills the screen, shops live in a pull-up drawer
// above a bar of tab icons. ui.drawer is 0 closed, 1 half, 2 full.
function layout() {
  const H = 26, A = 16;
  L.head = { x: 0, y: 0, w: LW, h: H };
  L.wide = LW >= 440;
  if (L.wide) {
    const sd = Math.max(100, Math.min(150, Math.round(LW * 0.2))), lw = Math.max(180, Math.min(270, Math.round(LW * 0.37))), sw = LW - sd - lw, TB = 18;
    Object.assign(L, { side: { x: 0, y: H, w: sd, h: LH - H }, scene: { x: sd, y: H, w: sw, h: LH - H - A }, abs: { x: sd, y: LH - A, w: sw, h: A }, tabs: { x: sd + sw, y: H, w: lw, h: TB }, list: { x: sd + sw, y: H + TB, w: lw, h: LH - H - TB }, handle: null });
  } else {
    const TB = 22, HD = 9, bar = LH - TB, room = LH - H - TB - HD - A;
    const dh = [0, Math.round(room * 0.48), Math.max(0, room - 90)][ui.drawer], hy = bar - dh - HD;
    Object.assign(L, { side: null, tabs: { x: 0, y: bar, w: LW, h: TB }, handle: { x: 0, y: hy, w: LW, h: HD }, list: { x: 0, y: hy + HD, w: LW, h: Math.max(1, dh) }, abs: { x: 0, y: hy - A, w: LW, h: A }, scene: { x: 0, y: H, w: LW, h: hy - A - H } });
  }
  uiF = createFrame(LW, LH); ovF = createFrame(LW, LH);
  scF = createFrame(L.scene.w, L.scene.h, L.scene.x, L.scene.y); scImg = new ImageData(L.scene.w, L.scene.h);
  liF = createFrame(L.list.w, L.list.h, L.list.x, L.list.y); liImg = new ImageData(L.list.w, L.list.h);
  buildScene();
  flies = null;
}
function setDrawer(d) { d = Math.max(0, Math.min(2, d)); if (d === ui.drawer || L.wide) return; ui.drawer = d; layout(); }
function blit(src, f) {
  const w = f.w;
  for (let y = 0; y < f.h; y++) img.data.set(src.data.subarray(y * w * 4, (y + 1) * w * 4), ((y + f.oy) * LW + f.ox) * 4);
}

/* ---------- text and plates ---------- */
let P;
const tw = (s, font = "mini", k = 1) => textWidth(String(s), font) * k;
const txt = (s, x, y, c, o) => P.text(String(s), x, y, c, o);
function wrap(s, w, font = "mini") {
  const out = []; let cur = "";
  for (const wd of String(s).split(" ")) {
    const t = cur ? cur + " " + wd : wd;
    if (tw(t, font) <= w || !cur) cur = t; else { out.push(cur); cur = wd; }
  }
  if (cur) out.push(cur);
  return out;
}
function cut(s, w, font = "mini") {
  s = String(s);
  if (tw(s, font) <= w) return s;
  while (s.length > 1 && tw(s + "..", font) > w) s = s.slice(0, -1);
  return s.trimEnd() + "..";
}

let hits = [], ptr = { x: -1, y: -1, in: false }, clip = null;
function hit(x, y, w, h, fn) {
  let r = { x, y, w, h };
  if (clip) {
    const x0 = Math.max(x, clip.x), y0 = Math.max(y, clip.y), x1 = Math.min(x + w, clip.x + clip.w), y1 = Math.min(y + h, clip.y + clip.h);
    r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  if (r.w <= 0 || r.h <= 0) return false;
  hits.push({ ...r, fn });
  return ptr.in && inR(r, ptr.x, ptr.y);
}
// a plate that can be pressed. kind: go | hot | card | off
function plate(x, y, w, h, kind, fn) {
  const hv = fn && kind !== "off" ? hit(x, y, w, h, fn) : false;
  const pc = kind === "off" ? PAN.off : kind === "hot" ? (hv ? PAN.hotH : PAN.hot) : kind === "card" ? (hv ? PAN.cardH : PAN.card) : kind === "bar" ? (hv ? PAN.barH : PAN.bar) : hv ? PAN.goH : PAN.go;
  panel(P, x, y, w, h, pc, { r: 2 });
  return hv;
}
const label = (kind) => (kind === "off" ? C.dim : kind === "go" ? C.dark : kind === "hot" ? WHITE : C.ink);
function button(x, y, w, h, text, kind, fn, font = "mini") {
  plate(x, y, w, h, kind, fn);
  const th = font === "big" ? 7 : 5;
  txt(text, x + w / 2, y + Math.round((h - th) / 2), label(kind), { align: "center", font });
}
// a card of title, wrapped text and a footer; returns its height
function cardH(w, title, desc) { return 6 + wrap(title, w - 10).length * 7 + wrap(desc, w - 10).length * 7 + 8; }
function card(x, y, w, title, desc, foot, footC, kind, fn) {
  const h = cardH(w, title, desc);
  plate(x, y, w, h - 2, kind, fn);
  let yy = y + 4;
  const tc = kind === "off" ? C.dim : C.ink, dc = kind === "off" ? hex("#5e6e58") : C.dim;
  for (const l of wrap(title, w - 10)) { txt(l, x + 5, yy, tc); yy += 7; }
  for (const l of wrap(desc, w - 10)) { txt(l, x + 5, yy, dc); yy += 7; }
  if (foot) txt(foot, x + 5, yy + 1, kind === "off" ? dc : footC);
  return h;
}
function cards(list, x, y, w) {
  const cols = w >= 230 ? 2 : 1, cw = Math.floor((w - (cols - 1) * 4) / cols);
  for (let i = 0; i < list.length; i += cols) {
    const row = list.slice(i, i + cols), h = Math.max(...row.map((c) => cardH(cw, c.title, c.desc)));
    row.forEach((c, j) => card(x + j * (cw + 4), y, cw, c.title, c.desc, c.foot, c.footC, c.kind, c.fn));
    y += h + 2;
  }
  return y;
}

/* ---------- the scene ---------- */
const SC = { key: "" };
let flies = null, truffle = null, nextTruffle = Date.now() + 40e3;
const sceneFx = [], ovFx = [], medals = [];
const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const bay = (x, y) => BAY[((y & 3) << 2) | (x & 3)];
const SKY = ["#050d0a", "#08140f", "#0c1c15", "#11251c", "#163024"].map(hex);
const SOIL = ["#3d2816", "#311f11", "#26170c", "#1c1108", "#130b05"].map(hex);

function buildScene() {
  const { w, h } = L.scene, gy = Math.round(h * 0.42), Rg = new Rng(7);
  SC.w = w; SC.h = h; SC.gy = gy; SC.key = "";
  // the network: a seeded branching walk down from the toadstool's foot
  SC.segs = [];
  const tips = [{ x: w / 2, y: gy + 3, a: Math.PI / 2, d: 0, pi: -1 }];
  while (SC.segs.length < 800 && tips.length) {
    const p = tips.splice(Math.floor(Rg.next() * Math.min(tips.length, 40)), 1)[0];
    const a = p.a + (Rg.next() - 0.5) * 1.1, len = 4 + Rg.next() * 6;
    const x = p.x + Math.cos(a) * len, y = Math.max(gy + 3, p.y + Math.sin(a) * len);
    if (x < -4 || x > w + 4 || y > h + 4) continue;
    const si = SC.segs.push({ x1: p.x, y1: p.y, x2: x, y2: y, d: p.d, kid: Infinity }) - 1;
    if (p.pi >= 0) SC.segs[p.pi].kid = Math.min(SC.segs[p.pi].kid, si);
    tips.push({ x, y, a: a + (Rg.next() - 0.5) * 0.3, d: p.d + 1, pi: si });
    if (Rg.next() < 0.45) tips.push({ x, y, a: a + (Rg.next() < 0.5 ? -1 : 1) * (0.6 + Rg.next() * 0.7), d: p.d + 1, pi: si });
  }
  SC.caps = [];
  for (let i = 0; SC.caps.length < 24 && i < 200; i++) {
    const x = Math.round(6 + Rg.next() * (w - 12)), r = Math.round(4 + Rg.next() * 2.4);
    if (Math.abs(x - w / 2) < 24 || Math.abs(x - w * 0.8) < w * 0.12 + 6 || SC.caps.some((c) => Math.abs(c.x - x) < 12)) continue;
    SC.caps.push({ x, r });
  }
  SC.stones = Array.from({ length: Math.round(w / 22) }, () => ({ x: Rg.next() * w, y: gy + 8 + Rg.next() * (h - gy - 8), r: 2 + Rg.next() * 4 }));
  SC.trees = Array.from({ length: 7 }, (_, i) => ({ x: Math.round(((i + 0.3 + Rg.next() * 0.4) / 7) * w), cw: 9 + Rg.next() * 7, hh: 0.55 + Rg.next() * 0.35, far: i % 2 }));
  SC.motes = Array.from({ length: 50 }, () => ({ x: Rg.next() * w, y: Rg.next() * gy, v: 2 + Rg.next() * 5, p: Rg.next() * 6 }));
}
function sceneBg() {
  const nt = Math.min(7, 2 + S.owned[5]), roots = Math.min(4, S.owned[4]), key = `${nt}|${roots}`;
  if (key === SC.key) return;
  SC.key = key;
  const { w, h, gy } = SC, f = createFrame(w, h), p = painterFor(f);
  p.shade(0, 0, w, gy, (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    if (rand(xi, yi, 3) > 0.994 && y < gy * 0.75) return hex("#cfe8c0");
    return SKY[Math.min(4, Math.floor((y / gy) * 4 + bay(xi, yi)))];
  });
  const mx = Math.round(w * 0.84), my = Math.round(gy * 0.3), mr = Math.max(5, Math.min(9, Math.round(w / 30)));
  p.circle(mx, my, mr, (d, a) => (d > 0.8 && Math.cos(a) > 0.2 ? hex("#c9c4a6") : hex("#f3f0d8")));
  p.px(mx - 2, my - 1, hex("#ddd8bc")); p.px(mx + 1, my + 2, hex("#ddd8bc")); p.px(mx + 2, my - 3, hex("#ddd8bc"));
  SC.moon = [mx, my, mr];
  SC.trees.slice(0, nt).forEach((t) => {
    const th = Math.round(gy * t.hh), c0 = t.far ? hex("#11261f") : hex("#0a1914"), c1 = t.far ? hex("#183329") : hex("#10241c");
    p.rect(t.x - 2, gy - th, 4, th, c0);
    p.ellipse(t.x, gy - th, t.cw, th * 0.36, c0);
    p.ellipse(t.x - t.cw * 0.3, gy - th - th * 0.1, t.cw * 0.55, th * 0.2, c1, 0.6);
  });
  p.shade(0, gy + 2, w, h, (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    if (rand(xi, yi, 9) > 0.985) return hex("#56402c");
    return SOIL[Math.min(4, Math.floor(((y - gy) / (h - gy)) * 4 + bay(xi, yi)))];
  });
  SC.stones.forEach((s) => { p.ellipse(s.x, s.y, s.r, s.r * 0.7, hex("#4a3a2c")); p.ellipse(s.x - s.r * 0.25, s.y - s.r * 0.25, s.r * 0.45, s.r * 0.3, hex("#66523e")); });
  if (roots) SC.trees.slice(0, nt).forEach((t) => {
    for (let k = 0; k < roots; k++) {
      const pts = [], dx = (k - 1.5) * 9;
      for (let i = 0; i <= 12; i++) { const u = i / 12; pts.push([t.x + dx * u * 3 + Math.sin(u * 6 + k) * 2, gy + 2 + u * (26 + k * 6)]); }
      p.polyline(pts, hex("#6a4426"));
    }
  });
  p.rect(0, gy, w, 2, hex("#2b5a2a")); p.rect(0, gy - 1, w, 1, hex("#3f7a35"));
  for (let x = 0; x < w; x++) if (rand(x, 5) > 0.7) p.px(x, gy - 2, hex("#4f9a3a"));
  SC.bg = f.color.slice();
}
const SPOTS = [[-0.45, 0.5, 0.16], [0.1, 0.75, 0.14], [0.5, 0.42, 0.12], [-0.1, 0.28, 0.1]];
// a chibi mushroom: a big round cap on a short chubby body with a face, little feet, blinking and bobbing.
// sq (0..1) is the squish of a tap, which also makes it grin; id staggers each one's blink and bob.
const BODY = ["#3a2422", "#b8907e", "#f2d6bc", "#fff4e4"].map(hex);
const EYE = hex("#1a0f12"), BLUSH = hex("#ff8fa3"), MOUTH = hex("#8a2418");
function toad(p, x, y, r, CR, sq = 0, t = 0, id = 0, mood = "") {
  x = Math.round(x); y = Math.round(y);
  const bob = r >= 4 && Math.sin(t * 2.4 + id * 1.9) > 0.55 ? 1 : 0;
  const bw = Math.max(2, Math.round(r * 0.62 * (1 + sq * 0.2))), bh = Math.max(3, Math.round(r * 0.82 * (1 - sq * 0.3))) - bob;
  const capW = r * 1.25 * (1 + sq * 0.25), capH = Math.max(2, r * 0.95 * (1 - sq * 0.3)), top = y - bh + 1;
  p.ellipse(x, y + 1, capW * 0.75, 1.2, hex("#0a0604"), 0.7);
  // feet
  const fw = Math.max(1, Math.round(bw * 0.55));
  p.rect(x - bw, y, fw, 1, BODY[1]); p.rect(x + bw - fw, y, fw, 1, BODY[1]);
  // the body: a soft rounded block, lit from the left
  const cy = y - bh / 2;
  p.shade(x - bw - 1, y - bh - 1, x + bw + 1, y + 1, (px, py) => {
    const dx = (px - x) / bw, dy = (py - cy) / (bh / 2), d = dx ** 4 + dy ** 4;
    if (d > 1) return;
    if (r >= 5 && d > 0.72) return BODY[0];
    return dx < -0.45 ? BODY[3] : dx > 0.5 ? BODY[1] : BODY[2];
  });
  // the face
  const fy = Math.round(y - bh * 0.5) + (r >= 8 ? 1 : 0), ex = Math.max(1, Math.round(bw * 0.42));
  const blink = (t * 0.9 + id * 0.37) % 3.7 < 0.13, happy = mood === "happy" || (sq > 0.3 && mood !== "strain"), strain = mood === "strain";
  if (r >= 8) {
    for (const s of [-1, 1]) {
      const cx = x + s * ex - (s < 0 ? 1 : 0);
      if (strain) { const a = s < 0 ? cx : cx + 1, b = s < 0 ? cx + 1 : cx; p.px(a, fy - 2, EYE); p.px(b, fy - 1, EYE); p.px(a, fy, EYE); }
      else if (happy) { p.px(cx, fy, EYE); p.px(cx + 1, fy - 1, EYE); p.px(cx + 2, fy, EYE); }
      else if (blink) p.rect(cx, fy, 2, 1, EYE);
      else { p.rect(cx, fy - 2, 2, 3, EYE); p.px(cx, fy - 2, WHITE); }
      p.rect(x + s * (ex + 3) - (s < 0 ? 1 : 0), fy + 2, 2, 1, BLUSH);
    }
    if (strain) { p.px(x - 1, fy + 3, EYE); p.px(x, fy + 2, EYE); p.px(x + 1, fy + 3, EYE); }
    else if (happy) { p.rect(x - 1, fy + 2, 3, 2, MOUTH); p.px(x, fy + 3, BLUSH); }
    else { p.px(x - 1, fy + 2, EYE); p.px(x + 1, fy + 2, EYE); p.px(x, fy + 3, EYE); }
  } else {
    const ey = fy - (r >= 6 ? 1 : 0);
    for (const s of [-1, 1]) {
      if (blink) p.px(x + s * ex, fy, EYE);
      else p.rect(x + s * ex, ey, 1, r >= 6 ? 2 : 1, EYE);
      if (r >= 4) p.px(x + s * (ex + 1), fy + 1, BLUSH);
    }
  }
  // the cap: a big dome that overhangs the body, with a dark brim and pale spots
  p.shade(x - capW - 1, top - capH - 1, x + capW + 1, top + 2, (px, py) => {
    const dx = (px - x) / capW, dy = (top + 0.5 - py) / capH, d = dx * dx + dy * dy;
    if (dy < -0.18 || d > 1) return;
    if (dy < 0.08) return Math.abs(dx) > 0.78 ? CR[0] : CR[1];
    if (r >= 4 && d > 0.82) return CR[1];
    for (const [sx, sy, sr] of SPOTS) { const ux = dx - sx, uy = dy - sy; if (ux * ux + uy * uy < sr * sr && r >= 4) return ux < 0 ? STEM[3] : STEM[2]; }
    return dx < -0.3 && dy > 0.45 ? CR[5] : dx < 0.1 && dy > 0.3 ? CR[4] : dx > 0.5 || dy < 0.25 ? CR[2] : CR[3];
  });
  if (r >= 6) p.px(x - capW * 0.5, top - capH * 0.75, WHITE);
}
// more chibi fungi: round glowing spores, thread-tip buddies, a lumpy golden truffle, a sleepy deep mat
const SPORE = ["#1e3a0a", "#5c9614", "#a8e04a", "#d6ff8a", "#f4ffd0"].map(hex);
const HYPH = ["#2e4a1e", "#8ab860", "#c8e8a0", "#eaffd0", "#ffffff"].map(hex);
const TRUF = ["#1c0e06", "#4a2a12", "#7a4a22", "#a8723a", "#d6a45e", "#ffe0a0"].map(hex);
const MAT = ["#1a1030", "#3c2a6a", "#6a52a8", "#9c86d8", "#d0c4ff"].map(hex);
const ROOTC = ["#1a0e06", "#3a2210", "#6a4426", "#93643a", "#b8875a", "#dcb47c"].map(hex);
const MOSS = ["#0c1a0e", "#163418", "#2a5a28", "#3f7a35", "#5c9a40", "#8cc860"].map(hex);
const GOLDR = ["#2a1405", "#5c3008", "#9a5a0e", "#d48e18", "#f5b92c", "#fff4bc"].map(hex);
const SIL = ["#0a100c", "#121c16", "#18241d", "#1c2a22", "#22322a", "#283a30"].map(hex);
function spore(p, x, y, r, t, id, RR = SPORE, glow = true) {
  x = Math.round(x); y = Math.round(y);
  if (glow) p.glow(x, y, r + 3, RR[2], 0.3);
  p.circle(x, y, r, (d, a) => (d > 0.78 ? RR[1] : Math.cos(a) < -0.2 && Math.sin(a) < 0.3 ? RR[4] : Math.cos(a) > 0.45 || Math.sin(a) > 0.6 ? RR[2] : RR[3]));
  const blink = (t * 0.8 + id * 0.53) % 3.3 < 0.14, ex = Math.max(1, Math.round(r * 0.45));
  for (const sd of [-1, 1]) {
    if (blink || r < 3) p.px(x + sd * ex, y, EYE);
    else p.rect(x + sd * ex, y - (r >= 4 ? 1 : 0), 1, r >= 4 ? 2 : 1, EYE);
    if (r >= 4) p.px(x + sd * (ex + 1), y + 1, BLUSH);
  }
  if (r >= 5) p.px(x, y + 2, EYE);
}
function truffleChibi(p, x, y, t) {
  const b = Math.round(Math.sin(t * 4) * 1.5), r = 6;
  x = Math.round(x);
  p.ellipse(x, y + r + 4, 5, 1.2, hex("#0a0604"), 0.6);
  y = Math.round(y + b);
  p.glow(x, y, 18, hex("#f5b92c"), 0.35 + 0.15 * Math.sin(t * 5));
  p.shade(x - r - 2, y - r - 2, x + r + 2, y + r + 2, (px, py) => {
    const dx = px - x, dy = py - y, a = Math.atan2(dy, dx), rr = r * (1 + 0.1 * Math.sin(a * 5 + 1) + 0.06 * Math.sin(a * 3)), d = Math.hypot(dx, dy) / rr;
    if (d > 1) return;
    if (d > 0.8) return TRUF[1];
    const l = -(dx * 0.6 + dy * 0.8) / r;
    return l > 0.5 ? TRUF[5] : l > 0.1 ? TRUF[4] : l > -0.35 ? TRUF[3] : TRUF[2];
  });
  [[-3, -4], [2, -5], [4, -2], [-5, -1], [3, 4]].forEach(([dx, dy]) => p.px(x + dx, y + dy, TRUF[2]));
  const blink = t % 2.9 < 0.12;
  for (const sd of [-1, 1]) {
    const ex = sd < 0 ? x - 3 : x + 1;
    if (blink) p.rect(ex, y, 2, 1, EYE); else { p.rect(ex, y - 1, 2, 2, EYE); p.px(ex, y - 1, WHITE); }
    p.px(sd < 0 ? x - 4 : x + 3, y + 1, BLUSH);
  }
  p.px(x - 1, y + 2, EYE); p.px(x, y + 3, EYE); p.px(x + 1, y + 2, EYE);
  const k = (t * 1.3) % 1;
  if (k < 0.3) sparkle(p, x + 5, y - 6, 3 * Math.sin((k / 0.3) * Math.PI), WHITE, GLc[6], 0.6);
}
// a sleepy face for the deep mat: closed eyes, a soft smile, z's drifting up
function sleepy(p, cx, by, t, sc = 1, col = GLc[6]) {
  const k = sc >= 1.5 ? 2 : 1, arc = [[-2, 0], [-1, 1], [0, 1], [1, 1], [2, 0]], dot = (x, y, c) => p.rect(x, y, k, k, c);
  for (const sd of [-1, 1]) for (const [dx, dy] of arc) dot(cx + sd * 8 * sc + dx * k, by + dy * k, col);
  for (const [dx, dy] of arc) dot(cx + dx * k, by + 4 * sc + dy * k, col);
  for (const sd of [-1, 1]) p.rect(cx + sd * 12 * sc - k, by + 2 * k, 2 * k, k, BLUSH);
  if (k > 1) p.glow(cx, by + 2, 24, col, 0.25);
  const z = (t * 0.5) % 1;
  p.text("z", cx + 14 * sc + z * 4, by - 4 - z * 10, col, { a: 1 - z, scale: k });
}
const heroR = () => 13 + Math.min(5, Math.floor(Math.log10(1 + S.life) * 0.4));
const sporing = () => sceneFx.find((f) => f.mod === SPOREFX && !f.fx.done());
function fruitingChibi(p, x, y, t, f) {
  const e = f.fx.t, g = ease.outBack(clamp(e / 0.32), 1.6) * (1 - ease.inCubic(clamp((e - 2.15) / 0.45)));
  if (g < 0.08) return;
  let r = heroR() * g, sq = 0, mood = "";
  if (e < 0.8) {
    const k = smooth(0.32, 0.8, e);
    r *= 1 + 0.25 * k + Math.sin(e * 70) * 0.04 * k;
    if (k > 0.05) { mood = "strain"; p.glow(x, y - r, r * 2, GLc[5], 0.35 * k); }
  } else {
    const a = e - 0.8;
    sq = Math.max(0, Math.exp(-a * 7) * Math.cos(a * 26));
    mood = "happy";
  }
  toad(p, x, y, Math.max(2, r), CAP, sq, t, 0, mood);
}

function drawScene(t, dt) {
  sceneBg();
  scF.color.set(SC.bg); scF.light.fill(0);
  let p = painterFor(scF); p.place(L.scene.x, L.scene.y);
  const { w, h, gy } = SC, o = S.owned, [mx, my, mr] = SC.moon;
  p.glow(mx, my, mr * 3, hex("#f3f0d8"), 0.18);
  if (o[6]) {
    p.shade(0, h - 18, w, h, (x, y, out) => { out.l = GLc[4]; out.k = ((y - (h - 18)) / 18) * Math.min(0.5, 0.12 + o[6] * 0.01); });
    sleepy(p, Math.round(w / 2), h - 14, t, 2);
  }
  const ns = Math.min(SC.segs.length, Math.floor(3 + o[1] * 5 + o[0] * 0.6 + total()));
  for (let i = 0; i < ns; i++) {
    const s = SC.segs[i];
    p.line(s.x1, s.y1, s.x2, s.y2, s.d < 5 ? GLc[6] : s.d < 12 ? GLc[5] : s.d < 22 ? GLc[4] : GLc[3]);
  }
  if (ns > 3) for (let k = 0; k < Math.min(18, 2 + total() / 10); k++) {
    const ph = t * 0.6 + k * 0.37, s = SC.segs[Math.floor(rand(k, Math.floor(ph)) * ns)], f = ph % 1;
    const x = s.x1 + (s.x2 - s.x1) * f, y = s.y1 + (s.y2 - s.y1) * f;
    p.px(x, y, WHITE); p.glow(x, y, 4, GLc[5], 0.35);
  }
  // the threads still searching get little faces at their tips
  if (o[1]) {
    const tips = [];
    for (let i = 0; i < ns; i++) if (SC.segs[i].kid >= ns) tips.push(i);
    const n = Math.min(tips.length, 12, 1 + Math.floor(o[1] / 4));
    for (let k = 0; k < n; k++) {
      const i = tips[Math.floor(((k + 0.5) * tips.length) / n)], sg = SC.segs[i];
      spore(p, sg.x2 + Math.round(Math.sin(t * 3 + i) * 0.6), sg.y2, 2, t, i, HYPH, false);
    }
  }
  const nm = Math.min(SC.motes.length, Math.floor(o[0] / 3 + o[7] * 3));
  for (let i = 0; i < nm; i++) {
    const m = SC.motes[i], y = (((m.y - t * m.v) % gy) + gy) % gy, x = m.x + Math.sin(t + m.p) * 3;
    spore(p, x, y, i % 5 === 0 ? 3 : 2, t, i + 100);
  }
  // pixelfx effects that live in the scene: fireflies, the truffle, bursts, blooms, the fruiting spores
  // the fireflies effect is a 320px tile, so lay as many side by side as the scene needs, centred on the hero
  if (!flies) {
    const n = Math.ceil(w / 320) + (Math.ceil(w / 320) % 2 ? 0 : 1), x0 = w / 2 - ((n - 1) / 2) * 320;
    flies = Array.from({ length: n }, (_, k) => createFx(FLIES, { x: L.scene.x + x0 + k * 320, y: L.scene.y + gy + 2, seed: 2 + k * 7 }));
  }
  for (const f of flies) { f.update(dt); f.draw(scF); }
  p = painterFor(scF); p.place(L.scene.x, L.scene.y);
  if (o[3]) {
    const rx = w * 0.8, rw = w * 0.12, n = Math.min(14, 3 + o[3]), pts = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pts.push([rx + Math.cos(a) * rw, gy + 1 + Math.sin(a) * 3]); }
    pts.map((q, i) => [...q, i]).sort((a, b) => a[1] - b[1]).forEach(([x, y, i]) => toad(p, x, y, 3.5, RINGC, 0, t, i + 40));
  }
  SC.caps.slice(0, Math.min(SC.caps.length, o[2])).forEach((c, i) => toad(p, c.x, gy, c.r, CAP2, 0, t, i + 1));
  drawPets(p, t, dt);
  const sp = sporing();
  if (sp) fruitingChibi(p, Math.round(w / 2), gy, t, sp);
  else toad(p, Math.round(w / 2), gy, heroR(), CAP, ui.squish, t, 0);
  ui.squish = Math.max(0, ui.squish - dt * 3);
  drawFoes(p, t);
  if (truffle) { if (Date.now() - truffle.born > (hasPet("firefly") ? 13e3 * (1.5 + 0.5 * petLv("firefly")) : 13e3)) truffle = null; else truffleChibi(p, truffle.x - L.scene.x, truffle.y - L.scene.y - 12, t); }
  runFx(sceneFx, scF, dt);
}
// ---- pets: little chibi critters that wander the scene. petPos holds where each one is, in scene pixels
const petPos = {};
const PC = mk({ shell: "#b0682a", shellD: "#6a3a14", shellL: "#e8a050", slug: "#d8e0a0", slugD: "#8a9a50", bug: "#2a4a5a", bugL: "#6ab0c0", ball: "#6a4422", fly: "#3a3020", glow: "#fff27a", mole: "#5a4a58", moleL: "#8a7a88", nose: "#ff8fa3", frog: "#5ab040", frogD: "#2e6a22", frogL: "#a8e070", owl: "#8a5a32", owlD: "#5a3a1c", owlL: "#d8b080", eyeY: "#ffd84a", beak: "#f09a2a", fox: "#e8762a", foxD: "#a84a14", white: "#fff4e4", leg: "#3a2414", branch: "#3a2a1a", heart: "#ff6a8a" });
function chibiEyes(p, x, y, t, id, love, gap = 2) {
  const blink = (t * 0.8 + id * 0.53) % 3.3 < 0.12;
  for (const s of [-1, 1]) {
    const ex = x + s * gap - (s < 0 ? 0 : 0);
    if (love > 0) { p.px(ex - 1, y, EYE); p.px(ex, y - 1, EYE); p.px(ex + 1, y, EYE); }
    else if (blink) p.px(ex, y, EYE);
    else { p.rect(ex, y - 1, 1, 2, EYE); }
    p.px(ex + s, y + 1, BLUSH);
  }
}
function heartAt(p, x, y, a) {
  for (const [dx, dy] of [[-1, 0], [1, 0], [-2, 1], [-1, 1], [0, 1], [1, 1], [2, 1], [-1, 2], [0, 2], [1, 2], [0, 3]]) p.px(x + dx, y + dy, PC.heart, a);
  p.px(x - 2, y, PC.heart, a); p.px(x + 2, y, PC.heart, a);
}
function walker(id, w, speed, t, dt) {
  const q = (petPos[id] ??= { x: 20 + Math.random() * (w - 40), d: Math.random() < 0.5 ? -1 : 1, love: 0, wait: 0 });
  q.love = Math.max(0, q.love - dt);
  if (q.wait > 0) q.wait -= dt;
  else { q.x += q.d * speed * dt; if (Math.random() < dt * 0.15) q.wait = 1 + Math.random() * 2; }
  if (q.x < 12) { q.x = 12; q.d = 1; } if (q.x > w - 12) { q.x = w - 12; q.d = -1; }
  return q;
}
// each pet's look, drawn with its feet (or perch) at x,y facing d; o carries pose: up (mole), step, roll, branch
const SPR = {
  owl(p, x, y, d, t, love, o) {
    if (o.branch) { p.rect(x - 12, y + 6, 22, 2, PC.branch); p.rect(x + 6, y + 4, 6, 2, PC.branch); }
    p.ellipse(x, y, 5, 6, PC.owl); p.ellipse(x, y + 2, 3, 3.5, PC.owlL);
    p.px(x - 4, y - 6, PC.owlD); p.px(x + 4, y - 6, PC.owlD); p.px(x - 3, y - 5, PC.owlD); p.px(x + 3, y - 5, PC.owlD);
    const blink = (t * 0.5) % 4 < 0.15 || love > 0;
    for (const s of [-1, 1]) { p.circle(x + s * 2, y - 2, 1.8, blink ? PC.owlD : PC.eyeY); if (!blink) p.px(x + s * 2, y - 2, EYE); }
    p.px(x, y, PC.beak); p.px(x - 2, y + 6, PC.beak); p.px(x + 2, y + 6, PC.beak);
  },
  firefly(p, x, y, d, t) {
    p.glow(x - 3, y + 1, 7, PC.glow, 0.45 + 0.2 * Math.sin(t * 6));
    p.ellipse(x - 3, y + 1, 2, 1.5, PC.glow); p.ellipse(x, y, 2.5, 2, PC.fly);
    if ((t * 12) % 1 < 0.5) { p.px(x - 1, y - 3, WHITE, 0.7); p.px(x + 1, y - 3, WHITE, 0.7); }
    p.px(x + 1, y - 1, WHITE); p.px(x + 2, y + 1, BLUSH);
  },
  mole(p, x, y, d, t, love, o) {
    p.ellipse(x, y + 2, 7, 3, SOIL[0]); p.ellipse(x, y + 1, 5, 1.5, SOIL[1]);
    if (o.up <= 0) return;
    const hy = Math.round(y - 4 * o.up);
    p.circle(x, hy, 4, PC.mole); p.circle(x - 1, hy - 1, 2.5, PC.moleL);
    chibiEyes(p, x, hy - 1, t, 7, love, 2);
    p.circle(x, hy + 2, 1.2, PC.nose);
    p.px(x - 4, hy + 3, PC.nose); p.px(x + 4, hy + 3, PC.nose);
    p.ellipse(x, y + 2, 7, 1.5, SOIL[0]);
  },
  snail(p, x, y, d) {
    p.rect(x - 5, y - 2, 11, 2, PC.slug); p.rect(x - 5, y - 1, 11, 1, PC.slugD);
    const hx = x + d * 5; p.circle(hx, y - 3, 2, PC.slug);
    p.line(hx, y - 4, hx + d, y - 8, PC.slugD); p.line(hx + d * 2, y - 4, hx + d * 3, y - 8, PC.slugD);
    p.px(hx + d, y - 8, EYE); p.px(hx + d * 3, y - 8, EYE); p.px(hx + d * 2, y - 2, BLUSH);
    const sx = x - d * 1; p.circle(sx, y - 5, 4, PC.shellD); p.circle(sx, y - 5, 3.2, PC.shell); p.ring(sx, y - 5, 1.6, 0.8, PC.shellD); p.px(sx - 1, y - 7, PC.shellL);
  },
  beetle(p, x, y, d, t, love, o) {
    const roll = o.roll || 0;
    p.circle(x + d * 8, y - 3, 3, PC.ball); p.px(x + d * 8 + roll, y - 5, PC.shellD);
    for (const lx of [-3, 0, 3]) p.px(x + lx + (roll && lx === 0 ? 1 : 0), y, PC.leg);
    p.ellipse(x, y - 3, 4.5, 3, PC.bug); p.px(x - d * 1, y - 5, PC.bugL); p.px(x - d * 2, y - 4, PC.bugL); p.rect(x, y - 5, 1, 4, hex("#1a2a34"));
    p.circle(x + d * 4, y - 3, 2, hex("#1a1a20"));
    p.px(x + d * 4 + d, y - 4, WHITE); p.px(x + d * 4, y - 2, BLUSH);
  },
  frog(p, x, y, d, t, love) {
    p.ellipse(x, y - 3, 5, 3.5, PC.frog); p.ellipse(x, y - 2, 3, 1.8, PC.frogL);
    for (const s of [-1, 1]) { p.circle(x + s * 2.5, y - 6, 1.8, PC.frog); if (love > 0) { p.px(x + s * 2.5 - 1, y - 6, EYE); p.px(x + s * 2.5 + 1, y - 6, EYE); p.px(x + s * 2.5, y - 7, EYE); } else p.rect(x + s * 2.5, y - 7, 1, 2, EYE); p.px(x + s * 4, y - 3, BLUSH); }
    p.rect(x - 1, y - 3, 3, 1, PC.frogD);
    p.rect(x - 5, y, 3, 1, PC.frogD); p.rect(x + 3, y, 3, 1, PC.frogD);
  },
  fox(p, x, y, d, t, love, o) {
    const step = o.step || 0;
    p.ellipse(x - d * 8, y - 5, 4, 2.5, PC.fox); p.px(x - d * 11, y - 6, PC.white); p.px(x - d * 11, y - 5, PC.white);
    p.ellipse(x, y - 4, 6, 3.5, PC.fox); p.ellipse(x + d, y - 3, 3, 1.5, PC.white);
    for (const lx of [-4, -2, 2, 4]) p.rect(x + lx, y - 1, 1, (lx + (step ? 1 : 0)) % 2 ? 1 : 2, PC.leg);
    const hx = x + d * 6, hy = y - 7;
    p.circle(hx, hy, 3.5, PC.fox); p.ellipse(hx + d * 2, hy + 1.5, 2, 1.3, PC.white);
    for (const s of [-1, 1]) { p.px(hx + s * 2, hy - 4, PC.fox); p.px(hx + s * 2, hy - 5, PC.foxD); p.px(hx + s * 3, hy - 4, PC.foxD); }
    chibiEyes(p, hx, hy - 1, t, 9, love, 1.5);
    p.px(hx + d * 4, hy + 1, EYE);
  },
};
// where each pet's middle sits relative to its anchor, for portraits: [dx, dy]
const SPR_MID = { owl: [0, 0], firefly: [1, 0], mole: [0, -2], snail: [0, -4], beetle: [-3, -3], frog: [0, -4], fox: [-1, -5] };
function petPortrait(p, id, cx, cy, t, love = 0) { const [dx, dy] = SPR_MID[id]; SPR[id](p, cx - dx, cy - dy, 1, t, love, { up: 1, roll: Math.floor(t * 3) % 2, step: Math.floor(t * 3) % 2 }); }
function drawPets(p, t, dt) {
  const { w, gy, h } = SC, moving = (q) => q.wait <= 0;
  const heart = (q, x, y) => { if (q.love > 0) heartAt(p, x, y - (1.6 - q.love) * 6, Math.min(1, q.love)); };
  if (hasPet("owl")) {
    const q = (petPos.owl ??= { love: 0 }); q.love = Math.max(0, q.love - dt);
    const x = Math.round(w * 0.1) + 6, y = Math.round(gy * 0.55); q.x = x; q.y = y + 6;
    SPR.owl(p, x, y, 1, t, q.love, { branch: 1 }); heart(q, x, y - 12);
  }
  if (hasPet("firefly")) {
    const q = (petPos.firefly ??= { love: 0 }); q.love = Math.max(0, q.love - dt);
    const x = Math.round(w * 0.5 + Math.sin(t * 0.4) * w * 0.35), y = Math.round(gy * 0.35 + Math.sin(t * 1.3) * 8); q.x = x; q.y = y + 3;
    SPR.firefly(p, x, y, 1, t, q.love); heart(q, x, y - 8);
  }
  if (hasPet("mole")) {
    const q = (petPos.mole ??= { x: w * 0.3, love: 0, k: -1 }); q.love = Math.max(0, q.love - dt);
    const k = Math.floor(t / 7); if (k !== q.k) { q.k = k; q.x = 16 + rand(k, 9) * (w - 32); }
    const ph = (t % 7) / 7, up = q.love > 0 ? 1 : Math.max(0, Math.min(1, Math.min(ph * 6, (1 - ph) * 6) - 1.5));
    const x = Math.round(q.x), y = Math.min(h - 8, gy + 22); q.y = y;
    SPR.mole(p, x, y, 1, t, q.love, { up }); if (up > 0) heart(q, x, Math.round(y - 4 * up) - 10);
  }
  if (hasPet("snail")) { const q = walker("snail", w, 2.5, t, dt), x = Math.round(q.x); q.y = gy; SPR.snail(p, x, gy, q.d, t, q.love); heart(q, x, gy - 14); }
  if (hasPet("beetle")) { const q = walker("beetle", w, 7, t, dt), x = Math.round(q.x); q.y = gy; SPR.beetle(p, x, gy, q.d, t, q.love, { roll: moving(q) ? Math.floor(t * 8) % 2 : 0 }); heart(q, x, gy - 11); }
  if (hasPet("frog")) {
    const q = walker("frog", w, 0, t, dt);
    if (!q.hop && Math.random() < dt * 0.4) q.hop = { from: q.x, to: Math.max(14, Math.min(w - 14, q.x + (Math.random() < 0.5 ? -1 : 1) * (12 + Math.random() * 20))), k: 0 };
    let lift = 0;
    if (q.hop) { q.hop.k += dt * 2.2; const k = Math.min(1, q.hop.k); q.x = q.hop.from + (q.hop.to - q.hop.from) * k; q.d = q.hop.to > q.hop.from ? 1 : -1; lift = Math.sin(k * Math.PI) * 7; if (k >= 1) q.hop = null; }
    const x = Math.round(q.x), y = Math.round(gy - lift); q.y = gy;
    SPR.frog(p, x, y, q.d, t, q.love); heart(q, x, y - 14);
  }
  if (hasPet("fox")) {
    const q = walker("fox", w, 10, t, dt);
    if (truffle) { const tx = truffle.x - L.scene.x; q.wait = 0; q.d = tx > q.x ? 1 : -1; q.x += q.d * 40 * dt; if (Math.abs(tx - q.x) < 2) q.x = tx; }
    const x = Math.round(q.x); q.y = gy;
    SPR.fox(p, x, gy, q.d, t, q.love, { step: moving(q) ? Math.floor(t * 8) % 2 : 0 }); heart(q, x, gy - 16);
  }
}
// ---- pests and bosses: grumpy chibis. s scales the boss versions up
const FC = mk({ mite: "#c43a2a", miteD: "#7a1a14", slug: "#8a7a9a", slugD: "#5a4a6a", spring: "#d8c08a", springD: "#8a7040", gnat: "#3a3440", wing: "#d8e8f0", ant: "#2a1a1a", antL: "#6a3a2a", mould: "#9aa898", mouldD: "#5a6a58", mouldL: "#d0dcc8", cord: "#e8842a", cordD: "#9a4a14", rot: "#3a1a4a", rotL: "#6a3a7a", rotEye: "#c8ff4a", crown: "#ffd84a" });
function angry(p, x, y, gap, s, c = EYE) {
  const e = Math.max(1, Math.round(s * 0.7));
  for (const k of [-1, 1]) { const ex = Math.round(x + k * gap); p.rect(ex - (e > 1 ? 1 : 0), y, e, e + (s > 1.5 ? 1 : 0), c); p.px(ex - k * e, y - 1 - (s > 1.5 ? 1 : 0), c); }
}
function drawFoe(p, f, t) {
  const s = f.boss ? 2.6 : 1, d = f.dir, x = Math.round(f.x), fl = f.flash > 0;
  const y = Math.round(f.y + (f.fly ? Math.sin(t * 6 + f.id) * 2 : 0) - (f.type === "springtail" ? Math.abs(Math.sin(t * 5 + f.id)) * 5 : 0));
  const C = (c) => (fl ? WHITE : c);
  if (!f.fly) p.ellipse(x, f.y + 1, 5 * s, 1.2 * s, hex("#0a0604"), 0.5);
  const ty = f.type;
  if (ty === "mite") {
    for (const k of [-3, -1, 1, 3]) p.px(x + k * s, y, C(FC.miteD));
    p.ellipse(x, y - 3 * s, 4 * s, 3 * s, C(FC.mite)); p.px(x - d * 2 * s, y - 5 * s, C(WHITE));
    angry(p, x + d * s, y - 3 * s, 1.5 * s, s);
  } else if (ty === "slugling" || ty === "slug") {
    p.ellipse(x, y - 2 * s, 6 * s, 2.6 * s, C(FC.slug)); p.ellipse(x - d * s, y - 1 * s, 5 * s, 1.2 * s, C(FC.slugD));
    const hx = x + d * 5 * s;
    p.line(hx, y - 3 * s, hx + d * s, y - 8 * s, C(FC.slugD)); p.line(hx - d * 2 * s, y - 3 * s, hx - d * s, y - 8 * s, C(FC.slugD));
    p.circle(hx + d * s, y - 8 * s, Math.max(1, 0.8 * s), C(EYE)); p.circle(hx - d * s, y - 8 * s, Math.max(1, 0.8 * s), C(EYE));
    p.rect(x - 3 * s, y - 3 * s, 2 * s, 1, C(BLUSH));
    if (ty === "slug") for (let k = 0; k < 4; k++) p.px(x - 8 * s + ((t * 6 + k * 7) % (12 * s)), y + 1, hex("#b8c8e0"), 0.6);
  } else if (ty === "springtail") {
    p.ellipse(x, y - 3 * s, 4.5 * s, 2.2 * s, C(FC.spring)); p.line(x - d * 4 * s, y - 2 * s, x - d * 7 * s, y, C(FC.springD));
    p.line(x + d * 4 * s, y - 4 * s, x + d * 7 * s, y - 8 * s, C(FC.springD));
    angry(p, x + d * 2 * s, y - 4 * s, 1.2 * s, s);
  } else if (ty === "gnat") {
    if ((t * 14 + f.id) % 1 < 0.5) { p.ellipse(x - 2 * s, y - 5 * s, 2 * s, 1.2 * s, C(FC.wing), 0.8); p.ellipse(x + 2 * s, y - 5 * s, 2 * s, 1.2 * s, C(FC.wing), 0.8); }
    p.ellipse(x, y - 3 * s, 3 * s, 2.2 * s, C(FC.gnat)); p.px(x + d * 3 * s, y - 2 * s, C(FC.gnat));
    angry(p, x + d * s, y - 3 * s, 1.2 * s, s, hex("#ff5a4a"));
  } else if (ty === "ant" || ty === "ants") {
    const k = ty === "ants" ? s : 1, step = Math.floor(t * 10 + f.id) % 2;
    for (const lx of [-3, 0, 3]) p.px(x + lx * k + step, y, C(FC.ant));
    p.circle(x - d * 4 * k, y - 3 * k, 2.6 * k, C(FC.ant)); p.circle(x, y - 3 * k, 1.8 * k, C(FC.antL)); p.circle(x + d * 3.5 * k, y - 4 * k, 2.4 * k, C(FC.ant));
    p.line(x + d * 4 * k, y - 6 * k, x + d * 6 * k, y - 9 * k, C(FC.ant));
    angry(p, x + d * 4 * k, y - 5 * k, 1 * k, k, hex("#ff5a4a"));
    if (ty === "ants") { p.rect(x - d * 4 * k - 3 * k, y - 8 * k, 6 * k, 2, C(FC.crown)); }
  } else if (ty === "mould" || ty === "queen") {
    const r = 4 * s;
    p.circle(x, y - r, r, C(FC.mould)); p.circle(x - r * 0.3, y - r * 1.2, r * 0.5, C(FC.mouldL));
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2 + t; p.px(x + Math.cos(a) * (r + 1), y - r + Math.sin(a) * (r + 1), C(FC.mouldD)); }
    angry(p, x, y - r, r * 0.4, s);
    if (ty === "queen") for (const k of [-1, 0, 1]) p.rect(x + k * 4 - 1, y - r * 2 - 4 - (k ? 0 : 2), 3, 4 + (k ? 0 : 2), C(FC.crown));
  } else if (ty === "cordy") {
    p.rect(x - s, y - 8 * s, 2 * s, 8 * s, C(FC.cordD));
    p.ellipse(x, y - 10 * s, 3.5 * s, 4.5 * s, C(FC.cord)); p.px(x - s, y - 13 * s, C(hex("#ffc08a")));
    angry(p, x, y - 10 * s, 1.4 * s, s);
    for (const k of [-1, 1]) p.line(x, y - 4 * s, x + k * 5 * s, y - 6 * s + Math.sin(t * 3 + k) * 2, C(FC.cordD));
  } else if (ty === "rot") {
    const r = 5 * s;
    p.circle(x, y - r, r, C(FC.rot)); p.circle(x + r * 0.3, y - r * 1.3, r * 0.45, C(FC.rotL));
    for (let k = 0; k < 4; k++) { const dx = (k - 1.5) * r * 0.5, dl = 2 + ((t * 2 + k * 0.7) % 1) * 5; p.rect(x + dx, y - 2, 1, dl, C(FC.rot)); }
    p.glow(x, y - r, r * 1.4, FC.rotEye, 0.12);
    angry(p, x, y - r, r * 0.4, s, FC.rotEye);
  }
  if (!f.boss && f.hp < f.max) { const bw = 12; p.rect(x - bw / 2, y - 14, bw, 2, hex("#3a1a14")); p.rect(x - bw / 2, y - 14, Math.max(1, Math.round(bw * f.hp / f.max)), 2, hex("#ff6a4a")); }
}
function drawFoes(p, t) {
  if (!fight) return;
  for (const f of fight.foes) drawFoe(p, f, t);
  if (fight.stun > 0) for (const f of fight.foes) if (f.hp > 0) sparkle(p, f.x + Math.sin(t * 8) * 4, f.y - (f.boss ? 30 : 14), 2, WHITE, GOLD[4] ? hex(GOLD[4]) : WHITE, 0.8);
}
function petAt(x, y) {
  for (const pt of PETS) { const q = petPos[pt.id]; if (hasPet(pt.id) && q && q.x != null && Math.hypot(x - L.scene.x - q.x, y - L.scene.y - (q.y - 4)) < 9) return pt; }
  return null;
}
function runFx(list, frame, dt) {
  for (let i = list.length - 1; i >= 0; i--) {
    const f = list[i];
    f.fx.update(dt);
    if (f.fx.done()) { list.splice(i, 1); continue; }
    f.fx.draw(frame);
  }
}
// what each game event looks like
const fx = {
  absorb(x, y, v) {
    sfx.absorb(Date.now() < S.fxClick);
    const sx = x ?? L.scene.x + SC.w / 2 + (Math.random() - 0.5) * 30, sy = y ?? L.scene.y + SC.gy - heroR() - 6;
    ui.squish = 1;
    if (sceneFx.filter((f) => f.mod === BURST).length < 5) sceneFx.push({ mod: BURST, fx: createFx(BURST, { x: sx, y: sy + 14, palette: GL, seed: (Math.random() * 1e6) | 0 }) });
    const nums = ovFx.filter((f) => f.mod === NUM);
    if (nums.length > 6) nums[0].fx.stop();
    ovFx.push({ mod: NUM, fx: createFx(NUM, { x: sx - 8, y: sy, text: "+" + fmt(v), palette: GL, seed: (Math.random() * 1e6) | 0 }) });
  },
  bought(i, first) {
    sfx.buy(i, first);
    const x0 = L.scene.x, y0 = L.scene.y + SC.gy;
    if (first) { sceneFx.push({ mod: BLOOM, fx: createFx(BLOOM, { x: x0 + SC.w * (0.25 + Math.random() * 0.5), y: y0 + 1 }) }); return; }
    if (sceneFx.filter((f) => f.mod === BURST).length > 4) return;
    const c = i === 2 && SC.caps[S.owned[2] - 1];
    const x = c ? x0 + c.x : x0 + 10 + Math.random() * (SC.w - 20), y = c ? y0 : y0 + 10 + Math.random() * (SC.h - SC.gy - 20);
    sceneFx.push({ mod: BURST, fx: createFx(BURST, { x, y: y + 6, palette: GL, seed: (Math.random() * 1e6) | 0 }) });
  },
  milestone(i) {
    sfx.milestone(i);
    ovFx.push({ mod: CRIT, fx: createFx(CRIT, { x: L.scene.x + SC.w / 2, y: L.scene.y + Math.max(30, SC.gy - 20), text: "x" + msMul() + "!", label: T[i].name.toUpperCase(), palette: GL }) });
  },
  truffle(tr, labelText, text) {
    sfx.truffle();
    sceneFx.push({ mod: BURST, fx: createFx(BURST, { x: tr.x, y: tr.y, palette: GOLD }) });
    ovFx.push({ mod: CRIT, fx: createFx(CRIT, { x: tr.x, y: tr.y - 24, text, label: labelText, palette: GOLD }) });
  },
  tool(t) {
    sfx.tool(TOOLS.indexOf(t));
    const x = L.scene.x + SC.w / 2, y = L.scene.y + SC.gy;
    if (t.id === "can") sceneFx.push({ mod: BLOOM, fx: createFx(BLOOM, { x, y: y + 1 }) });
    if (t.id === "bellows") sceneFx.push({ mod: BURST, fx: createFx(BURST, { x, y: y - 10, palette: GL }) });
    ovFx.push({ mod: CRIT, fx: createFx(CRIT, { x, y: L.scene.y + Math.max(30, SC.gy - 20), text: t.key, label: t.name.toUpperCase(), palette: t.id === "lantern" ? GOLD : GL }) });
  },
  challenge(c) {
    sfx.perk(); setTimeout(() => sfx.achievement(), 300);
    sceneFx.push({ mod: BLOOM, fx: createFx(BLOOM, { x: L.scene.x + SC.w / 2, y: L.scene.y + SC.gy + 1 }) });
    ovFx.push({ mod: CRIT, fx: createFx(CRIT, { x: L.scene.x + SC.w / 2, y: L.scene.y + Math.max(30, SC.gy - 20), text: "WON!", label: c.name.toUpperCase(), palette: GOLD }) });
  },
  pet(pt, isNew) {
    sfx.pet(PETS.indexOf(pt));
    if (!isNew) S.petted++;
    const q = petPos[pt.id];
    if (q) { q.love = 1.6; if (isNew) sceneFx.push({ mod: BLOOM, fx: createFx(BLOOM, { x: L.scene.x + q.x, y: L.scene.y + q.y + 1 }) }); }
  },
  dig(v) { sceneFx.push({ mod: BURST, fx: createFx(BURST, { x: L.scene.x + SC.w / 2, y: L.scene.y + SC.gy + 20, palette: GOLD }) }); ovFx.push({ mod: NUM, fx: createFx(NUM, { x: L.scene.x + SC.w / 2 - 10, y: L.scene.y + SC.gy + 6, text: "+" + fmt(v), palette: GOLD }) }); },
  fruit() { sfx.fruit(); sceneFx.push({ mod: SPOREFX, fx: createFx(SPOREFX, { x: L.scene.x + SC.w / 2, y: L.scene.y + SC.gy + 1, palette: GL, toadstool: false }) }); },
};

/* ---------- header, bar, tabs ---------- */
function drawHead() {
  const { w, h } = L.head;
  P.rect(0, 0, w, h, C.head); P.rect(0, h - 1, w, 1, hex("#1f3328"));
  const k = w >= 260 ? 2 : 1;
  txt("MYCELIUM", 6, k === 2 ? 6 : 10, (gx, gy) => (gy < 2 ? GLc[6] : gy < 5 ? GLc[5] : GLc[4]), { font: "big", scale: k, shadow: GLc[1] });
  let bx = 6 + tw("MYCELIUM", "big", k) + 8;
  // settings (sound, save export and import) behind a gear
  const gh = hit(bx - 2, 5, 16, 16, openSettings), gc = ui.tab === "set" && (L.wide || ui.drawer) ? C.glow : gh ? C.ink : C.dim;
  gearIcon(P, bx + 6, 13, gc);
  bx += 18;
  if (bonusOn()) {
    const bh = hit(bx - 2, 5, 16, 16, openBonus), bc = ui.tab === "bonus" && (L.wide || ui.drawer) ? C.glow : bh ? C.ink : hex(GOLD[4]);
    giftIcon(P, bx + 6, 13, bc);
    if (bonusReady()) P.rect(bx + 11, 6, 3, 3, C.cap);
    bx += 18;
  }
  // how many times you have fruited: it is what unlocks the tabs
  const fh = hit(bx + 1, 6, tw(S.fruits) + 14, 14, () => pickTab("fruit"));
  tabIcon(P, "fruit", bx + 6, 13, fh ? C.ink : hex(GOLD[4]));
  txt(S.fruits, bx + 12, 10, hex(GOLD[5]));
  if (Date.now() < (S.surge || 0)) txt("X2 " + clock((S.surge - Date.now()) / 1000), bx + 18 + tw(S.fruits), 10, C.glow);
  txt(fmt(S.n), w - 6, 3, C.ink, { font: "big", scale: 2, align: "right", shadow: hex("#1f3328") });
  txt(fmt(nps()) + " A SECOND", w - 6, 19, C.dim, { align: "right" });
}
function drawBar() {
  const r = L.abs, hv = plate(r.x, r.y, r.w, r.h, "bar", () => {});
  txt("ABSORB", r.x + 6, r.y + 6, hv ? C.ink : hex("#d8c8b0"));
  txt("+" + fmt(clickVal()), r.x + r.w - 6, r.y + 6, C.glow, { align: "right" });
  const now = Date.now(), b = [];
  if (now < S.fxProd) b.push(`FEAST x7 ${Math.ceil((S.fxProd - now) / 1000)}S`);
  if (now < S.fxClick) b.push(`FRENZY x30 ${Math.ceil((S.fxClick - now) / 1000)}S`);
  if (now < S.fxCan) b.push(`WATERED x4 ${Math.ceil((S.fxCan - now) / 1000)}S`);
  if (now < S.fxBel) b.push(`BELLOWS ${Math.ceil((S.fxBel - now) / 1000)}S`);
  if (b.length) txt(b.join("  "), r.x + r.w / 2, r.y + 6, C.gold, { align: "center" });
}
const LOCK = { ups: 1, tree: 1, wilds: 3, pets: 5 };
const tabOpen = (id) => !LOCK[id] || S.fruits >= LOCK[id] || (id === "ups" && Object.keys(S.tools).length > 0) || (id === "tree" && Object.keys(S.perks).length > 0) || (id === "pets" && Object.keys(S.pets).length > 0) || (id === "wilds" && W().chitinEver > 0);
// a locked tab shows nothing of what is inside, only how many fruitings it takes
function drawLocked(x, y, w) {
  const need = LOCK[ui.tab];
  txt("???", x + 2, y + 2, C.dim, { font: "big" }); y += 16;
  plate(x, y, w, 26, "off");
  lockIcon(P, x + 14, y + 13, C.dim);
  txt(`FRUIT ${need} TIME${need > 1 ? "S" : ""} TO UNLOCK`, x + 28, y + 10, C.dim);
  y += 30;
  txt(`FRUITED ${S.fruits} OF ${need}`, x + 2, y, C.glow);
  P.rect(x + 2, y + 8, w - 4, 3, C.track); P.rect(x + 2, y + 8, Math.round((w - 4) * Math.min(1, S.fruits / need)), 3, GLc[4]);
  return y + 16;
}
function gearIcon(p, cx, cy, c) {
  p.circle(cx, cy, 3.2, c); p.circle(cx, cy, 1.2, C.head);
  for (const [dx, dy] of [[0, -5], [0, 4], [-5, 0], [4, 0], [-4, -4], [3, -4], [-4, 3], [3, 3]]) p.rect(cx + dx, cy + dy, 2, 2, c);
}
function giftIcon(p, cx, cy, c) {
  p.rect(cx - 4, cy - 1, 9, 6, c); p.rect(cx - 5, cy - 3, 11, 3, c); p.rect(cx, cy - 3, 1, 8, C.head);
  p.rect(cx - 3, cy - 6, 2, 2, c); p.rect(cx + 2, cy - 6, 2, 2, c); p.px(cx - 1, cy - 4, c); p.px(cx + 1, cy - 4, c);
}
function openBonus() { if (ui.tab === "bonus" && !L.wide && ui.drawer) { setDrawer(0); return; } ui.tab = "bonus"; if (!L.wide && !ui.drawer) setDrawer(1); }
function openSettings() { if (ui.tab === "set" && !L.wide && ui.drawer) { setDrawer(0); return; } ui.tab = "set"; if (!L.wide && !ui.drawer) setDrawer(1); }
function lockIcon(p, cx, cy, c) { p.rect(cx - 3, cy - 1, 7, 6, c); p.rect(cx - 2, cy - 4, 1, 3, c); p.rect(cx + 2, cy - 4, 1, 3, c); p.rect(cx - 1, cy - 5, 3, 1, c); p.px(cx, cy + 1, C.head); p.px(cx, cy + 2, C.head); }
const TABS = [["grow", "GROW"], ["ups", "UPGRADES"], ["tree", "TREE"], ["wilds", "WILDS"], ["pets", "PETS"], ["fruit", "FRUIT"], ["rec", "RECORD"]];
const SHORT = { ups: "UPS", rec: "REC", fruit: "FRT" };
const avail = () => UP.filter((u) => !S.ups[u.id] && u.req()).sort((a, b) => a.cost - b.cost);
// tiny pixel icons for the tabs
function tabIcon(p, id, cx, cy, c) {
  if (id === "grow") { p.line(cx, cy + 4, cx, cy - 1, c); p.ellipse(cx - 2, cy - 1, 2, 1.2, c); p.ellipse(cx + 2, cy - 3, 2, 1.2, c); p.rect(cx - 3, cy + 4, 7, 1, c); }
  else if (id === "ups") { for (let k = 0; k < 4; k++) p.rect(cx - k, cy - 3 + k, 1 + 2 * k, 1, c); p.rect(cx - 1, cy + 1, 3, 4, c); }
  else if (id === "tree") { p.circle(cx, cy - 3, 1.6, c); p.circle(cx - 3, cy + 3, 1.6, c); p.circle(cx + 3, cy + 3, 1.6, c); p.line(cx, cy - 2, cx - 3, cy + 2, c); p.line(cx, cy - 2, cx + 3, cy + 2, c); }
  else if (id === "wilds") { p.line(cx - 3, cy + 4, cx + 3, cy - 3, c); p.rect(cx + 2, cy - 4, 2, 2, c); p.line(cx - 4, cy + 1, cx - 1, cy + 4, c); p.px(cx - 4, cy + 5, c); }
  else if (id === "pets") { p.ellipse(cx, cy + 2, 2.5, 2, c); for (const [dx, dy] of [[-4, -1], [-2, -4], [1, -4], [3, -1]]) p.rect(cx + dx, cy + dy, 2, 2, c); }
  else if (id === "fruit") { p.ellipse(cx, cy - 1, 4, 2.6, c); p.rect(cx - 1, cy + 1, 3, 4, c); p.px(cx - 2, cy - 2, C.head); p.px(cx + 1, cy - 3, C.head); }
  else { p.rect(cx - 3, cy - 4, 7, 9, c); p.rect(cx - 2, cy - 2, 5, 1, C.head); p.rect(cx - 2, cy, 5, 1, C.head); p.rect(cx - 2, cy + 2, 3, 1, C.head); }
}
const tabBadge = (id) => !tabOpen(id) ? 0 : id === "ups" ? avail().filter((u) => u.cost <= S.n).length + TOOLS.filter((t) => !S.tools[t.id] && toolCost(t) <= S.n).length : id === "tree" ? PK.filter((p) => canTake(p) && S.spores >= p.cost).length : id === "wilds" ? GEAR.filter((g) => gearLv(g.id) < GEAR_MAX && W().chitin >= gearCost(g)).length : id === "pets" ? PETS.filter((q) => S.fruits >= q.fruits && petLv(q.id) < PET_MAX && S.dew >= petCost(q)).length : 0;
function pickTab(id) {
  if (L.wide) { ui.tab = id; return; }
  if (ui.tab === id && ui.drawer) setDrawer(0);
  else { ui.tab = id; if (!ui.drawer) setDrawer(1); }
}
function drawTabs() {
  if (!L.wide) return drawIconBar();
  const r = L.tabs, tw0 = Math.floor(r.w / TABS.length);
  P.rect(r.x, r.y, r.w, r.h, C.head);
  TABS.forEach(([id, name], i) => {
    const x = r.x + i * tw0, w = i === TABS.length - 1 ? r.w - i * tw0 : tw0, sel = ui.tab === id;
    const hv = hit(x, r.y, w, r.h, () => pickTab(id));
    if (sel) panel(P, x + 1, r.y + 1, w - 2, r.h, PAN.card, { r: 2 });
    const n = tabBadge(id), col = sel ? C.glow : hv ? C.ink : C.dim;
    let label = tabOpen(id) ? name : "???";
    const roomL = w - 16 - (n ? tw(n) + 5 : 0);
    if (tw(label) > roomL) label = SHORT[id] || name.slice(0, 3);
    const showL = tw(label) <= roomL, lw = 9 + (showL ? tw(label) + 3 : 0) + (n ? tw(n) + 5 : 0), lx = x + Math.round((w - lw) / 2);
    if (tabOpen(id)) tabIcon(P, id, lx + 4, r.y + 8, col); else lockIcon(P, lx + 4, r.y + 8, hex("#4a5a50"));
    if (showL) txt(label, lx + 12, r.y + 7, col);
    if (n) { const bx = lx + lw - tw(n) - 3; P.rect(bx, r.y + 5, tw(n) + 3, 9, C.cap); txt(n, bx + 2, r.y + 7, WHITE); }
  });
  P.rect(r.x, r.y + r.h - 1, r.w, 1, hex("#2f4a38"));
}

// phones: a bar of tab icons along the bottom, and the drawer's grab handle above the shop
function drawIconBar() {
  const r = L.tabs, tw0 = Math.floor(r.w / TABS.length);
  panel(P, r.x - 2, r.y, r.w + 4, r.h + 3, PAN.bar, { r: 0 });
  TABS.forEach(([id, name], i) => {
    const x = r.x + i * tw0, w = i === TABS.length - 1 ? r.w - i * tw0 : tw0, sel = ui.tab === id && ui.drawer > 0;
    const hv = hit(x, r.y, w, r.h, () => pickTab(id));
    if (sel) panel(P, x + 2, r.y + 2, w - 4, r.h - 3, PAN.card, { r: 2 });
    const col = sel ? C.glow : hv ? C.ink : hex("#b8a890"), cx = x + Math.round(w / 2);
    if (tabOpen(id)) tabIcon(P, id, cx, r.y + 7, col); else lockIcon(P, cx, r.y + 7, hex("#5e6e58"));
    const lbl = !tabOpen(id) ? "???" : tw(name) <= w - 4 ? name : SHORT[id] || name.slice(0, 3);
    txt(lbl, cx, r.y + 14, col, { align: "center" });
    const n = tabBadge(id);
    if (n) { P.rect(cx + 5, r.y + 2, tw(n) + 3, 8, C.cap); txt(n, cx + 7, r.y + 3, WHITE); }
  });
  const hd = L.handle;
  P.rect(hd.x, hd.y, hd.w, hd.h, C.head); P.rect(hd.x, hd.y, hd.w, 1, hex("#2f4a38"));
  const hv = hit(hd.x, hd.y, hd.w, hd.h, () => setDrawer(ui.drawer ? 0 : 1));
  P.rect(Math.round(hd.w / 2) - 12, hd.y + 3, 24, 3, hv ? C.glow : hex("#3f6a48"));
  if (!ui.drawer) txt((ui.tab === "set" ? "SETTINGS" : ui.tab === "bonus" ? "BONUSES" : tabOpen(ui.tab) ? TABS.find((t) => t[0] === ui.tab)[1] : "???"), hd.w - 6, hd.y + 2, C.dim, { align: "right" });
}

/* ---------- the tabs ---------- */
// a chibi for each tier of growth, drawn beside its row (cx is its middle, yb the ground under it)
function tierIcon(p, i, cx, yb, t) {
  if (i === 0) return spore(p, cx, yb - 11, 5, t, 60);
  if (i === 1) {
    const pts = []; for (let k = 0; k <= 10; k++) { const u = k / 10; pts.push([cx - 7 + u * 10, yb - 1 - u * 13 + Math.sin(u * 7 + t * 2) * 1.5]); }
    p.polyline(pts, GLc[5]); return spore(p, cx + 4, yb - 16, 3, t, 61, HYPH, false);
  }
  if (i === 2) return toad(p, cx, yb, 6, CAP2, 0, t, 62);
  if (i === 3) { toad(p, cx - 5, yb - 2, 3.5, RINGC, 0, t, 63); toad(p, cx + 5, yb - 2, 3.5, RINGC, 0, t, 64); return toad(p, cx, yb, 4, RINGC, 0, t, 65); }
  if (i === 4) { for (const dx of [-5, 0, 5]) p.line(cx + dx * 0.3, yb - 3, cx + dx, yb + 1, ROOTC[2]); return toad(p, cx, yb - 3, 5, ROOTC, 0, t, 66); }
  if (i === 5) { p.rect(cx + 4, yb - 20, 2, 20, hex("#3a2a1a")); p.ellipse(cx + 5, yb - 20, 6, 5, hex("#1f4a2a")); p.ellipse(cx + 3, yb - 22, 3, 2, hex("#2f6a3a")); return toad(p, cx - 3, yb, 5, MOSS, 0, t, 67); }
  if (i === 6) {
    p.shade(cx - 10, yb - 14, cx + 10, yb, (px, py) => { const dx = (px - cx) / 9.5, dy = (yb - py) / 12, d = dx * dx + dy * dy; if (dy < 0 || d > 1) return; return d > 0.8 ? MAT[1] : dx < -0.3 && dy > 0.4 ? MAT[4] : dx > 0.5 ? MAT[2] : MAT[3]; });
    return sleepy(p, cx, yb - 7, t, 0.5, MAT[0]);
  }
  p.glow(cx, yb - 8, 12, GOLDR[4], 0.3);
  toad(p, cx, yb, 6.5, GOLDR, 0, t, 68);
  const k = (t * 0.9) % 1;
  if (k < 0.35) sparkle(p, cx + 6, yb - 16, 3 * Math.sin((k / 0.35) * Math.PI), WHITE, GOLDR[5], 0.6);
}
function drawGrow(x, y, w) {
  txt("BUY", x + 2, y + 4, C.dim);
  let bx = x + 18;
  [[1, "1"], [10, "10"], [100, "100"], [0, "MAX"]].forEach(([m, l]) => {
    const bw = tw(l) + 10;
    button(bx, y, bw, 13, l, S.mode === m ? "go" : "card", () => { S.mode = m; });
    bx += bw + 3;
  });
  if (S.perks.auto) button(x + w - 44, y, 44, 13, S.auto ? "AUTO ON" : "AUTO OFF", S.auto ? "go" : "card", () => { S.auto = !S.auto; });
  y += 17;
  const g = globalMul(), vis = visibleTiers();
  for (const t of vis) {
    const k = amount(t.i), c = costOf(t.i, k), o = S.owned[t.i], per = t.prod * tierMul(t.i) * g;
    const bw = Math.min(62, Math.max(48, tw(fmt(c), "big") + 12)), rh = 36, tx = x + 28, room = w - bw - 38;
    if (tierLocked(t.i)) {
      plate(x, y, w, rh - 2, "off"); P.rect(x + 3, y + 3, 22, 28, hex("#111a15")); lockIcon(P, x + 14, y + 17, hex("#4a5a50"));
      txt("???", tx, y + 4, C.dim, { font: "big" });
      txt(cut(S.fruits < tierFruits(t.i) ? `FRUIT ${tierFruits(t.i)} TIME${tierFruits(t.i) > 1 ? "S" : ""} TO UNLOCK` : tabOpen("wilds") ? `BEAT THE ${tierBoss(t.i).name.toUpperCase()} TO UNLOCK` : "KEEP FRUITING", room + bw), tx, y + 16, C.warn);
      y += rh; continue;
    }
    plate(x, y, w, rh - 2, "card");
    P.rect(x + 3, y + 3, 22, 28, hex("#132019"));
    tierIcon(P, t.i, x + 14, y + 28, performance.now() / 1000);
    txt(cut(t.name, room - tw(o, "big") - 6, "big"), tx, y + 4, C.ink, { font: "big" });
    txt(o, tx + Math.min(tw(t.name, "big"), room - tw(o, "big") - 6) + 5, y + 4, C.glow, { font: "big" });
    txt(cut(t.desc, room), tx, y + 14, C.dim);
    const next = MS.find((m) => m > o), prev = [0, ...MS].filter((m) => m <= o).pop(), bwid = room;
    const ms = next ? `x${msMul()} AT ${next}` : "MAXED", line = o ? `${fmt(per)} EACH, ${fmt(per * o)}/S` : `${fmt(per)}/S EACH`;
    const fits = tw(line) + tw(ms) + 8 <= room;
    txt(cut(line, room), tx, y + 21, C.glow);
    if (fits) txt(ms, tx + room, y + 21, C.dim, { align: "right" });
    P.rect(tx, y + 28, bwid, 2, C.track);
    P.rect(tx, y + 28, Math.round(next ? ((o - prev) / (next - prev)) * bwid : bwid), 2, GLc[4]);
    const on = c <= S.n && canBuy(t.i);
    plate(x + w - bw - 4, y + 4, bw, rh - 10, on ? "go" : "off", on ? () => buy(t.i) : null);
    txt(fmt(c), x + w - bw / 2 - 4, y + 8, on ? C.dark : C.dim, { font: "big", align: "center" });
    txt(tierBoss(t.i) ? "LOCKED" : `BUY ${k}`, x + w - bw / 2 - 4, y + 18, on ? hex("#2b4a0a") : hex("#5e6e58"), { align: "center" });
    y += rh;
  }
  if (T[vis.length] && !tierLocked(vis.length - 1)) { plate(x, y, w, 24, "off"); toad(P, x + 14, y + 19, 5, SIL, 0, 0, 69); txt("SOMETHING DEEPER...", x + 28, y + 6, C.dim); txt("OWN YOUR LAST TIER TO FIND IT", x + 28, y + 13, hex("#5e6e58")); y += 26; }
  return y;
}
function drawUps(x, y, w) {
  txt("TOOLS", x + 2, y + 2, C.ink, { font: "big" });
  txt("KEPT WHEN YOU FRUIT", x + w - 2, y + 3, C.dim, { align: "right" }); y += 13;
  y = cards(TOOLS.filter((t, i) => i === 0 || S.tools[TOOLS[i - 1].id] || S.life >= t.cost / 10).map((t) => {
    const lv = S.tools[t.id] || 0, c = toolCost(t), on = lv < TOOL_MAX && S.n >= c;
    if (lv >= TOOL_MAX) return { title: `${t.name} LV${lv}`, desc: `Key ${t.key}: ${t.say(lv)}`, foot: "MASTERED", footC: C.glow, kind: "card" };
    return { title: lv ? `${t.name} LV${lv}` : t.name, desc: lv ? `Key ${t.key}: ${t.say(lv)}. Next: ${t.up}` : t.say(1), foot: `${lv ? "IMPROVE" : "CRAFT"} ${fmt(c)}`, footC: C.gold, kind: on ? "card" : "off", fn: on ? () => craft(t) : null };
  }), x, y, w);
  y += 4;
  txt("UPGRADES", x + 2, y + 2, C.ink, { font: "big" }); y += 13;
  const a = avail();
  if (!a.length) { y = cards([{ title: "Nothing new yet", desc: "Keep growing: upgrades appear as you reach new counts", kind: "off" }], x, y, w); }
  else y = cards(a.map((u) => { const on = S.n >= u.cost; return { title: u.name, desc: u.desc, foot: fmt(u.cost), footC: C.glow, kind: on ? "card" : "off", fn: on ? () => buyUp(u) : null }; }), x, y, w);
  const d = UP.filter((u) => S.ups[u.id]);
  if (d.length) {
    txt("BOUGHT", x + 2, y + 6, C.ink, { font: "big" }); y += 17;
    const cols = w >= 230 ? 2 : 1, cw = Math.floor(w / cols);
    d.forEach((u, i) => txt(cut(u.name, cw - 8), x + 2 + (i % cols) * cw, y + Math.floor(i / cols) * 8, C.dim));
    y += Math.ceil(d.length / cols) * 8;
  }
  return y;
}
function drawFruit(x, y, w) {
  const g = sporeGain(), d = dewGain();
  txt("FRUIT AND START OVER", x + 2, y + 2, C.ink, { font: "big" }); y += 13;
  for (const l of wrap(`Send up a fruiting body and scatter your spores. The network starts again from nothing, but every spore you have ever earned adds ${S.perks.great ? 20 : 10}% to all production, for good.`, w - 4)) { txt(l, x + 2, y, C.dim); y += 7; }
  y += 4;
  txt(`${fmt(g)} SPORE${g === 1 ? "" : "S"}`, x + 2, y, (gx, gy) => (gy < 2 ? GLc[6] : gy < 5 ? GLc[5] : GLc[4]), { font: "big", scale: 2, shadow: GLc[1] }); y += 19;
  const info = g ? `Next spore at ${fmt((g + 1) ** 3 * 1e6)} this run, now ${fmt(S.run)}. Fruiting raises production from x${sporeMul().toFixed(1)} to x${(sporeMul() + (S.perks.great ? 0.2 : 0.1) * g).toFixed(1)}.` : `Your first spore comes at 1M nutrients in one run. You have ${fmt(S.run)}.`;
  for (const l of wrap(info, w - 4)) { txt(l, x + 2, y, C.dim); y += 7; }
  y += 4;
  button(x, y, w, 20, Date.now() < ui.confirmFruit ? "SURE? CLICK AGAIN" : "FRUIT NOW", g ? "hot" : "off", g ? fruit : null, "big"); y += 26;
  const nextLock = Object.entries(LOCK).filter(([id, n]) => !tabOpen(id)).sort((a, b) => a[1] - b[1])[0];
  txt(`FRUITED ${S.fruits} TIME${S.fruits === 1 ? "" : "S"}`, x + 2, y - 3, hex(GOLD[5]));
  if (nextLock) txt(`NEXT UNLOCK AT ${nextLock[1]}`, x + w - 2, y - 3, C.dim, { align: "right" });
  y += 8;
  if (g) { txt(`+${fmt(d)} DEW${tabOpen("pets") ? " FOR PETS" : ""}`, x + 2, y - 3, DEWC); y += 6; }
  txt(`SPORES TO SPEND: ${fmt(S.spores)}`, x + 2, y, C.ink, { font: "big" }); y += 11;
  if (tabOpen("tree")) for (const l of wrap("Spend spores on skills in the spore tree. Spending keeps their bonus, and skills last through every run.", w - 4)) { txt(l, x + 2, y, C.dim); y += 7; }
  y += 3;
  if (tabOpen("tree")) button(x, y, Math.min(w, 150), 15, "OPEN THE SPORE TREE", "go", () => { ui.tab = "tree"; });
  y += 24;
  txt("CHALLENGES", x + 2, y, C.ink, { font: "big" });
  txt(`${CH.filter((c) => won(c.id)).length}/${CH.length} WON`, x + w - 2, y + 1, C.glow, { align: "right" }); y += 11;
  if (!S.fruits && !S.chal) { for (const l of wrap("Fruit once to open challenges: runs with a hard rule that give a reward for good.", w - 4)) { txt(l, x + 2, y, C.dim); y += 7; } return y + 4; }
  for (const l of wrap("Starting one fruits now, keeping any spores you'd get. The new run follows the rule until you reach the goal. Fruiting again gives it up.", w - 4)) { txt(l, x + 2, y, C.dim); y += 7; }
  y += 3;
  return cards(CH.map((c) => {
    const desc = `${c.rule}. Goal: ${fmt(c.goal)} in the run. Reward: ${c.reward}`;
    if (won(c.id)) return { title: c.name + " - WON", desc: `Reward: ${c.reward}`, foot: "YOURS FOR GOOD", footC: C.glow, kind: "card" };
    if (inCh(c.id)) return { title: `${c.name} - ${Math.floor(chProg() * 100)}%`, desc, foot: ui.confirmCh === "quit" && Date.now() < ui.confirmChT ? "SURE? TAP AGAIN TO GIVE UP" : "IN PROGRESS. TAP TO GIVE UP", footC: C.warn, kind: "card", fn: giveUp };
    if (S.chal) return { title: c.name, desc, foot: "FINISH YOUR CHALLENGE FIRST", footC: C.dim, kind: "off" };
    return { title: c.name, desc, foot: ui.confirmCh === c.id && Date.now() < ui.confirmChT ? "SURE? TAP AGAIN TO FRUIT AND START" : "START", footC: C.gold, kind: "card", fn: () => startChallenge(c) };
  }), x, y, w);
}
// the spore tree: skills as chibi nodes joined by glowing hyphae; tap one to see it, then take it
const BR = { root: GOLDR, touch: CAP, grow: MOSS, wild: RINGC };
function drawTree(x, y, w) {
  const t = performance.now() / 1000;
  txt("SPORE TREE", x + 2, y + 2, C.ink, { font: "big" });
  txt(`${fmt(S.spores)} SPORE${S.spores === 1 ? "" : "S"}`, x + w - 2, y + 2, C.gold, { font: "big", align: "right" });
  y += 13;
  txt(`${PK.filter((p) => S.perks[p.id]).length} OF ${PK.length} SKILLS TAKEN`, x + 2, y, C.dim); y += 8;
  const lab = [["TOUCH", 0], ["GROWTH", 2], ["WILD", 4]], cw = w / 5, rh = 32, top = y + 4;
  const vis = (cy) => cy > L.list.y - 30 && cy < L.list.y + L.list.h + 30;
  const at = (p) => [Math.round(x + cw * (p.col + 0.5)), Math.round(top + 12 + p.row * rh)];
  for (const [l, c] of lab) txt(l, Math.round(x + cw * (c + 0.5)), top + rh - 5, C.dim, { align: "center" });
  // threads first, so nodes sit on top; a thread glows once the skill it leads to is yours
  // the deep rows' column names, every 8 rows
  for (let r = 6; r < 46; r += 8) { const yy = top + 12 + r * rh - 19; if (vis(yy)) [["GRIP", 0], ["LORE", 1], ["SOIL", 2], ["LUCK", 3], ["FIGHT", 4]].forEach(([l, c]) => txt(l, Math.round(x + cw * (c + 0.5)) - 16, yy, hex("#4a6a52"), { align: "center" })); }
  for (const p of PK) for (const n of p.need) {
    const [x1, y1] = at(pk(n)), [x2, y2] = at(p), own = S.perks[p.id], open = S.perks[n];
    if (!vis(y1) && !vis(y2)) continue;
    const pts = [];
    for (let k = 0; k <= 12; k++) { const u = k / 12; pts.push([x1 + (x2 - x1) * u + Math.sin(u * Math.PI * 2 + p.col) * 2 * (1 - Math.abs(u - 0.5) * 2), y1 + (y2 - y1) * u]); }
    P.polyline(pts, own ? GLc[5] : open ? GLc[2] : hex("#24342a"));
    if (own) { const u = (t * 0.6 + p.row * 0.17) % 1, q = pts[Math.floor(u * 12)]; P.glow(q[0], q[1], 4, GLc[6], 0.5); }
  }
  for (const p of PK) {
    const [cx, cy] = at(p);
    if (!vis(cy)) continue;
    const own = S.perks[p.id], open = canTake(p), afford = open && S.spores >= p.cost, sel = ui.sel === p.id;
    const r = p.key ? 12 : 10;
    hit(cx - r - 2, cy - r - 2, r * 2 + 4, r * 2 + 4, () => { ui.sel = p.id; });
    if (sel) P.ring(cx, cy, r + 2.5, 1.2, GLc[6]);
    if (afford) P.glow(cx, cy, r + 6, GOLD[4], 0.25 + 0.15 * Math.sin(t * 4));
    P.circle(cx, cy, r, (d) => (d > 1 - 1.2 / r ? (own ? GLc[5] : afford ? hex(GOLD[4]) : hex("#34443a")) : own ? hex("#1d3126") : hex("#111a15")));
    const pal = own || open ? BR[p.br] : SIL;
    toad(P, cx, cy + 5, p.id === "great" || p.id === "heart" || p.key ? 5.5 : 4.5, pal, 0, own ? t : 0, 80 + PK.indexOf(p), own ? "happy" : "");
    if (!own) txt(fmt(p.cost), cx + r - 1, cy + r - 5, afford ? C.gold : open ? C.dim : hex("#4a5a50"), { align: "center", outline: C.out });
  }
  const treeEnd = top + 46 * rh + 2;
  // the chosen skill, pinned to the bottom of the list so it stays in view however far down you scroll
  const p = pk(ui.sel) || PK[0], own = S.perks[p.id], open = canTake(p), afford = open && S.spores >= p.cost;
  const lines = wrap(p.desc, w - 10), need = p.need.filter((n) => !S.perks[n]).map((n) => pk(n).name);
  const h = 32 + lines.length * 7 + (need.length ? 7 : 0);
  y = Math.min(treeEnd, L.list.y + L.list.h - h - 4);
  hit(x, y, w, h, () => {});
  plate(x, y, w, h, "card");
  txt(p.name.toUpperCase(), x + 5, y + 5, C.ink, { font: "big" });
  let yy = y + 16;
  for (const l of lines) { txt(l, x + 5, yy, C.dim); yy += 7; }
  if (need.length) { txt(cut("NEEDS " + need.join(", ").toUpperCase(), w - 10), x + 5, yy, C.warn); yy += 7; }
  yy += 2;
  if (own) txt("YOURS FOR GOOD", x + 5, yy + 3, C.glow);
  else button(x + 4, yy, Math.min(w - 8, 120), 13, `TAKE FOR ${fmt(p.cost)} SPORE${p.cost > 1 ? "S" : ""}`, afford ? "go" : "off", afford ? () => buyPerk(p) : null);
  return treeEnd + h + 4;
}
// the pets tab: every forest friend with a portrait; met ones can be adopted, adopted ones petted
function drawPetTab(x, y, w) {
  const t = performance.now() / 1000;
  txt("PETS", x + 2, y + 2, C.ink, { font: "big" });
  txt(`${fmt(S.dew)} DEW`, x + w - 2, y + 2, DEWC, { font: "big", align: "right" }); y += 13;
  for (const l of wrap(`${PETS.filter((q) => hasPet(q.id)).length} of ${PETS.length} friends live in your forest. Fruiting gathers dew. Fruit more to meet new friends, adopt them with dew, and raise them to level ${PET_MAX}. Tap a picture to pet it.`, w - 4)) { txt(l, x + 2, y, C.dim); y += 7; }
  y += 4;
  for (const q of PETS) {
    const own = hasPet(q.id), lv = petLv(q.id), met = S.fruits >= q.fruits, c = petCost(q), afford = met && lv < PET_MAX && S.dew >= c, rh = 46, tx = x + 32, bw = 54, room = w - bw - 40;
    plate(x, y, w, rh - 2, own || met ? "card" : "off");
    P.rect(x + 3, y + 3, 26, 30, hex(own ? "#1d3126" : "#111a15"));
    if (own) hit(x + 3, y + 3, 26, 30, () => fx.pet(q));
    if (met) petPortrait(P, q.id, x + 16, y + 18, own ? t : 0, petPos[q.id]?.love || 0);
    if (own) for (let k = 0; k < PET_MAX; k++) P.rect(x + 4 + k * 5, y + 37, 4, 3, k < lv ? hex(GOLD[4]) : hex("#2a3a30"));
    else txt("?", x + 16, y + 13, hex("#4a5a50"), { font: "big", scale: 1, align: "center" });
    if (own && petPos[q.id]?.love > 0) heartAt(P, x + 16, y + 5, 1);
    txt(met ? q.name.toUpperCase() : "???", tx, y + 4, met ? C.ink : C.dim, { font: "big" });
    if (own) txt("LV" + lv, tx + tw(q.name.toUpperCase(), "big") + 5, y + 5, C.gold);
    const lines = wrap(met ? q.say(Math.max(1, lv)) : `Fruit ${q.fruits} times to meet it. You have fruited ${S.fruits}.`, room);
    lines.slice(0, 3).forEach((l, i) => txt(l, tx, y + 14 + i * 7, met ? C.dim : hex("#5e6e58")));
    if (own) txt(lv < PET_MAX ? cut("NEXT: " + q.up.toUpperCase(), room) : "FULLY GROWN", tx, y + 37, lv < PET_MAX ? C.glow : C.gold);
    const bx = x + w - bw - 4, by = y + 6, bh = rh - 14;
    if (own && lv >= PET_MAX) button(bx, by, bw, bh, "PET", "card", () => fx.pet(q));
    else if (met) { plate(bx, by, bw, bh, afford ? "go" : "off", afford ? () => (own ? levelPet(q) : adopt(q)) : null); txt(c, bx + bw / 2, by + 6, afford ? C.dark : C.dim, { font: "big", align: "center" }); txt(own ? "LEVEL UP" : "ADOPT", bx + bw / 2, by + 18, afford ? hex("#2b4a0a") : hex("#5e6e58"), { align: "center" }); }
    else txt(`FRUIT ${q.fruits}`, bx + bw / 2, by + 9, hex("#5e6e58"), { align: "center" });
    y += rh;
  }
  y += 2;
  txt(`PETTED ${S.petted} TIME${S.petted === 1 ? "" : "S"}`, x + 2, y + 2, C.dim);
  if (hasPet("fox")) txt(`FOX FETCHED ${S.fetched}`, x + w - 2, y + 2, C.dim, { align: "right" });
  return y + 12;
}
// the wilds tab: zones, waves and bosses, then gear bought with chitin, then trophies
function drawWilds(x, y, w) {
  txt("THE WILDS", x + 2, y + 2, C.ink, { font: "big" });
  txt(`${fmt(W().chitin)} CHITIN`, x + w - 2, y + 2, hex("#e0a8ff"), { font: "big", align: "right" }); y += 13;
  for (const l of wrap("Pests creep in from the edges. Your hyphae (and pets, once you have them) fight on their own; tap a pest to hit it hard. Win waves for chitin, beat each boss for a trophy and the next zone. Leave the wilds alone for 4 minutes and pests come raiding: every bite eats some of your nutrients.", w - 4)) { txt(l, x + 2, y, C.dim); y += 7; }
  y += 3;
  if (fight) {
    const F = fight;
    plate(x, y, w, 20, "hot");
    txt(cut(F.raid ? "PESTS RAIDING YOUR STORES" : F.boss ? `FIGHTING THE ${F.boss.name.toUpperCase()}` : `FIGHTING: ${ZONES[F.z].name.toUpperCase()} WAVE ${F.i + 1}`, w - 70), x + 6, y + 7, WHITE);
    button(x + w - 60, y + 3, 56, 14, "RETREAT", "card", () => { fight = null; autoNext = null; toast("You pulled back"); });
    y += 23;
  }
  button(x, y, Math.min(w, 110), 13, W().auto ? "AUTO FIGHT ON" : "AUTO FIGHT OFF", W().auto ? "go" : "card", () => { W().auto = !W().auto; if (!W().auto) autoNext = null; });
  txt("KEEPS FIGHTING FOR YOU", x + Math.min(w, 110) + 6, y + 4, C.dim); y += 18;
  ZONES.forEach((Z, z) => {
    const open = zoneOpen(z), best = W().best[z], beat = trophy(Z.boss.id);
    const bl = open ? wrap(beat ? `Trophy: ${Z.boss.trophy}` : `Boss: ${Z.boss.name}. ${Z.boss.how}`, w - 12).slice(0, 3) : [], h = open ? 41 + bl.length * 7 : 22;
    plate(x, y, w, h - 2, open ? "card" : "off");
    if (!open) { txt("???", x + 6, y + 4, C.dim, { font: "big" }); txt(`BEAT THE ${ZONES[z - 1].boss.name.toUpperCase()} TO FIND IT`, x + 6, y + 13, hex("#5e6e58")); y += h; return; }
    txt(Z.name.toUpperCase(), x + 6, y + 4, C.ink, { font: "big" });
    for (let k = 0; k <= WAVES; k++) { const bx = x + w - 8 - (WAVES - k) * 9; if (k === WAVES) { P.rect(bx - 1, y + 4, 7, 7, beat ? hex(GOLD[4]) : best >= WAVES ? C.cap : hex("#2a3a30")); P.px(bx + 1, y + 6, C.out); P.px(bx + 3, y + 6, C.out); } else P.rect(bx, y + 5, 6, 5, k < best ? GLc[4] : hex("#2a3a30")); }
    txt(cut(`PESTS: ${Z.foes.join(", ").toUpperCase()}`, w - 12), x + 6, y + 15, C.dim);
    bl.forEach((l, k) => txt(l, x + 6, y + 22 + k * 7, beat ? C.gold : C.warn));
    const by = y + 23 + bl.length * 7;
    const nextWave = Math.min(best, WAVES - 1), bw = Math.floor((w - 16) / 2), busy = !!fight;
    button(x + 5, by, bw, 13, best >= WAVES ? `FARM WAVE ${WAVES}` : `FIGHT WAVE ${nextWave + 1}`, busy ? "off" : "go", busy ? null : () => startFight(z, best >= WAVES ? WAVES - 1 : nextWave));
    button(x + 11 + bw, by, bw, 13, beat ? "REMATCH BOSS" : "FIGHT BOSS", busy || best < WAVES ? "off" : "hot", busy || best < WAVES ? null : () => startFight(z, WAVES));
    y += h;
  });
  y += 4;
  txt("GEAR", x + 2, y, C.ink, { font: "big" }); txt("BOUGHT WITH CHITIN", x + w - 2, y + 1, C.dim, { align: "right" }); y += 11;
  y = cards(GEAR.map((g) => {
    const lv = gearLv(g.id), c = gearCost(g), on = lv < GEAR_MAX && W().chitin >= c;
    return { title: `${g.name} LV${lv}`, desc: lv ? g.say(lv) : g.say(1).replace(/^/, "Level 1: "), foot: lv >= GEAR_MAX ? "MAXED" : `UPGRADE ${fmt(c)} CHITIN`, footC: lv >= GEAR_MAX ? C.glow : hex("#e0a8ff"), kind: lv >= GEAR_MAX || on ? "card" : "off", fn: on ? () => buyGear(g) : null };
  }), x, y, w);
  y += 2;
  txt(`PESTS BEATEN: ${fmt(W().kills)}`, x + 2, y + 2, C.dim);
  txt(`TROPHIES ${ZONES.filter((Z) => trophy(Z.boss.id)).length}/${ZONES.length}`, x + w - 2, y + 2, C.gold, { align: "right" });
  return y + 12;
}
// which build of the game this is, from game-manifest.json (the Android app updates by it)
let gameVer = "?";
// in the Android app: its version, and a newer APK from GitHub's latest release that it can install
const APP = window.MyceliumApp;
const app = { ver: "", next: "", state: "", later: false, ad: false, sup: false, price: "" };
function appPoll() {
  try { app.ver = APP.appVersion(); app.next = APP.newApp(); app.state = APP.appState(); } catch {}
  try { if (APP.showAd) { app.ad = APP.adReady(); app.sup = APP.supporter(); app.price = APP.packPrice(); } } catch {}
}
if (APP) { appPoll(); setInterval(appPoll, 2000); }
function updateApp() { save(); app.state = "downloading"; toast("Downloading the new app"); try { APP.updateApp(); } catch {} }
const appLabel = () => (app.state === "downloading" ? "DOWNLOADING..." : app.state === "failed" ? "TRY AGAIN" : "UPDATE");
function drawAppNotice() {
  if (!app.next || app.later || ui.dialog) return;
  const bw = Math.min(L.scene.w - 8, 170), x = Math.round(L.scene.x + (L.scene.w - bw) / 2), y = L.scene.y + (fight ? 34 : 4);
  panel(P, x, y, bw, 30, PAN.bar, { r: 2, a: 0.94 });
  txt(cut(`APP ${app.next} IS OUT`, bw - 10), x + 5, y + 4, C.gold);
  txt(cut(app.state === "failed" ? "THE UPDATE DIDN'T FINISH" : `YOU HAVE ${app.ver}`, bw - 10), x + 5, y + 11, C.dim);
  const busy = app.state === "downloading";
  // buttons over the scene must be marked, or a tap there absorbs instead
  const n0 = hits.length;
  button(x + 4, y + 18, bw - 52, 10, appLabel(), busy ? "off" : "go", busy ? null : updateApp);
  button(x + bw - 44, y + 18, 40, 10, "LATER", "card", () => { app.later = true; });
  for (let k = n0; k < hits.length; k++) hits[k].tool = true;
}
fetch("game-manifest.json").then((r) => r.json()).then((m) => { gameVer = m.version.toUpperCase(); }).catch(() => {});
function drawRec(x, y, w) {
  txt("THIS NETWORK", x + 2, y + 2, C.ink, { font: "big" }); y += 13;
  const st = [["Nutrients ever", fmt(S.life)], ["This run", fmt(S.run)], ["Best per second", fmt(S.best)], ["Growth owned", total()], ["Absorbs", S.clicks], ["Truffles found", S.truffles], ["Times fruited", S.fruits], ["Spores earned", S.ever], ["Dew gathered", S.dewEver], ["Pets petted", S.petted], ["Challenges won", chWins()], ["Pests beaten", W().kills], ["Run length", time((Date.now() - S.runBorn) / 1000)], ["Network age", time((Date.now() - S.born) / 1000)], ["Game version", gameVer], ...(APP ? [["App version", app.ver || "?"]] : [])];
  const cols = w >= 230 ? 2 : 1, cw = Math.floor(w / cols);
  st.forEach(([a, b], i) => { const cx = x + (i % cols) * cw, cy = y + Math.floor(i / cols) * 9; txt(a, cx + 2, cy, C.dim); txt(b, cx + cw - 6, cy, C.ink, { align: "right" }); });
  y += Math.ceil(st.length / cols) * 9 + 6;
  if (app.next) {
    const busy = app.state === "downloading";
    txt(`APP ${app.next} IS OUT`, x + 2, y + 4, C.gold);
    button(x + w - 90, y, 90, 13, appLabel(), busy ? "off" : "go", busy ? null : updateApp);
    y += 19;
  }
  txt(`ACHIEVEMENTS ${achCount()}/${ACH.length}`, x + 2, y, C.ink, { font: "big" });
  txt("+1% EACH", x + w - 2, y + 1, C.glow, { align: "right" }); y += 12;
  let px = x;
  for (const a of ACH) {
    const pw = tw(a.label) + 8;
    if (px + pw > x + w) { px = x; y += 12; }
    const got = S.ach[a.id];
    panel(P, px, y, pw, 11, got ? PAN.go : PAN.off, { r: 2 });
    txt(a.label, px + 4, y + 3, got ? C.dark : hex("#6e7e68"));
    px += pw + 3;
  }
  y += 18;
  txt("FUNGAL VOICES", x + 2, y, C.ink, { font: "big" }); y += 11;
  const cred = realVoices.length
    ? `Real spike recordings: ${realVoices.map((v) => `${v.name} (${v.count} spikes)`).join(", ")}. Data: Adamatzky 2021, Recordings of electrical activity of four species of fungi, Zenodo, CC BY 4.0. Spikes become syllables: fungi make no sound.${realVoices.length < 4 ? " Other voices follow the statistics of Adamatzky 2022." : ""} Press M for music, N for effects.`
    : "Every sound is made from fungal spike trains modelled on Adamatzky 2022, Language of fungi derived from their electrical spiking activity. Fungi make no sound: their electrical spikes become syllables. Press M for music, N for effects.";
  for (const l of wrap(cred, w - 4)) { txt(l, x + 2, y, C.dim); y += 7; }
  return y + 6;
}

// bonuses: optional. Watch a short ad for one, or own the supporter pack and claim them without ads.
// Each has the same limits either way. Only the Android app has ads, so the web game has no bonuses.
const BONUS = [
  { id: "surge", name: "Growth surge", say: "All production x2 for 30 minutes. Stacks up to 2 hours", left: () => Math.max(0, ((S.surge || 0) - Date.now() - 90 * 60e3) / 1000) },
  { id: "windfall", name: "Windfall", say: () => `${fmt(windfallAmt())} nutrients right now: 10 minutes of production`, left: () => Math.max(0, ((S.bcd && S.bcd.windfall) || 0) - Date.now()) / 1000 },
  { id: "dew", name: "Morning dew", say: () => `${dewAmt()} dew for your pets`, left: () => Math.max(0, ((S.bcd && S.bcd.dew) || 0) - Date.now()) / 1000, open: () => tabOpen("pets") },
];
const windfallAmt = () => Math.max(baseNps() * 600, clickVal() * 200);
const dewAmt = () => Math.max(1, Math.ceil(S.fruits / 4));
const bonusOn = () => appCan("showAd");
const supporter = () => app.sup;
const bonusReady = () => BONUS.some((b) => (!b.open || b.open()) && b.left() <= 0) && (app.sup || app.ad);
const clock = (sec) => { sec = Math.ceil(sec); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), q = sec % 60; return h ? `${h}:${String(m).padStart(2, "0")}:${String(q).padStart(2, "0")}` : `${m}:${String(q).padStart(2, "0")}`; };
function grant(id) {
  const b = BONUS.find((x) => x.id === id);
  if (!b || b.left() > 0) return;
  S.bcd = S.bcd || {};
  if (id === "surge") { S.surge = Math.max(S.surge || 0, Date.now()) + 30 * 60e3; toast("Growth surge: production x2"); }
  if (id === "windfall") { const v = windfallAmt(); gain(v); S.bcd.windfall = Date.now() + 15 * 60e3; toast(`Windfall: +${fmt(v)}`); }
  if (id === "dew") { const d = dewAmt(); S.dew += d; S.dewEver += d; S.bcd.dew = Date.now() + 4 * 3600e3; toast(`+${d} dew`); }
  sfx.perk(); save();
}
function claimBonus(b) {
  if (supporter()) { grant(b.id); return; }
  if (!APP.adReady()) { toast("No ad ready yet. Try again in a minute"); return; }
  save(); ui.adFor = b.id; app.ad = false; APP.showAd(b.id);
}
window.myceliumAdDone = (id, ok) => {
  ui.adFor = null;
  if (id === "pack") { toast("The supporter pack isn't available yet"); return; }
  if (ok) grant(id); else toast("No bonus: the ad was closed early");
};
window.myceliumSupporter = () => { app.sup = true; toast("Thank you for supporting Mycelium!"); sfx.perk(); };
function drawBonus(x, y, w) {
  txt("BONUSES", x + 2, y + 2, C.ink, { font: "big" }); y += 15;
  const sup = supporter();
  for (const l of wrap(sup ? "Thank you for supporting Mycelium! Claim any bonus whenever it's ready, no ads." : "Always optional. Watch a short ad for a bonus, or get the supporter pack once and claim every bonus without ads.", w - 4)) { txt(l, x + 2, y, C.dim); y += 7; }
  y += 4;
  const ready = sup || app.ad;
  y = cards(BONUS.filter((b) => !b.open || b.open()).map((b) => {
    const left = b.left(), say = typeof b.say === "function" ? b.say() : b.say;
    if (left > 0) return { title: b.name, desc: say, foot: `READY IN ${clock(left)}`, footC: C.dim, kind: "off" };
    if (!ready) return { title: b.name, desc: say, foot: "LOADING AN AD...", footC: C.dim, kind: "off" };
    return { title: b.name, desc: say, foot: sup ? "CLAIM" : "WATCH AN AD", footC: C.gold, kind: "card", fn: () => claimBonus(b) };
  }), x, y, w);
  y += 6;
  txt("SUPPORTER PACK", x + 2, y, C.ink, { font: "big" }); y += 11;
  if (sup) { txt("YOURS. THANK YOU!", x + 2, y, C.gold); y += 10; }
  else {
    for (const l of wrap("A one-time purchase: every bonus without ads, for good. Google Play keeps it, so it comes back on a new phone.", w - 4)) { txt(l, x + 2, y, C.dim); y += 7; }
    y += 3;
    const price = app.price;
    button(x, y, Math.min(w, 150), 15, price ? `GET IT FOR ${price}` : "COMING SOON", price ? "hot" : "off", price ? () => APP.buyPack() : null);
    y += 20;
  }
  if (appCan("privacyOptions") && APP.privacyOptions()) { button(x, y, Math.min(w, 150), 13, "AD PRIVACY CHOICES", "card", () => APP.showPrivacy()); y += 18; }
  return y + 6;
}

// settings: sound, moving your save between devices, versions, and starting over
const SAVE_TAG = "MYCELIUM1:";
function saveCode() {
  save();
  const b = new TextEncoder().encode(JSON.stringify(S));
  let bin = "";
  for (let i = 0; i < b.length; i += 8192) bin += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
  return SAVE_TAG + btoa(bin);
}
// a save code (or the plain JSON of a save) back into a save, or null if it isn't one
function readCode(text) {
  try {
    const t = String(text || "").replace(/\s+/g, "");
    let json = t;
    if (t.startsWith(SAVE_TAG)) { const bin = atob(t.slice(SAVE_TAG.length)); json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))); }
    const d = JSON.parse(json);
    return d && typeof d === "object" && Array.isArray(d.owned) && typeof d.n === "number" && isFinite(d.n) ? d : null;
  } catch { return null; }
}
const setMsg = (m, bad) => { ui.setMsg = { m, bad, at: Date.now() }; };
const appCan = (f) => !!(APP && typeof APP[f] === "function");
function copySave() {
  const code = saveCode();
  if (appCan("copyText")) { APP.copyText(code); setMsg("Save copied. Paste it somewhere safe"); return; }
  navigator.clipboard.writeText(code).then(() => setMsg("Save copied. Paste it somewhere safe"), () => { prompt("Copy your save code:", code); setMsg("Keep that code somewhere safe"); });
}
function fileSave() {
  const code = saveCode(), name = `mycelium-save-${new Date().toISOString().slice(0, 10)}.txt`;
  if (appCan("saveFile")) { APP.saveFile(name, code); return; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([code], { type: "text/plain" })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  setMsg(`Saved as ${name}`);
}
window.myceliumSaved = (ok) => setMsg(ok ? "Save file written" : "The save file wasn't written", !ok);
function pasteSave() {
  if (appCan("pasteText")) { offerImport(APP.pasteText()); return; }
  navigator.clipboard.readText().then(offerImport, () => { const t = prompt("Paste your save code"); if (t) offerImport(t); });
}
function fileLoad() {
  const inp = document.createElement("input");
  inp.type = "file"; inp.accept = ".txt,.json,text/plain,application/json";
  inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) f.text().then(offerImport, () => setMsg("Couldn't read that file", true)); };
  inp.click();
}
// a save to load waits for the player to say yes, since it replaces everything
function offerImport(text) {
  const d = readCode(text);
  if (!d) { setMsg("That isn't a Mycelium save", true); return; }
  ui.importing = d; ui.scroll.set = 0; setMsg("");
}
function doImport() {
  const d = ui.importing;
  ui.importing = null;
  d.last = Date.now();
  load(d);
  fight = null; autoNext = null; truffle = null; sceneFx.length = 0; ui.dialog = null;
  save();
  setMsg("Save loaded"); toast("Save loaded"); sfx.perk();
}
// ---- the Midnight Bitworks account (Android app only): sign in with Google and keep this save in step with the
// account at midnightbitworks.com, the same save the website's Play page uses. The app makes the network calls and
// keeps the sign-in token; this page only sees each call's answer. Every upload says which account save it last saw
// (ifUpdated), so a save made on another device is never overwritten: when the two differ, the player picks one.
const MB = (() => {
  const on = appCan("accountApi"), AT = "mb.at.mycelium", OWNER = "mb.owner.mycelium", EVERY = 2 * 60 * 1000;
  const st = { on, note: "", choice: null, confirmDel: 0 };
  if (!on) return st;
  let calls = 0, lastUp = 0, lastSent = null, busy = false, accT = 0, acc = null;
  const waiting = {};
  window.mbApiDone = (id, status, text) => {
    const f = waiting[id]; delete waiting[id];
    let body = null; try { body = text ? JSON.parse(text) : null; } catch {}
    if (f) f({ status, ok: status >= 200 && status < 300, body });
  };
  window.mbAccountEvent = (ev) => { accT = 0; if (ev && ev.ok) { st.note = "Signed in"; check(); } else st.note = (ev && ev.error) || ""; };
  const call = (m, path, b) => new Promise((res) => { const id = ++calls; waiting[id] = res; APP.accountApi(id, m, path, b == null ? "" : JSON.stringify(b)); });
  // who is signed in (asked of the app at most twice a second)
  st.account = () => {
    if (Date.now() - accT > 500) { accT = Date.now(); try { const a = JSON.parse(APP.account() || "{}"); acc = a.signedIn ? a : null; } catch { acc = null; } }
    return acc;
  };
  const summary = (d) => ({ fruits: (d && d.fruits) || 0, skills: Object.keys((d && d.perks) || {}).length });
  const localAt = () => Number(localStorage.getItem(AT)) || 0;
  const current = () => { save(); return localStorage.getItem(KEY); };
  const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  st.when = (t) => { const d = new Date(t); return `${MON[d.getMonth()]} ${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };

  async function upload(data, ifUpdated) {
    let d = null; try { d = JSON.parse(data); } catch {}
    const r = await call("PUT", "/api/saves/mycelium", { data, summary: summary(d), ifUpdated });
    if (r.ok) { localStorage.setItem(AT, String(r.body.updatedAt)); lastSent = data; lastUp = Date.now(); st.note = `Saved to your account ${st.when(r.body.updatedAt)}`; }
    return r;
  }
  // on start, on sign-in and when the app comes back: compare with the account's save and settle
  async function check() {
    const a = st.account(); if (!a || busy || st.choice) return;
    busy = true;
    try {
      const local = current();
      // a different account on this phone: its save isn't the one this phone last matched
      if (localStorage.getItem(OWNER) !== a.id) { localStorage.removeItem(AT); localStorage.setItem(OWNER, a.id); }
      const g = await call("GET", "/api/saves/mycelium");
      if (g.status === 401) { accT = 0; st.note = "Signed out. Sign in again to sync"; return; }
      if (g.status === 404) { await upload(local, null); return; }
      if (!g.ok) { st.note = g.status ? `Couldn't reach your account (${g.status})` : "Offline. It syncs when you're back online"; return; }
      const sv = g.body;
      // this phone carried on from the account's save: just send the newer one
      if (localAt() === sv.updatedAt) { await upload(current(), sv.updatedAt); return; }
      const d = readCode(sv.data);
      if (!d) { st.note = "The account's save couldn't be read"; return; }
      st.choice = { sv, d };
      ui.tab = "set"; ui.scroll.set = 0; setDrawer(1);
      toast("Two saves: pick one in Settings");
    } finally { busy = false; }
  }
  // while playing: upload every couple of minutes, and when the app is put away
  async function tick(force) {
    if (!st.account() || busy || st.choice) return;
    if (!force && Date.now() - lastUp < EVERY) return;
    const data = current();
    if (!data || data === lastSent) return;
    busy = true;
    try {
      const r = await upload(data, localAt() || null);
      if (r.status === 409) { busy = false; return check(); }
      if (!r.ok) st.note = r.status ? `Account sync failed (${r.status})` : "Offline. It syncs when you're back online";
    } finally { busy = false; }
  }
  st.keepPhone = async () => {
    const c = st.choice; st.choice = null; if (!c) return;
    const r = await upload(current(), c.sv.updatedAt);
    if (!r.ok) check();
  };
  st.useAccount = () => {
    const c = st.choice; st.choice = null; if (!c) return;
    load(c.d);
    fight = null; autoNext = null; truffle = null; sceneFx.length = 0; ui.dialog = null;
    save();
    localStorage.setItem(AT, String(c.sv.updatedAt)); lastSent = null; lastUp = 0;
    toast("Loaded your account's save"); sfx.perk();
    tick(true);
  };
  st.signIn = () => { st.note = "Opening Google sign-in..."; APP.signIn(); };
  st.syncNow = () => { st.note = "Syncing..."; lastSent = null; tick(true).then(() => check()); };
  st.signOut = () => { tick(true).then(() => { APP.signOut(); accT = 0; st.note = "Signed out. Your save stays on this phone"; }); };
  st.deleteAccount = async () => {
    if (Date.now() > st.confirmDel) { st.confirmDel = Date.now() + 4000; return; }
    st.confirmDel = 0; st.note = "Deleting...";
    const r = await call("DELETE", "/api/account");
    if (r.ok) { localStorage.removeItem(AT); localStorage.removeItem(OWNER); APP.signOut(); accT = 0; st.note = "Account deleted. Your save stays on this phone"; }
    else st.note = `Couldn't delete the account (${r.status})`;
  };

  setTimeout(check, 1500);
  setInterval(() => { if (!document.hidden) tick(false); }, 30000);
  addEventListener("visibilitychange", () => { if (document.hidden) tick(true); else check(); });
  return st;
})();
// the account part of Settings
function drawAccount(x, y, w, bw) {
  if (!MB.on) return y;
  txt("ACCOUNT", x + 2, y, C.ink, { font: "big" }); y += 11;
  const a = MB.account();
  if (!a) {
    for (const l of wrap("Sign in with Google to keep your save in a Midnight Bitworks account. Carry on on another phone or at midnightbitworks.com.", w - 4)) { txt(l, x + 2, y, C.dim); y += 7; }
    y += 3;
    button(x, y, Math.min(w, 150), 14, "SIGN IN WITH GOOGLE", "go", MB.signIn); y += 19;
  } else {
    txt("SIGNED IN", x + 2, y, C.dim); txt(cut(a.name || a.email || "YES", w - 60), x + w - 2, y, C.ink, { align: "right" }); y += 10;
    button(x, y, bw, 14, "SYNC NOW", "go", MB.syncNow);
    button(x + bw + 4, y, bw, 14, "SIGN OUT", "card", MB.signOut); y += 18;
    button(x, y, Math.min(w, 150), 13, Date.now() < MB.confirmDel ? "DELETE EVERYTHING? TAP AGAIN" : "DELETE MY ACCOUNT", "card", MB.deleteAccount); y += 16;
    for (const l of wrap("Deleting removes the account and its saves for every Midnight Bitworks game. The save on this phone stays.", w - 4)) { txt(l, x + 2, y, hex("#5e6e58")); y += 7; }
  }
  if (MB.note) { for (const l of wrap(MB.note, w - 4)) { txt(l, x + 2, y, C.glow); y += 7; } }
  return y + 6;
}
function drawSettings(x, y, w) {
  const bw = Math.floor((w - 4) / 2);
  txt("SETTINGS", x + 2, y + 2, C.ink, { font: "big" }); y += 18;
  if (ui.importing) {
    const d = ui.importing;
    plate(x, y, w, 48, "hot");
    txt("LOAD THIS SAVE?", x + 6, y + 5, WHITE, { font: "big" });
    txt(cut(`FRUITED ${d.fruits || 0}, ${fmt(d.n)} NUTRIENTS, ${Object.keys(d.perks || {}).length} SKILLS`, w - 12), x + 6, y + 16, WHITE);
    txt("IT REPLACES ALL YOUR PROGRESS HERE", x + 6, y + 23, C.gold);
    button(x + 5, y + 31, bw - 6, 13, "LOAD IT", "go", doImport);
    button(x + bw + 3, y + 31, bw - 6, 13, "CANCEL", "card", () => { ui.importing = null; });
    y += 54;
  }
  if (MB.choice) {
    const { sv, d } = MB.choice;
    plate(x, y, w, 62, "hot");
    txt("WHICH SAVE?", x + 6, y + 5, WHITE, { font: "big" });
    txt(cut(`THIS PHONE: FRUITED ${S.fruits || 0}, ${fmt(S.n)}, ${Object.keys(S.perks || {}).length} SKILLS`, w - 12), x + 6, y + 16, WHITE);
    txt(cut(`ACCOUNT: FRUITED ${d.fruits || 0}, ${fmt(d.n)}, ${Object.keys(d.perks || {}).length} SKILLS`, w - 12), x + 6, y + 24, WHITE);
    txt(cut(`ACCOUNT SAVED ${MB.when(sv.updatedAt)}. THE OTHER IS REPLACED`, w - 12), x + 6, y + 32, C.gold);
    button(x + 5, y + 42, bw - 6, 14, "KEEP THIS PHONE'S", "card", MB.keepPhone);
    button(x + bw + 3, y + 42, bw - 6, 14, "LOAD THE ACCOUNT'S", "go", MB.useAccount);
    y += 68;
  }
  txt("SOUND", x + 2, y, C.ink, { font: "big" }); y += 11;
  button(x, y, bw, 14, audio.sfx ? "EFFECTS ON" : "EFFECTS OFF", audio.sfx ? "go" : "card", () => setSfx(!audio.sfx));
  button(x + bw + 4, y, bw, 14, audio.music ? "MUSIC ON" : "MUSIC OFF", audio.music ? "go" : "card", () => setMusic(!audio.music));
  y += 22;
  txt("YOUR SAVE", x + 2, y, C.ink, { font: "big" }); y += 11;
  for (const l of wrap("Progress saves on this device. Export it to keep a backup or to carry on somewhere else, then import it there.", w - 4)) { txt(l, x + 2, y, C.dim); y += 7; }
  y += 3;
  txt("EXPORT", x + 2, y, C.dim); y += 8;
  button(x, y, bw, 14, "COPY SAVE CODE", "go", copySave);
  button(x + bw + 4, y, bw, 14, "SAVE TO FILE", "go", fileSave);
  y += 19;
  txt("IMPORT", x + 2, y, C.dim); y += 8;
  button(x, y, bw, 14, "PASTE SAVE CODE", "card", pasteSave);
  button(x + bw + 4, y, bw, 14, "LOAD FROM FILE", "card", fileLoad);
  y += 18;
  if (ui.setMsg && ui.setMsg.m && Date.now() - ui.setMsg.at < 8000) { for (const l of wrap(ui.setMsg.m, w - 4)) { txt(l, x + 2, y, ui.setMsg.bad ? C.warn : C.glow); y += 7; } }
  y += 6;
  y = drawAccount(x, y, w, bw);
  txt("VERSION", x + 2, y, C.ink, { font: "big" }); y += 11;
  txt("GAME", x + 2, y, C.dim); txt(gameVer, x + w - 2, y, C.ink, { align: "right" }); y += 9;
  if (APP) {
    txt("APP", x + 2, y, C.dim); txt(app.ver || "?", x + w - 2, y, C.ink, { align: "right" }); y += 9;
    if (app.next) { const busy = app.state === "downloading"; txt(`APP ${app.next} IS OUT`, x + 2, y + 4, C.gold); button(x + w - 90, y, 90, 13, appLabel(), busy ? "off" : "go", busy ? null : updateApp); y += 17; }
  }
  y += 6;
  txt("START OVER", x + 2, y, C.ink, { font: "big" }); y += 11;
  button(x, y, Math.min(w, 150), 15, Date.now() < ui.confirmWipe ? "REALLY? CLICK AGAIN" : "ERASE ALL PROGRESS", "card", () => {
    if (Date.now() < ui.confirmWipe) { try { localStorage.removeItem(KEY); } catch {} S = fresh(); ui.confirmWipe = 0; sceneFx.length = 0; truffle = null; fight = null; toast("A fresh start"); }
    else ui.confirmWipe = Date.now() + 4000;
  });
  y += 20;
  for (const l of wrap("Export your save first if you might want it back.", w - 4)) { txt(l, x + 2, y, hex("#5e6e58")); y += 7; }
  return y + 6;
}

function drawList() {
  const r = L.list;
  if (!L.wide && !ui.drawer) return;
  clearFrame(liF);
  P = painterFor(liF);
  clip = r;
  ui.scroll[ui.tab] = Math.max(0, Math.min(ui.scroll[ui.tab], ui.max[ui.tab] ?? 1e9));
  const x = r.x + 4, y0 = r.y + 4 - Math.round(ui.scroll[ui.tab]), w = r.w - 10;
  const end = !tabOpen(ui.tab) ? drawLocked(x, y0, w) : { grow: drawGrow, ups: drawUps, tree: drawTree, pets: drawPetTab, wilds: drawWilds, fruit: drawFruit, rec: drawRec, set: drawSettings, bonus: drawBonus }[ui.tab](x, y0, w);
  P = painterFor(liF);
  const ch = end - y0 + 6;
  const mx = (ui.max[ui.tab] = Math.max(0, ch - r.h));
  if (mx > 0) {
    const th = Math.max(10, (r.h * r.h) / ch), ty = r.y + ((r.h - th) * Math.min(mx, ui.scroll[ui.tab])) / mx;
    P.rect(r.x + r.w - 3, r.y, 2, r.h, C.track); P.rect(r.x + r.w - 3, ty, 2, th, hex("#3f6a48"));
  }
  clip = null;
}
function drawOverlay(dt) {
  clearFrame(ovF);
  if (ui.later && Date.now() >= ui.later.at) { ui.dialog = { title: ui.later.title, text: ui.later.text }; ui.later = null; sfx.dialog(); }
  if (!ovFx.some((f) => f.mod === MEDAL) && medals.length) sfx.achievement(), ovFx.push({ mod: MEDAL, fx: createFx(MEDAL, { x: L.scene.x + L.scene.w / 2, y: L.scene.y + (S.chal && !L.wide ? 46 : 22) + (fight ? 30 : 0), title: "ACHIEVEMENT", text: medals.shift().toUpperCase() }) });
  runFx(ovFx, ovF, dt);
  P = painterFor(ovF);
  drawBelt();
  drawChalBanner();
  drawFightBanner();
  drawAppNotice();
  if (ui.toast) {
    ui.toast.t -= dt;
    if (ui.toast.t <= 0) ui.toast = null;
    else {
      const m = ui.toast.msg.toUpperCase(), w = tw(m) + 14, x = Math.round(LW / 2 - w / 2), y = LH - 24;
      panel(P, x, y, w, 15, PAN.go, { r: 2, a: Math.min(1, ui.toast.t * 3) });
      txt(m, LW / 2, y + 5, C.dark, { align: "center", a: Math.min(1, ui.toast.t * 3) });
    }
  }
  if (ui.dialog) {
    const start = hits.length;
    P.rect(0, 0, LW, LH, hex("#000000"), 0.55);
    const w = Math.min(LW - 20, 240), lines = wrap(ui.dialog.text, w - 16), tl = wrap(ui.dialog.title.toUpperCase(), w - 16, "big");
    const h = 12 + tl.length * 10 + lines.length * 7 + 30, x = Math.round((LW - w) / 2), y = Math.round((LH - h) / 2);
    panel(P, x, y, w, h, PAN.cardH, { r: 3 });
    let yy = y + 8;
    for (const l of tl) { txt(l, x + 8, yy, C.glow, { font: "big" }); yy += 10; }
    yy += 2;
    for (const l of lines) { txt(l, x + 8, yy, C.ink); yy += 7; }
    button(x + w - 58, y + h - 21, 50, 15, "LOVELY", "go", () => { ui.dialog = null; });
    hits = hits.slice(start);
  }
}

// the tool belt: crafted tools in the scene's bottom-left corner; tap one or press its key
function toolIcon(p, id, cx, cy, t) {
  if (id === "can") {
    p.rect(cx - 5, cy - 2, 9, 7, hex("#5a8aa0")); p.rect(cx - 5, cy - 2, 9, 1, hex("#9ad0e0")); p.rect(cx - 5, cy + 4, 9, 1, hex("#2a4a5a"));
    p.line(cx + 4, cy, cx + 7, cy - 4, hex("#7ab0c4")); p.rect(cx + 6, cy - 5, 2, 2, hex("#9ad0e0"));
    p.ring(cx - 1, cy - 3, 3, 1, hex("#3a6a80"));
    if ((t * 2) % 1 < 0.5) p.dot(cx + 8, cy - 2, hex("#bfefff"));
  } else if (id === "trowel") {
    p.rect(cx - 1, cy + 2, 2, 5, hex("#8a5a2a")); p.rect(cx - 1, cy + 2, 1, 5, hex("#b07a3a"));
    p.shade(cx - 4, cy - 7, cx + 4, cy + 2, (x, y, o) => { const u = (cy + 2 - y) / 9, hw = 4 * Math.sin(Math.min(1, u) * Math.PI * 0.85); if (Math.abs(x + 0.5 - cx) <= hw) o.c = x < cx ? hex("#dfe6ea") : hex("#a8b4bc"); });
  } else if (id === "lantern") {
    p.glow(cx, cy, 9, GOLD[4] ? hex(GOLD[4]) : C.gold, 0.35 + 0.1 * Math.sin(t * 5));
    p.rect(cx - 3, cy - 3, 7, 8, hex("#ffd86a")); p.rect(cx - 1, cy - 1, 3, 4, hex("#fff6c0"));
    p.rect(cx - 4, cy - 4, 9, 1, hex("#3a2a1a")); p.rect(cx - 4, cy + 5, 9, 1, hex("#3a2a1a"));
    p.rect(cx - 4, cy - 3, 1, 8, hex("#3a2a1a")); p.rect(cx + 4, cy - 3, 1, 8, hex("#3a2a1a"));
    p.ring(cx, cy - 6, 2, 1, hex("#5a4a3a"));
  } else {
    p.shade(cx - 6, cy - 5, cx + 4, cy + 6, (x, y, o) => { const u = (x - (cx - 6)) / 10, hh = 5 * (1 - u * 0.6); if (Math.abs(y + 0.5 - cy) <= hh) o.c = Math.abs(y + 0.5 - cy) > hh - 1.2 ? hex("#5a3418") : (y + x) % 3 === 0 ? hex("#7a4a22") : hex("#9a6430"); });
    p.rect(cx + 4, cy - 1, 4, 2, hex("#b8b0a0"));
    const k = (t * 1.5) % 1; p.dot(cx + 9 + k * 3, cy - k * 2, GLc[5], 1 - k);
  }
}
function drawFightBanner() {
  if (!fight || ui.dialog) return;
  const F = fight, Z = ZONES[F.z], bw = Math.min(L.scene.w - 8, 170), x = Math.round(L.scene.x + (L.scene.w - bw) / 2), y = L.scene.y + 4;
  panel(P, x, y, bw, F.boss ? 27 : 19, F.boss ? PAN.hot : PAN.bar, { r: 2, a: 0.92 });
  const title = F.raid ? `PEST RAID${F.eaten ? "  -" + fmt(F.eaten) : ""}` : F.boss ? F.boss.name.toUpperCase() : `${Z.name.toUpperCase()}  WAVE ${F.i + 1}/${WAVES}`;
  txt(cut(title, bw - 30), x + 5, y + 4, WHITE);
  if (F.boss) {
    txt(Math.ceil(F.timer) + "S", x + bw - 5, y + 4, F.timer < 10 ? C.gold : WHITE, { align: "right" });
    const b = F.foes.find((f) => f.boss), k = b ? Math.max(0, b.hp / b.max) : 0;
    P.rect(x + 5, y + 12, bw - 10, 4, hex("#3a0a08")); P.rect(x + 5, y + 12, Math.round((bw - 10) * k), 4, hex("#ff6a4a"));
  } else {
    const left = F.queue.filter((q) => !q.done).length + F.foes.filter((f) => f.hp > 0).length;
    txt(left + " LEFT", x + bw - 5, y + 4, C.gold, { align: "right" });
  }
  const hy = y + (F.boss ? 19 : 12), hk = Math.max(0, F.health / maxHealth());
  P.rect(x + 5, hy, bw - 10, 3, hex("#0a2010")); P.rect(x + 5, hy, Math.round((bw - 10) * hk), 3, hk < 0.3 ? C.warn : GLc[5]);
}
function drawChalBanner() {
  const c = CH.find((x) => x.id === S.chal);
  if (!c || ui.dialog || L.wide) return;
  const name = "CHALLENGE: " + c.name.toUpperCase(), w = Math.max(70, tw(name) + 10), x = L.scene.x + 4, y = L.scene.y + 4 + (fight ? 30 : 0);
  panel(P, x, y, w, 19, PAN.hot, { r: 2, a: 0.9 });
  txt(name, x + 5, y + 4, WHITE);
  P.rect(x + 5, y + 12, w - 10, 3, hex("#5a1a10"));
  P.rect(x + 5, y + 12, Math.round((w - 10) * chProg()), 3, hex(GOLD[5]));
}
function drawBelt() {
  const have = TOOLS.filter((t) => S.tools[t.id]);
  if (!have.length || ui.dialog || L.wide) return;
  const now = Date.now(), t = performance.now() / 1000, sz = 20;
  let x = L.scene.x + 4;
  const y = L.scene.y + L.scene.h - sz - 4;
  for (const tl of have) {
    const left = toolLeft(tl, now), ready = left <= 0, active = (tl.id === "can" && now < S.fxCan) || (tl.id === "bellows" && now < S.fxBel);
    const hv = hit(x, y, sz, sz, () => useTool(tl));
    hits[hits.length - 1].tool = true;
    if (ready) P.glow(x + sz / 2, y + sz / 2, sz * 0.8, GLc[5], 0.18 + 0.1 * Math.sin(t * 3));
    panel(P, x, y, sz, sz, ready ? (hv ? PAN.cardH : PAN.card) : PAN.off, { r: 3 });
    toolIcon(P, tl.id, x + sz / 2, y + sz / 2, ready ? t : 0);
    if (!ready) {
      const f = left / tl.cd(S.tools[tl.id]), hh = Math.round((sz - 4) * f);
      P.rect(x + 2, y + 2, sz - 4, hh, hex("#000000"), 0.55);
      txt(left >= 60 ? Math.ceil(left / 60) + "M" : Math.ceil(left), x + sz / 2, y + sz - 8, C.ink, { align: "center", outline: C.out });
    } else txt(tl.key, x + sz - 4, y + 2, C.glow, { outline: C.out });
    if (active) P.ring(x + sz / 2, y + sz / 2, sz / 2 + 1, 1, hex(GOLD[5]));
    x += sz + 3;
  }
}

// the info column on wide screens: boosts, challenge, tools, pets and the numbers that matter
function sideHead(x, y, w, t) { txt(t, x, y, C.glow); P.rect(x + tw(t) + 4, y + 2, w - tw(t) - 4, 1, hex("#2f4a38")); return y + 9; }
function drawSide() {
  const r = L.side;
  if (!r) return;
  panel(P, r.x - 3, r.y - 1, r.w + 3, r.h + 4, PAN.card, { r: 0 });
  const x = r.x + 5, w = r.w - 10, now = Date.now(), t = performance.now() / 1000;
  let y = r.y + 6;
  // boosts running now
  y = sideHead(x, y, w, "BOOSTS");
  const bs = [["FEAST x7", S.fxProd, 30e3], ["FRENZY x30", S.fxClick, 12e3], ["WATERED x4", S.fxCan, 20e3], ["BELLOWS", S.fxBel, 10e3]].filter((b) => now < b[1]);
  if (!bs.length) { txt("NONE RIGHT NOW", x, y, hex("#5e6e58")); y += 9; }
  for (const [n, end, d] of bs) {
    const left = (end - now) / 1000;
    txt(n, x, y, C.gold); txt(Math.ceil(left) + "S", x + w, y, C.ink, { align: "right" });
    P.rect(x, y + 7, w, 2, C.track); P.rect(x, y + 7, Math.round(w * Math.min(1, (left * 1000) / d)), 2, hex(GOLD[4]));
    y += 12;
  }
  // challenge
  const ch = CH.find((c) => c.id === S.chal);
  if (ch) {
    y += 3; y = sideHead(x, y, w, "CHALLENGE");
    txt(cut(ch.name.toUpperCase(), w), x, y, C.warn); y += 7;
    for (const l of wrap(ch.rule, w).slice(0, 2)) { txt(l, x, y, C.dim); y += 7; }
    P.rect(x, y + 1, w, 3, hex("#5a1a10")); P.rect(x, y + 1, Math.round(w * chProg()), 3, hex(GOLD[5]));
    txt(`${Math.floor(chProg() * 100)}% OF ${fmt(ch.goal)}`, x, y + 6, C.dim); y += 15;
  }
  // fight
  if (fight) {
    const F = fight;
    y += 3; y = sideHead(x, y, w, "FIGHT");
    txt(cut(F.raid ? "PEST RAID" : F.boss ? F.boss.name.toUpperCase() : `${ZONES[F.z].name.toUpperCase()} ${F.i + 1}/${WAVES}`, w), x, y, C.warn); y += 8;
    txt("HEALTH", x, y, C.dim); txt(Math.ceil(F.health), x + w, y, C.ink, { align: "right" });
    P.rect(x, y + 7, w, 2, C.track); P.rect(x, y + 7, Math.round(w * Math.max(0, F.health / maxHealth())), 2, GLc[5]); y += 12;
  }
  // tools
  const have = TOOLS.filter((tl) => S.tools[tl.id]);
  y += 3; y = sideHead(x, y, w, "TOOLS");
  if (!have.length) { for (const l of wrap(tabOpen("ups") ? "Craft tools in the upgrades tab" : "???", w)) { txt(l, x, y, hex("#5e6e58")); y += 7; } y += 2; }
  for (const tl of have) {
    const left = toolLeft(tl, now), ready = left <= 0, hv = hit(x - 2, y - 1, w + 4, 20, () => useTool(tl));
    panel(P, x - 2, y - 1, w + 4, 20, ready ? (hv ? PAN.cardH : PAN.card) : PAN.off, { r: 2 });
    if (ready) P.glow(x + 9, y + 9, 12, GLc[5], 0.12 + 0.08 * Math.sin(t * 3));
    toolIcon(P, tl.id, x + 9, y + 9, ready ? t : 0);
    txt(cut(tl.name.toUpperCase(), w - 34), x + 20, y + 3, ready ? C.ink : C.dim);
    txt(ready ? "READY" : left >= 60 ? `${Math.ceil(left / 60)}M` : `${Math.ceil(left)}S`, x + 20, y + 11, ready ? C.glow : C.dim);
    txt(tl.key, x + w - 1, y + 3, ready ? C.glow : hex("#5e6e58"), { align: "right" });
    if (!ready) { const f = left / tl.cd(S.tools[tl.id]); P.rect(x + 20, y + 17, Math.round((w - 22) * (1 - f)), 1, GLc[3]); }
    y += 22;
  }
  // pets
  const pets = PETS.filter((q) => hasPet(q.id));
  y += 1; y = sideHead(x, y, w, "PETS");
  if (!pets.length) { for (const l of wrap(S.fruits ? "Adopt pets in the pets tab" : "Fruit to meet forest pets", w)) { txt(l, x, y, hex("#5e6e58")); y += 7; } y += 2; }
  for (const q of pets) {
    const hv = hit(x - 2, y - 1, w + 4, 9, () => fx.pet(q)), love = petPos[q.id]?.love > 0;
    if (love) heartAt(P, x + 2, y, 1); else P.circle(x + 2, y + 2, 1.5, hv ? C.glow : hex("#6a8a6e"));
    txt(cut(q.name.toUpperCase(), w - 22), x + 7, y, hv ? C.ink : C.dim); txt("LV" + petLv(q.id), x + w, y, C.gold, { align: "right" });
    y += 9;
  }
  // numbers
  y += 3; y = sideHead(x, y, w, "NETWORK");
  for (const [a, b] of [["PER SECOND", fmt(nps())], ["PER ABSORB", fmt(clickVal())], ["SPORES", fmt(S.spores)], ["DEW", fmt(S.dew)], ["BONUS", "x" + fmt(globalMul() / (now < S.fxProd ? 7 : 1) / (now < S.fxCan ? 4 : 1))], ["FRUITED", S.fruits], ["CHITIN", fmt(W().chitin)]]) {
    if (y > r.y + r.h - 8) break;
    txt(a, x, y, C.dim); txt(b, x + w, y, C.ink, { align: "right" }); y += 8;
  }
}

/* ---------- the frame ---------- */
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  if (!LW) { resize(); if (!LW) return; }
  const dt = Math.min(0.1, (now - lastT) / 1000), t = now / 1000;
  lastT = now;
  hits = [];
  clearFrame(uiF);
  P = painterFor(uiF);
  drawHead(); drawBar(); drawTabs(); drawSide();
  setColony(S.owned, Date.now() < S.fxProd);
  drawScene(t, dt);
  drawList();
  drawOverlay(dt);
  composite(uiF, img.data, C.bg);
  composite(scF, scImg.data, C.bg); blit(scImg, scF);
  if (L.wide || ui.drawer) { composite(liF, liImg.data, C.bg); blit(liImg, liF); }
  composite(ovF, img.data, out32);
  ctx.putImageData(img, 0, 0);
}

/* ---------- input ---------- */
const toL = (e) => { const r = cv.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) / K), Math.floor((e.clientY - r.top) / K)]; };
const hitAt = (x, y) => { for (let i = hits.length - 1; i >= 0; i--) if (inR(hits[i], x, y)) return hits[i]; return null; };
let press = null;
cv.addEventListener("pointerdown", (e) => {
  unlock();
  const [x, y] = toL(e);
  ptr = { x, y, in: true };
  cv.focus({ preventScroll: true });
  try { cv.setPointerCapture(e.pointerId); } catch {}
  if (!ui.dialog && inR(L.scene, x, y)) {
    const th = hitAt(x, y);
    if (th && th.tool) { sfx.click(); th.fn(); press = null; return; }
    const foe = foeAt(x, y);
    if (foe) { hitFoe(foe, tapDmg(), true); ui.squish = 0.5; press = null; return; }
    const pet = petAt(x, y);
    if (truffle && Math.hypot(x - truffle.x, y - (truffle.y - 14)) < 16) collectTruffle();
    else if (pet) fx.pet(pet);
    else absorb(x, y - 6);
    press = null; return;
  }
  if (!ui.dialog && inR(L.abs, x, y)) { absorb(); press = null; return; }
  if (!ui.dialog && L.handle && inR(L.handle, x, y)) { press = { y0: y, grab: true, drag: false, hit: hitAt(x, y) }; return; }
  press = { y0: y, s0: ui.scroll[ui.tab], list: !ui.dialog && inR(L.list, x, y), drag: false, hit: hitAt(x, y) };
});
cv.addEventListener("pointermove", (e) => {
  const [x, y] = toL(e);
  ptr = { x, y, in: true };
  if (press && press.grab && Math.abs(y - press.y0) > 6) press.drag = true;
  if (press && press.list) {
    const dy = y - press.y0;
    if (Math.abs(dy) > 3) press.drag = true;
    if (press.drag) ui.scroll[ui.tab] = press.s0 - dy;
  }
  const h = hitAt(x, y);
  cv.style.cursor = (h && !press?.drag) || inR(L.scene, x, y) || inR(L.abs, x, y) ? "pointer" : "default";
});
cv.addEventListener("pointerup", (e) => {
  const [x, y] = toL(e);
  if (press && press.grab && press.drag) { const dy = y - press.y0; setDrawer(ui.drawer + (dy < -12 ? (dy < -80 ? 2 : 1) : dy > 12 ? (dy > 80 ? -2 : -1) : 0)); press = null; return; }
  if (press && !press.drag) { const h = hitAt(x, y); if (h && press.hit && h.x === press.hit.x && h.y === press.hit.y) { sfx.click(); h.fn(); } }
  press = null;
});
cv.addEventListener("pointerleave", () => { ptr.in = false; });
cv.addEventListener("wheel", (e) => {
  const [x, y] = toL(e);
  if (inR(L.list, x, y)) { e.preventDefault(); ui.scroll[ui.tab] += e.deltaY / K; }
}, { passive: false });
addEventListener("keydown", (e) => {
  unlock();
  if (e.key === "m" || e.key === "M") setMusic(!audio.music);
  if (e.key === "n" || e.key === "N") setSfx(!audio.sfx);
  if (e.key === " " || e.key === "Enter") { e.preventDefault(); if (ui.dialog) ui.dialog = null; else absorb(); return; }
  if (e.key === "Escape") ui.dialog = null;
  const tool = TOOLS.find((t) => t.key === e.key.toUpperCase());
  if (tool && !ui.dialog) useTool(tool);
  const n = +e.key;
  if (n >= 1 && n <= 8 && visibleTiers().some((t) => t.i === n - 1)) buy(n - 1);
  if (e.key === "ArrowDown") ui.scroll[ui.tab] += 20;
  if (e.key === "ArrowUp") ui.scroll[ui.tab] -= 20;
});
new ResizeObserver(() => resize()).observe(document.getElementById("wrap"));

/* ---------- the loop ---------- */
// ---- fighting. fight is null, or the wave or boss being fought right now (not saved)
let fight = null, nextFight = 0, foeId = 0;
const netDps = () => Math.max(nps() * 0.6, clickVal() * 0.5) * 1.5 ** gearLv("thorn") * (1 + PB().dmg);
const tapDmg = () => clickVal() * 3 * 1.5 ** gearLv("dart") * (1 + PB().dmg);
const petDps = () => PETS.reduce((a, q) => a + petLv(q.id), 0) * 0.12 * netDps() * 1.5 ** gearLv("claws") * (trophy("ants") ? 2 : 1) * (1 + PB().petDmg);
const maxHealth = () => 100 + 50 * gearLv("rind") + PB().hp;
const waveHp = (z, i) => ZONES[z].hp * 1.6 ** i;
function startFight(z, i) {
  if (!tabOpen("wilds") || !zoneOpen(z) || i > Math.min(WAVES, W().best[z])) return;
  const Z = ZONES[z], isBoss = i >= WAVES, n = isBoss ? 1 : 3 + Math.min(3, i);
  raidT = 0;
  fight = { z, i, boss: isBoss ? Z.boss : null, foes: [], queue: [], health: maxHealth(), t: 0, timer: isBoss ? 40 : 0, stun: 0, petT: 0, spawnT: 0 };
  if (isBoss) fight.queue.push({ type: Z.boss.id, hp: waveHp(z, WAVES) * 6, boss: true, at: 0.3 });
  else for (let k = 0; k < n; k++) fight.queue.push({ type: Z.foes[k % Z.foes.length], hp: waveHp(z, i) / n, at: 0.5 + k * 0.9 });
  ui.tab === "wilds" || toast(isBoss ? `Boss: ${Z.boss.name}!` : `${Z.name}: wave ${i + 1}`);
  sfx.fightStart(!!isBoss);
}
function spawnFoe(q) {
  const fly = q.type === "gnat", left = Math.random() < 0.5 && !q.boss;
  fight.foes.push({ id: foeId++, type: q.type, boss: !!q.boss, hp: q.hp, max: q.hp, x: left ? -10 : SC.w + 10, y: SC.gy - (fly ? 22 + Math.random() * 14 : 0), dir: left ? 1 : -1, fly, flash: 0, biteT: 0, speed: q.boss ? 6 : fly ? 18 : q.type === "slugling" ? 8 : 13 });
}
function hitFoe(f, dmg, tap) {
  if (!f || f.hp <= 0) return;
  const B = fight.boss;
  if (f.boss && B.kind === "armor" && !tap && fight.stun <= 0) dmg *= 1 / 3;
  if (f.boss && B.kind === "grow") dmg *= Math.max(0.3, 1 - fight.t * 0.018);
  f.hp -= dmg; f.flash = 0.12;
  if (tap) { ovFx.push({ mod: NUM, fx: createFx(NUM, { x: L.scene.x + f.x - 6, y: L.scene.y + f.y - (f.boss ? 30 : 14), text: fmt(dmg), palette: GOLD, seed: (Math.random() * 1e6) | 0 }) }); sfx.hit(f.boss); }
  if (f.hp <= 0) {
    W().kills++;
    sceneFx.push({ mod: BURST, fx: createFx(BURST, { x: L.scene.x + f.x, y: L.scene.y + f.y - 4, palette: f.boss ? GOLD : ["#2a1a2a", "#5a3a5a", "#9a6a9a", "#d8b0d8", "#ffffff"], seed: f.id }) });
    sfx.foeDie(f.boss);
  }
}
const target = () => { const c = SC.w / 2; return fight.foes.filter((f) => f.hp > 0).sort((a, b) => (b.boss - a.boss) || Math.abs(a.x - c) - Math.abs(b.x - c))[0]; };
function endFight(won) {
  const { z, i, boss, raid, eaten } = fight, Z = ZONES[z];
  fight = null; raidT = 0;
  if (raid) {
    if (won) { const c = Math.max(1, Math.round(Z.ch * (1 + PB().chitin))); W().chitin += c; W().chitinEver += c; toast(`Raid beaten: +${c} chitin${eaten ? `, they ate ${fmt(eaten)}` : ""}`); sfx.fightWon(false); }
    else { const e = S.n * 0.05; S.n -= e; toast(`The raiders got away with ${fmt(e + (eaten || 0))}`); sfx.fightLost(); }
    return;
  }
  if (won) {
    const c = Math.round(Z.ch * (boss ? 10 : i + 1) * (trophy("cordy") ? 2 : 1) * (1 + PB().chitin));
    W().chitin += c; W().chitinEver += c;
    W().best[z] = Math.max(W().best[z], i + 1);
    if (boss && !trophy(boss.id)) {
      W().trophies[boss.id] = 1;
      fx.challenge({ name: boss.name });
      dialog(`${boss.name} defeated!`, `Trophy, yours for good: ${boss.trophy.toLowerCase()}. ${ZONES[z + 1] ? `${ZONES[z + 1].name} is open.` : "The wilds are yours."} You found ${c} chitin.`, 1600);
    } else toast(`${boss ? "Boss" : "Wave"} won: +${c} chitin`);
    sfx.fightWon(!!boss);
    // auto: push on to the next wave or the boss; once the boss is beaten, keep farming the last wave
    if (W().auto) { nextFight = Date.now() + 2000; const nx = boss ? WAVES - 1 : i + 1; autoNext = [z, nx >= WAVES && trophy(Z.boss.id) ? WAVES - 1 : nx]; }
  } else {
    toast(boss ? `The ${boss.name.toLowerCase()} drove you back` : "The pests drove you back");
    sfx.fightLost();
    if (W().auto) { nextFight = Date.now() + 3000; autoNext = [z, Math.max(0, Math.min(i, WAVES) - 1)]; }
  }
}
let autoNext = null, raidT = 0;
const RAID_GAP = 240;
function startRaid() {
  let z = 0;
  while (ZONES[z + 1] && zoneOpen(z + 1)) z++;
  const Z = ZONES[z], hp = Math.max(netDps(), 1) * 8;
  fight = { z, i: 0, raid: true, boss: null, foes: [], queue: [0, 1, 2].map((k) => ({ type: Z.foes[k % Z.foes.length], hp, at: 0.5 + k * 1.2 })), health: maxHealth(), t: 0, timer: 0, stun: 0, petT: 0, spawnT: 0 };
  toast("Pests are raiding your stores! Tap them");
  sfx.fightStart(false);
}
function fightTick(dt) {
  if (!fight) {
    if (W().auto && autoNext && Date.now() > nextFight) { const [z, i] = autoNext; autoNext = null; startFight(z, i); }
    else if (tabOpen("wilds") && SC.w && !S.chal) { raidT += dt; if (raidT > RAID_GAP) { raidT = 0; startRaid(); } }
    return;
  }
  const F = fight, B = F.boss;
  F.t += dt; F.stun = Math.max(0, F.stun - dt);
  for (const q of F.queue) if (!q.done && F.t >= q.at) { q.done = 1; spawnFoe(q); }
  const c = SC.w / 2;
  for (const f of F.foes) {
    if (f.hp <= 0) continue;
    f.flash = Math.max(0, f.flash - dt);
    const reach = f.boss ? 20 : 9, dx = c - f.x;
    if (Math.abs(dx) > reach) { if (F.stun <= 0) { f.dir = Math.sign(dx); f.x += f.dir * f.speed * dt; } }
    else if (F.stun <= 0) {
      f.biteT -= dt;
      if (f.biteT <= 0) {
        f.biteT = f.boss ? 1.5 : 1; F.health -= f.boss ? 20 : 8; ui.squish = 1; sfx.bite();
        if (F.raid) { const e = S.n * 0.005; S.n -= e; F.eaten = (F.eaten || 0) + e; }
        if (!f.boss) f.x -= f.dir * 26;
      }
    }
  }
  // the network and pets fight back
  // the hyphae only reach pests that come close; pets only go after ones in sight
  const tg = target();
  if (tg && Math.abs(tg.x - c) < SC.w * 0.28 + (tg.boss ? 20 : 0)) hitFoe(tg, netDps() * dt, false);
  F.petT += dt;
  if (F.petT >= 1 && petDps() > 0) {
    F.petT = 0;
    const live = F.foes.filter((f) => f.hp > 0 && f.x > 6 && f.x < SC.w - 6), f = live[Math.floor(Math.random() * live.length)];
    if (f) { hitFoe(f, petDps(), false); sceneFx.push({ mod: BURST, fx: createFx(BURST, { x: L.scene.x + f.x, y: L.scene.y + f.y - 6, palette: GOLD, seed: f.id + F.t * 9 }) }); }
  }
  // boss tricks
  const boss = F.foes.find((f) => f.boss && f.hp > 0);
  if (boss) {
    if (B.kind === "spawn") { F.spawnT += dt; if (F.spawnT >= 4) { F.spawnT = 0; for (let k = 0; k < 2; k++) spawnFoe({ type: "ant", hp: boss.max * 0.03 }); } }
    if (B.kind === "heal") boss.hp = Math.min(boss.max, boss.hp + boss.max * 0.015 * dt);
    if (B.kind === "drain") S.n *= 1 - 0.01 * dt;
  }
  if (B) { F.timer -= dt; if (F.timer <= 0) return endFight(false); }
  if (F.health <= 0) return endFight(false);
  F.foes = F.foes.filter((f) => f.hp > 0 || f.flash > 0);
  if (F.queue.every((q) => q.done) && !F.foes.some((f) => f.hp > 0)) endFight(true);
}
function foeAt(x, y) {
  if (!fight) return null;
  for (const f of fight.foes) if (f.hp > 0 && Math.hypot(x - L.scene.x - f.x, y - L.scene.y - (f.y - (f.boss ? 12 : 4))) < (f.boss ? 20 : 10)) return f;
  return null;
}
let snailT = 0, moleT = 0, snailAcc = 0;
function petTick(now) {
  const g = petPos;
  if (hasPet("snail") && g.snail) { snailAcc += [0, 0.5, 0.75, 1, 1.5, 2][petLv("snail")]; while (snailAcc >= 1) { snailAcc--; absorb(L.scene.x + g.snail.x + (Math.random() - 0.5) * 6, L.scene.y + g.snail.y - 8); } }
  if (hasPet("mole") && ++moleT >= 50 - 5 * petLv("mole") && g.mole) {
    moleT = 0;
    const v = Math.max(baseNps() * 60 * (1 + 0.5 * (petLv("mole") - 1)), clickVal() * 20); gain(v);
    sceneFx.push({ mod: BURST, fx: createFx(BURST, { x: L.scene.x + g.mole.x, y: L.scene.y + g.mole.y, palette: GOLD }) });
    ovFx.push({ mod: NUM, fx: createFx(NUM, { x: L.scene.x + g.mole.x - 8, y: L.scene.y + g.mole.y - 14, text: "+" + fmt(v), palette: GOLD }) });
    sfx.pet(3);
  }
  if (hasPet("fox") && truffle && now - truffle.born > 2500 && g.fox && Math.abs(L.scene.x + g.fox.x - truffle.x) < 8) { S.fetched++; collectTruffle(true); }
}
function spawnTruffle(now) {
  const x = L.scene.x + SC.w * (0.1 + Math.random() * 0.8), y = L.scene.y + SC.gy + 26 + Math.random() * Math.max(4, SC.h - SC.gy - 34);
  truffle = { x, y, born: now }; sfx.truffleSpawn();
  nextTruffle = now + truffleGap();
}
let belAcc = 0;
function truffleGap() { let g = (70 + Math.random() * 90) * 1000; if (S.ups.tr2) g /= 2; if (S.perks.nose) g /= 2; g /= 1 + PB().truf; if (won("notruf")) g /= 1.3; if (hasPet("firefly")) g /= 1 + 0.1 + 0.1 * petLv("firefly"); return g; }
let lastTick = Date.now(), sec = 0, saveT = 0;
setInterval(() => {
  const now = Date.now(), dt = Math.min(5, (now - lastTick) / 1000);
  lastTick = now;
  const p = nps(now); gain(p * dt); if (p > S.best) S.best = p;
  if (!truffle && now > nextTruffle && SC.w && !inCh("notruf")) spawnTruffle(now);
  fightTick(dt);
  if (now < S.fxBel) { belAcc += dt * 8; while (belAcc >= 1) { belAcc--; const tf = fight && target(); if (tf) { hitFoe(tf, tapDmg(), true); continue; } absorb(L.scene.x + SC.w * (0.3 + Math.random() * 0.4), L.scene.y + SC.gy - 10 - Math.random() * 20); } }
  sec += dt;
  if (sec >= 1) {
    sec = 0;
    if (S.perks.auto && S.auto) {
      const c = visibleTiers().map((t) => ({ i: t.i, c: unitCost(t.i) })).filter((x) => x.c <= S.n).sort((a, b) => a.c - b.c)[0];
      if (c) buy(c.i, 1, true);
    }
    for (const a of ACH) if (!S.ach[a.id] && a.test()) { S.ach[a.id] = 1; medals.push(a.label); }
    checkChallenge();
    petTick(now);
  }
  saveT += dt;
  if (saveT > 10) { saveT = 0; save(); }
}, 100);
addEventListener("visibilitychange", () => { if (document.hidden) save(); });
addEventListener("pagehide", save);

function start(d) {
  let data = d && d.owned ? d : null;
  if (!data) try { data = JSON.parse(localStorage.getItem(KEY)); } catch {}
  load(data);
  loadVoices();
  document.getElementById("load").remove();
  requestAnimationFrame(frame);
}
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
