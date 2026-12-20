/**
 * The game's menus: the title menu (continue, new game, load, options) and the pause menu
 * (resume, save, load, options, quit to title). Drawn at full resolution on the overlay canvas
 * in the logo's style; the selected item rides a neon bar that pulses with the kick drum.
 *
 * W/S or the arrows (or the mouse) pick, Enter or a click chooses, A/D change an option, Esc
 * goes back a page.
 *
 * Multiplayer lives here too: HOST GAME opens a session (its code and the pilots who have joined
 * show in the lobby until the host launches) and JOIN GAME takes a code and a pilot name. In a text
 * field the letters type rather than move the selection (codes contain W, A, S and D); the arrows,
 * Tab and Enter move between fields. The menu only asks: main.ts runs the session and tells the menu
 * how it stands through `lobby`.
 *
 * A session is saved by its host (SAVE GAME in the host's pause menu, into session slots of their
 * own: save.ts), and HOST GAME offers LOAD SESSION beside NEW SESSION: the saved sessions with
 * where the party was, who was in it and when. With a saved session, HOST GAME leads with CONTINUE
 * SESSION (the newest), and NEW SESSION asks first; and a host whose page closed or reloaded while
 * hosting finds CONTINUE on the title hosting that session again (game/keep.ts).
 *
 * OPTIONS has EXPORT SAVES and IMPORT SAVES: every save in one file, and back (main.ts does the file).
 *
 * CHANGELOG (ui/changelog.ts) lists what each build added, changed and fixed: a row of the pause
 * menu, and on the title (whose column has no room for another row) a smaller entry in the bottom-left
 * corner that the keys and a pad still reach, after FEEDBACK.
 */
import { DIFFICULTY_BLURBS, DIFFICULTY_NAMES } from '../game/difficulty';
import { SCENARIOS, type Scenario } from '../game/scenarios';
import { TIER_NAMES } from '../game/outfit';
import type { Input } from '../core/input';
import type { MusicPos } from '../audio/music';
import { sfx } from '../audio/sound';
import { RAZZ_TONES } from './scenes/razz';
import { drawRazzPreview } from './razzPreview';
import { SESSION_SLOTS, SLOTS, describe, describeSession, latestSave, readSave, readSession, type SessionSave, type SessionSlot, type SlotId } from '../game/save';
import { latestSession, readHosting } from '../game/keep';
import { CODE_ALPHABET, CODE_LENGTH } from '../net/code';
import { ChangelogView, drawButton } from './changelog';
import { CHANGELOG, showDate } from '../data/changelog';
import { DEFAULT_PAD, PAD_ACTIONS, PAD_ACTION_NAMES, BIND_BUTTONS, bindSwap, type FlightMap, type PadAction, type PadKind, type PadSettings } from '../core/gamepad';
import { fillGlyphText, glyphName } from './glyphs';
import { keys } from './prompts';
import { PAD_PIC_H, PAD_PIC_W, drawPadPicture } from './padPicture';
import { FrameBuffer } from '../render/framebuffer';

export type MenuAction =
  | { type: 'continue' } | { type: 'new' } | { type: 'load'; slot: SlotId } | { type: 'save'; slot: SlotId }
  | { type: 'combat-test'; key: string; difficulty: number }
  | { type: 'resume' } | { type: 'quit' }
  // Crewing a friend's warship: launch back out in one's own ship.
  | { type: 'crew-launch' }
  // Multiplayer: open a session as host, join one, launch it (host), or leave the lobby.
  // (`hull`: which of the starter ships the pilot flies; `load`: host this saved session again rather than a new one.)
  | { type: 'host'; name: string; hull: number; load?: SessionSlot } | { type: 'join'; code: string; name: string; hull: number } | { type: 'launch' } | { type: 'leave' }
  // The host's SHARE INVITE: a link that opens JOIN GAME with the code filled in.
  | { type: 'share' }
  // A new game's flight sim (game/tutorial.ts): out of it, and into the real game.
  | { type: 'leave-sim' }
  // OPTIONS: every save to a file, and a file of them back in.
  | { type: 'export' } | { type: 'import' }
  // FEEDBACK: the form that mails a note to the game's maker (ui/feedback.ts).
  | { type: 'feedback' };

/** How a session stands, for the lobby page (main.ts keeps it current). */
export interface LobbyState {
  role: 'host' | 'guest' | null;
  /** The session code (shown to the host to read out; the code joined, for a guest). */
  code: string;
  /** The pilots in the session, the host first. */
  pilots: string[];
  /** A line of news: connecting, an error, who joined. */
  status: string;
  /** Waiting on the network (connecting): CONNECT and LAUNCH are held. */
  busy: boolean;
}

const NAME_KEY = 'razz.pilotName';
/** Letters, digits, space and dash; twelve at most. */
const NAME_OK = /^[A-Z0-9 -]$/;

function loadName(): string {
  try { return (localStorage.getItem(NAME_KEY) ?? '').toUpperCase().slice(0, 12); } catch { return ''; }
}
function saveName(n: string): void {
  try { localStorage.setItem(NAME_KEY, n); } catch { /* private window: forget it */ }
}

/** The settings the options page shows and changes. */
export interface MenuOptions {
  sfx(): number;
  sfxStep(d: number): void;
  music(): number;
  musicStep(d: number): void;
  /** MUSICAL WEAPONS: shots pitched to the chord and accented with the bar, or the plain sounds (on the same beat either way). */
  musical(): boolean;
  /** DIFFICULTY: how hard the world fights (difficulty.ts). In a game, that game's (saved with it); on the title, the one a new
   * game starts at. A guest sees the host's and cannot change it (locked). */
  difficulty(inGame: boolean): number;
  difficultyStep(d: number, inGame: boolean): void;
  difficultyLocked(inGame: boolean): boolean;
  musicalToggle(): void;
  sharp(): boolean;
  sharpToggle(): void;
  outlines(): boolean;
  outlinesToggle(): void;
  /** CONTROLS: AUTO / TOUCH / KEYBOARD, and which hand the touch stick is for. */
  controls(): string;
  controlsStep(d: number): void;
  lefty(): boolean;
  leftyToggle(): void;
  /** The free camera (a desktop's: a right-button drag swings the view round). */
  freeCam(): boolean;
  freeCamToggle(): void;
  /** Depth of field: things nearer or farther than the ship blur when the camera is zoomed in. */
  dof(): boolean;
  dofToggle(): void;
  worldPulse(): boolean;
  worldPulseToggle(): void;
  /** SCREEN SHAKE (off unless asked for) and, on a touch screen, VIBRATION. */
  shake?(): boolean;
  shakeToggle?(): void;
  vibrate?(): boolean;
  vibrateToggle?(): void;
  /** OPTIONS > DISPLAY > COCKPIT SCREENS: they turn only by hand (docs/dashboards.md). */
  dashManual?(): boolean;
  dashManualToggle?(): void;
  subtitles?(): boolean;
  subtitlesToggle?(): void;
  /** RAZZ (in a game, not on the title): the look and the skin tone, changed on the spot and saved with the pilot. */
  razzLook(): 'm' | 'f';
  razzLookToggle(): void;
  razzTone(): number;
  razzToneStep(d: number): void;
  /** CONTROLLER (docs/controllers.md): the pad's settings, saved with the rest; and which pad's pictures to draw. */
  pad(): PadSettings;
  padSet(p: PadSettings): void;
  padKind(): PadKind;
}

type Page = 'main' | 'load' | 'save' | 'options' | 'game' | 'sound' | 'display' | 'input' | 'razz' | 'saves' | 'credits' | 'quit' | 'new' | 'mp' | 'host' | 'hostload' | 'hostnew' | 'join' | 'lobby' | 'changelog' | 'combat' | 'pad' | 'padmap';
/** The pages under OPTIONS (back from them goes to OPTIONS), and their titles. */
const OPTION_PAGES: Partial<Record<Page, string>> = { game: 'DIFFICULTY', sound: 'SOUND', display: 'DISPLAY', input: 'CONTROLS', pad: 'CONTROLLER', padmap: 'BUTTONS', razz: 'RAZZ', saves: 'SAVES', credits: 'CREDITS', combat: 'COMBAT TESTS' };
/** Where an options page backs out to, if not OPTIONS itself (CONTROLLER sits under CONTROLS, BUTTONS under CONTROLLER). */
const OPTION_PARENT: Partial<Record<Page, Page>> = { pad: 'input', padmap: 'pad' };
/** The pages whose rows are settings changed with A/D (or a tap on either side). */
const SETTING_PAGES: Page[] = ['game', 'sound', 'display', 'input', 'pad', 'padmap', 'razz', 'combat'];
const FLIGHT_NAMES: Record<FlightMap, string> = { auto: 'AUTO', point: 'POINT TO FLY', classic: 'CLASSIC' };
const FLIGHT_BLURBS: Record<FlightMap, string> = {
  auto: 'POINT TO FLY OVER TOP AND ISO; CLASSIC IN THIRD PERSON AND THE COCKPIT',
  point: 'THE STICK POINTS WHERE TO GO; PUSH FOR THROTTLE, PULL BACK TO BRAKE',
  classic: 'SIDEWAYS TURNS; UP IS THE THROTTLE, DOWN THE BRAKE',
};
const TESTS_PER_PAGE = 5;
const TEST_PAGES = Math.ceil(SCENARIOS.length / TESTS_PER_PAGE);

function combatLine(sc: Scenario): string {
  const allies = sc.a.length - 1;
  const wing = allies ? `WITH ${allies} ${allies === 1 ? 'ALLY' : 'ALLIES'}` : 'SOLO';
  const turrets = sc.a[0].turrets ? ` + AUTO TURRETS ${TIER_NAMES[sc.a[0].turrets]}` : '';
  const loadout = (sc.a[0].up ? 'UPGRADED LOADOUT' : 'STOCK LOADOUT') + turrets;
  if (sc.trench) return 'SOLO / STOCK LOADOUT / RIM GUNS, INTERCEPTORS, THE BELLOWS';
  const enemy = sc.ashgrave ? 'STORY BOSS' : sc.titan !== undefined ? 'TITAN WITH ESCORTS' : `${sc.b.length} HOSTILE${sc.b.length === 1 ? '' : 'S'}`;
  return `${wing} / ${loadout} / ${enemy}`;
}

/** A saved session in one line: when, where the party was, who was in it. */
function sessionLine(d: SessionSave): string {
  const t = describeSession(d);
  return `${t.when}  -  ${t.title}  -  ${t.detail}`;
}

/** The session this browser was hosting when its page closed, if its autosave is still here. */
function wasHosting(): SessionSave | null {
  const h = readHosting(), d = h ? readSession('auto') : null;
  return h && d && d.code === h.code ? d : null;
}
/** `corner`: drawn small in the bottom-left corner, not in the column (the title's CHANGELOG; always the last item). */
interface Item { id: string; label: string; detail?: string; value?: string; off?: boolean; corner?: boolean }

/** Whose game it is: on the title screen and the credits. */
export const COPYRIGHT = '© 2026 JASON DIAZ. ALL RIGHTS RESERVED.';

/** The credits (OPTIONS > CREDITS), one line each: who made the game, and what was made with which tools. */
const CREDITS: [string, string][] = [
  ['RAZZMATAZZ', COPYRIGHT],
  ['CREATED BY', 'JASON DIAZ - GAME DESIGN, STORY AND DIRECTION'],
  ['SHIPS, STATIONS, GATE', 'BUILT IN BLENDER FOR THIS GAME'],
  ['SOUND EFFECTS', 'GENERATED WITH ELEVENLABS (ELEVENLABS.IO)'],
  ['ABOUT AI', 'THE SOUND EFFECTS IN THIS GAME ARE AI-GENERATED'],
  ['PRIVACY', 'SENDS ANONYMOUS PLAY STATS AND CRASH REPORTS'],
];

export class GameMenu {
  page: Page = 'main';
  private sel = 0;
  private testPage = 0;
  private testDifficulty = 0;
  private flash = '';
  private flashT = 0;
  /** Each row's click target; a setting's row also has where its value sits (left of it turns it down, right up). */
  private rects: { x: number; y: number; w: number; h: number; split?: number }[] = [];
  /** When the title menu first showed (music bars), for its entrance. */
  private shownAt = -1;
  private lastMx = -1;
  private lastMy = -1;
  /** What the join page's fields hold. */
  private codeText = '';
  private nameText = loadName();
  private caretT = 0;
  /** The session as main.ts reports it. */
  lobby: LobbyState = { role: null, code: '', pilots: [], status: '', busy: false };
  /** The starter ships a pilot may pick for a session (their names), and the one picked. */
  /** A new pilot's race and hull class on the HOST and JOIN pages (any of the race's hulls, as a new game offers). */
  races: string[] = [];
  raceSel = 0;
  hulls: string[] = [];
  hullSel = 0;
  /** The race and hull chosen, as one index into the session's hull list (race by race, class by class). */
  hullChoice(): number {
    return this.races.length ? this.raceSel * this.hulls.length + this.hullSel : this.hullSel;
  }
  /** The CHANGELOG page. */
  private log = new ChangelogView();
  /** In a session (the pause menu then offers leaving it rather than saving and loading). */
  session: 'host' | 'guest' | null = null;
  /** The session's code, shown on the pause menu so it can be read out to friends ('' if none). */
  sessionCode = '';
  /** Crewing a friend's warship (the pause menu then offers LAUNCH, with this line under it); '' if not. */
  crewing = '';
  /** Touch mode: rows are bigger to tap, and the hints speak of tapping. */
  touch = false;
  /** A line under SHARE INVITE once it has been used (shared, or copied). */
  shareNote = '';
  /** In a new game's flight sim: the pause menu offers LEAVE THE SIMULATOR. */
  sim = false;
  /** A throwaway fight has no save actions. */
  combatTest = false;
  /** Opened on foot aboard a ship (single player): no saving there, the save would not hold the deck. */
  aboard = false;

  constructor(readonly mode: 'title' | 'pause', private opts: MenuOptions) {}

  /** A line of news at the foot of the menu for a few seconds (why a session ended). */
  notice(text: string, seconds = 6): void {
    this.flash = text;
    this.flashT = seconds;
  }

  reset(): void {
    this.page = 'main';
    this.sel = 0;
    this.aboard = false;
    this.shownAt = -1;
    this.flash = '';
  }

  private items(): Item[] {
    const pct = (v: number): string => `${Math.round(v * 10)}`;
    switch (this.page) {
      case 'main': {
        // The host saves the whole session: the world and every pilot in it.
        const launch: Item[] = this.crewing ? [{ id: 'crew-launch', label: 'LAUNCH', detail: this.crewing }] : [];
        // (In a session the code shows over the menu, and a link to it can be sent from here as from the lobby.)
        const share: Item[] = this.sessionCode ? [{ id: 'share', label: 'SHARE INVITE', detail: this.shareNote || 'A LINK THAT JOINS THIS SESSION' }] : [];
        if (this.mode === 'pause' && this.session === 'host') return [
          { id: 'resume', label: 'RESUME' }, ...launch, ...share, { id: 'save', label: 'SAVE GAME', detail: 'THE WHOLE SESSION: THE WORLD AND EVERY PILOT' },
          { id: 'options', label: 'OPTIONS' }, { id: 'changelog', label: 'CHANGELOG' }, { id: 'quit', label: 'CLOSE SESSION' },
        ];
        if (this.mode === 'pause' && this.session) return [
          { id: 'resume', label: 'RESUME' }, ...launch, ...share, { id: 'options', label: 'OPTIONS' }, { id: 'changelog', label: 'CHANGELOG' }, { id: 'quit', label: 'LEAVE SESSION' },
        ];
        const sim: Item[] = this.sim ? [{ id: 'leave-sim', label: 'LEAVE THE SIMULATOR', detail: 'SKIP THE FLIGHT SCHOOL AND START THE GAME' }] : [];
        if (this.mode === 'pause') return [
          { id: 'resume', label: 'RESUME' }, ...sim,
          ...(!this.combatTest ? [{ id: 'save', label: 'SAVE GAME', off: this.aboard, detail: this.aboard ? 'NOT ABOARD ANOTHER SHIP' : undefined }, { id: 'load', label: 'LOAD GAME' }] : []),
          { id: 'options', label: 'OPTIONS' }, { id: 'changelog', label: 'CHANGELOG' }, { id: 'quit', label: 'QUIT TO TITLE' },
        ];
        const last = latestSave(), hosted = wasHosting();
        const out: Item[] = [];
        // The page closed (or reloaded) while this browser hosted a session: CONTINUE opens it again.
        if (hosted) out.push({ id: 'continue-host', label: 'CONTINUE', detail: `HOST YOUR SESSION AGAIN  -  ${sessionLine(hosted)}` });
        else if (last) { const d = describe(last.data); out.push({ id: 'continue', label: 'CONTINUE', detail: `${d.title}  -  ${d.detail}` }); }
        out.push({ id: 'new', label: 'NEW GAME' }, { id: 'load', label: 'LOAD GAME', off: !last }, { id: 'mp', label: 'MULTIPLAYER' }, { id: 'options', label: 'OPTIONS' }, { id: 'feedback', label: 'FEEDBACK' });
        // (In the corner: the column is full. Its line says when the newest build went live.)
        out.push({ id: 'changelog', label: 'CHANGELOG', detail: CHANGELOG.length ? `UPDATED ${showDate(CHANGELOG[0].date)}` : undefined, corner: true });
        return out;
      }
      case 'mp': return [
        { id: 'host', label: 'HOST GAME', detail: 'OPEN A SESSION AND SHARE ITS CODE' },
        { id: 'join', label: 'JOIN GAME', detail: "ENTER A FRIEND'S CODE" },
        { id: 'back', label: 'BACK' },
      ];
      case 'host': {
        // A saved session is what a host most likely wants: it comes first (a NEW one asks before it starts).
        const last = latestSession();
        return [
          ...(last ? [{ id: 'host-continue', label: 'CONTINUE SESSION', detail: sessionLine(last.data) }] : []),
          { id: 'name', label: 'PILOT', value: this.nameField() },
          ...this.hullItem(),
          { id: 'host-new', label: 'NEW SESSION', detail: 'A FRESH SECTOR FOR UP TO FOUR PILOTS', off: !this.nameText.trim() },
          {
            id: 'host-load', label: 'LOAD SESSION', off: !last,
            detail: last ? 'HOST A SAVED SESSION AGAIN, UNDER ITS OLD CODE IF IT IS FREE' : 'NO SAVED SESSIONS YET',
          },
          { id: 'back', label: 'BACK' },
        ];
      }
      case 'hostnew': return [
        { id: 'host-new-yes', label: 'START A NEW SESSION?', detail: 'THE SAVED ONE STAYS IN LOAD SESSION' },
        { id: 'back', label: 'BACK' },
      ];
      case 'hostload': {
        // (The earlier autosave, put aside when a new session began, shows only while it holds one.)
        const out: Item[] = SESSION_SLOTS.filter((s) => s !== 'prev' || readSession(s)).map((s) => {
          const d = readSession(s);
          const name = s === 'auto' ? 'AUTOSAVE' : s === 'prev' ? 'EARLIER AUTOSAVE' : `SLOT ${s}`;
          if (!d) return { id: `slot:${s}`, label: name, detail: 'EMPTY', off: true };
          const t = describeSession(d);
          return { id: `slot:${s}`, label: name, detail: `${t.title}  -  ${t.detail}  -  ${t.when}` };
        });
        out.push({ id: 'back', label: 'BACK' });
        return out;
      }
      case 'join': return [
        { id: 'code', label: 'CODE', value: this.codeField() },
        { id: 'name', label: 'PILOT', value: this.nameField() },
        ...this.hullItem(),
        { id: 'connect', label: this.lobby.busy ? 'CONNECTING...' : 'CONNECT', detail: this.lobby.status || undefined, off: this.lobby.busy || this.codeText.length !== CODE_LENGTH || !this.nameText.trim() },
        { id: 'back', label: 'BACK' },
      ];
      case 'lobby': {
        const L = this.lobby, host = L.role === 'host';
        const who = L.pilots.length ? L.pilots.join('   ') : '-';
        return [
          { id: 'pilots', label: `${L.pilots.length} OF 4 PILOTS`, detail: who, off: true },
          host
            ? { id: 'launch', label: 'LAUNCH', detail: L.status || 'FRIENDS JOIN WITH THE CODE ABOVE', off: L.busy }
            : { id: 'waiting', label: 'WAITING FOR THE HOST', detail: L.status || 'THE HOST LAUNCHES THE SESSION', off: true },
          ...(host ? [{ id: 'share', label: 'SHARE INVITE', detail: this.shareNote || 'A LINK THAT JOINS THIS SESSION', off: !L.code || L.busy }] : []),
          { id: 'leave', label: host ? 'CLOSE SESSION' : 'LEAVE' },
        ];
      }
      case 'load':
      case 'save': {
        const slots = this.page === 'save' ? SLOTS.filter((s) => s !== 'auto') : SLOTS;
        const out: Item[] = slots.map((s) => {
          const name = s === 'auto' ? 'AUTOSAVE' : `SLOT ${s}`;
          if (this.session === 'host') {
            // A session's slots are its own: single-player saves are not touched.
            const q = readSession(s);
            if (!q) return { id: `slot:${s}`, label: name, detail: 'EMPTY' };
            const t = describeSession(q);
            return { id: `slot:${s}`, label: name, detail: `${t.title}  -  ${t.detail}  -  ${t.when}` };
          }
          const d = readSave(s);
          if (!d) return { id: `slot:${s}`, label: name, detail: 'EMPTY', off: this.page === 'load' };
          const t = describe(d);
          return { id: `slot:${s}`, label: name, detail: `${t.title}  -  ${t.detail}  -  ${t.when}` };
        });
        out.push({ id: 'back', label: 'BACK' });
        return out;
      }
      // Options in a few short pages, so no page is a crowd: SOUND, DISPLAY, CONTROLS, SAVES.
      case 'options': return [
        { id: 'opt:game', label: 'DIFFICULTY', value: DIFFICULTY_NAMES[this.opts.difficulty(this.mode === 'pause')] },
        ...(this.mode === 'title' && !this.session && !this.lobby.role && !this.lobby.busy ? [{ id: 'opt:combat', label: 'COMBAT TESTS' }] : []),
        { id: 'opt:sound', label: 'SOUND' },
        { id: 'opt:display', label: 'DISPLAY' },
        { id: 'opt:input', label: 'CONTROLS' },
        ...(this.mode === 'pause' ? [{ id: 'opt:razz', label: 'RAZZ' }] : []),
        ...(!this.combatTest ? [{ id: 'opt:saves', label: 'SAVES' }] : []),
        { id: 'feedback', label: 'FEEDBACK' },
        { id: 'credits', label: 'CREDITS' },
        { id: 'back', label: 'BACK' },
      ];
      case 'combat': {
        const first = this.testPage * TESTS_PER_PAGE;
        return [
          { id: 'test-difficulty', label: 'DIFFICULTY', value: DIFFICULTY_NAMES[this.testDifficulty] },
          ...SCENARIOS.slice(first, first + TESTS_PER_PAGE).map((sc) => ({ id: `test:${sc.key}`, label: sc.name, detail: combatLine(sc) })),
          { id: 'test-next', label: 'NEXT PAGE', detail: `${this.testPage + 1} / ${TEST_PAGES}` },
          { id: 'back', label: 'BACK' },
        ];
      }
      case 'game': return [
        { id: 'difficulty', label: 'DIFFICULTY', value: DIFFICULTY_NAMES[this.opts.difficulty(this.mode === 'pause')], off: this.opts.difficultyLocked(this.mode === 'pause'),
          detail: this.opts.difficultyLocked(this.mode === 'pause') ? 'THE HOST SETS IT FOR THE SESSION' : DIFFICULTY_BLURBS[this.opts.difficulty(this.mode === 'pause')] },
        { id: 'back', label: 'BACK' },
      ];
      case 'sound': return [
        { id: 'sfx', label: 'SOUND EFFECTS', value: pct(this.opts.sfx()) },
        { id: 'music', label: 'MUSIC', value: pct(this.opts.music()) },
        { id: 'musical', label: 'MUSICAL WEAPONS', value: this.opts.musical() ? 'ON' : 'OFF' },
        { id: 'back', label: 'BACK' },
      ];
      case 'display': return [
        { id: 'sharp', label: 'TEXT', value: this.opts.sharp() ? 'SHARP' : 'PIXEL' },
        { id: 'outlines', label: 'SHIP OUTLINES', value: this.opts.outlines() ? 'ON' : 'OFF' },
        { id: 'dof', label: 'DEPTH OF FIELD', value: this.opts.dof() ? 'ON' : 'OFF', detail: 'BLURS WHAT IS NEARER OR FARTHER THAN YOUR SHIP WHEN ZOOMED IN' },
        { id: 'worldpulse', label: 'WORLD PULSE', value: this.opts.worldPulse() ? 'ON' : 'OFF', detail: 'LIGHTS AND HUD ACCENTS FOLLOW THE BEAT' },
        { id: 'shake', label: 'SCREEN SHAKE', value: this.opts.shake?.() ? 'ON' : 'OFF', detail: 'THE VIEW JOLTS ON HITS, BLASTS AND LAUNCHES (CAMERA ONLY)' },
        // (Phones and tablets: the buzz in the hand. Others have no motor to ask.)
        ...(this.touch ? [{ id: 'vibrate', label: 'VIBRATION', value: this.opts.vibrate?.() !== false ? 'ON' : 'OFF', detail: 'SHORT BUZZES ON HITS, KILLS AND LANDINGS' }] : []),
        { id: 'dashpages', label: 'COCKPIT SCREENS', value: this.opts.dashManual?.() ? 'MANUAL' : 'AUTO', detail: this.opts.dashManual?.() ? 'THE SCREENS TURN ONLY BY HAND: Q AND E, A RIGHT CLICK OR A TAP' : 'THE SCREENS TURN BY THEMSELVES TO A LOCK, A HARD HIT OR A CALL' },
        { id: 'subtitles', label: 'SUBTITLES', value: this.opts.subtitles?.() ? 'ON' : 'OFF', detail: 'SHOW THE WORDS OF VOICED COMM LINES. LINES WITH NO VOICE ALWAYS SHOW THEIRS.' },
        // (A mouse's: on a touch screen two fingers already turn the view.)
        ...(this.touch ? [] : [{ id: 'freecam', label: 'FREE CAMERA', value: this.opts.freeCam() ? 'ON' : 'OFF', detail: 'RIGHT MOUSE DRAG SWINGS THE VIEW - MIDDLE BUTTON TARGETS' }]),
        { id: 'back', label: 'BACK' },
      ];
      case 'input': return [
        { id: 'controls', label: 'CONTROLS', value: this.opts.controls() },
        { id: 'hand', label: 'TOUCH STICK', value: this.opts.lefty() ? 'RIGHT HAND' : 'LEFT HAND' },
        { id: 'opt:pad', label: 'CONTROLLER' },
        { id: 'back', label: 'BACK' },
      ];
      case 'pad': {
        const s = this.opts.pad();
        return [
          { id: 'padflight', label: 'FLIGHT STICK', value: FLIGHT_NAMES[s.flight], detail: FLIGHT_BLURBS[s.flight] },
          { id: 'padsens', label: 'STICK RESPONSE', value: s.sens.toFixed(2), detail: 'BELOW 1 GENTLE NEAR THE MIDDLE; ABOVE 1 QUICK' },
          { id: 'paddead', label: 'DEAD ZONE', value: pct(s.dead), detail: 'RAISE IT IF A RESTING STICK DRIFTS' },
          { id: 'padinvert', label: 'INVERT SIGHT', value: s.invert ? 'ON' : 'OFF', detail: 'FROM THE COCKPIT AND TURRETS: STICK UP LOOKS DOWN' },
          { id: 'padrumble', label: 'RUMBLE', value: pct(s.rumble) },
          { id: 'opt:padmap', label: 'BUTTONS' },
          { id: 'back', label: 'BACK' },
        ];
      }
      case 'padmap': {
        const s = this.opts.pad(), k = this.opts.padKind();
        return [
          ...PAD_ACTIONS.map((a) => ({ id: `bind:${a}`, label: PAD_ACTION_NAMES[a], value: glyphName(s.binds[a], k) })),
          { id: 'padreset', label: 'RESET TO DEFAULTS' },
          { id: 'back', label: 'BACK' },
        ];
      }
      case 'razz': return [
        { id: 'razzlook', label: 'LOOK', value: this.opts.razzLook() === 'f' ? 'FEMALE' : 'MALE' },
        { id: 'razztone', label: 'SKIN', value: `${this.opts.razzTone() + 1} OF ${RAZZ_TONES.length}` },
        { id: 'back', label: 'BACK' },
      ];
      case 'saves': return [
        { id: 'export', label: 'EXPORT SAVES', detail: 'EVERY SAVE, SESSION AND PILOT IN ONE FILE' },
        { id: 'import', label: 'IMPORT SAVES', detail: 'READ A SAVES FILE BACK IN (THE NEWER OF EACH IS KEPT)' },
        { id: 'back', label: 'BACK' },
      ];
      // (The credits themselves are text over the menu: see `draw`.)
      case 'credits': return [{ id: 'back', label: 'BACK' }];
      // (The changelog is a page of its own: its keys, pointer and drawing are in ui/changelog.ts.)
      case 'changelog': return [{ id: 'back', label: 'BACK' }];
      case 'quit': return [
        this.session === 'host' ? { id: 'quit-yes', label: 'CLOSE SESSION', detail: 'THE SESSION ENDS FOR EVERYONE IN IT' }
          : this.session === 'guest' ? { id: 'quit-yes', label: 'LEAVE SESSION', detail: 'YOUR PILOT LEAVES; THE OTHERS PLAY ON' }
          : { id: 'quit-yes', label: 'QUIT TO TITLE', detail: 'PROGRESS SINCE YOUR LAST SAVE IS LOST' },
        { id: 'back', label: 'STAY' },
      ];
      case 'new': return [{ id: 'new-yes', label: 'START A NEW GAME' }, { id: 'back', label: 'BACK' }];
    }
  }

  private padPic: { fb: FrameBuffer; c: HTMLCanvasElement } | null = null;
  /** The pad picture (ui/padPicture.ts) to the right of the rows, scaled like the game's pixels. */
  private drawPad(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    if (!this.padPic) { const fb = new FrameBuffer(); fb.resize(PAD_PIC_W, PAD_PIC_H); this.padPic = { fb, c: document.createElement('canvas') }; }
    const { fb, c } = this.padPic;
    fb.color.fill(0);
    drawPadPicture(fb, 0, 0, this.opts.pad().binds, this.opts.padKind());
    if (c.width !== fb.width) { c.width = fb.width; c.height = fb.height; }
    c.getContext('2d')!.putImageData(fb.image, 0, 0);
    const k = Math.max(1, Math.floor(H / 270)), w = fb.width * k, h = fb.height * k;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 1;
    ctx.drawImage(c, Math.round(W - w - H * 0.04), Math.round(H * 0.5 - h / 2), w, h);
    ctx.restore();
  }

  /** OPTIONS > CONTROLLER: a setting stepped down (-1) or up (+1). A button row takes the next button, and whichever action had it takes this one's. */
  private padStep(id: string, d: number): void {
    const s = { ...this.opts.pad() }, n = (v: number): number => Math.round(v * 100) / 100;
    const flights: FlightMap[] = ['auto', 'point', 'classic'];
    if (id === 'padflight') s.flight = flights[(flights.indexOf(s.flight) + d + 3) % 3];
    else if (id === 'padsens') s.sens = n(Math.max(0.5, Math.min(2, s.sens + d * 0.25)));
    else if (id === 'paddead') s.dead = n(Math.max(0.1, Math.min(0.4, s.dead + d * 0.05)));
    else if (id === 'padinvert') s.invert = !s.invert;
    else if (id === 'padrumble') s.rumble = n(Math.max(0, Math.min(1, s.rumble + d * 0.25)));
    else if (id.startsWith('bind:')) {
      const a = id.slice(5) as PadAction, i = BIND_BUTTONS.indexOf(s.binds[a]);
      s.binds = bindSwap(s.binds, a, BIND_BUTTONS[(i + d + BIND_BUTTONS.length) % BIND_BUTTONS.length]);
    }
    this.opts.padSet(s);
  }

  /** The session is up (hosting, or joined): show the lobby. */
  showLobby(): void {
    this.go('lobby');
    this.lobbyAuto = true;
  }

  /**
   * Until the player moves the selection, the lobby keeps it on the first thing that can be chosen:
   * LAUNCH is held while the session opens, and Enter must not land on CLOSE SESSION meanwhile.
   */
  private lobbyAuto = false;

  /** The text field chosen, if any (main.ts opens the phone's keyboard for it). */
  typingField(): 'code' | 'name' | null {
    if (this.page !== 'join' && this.page !== 'host') return null;
    const id = this.items()[this.sel]?.id;
    return id === 'code' || id === 'name' ? id : null;
  }

  /** An invite link was opened (?join=CODE): JOIN GAME, with the code filled in and the pilot's name next. */
  openJoin(code: string): void {
    this.codeText = code.slice(0, CODE_LENGTH);
    this.lobby.status = '';
    this.go('join');
    const items = this.items();
    const next = items.findIndex((q) => (q.id === 'name' && !this.nameText.trim()) || (q.id === 'connect' && !q.off));
    if (next >= 0) this.sel = next;
    else this.sel = items.findIndex((q) => q.id === 'name');
  }

  /** Back to the title's first page (the session ended or failed). */
  showMain(): void {
    this.go('main');
  }

  private hullItem(): Item[] {
    if (!this.hulls.length) return [];
    const ship: Item = { id: 'hull', label: 'SHIP', value: this.hulls[this.hullSel] ?? this.hulls[0] };
    return this.races.length ? [{ id: 'race', label: 'RACE', value: this.races[this.raceSel] ?? this.races[0] }, ship] : [ship];
  }

  private codeField(): string {
    const blink = this.caretT % 1 < 0.5;
    return (this.codeText + (this.codeText.length < CODE_LENGTH ? (blink ? '_' : ' ') : '')).padEnd(CODE_LENGTH, '.');
  }

  private nameField(): string {
    return (this.nameText || '') + (this.caretT % 1 < 0.5 ? '_' : ' ');
  }

  private go(page: Page, focus?: string): void {
    this.page = page;
    this.sel = 0;
    const it = this.items();
    const f = focus ? it.findIndex((q) => q.id === focus && !q.off) : -1;
    if (f >= 0) { this.sel = f; return; }
    while (this.sel < it.length - 1 && it[this.sel].off) this.sel++;
  }
  /** Out of an options page to the one it sits in, with the way back in highlighted. */
  private upOptions(): void {
    const from = this.page;
    this.go(OPTION_PARENT[from] ?? 'options', `opt:${from}`);
  }

  /**
   * Keys and the pointer (in overlay pixels). Returns what was chosen, if anything.
   * `clicked`: the pointer was pressed this frame.
   */
  handle(input: Input, mx: number, my: number, clicked: boolean): MenuAction | null {
    // The changelog has the keys and the pointer to itself; back from it, CHANGELOG is still chosen.
    if (this.page === 'changelog') {
      // (The pointer is followed meanwhile, so one resting on a row does not pick it on the way back.)
      this.lastMx = mx;
      this.lastMy = my;
      if (this.log.handle(input, mx, my, clicked) === 'back') {
        sfx('uiBack');
        this.go('main');
        this.sel = Math.max(0, this.items().findIndex((q) => q.id === 'changelog'));
      }
      return null;
    }
    const items = this.items();
    const n = items.length;
    if (this.sel >= n) this.sel = n - 1;
    if (this.page === 'lobby' && this.lobbyAuto) {
      // (The host's LAUNCH even while it is held: Enter then does nothing until the session is open.)
      const k = items.findIndex((q) => q.id === 'launch' || !q.off);
      if (k >= 0) this.sel = k;
    }
    const move = (d: number): void => {
      this.lobbyAuto = false;
      let k = this.sel;
      for (let i = 0; i < n; i++) { k = (k + d + n) % n; if (!items[k].off) break; }
      if (k !== this.sel) { this.sel = k; sfx('uiMove'); }
    };
    const field = this.page === 'join' || this.page === 'host' ? items[this.sel]?.id : '';
    const typing = field === 'code' || field === 'name';
    if (typing) {
      // Letters go into the field; the arrows, Tab and Enter move on.
      for (const ch of input.typed.toUpperCase()) {
        if (field === 'code' && CODE_ALPHABET.includes(ch) && this.codeText.length < CODE_LENGTH) this.codeText += ch;
        if (field === 'name' && NAME_OK.test(ch) && this.nameText.length < 12 && !(ch === ' ' && !this.nameText)) { this.nameText += ch; saveName(this.nameText); }
      }
      if (input.pressed('Backspace')) {
        if (field === 'code') this.codeText = this.codeText.slice(0, -1);
        else { this.nameText = this.nameText.slice(0, -1); saveName(this.nameText); }
      }
      if (input.pressed('ArrowUp')) move(-1);
      if (input.pressed('ArrowDown') || input.pressed('Tab') || input.pressed('Enter')) { move(1); return null; }
    } else {
      if (input.pressed('KeyW') || input.pressed('ArrowUp')) move(-1);
      if (input.pressed('KeyS') || input.pressed('ArrowDown')) move(1);
    }
    // The pointer: moving over an item picks it, a click chooses. A mouse left resting over the
    // menu does not hold the selection, so the keys still work.
    const moved = Math.abs(mx - this.lastMx) + Math.abs(my - this.lastMy) > 2;
    this.lastMx = mx;
    this.lastMy = my;
    let clickedItem = -1;
    for (let i = 0; i < this.rects.length && i < n; i++) {
      const r = this.rects[i];
      if (mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h && !items[i].off) {
        if ((moved || clicked) && this.sel !== i) { this.sel = i; this.lobbyAuto = false; sfx('uiMove'); }
        if (clicked) clickedItem = i;
      }
    }
    const it = items[this.sel];
    const left = input.pressed('KeyA') || input.pressed('ArrowLeft'), right = input.pressed('KeyD') || input.pressed('ArrowRight');
    const choose = (!typing && (input.pressed('Enter') || input.pressed('Space'))) || clickedItem >= 0;
    if (input.pressed('Escape') || (!typing && input.pressed('Backspace'))) {
      // Backing out of the lobby leaves the session.
      if (this.page === 'lobby') { sfx('uiBack'); this.go('main'); return { type: 'leave' }; }
      // Still looking for the host: Esc calls it off.
      if (this.page === 'join' && this.lobby.busy) { sfx('uiBack'); this.go('main'); return { type: 'leave' }; }
      if (this.page === 'hostload' || this.page === 'hostnew') { sfx('uiBack'); this.go('host'); return null; }
      if (OPTION_PAGES[this.page]) { sfx('uiBack'); this.upOptions(); return null; }
      if (this.page !== 'main') { sfx('uiBack'); this.go('main'); return null; }
      if (this.mode === 'pause') { sfx('uiBack'); return { type: 'resume' }; }
      return null;
    }
    // Options change with A/D, or a click on the left or right half of the row.
    if (it && (it.id === 'hull' || it.id === 'race')) {
      let d = left ? -1 : right ? 1 : 0;
      if (clickedItem >= 0) { const r = this.rects[clickedItem]; d = mx < (r.split ?? r.x + r.w / 2) ? -1 : 1; }
      // Enter moves on down the form, as it does from the fields above.
      else if (choose) { move(1); return null; }
      if (d && it.id === 'race') { this.raceSel = (this.raceSel + d + this.races.length) % this.races.length; sfx('uiTab'); }
      else if (d) { this.hullSel = (this.hullSel + d + this.hulls.length) % this.hulls.length; sfx('uiTab'); }
      return null;
    }
    if (SETTING_PAGES.includes(this.page) && it && it.value !== undefined) {
      let d = left ? -1 : right ? 1 : 0;
      if (clickedItem >= 0) { const r = this.rects[clickedItem]; d = mx < (r.split ?? r.x + r.w / 2) ? -1 : 1; }
      if (d) {
        if (it.id === 'test-difficulty') this.testDifficulty = (this.testDifficulty + d + DIFFICULTY_NAMES.length) % DIFFICULTY_NAMES.length;
        else if (it.id === 'sfx') this.opts.sfxStep(d * 0.1);
        else if (it.id === 'music') this.opts.musicStep(d * 0.1);
        else if (it.id === 'difficulty') { if (!it.off) this.opts.difficultyStep(d, this.mode === 'pause'); }
        else if (it.id === 'musical') this.opts.musicalToggle();
        else if (it.id === 'sharp') this.opts.sharpToggle();
        else if (it.id === 'outlines') this.opts.outlinesToggle();
        else if (it.id === 'dof') this.opts.dofToggle();
        else if (it.id === 'worldpulse') this.opts.worldPulseToggle();
        else if (it.id === 'shake') this.opts.shakeToggle?.();
        else if (it.id === 'vibrate') this.opts.vibrateToggle?.();
        else if (it.id === 'dashpages') this.opts.dashManualToggle?.();
        else if (it.id === 'subtitles') this.opts.subtitlesToggle?.();
        else if (it.id === 'freecam') this.opts.freeCamToggle();
        else if (it.id === 'controls') this.opts.controlsStep(d);
        else if (it.id === 'hand') this.opts.leftyToggle();
        else if (it.id === 'razzlook') this.opts.razzLookToggle();
        else if (it.id === 'razztone') this.opts.razzToneStep(d);
        else if (it.id.startsWith('pad') || it.id.startsWith('bind:')) this.padStep(it.id, d);
        sfx('uiTab');
        return null;
      }
    }
    if (!choose || !it || it.off) return null;
    sfx('uiSelect');
    if (it.id.startsWith('test:')) return { type: 'combat-test', key: it.id.slice(5), difficulty: this.testDifficulty };
    if (it.id === 'back') {
      if (this.page === 'hostload' || this.page === 'hostnew') { this.go('host'); return null; }
      if (OPTION_PAGES[this.page]) { this.upOptions(); return null; }
      const calledOff = this.page === 'join' && this.lobby.busy;
      this.go('main');
      return calledOff ? { type: 'leave' } : null;
    }
    switch (it.id) {
      case 'continue': return { type: 'continue' };
      case 'new': if (this.mode === 'pause') { this.go('new'); return null; } return { type: 'new' };
      case 'new-yes': return { type: 'new' };
      case 'load': this.go('load'); return null;
      case 'save': this.go('save'); return null;
      case 'options': this.go('options'); return null;
      case 'opt:combat':
        this.testPage = 0;
        this.testDifficulty = this.opts.difficulty(false);
        this.go('combat');
        return null;
      case 'test-next':
        this.testPage = (this.testPage + 1) % TEST_PAGES;
        this.sel = this.items().findIndex((q) => q.id === 'test-next');
        return null;
      case 'opt:game': this.go('game'); return null;
      case 'opt:sound': this.go('sound'); return null;
      case 'opt:display': this.go('display'); return null;
      case 'opt:input': this.go('input'); return null;
      case 'opt:razz': this.go('razz'); return null;
      case 'opt:pad': this.go('pad'); return null;
      case 'opt:padmap': this.go('padmap'); return null;
      case 'padreset': this.opts.padSet({ ...this.opts.pad(), binds: { ...DEFAULT_PAD.binds } }); this.notice('BUTTONS RESET'); return null;
      case 'opt:saves': this.go('saves'); return null;
      case 'credits': this.go('credits'); return null;
      case 'changelog': this.log.open(); this.go('changelog'); return null;
      case 'resume': return { type: 'resume' };
      case 'crew-launch': return { type: 'crew-launch' };
      case 'quit': this.go('quit'); return null;
      case 'quit-yes': return { type: 'quit' };
      case 'mp': this.go('mp'); return null;
      case 'host': this.go('host'); return null;
      case 'join': this.lobby.status = ''; this.go('join'); return null;
      case 'host-new': if (latestSession()) { this.go('hostnew'); return null; } return { type: 'host', name: this.nameText.trim(), hull: this.hullChoice() };
      case 'host-new-yes': return { type: 'host', name: this.nameText.trim(), hull: this.hullChoice() };
      case 'host-continue': { const l = latestSession(); return l ? { type: 'host', name: this.nameText.trim(), hull: this.hullChoice(), load: l.slot } : null; }
      case 'continue-host': return wasHosting() ? { type: 'host', name: this.nameText.trim(), hull: this.hullChoice(), load: 'auto' } : null;
      case 'export': return { type: 'export' };
      case 'import': return { type: 'import' };
      case 'feedback': return { type: 'feedback' };
      case 'host-load': this.go('hostload'); return null;
      case 'connect': return { type: 'join', code: this.codeText, name: this.nameText.trim(), hull: this.hullChoice() };
      case 'launch': return { type: 'launch' };
      case 'leave': this.go('main'); return { type: 'leave' };
      case 'share': return { type: 'share' };
      case 'leave-sim': return { type: 'leave-sim' };
    }
    if (it.id.startsWith('slot:')) {
      const slot = it.id.slice(5) as SlotId;
      if (this.page === 'load') return { type: 'load', slot };
      if (this.page === 'hostload') return { type: 'host', name: this.nameText.trim(), hull: this.hullChoice(), load: slot as SessionSlot };
      this.flash = `${this.session === 'host' ? 'SESSION SAVED' : 'SAVED'} TO ${slot === 'auto' ? 'AUTOSAVE' : `SLOT ${slot}`}`;
      this.flashT = 1.6;
      return { type: 'save', slot };
    }
    return null;
  }

  /**
   * Draw on the overlay. `top`: where the menu starts (a fraction of the height); `enter`: the
   * music bar the title menu began at (items slide in one per beat after it).
   */
  draw(ctx: CanvasRenderingContext2D, pos: MusicPos, dt: number, top: number): void {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const items = this.items();
    if (this.shownAt < 0) this.shownAt = pos.bars;
    const kick = Math.exp(-pos.frac * 7);
    const size = H * 0.042, gap = H * 0.072, cx = W / 2;
    this.flashT = Math.max(0, this.flashT - dt);
    if (this.page === 'changelog') { this.log.draw(ctx, kick, dt, this.touch, (t, x, y, s) => this.chrome(ctx, t, x, y, s)); return; }
    ctx.save();
    if (this.mode === 'pause') {
      // A dark glass panel over the paused game.
      ctx.fillStyle = 'rgba(8,4,20,0.72)';
      ctx.fillRect(0, 0, W, H);
      this.chrome(ctx, this.page === 'options' ? 'OPTIONS' : OPTION_PAGES[this.page] ? OPTION_PAGES[this.page]! : this.page === 'save' ? (this.session ? 'SAVE THE SESSION' : 'SAVE GAME') : this.page === 'load' ? 'LOAD GAME' : this.session ? (this.page === 'quit' ? (this.session === 'host' ? 'CLOSE THE SESSION?' : 'LEAVE THE SESSION?') : 'IN SESSION') : 'PAUSED', cx, H * 0.2, H * 0.075);
      // The session's code under the heading, to read out to a friend.
      if (this.session && this.sessionCode && this.page === 'main') this.chrome(ctx, `CODE  ${this.sessionCode.split('').join(' ')}`, cx, H * 0.285, H * 0.045);
    } else if (this.page === 'combat') {
      ctx.fillStyle = 'rgba(8,4,20,0.92)';
      ctx.fillRect(0, 0, W, H);
      this.chrome(ctx, 'COMBAT TESTS', cx, H * 0.12, Math.min(H * 0.065, W * 0.1));
      top = 0.23;
    } else if (this.page === 'lobby') {
      // The code the host reads out, large, under the logo and over the list of pilots (which moves down for it).
      this.chrome(ctx, this.lobby.role === 'host' ? 'SESSION CODE' : 'JOINED SESSION', cx, H * (top - 0.03), H * 0.03);
      this.chrome(ctx, this.lobby.code.split('').join(' '), cx, H * (top + 0.04), H * 0.07);
      top += 0.13;
    } else if (this.page !== 'main') {
      this.chrome(ctx, this.page === 'options' ? 'OPTIONS' : OPTION_PAGES[this.page] ? OPTION_PAGES[this.page]! : this.page === 'load' ? 'LOAD GAME' : this.page === 'host' ? 'HOST A SESSION' : this.page === 'hostload' ? 'LOAD A SESSION' : this.page === 'join' ? 'JOIN A SESSION' : this.page === 'mp' ? 'MULTIPLAYER' : '', cx, H * (top - 0.06), H * 0.05);
    }
    if (this.page === 'credits') {
      // One line each, the subject bright and the rest quieter, small enough to fit any window; BACK below.
      let fs = Math.max(9, size * 0.5);
      ctx.font = `bold ${fs.toFixed(0)}px Consolas, "Cascadia Mono", ui-monospace, monospace`;
      const widest = Math.max(...CREDITS.map(([a, b]) => ctx.measureText(`${a}   ${b}`).width));
      if (widest > W * 0.94) fs *= (W * 0.94) / widest;
      ctx.font = `bold ${fs.toFixed(0)}px Consolas, "Cascadia Mono", ui-monospace, monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const lh = fs * 1.9;
      CREDITS.forEach(([a, b], i) => {
        const y = H * top + i * lh, wa = ctx.measureText(`${a}   `).width, wb = ctx.measureText(b).width;
        const x = cx - (wa + wb) / 2;
        ctx.fillStyle = '#ffd9f4';
        ctx.fillText(`${a}   `, x, y);
        ctx.fillStyle = 'rgba(190,220,255,0.85)';
        ctx.fillText(b, x + wa, y);
      });
      top += (CREDITS.length * lh + size * 0.8) / H;
    }
    this.caretT += dt;
    this.rects.length = 0;
    // A row with a detail line takes the room for it under its label. When the column must close up to fit
    // above the hint, every row gives some room back, but never so much that a detail line runs into the
    // label under it (on a full title it did: CONTINUE's line sat on NEW GAME); past that the labels shrink.
    // (A corner item is not one of the column's rows.)
    const column = items.filter((q) => !q.corner);
    const want = (q: Item): number => (q.detail ? 1.45 : 1) * gap;
    const need = (q: Item): number => (q.detail ? 1.8 : 1.25) * size;
    const rows = column.slice(0, -1), room = H * 0.9 - H * top;
    const wantSum = rows.reduce((n, q) => n + want(q), 0), needSum = rows.reduce((n, q) => n + need(q), 0);
    // (1: all the room they want; 0: the least that keeps them clear.)
    const mix = wantSum <= room ? 1 : needSum < room ? (room - needSum) / (wantSum - needSum) : 0;
    const shrink = needSum > room ? room / needSum : 1, sz = size * shrink;
    const rowStep = (q: Item): number => (need(q) + mix * (want(q) - need(q))) * shrink;
    const ys: number[] = [];
    for (let i = 0, yy = H * top; i < items.length; i++) { ys.push(yy); if (!items[i].corner) yy += rowStep(items[i]); }
    items.forEach((it, i) => {
      const y = ys[i];
      // On the title, items slide in from the right, one per beat.
      const since = this.mode === 'title' && this.page !== 'combat' ? (pos.bars - this.shownAt) * 4 - i * 0.5 : 9;
      const p = Math.max(0, Math.min(1, since));
      if (p <= 0) { this.rects.push({ x: 0, y: 0, w: 0, h: 0 }); return; }
      if (it.corner) {
        // Small, in the bottom-left corner, its detail under it; by touch a finger-sized target round it.
        ctx.globalAlpha = p;
        const cs = H * (this.touch ? 0.036 : 0.03), cy = H * 0.9, on = i === this.sel;
        ctx.font = `italic 900 ${cs.toFixed(0)}px "Arial Black", "Segoe UI Black", Impact, sans-serif`;
        const bx = H * 0.03 + ctx.measureText(it.label).width / 2 + cs * 1.1;
        const b = drawButton(ctx, it.label, bx, cy, cs, on, kick);
        if (it.detail) {
          ctx.font = `bold ${(cs * 0.6).toFixed(0)}px Consolas, "Cascadia Mono", ui-monospace, monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = on ? '#bff4ff' : 'rgba(190,220,255,0.6)';
          ctx.fillText(it.detail, bx, cy + cs * 1.1);
        }
        if (this.touch) this.rects.push({ x: 0, y: cy - H * 0.06, w: bx + b.w / 2 + H * 0.02, h: H * 0.12 });
        else this.rects.push({ x: bx - b.w / 2, y: cy - b.h / 2, w: b.w, h: b.h + cs * 1.2 });
        return;
      }
      const slide = (1 - (1 - p) ** 3) * 1;
      const x = cx + (1 - slide) * W * 0.6;
      const on = i === this.sel;
      ctx.globalAlpha = p;
      ctx.font = `italic 900 ${sz.toFixed(0)}px "Arial Black", "Segoe UI Black", Impact, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // Text fields read LABEL  value; options LABEL  < value >.
      const text = it.value === undefined ? it.label : it.id === 'code' || it.id === 'name' ? `${it.label}   ${it.value}` : `${it.label}   <  ${it.value}  >`;
      const maxWidth = this.page === 'combat' ? W * 0.88 : undefined;
      const measured = ctx.measureText(text).width;
      const tw = Math.min(measured, maxWidth ?? measured);
      const bw = Math.max(tw + sz * 2.2, W * 0.28), bh = sz * 1.45;
      // By touch the whole row is the target: wide, and as tall as the gap to the next.
      if (this.touch) { const tw2 = Math.max(bw, W * 0.6), th = Math.max(bh, rowStep(it) * 0.96); this.rects.push({ x: x - tw2 / 2, y: y - th / 2 + (it.detail ? sz * 0.3 : 0), w: tw2, h: th }); }
      else this.rects.push({ x: x - bw / 2, y: y - bh / 2, w: bw, h: bh + (it.detail ? sz * 0.6 : 0) });
      // A setting's row turns its value down or up by which side of the value is clicked: the middle of the
      // whole row sat beside the < (the label takes the left), so a click on < turned it up.
      if (it.value !== undefined && it.id !== 'code' && it.id !== 'name')
        this.rects[this.rects.length - 1].split = x - tw / 2 + (tw / measured) * (ctx.measureText(`${it.label}   <  `).width + ctx.measureText(String(it.value)).width / 2);
      if (on) {
        // The neon bar: a slanted plate, brighter on the kick.
        ctx.save();
        ctx.translate(x, y);
        ctx.transform(1, 0, -0.25, 1, 0, 0);
        const g = ctx.createLinearGradient(-bw / 2, 0, bw / 2, 0);
        g.addColorStop(0, 'rgba(255,40,170,0)');
        g.addColorStop(0.15, `rgba(255,40,170,${(0.55 + 0.35 * kick).toFixed(2)})`);
        g.addColorStop(0.85, `rgba(120,40,255,${(0.55 + 0.35 * kick).toFixed(2)})`);
        g.addColorStop(1, 'rgba(120,40,255,0)');
        ctx.fillStyle = g;
        ctx.shadowColor = '#ff2fd0';
        ctx.shadowBlur = sz * (0.6 + kick * 0.6);
        ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
        ctx.restore();
      }
      // The label: chrome when chosen, pale violet otherwise, grey when unavailable.
      ctx.lineJoin = 'round';
      ctx.lineWidth = sz * 0.14;
      ctx.strokeStyle = '#0a0418';
      ctx.strokeText(text, x, y, maxWidth);
      if (on) {
        const g = ctx.createLinearGradient(0, y - sz * 0.5, 0, y + sz * 0.5);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, '#9ad4ff'); g.addColorStop(0.5, '#2a1a5a'); g.addColorStop(0.58, '#ff6ab8'); g.addColorStop(1, '#ffe6a8');
        ctx.fillStyle = g;
      } else ctx.fillStyle = it.off ? 'rgba(150,140,170,0.45)' : '#d8c8ff';
      ctx.fillText(text, x, y, maxWidth);
      if (it.detail) {
        ctx.font = `bold ${(sz * 0.5).toFixed(0)}px Consolas, "Cascadia Mono", ui-monospace, monospace`;
        ctx.fillStyle = on ? '#bff4ff' : 'rgba(190,220,255,0.6)';
        ctx.fillText(it.detail, x, y + sz * 1.05, maxWidth);
      }
    });
    ctx.globalAlpha = 1;
    if (this.flashT > 0) this.chrome(ctx, this.flash, cx, H * 0.9, H * 0.04);
    // The keys, quietly, at the foot of the screen.
    // Razz as the look and skin now stand, beside the rows, so a change can be seen.
    if (this.page === 'razz') drawRazzPreview(ctx, W * 0.5 + H * 0.5, H * 0.3, H * 0.4);
    // The pad and its buttons beside the rows, on the controller's pages.
    if (this.page === 'pad' || this.page === 'padmap') this.drawPad(ctx, W, H);
    ctx.font = `bold ${(H * 0.022).toFixed(0)}px Consolas, ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(200,190,240,0.55)';
    const hint = this.touch ? (this.page === 'combat' ? 'TAP A FIGHT TO START   TAP < OR > FOR DIFFICULTY' : SETTING_PAGES.includes(this.page) ? 'TAP A SIDE OF A SETTING TO CHANGE IT' : this.page === 'join' || this.page === 'host' ? 'TAP A FIELD TO TYPE   TAP THE SHIP TO CHANGE IT' : 'TAP TO CHOOSE')
      : this.page === 'combat' ? 'W/S CHOOSE   A/D CHANGE   ENTER SELECT   ESC BACK'
      : SETTING_PAGES.includes(this.page) ? 'W/S CHOOSE   A/D CHANGE   ESC BACK'
      : this.page === 'join' || this.page === 'host' ? 'TYPE IN A FIELD   ARROWS / TAB / ENTER MOVE   A/D PICK A SHIP   CTRL+V PASTES A CODE   ESC BACK'
      : this.page === 'main' && this.mode === 'title' ? 'W/S CHOOSE   ENTER SELECT' : 'W/S CHOOSE   ENTER SELECT   ESC BACK';
    fillGlyphText(ctx, keys(hint), cx, H * 0.965, this.page === 'combat' ? W * 0.96 : undefined);
    // Whose game it is, in the title screen's corner.
    if (this.mode === 'title' && this.page === 'main') {
      ctx.font = `bold ${(H * 0.018).toFixed(0)}px Consolas, ui-monospace, monospace`;
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(200,190,240,0.4)';
      ctx.fillText(COPYRIGHT, W - H * 0.02, H * 0.965);
    }
    ctx.restore();
  }

  /** A heading in the logo's chrome. */
  private chrome(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number): void {
    if (!text) return;
    ctx.save();
    ctx.font = `italic 900 ${size.toFixed(0)}px "Arial Black", "Segoe UI Black", Impact, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * 0.12;
    ctx.strokeStyle = '#0a0418';
    ctx.shadowColor = '#ff2fd0';
    ctx.shadowBlur = size * 0.5;
    ctx.strokeText(text, x, y);
    ctx.shadowBlur = 0;
    const g = ctx.createLinearGradient(0, y - size * 0.5, 0, y + size * 0.5);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, '#7ac0ff'); g.addColorStop(0.5, '#1a1240'); g.addColorStop(0.58, '#ff4fa8'); g.addColorStop(1, '#ffd890');
    ctx.fillStyle = g;
    ctx.fillText(text, x, y);
    ctx.restore();
  }
}
