/**
 * The base screen shown while docked or landed: a Privateer-style scene (baseScene.ts)
 * whose doors open the service panels (quartermaster on the comms screen, market,
 * shipyard with a turntable preview, contracts, repairs, standing) and the bar, where
 * the barkeep trades gossip; then the story comms channel with animated
 * portraits and reply choices, the jump-gate route menu, the warp drive's
 * status, the sector title card, health bars over ships, the objective tracker
 * with its waypoint, and small prompts. All drawn into the framebuffer with the
 * 3x5 pixel font.
 *
 * Every menu works with the keyboard and the mouse: while drawing, each button and
 * row registers a click region; the next frame's input resolves a click against
 * them (hitAt), so layout lives in one place.
 */
import type { FrameBuffer } from '../render/framebuffer';
import { Camera } from '../render/camera';
import { StackRenderer, makeInstance } from '../render/stack';
import { projectPoint } from '../render/particles';
import { hex, mix, PAL } from '../render/color';
import { worldBeat } from '../render/worldBeat';
import { drawText, drawTextScaled, textWidth, fillRect, shadeRect } from './font';
import { keys, padPrompts, padWords, touchPrompts } from './prompts';
import type { Input } from '../core/input';
import { sfx } from '../audio/sound';
import type { Pilot, Ship, Station, World } from '../game/world';
import { STRAY_LINE, STRAY_REPLIES, storyMark } from '../game/world';
import type { Shout } from '../game/juice';
import { GOODS, STATION_TYPE_NAMES, ST_MILITARY } from '../game/economy';
import { CLASSES, RACES, modelId, topSpeed } from '../game/races';
import { ARMORY_MAX, MAX_TIER, SIZE_NAMES, W_RAIL, fits, gunLine, gunName, gunPrice, paintPrice, resale, stockAt, type Fit } from '../game/outfit';
import { mountCount } from '../game/weapons';
import { loadoutOf, rating, stockLoadout } from '../game/rating';
import { specialOf } from '../game/specials';
import { voxelModelFinish } from '../game/shipModels';
import { FINISH_NAMES, FIN_CHROME, FIN_GOLD, FIN_STOCK } from '../render/metal';
import { CONTACTS, chapterOfStage, clockText, type CoopVotes } from '../game/story';
import { KEYS } from '../game/keys';
import { SECTORS } from '../world/sector';
import { sectorDef } from '../world/surface';
import { REC_TAG_W, drawRecTag, recordingFx } from './recordingFx';
import { Portrait, PH, PW, RACE_LOOKS, contactPortrait, personLook } from './portraits';
import { dash } from './cockpit/pages';
import { TRADER_VOICES, pickLine } from './traderLines';
import { BaseScene, type SceneContext, type ServiceId } from './baseScene';
import { RoomScene, type RoomId } from './roomScene';
import { FIRST_CAPITAL, drawHull } from './scenes/hull';
import { BAR_VOICES, ROUND_COST, barLook, rumour, tradeTip, troubleReport } from './barTalk';
import type { PortVerb } from '../game/port';
import { TIER_NAMES, UPGRADE_NAMES, autoTurrets, upgradeFits, upgradePrice, upgradeStats, type Upgrades } from '../game/outfit';
import { BAYER4, clamp } from '../core/math';
import { interludeLine, jobPos, jobRisk, jobStatus } from '../game/quests';
import type { Mission } from '../game/economy';
import { ARMORS, BATTS, GUNS, battCap, chargeCost, sellsArms } from '../game/gear';

import { BEST_PRIZE, CABINET_COURSES, PLAY_COST, hasArcade, type CabinetCourse } from '../game/arcadePlay';
import { C_FRIGATE } from '../game/races';
import { STARTERS } from './opening';

const INK = hex(PAL.ink), GOLD = hex(PAL.gold), WHITE = hex(PAL.white), CYAN = hex(PAL.cyan), ALERT = hex(PAL.alert), PANEL = hex(PAL.panel);
const DIM = hex(0x6b7288), SEL = hex(0x2a3150), HOVER = hex(0x222842), GREEN = hex(0x8fe08a);
const TABS = ['MARKET', 'SHIPYARD', 'OUTFIT', 'CONTRACTS', 'REPAIR', 'INFO', 'ARMS', 'UPGRADES'];
const TAB_MARKET = 0, TAB_YARD = 1, TAB_OUTFIT = 2, TAB_CONTRACTS = 3, TAB_REPAIR = 4;
/** Keep existing number shortcuts when inserting upgrades beside outfit. */
const TAB_ARMS = 6;
const TAB_UPGRADES = 7;
const BASE_TABS = [0, 1, 2, 3, 4, 5, 6];
const YARD_TABS = [...BASE_TABS.slice(0, TAB_OUTFIT + 1), TAB_UPGRADES, ...BASE_TABS.slice(TAB_OUTFIT + 1)];
const tabsAt = (st: Station): number[] => st.def.yard.length ? YARD_TABS : BASE_TABS;
/** Seconds the base scene takes to dissolve in after docking. */
const FADE_IN = 0.45;
/** Seconds a walk through a door takes (the picture dissolves from one place to the other). */
const DOOR = 0.28;
const ROOM_TAB: Record<RoomId, number> = { market: TAB_MARKET, shipyard: TAB_YARD, contracts: TAB_CONTRACTS, repair: TAB_REPAIR, bar: TAB_MARKET, armory: TAB_ARMS, arcade: TAB_MARKET };
const ROOM_NAME: Record<RoomId, string> = { market: 'THE MARKET', shipyard: 'THE SHIPYARD OFFICE', contracts: 'THE MISSION ROOM', repair: 'THE REPAIR BAY', bar: 'THE BAR', armory: 'THE WEAPONS SHOP', arcade: 'THE ARCADE' };
const ROOM_USE: Record<RoomId, string> = { market: 'TRADE', shipyard: 'SEE THE HULLS', contracts: 'SEE THE CONTRACTS', repair: 'REPAIRS AND FUEL', bar: 'TALK', armory: 'SEE THE GEAR', arcade: 'USE CABINET' };
const THREAT_COLORS = [0x8fe08a, 0xc8e070, 0xf2d36b, 0xff9a4a, 0xff5d5d];
const GATE = hex(0xc890ff);
/** Risk colours, low to severe. */
const RISK = [hex(0x8fe08a), hex(0xf2d36b), hex(0xff9a4a), hex(0xff5d5d)];
/** Ship systems as the target panel lists them once boarders have knocked them out. */
const SYSTEM_SHORT: Record<string, string> = { engines: 'ENG', shields: 'SHD', weapons: 'WPN', reactor: 'RCT', bridge: 'BRG' };

// --------------------------------------------------------------------------------------------
// Pointer and click regions
// --------------------------------------------------------------------------------------------

/** The mouse in framebuffer pixels, and whether the left button was just pressed. */
export interface Pointer {
  x: number;
  y: number;
  click: boolean;
}

interface Hit { x: number; y: number; w: number; h: number; id: string }
const hits: Hit[] = [];
let pointer: Pointer = { x: -100, y: -100, click: false };

/** Start a frame of UI: forget last frame's click regions and note the pointer for hover. */
export function beginUi(ptr: Pointer): void {
  hits.length = 0;
  pointer = ptr;
}

export function over(x: number, y: number, w: number, h: number): boolean {
  return pointer.x >= x && pointer.x < x + w && pointer.y >= y && pointer.y < y + h;
}

/** Register a click region; returns whether the pointer is over it. */
export function region(x: number, y: number, w: number, h: number, id: string): boolean {
  hits.push({ x, y, w, h, id });
  return over(x, y, w, h);
}

/**
 * A pad's buttons for a port screen's own keys (core/gamepad.ts PadReader.extra; docs/controllers.md):
 * at the OUTFIT counter X upgrades (U), Y stores in the armory (R), RT buys a spare (G), LT strips and
 * sells (X). Elsewhere none.
 */
export function dockPadExtras(menu: DockMenu): Record<number, string> {
  if (menu.view === 'panel' && menu.tab === TAB_OUTFIT) return { 2: 'KeyU', 3: 'KeyR', 7: 'KeyG', 6: 'KeyX' };
  return {};
}

/** The port screens with targets only a click reaches, so the pad's pointer may come up (the shipyard's paint and maker arrows, OUTFIT's counter). */
export function dockPointer(menu: DockMenu): boolean {
  return menu.view === 'panel' && (menu.tab === TAB_YARD || menu.tab === TAB_OUTFIT);
}

/** Last frame's click regions (the pad's pointer moves over them: ui/padPointer.ts). */
export function hitRects(): readonly Hit[] {
  return hits;
}

/** By touch a fingertip may land a little off a button: this many pixels round each region still count. */
let slop = 0;
export function setHitSlop(px: number): void {
  slop = px;
}

/** The click region under (x, y) from the last drawn frame (topmost wins), or null; by touch, else the nearest within the slop. */
export function hitAt(x: number, y: number): string | null {
  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i];
    if (x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h) return h.id;
  }
  let best: string | null = null, bestD = slop + 1e-9;
  if (slop > 0)
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i];
      const d = Math.max(h.x - x, 0, x - (h.x + h.w - 1)) + Math.max(h.y - y, 0, y - (h.y + h.h - 1));
      if (d < bestD) { bestD = d; best = h.id; }
    }
  return best;
}

/** A small framed text button; returns its width. */
export function button(fb: FrameBuffer, label: string, x: number, y: number, id: string, color = CYAN, enabled = true): number {
  const w = textWidth(label) + 6, h = 9;
  const hot = region(x, y, w, h, id) && enabled;
  fillRect(fb, x, y, w, h, hot ? hex(0x3a4470) : hex(0x161a2c));
  border(fb, x, y, w, h, enabled ? color : DIM);
  drawText(fb, label, x + 3, y + 2, enabled ? (hot ? WHITE : color) : DIM);
  return w;
}

const CURSOR = [
  'X.......',
  'XX......',
  'XWX.....',
  'XWWX....',
  'XWWWX...',
  'XWWWWX..',
  'XWWWWWX.',
  'XWWWXXXX',
  'XWXWX...',
  'XX.XWX..',
  '....XX..',
];

/** Pixel arrow pointer, drawn over menus. */
export function drawCursor(fb: FrameBuffer, ptr: Pointer): void {
  const x0 = Math.round(ptr.x), y0 = Math.round(ptr.y);
  if (x0 < -8 || y0 < -11) return;
  for (let j = 0; j < CURSOR.length; j++)
    for (let i = 0; i < 8; i++) {
      const ch = CURSOR[j][i];
      if (ch === '.') continue;
      const x = x0 + i, y = y0 + j;
      if (x >= 0 && y >= 0 && x < fb.width && y < fb.height) fb.color[y * fb.width + x] = ch === 'W' ? WHITE : INK;
    }
}

// --------------------------------------------------------------------------------------------
// Shared helpers
// --------------------------------------------------------------------------------------------


function ratingLine(world: World, score: number): string {
  const label = `SHIP RATING ${score}`;
  const goal = world.campaignRuns() ? world.story.goals.find((g) => g.n !== undefined) : undefined;
  if (!goal) return label;
  if (world.story.mirror || world.storyParty().length > 1) {
    return goal.have !== undefined && goal.target !== undefined ? `${label}  CREW ${goal.have} / ${goal.target}` : label;
  }
  return `${label} / ${goal.n}`;
}

function ratingDelta(before: number, after: number): string {
  const delta = after - before;
  return `${delta >= 0 ? '+' : ''}${delta}`;
}

/** Text with a one-pixel ink shadow (every menu's body text). */
export function text(fb: FrameBuffer, t: string, x: number, y: number, c: number): void {
  drawText(fb, t, x, y, c, INK);
}

export function border(fb: FrameBuffer, x: number, y: number, w: number, h: number, c: number): void {
  fillRect(fb, x, y, w, 1, c);
  fillRect(fb, x, y + h - 1, w, 1, c);
  fillRect(fb, x, y, 1, h, c);
  fillRect(fb, x + w - 1, y, 1, h, c);
}

/** Word-wrap to a pixel width (4 px per glyph). */
export function wrap(t: string, width: number): string[] {
  const max = Math.max(8, Math.floor((width + 1) / 4));
  const out: string[] = [];
  let line = '';
  for (const w of t.split(' ')) {
    if ((line ? line.length + 1 : 0) + w.length > max) {
      if (line) out.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out;
}

export function standingWord(v: number): string {
  return v <= -50 ? 'HOSTILE' : v < -15 ? 'UNFRIENDLY' : v < 15 ? 'NEUTRAL' : v < 50 ? 'FRIENDLY' : 'ALLIED';
}

// --------------------------------------------------------------------------------------------
// Dock menu
// --------------------------------------------------------------------------------------------

export class DockMenu {
  /**
   * 'scene': the concourse or landing field, with its doors to click;
   * 'room': inside one of those doors (the market, the mission room, the repair bay, the yard office);
   * 'panel': a service screen (market, shipyard, contracts, repairs, info) over the room;
   * 'bar': in the bar, talking to the barkeep.
   */
  view: 'scene' | 'room' | 'panel' | 'bar' | 'cabinet' = 'scene';
  play: CabinetCourse | null = null;
  starter = 1;
  tab = 0;
  sel = 0;
  yardRace = 0;
  /** OUTFIT tab: the hardpoint being fitted (the stock list uses `sel`). */
  hpSel = 0;
  msg = '';
  msgT = 0;
  private spin = 0;
  private clock = 0;
  private previewCam = new Camera();
  /** The station quartermaster (one portrait per race) and what they are saying. */
  private traders = new Map<number, Portrait>();
  private say = '';
  private sayChars = 0;
  private quip = 0;
  /** The base scene for the station or port the pilot is at. */
  private scene: BaseScene | null = null;
  private sceneOf: Station | null = null;
  /** The room the pilot has walked into (null out on the concourse), and the rooms seen at this port. */
  private room: RoomId | null = null;
  private rooms = new Map<RoomId, RoomScene>();
  private ctx: SceneContext | null = null;
  /** Walking through a door: seconds of dissolve left, from the last picture of the place just left. */
  private door = 0;
  private last = new Uint32Array(0);
  /** Seconds since the base opened (the scene dissolves in). */
  private shown = 0;
  private under = new Uint32Array(0);
  /** Door picked with the keyboard (-1 until a key is used). */
  private spot = -1;
  /** The barkeep (one portrait per race), their line, and the pilot's choice. */
  private keepers = new Map<number, Portrait>();
  private barLine = '';
  private barChars = 0;
  private barSel = 0;
  private barAsked = 0;
  private barTips = 0;
  private barRound = false;
  private barLeave = 0;
  /** The side job the barkeep is pitching right now (the pilot answers yes or no), and how many were turned down. */
  private barOffer: Mission | null = null;
  private barRisk = '';
  private barPassed = 0;

  open(world: World, st: Station): void {
    this.view = 'scene';
    this.play = null;
    this.tab = 0;
    this.sel = 0;
    this.yardRace = 0;
    this.msg = '';
    this.scene = null;
    this.sceneOf = null;
    this.room = null;
    this.rooms.clear();
    this.door = 0;
    this.shown = 0;
    this.spot = -1;
    this.barRound = false;
    this.barLeave = 0;
    this.barOffer = null;
    this.barPassed = 0;
    const v = TRADER_VOICES[st.def.race];
    const standing = world.local.standing[st.def.race];
    this.quip = Math.floor(world.time * 7) + st.index * 3;
    // In a city on a planet's surface the trader says what the city is, and what only it makes.
    const c = st.city;
    if (c) this.speak(c.makes >= 0 ? `${c.blurb} WE MAKE ${GOODS[c.makes]} - NOBODY ELSE DOWN HERE DOES.` : c.blurb);
    else this.speak(pickLine(standing >= 15 ? v.friend : standing < -15 ? v.cold : v.greet, this.quip));
  }

  /** True once the base scene hides the whole view (space need not be drawn under it). */
  get covers(): boolean {
    return this.shown >= FADE_IN;
  }

  private speak(line: string): void {
    this.say = line;
    this.sayChars = 0;
  }

  /** The quartermaster reacts to a deal going through (or not). */
  private react(race: number, ok: boolean, why = ''): void {
    const v = TRADER_VOICES[race];
    // A deal that fell through for want of money gets the trader's remark; any other reason (a hold that is
    // full, cargo promised to a contract...) the trader simply says, so the counter never blames the purse wrongly.
    if (ok || !why || /CREDIT|AFFORD/.test(why)) this.speak(pickLine(ok ? v.deal : v.refuse, ++this.quip));
    else this.speak(`${why}.`);
  }

  private trader(race: number): Portrait {
    let p = this.traders.get(race);
    if (!p) {
      p = new Portrait(personLook(RACE_LOOKS[race], 1));
      this.traders.set(race, p);
    }
    return p;
  }

  private keeper(race: number): Portrait {
    let p = this.keepers.get(race);
    if (!p) {
      p = new Portrait(personLook(barLook(race), 2));
      this.keepers.set(race, p);
    }
    return p;
  }

  private flash(m: string): void {
    if (!m) return;
    this.msg = m;
    this.msgT = 3;
  }

  /** What this base offers: every port trades, hires and repairs; only some build ships. */
  private services(st: Station): ServiceId[] {
    const s: ServiceId[] = ['market'];
    if (st.def.yard.length) s.push('shipyard');
    s.push('contracts', 'repair', 'bar');
    if (hasArcade(st)) s.push('arcade');
    if (sellsArms(st)) s.push('armory');
    return s;
  }

  /**
   * Keyboard, or a click on one of last frame's buttons (`clicked` is its id).
   * Returns true when the pilot launches.
   */
  handle(input: Input, world: World, st: Station, _ptr: Pointer, clicked: string | null): boolean {
    const esc = input.pressed('Escape') || input.pressed('Backspace');
    if (this.view === 'scene') return this.handleScene(input, world, st, clicked, esc);
    if (this.view === 'cabinet') {
      if (esc || clicked === 'cabinet:back') { this.view = 'room'; return false; }
      const n = CABINET_COURSES.length;
      if (input.pressed('KeyW') || input.pressed('ArrowUp')) this.sel = (this.sel + n - 1) % n;
      if (input.pressed('KeyS') || input.pressed('ArrowDown')) this.sel = (this.sel + 1) % n;
      if (world.local.ship.cls >= C_FRIGATE) {
        if (input.pressed('KeyA') || input.pressed('ArrowLeft')) this.starter = (this.starter + STARTERS.length - 1) % STARTERS.length;
        if (input.pressed('KeyD') || input.pressed('ArrowRight') || clicked === 'cabinet:hull') this.starter = (this.starter + 1) % STARTERS.length;
      }
      const pick = CABINET_COURSES.findIndex(course => clicked === `cabinet:${course}`);
      if (pick >= 0) this.sel = pick;
      if (pick >= 0 || input.pressed('Enter') || input.pressed('Space')) {
        if (world.multiplayer) this.flash('CABINET OUT OF ORDER');
        else if (world.local.credits < PLAY_COST) this.flash('NOT ENOUGH CREDITS');
        else { this.play = CABINET_COURSES[this.sel]; this.view = 'room'; }
      }
      return false;
    }
    if (this.view === 'bar') {
      this.handleBar(input, world, st, clicked, esc);
      return false;
    }
    if (this.view === 'room') {
      // In a room: the keeper (ENTER, or a click) opens the service; the door (ESC) leads back out.
      if (esc || clicked === 'room:exit') {
        sfx('uiBack'); this.leave(); }
      else if (this.room && (input.pressed('Enter') || input.pressed('Space') || input.pressed('KeyE') || clicked === 'room:use')) {
        sfx('uiSelect');
        this.view = this.room === 'arcade' ? 'cabinet' : 'panel';
        this.tab = ROOM_TAB[this.room];
        this.sel = 0;
      }
      return false;
    }
    if (esc || clicked === 'back') {
      sfx('uiBack');
      // Step back from the counter; the pilot is still in the room.
      if (this.room) this.view = 'room';
      else this.leave();
      return false;
    }
    const tabs = tabsAt(st);
    const setTab = (t: number) => {
      if (!tabs.includes(t)) return;
      if (t !== this.tab) sfx('uiTab');
      this.tab = t;
      this.sel = 0;
      // The other desks are a few steps away: the room follows the tab.
      const r = (['market', 'shipyard', 'contracts', 'repair', 'armory'] as const).find((q) => ROOM_TAB[q] === (t === TAB_UPGRADES ? TAB_YARD : t));
      if (this.room && r && this.services(st).includes(r)) this.room = r;
    };
    if (input.pressed('KeyQ')) setTab(tabs[(tabs.indexOf(this.tab) + tabs.length - 1) % tabs.length]);
    if (input.pressed('KeyE') || input.pressed('Tab')) setTab(tabs[(tabs.indexOf(this.tab) + 1) % tabs.length]);
    for (let i = 0; i < TABS.length; i++) if (input.pressed(`Digit${i + 1}`)) setTab(i);
    const [kind, arg] = clicked ? clicked.split(':') : ['', ''];
    if (kind === 'tab') setTab(+arg);
    const up = input.pressed('KeyW') || input.pressed('ArrowUp');
    const down = input.pressed('KeyS') || input.pressed('ArrowDown');
    const left = input.pressed('KeyA') || input.pressed('ArrowLeft');
    const right = input.pressed('KeyD') || input.pressed('ArrowRight');
    const enter = input.pressed('Enter') || input.pressed('Space');
    const many = input.down('ShiftLeft') || input.down('ShiftRight') ? 10 : 1;
    const rows = this.tab === TAB_MARKET ? GOODS.length : this.tab === TAB_YARD ? CLASSES.length : this.tab === TAB_UPGRADES ? UPGRADE_NAMES.length : this.tab === TAB_CONTRACTS ? st.missions.length : this.tab === TAB_OUTFIT ? this.outfitStock(world, st).length + world.local.armory.length : this.tab === TAB_ARMS ? GUNS.length + ARMORS.length + BATTS.length : 0;
    const selWas = this.sel;
    if (rows > 0) {
      if (up) this.sel = (this.sel + rows - 1) % rows;
      if (down) this.sel = (this.sel + 1) % rows;
      if (kind === 'row' || kind === 'buy' || kind === 'sell' || kind === 'accept') this.sel = +arg;
      if (this.sel >= rows) this.sel = rows - 1;
    }
    if (this.sel !== selWas) sfx('uiMove');
    const yardWas = this.yardRace;
    /**
     * Something done at the counter, through the world's port actions (game/port.ts): carried out at
     * once in a world of this machine's, asked of the host on a guest. Either way the line flashes
     * and the quartermaster reacts when the result is known.
     */
    const go = (act: 'buy' | 'sell' | 'repair' | 'refuel' | 'accept', verb: PortVerb, ...args: number[]): void => {
      world.port.do(verb, args, (r) => {
        this.flash(r.text);
        this.react(st.def.race, r.ok, r.text);
        // (world fires missionAccept itself)
        if (!r.ok) sfx('uiError');
        else if (act !== 'accept') sfx(act);
      });
    };
    if (this.tab === TAB_MARKET) {
      if (right || enter || kind === 'buy') go('buy', 'buy', this.sel, many);
      if (left || kind === 'sell') go('sell', 'sell', this.sel, many);
    } else if (this.tab === TAB_UPGRADES && st.def.yard.length) {
      if (kind === 'buy' || enter) {
        const next = world.local.ship.upgrades[this.sel] + 1;
        if (!upgradeFits(world.local.ship.cls, this.sel)) { sfx('uiError'); this.flash(`NO TURRET RING ON A ${CLASSES[world.local.ship.cls].name}`); }
        else if (next <= MAX_TIER) go('buy', 'upgradeHull', this.sel, next, world.local.ship.cls);
      }
    } else if (this.tab === TAB_YARD && st.def.yard.length) {
      const n = st.def.yard.length;
      if (left || clicked === 'maker:-1') this.yardRace = (this.yardRace + n - 1) % n;
      if (right || clicked === 'maker:1') this.yardRace = (this.yardRace + 1) % n;
      if (this.yardRace !== yardWas) sfx('uiMove');
      if (enter || clicked === 'buyship') go('buy', 'buyShip', st.def.yard[this.yardRace % n], this.sel);
      if (kind === 'paint') go('buy', 'paint', +arg);
    } else if (this.tab === TAB_OUTFIT) {
      // A/D (or a click) picks the hardpoint, W/S the gun; ENTER buys and fits it, X sells what is fitted.
      const hps = world.local.hardpoints(), hpWas = this.hpSel;
      if (left) this.hpSel = (this.hpSel + hps.length - 1) % Math.max(1, hps.length);
      if (right) this.hpSel = (this.hpSel + 1) % Math.max(1, hps.length);
      if (kind === 'hp') this.hpSel = +arg;
      if (this.hpSel >= hps.length) this.hpSel = 0;
      if (this.hpSel !== hpWas) sfx('uiMove');
      if (this.hpSel !== hpWas) this.sel = 0;
      // The list is the port's stock (what fits this hardpoint), then the spares in the armory.
      const stock = this.outfitStock(world, st), spare = this.sel - stock.length;
      if (enter || kind === 'fit') {
        if (spare >= 0 && world.local.armory[spare]) go('buy', 'fitSpare', this.hpSel, spare);
        else if (spare < 0 && stock[this.sel]) go('buy', 'fitGun', this.hpSel, stock[this.sel].weapon, stock[this.sel].tier);
      }
      if ((input.pressed('KeyG') || clicked === 'spare') && spare < 0 && stock[this.sel]) go('buy', 'buySpare', stock[this.sel].weapon, stock[this.sel].tier);
      if ((input.pressed('Delete') || clicked === 'sellspare') && spare >= 0 && world.local.armory[spare]) go('sell', 'sellSpare', spare);
      if (input.pressed('KeyU') || clicked === 'upgrade') go('buy', 'upgradeGun', this.hpSel);
      if (input.pressed('KeyR') || clicked === 'store') go('sell', 'storeGun', this.hpSel);
      if (input.pressed('KeyX') || clicked === 'strip') go('sell', 'stripGun', this.hpSel);
    } else if (this.tab === TAB_CONTRACTS && (enter || kind === 'accept')) {
      const m = st.missions[this.sel];
      go('accept', 'acceptMission', m ? world.missionId(m) : 0);
    } else if (this.tab === TAB_ARMS) {
      // A row: buy it (at a weapons shop) or, if owned, equip it. F (or the button) tops the battery up.
      const nG = GUNS.length, nA = ARMORS.length;
      // (A click picks a row; a second click on it, ENTER or the button buys or equips it.)
      if (enter || clicked === 'gearbuy' || (kind === 'row' && +arg === selWas)) go('buy', 'gear', this.sel < nG ? 0 : this.sel < nG + nA ? 1 : 2, this.sel < nG ? this.sel : this.sel < nG + nA ? this.sel - nG : this.sel - nG - nA);
      if (input.pressed('KeyF') || clicked === 'recharge') go('refuel', 'recharge');
    } else if (this.tab === TAB_REPAIR && (enter || clicked === 'repair')) {
      go('repair', 'repair');
    } else if (this.tab === TAB_REPAIR && (input.pressed('KeyF') || clicked === 'refuel')) {
      go('refuel', 'refuel');
    }
    return false;
  }

  /** The scene: pick a door with the mouse, 1-6, or A/D and ENTER. */
  private handleScene(input: Input, world: World, st: Station, clicked: string | null, esc: boolean): boolean {
    if (esc) return true;
    const spots = this.scene?.hotspots ?? [];
    const n = spots.length;
    const spotWas = this.spot;
    let go: ServiceId | null = null;
    for (let i = 0; i < n && i < 9; i++) if (input.pressed(`Digit${i + 1}`)) { this.spot = i; go = spots[i].id; }
    if (n) {
      if (input.pressed('KeyA') || input.pressed('ArrowLeft')) this.spot = this.spot < 0 ? 0 : (this.spot + n - 1) % n;
      if (input.pressed('KeyD') || input.pressed('ArrowRight') || input.pressed('Tab')) this.spot = this.spot < 0 ? 0 : (this.spot + 1) % n;
      if ((input.pressed('Enter') || input.pressed('Space')) && this.spot >= 0 && this.spot < n) go = spots[this.spot].id;
    }
    if (this.spot !== spotWas) sfx('uiMove');
    if (clicked && clicked.startsWith('spot:')) go = clicked.slice(5) as ServiceId;
    if (!go) return false;
    if (go === 'launch') return true;
    if (go === 'arcade' && !hasArcade(st)) return false;
    if (go === 'arcade' && world.multiplayer) { this.flash('ARCADE - CABINET OUT OF ORDER'); return false; }
    // Through the door, into the room behind it.
    sfx('door');
    this.room = go;
    this.door = DOOR;
    if (go === 'bar') {
      // The barkeep looks up as you walk in.
      this.view = 'bar';
      this.barSel = 0;
      this.barLeave = 0;
      this.barSay(pickLine((BAR_VOICES[st.def.race] ?? BAR_VOICES[0]).greet, ++this.quip));
      return false;
    }
    this.view = 'room';
    this.tab = ROOM_TAB[go];
    this.sel = 0;
    return false;
  }

  backFromCabinet(record: boolean): void {
    this.view = 'room';
    this.room = 'arcade';
    if (record) this.flash(`NEW BEST! WON ${BEST_PRIZE} CR`);
  }

  /** Back out of the room onto the concourse. */
  private leave(): void {
    sfx('door');
    this.view = 'scene';
    this.room = null;
    this.barOffer = null;
    this.door = DOOR;
  }

  private barSay(line: string): void {
    this.barLine = line;
    this.barChars = 0;
  }

  private barChoices(): string[] {
    if (this.barOffer) return [`I WILL TAKE IT. (${this.barOffer.reward} CR, RISK ${this.barRisk})`, 'NOT THIS ONE.'];
    return ['WHAT IS WORTH HAULING?', 'ANY TROUBLE OUT THERE?', 'HEARD ANYTHING GOOD?', 'ANY WORK GOING?', `A ROUND FOR THE HOUSE (${ROUND_COST} CR)`, 'THANKS. I AM OFF.'];
  }

  /** The bar: W/S or 1-5 or a click to pick what to say; ESC walks out. */
  private handleBar(input: Input, world: World, st: Station, clicked: string | null, esc: boolean): void {
    if (esc) { sfx('uiBack'); this.leave(); return; }
    if (this.barLeave > 0) return;
    const n = this.barChoices().length;
    if (this.barSel >= n) this.barSel = 0;
    const barWas = this.barSel;
    if (input.pressed('KeyW') || input.pressed('ArrowUp')) this.barSel = (this.barSel + n - 1) % n;
    if (input.pressed('KeyS') || input.pressed('ArrowDown')) this.barSel = (this.barSel + 1) % n;
    if (this.barSel !== barWas) sfx('uiMove');
    let pick = -1;
    for (let i = 0; i < n; i++) if (input.pressed(`Digit${i + 1}`)) pick = i;
    if (clicked && clicked.startsWith('bar:')) pick = +clicked.slice(4);
    const typing = this.barChars < this.barLine.length;
    if (input.pressed('Enter') || input.pressed('Space')) {
      // The first press lets the barkeep finish; the next one answers.
      if (typing) this.barChars = this.barLine.length;
      else pick = this.barSel;
    }
    if (clicked === 'barpanel' && typing) this.barChars = this.barLine.length;
    if (pick < 0) return;
    sfx('uiSelect');
    this.barSel = pick;
    const race = st.def.race;
    const v = BAR_VOICES[race] ?? BAR_VOICES[0];
    if (this.barOffer) {
      // A job is on the table: yes or no.
      const offer = this.barOffer;
      this.barOffer = null;
      this.barSel = 0;
      if (pick === 0) {
        world.port.do('takeJob', [world.missionId(offer)], (r) => {
          if (r.text.startsWith('JOB TAKEN')) {
            this.barSay(keys('DONE. IT IS IN YOUR JOURNAL: PRESS J. THE CYAN MARKER WILL TAKE YOU THERE.'));
            this.flash(r.text);
          } else { sfx('uiError'); this.barSay(r.text.startsWith('THREE') ? `${r.text}. FINISH SOMETHING FIRST.` : `${r.text || 'NOT TONIGHT'}.`); }
        });
      } else {
        this.barPassed++;
        this.barSay('SUIT YOURSELF. SOMEONE ELSE WILL TAKE IT.');
      }
    } else if (pick === 0) {
      // Between chapters, every other answer points at the work the story's people have put up.
      const nudge = world.story.interlude?.offer.bar ?? '';
      const n = this.barTips++;
      this.barSay(nudge && n % 2 === 0 ? nudge : `${v.trade} ${tradeTip(world, st, nudge ? n >> 1 : n)}`);
    }
    else if (pick === 1) this.barSay(`${v.trouble} ${troubleReport(world, st)}`);
    else if (pick === 2) this.barSay(rumour(race, this.barAsked++));
    else if (pick === 3) {
      const offer = st.jobs.length ? st.jobs[this.barPassed % st.jobs.length] : null;
      if (offer) {
        this.barOffer = offer;
        this.barSel = 0;
        const risk = jobRisk(world, offer);
        this.barRisk = risk.word;
        this.barSay(`${v.work} ${offer.brief ?? offer.title} (${risk.word} RISK IN YOUR ${world.local.ship.def.name}: ${risk.why})`);
      } else this.barSay(v.noWork);
    } else if (pick === 4) {
      if (this.barRound) { sfx('uiError'); this.barSay('ONE ROUND A VISIT. THEY HAVE WORK IN THE MORNING.'); }
      else world.port.do('buyRound', [ROUND_COST], (r) => {
        if (r.ok) {
          sfx('buy');
          this.barRound = true;
          this.barSay(v.round);
          this.flash(`STANDING WITH ${RACES[race].name} +2`);
        } else { sfx('uiError'); this.barSay(v.broke); }
      });
    } else {
      this.barSay(v.bye);
      this.barLeave = 1.3;
    }
  }

  /** `busy`: a story contact is talking over the scene, so the doors and the service row wait. */
  draw(fb: FrameBuffer, world: World, st: Station, stacks: StackRenderer, dt: number, busy = false): void {
    this.spin += dt * 0.7;
    this.clock += dt;
    this.shown += dt;
    this.msgT = Math.max(0, this.msgT - dt);
    this.sayChars = Math.min(this.say.length, this.sayChars + dt * 42);
    this.barChars = Math.min(this.barLine.length, this.barChars + dt * 46);
    if (this.barLeave > 0) {
      this.barLeave -= dt;
      if (this.barLeave <= 0) this.leave();
    }
    const W = fb.width, H = fb.height;
    // Keep what is on screen now: the scene dissolves in over it.
    const fading = this.shown < FADE_IN;
    if (fading) {
      if (this.under.length !== fb.color.length) this.under = new Uint32Array(fb.color.length);
      this.under.set(fb.color);
    }
    if (!this.scene || this.sceneOf !== st || !this.ctx) {
      this.ctx = {
        // (A city on a planet's surface is a planet port: its landscape is the planet's.)
        kind: st.planet || st.city ? 'planet' : 'station',
        type: st.def.type,
        race: st.def.race,
        planetKind: st.planet?.kind ?? (st.city ? world.surface?.def.kind : undefined),
        atmo: st.planet?.atmo ?? (st.city ? world.surface?.def.atmo : undefined),
        seed: 5 + st.index * 97 + world.sectorIndex * 1009,
        name: st.def.name,
        services: this.services(st),
        hull: { race: world.local.ship.race, cls: world.local.ship.cls },
      };
      this.scene = new BaseScene(this.ctx, W, H);
      this.sceneOf = st;
      this.rooms.clear();
    }
    // A ship bought at the yard: the repair bay is laid out again for the new hull.
    const own = world.local.ship;
    if (this.ctx.hull?.race !== own.race || this.ctx.hull?.cls !== own.cls) {
      this.ctx = { ...this.ctx, hull: { race: own.race, cls: own.cls } };
      this.rooms.clear();
    }
    // Inside a door: that room, in this port's own style (built the first time the pilot walks in).
    let inside: RoomScene | null = null;
    if (this.room && this.view !== 'scene') {
      inside = this.rooms.get(this.room) ?? null;
      if (!inside) {
        inside = new RoomScene(this.ctx, this.room, W, H);
        this.rooms.set(this.room, inside);
      }
    }
    const scene = this.scene;
    const spots = scene.hotspots;
    if (world.multiplayer) {
      const door = spots.find(s => s.id === 'arcade');
      if (door) door.label = 'CABINET OUT OF ORDER';
    }
    // The bottom row of service buttons mirrors the doors (and lights the same door).
    const labels = spots.map((h, i) => `${i + 1} ${h.id === 'launch' ? 'LAUNCH' : h.id === 'repair' ? 'REPAIR' : h.id.toUpperCase()}`);
    const total = labels.reduce((a, l) => a + textWidth(l) + 6, 0) + (labels.length - 1) * 4;
    const barY = H - 11;
    let lit: ServiceId | null = null;
    if (this.view === 'scene' && !busy) {
      let bx = Math.floor((W - total) / 2);
      for (let i = 0; i < spots.length; i++) {
        const w = textWidth(labels[i]) + 6;
        if (over(bx, barY, w, 9) || over(spots[i].x, spots[i].y, spots[i].w, spots[i].h)) { lit = spots[i].id; this.spot = i; }
        bx += w + 4;
      }
      if (!lit && this.spot >= 0 && this.spot < spots.length) lit = spots[this.spot].id;
    }
    let roomLit: 'use' | 'exit' | null = null;
    if (inside) {
      if (this.view === 'room' && !busy)
        for (const h of inside.hotspots) if (over(h.x, h.y, h.w, h.h)) roomLit = h.id;
      // The repair bay has the pilot's ship up on the lift (or a capital hull moored outside its window).
      const sv = inside.shipView;
      inside.draw(fb, this.clock, dt, roomLit, busy || this.view !== 'room', sv ? (f) => drawHull(f, stacks, this.previewCam, own.race, own.cls, sv) : undefined);
    } else {
      scene.draw(fb, this.clock, dt, lit);
      this.drawParked(fb, world, stacks, scene.shipSpot);
    }

    if (this.view === 'cabinet') {
      const w = 208, h = 111, x = Math.floor((W - w) / 2), y = Math.floor((H - h) / 2);
      fillRect(fb, x, y, w, h, PANEL);
      border(fb, x, y, w, h, CYAN);
      text(fb, 'STARHAND DELUXE', x + 8, y + 7, GOLD);
      text(fb, `PLAY ${PLAY_COST} CR   WALLET ${world.local.credits} CR`, x + 8, y + 19, WHITE);
      const heavy = own.cls >= C_FRIGATE, hull = heavy ? STARTERS[this.starter] : own;
      const name = `${RACES[hull.race].name} ${CLASSES[hull.cls].name}`.toUpperCase();
      if (heavy) button(fb, `< ${name} >`, x + 8, y + 30, 'cabinet:hull', CYAN);
      else text(fb, name, x + 8, y + 32, CYAN);
      text(fb, 'LESSON', x + 8, y + 46, WHITE);
      text(fb, 'PERSONAL BEST', x + 107, y + 46, WHITE);
      CABINET_COURSES.forEach((course, i) => {
        const row = y + 57 + 12 * i;
        const score = world.arcadeScores[course];
        button(fb, `${i === this.sel ? '>' : ' '} ${course.toUpperCase()}`, x + 8, row, `cabinet:${course}`, i === this.sel ? GOLD : CYAN);
        text(fb, score === undefined ? '---' : String(score), x + 107, row + 2, GOLD);
      });
      button(fb, 'BACK', x + 8, y + 96, 'cabinet:back');
      text(fb, `NEW BEST WINS ${BEST_PRIZE} CR`, x + 76, y + 98, GOLD);
    } else if (this.view === 'panel') {
      // The service screen, over the dimmed scene.
      for (let y = 0; y < H; y++) for (let x = y & 1; x < W; x += 2) fb.color[y * W + x] = INK;
      this.drawPanel(fb, world, st, stacks, dt);
    } else {
      this.drawHeader(fb, world, st);
      if ((this.view === 'scene' || this.view === 'room') && busy) {
        // (The comms panel has the bottom of the screen.)
      } else if (this.view === 'room' && inside && this.room) {
        for (const h of inside.hotspots) region(h.x, h.y, h.w, h.h, `room:${h.id}`);
        fillRect(fb, 0, barY - 2, W, 13, hex(0x0c0e18));
        fillRect(fb, 0, barY - 3, W, 1, hex(0x2a3150));
        text(fb, ROOM_NAME[this.room], 5, barY + 2, hex(RACES[st.def.race].color));
        const use = keys(`ENTER ${ROOM_USE[this.room]}`), out = keys('ESC BACK OUT');
        const uw = textWidth(use) + 6, ow = textWidth(out) + 6;
        let bx = Math.max(textWidth(ROOM_NAME[this.room]) + 14, Math.floor((W - uw - ow - 4) / 2));
        const w1 = button(fb, use, bx, barY, 'room:use', roomLit === 'use' ? WHITE : GOLD);
        if (roomLit === 'use') border(fb, bx, barY, w1, 9, WHITE);
        bx += w1 + 4;
        const w2 = button(fb, out, bx, barY, 'room:exit', CYAN);
        if (roomLit === 'exit') border(fb, bx, barY, w2, 9, WHITE);
      } else if (this.view === 'scene') {
        for (const h of spots) region(h.x, h.y, h.w, h.h, `spot:${h.id}`);
        fillRect(fb, 0, barY - 2, W, 13, hex(0x0c0e18));
        fillRect(fb, 0, barY - 3, W, 1, hex(0x2a3150));
        let bx = Math.floor((W - total) / 2);
        for (let i = 0; i < spots.length; i++) {
          const on = spots[i].id === lit;
          const w = button(fb, labels[i], bx, barY, `spot:${spots[i].id}`, spots[i].id === 'launch' ? CYAN : on ? WHITE : GOLD);
          if (on) border(fb, bx, barY, w, 9, WHITE);
          bx += w + 4;
        }
      } else this.drawBar(fb, st, dt);
    }
    if (this.msgT > 0) {
      // Under the service panel, or under the header strip of the scene.
      const ph0 = Math.min(H - 34, 210), py0 = Math.floor((H - ph0) / 2) + 6;
      const mw = textWidth(this.msg) + 8, mx = Math.floor((W - mw) / 2), my = this.view === 'panel' ? Math.min(H - 9, py0 + ph0 + 2) : 25;
      fillRect(fb, mx, my, mw, 9, hex(0x0c0e18));
      text(fb, this.msg, mx + 4, my + 2, GOLD);
    }
    // Walking through a door: dissolve from the last picture of where the pilot was.
    if (this.last.length !== fb.color.length) { this.last = new Uint32Array(fb.color.length); this.door = 0; }
    if (this.door > 0 && !fading) {
      this.door -= dt;
      const a = 1 - Math.max(0, this.door) / DOOR;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) if (BAYER4[((y & 3) << 2) | (x & 3)] >= a) fb.color[y * W + x] = this.last[y * W + x];
    } else this.last.set(fb.color);
    if (fading) {
      // Ordered dissolve from the view outside to the scene.
      const a = this.shown / FADE_IN;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) if (BAYER4[((y & 3) << 2) | (x & 3)] >= a) fb.color[y * W + x] = this.under[y * W + x];
    }
  }

  /** Name, owner, standing and the pilot's purse along the top of the scene. */
  private drawHeader(fb: FrameBuffer, world: World, st: Station): void {
    const W = fb.width;
    const race = RACES[st.def.race];
    const standing = Math.round(world.local.standing[st.def.race]);
    fillRect(fb, 0, 0, W, 21, hex(0x0c0e18));
    fillRect(fb, 0, 21, W, 1, hex(race.color));
    text(fb, st.def.name, 5, 4, GOLD);
    const kind = st.city ? `${race.name} CITY ON ${world.surface?.def.planet ?? ''}` : st.planet ? `${race.name} SURFACE PORT` : `${race.name} ${STATION_TYPE_NAMES[st.def.type]}`;
    text(fb, kind, 5 + textWidth(st.def.name) + 8, 4, hex(race.color));
    text(fb, `STANDING ${standing >= 0 ? '+' : ''}${standing} ${standingWord(standing)}`, 5, 12, DIM);
    const p = world.local.ship;
    const purse = `CR ${world.local.credits}  HOLD ${world.local.cargoUsed()}/${p.def.cargo}`;
    text(fb, purse, W - 5 - textWidth(purse), 4, WHITE);
    const hull = `HULL ${Math.max(0, Math.round(p.hull))}/${p.hullMax}`;
    text(fb, hull, W - 5 - textWidth(hull), 12, p.hull >= p.hullMax ? GREEN : p.hull < p.hullMax * 0.4 ? ALERT : GOLD);
  }

  /** The pilot's own ship, parked on the pad (or, a capital hull, moored outside: see drawMoored). */
  private drawParked(fb: FrameBuffer, world: World, stacks: StackRenderer, spot: { x: number; y: number; w: number; h: number } | null): void {
    if (!spot) return;
    const p = world.local.ship;
    if (p.cls >= FIRST_CAPITAL) { this.drawMoored(fb, stacks, p.race, p.cls, spot); return; }
    drawHull(fb, stacks, this.previewCam, p.race, p.cls, { spot, zoom: 0, clip: null });
  }

  /**
   * A capital hull is far too big for the repair bay's pit: she is moored outside, and the bay's big screen over the
   * pit shows her out there from the berth camera, all of her with stars around her (as the repair bay's window does).
   */
  private drawMoored(fb: FrameBuffer, stacks: StackRenderer, race: number, cls: number, spot: { x: number; y: number; w: number; h: number }): void {
    const W = fb.width, H = fb.height;
    const x = Math.max(2, spot.x - 4), y = Math.max(2, spot.y - 10);
    const w = Math.min(W - 2 - x, spot.w + 8), h = Math.min(H - 2 - y, spot.h + 14);
    fillRect(fb, x - 1, y - 1, w + 2, h + 2, INK);
    fillRect(fb, x, y, w, h, hex(0x4a505e));
    border(fb, x + 1, y + 1, w - 2, h - 2, hex(0x262a34));
    const inner = { x: x + 3, y: y + 3, w: w - 6, h: h - 6 };
    fillRect(fb, inner.x, inner.y, inner.w, inner.h, hex(0x070a18));
    // Stars, the same every frame.
    let s = (inner.w * 73856093) ^ (inner.h * 19349663);
    const rnd = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0, n = Math.round((inner.w * inner.h) / 45); i < n; i++)
      fillRect(fb, inner.x + Math.floor(rnd() * inner.w), inner.y + Math.floor(rnd() * inner.h), 1, 1, rnd() < 0.2 ? hex(0xd8e4ff) : hex(0x5a6488));
    drawHull(fb, stacks, this.previewCam, race, cls, { spot: inner, zoom: 0, clip: inner, fit: 0.8 });
    drawText(fb, 'BERTH CAM', inner.x + 3, inner.y + 2, hex(0x6ff3ff));
  }

  /** Talking to the barkeep: their line, then what the pilot can say. */
  private drawBar(fb: FrameBuffer, st: Station, dt: number): void {
    const W = fb.width, H = fb.height;
    const race = RACES[st.def.race];
    const rc = hex(race.color);
    const pw = Math.min(W - 8, 340);
    const tx = PW + 10;
    const lines = wrap(this.barLine, pw - tx - 6);
    const opts = this.barChoices();
    const ph = Math.max(PH + 8, 12 + lines.length * 7 + 5 + opts.length * 9 + 4);
    const px = Math.floor((W - pw) / 2), py = H - ph - 3;
    fillRect(fb, px, py, pw, ph, hex(0x0c0e18));
    border(fb, px, py, pw, ph, rc);
    region(px, py, pw, ph, 'barpanel');
    this.keeper(st.def.race).draw(fb, px + 4, py + 4, rc, dt, this.clock, this.barLine, this.barChars);
    text(fb, `${race.name} BARKEEP`, px + tx, py + 4, rc);
    const hint = keys('ESC LEAVE');
    text(fb, hint, px + pw - 5 - textWidth(hint), py + 4, DIM);
    let left = Math.floor(this.barChars);
    lines.forEach((l, i) => {
      const part = l.slice(0, Math.max(0, left));
      left -= l.length + 1;
      if (part) text(fb, part, px + tx, py + 12 + i * 7, hex(0xe8dcc0));
    });
    const oy = py + 12 + lines.length * 7 + 5;
    opts.forEach((o, i) => {
      const y = oy + i * 9;
      const used = !this.barOffer && i === 4 && this.barRound;
      const hot = region(px + tx - 2, y - 2, pw - tx - 4, 9, `bar:${i}`);
      const sel = i === this.barSel;
      if (sel || hot) fillRect(fb, px + tx - 2, y - 2, pw - tx - 4, 9, sel ? SEL : HOVER);
      text(fb, `${i + 1}  ${o}`, px + tx + 1, y, used ? DIM : sel ? WHITE : hot ? hex(0xd8dcec) : hex(0xb8c0d8));
    });
  }

  /** The service screen: quartermaster, tabs, and the tab's page. */
  private drawPanel(fb: FrameBuffer, world: World, st: Station, stacks: StackRenderer, dt: number): void {
    const W = fb.width, H = fb.height;
    const pw = Math.min(W - 12, 330), ph = Math.min(H - 34, 210);
    const px = Math.floor((W - pw) / 2), py = Math.floor((H - ph) / 2) + 6;
    fillRect(fb, px, py, pw, ph, hex(0x0f111c));
    region(px, py, pw, ph, 'panel'); // swallow clicks on the panel's empty space
    shadeRect(fb, px + 2, py + 2, pw - 4, 35, PANEL);
    border(fb, px, py, pw, ph, GOLD);
    const race = RACES[st.def.race];
    const standing = Math.round(world.local.standing[st.def.race]);
    // The quartermaster, live on the station comms screen.
    this.trader(st.def.race).draw(fb, px + 4, py + 4, hex(race.color), dt, this.clock, this.say, this.sayChars);
    const lx = px + PW + 10;
    text(fb, st.def.name, lx, py + 5, GOLD);
    const sub = st.city ? `${race.name} CITY - ${STATION_TYPE_NAMES[st.def.type]}` : st.planet ? `${race.name} SURFACE PORT` : `${race.name} ${STATION_TYPE_NAMES[st.def.type]}`;
    text(fb, sub, px + pw - 6 - textWidth(sub), py + 5, hex(race.color));
    text(fb, `STANDING ${standing >= 0 ? '+' : ''}${standing} ${standingWord(standing)}`, lx, py + 13, DIM);
    const hold = `CR ${world.local.credits}  HOLD ${world.local.cargoUsed()}/${world.local.ship.def.cargo}`;
    text(fb, hold, px + pw - 6 - textWidth(hold), py + 13, WHITE);
    const said = this.say.slice(0, Math.floor(this.sayChars));
    if (said) text(fb, `"${said}${said.length < this.say.length ? '' : '"'}`, lx, py + 21, hex(0xe8dcc0));
    // Tabs (clickable).
    let tx = lx + 2;
    for (const i of tabsAt(st)) {
      const w = textWidth(TABS[i]) + 6;
      const hot = region(tx - 2, py + 28, w, 9, `tab:${i}`);
      if (i === this.tab || hot) fillRect(fb, tx - 2, py + 28, w, 9, i === this.tab ? SEL : HOVER);
      drawText(fb, TABS[i], tx + 1, py + 30, i === this.tab ? WHITE : hot ? hex(0xb8c0d8) : DIM);
      tx += w + 2;
    }
    text(fb, keys('Q/E'), px + pw - 6 - textWidth(keys('Q/E')), py + 30, DIM);
    fillRect(fb, px + 4, py + 38, pw - 8, 1, DIM);
    const cy = py + 42;
    if (this.tab === TAB_MARKET) this.drawMarket(fb, world, st, px, cy, pw);
    else if (this.tab === TAB_YARD) this.drawYard(fb, world, st, px, cy, pw, ph, stacks);
    else if (this.tab === TAB_CONTRACTS) this.drawContracts(fb, world, st, px, cy, pw);
    else if (this.tab === TAB_REPAIR) this.drawRepair(fb, world, st, px, cy, pw, ph, stacks);
    else if (this.tab === TAB_OUTFIT) this.drawOutfit(fb, world, st, px, cy, pw, ph);
    else if (this.tab === TAB_UPGRADES) this.drawUpgrades(fb, world, px, cy, pw, ph);
    else if (this.tab === TAB_ARMS) this.drawArms(fb, world, st, px, cy, pw);
    else this.drawInfo(fb, world, st, px, cy, pw);
    // Footer.
    const foot = keys(this.tab === TAB_MARKET ? 'CLICK OR W/S + D BUY / A SELL  SHIFT X10' : this.tab === TAB_YARD ? 'W/S HULL  A/D MAKER  ENTER BUY' : this.tab === TAB_UPGRADES ? 'W/S SYSTEM  ENTER BUY' : this.tab === TAB_CONTRACTS ? 'CLICK OR W/S + ENTER ACCEPT' : this.tab === TAB_REPAIR ? 'ENTER REPAIR   F REFUEL' : this.tab === TAB_OUTFIT ? 'A/D HARDPOINT  W/S GUN  ENTER FIT  U UPGRADE' : this.tab === TAB_ARMS ? 'CLICK OR W/S + ENTER BUY/EQUIP   F RECHARGE' : '');
    text(fb, foot, px + 6, py + ph - 10, DIM);
    const bl = keys('BACK (ESC)');
    button(fb, bl, px + pw - 10 - textWidth(bl), py + ph - 12, 'back', CYAN);
  }

  /** A selectable list row: highlight for the selection or the pointer, and a click region. */
  private row(fb: FrameBuffer, i: number, x: number, y: number, w: number, h: number): { sel: boolean; hot: boolean } {
    const hot = region(x, y, w, h, `row:${i}`);
    const sel = i === this.sel;
    if (sel || hot) fillRect(fb, x, y, w, h, sel ? SEL : HOVER);
    return { sel, hot };
  }

  /** A hull on a slowly turning table inside a framed box. */
  private turntable(fb: FrameBuffer, stacks: StackRenderer, id: string, bx: number, by: number, bw: number, bh: number, finish = FIN_STOCK): void {
    fillRect(fb, bx, by, bw, bh, hex(0x0b0d18));
    border(fb, bx, by, bw, bh, DIM);
    const model = voxelModelFinish(id, finish);
    if (!model) return;
    const cam = this.previewCam;
    cam.set({ tx: 0, ty: 0, tz: 0, yaw: this.spin, pitch: 0.55, fov: 0, zoom: (Math.min(bw, bh) * 0.85) / Math.max(20, model.radius * 2) });
    cam.update(fb.width, fb.height);
    cam.cx = bx + bw / 2;
    cam.cy = by + bh / 2;
    // Clear depth inside the box so the hull draws on top of the menu.
    for (let yy = by + 1; yy < by + bh - 1; yy++) fb.depth.fill(Infinity, yy * fb.width + bx + 1, yy * fb.width + bx + bw - 1);
    const inst = makeInstance(model, 65000);
    inst.z = 0;
    const saved = stacks.camera;
    stacks.camera = cam;
    stacks.draw(inst);
    stacks.camera = saved;
  }

  /**
   * The market: prices here against what the good goes for around the sector (green is a
   * good deal for the pilot, red a bad one), and under the table where the selected good
   * is cheapest, who pays most, and what the units in the hold cost.
   */
  private drawMarket(fb: FrameBuffer, world: World, st: Station, px: number, y: number, pw: number): void {
    const s = world.local.standing[st.def.race];
    const wide = pw >= 320;
    const cols = [px + 8, px + pw * 0.3, px + pw * 0.46, px + pw * 0.62, px + pw * 0.7];
    const head = ['GOOD', wide ? 'BUY  VS AVG' : 'BUY', wide ? 'SELL VS AVG' : 'SELL', 'STOCK', 'HOLD'];
    head.forEach((h, i) => text(fb, h, Math.floor(cols[i]), y, DIM));
    const bx = Math.floor(px + pw * 0.75);
    const BAD = hex(0xff7a6a);
    const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;
    for (let i = 0; i < GOODS.length; i++) {
      const ry = y + 11 + i * 11;
      const { sel } = this.row(fb, i, px + 5, ry - 2, bx - px - 8, 9);
      const c = sel ? WHITE : hex(0xb8c0d8);
      const ps = world.priceStats(world.local, i);
      const buy = st.market.buyPrice(i, s), sell = st.market.sellPrice(i, s);
      // Below the sector's average is a good price to buy at; above it, a good price to sell at.
      const db = ps.avgBuy ? (buy - ps.avgBuy) / ps.avgBuy : 0;
      const ds = ps.avgSell ? (sell - ps.avgSell) / ps.avgSell : 0;
      const cb = db <= -0.07 ? GREEN : db >= 0.07 ? BAD : c;
      const cs = ds >= 0.07 ? GREEN : ds <= -0.07 ? BAD : c;
      text(fb, GOODS[i], Math.floor(cols[0]), ry, i === 4 ? hex(0xff9a7a) : c);
      text(fb, `${buy}`, Math.floor(cols[1]), ry, cb);
      text(fb, `${sell}`, Math.floor(cols[2]), ry, cs);
      if (wide) {
        text(fb, pct(db), Math.floor(cols[1]) + 17, ry, cb === c ? DIM : cb);
        text(fb, pct(ds), Math.floor(cols[2]) + 17, ry, cs === c ? DIM : cs);
      }
      text(fb, `${st.market.stock[i]}`, Math.floor(cols[3]), ry, c);
      text(fb, `${world.local.cargo[i]}`, Math.floor(cols[4]), ry, world.local.cargo[i] ? GOLD : DIM);
      const w = button(fb, 'BUY', bx, ry - 2, `buy:${i}`, GREEN, st.market.stock[i] > 0);
      button(fb, 'SELL', bx + w + 3, ry - 2, `sell:${i}`, GOLD, world.local.cargo[i] > 0);
    }
    // The selected good, spelled out.
    const g = Math.min(this.sel, GOODS.length - 1);
    const ps = world.priceStats(world.local, g);
    const buy = st.market.buyPrice(g, s), sell = st.market.sellPrice(g, s);
    let ly = y + 11 + GOODS.length * 11 + 3;
    const line = (t: string, c: number) => {
      for (const l of wrap(t, pw - 16)) {
        text(fb, l, px + 8, ly, c);
        ly += 7;
      }
    };
    line(`${GOODS[g]}: AROUND ${world.sector.name} IT AVERAGES ${Math.round(ps.avgBuy)} TO BUY AND ${Math.round(ps.avgSell)} TO SELL.`, DIM);
    const where: string[] = [];
    if (ps.cheapest) where.push(`CHEAPEST AT ${ps.cheapest.name} (${ps.cheapest.price}).`);
    if (ps.best) where.push(`${ps.best.name} PAYS MOST (${ps.best.price}).`);
    if (where.length) line(where.join(' '), DIM);
    if (world.local.cargo[g] > 0) {
      const paid = Math.round(world.local.paidFor(g));
      const gain = sell - paid;
      line(`IN YOUR HOLD: ${world.local.cargo[g]}, ${paid > 0 ? `BOUGHT AT ${paid} EACH` : 'WHICH COST YOU NOTHING'}. SELLING HERE ${gain >= 0 ? 'MAKES' : 'LOSES'} ${Math.abs(gain)} EACH.`, gain >= 0 ? GREEN : BAD);
      // What a delivery contract needs is kept back from the counter: say so before a SELL is refused.
      const kept = Math.min(world.local.cargo[g], world.promised(world.local, g));
      if (kept > 0) line(`${kept} PROMISED TO A CONTRACT (SEE THE JOURNAL): ${world.local.cargo[g] - kept} FREE TO SELL.`, hex(0xffb04a));
    } else if (ps.best && st.market.stock[g] > 0) {
      const gain = ps.best.price - buy;
      line(gain > 0 ? `BUY HERE, SELL AT ${ps.best.name}: +${gain} EACH.` : 'NO PROFIT IN BUYING THIS HERE.', gain > 0 ? GREEN : DIM);
    }
  }

  private drawYard(fb: FrameBuffer, world: World, st: Station, px: number, y: number, pw: number, ph: number, stacks: StackRenderer): void {
    const skimmer = world.storySkimmer(), score = rating(loadoutOf(world.local.ship, skimmer));
    const label = ratingLine(world, score);
    text(fb, label, px + pw - 8 - textWidth(label), y, GOLD);
    if (!st.def.yard.length) {
      text(fb, st.planet ? 'NO SHIPYARD AT THIS PORT.' : 'NO SHIPYARD AT THIS STATION.', px + 8, y + 4, DIM);
      const yards = world.stations.filter((s) => s.def.yard.length).map((s) => s.def.name);
      const hint = yards.length ? `IN ${world.sector.name}, TRY ${yards.join(', ')}.` : `NO SHIPYARDS IN ${world.sector.name}.`;
      wrap(hint, pw - 16).forEach((l, i) => text(fb, l, px + 8, y + 14 + i * 8, DIM));
      return;
    }
    const race = st.def.yard[this.yardRace % st.def.yard.length];
    // Maker selector: < RACE HULLS >, both arrows clickable.
    const rname = `${RACES[race].name} HULLS`;
    const lw = button(fb, '<', px + 6, y - 2, 'maker:-1', hex(RACES[race].color), st.def.yard.length > 1);
    text(fb, rname, px + 6 + lw + 4, y, hex(RACES[race].color));
    button(fb, '>', px + 6 + lw + 8 + textWidth(rname), y - 2, 'maker:1', hex(RACES[race].color), st.def.yard.length > 1);
    const listW = Math.floor(pw * 0.52);
    for (let i = 0; i < CLASSES.length; i++) {
      const c = CLASSES[i];
      const ry = y + 11 + i * 8;
      const { sel } = this.row(fb, i, px + 5, ry - 2, listW, 8);
      const owned = world.local.ship.race === race && world.local.ship.cls === i;
      const cost = c.price - world.local.tradeIn();
      const col = owned ? GREEN : cost > world.local.credits ? DIM : sel ? WHITE : hex(0xb8c0d8);
      text(fb, c.name, px + 8, ry, col);
      const pr = owned ? 'OWNED' : `${c.price}  ${ratingDelta(score, rating(stockLoadout(race, i, world.models.player, skimmer)))}`;
      text(fb, pr, px + listW - textWidth(pr), ry, col);
    }
    // What every hull of this maker carries: the race's special.
    const sp = specialOf(race), spY = y + 11 + CLASSES.length * 8 + 4;
    const footer = y + ph - 54;
    if (spY + 6 < footer) {
      text(fb, keys(`Z  ${sp.name}`, 'flight'), px + 8, spY, hex(RACES[race].color));
      const lines = clamp(Math.floor((footer - spY - 8) / 7), 0, 2);
      wrap(sp.line, listW - 8).slice(0, lines).forEach((l, i) => text(fb, l, px + 8, spY + 8 + i * 7, DIM));
    }
    // Turntable preview + stats of the selected hull.
    const me = world.local.ship, owned = me.race === race && me.cls === this.sel;
    const c = owned ? me.def : CLASSES[this.sel];
    const bx = px + listW + 10, bw = pw - listW - 16, by = y + 9, bh = clamp(ph - 131, 4, 64);
    // Shown in the pilot's own paint, which goes onto any hull they buy.
    this.turntable(fb, stacks, modelId(race, this.sel), bx, by, bw, bh, world.local.ship.finish);
    let sy = by + bh + 3;
    const stat = (k: string, v: string) => { text(fb, k, bx, sy, DIM); text(fb, v, bx + bw - textWidth(v), sy, WHITE); sy += 7; };
    stat('HULL/SHLD', `${c.hull}/${c.shield}`);
    const turrets = mountCount(this.sel);
    stat('ARMAMENT', turrets ? `${turrets} TURRETS${this.sel === 8 ? ' + WING' : ''}` : `${c.guns} GUNS ${c.missiles} MSL`);
    stat('LENGTH/SPEED', `${c.length}/${Math.round(topSpeed(c))}`);
    stat('CARGO', `${c.cargo}`);
    stat('TRADE-IN', `${world.local.tradeIn()}`);
    // (The systems fitted to the hull flown now are paid back at half, as its guns are.)
    const systems = world.local.systemsResale();
    if (systems > 0) stat('  OF IT SYSTEMS', `${systems}`);
    button(fb, owned ? 'OWNED' : 'BUY HULL', bx, sy + 1, 'buyship', GOLD, !owned && c.price - world.local.tradeIn() <= world.local.credits);
    if (!owned) text(fb, 'SYSTEMS START STOCK', bx + 40, sy + 3, GOLD);
    // The paint shop, for the hull the pilot flies now: GOLD, CHROME, or back to stock.
    const py = sy + 13;
    if (py + 16 > footer) return;
    const COLORS = [hex(0xb8c0d8), hex(0xf0c444), hex(0xdfe6ef)];
    let x = bx;
    for (const f of [FIN_GOLD, FIN_CHROME, FIN_STOCK]) {
      const label = f === FIN_STOCK ? 'STOCK PAINT' : FINISH_NAMES[f];
      x += button(fb, label, x, py, `paint:${f}`, COLORS[f], me.finish !== f && paintPrice(f, me.cls) <= world.local.credits) + 3;
    }
    const price = [FIN_GOLD, FIN_CHROME].map((f) => `${FINISH_NAMES[f]} ${me.finish === f ? '(YOURS)' : paintPrice(f, me.cls)}`).join('  ');
    text(fb, price, bx, py + 11, DIM);
  }

  private drawUpgrades(fb: FrameBuffer, world: World, px: number, y: number, pw: number, ph: number): void {
    const { ship, credits } = world.local;
    const kit = loadoutOf(ship, world.storySkimmer()), score = rating(kit);
    const label = ratingLine(world, score);
    text(fb, label, px + pw - 8 - textWidth(label), y, GOLD);
    text(fb, `YOUR ${ship.def.name}`, px + 8, y, GOLD);
    const here = upgradeStats(ship.cls, ship.upgrades);
    const step = Math.min(34, Math.floor((ph - 69) / UPGRADE_NAMES.length));
    for (let i = 0; i < UPGRADE_NAMES.length; i++) {
      const fitsHull = upgradeFits(ship.cls, i);
      const level = ship.upgrades[i], next = level + 1, top = level === MAX_TIER;
      const levels: Upgrades = [...ship.upgrades];
      if (!top) levels[i] = next;
      const after = upgradeStats(ship.cls, levels);
      const ry = y + 12 + i * step;
      const { sel } = this.row(fb, i, px + 5, ry - 2, pw - 10, step - 2);
      const mk = TIER_NAMES[level] || 'STOCK';
      text(fb, fitsHull ? `${UPGRADE_NAMES[i]}   ${mk}${top ? '  (MAX)' : ' > ' + TIER_NAMES[next]}` : UPGRADE_NAMES[i], px + 8, ry, !fitsHull ? DIM : sel ? WHITE : CYAN);
      const change = (a: number, b: number, digits = 0): string => a.toFixed(digits) + (top ? '' : '>' + b.toFixed(digits));
      const figures = i === 0 ? `CAPACITY ${change(here.shield, after.shield)}  RECHARGE ${change(here.shieldRegen, after.shieldRegen, 1)}/S`
        : i === 1 ? `TOP SPEED ${change(here.speed, after.speed, 1)}  ACCEL ${change(here.accel, after.accel, 1)}`
        : i === 2 ? `TURN ${change(here.turn * 180 / Math.PI, after.turn * 180 / Math.PI, 1)} DEG/S  RESPONSE ${change(here.turnResp, after.turnResp, 1)}`
        : i === 3 ? `TANK ${change(here.boostMax * 100, after.boostMax * 100)}  RECHARGE ${change(here.boostPulse * 100, after.boostPulse * 100, 1)}/BEAT`
        : fitsHull ? this.turretFigures(ship.cls, level, top ? level : next) : 'TRANSPORT AND UP';
      text(fb, figures, px + 8, ry + 9, fitsHull ? hex(0xb8c0d8) : DIM);
      if (!top && fitsHull) {
        const delta = ratingDelta(score, rating({ ...kit, upgrades: levels }));
        text(fb, delta, px + pw - 14 - textWidth(delta), ry + 9, GOLD);
        const cost = upgradePrice(ship.cls, next), buy = `BUY ${cost} CR`;
        button(fb, buy, px + pw - textWidth(buy) - 14, ry - 1, `buy:${i}`, GOLD, credits >= cost);
      }
    }
  }

  /** The turret row's figures: turrets, total damage a second, reach in thousands of units and how well they aim, now and after the next level. */
  private turretFigures(cls: number, now: number, next: number): string {
    const stat = (level: number) => {
      const t = autoTurrets(cls, level);
      return t ? { n: t.count, dps: (t.count * t.dmg) / t.interval, reach: t.reach / 1000, aim: t.lead >= 1 ? 'SHARP' : t.lead > 0 ? 'FAIR' : 'POOR' } : null;
    };
    const a = stat(now), b = stat(next);
    if (!b) return 'NONE FITTED';
    const dps = (v: number) => v.toFixed(1), reach = (v: number) => v.toFixed(1) + 'K';
    return a && now !== next
      ? `${a.n}>${b.n} GUNS  ${dps(a.dps)}>${dps(b.dps)} DPS  ${reach(a.reach)}>${reach(b.reach)}  AIM ${b.aim}`
      : a ? `${a.n} GUNS  ${dps(a.dps)} DPS  ${reach(a.reach)}  AIM ${a.aim}`
      : `${b.n} GUNS  ${dps(b.dps)} DPS  ${reach(b.reach)}  AIM ${b.aim}`;
  }

  private drawContracts(fb: FrameBuffer, world: World, st: Station, px: number, y: number, pw: number): void {
    text(fb, 'OFFERS', px + 8, y, DIM);
    if (!st.missions.length) text(fb, 'NO OFFERS RIGHT NOW. CHECK BACK LATER.', px + 8, y + 11, DIM);
    for (let i = 0; i < st.missions.length; i++) {
      const m = st.missions[i];
      const ry = y + 11 + i * 11;
      const bw = textWidth('ACCEPT') + 6;
      const { sel } = this.row(fb, i, px + 5, ry - 2, pw - 16 - bw, 9);
      const r = `${m.reward} CR`;
      const rx = px + pw - 14 - bw - textWidth(r);
      text(fb, r, rx, ry, GOLD);
      // How dangerous it is in the ship the pilot flies now, before signing.
      const risk = jobRisk(world, m);
      const tag = `RISK ${risk.word}`;
      const tx2 = rx - 8 - textWidth(tag);
      text(fb, tag, tx2, ry, RISK[risk.level]);
      const room = Math.floor((tx2 - 6 - (px + 8)) / 4);
      text(fb, m.title.length > room ? `${m.title.slice(0, Math.max(4, room - 2))}..` : m.title, px + 8, ry, sel ? WHITE : hex(0xb8c0d8));
      button(fb, 'ACCEPT', px + pw - 8 - bw, ry - 2, `accept:${i}`, GREEN, world.local.contracts.length < 3);
    }
    let ay = y + 11 + 3 * 11 + 2;
    const pick = st.missions[this.sel];
    if (pick) {
      const risk = jobRisk(world, pick);
      for (const l of wrap(`${risk.word} RISK IN YOUR ${world.local.ship.def.name}: ${risk.why}`, pw - 16)) {
        text(fb, l, px + 8, ay, RISK[risk.level]);
        ay += 7;
      }
      // (A contract put up for the story, between chapters: who wants it and why.)
      if (pick.brief) for (const l of wrap(pick.brief, pw - 16)) { text(fb, l, px + 8, ay, GOLD); ay += 7; }
    }
    ay += 4;
    text(fb, `ACTIVE ${world.local.contracts.length}/3  (J - JOURNAL)`, px + 8, ay, DIM);
    world.local.contracts.forEach((m, i) => {
      const prog = m.kind === 'bounty' ? ` (${m.progress}/${m.count})` : '';
      text(fb, `${m.title}${prog}`, px + 8, ay + 9 + i * 8, CYAN);
    });
  }

  /**
   * The weapons shop (gear.ts): guns and armour down the left, the battery on the right. A row the
   * pilot owns is equipped for free (anywhere); buying one needs a port with a shop. The battery is
   * topped up here at any port.
   */
  private drawArms(fb: FrameBuffer, world: World, st: Station, px: number, y: number, pw: number): void {
    const me = world.local, g = me.gear, shop = sellsArms(st);
    const lw = Math.floor(pw * 0.56), rx = px + lw + 6, rw = pw - lw - 14;
    const ROW = 9;
    let ry = y;
    const head = (t: string) => { text(fb, t, px + 8, ry, DIM); ry += 8; };
    const item = (i: number, name: string, price: number, owned: boolean, on: boolean, better = true) => {
      const { sel } = this.row(fb, i, px + 5, ry - 2, lw - 4, ROW);
      text(fb, name, px + 8, ry, on ? GOLD : sel ? WHITE : hex(0xb8c0d8));
      const tag = on ? 'EQUIPPED' : owned ? 'OWNED' : !better ? '-' : `${price} CR`;
      const can = !on && better && (owned || (shop && me.credits >= price));
      text(fb, tag, px + lw - 8 - textWidth(tag), ry, on ? GOLD : owned ? GREEN : can ? WHITE : DIM);
      ry += ROW;
    };
    head(shop ? 'GUNS' : 'GUNS - NO WEAPONS SHOP HERE: YOURS TO EQUIP');
    GUNS.forEach((d, i) => item(i, d.name, d.price, (g.guns & (1 << i)) !== 0, g.gun === i));
    ry += 2;
    head('ARMOUR');
    ARMORS.forEach((d, i) => item(GUNS.length + i, d.name, d.price, (g.armors & (1 << i)) !== 0, g.armor === i));
    ry += 2;
    head('BATTERY');
    BATTS.forEach((d, i) => item(GUNS.length + ARMORS.length + i, d.name, d.price, i <= g.batt, g.batt === i, i > g.batt));
    // The battery's charge, and topping it up.
    let yy = y;
    const cap = battCap(g), cost = chargeCost(g);
    text(fb, 'CHARGE', rx, yy, DIM);
    const n = `${Math.floor(g.charge)}/${cap}`;
    text(fb, n, rx + rw - textWidth(n), yy, WHITE);
    fillRect(fb, rx, yy + 8, rw, 4, INK);
    fillRect(fb, rx, yy + 8, Math.round(rw * clamp(g.charge / cap, 0, 1)), 4, g.charge < cap * 0.2 ? ALERT : hex(0x5af0ff));
    yy += 16;
    button(fb, cost > 0 ? `RECHARGE - ${cost} CR` : 'BATTERY FULL', rx, yy, 'recharge', GOLD, cost > 0 && me.credits > 0);
    yy += 14;
    // The selected row, spelled out.
    const s = this.sel, nG = GUNS.length, nA = ARMORS.length;
    const lines: string[] = [];
    if (s < nG) {
      const d = GUNS[s];
      lines.push(d.name, d.blurb, `DAMAGE ${d.dmg}${d.pellets > 1 ? ` X${d.pellets}` : ''}  ${Math.round(10 / d.cd) / 10}/S`);
    } else if (s < nG + nA) {
      const d = ARMORS[s - nG];
      lines.push(d.name, d.blurb);
    } else {
      const d = BATTS[s - nG - nA];
      if (d) lines.push(d.name, d.blurb, 'POWERS LIFE SUPPORT (THE SUIT LAYER) AND ENERGY GUNS ABOARD');
    }
    for (const l of lines) for (const w of wrap(l, rw)) { text(fb, w, rx, yy, w === lines[0] ? GOLD : hex(0xbfe8ff)); yy += 7; }
    yy += 2;
    {
      const k = s < nG ? 0 : s < nG + nA ? 1 : 2, i = k === 0 ? s : k === 1 ? s - nG : s - nG - nA;
      const owned = k === 0 ? (g.guns & (1 << i)) !== 0 : k === 1 ? (g.armors & (1 << i)) !== 0 : i <= g.batt;
      const on = k === 0 ? g.gun === i : k === 1 ? g.armor === i : g.batt === i;
      const price = (k === 0 ? GUNS[i]?.price : k === 1 ? ARMORS[i]?.price : BATTS[i]?.price) ?? 0;
      const label = on ? 'EQUIPPED' : owned ? (k === 2 ? 'OWNED' : 'EQUIP') : `BUY - ${price} CR`;
      button(fb, label, rx, yy, 'gearbuy', GREEN, !on && !(k === 2 && owned) && (owned || (shop && me.credits >= price)));
      yy += 14;
    }
    for (const w of wrap('BOARDING GEAR: CARRIED ABOARD THE SHIPS YOU BOARD', rw)) { text(fb, w, rx, yy, DIM); yy += 7; }
  }

  /** The repair bay: the hull's condition, what the yard charges, and the ship on the stand. */
  private drawRepair(fb: FrameBuffer, world: World, st: Station, px: number, y: number, pw: number, ph: number, stacks: StackRenderer): void {
    const p = world.local.ship;
    const listW = Math.floor(pw * 0.52);
    const bw = listW - 12;
    const bar = (label: string, v: number, max: number, c: number, yy: number) => {
      text(fb, label, px + 8, yy, DIM);
      const n = `${Math.max(0, Math.round(v))}/${max}`;
      text(fb, n, px + 8 + bw - textWidth(n), yy, WHITE);
      fillRect(fb, px + 8, yy + 7, bw, 4, INK);
      fillRect(fb, px + 8, yy + 7, Math.round(bw * Math.max(0, Math.min(1, max > 0 ? v / max : 0))), 4, c);
    };
    text(fb, p.label, px + 8, y, WHITE);
    const label = ratingLine(world, rating(loadoutOf(p, world.storySkimmer())));
    text(fb, label, px + pw - 8 - textWidth(label), y, GOLD);
    bar('HULL', p.hull, p.hullMax, p.hull < p.hullMax * 0.4 ? ALERT : p.hull < p.hullMax ? GOLD : GREEN, y + 12);
    bar('SHIELDS', p.shield, p.shieldMax, CYAN, y + 28);
    const cost = world.repairCost(world.local);
    const sound = p.hull >= p.hullMax;
    let ly = y + 48;
    const line = (t: string, c: number) => { for (const l of wrap(t, bw)) { text(fb, l, px + 8, ly, c); ly += 7; } };
    if (sound) line('NO DAMAGE TO REPAIR. SHE IS SOUND.', GREEN);
    else {
      line(`FULL HULL REPAIR: ${cost} CR`, cost <= world.local.credits ? WHITE : hex(0xff9a5a));
      if (cost > world.local.credits) line('NOT ENOUGH FOR THE WHOLE JOB. THE YARD WILL PATCH WHAT YOUR CREDITS COVER.', DIM);
    }
    ly += 3;
    line(st.def.type === ST_MILITARY ? 'MILITARY YARD: FLEET RATES.' : 'SHIELDS RECHARGE FREE WHILE DOCKED.', DIM);
    button(fb, sound ? 'HULL AT 100%' : cost <= world.local.credits ? `REPAIR HULL - ${cost} CR` : 'PATCH WHAT I CAN AFFORD', px + 8, ly + 4, 'repair', GOLD, !sound && world.local.credits > 0);
    // The warp drive's tank.
    ly += 22;
    bar('WARP FUEL', world.local.fuel, world.local.fuelMax, hex(0xc890ff), ly);
    const full = world.local.fuel >= world.local.fuelMax;
    button(fb, full ? 'TANK FULL' : keys(`REFUEL - ${world.refuelCost(world.local)} CR  (F)`), px + 8, ly + 16, 'refuel', hex(0xc890ff), !full && world.local.credits > 0);
    const bx = px + listW + 10, tw = pw - listW - 16, bh = Math.min(ph - 70, 96);
    this.turntable(fb, stacks, modelId(p.race, p.cls), bx, y + 9, tw, bh - 9, p.finish);
  }

  /** What this port sells that fits the chosen hardpoint. */
  private outfitStock(world: World, st: Station): Fit[] {
    const h = world.local.hardpoints()[this.hpSel];
    return h ? stockAt(st.def.type, world.keyHeld('clearance')).filter((f) => fits(f.weapon, h.size)) : [];
  }

  /** OUTFIT: the ship's hardpoints on the left; on the right the guns this port sells that fit the chosen one, and the armory's spares. */
  private drawOutfit(fb: FrameBuffer, world: World, st: Station, px: number, y: number, pw: number, ph: number): void {
    const hps = world.local.hardpoints();
    if (this.hpSel >= hps.length) this.hpSel = 0;
    const lw = Math.floor(pw * 0.42), rx = px + lw + 8, rw = pw - lw - 14;
    const INFO = hex(0xbfe8ff), BAD = hex(0x8a6a6a), RED = hex(0xff9a5a);
    const kit = loadoutOf(world.local.ship, world.storySkimmer());
    const score = rating(kit);
    const label = ratingLine(world, score);
    text(fb, label, px + 8, y, GOLD);
    let yy = y + 9;
    const maxRows = Math.max(3, Math.floor((ph - 110) / 9));
    const first = Math.max(0, Math.min(this.hpSel - Math.floor(maxRows / 2), hps.length - maxRows));
    hps.slice(first, first + maxRows).forEach((h, j) => {
      const i = first + j;
      const hot = region(px + 6, yy - 2, lw - 4, 9, `hp:${i}`);
      const on = i === this.hpSel;
      if (on || hot) fillRect(fb, px + 6, yy - 2, lw - 4, 9, on ? SEL : HOVER);
      const kind = h.fixed ? 'NOSE' : SIZE_NAMES[h.size];
      text(fb, `${i + 1} ${kind}`, px + 8, yy, on ? WHITE : DIM);
      const what = h.fit ? gunName(h.fit) : 'EMPTY';
      text(fb, what, px + lw - 4 - textWidth(what), yy, h.fit ? (on ? GOLD : hex(0xd8c890)) : BAD);
      yy += 9;
    });
    if (hps.length > maxRows) text(fb, `${hps.length} IN ALL`, px + 8, yy, DIM);
    // The selected hardpoint, spelled out, and what can be done with its gun.
    const h = hps[this.hpSel];
    const gunDelta = (f: Fit): string => {
      const guns = hps.flatMap((point, i) => {
        const fit = i === this.hpSel ? f : point.fit;
        return fit ? [{ ...fit, fixed: point.fixed }] : [];
      });
      return ratingDelta(score, rating({ ...kit, guns }));
    };
    yy = y + 12 + Math.min(hps.length, maxRows) * 9 + 6;
    if (h) {
      const lines = wrap(h.fit ? `${gunName(h.fit)}: ${gunLine(h.fit, h.fixed, world.local.arcOn(this.hpSel, h.fit.weapon))}` : 'EMPTY HARDPOINT: IT DOES NOT FIRE.', lw - 12);
      for (const l of lines) { text(fb, l, px + 8, yy, INFO); yy += 7; }
      if (h.fit) {
        yy += 3;
        const f = h.fit;
        if (f.tier < MAX_TIER) {
          const next = { weapon: f.weapon, tier: f.tier + 1 }, cost = world.upgradeCost(f);
          const here = stockAt(st.def.type, world.keyHeld('clearance')).some((g) => g.weapon === next.weapon && g.tier === next.tier);
          if (here) {
            text(fb, `SHIP RATING ${gunDelta(next)}`, px + 8, yy, GOLD);
            yy += 8;
            button(fb, keys(`UPGRADE TO ${gunName(next).split(' ').slice(1).join(' ')} - ${cost} CR (U)`), px + 8, yy, 'upgrade', GOLD, cost <= world.local.credits);
          }
          else text(fb, `NO ${gunName(next)} PARTS HERE`, px + 8, yy + 2, DIM);
        } else text(fb, 'MK III: THE BEST THERE IS', px + 8, yy + 2, DIM);
        yy += 12;
        const w = button(fb, keys('TO ARMORY (R)'), px + 8, yy, 'store', CYAN, world.local.armory.length < ARMORY_MAX);
        button(fb, keys(`SELL ${resale(f.weapon, f.tier)} CR (X)`), px + 8 + w + 4, yy, 'strip', RED);
      }
    }
    // The port's stock that fits this hardpoint, then the armory: one list, W/S through both.
    const stock = this.outfitStock(world, st), all = stockAt(st.def.type, world.keyHeld('clearance')).length, spares = world.local.armory;
    const n = stock.length + spares.length;
    const show = Math.max(4, Math.floor((ph - 118) / 9));
    const top = Math.max(0, Math.min(this.sel - Math.floor(show / 2), n - show));
    let sy = textWidth(label) > lw - 4 ? y + 9 : y;
    text(fb, 'FOR SALE HERE', rx, sy, DIM);
    if (all > stock.length && h) { const more = `${all - stock.length} TOO BIG`; text(fb, more, rx + rw - 6 - textWidth(more), sy, hex(0x8a8098)); }
    sy += 9;
    if (!stock.length) { text(fb, 'NOTHING HERE FITS IT', rx, sy, DIM); sy += 9; }
    let armoryHead = false;
    const head = () => {
      armoryHead = true;
      sy += 2;
      text(fb, `ARMORY ${spares.length}/${ARMORY_MAX}`, rx, sy, DIM);
      sy += 9;
    };
    for (let i = top; i < Math.min(n, top + show); i++) {
      if (i >= stock.length && !armoryHead) head();
      const { sel } = this.row(fb, i, rx - 2, sy - 2, rw, 9);
      if (i < stock.length) {
        const f = stock[i], price = gunPrice(f.weapon, f.tier), tag = `${price} CR  ${gunDelta(f)}`;
        text(fb, gunName(f), rx, sy, sel ? WHITE : hex(0xd8dcec));
        text(fb, tag, rx + rw - 6 - textWidth(tag), sy, price <= world.local.credits ? GOLD : RED);
      } else {
        const f = spares[i - stock.length], ok = !!h && fits(f.weapon, h.size), tag = ok ? 'SPARE' : 'TOO BIG';
        text(fb, gunName(f), rx, sy, !ok ? hex(0x6a6070) : sel ? WHITE : hex(0xd8dcec));
        text(fb, tag, rx + rw - 6 - textWidth(tag), sy, ok ? hex(0x9ad8a0) : hex(0x6a6070));
      }
      sy += 9;
    }
    if (!armoryHead && top + show >= n) { head(); text(fb, 'EMPTY: SALVAGE GUNS FROM WRECKS', rx, sy, hex(0x6a6070)); sy += 9; }
    if (n > show) { text(fb, `${top + 1}-${Math.min(n, top + show)} OF ${n}`, rx, sy, DIM); sy += 7; }
    // The selected gun: its figures on this hardpoint and what can be done with it.
    if (!h) return;
    sy += 3;
    if (this.sel < stock.length) {
      const f = stock[this.sel];
      if (!f) return;
      for (const l of wrap(gunLine(f, h.fixed, world.local.arcOn(this.hpSel, f.weapon)), rw - 4)) { text(fb, l, rx, sy, INFO); sy += 7; }
      const net = gunPrice(f.weapon, f.tier) - (h.fit ? resale(h.fit.weapon, h.fit.tier) : 0);
      const price = `${net < 0 ? '+' : net > 0 ? '-' : ''}${Math.abs(net)} CR`;
      const w = button(fb, `FIT TO ${this.hpSel + 1} ${price}`, rx, sy + 3, `fit:${this.sel}`, GOLD, net <= world.local.credits);
      button(fb, keys('SPARE (G)'), rx + w + 4, sy + 3, 'spare', CYAN, spares.length < ARMORY_MAX && gunPrice(f.weapon, f.tier) <= world.local.credits);
    } else {
      const k = this.sel - stock.length, f = spares[k];
      if (!f) return;
      const ok = fits(f.weapon, h.size);
      for (const l of wrap(ok ? gunLine(f, h.fixed, world.local.arcOn(this.hpSel, f.weapon)) : f.weapon === W_RAIL ? 'THE RAIL NEEDS A SPINAL MOUNT' : `TOO BIG FOR A ${SIZE_NAMES[h.size]} HARDPOINT`, rw - 4)) { text(fb, l, rx, sy, ok ? INFO : BAD); sy += 7; }
      const w = button(fb, `FIT TO ${this.hpSel + 1}`, rx, sy + 3, `fit:${this.sel}`, GOLD, ok);
      button(fb, keys(`SELL ${resale(f.weapon, f.tier)} CR (DEL)`), rx + w + 4, sy + 3, 'sellspare', RED);
    }
  }

  private drawInfo(fb: FrameBuffer, world: World, st: Station, px: number, y: number, pw: number): void {
    const race = RACES[st.def.race];
    let ly = y;
    for (const l of wrap(race.tagline.toUpperCase(), pw - 16)) { text(fb, l, px + 8, ly, hex(race.color)); ly += 7; }
    ly += 3;
    text(fb, `FACTIONS: ${race.factions.map((f) => f.name.toUpperCase()).join(', ')}`.slice(0, Math.floor((pw - 16) / 4)), px + 8, ly, DIM);
    ly += 10;
    text(fb, 'YOUR STANDING', px + 8, ly, WHITE);
    ly += 8;
    const colW = Math.floor((pw - 16) / 3);
    RACES.forEach((r, i) => {
      const cx = px + 8 + (i % 3) * colW, ry = ly + Math.floor(i / 3) * 14;
      const v = world.local.standing[i];
      text(fb, r.name, cx, ry, hex(r.color));
      fillRect(fb, cx, ry + 7, colW - 8, 3, INK);
      const mid = cx + Math.floor((colW - 8) / 2);
      const len = Math.round(((colW - 8) / 2) * (Math.abs(v) / 100));
      fillRect(fb, v >= 0 ? mid : mid - len, ry + 7, len, 3, v <= -50 ? ALERT : v < 0 ? hex(0xff9a5a) : GREEN);
    });
  }
}

// --------------------------------------------------------------------------------------------
// Story comms + objective
// --------------------------------------------------------------------------------------------

export function commTextShown(subtitles: boolean | undefined, covered: boolean): boolean {
  return subtitles === true || !covered;
}

/**
 * Where the comms panel sits (along the bottom, so it doesn't cover the view), or null. `cockpit`: in first person
 * the speaker's face is on the dash's COM screen (ui/cockpit/screens.ts), so the panel is the words alone, in the
 * gap the dash's screens leave between them (where they were last drawn: cockpit/pages.ts dash.rects); where that
 * gap is too narrow for it, as wide as before but above the screens' tops.
 */
export function commsRect(fb: FrameBuffer, world: World, cockpit = false, shout: { text: string } | null = null, rows = 0, hide = false): { x: number; y: number; w: number; h: number; lines: string[]; tx: number; textTop: number } | null {
  const story = world.story;
  // (An enemy pilot's shout takes the same place, one line, no replies: game/juice.ts.)
  if (!shout && (!CONTACTS[story.speaker] || story.line < 0)) return null;
  const W = fb.width, H = fb.height;
  let x0 = 4, x1 = W - 4, top = H;
  if (cockpit) {
    const r = dash.rects;
    for (let s = 0; s < 2; s++) {
      const rx = r[s * 4], ry = r[s * 4 + 1], rw = r[s * 4 + 2];
      if (rw <= 0) continue;
      top = Math.min(top, ry);
      if (rx + rw / 2 < W / 2) x0 = Math.max(x0, rx + rw + 3); else x1 = Math.min(x1, rx - 3);
    }
  }
  const inGap = cockpit && x1 - x0 >= COMMS_MIN;
  const full = !cockpit ? Math.min(W - 8, 340) : inGap ? Math.min(340, x1 - x0) : Math.min(W - 8, Math.max(COMMS_MIN, Math.round(W * 0.44)));
  const tx = cockpit ? 5 : PW + 10;
  // The words hidden (a voiced line, subtitles off) and no replies to pick: a card just wide enough for the face, the
  // name (and a recording's tag) and the ENTER prompt.
  const card = hide && !shout && !story.choosing;
  const pw = card ? Math.min(full, tx + Math.max(textWidth(CONTACTS[story.speaker].name) + (story.recording ? REC_TAG_W + 5 : 0), 36) + 8) : full;
  const lines = hide && !shout ? [] : wrap(shout ? shout.text : story.text, pw - tx - 6);
  // (Reply rows: the story's choices, or `rows` under a shout's line: a friendly ship's hail over a stray shot.)
  const nOpts = shout ? rows : story.choosing ? story.choices.length : 0;
  // What the pilot just said goes above the contact's answer.
  const textTop = 12 + (!hide && !shout && story.replying && story.said ? 7 : 0);
  const h = Math.max(cockpit ? 20 : PH + 8, textTop + lines.length * 7 + 11 + (nOpts ? nOpts * 9 + 5 : 0));
  const x = inGap ? x0 + Math.floor((x1 - x0 - pw) / 2) : Math.floor((W - pw) / 2);
  const y = cockpit && !inGap && top < H ? Math.max(2, top - h - 2) : H - h - 3;
  return { x, y, w: pw, h, lines, tx, textTop };
}
/** The comms panel is never narrower than this in a cockpit (px). */
const COMMS_MIN = 140;
/** `s` cut to whole words (and a dot) to fit `w` pixels. */
function clipWords(s: string, w: number): string {
  if (textWidth(s) <= w) return s;
  let cut = s;
  while (cut.length > 1 && textWidth(`${cut}.`) > w) { const sp = cut.lastIndexOf(' '); cut = sp > 0 ? cut.slice(0, sp) : cut.slice(0, -1); }
  return `${cut}.`;
}

/**
 * A session's count on the channel as every pilot sees it (game/coopStory.ts): the ready check (how many are
 * READY and the vote's clock, or the host's countdown once the host has said READY), or the party vote.
 */
export function coopStatus(readyCheck: boolean, c: CoopVotes): string {
  const clock = c.left >= 0 ? ` - ${c.left}S` : '';
  if (readyCheck) {
    if (c.hostReady >= 0) return `READY CHECK - THE HOST GOES IN ${c.hostReady}S`;
    return `READY CHECK - ${c.votes.filter((v) => v[1] === 0).length}/${c.party} READY${clock}`;
  }
  return `PARTY VOTE - ${c.votes.length}/${c.party}${clock}`;
}

/**
 * An enemy pilot's shout (game/juice.ts) on the comms panel, where a story contact's words go: her race's face
 * and colour, the line typed out. (In a cockpit the face is on the dash's COM screen, and this is the words alone.)
 * `now`: performance.now() in ms. Never drawn while a story contact speaks: the caller asks Shouts, which says no then.
 */
export function drawShout(fb: FrameBuffer, world: World, sh: Shout, now: number, dt: number, cockpit = false): void {
  const rect = commsRect(fb, world, cockpit, sh);
  if (!rect) return;
  const { lines, tx, textTop } = rect, col = hex(sh.color);
  const chars = Math.max(0, (now - sh.born) / 1000) * 60;
  fillRect(fb, rect.x, rect.y, rect.w, rect.h, hex(0x0c0e18));
  border(fb, rect.x, rect.y, rect.w, rect.h, col);
  if (!cockpit) contactPortrait(`race${sh.race}`).draw(fb, rect.x + 4, rect.y + 4, col, dt, now / 1000, sh.text, chars);
  text(fb, sh.name, rect.x + tx, rect.y + 4, col);
  let left = Math.floor(chars);
  lines.forEach((l, i) => {
    text(fb, l.slice(0, Math.max(0, left)), rect.x + tx, rect.y + textTop + i * 7, WHITE);
    left -= l.length + 1;
  });
}

/**
 * A friendly ship's hail over the pilot's stray shot (World.strayAt), on the comms panel where a shout goes: her face,
 * name and race colour, WATCH YOUR FIRE typed out, and the pilot's two replies (1 OH, I AM SORRY, 2 DIE, VILE SCUM!;
 * clicks 'stray:0' and 'stray:1'; by pad the d-pad's up and down). A story ship's hail has no replies: it only warns.
 * Never over a story contact. (The replies take a click only once the hail has been up STRAY_ARM s: a click meant
 * for the guns as it opens under the cursor is not an answer.)
 */
export const STRAY_ARM = 0.75;
export function strayRect(fb: FrameBuffer, world: World, me: Pilot, cockpit = false): ReturnType<typeof commsRect> {
  return me.strayHail ? commsRect(fb, world, cockpit, { text: STRAY_LINE }, me.strayHail.replies ? STRAY_REPLIES.length : 0) : null;
}
export function drawStrayHail(fb: FrameBuffer, world: World, me: Pilot, dt: number, cockpit = false): void {
  const h = me.strayHail, rect = strayRect(fb, world, me, cockpit);
  if (!h || !rect) return;
  const s = h.ship, col = hex(RACES[s.race].color), { lines, tx, textTop } = rect;
  const chars = Math.max(0, world.time - h.t) * 60;
  fillRect(fb, rect.x, rect.y, rect.w, rect.h, hex(0x0c0e18));
  border(fb, rect.x, rect.y, rect.w, rect.h, col);
  if (!cockpit) contactPortrait(`race${s.race}`).draw(fb, rect.x + 4, rect.y + 4, col, dt, world.time, STRAY_LINE, chars);
  text(fb, s.label, rect.x + tx, rect.y + 4, col);
  let left = Math.floor(chars);
  lines.forEach((l, i) => {
    text(fb, l.slice(0, Math.max(0, left)), rect.x + tx, rect.y + textTop + i * 7, WHITE);
    left -= l.length + 1;
  });
  if (!h.replies) return;
  const oy = rect.y + textTop + lines.length * 7 + 3;
  const armed = world.time - h.t >= STRAY_ARM, pad = padPrompts();
  STRAY_REPLIES.forEach((o, i) => {
    const ry = oy + i * 9;
    const hot = armed && region(rect.x + tx - 2, ry - 1, rect.w - tx - 4, 9, `stray:${i}`);
    if (hot) fillRect(fb, rect.x + tx - 2, ry - 1, rect.w - tx - 4, 9, HOVER);
    const tag = pad ? padWords(i ? 'D-PAD DOWN' : 'D-PAD UP') : String(i + 1);
    text(fb, clipWords(`${tag}  ${o}`, rect.w - tx - 6), rect.x + tx, ry + 1, hot ? WHITE : armed ? hex(0xb8c0d8) : DIM);
  });
  const hint = touchPrompts() ? 'TAP A REPLY' : pad ? `REPLY: ${padWords('D-PAD UP')} ${padWords('D-PAD DOWN')}` : 'REPLY: 1-2';
  if (textWidth(hint) <= rect.w - 12) text(fb, hint, rect.x + rect.w - 6 - textWidth(hint), rect.y + rect.h - 9, DIM);
}

export function drawComms(fb: FrameBuffer, world: World, time: number, dt: number, cockpit = false, hide = false): void {
  const story = world.story;
  const speaker = story.speaker;
  const rect = commsRect(fb, world, cockpit, null, 0, hide);
  if (!rect) return;
  const contact = CONTACTS[speaker];
  const full = story.text;
  const { lines, tx, textTop } = rect;
  const choosing = story.choosing;
  const opts = choosing ? story.choices : [];
  const pw = rect.w, ph = rect.h, px = rect.x, py = rect.y;
  const col = hex(contact.color);
  fillRect(fb, px, py, pw, ph, hex(0x0c0e18));
  border(fb, px, py, pw, ph, col);
  // Clicking the panel moves the conversation on (the replies sit on top of it).
  region(px, py, pw, ph, choosing ? 'panel' : 'comms');
  // The speaker, live: blinking, lip-synced to the typewriter, with comms static between lines.
  if (!cockpit) {
    contactPortrait(speaker).draw(fb, px + 4, py + 4, col, dt, time, full, story.chars);
    if (story.recording) recordingFx(fb, px + 4, py + 4, time);
  }
  text(fb, contact.name, px + tx, py + 4, col);
  // A recording says so, beside the name (the status mark below gives way if the two do not both fit).
  const tagX = px + tx + textWidth(contact.name) + 5, recTag = story.recording && tagX + REC_TAG_W <= px + pw - 4;
  if (recTag) drawRecTag(fb, tagX, py + 3);
  if (!hide && story.replying && story.said) text(fb, `YOU: ${story.said}`, px + tx, py + 12, GOLD);
  // Typewriter text, wrapped exactly like the full line so words don't jump.
  let left = Math.floor(story.chars);
  lines.forEach((l, i) => {
    const part = l.slice(0, Math.max(0, left));
    left -= l.length + 1;
    text(fb, part, px + tx, py + textTop + i * 7, WHITE);
  });
  if (opts.length) {
    // Reply choices: number keys, W/S + ENTER, or a click.
    const oy = py + textTop + lines.length * 7 + 3;
    opts.forEach((o, i) => {
      const ry = oy + i * 9;
      const hot = region(px + tx - 2, ry - 1, pw - tx - 4, 9, `choice:${i}`);
      const sel = i === story.choiceSel;
      if (sel || hot) fillRect(fb, px + tx - 2, ry - 1, pw - tx - 4, 9, sel ? SEL : HOVER);
      // (Each choice cut to whole words where the panel is narrow: the cockpit's, between the dash's screens.)
      text(fb, clipWords(`${i + 1}  ${o.text}`, pw - tx - 6), px + tx, ry + 1, sel ? GOLD : hot ? WHITE : hex(0xb8c0d8));
      // In a session: a mark in each pilot's colour on the reply they picked (game/coopStory.ts).
      const marks = (story.coop?.votes ?? []).filter((v) => v[1] === i);
      marks.forEach((v, k) => {
        const q = world.pilots.find((p) => p.id === v[0]);
        fillRect(fb, px + pw - 10 - k * 6, ry + 1, 4, 5, hex(q ? q.color : 0xffffff));
      });
    });
    // How to answer, until this pilot has (shortened, or left out, where the panel is narrow); in a session how the
    // party's count stands (on the contact's row while the hint is up, if it fits there; else in the hint's place).
    const c = story.coop;
    const numbers = opts.length > 3 ? '1-4' : '1-3';
    const reply = keys(`REPLY: ${numbers}, W/S + ENTER OR CLICK`);
    const short = keys(`REPLY: ${numbers}`);
    const hint = textWidth(reply) <= pw - 12 ? reply : textWidth(short) <= pw - 12 ? short : '';
    const status = c ? coopStatus(story.readyCheck, c) : '';
    const picked = world.storyVoted(world.local);
    if (!picked && hint) text(fb, hint, px + pw - 6 - textWidth(hint), py + ph - 9, DIM);
    if (status && (picked || tx + textWidth(contact.name) + 8 + (recTag ? REC_TAG_W + 5 : 0) + textWidth(status) <= pw - 6)) {
      text(fb, status, px + pw - 6 - textWidth(status), picked ? py + ph - 9 : py + 4, GOLD);
    }
  } else if (story.chars >= full.length && Math.floor(time * 2.5) % 2 === 0) text(fb, keys('ENTER >'), px + pw - 32, py + ph - 9, GOLD);
}

/** Route menu at a hub gate: every linked sector with its threat and whether the route is open. */
export function drawJumpMenu(fb: FrameBuffer, world: World): void {
  const j = world.jump;
  if (!j.menu) return;
  const links = world.gate.links;
  const W = fb.width;
  const rowH = 16;
  const pw = Math.min(W - 16, 236), ph = 27 + links.length * rowH;
  const px = Math.floor((W - pw) / 2), py = 62;
  fillRect(fb, px, py, pw, ph, hex(0x0f111c));
  region(px, py, pw, ph, 'panel');
  border(fb, px, py, pw, ph, GATE);
  text(fb, `JUMP GATE - ${world.sector.name}`, px + 6, py + 5, GATE);
  links.forEach((l, i) => {
    const def = SECTORS[l];
    const ry = py + 15 + i * rowH;
    const open = world.unlocked(l);
    const hot = region(px + 3, ry - 2, pw - 6, rowH - 1, `jump:${i}`);
    if (i === j.sel || hot) fillRect(fb, px + 3, ry - 2, pw - 6, rowH - 1, i === j.sel ? SEL : HOVER);
    text(fb, `${i + 1}  ${def.name}`, px + 7, ry, !open ? DIM : i === j.sel || hot ? WHITE : hex(0xb8c0d8));
    // Threat pips.
    for (let k = 0; k < 4; k++) {
      const c = k < def.threat ? hex(THREAT_COLORS[def.threat]) : hex(0x2a3150);
      fillRect(fb, px + pw - 26 + k * 5, ry + 1, 3, 3, c);
    }
    const sub = open ? def.blurb : def.key && !world.tutorial ? `LOCKED - NEEDS ${KEYS[def.key].name}` : `LOCKED - OPENS IN CHAPTER ${chapterOfStage(def.unlockBeat)}`;
    text(fb, sub, px + 15, ry + 7, open ? DIM : hex(0xa05a5a));
  });
  text(fb, keys('W/S + ENTER OR CLICK'), px + 6, py + ph - 9, DIM);
  const cl = 'CLOSE';
  button(fb, cl, px + pw - 10 - textWidth(cl), py + ph - 11, 'jump:close', GATE);
}

/** Warp drive status while it aligns and spools. */
export function drawWarpStatus(fb: FrameBuffer, world: World, time: number): void {
  const w = world.local.warp;
  if (w.phase < 1 || w.phase > 2 || !w.target) return;
  const t = w.phase === 1 ? `WARP DRIVE ALIGNING - ${w.target.label}` : `WARP DRIVE CHARGING - ${w.target.label}`;
  const W = fb.width, y = 64;
  text(fb, t, Math.floor((W - textWidth(t)) / 2), y, Math.floor(time * 8) % 2 ? CYAN : WHITE);
  const bw = 90, bx = Math.floor((W - bw) / 2);
  fillRect(fb, bx - 1, y + 7, bw + 2, 4, INK);
  if (w.phase === 2) fillRect(fb, bx, y + 8, Math.round(bw * Math.min(1, w.t / Math.max(0.01, w.dur))), 2, CYAN);
  // A convoy jump runs on the escorted ship's drive: no fuel, no cooldown for the pilot (docs/convoy.md).
  if (world.convoyWarp(world.local)) {
    const c = "CONVOY JUMP - THE CLIENT'S DRIVE";
    text(fb, c, Math.floor((W - textWidth(c)) / 2), y + 14, GREEN);
  }
}

const projTmp = { sx: 0, sy: 0, zc: 0, scale: 0 };

/**
 * Health and shield bars over other ships: always on the locked target, and on
 * anything recently hit, hunting the pilot, or part of the story.
 */
export function drawShipBars(fb: FrameBuffer, cam: Camera, world: World): void {
  // (Aboard a friend's warship, she is the pilot's ship here; ships stowed aboard another are not in space.)
  const p = world.local.crewOf ?? world.local.ship;
  for (const s of world.ships) {
    if (s === p || !s.alive || s.stowed || world.veiled(s) === 2) continue;
    const locked = s === world.local.lock;
    const sel = s === world.local.selected;
    const charge = s.escortOf !== null || (s.job !== null && s.lead);
    // Another pilot's ship always shows, under their name.
    const friend = s.pilot;
    if (!locked && !sel && !charge && !friend && s.hitT > 4 && !storyMark(s) && !(s.target === p && world.hostile(s, p))) continue;
    if (!projectPoint(cam, s.x, s.y, s.z, projTmp)) continue;
    if (sel) {
      // Cyan corner marks around the selected ship.
      const r = Math.max(6, Math.min(120, Math.round((s.half + s.rad) * projTmp.scale)));
      const cx = Math.round(projTmp.sx), cy = Math.round(projTmp.sy);
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        fillRect(fb, cx + dx * r - (dx > 0 ? 3 : 0), cy + dy * r, 4, 1, CYAN);
        fillRect(fb, cx + dx * r, cy + dy * r - (dy > 0 ? 3 : 0), 1, 4, CYAN);
      }
    }
    const w = Math.max(14, Math.min(64, Math.round(s.length * projTmp.scale * 0.8)));
    const x = Math.round(projTmp.sx - w / 2);
    const y = Math.round(projTmp.sy - Math.min(90, (s.rad + s.half * 0.35) * projTmp.scale) - 10);
    if (x + w < 0 || x > fb.width || y < 0 || y > fb.height - 6) continue;
    fillRect(fb, x - 1, y - 1, w + 2, 7, locked ? ALERT : sel ? CYAN : INK);
    fillRect(fb, x, y, w, 5, INK);
    if (s.shieldMax > 0) fillRect(fb, x, y, Math.round(w * Math.max(0, s.shield / s.shieldMax)), 2, CYAN);
    const f = Math.max(0, s.hull / s.hullMax);
    fillRect(fb, x, y + 3, Math.round(w * f), 2, f > 0.5 ? GREEN : f > 0.25 ? hex(0xf2d36b) : ALERT);
    if (friend && y > 8) text(fb, friend.name, Math.round(projTmp.sx - textWidth(friend.name) / 2), y - 8, hex(friend.color));
  }
  // In a session: who is aboard which ship. A boarder's own ship rides latched to her flank and can be
  // shot at, so the line flashes while it is taking fire, and says so when it has been shot away.
  if (!world.multiplayer) return;
  const rows = new Map<unknown, number>();
  for (const q of world.pilots) {
    const s = q.boardSeq.ship;
    if (q === world.local || !s || q.boardSeq.phase !== 3 || !s.alive || !projectPoint(cam, s.x, s.y, s.z, projTmp)) continue;
    const k = rows.get(s) ?? 0;
    rows.set(s, k + 1);
    const name = s.label.replace(/ \(PRIZE\)$/, ''), lost = !q.ship.alive, fire = !lost && q.ship.hitT < 1.5;
    const t = lost ? `${q.name} IS STRANDED ABOARD ${name}` : `${q.name} IS ABOARD ${name}${fire ? ' - SHIP UNDER FIRE' : ''}`;
    const y = Math.round(projTmp.sy - Math.min(90, (s.rad + s.half * 0.35) * projTmp.scale) - 20 - k * 8);
    if (y < 2 || y > fb.height - 8) continue;
    text(fb, t, Math.round(projTmp.sx - textWidth(t) / 2), y, (fire || lost) && Math.floor(world.time * 4) % 2 === 0 ? ALERT : hex(q.color));
  }
}

/** Jump drive charge bar while the gate spins up. */
export function drawJumpCharge(fb: FrameBuffer, world: World, time: number): void {
  const j = world.jump;
  if (j.phase !== 1) return;
  const k = Math.min(1, j.t / 2.2);
  const t = `JUMP DRIVE - ${SECTORS[j.dest].name}`;
  const W = fb.width, y = 64; // where the route menu was
  text(fb, t, Math.floor((W - textWidth(t)) / 2), y, Math.floor(time * 8) % 2 ? GATE : WHITE);
  const bw = 90, bx = Math.floor((W - bw) / 2);
  fillRect(fb, bx - 1, y + 7, bw + 2, 4, INK);
  fillRect(fb, bx, y + 8, Math.round(bw * k), 2, GATE);
}

/**
 * Big sector name card after arriving through a gate. `left` counts down from 3.2 s.
 * It drops below the comms panel when a contact is talking.
 */
export function drawSectorTitle(fb: FrameBuffer, index: number, left: number, below = false): void {
  if (left <= 0 || (left < 0.6 && Math.floor(left * 12) % 2 === 0)) return;
  const def = sectorDef(index);
  const W = fb.width;
  const name = def.name;
  const shown = name.slice(0, Math.min(name.length, Math.floor((3.2 - left) * 28) + 1));
  const s = 2, w = textWidth(name) * s;
  const x = Math.floor((W - w) / 2), y = Math.floor(fb.height * (below ? 0.6 : 0.27));
  const col = hex(THREAT_COLORS[def.threat]);
  drawTextScaled(fb, shown, x, y, WHITE, s, INK);
  fillRect(fb, x - 8, y + 13, w + 16, 1, col);
  const sub = `THREAT LEVEL ${def.threat}  -  ${def.blurb}`;
  text(fb, sub, Math.floor((W - textWidth(sub)) / 2), y + 17, col);
}

export function drawObjective(fb: FrameBuffer, world: World, cam: Camera, time: number): void {
  const story = world.story;
  const W = fb.width;
  const b = story.current;
  let y = 44;
  const between = interludeLine(world);
  if (!b && between) {
    // Between chapters: one quiet line, who will call and where to read more (plus an active side objective below it).
    const t = keys(touchPrompts() ? between.replace(/ - J$/, ' - JOURNAL') : between, 'flight');
    text(fb, t, Math.floor((W - textWidth(t)) / 2), 34, hex(0xb89a5a));
    const sb = story.sideBeat;
    if (sb) {
      let obj = sb.objective.toUpperCase();
      if (sb.trigger === 'pirates') obj += ` (${story.kills}/${sb.amount ?? 1})`;
      const lines = wrap(obj, W - 150);
      lines.forEach((l, i) => text(fb, l, Math.floor((W - textWidth(l)) / 2), 41 + i * 7, WHITE));
      y = 42 + lines.length * 7;
    }
  } else if (!b) {
    if (story.active) {
      const t = `THE INHERITANCE - ${story.endingTitle || 'COMPLETE'}. THE SECTOR IS YOURS.`;
      text(fb, t, Math.floor((W - textWidth(t)) / 2), 34, GOLD);
    }
  } else {
    const head = `CH ${b.chapter} ${b.chapterTitle}`;
    text(fb, head, Math.floor((W - textWidth(head)) / 2), 30, GOLD);
    let obj = b.objective.toUpperCase();
    if (b.trigger === 'pirates') obj += ` (${story.kills}/${b.amount ?? 1})`;
    const lines = wrap(obj, W - 150);
    lines.forEach((l, i) => text(fb, l, Math.floor((W - textWidth(l)) / 2), 37 + i * 7, WHITE));
    y = 38 + lines.length * 7;
    // A fight that decides a branch or an ending: marked, with what the numbers recommend, and (until Razz
    // says READY) who is waiting and how to answer.
    const d = story.decisive;
    if (d) {
      const head = story.waiting ? `DECISIVE - ${d.waiting}` : 'DECISIVE';
      for (const l of [head, d.rec, ...(story.waiting && !story.talking ? [keys('ENTER - TELL THEM YOU ARE READY')] : [])]) {
        const c = l === head ? ALERT : GOLD;
        for (const w of wrap(l, W - 150)) { text(fb, w, Math.floor((W - textWidth(w)) / 2), y, c); y += 7; }
      }
    }
    // A mission against the clock: the time left, red and blinking for the last twenty seconds.
    if (story.timer >= 0) {
      const t = `TIME ${clockText(story.timer)}`;
      const late = story.timer < 20;
      if (!late || Math.floor(time * 4) % 2 === 0) text(fb, t, Math.floor((W - textWidth(t)) / 2), y, late ? ALERT : GOLD);
      y += 7;
    }
  }
  // How the last objective went: done, or failed and why.
  if (story.flash > 0) {
    if (Math.floor(time * 4) % 2 === 0) {
      const t = story.flashOk ? 'OBJECTIVE COMPLETE' : `OBJECTIVE FAILED: ${story.flashText}`;
      text(fb, t, Math.floor((W - textWidth(t)) / 2), y, story.flashOk ? GREEN : ALERT);
    }
    y += 7;
  }
  // The tracked contract or side job: one cyan line under the story, and a cyan waypoint of its own.
  const m = world.local.tracked;
  if (m && !m.done && !m.failed) {
    const st = jobStatus(world, world.local, m);
    const max = Math.max(12, Math.floor((W - 150) / 4));
    let line = `${m.title}${st ? ` (${st})` : ''}`;
    if (line.length > max) line = `${m.title.slice(0, Math.max(4, max - st.length - 5))}..${st ? ` (${st})` : ''}`;
    text(fb, line, Math.floor((W - textWidth(line)) / 2), y, CYAN);
    const tp = jobPos(world, world.local, m);
    if (tp) waypoint(fb, cam, world, tp, CYAN, time, 1.6);
  }
  const target = world.objectivePos();
  if (target) waypoint(fb, cam, world, target, GOLD, time, 0);
}

/** A diamond on something in view, or an arrow on the screen edge toward it, with its name and distance. */
function waypoint(fb: FrameBuffer, cam: Camera, world: World, target: { x: number; y: number; label: string }, color: number, time: number, phase: number): void {
  const W = fb.width, H = fb.height;
  const p = world.local.ship;
  const dist = Math.round(Math.hypot(target.x - p.x, target.y - p.y));
  const dx = target.x - cam.tx, dy = target.y - cam.ty, dz = -cam.tz;
  const zc = dx * cam.fx + dy * cam.fy + dz * cam.fz;
  const w = 1 + cam.k * zc;
  let sx = NaN, sy = NaN;
  if (w > cam.nearW) {
    sx = cam.cx + (cam.zoom * (dx * cam.rx + dy * cam.ry + dz * cam.rz)) / w;
    sy = cam.cy - (cam.zoom * (dx * cam.ux + dy * cam.uy + dz * cam.uz)) / w;
  }
  const blink = Math.floor(time * 3 + phase) % 2 === 0;
  if (sx >= 8 && sx <= W - 8 && sy >= 8 && sy <= H - 8) {
    const x = Math.round(sx), y = Math.round(sy);
    for (let i = -4; i <= 4; i++) {
      const j = 4 - Math.abs(i);
      fillRect(fb, x + i, y - j, 1, 1, color);
      fillRect(fb, x + i, y + j, 1, 1, color);
    }
    if (blink) text(fb, `${target.label} ${dist}`, x + 7, y - 2, color);
    return;
  }
  // Off screen: an arrow on the screen edge pointing at it (direction from the player on screen).
  let ax = dx * cam.rx + dy * cam.ry, ay = -(dx * cam.ux + dy * cam.uy);
  if (!(w > cam.nearW)) { ax = -ax; ay = -ay; }
  const l = Math.hypot(ax, ay) || 1;
  ax /= l; ay /= l;
  const cx = W / 2, cy = H / 2;
  const t = Math.min((W / 2 - 14) / Math.max(Math.abs(ax), 1e-3), (H / 2 - 14) / Math.max(Math.abs(ay), 1e-3));
  const ex = Math.round(cx + ax * t), ey = Math.round(cy + ay * t);
  bearingArrow(fb, ex, ey, ax, ay, 3, color);
  if (blink) {
    const lab = `${dist}`;
    text(fb, lab, Math.round(ex - ax * 12 - textWidth(lab) / 2), Math.round(ey - ay * 12 - 2), color);
  }
}

function bearingArrow(fb: FrameBuffer, x: number, y: number, dx: number, dy: number, size: number, color: number): void {
  const length = Math.hypot(dx, dy);
  if (!length) return;
  const ax = dx / length, ay = dy / length;
  for (let i = 0; i <= size * 2; i++) {
    const half = Math.floor(i / 2);
    for (let j = -half; j <= half; j++)
      fillRect(fb, Math.round(x + ax * (size - i) - ay * j), Math.round(y + ay * (size - i) + ax * j), 1, 1, color);
  }
}

function pilotActivity(world: World, q: Pilot): string {
  if (q.boardSeq.phase > 0 && q.boardSeq.ship) return `BOARDING ${q.boardSeq.ship.label}`;
  if (!q.ship.alive) return q.deadTimer > 0 ? `DOWN ${Math.ceil(q.deadTimer)}S` : 'DOWN';
  if (world.jumping(q)) return 'JUMPING';
  if (q.crewOf?.pilot) return `CREWING ${q.crewOf.pilot.name}'S SHIP`;
  if (q.landed) return 'LANDED';
  if (q.docked) return `DOCKED AT ${q.docked.def.name}`;
  if (q.warp.phase) return 'IN WARP';
  return 'FLYING';
}

interface EdgeTag {
  pilot: Pilot; side: 'left' | 'right' | 'top' | 'bottom';
  at: number; half: number; dx: number; dy: number;
}

function edgeTag(fb: FrameBuffer, cam: Camera, pilot: Pilot, ship: Ship, dx: number, dy: number): EdgeTag | null {
  const W = fb.width, H = fb.height;
  // A ship behind the eye has no projection. Use its compass bearing in the current view then,
  // so a friend directly astern in the cockpit still gets an arrow pointing back.
  if (projectPoint(cam, ship.x, ship.y, ship.z, projTmp)) {
    const { sx, sy } = projTmp;
    if (sx >= 0 && sx < W && sy >= 0 && sy < H) return null;
    dx = sx - W / 2; dy = sy - H / 2;
  }
  if (!dx && !dy) return null;
  const tx = (W / 2 - 4) / Math.abs(dx), ty = (H / 2 - 4) / Math.abs(dy);
  if (tx < ty) return { pilot, side: dx < 0 ? 'left' : 'right', at: H / 2 + dy * tx, half: 4, dx, dy };
  return { pilot, side: dy < 0 ? 'top' : 'bottom', at: W / 2 + dx * ty, half: Math.ceil(textWidth(pilot.name) / 2) + 2, dx, dy };
}

function drawEdgeTags(fb: FrameBuffer, tags: EdgeTag[]): void {
  // Gunners on the same ship have the same bearing. Spread neighbouring labels along their edge.
  for (const side of ['left', 'right', 'top', 'bottom'] as const) {
    const group = tags.filter(t => t.side === side).sort((a, b) => a.at - b.at);
    const vertical = side === 'left' || side === 'right';
    let start = vertical ? 14 : 2, end = (vertical ? fb.height - 14 : fb.width - 2);
    for (const t of group) { t.at = Math.max(t.at, start + t.half); start = t.at + t.half; }
    for (let i = group.length - 1; i >= 0; i--) {
      const t = group[i];
      t.at = Math.min(t.at, end - t.half); end = t.at - t.half;
      const x = vertical ? side === 'left' ? 3 : fb.width - 4 : t.at;
      const y = vertical ? t.at : side === 'top' ? 3 : fb.height - 4;
      const color = hex(t.pilot.color), w = textWidth(t.pilot.name);
      bearingArrow(fb, x, y, t.dx, t.dy, 2, color);
      text(fb, t.pilot.name, vertical ? side === 'left' ? x + 5 : x - w - 5 : x - w / 2,
        vertical ? y - 2 : side === 'top' ? y + 4 : y - 9, color);
    }
  }
}

/** The other pilots' ships, their last reported activity and where to find them in this view. */
export function drawTeammates(fb: FrameBuffer, world: World, cam: Camera): void {
  if (!world.multiplayer) return;
  const me = world.local, own = me.crewOf ?? me.ship, tags: EdgeTag[] = [];
  const live = world.pilots.filter(q => q !== me);
  const left = world.disconnected.filter(d => world.time - d.time < 15 && !world.pilots.some(q => q.name === d.pilot.name))
    .reverse().slice(0, Math.max(0, 3 - live.length));
  if (!live.length && !left.length) return;
  // Narrow cockpits need the space below the header for chat and the target. Use the empty strip
  // between the view tabs and credits there, and on warships whose crew already sits under the tabs.
  const strip = fb.width >= 300 && (fb.width < 520 || fb.height < 240 || own.crew.length > 0 || !!me.tracked);
  const x = strip ? 82 : 3, w = Math.min(176, fb.width - x - (strip ? 54 : 3));
  let y = strip ? 2 : 32;
  const row = (pilot: Pick<Pilot, 'name' | 'color' | 'ship'>, ship: Ship, activity: string, range: string, dx: number, dy: number): void => {
    const col = hex(pilot.color), right = x + w - 3;
    shadeRect(fb, x, y - 1, w, 12, PANEL);
    text(fb, pilot.name, x + 2, y, col);
    const shipX = x + textWidth(pilot.name) + 6;
    const rangeX = right - textWidth(range);
    const hull = `${RACES[ship.race].name} ${ship.def.name}`;
    text(fb, hull.slice(0, Math.max(0, Math.floor((rangeX - shipX - 8) / 4))), shipX, y, WHITE);
    if (range) {
      bearingArrow(fb, rangeX - 5, y + 2, dx, dy, 2, col);
      text(fb, range, rangeX, y, WHITE);
    }
    const bw = 24, bx = right - bw;
    const chars = Math.max(1, Math.floor((bx - x - 4) / 4));
    text(fb, activity.length > chars ? activity.slice(0, chars - 2) + '..' : activity, x + 2, y + 6, col);
    fillRect(fb, bx, y + 6, bw, 5, INK);
    fillRect(fb, bx, y + 6, Math.round(bw * clamp(ship.hull / Math.max(1, ship.hullMax), 0, 1)), 2, hex(0xff8a3a));
    fillRect(fb, bx, y + 9, Math.round(bw * clamp(ship.shield / Math.max(1, ship.shieldMax), 0, 1)), 2, CYAN);
    y += 12;
  };
  for (const q of live) {
    const ship = q.crewOf ?? q.ship, at = !ship.alive && q.boardSeq.phase === 3 && q.boardSeq.ship ? q.boardSeq.ship : ship;
    const dx = at.x - own.x, dy = at.y - own.y, dist = Math.hypot(dx, dy);
    const ax = dx * cam.lrx + dy * cam.lry, ay = dx * cam.lry - dy * cam.lrx;
    row(q, ship, pilotActivity(world, q), dist >= 1000 ? `${(dist / 1000).toFixed(1)}K` : `${Math.round(dist)}`, ax, ay);
    if (at !== own) {
      const tag = edgeTag(fb, cam, q, at, ax, ay);
      if (tag) tags.push(tag);
    }
  }
  for (const d of left) row(d.pilot, d.pilot.ship, 'DISCONNECTED', '', 0, 0);
  drawEdgeTags(fb, tags);
}

/** One line of "what ENTER does here" (or what the autopilot is doing), above the comms panel. */
export function drawPrompt(fb: FrameBuffer, t: string, color = CYAN, y = fb.height - 62): void {
  text(fb, t, Math.floor((fb.width - textWidth(t)) / 2), y, color);
}

/**
 * Target details under the top-right stats: the ship picked with the right mouse button
 * (or, without one, the missile lock's candidate): what it is, who flies it, its condition,
 * armament, standing and the lock status.
 */
export function drawTarget(fb: FrameBuffer, world: World): void {
  const s = world.local.selected ?? world.local.lockOn;
  if (!s || !s.alive || world.veiled(s) === 2) return;
  const p = world.local.ship;
  const W = fb.width;
  // Small and see-through, so the ship it describes still shows behind it. (On a narrow screen it drops
  // below the objective text it would otherwise cover.)
  const pw = Math.min(104, W - 8), x = W - pw - 3, y = W < 430 ? 52 : 26;
  const race = RACES[s.race];
  const rc = hex(race.color);
  const role = s.derelict ? 'DERELICT' : s.mother ? 'CARRIER WING' : s.tag === 'boss' ? 'FLAGSHIP' : ['PILOT', 'MERCHANT', 'PATROL', 'PIRATE', 'FLAGSHIP'][s.role];
  const hostile = world.hostile(p, s);
  const turrets = s.mounts.length;
  const arms = turrets ? `${turrets} GUNS${s.cls === 8 ? ' + WING' : ''}` : `${s.def.guns} GUNS ${s.def.missiles} MSL`;
  const st = Math.round(world.local.standing[s.race]);
  const range = `${(Math.hypot(s.x - p.x, s.y - p.y) / 1000).toFixed(1)}K`;
  const rows: [string, string, number][] = [];
  if (s.derelict) {
    // A dead hull: what matters is what is left aboard.
    const left = world.wreckLeft(s);
    rows.push([s.def.name, left > 0.75 ? 'UNTOUCHED' : left > 0 ? 'PICKED OVER' : 'STRIPPED BARE', left > 0 ? GOLD : DIM]);
  } else {
    rows.push([s.def.name, arms, WHITE]);
    // Standing only where it can change: outlaws are outlaws.
    if (s.role < 3) rows.push(['STANDING', `${st >= 0 ? '+' : ''}${st} ${standingWord(st)}`, hostile ? ALERT : GREEN]);
    // Her race's special (specials.ts), while she has it going.
    if (s.spT > 0) rows.push(['SPECIAL', s.special.name, rc]);
  }
  if (s.down.length) rows.push(['DISABLED', s.down.map((d) => SYSTEM_SHORT[d]).join(' '), GOLD]);
  if (s.overloadT >= 0) rows.push(['REACTOR', `CRITICAL ${Math.ceil(s.overloadT)}`, ALERT]);
  const ph = 30 + rows.length * 7 + 8;
  shadeRect(fb, x, y, pw, ph, hex(0x0c0e18));
  // Corner brackets rather than a full frame: the picked ship in cyan, the lock's candidate in her race's colour.
  const bc = mix(s === world.local.selected ? CYAN : rc, WHITE, worldBeat.kick * 0.16);
  for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + pw - 1, y, -1, 1], [x, y + ph - 1, 1, -1], [x + pw - 1, y + ph - 1, -1, -1]] as const) {
    fillRect(fb, dx > 0 ? cx : cx - 4, cy, 5, 1, bc);
    fillRect(fb, cx, dy > 0 ? cy : cy - 4, 1, 5, bc);
  }
  const maxC = Math.floor((pw - 8) / 4);
  text(fb, s.label.length > maxC ? s.label.slice(0, maxC) : s.label, x + 4, y + 3, rc);
  text(fb, `${race.name} ${role}`, x + 4, y + 10, hostile ? ALERT : DIM);
  text(fb, range, x + pw - 4 - textWidth(range), y + 10, WHITE);
  const bw = pw - 40;
  const barRow = (label: string, v: number, max: number, c: number, yy: number) => {
    text(fb, label, x + 4, yy, DIM);
    fillRect(fb, x + 20, yy + 2, bw, 2, INK);
    fillRect(fb, x + 20, yy + 2, Math.round(bw * Math.max(0, Math.min(1, max > 0 ? v / max : 0))), 2, c);
    const n = `${Math.max(0, Math.round(v))}`;
    text(fb, n, x + pw - 4 - textWidth(n), yy, WHITE);
  };
  barRow('HUL', s.hull, s.hullMax, s.hull < s.hullMax * 0.3 ? ALERT : GREEN, y + 17);
  barRow('SHD', s.shield, s.shieldMax, CYAN, y + 23);
  rows.forEach(([k, v, c], i) => {
    text(fb, k, x + 4, y + 30 + i * 7, DIM);
    text(fb, v, x + pw - 4 - textWidth(v), y + 30 + i * 7, c);
  });
  // Lock status along the bottom.
  const ly = y + ph - 8;
  if (world.local.lock === s) text(fb, 'MISSILE LOCK', x + 4, ly, ALERT);
  else if (world.local.lockOn === s) {
    text(fb, 'LOCKING', x + 4, ly, GOLD);
    fillRect(fb, x + 36, ly + 2, pw - 42, 2, INK);
    fillRect(fb, x + 36, ly + 2, Math.round((pw - 42) * world.local.lockT), 2, GOLD);
  } else if (s.derelict) text(fb, 'ADRIFT - COME ALONGSIDE', x + 4, ly, hex(0xb0a0ff));
  else if (s.captured) text(fb, 'PRIZE - STRUCK HER COLOURS', x + 4, ly, GOLD);
  else if (world.boardable(world.local, s)) text(fb, 'SHIELDS DOWN - BOARD HER', x + 4, ly, hex(0xff9a4a));
  else text(fb, hostile ? (world.missileArmed(world.local) ? 'NOT LOCKED' : 'TARGETED') : 'NOT HOSTILE', x + 4, ly, DIM);
}
