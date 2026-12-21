/**
 * Razzmatazz: boot, input, fixed-step simulation and the frame pipeline.
 *
 * Frame pipeline (all software, into one low-res framebuffer, no 3D engine):
 *   sprite stacks (starbases, jump gate, asteroids, ships, pickups)
 *   -> ray-traced planets -> stacked nebula gas -> space dust
 *   -> ink outlines -> particles + laser beams
 *   -> nebula skybox + starfield + sun into whatever is still empty
 *   -> HUD, story comms, dock menu, jump FX -> putImageData, scaled up by an
 *   integer factor with nearest-neighbour CSS scaling so every pixel stays crisp.
 *
 * Each sector has its own sky, sun, planets, nebula gas and minimap; those render
 * resources are built the first time the sector is visited (during the jump's
 * white-out) and kept.
 */
import { DIFFICULTIES, D_NORMAL, cleanDifficulty } from './game/difficulty';
import { FrameBuffer } from './render/framebuffer';
import { Camera, type Ray } from './render/camera';
import { StackRenderer, stackStats, type StackInstance } from './render/stack';
import { Backdrop, SpaceDust } from './render/backdrop';
import { PlanetRenderer } from './render/planets';
import { NebulaGas } from './render/nebula';
import { outlinePass, depthOfField, dofStrength } from './render/post';
import { drawBeam, projectPoint } from './render/particles';
import { drawDockLights } from './render/dockLights';
import { drawBarrier, drawShieldAlarm } from './render/barrier';
import { drawManeuverEcho, drawManeuverFx, maneuverFx, maneuverLight } from './render/maneuverFx';
import { drawSpecialFx } from './render/specialFx';
import { drawGlassRipple, drawShields } from './render/shieldFx';
import { Cockpit3d } from './game/cockpit3d';
import { cockpitDesign, hasCockpitMesh } from './game/cockpits';
import { SPECIALS } from './game/specials';
import { wingSize } from './game/titans';
import { drawWarp } from './render/warp';
import { SunFx } from './render/sun';
import { sfx, sound } from './audio/sound';
import { BPM, lookAhead, music, type Song } from './audio/music';
import { followVoice, preloadVoices, skipVoice, stopVoice, voiceCovers, voiceNow, voiceProgress, voiceSaid, voiceSpeaker } from './audio/voice';
import { setWorldBeat } from './render/worldBeat';
import { Intro } from './ui/intro';
import { GameMenu, type MenuAction } from './ui/gameMenu';
import { DebugMenu } from './ui/debugMenu';
import { DebugTrigger } from './game/debug';
import { Opening, STARTERS, STARTER_HULLS } from './ui/opening';
import { Arcade } from './ui/arcade';
import { drawSimCard, drawSimHud, drawSimView, handleSimClick } from './ui/simHud';
import { ArcadePlay } from './game/arcadePlay';
import { beginReal, promptMode } from './game/tutorial';
import { ComboReader } from './game/maneuvers';
import { SLOTS, latestSave, readSave, readSession, saveWorld, writeSession, type SaveData, type SessionSave, type SessionSlot } from './game/save';
import { clearResume, latestResume, markResumeSession, saveResume, type ResumeMotion } from './game/resume';
import { clearHosting, exportSaves, importSaves, pilotName, readHosting, readPilot, writeHosting, writePilot, type StoredPilot } from './game/keep';
import { sharpTextBegin, sharpTextDraw, sharpTextOn, sharpTextResolve, sharpTextToggle } from './ui/font';
import { SECTORS, STATION_MODEL } from './world/sector';
import { isSurface, parentSector, sectorDef, surfaceDefOf } from './world/surface';
import { TerrainRenderer, buildSurfaceImage, drawDescentHaze } from './render/terrain';
import { TrenchRenderer, buildTrenchImage } from './render/trench';
import { TR_LOST, TR_RUN, TR_WON } from './game/trench';
import { buildSectorImage } from './render/sectorImage';
import { buildModels } from './game/models';
import { BATTERY_NAMES, BATTERY_SHORT, B_HELM, B_PD, B_PORT, B_STARBOARD, ROLE_MERCHANT, ROLE_PATROL, BEAM_LIFE, STRAY_LINE, World, dockPose, gunBatteries, gunnerOf, isBeam, mountBattery, mountReload, seatOf } from './game/world';
import { FOOT_REST } from './game/boarding';
import { WEAPONS, W_FLAK, W_MISSILE } from './game/weapons';
import { TIER_NAMES, U_TURRETS, arcOf, type Fit } from './game/outfit';
import { CameraRig, readSpaceView, writeSpaceView, VIEW_FIRST, VIEW_NAMES, VIEW_THIRD } from './game/cameraRig';
import { drawCockpit, drawTurretSight, turretSightStatus, type CockpitView } from './ui/cockpit';
import { CockpitFeed } from './ui/cockpit/feed';
import { clearScreens, dash, pressPage, screenAt } from './ui/cockpit/pages';
import { SeatView } from './game/seat';
import { CLASSES, RACES, starterCredits, topSpeed } from './game/races';
import { loadVoxelModels } from './game/shipModels';
import { BUG_MODEL_IDS } from './game/bugs';
import { loadStationParts } from './game/stationParts';
import { Input } from './core/input';
import { TouchPad, deckColumn, deckTouch, touchKeys, type TouchButton, type TouchFrame } from './core/touch';
import { B as PB, deckPad, padKind, padName, type PadMode, type PadSettings } from './core/gamepad';
import { PadLayer } from './ui/padLayer';
import { keys, setMenuExtras, setPromptDevice } from './ui/prompts';
import { landPrompt } from './ui/landPrompt';
import { KICKS } from './core/rumble';
import { BUZZES, Buzz } from './core/vibrate';
import { Juice, storyBusy } from './game/juice';
import { PREF_NAMES, PREF_ORDER, REPLY_TAP, askToTurn, assistAim, assistCone, classicStick, cleanPad, fitScale, flickManeuver, loadPrefs, noseError, padFlick, pointToFly, savePrefs } from './core/controls';
import { fullscreenOnce, lockLandscape, safeInsets } from './core/screen';
import { drawTouchHud } from './ui/touchHud';
import type { ManeuverCall } from './game/maneuvers';
import { helpCloses, helpPages, drawHelp, drawHud, type HudState } from './ui/hud';
import { feedbackOpen, feedbackPad, feedbackType, feedbackTyping, openFeedback } from './ui/feedback';
import { chatVisible, drawChat } from './ui/chat';
import { drawCommandConfirm } from './ui/commandConfirm';
import {
  DockMenu, dockPadExtras, dockPointer, beginUi, drawComms, drawShout, drawStrayHail, strayRect, STRAY_ARM, drawCursor, drawJumpCharge, drawJumpMenu, drawObjective, drawPrompt,
  drawSectorTitle, drawShipBars, drawTarget, drawTeammates, drawWarpStatus, hitAt, hitRects, commsRect, commTextShown, setHitSlop, type Pointer,
} from './ui/menus';
import { PAL, hex, mix } from './render/color';
import { BAYER4, lerp } from './core/math';
import { Journal } from './ui/journal';
import { SectorMap } from './ui/map';
import { jobPos } from './game/quests';
import type { Controls, Pilot } from './game/pilot';
import { makeCode, normaliseCode } from './net/code';
import { host as openHost, join as joinHost, type TransportKind } from './net/transport';
import { GuestSession, HostSession } from './net/session';
import { startPulse, watchErrors } from './net/pulse';
import { setRazzLook, razzLook, setRazzTone, razzTone, RAZZ_TONES, RAZZ_TONE_DEFAULT } from './ui/scenes/razz';
import { PortWalk, WALK_AGAIN, WALK_FIRST, WALK_STARTER, type WalkDirection } from './ui/walkScene';
import type { SceneContext } from './ui/baseScene';
import type { DockPose, Ship, Station } from './game/world';
import { SCENARIOS, scenarioByKey, startCombatTest, type Scenario } from './game/scenarios';
import { LOOK_PRESETS, SceneRes, fillPass, fogPass, inkPass, look, lookFromUrl, lookStamp, sceneScale, setLook } from './render/look';

const attachCapture = import.meta.env.DEV && new URLSearchParams(location.search).get('capture') === '1'
  ? (await import('./dev/capture')).attach : null;

const canvas = document.getElementById('screen') as HTMLCanvasElement;
const ctx = canvas.getContext('2d', { alpha: false })!;
// Text is drawn sharp, at the display's own resolution, on a transparent layer over the game.
const textCanvas = document.createElement('canvas');
textCanvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;';
canvas.after(textCanvas);
const textCtx = textCanvas.getContext('2d')!;
// The scene finer than the HUD (render/look.ts): the HUD's own pixels go on this layer over it.
lookFromUrl();
const hudCanvas = document.createElement('canvas');
hudCanvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;image-rendering:pixelated;display:none;';
canvas.after(hudCanvas);
const hudCtx = hudCanvas.getContext('2d')!;
const sceneRes = new SceneRes(hudCanvas);
/** This frame's render time (from the framebuffer's reset to the picture shown), ms. */
const lookStats = { renderMs: 0, sceneMs: 0 };
/** The finer scene gave way for this session: the machine could not keep up (see finish()). */
let fineGaveWay = false, slowAvg = 0, slowRun = 0;
/**
 * The game as it was on screen when the pause menu opened (the pixels and the sharp text over them),
 * for a bug report's screenshot: what was under the menu, not the menu. Copied as the menu opens
 * (cheap); made into a JPEG, at most 1280 wide, only when a report asks for it.
 */
const menuFrame = document.createElement('canvas');
let menuFrameOk = false;
/** A finger down on a reply to a ship's hail (drawStrayHail), when (seconds): by touch a reply is a tap, lifted on it. */
let strayTap: { id: string; at: number } | null = null;
function grabMenuFrame(): void {
  const tw = Math.min(1280, textCanvas.width), th = Math.round(textCanvas.height * (tw / Math.max(1, textCanvas.width)));
  if (tw < 2 || th < 2) { menuFrameOk = false; return; }
  menuFrame.width = tw;
  menuFrame.height = th;
  const c = menuFrame.getContext('2d')!;
  c.imageSmoothingEnabled = false;
  c.drawImage(canvas, 0, 0, tw, th);
  if (hudShown) c.drawImage(hudCanvas, 0, 0, tw, th);
  c.imageSmoothingEnabled = true;
  c.drawImage(textCanvas, 0, 0, tw, th);
  menuFrameOk = true;
}
function menuShot(): string | null {
  if (!menuFrameOk) return null;
  try { return menuFrame.toDataURL('image/jpeg', 0.8); } catch { return null; }
}
/**
 * The system pointer, over the title and pause menus. Those are drawn on the text layer, above
 * anything in the framebuffer, so the game's own pixel cursor would hide under their words; in
 * flight the crosshair is the pointer, and port screens draw the pixel cursor.
 */
let pointerShown = false;
function showPointer(on: boolean): void {
  if (on === pointerShown) return;
  pointerShown = on;
  canvas.style.cursor = on ? 'default' : 'none';
}
const fb = new FrameBuffer();
const cam = new Camera();
let pixelScale = 4;
/** Touch mode: the touch controls are on screen (OPTIONS > CONTROLS; AUTO follows the last input). */
let touchUi = false;

let sizeKey = '';
/**
 * Fit the game to the window. Checked every frame, so a phone turned, a foldable folded or unfolded
 * (the page jumps to the other screen) or the window resized re-lays everything out at once.
 */
function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  const key = `${window.innerWidth}x${window.innerHeight}@${dpr}:${touchUi}:${lookStamp}`;
  if (key === sizeKey && fb.width > 0) return;
  sizeKey = key;
  // By touch, inside the safe area (notches, rounded corners, the home bar); on a desktop, the whole window.
  const ins = touchUi ? safeInsets() : { l: 0, t: 0, r: 0, b: 0 };
  const cssW = Math.max(32, window.innerWidth - ins.l - ins.r), cssH = Math.max(32, window.innerHeight - ins.t - ins.b);
  const devW = Math.max(64, Math.round(cssW * dpr)), devH = Math.max(64, Math.round(cssH * dpr));
  // Integer upscale targeting ~270 rows of game pixels (fewer on a small touch screen, so text stays readable).
  pixelScale = fitScale(devW, devH, cssH, touchUi);
  const W = Math.ceil(devW / pixelScale), H = Math.ceil(devH / pixelScale);
  canvas.style.left = textCanvas.style.left = `${ins.l}px`;
  canvas.style.top = textCanvas.style.top = `${ins.t}px`;
  canvas.width = W;
  canvas.height = H;
  canvas.style.width = `${(W * pixelScale) / dpr}px`;
  canvas.style.height = `${(H * pixelScale) / dpr}px`;
  textCanvas.width = W * pixelScale;
  textCanvas.height = H * pixelScale;
  textCanvas.style.width = canvas.style.width;
  textCanvas.style.height = canvas.style.height;
  fb.resize(W, H);
  sceneRes.layout(W, H, pixelScale, sceneScale(devH, pixelScale, touchUi, fineGaveWay));
  hudCanvas.style.left = canvas.style.left;
  hudCanvas.style.top = canvas.style.top;
  hudCanvas.style.width = canvas.style.width;
  hudCanvas.style.height = canvas.style.height;
  // The screen changed shape: the landscape lock may now apply, or no longer (core/screen.ts).
  if (touchUi) lockLandscape();
}

let hudShown = false;
/** Put the frame on screen: the one framebuffer, or the finer scene with the HUD's layer over it. */
function show(): void {
  const dpr = window.devicePixelRatio || 1;
  const img = sceneRes.active ? sceneRes.hi : fb;
  const scale = sceneRes.active ? sceneRes.scale : pixelScale;
  if (canvas.width !== img.width || canvas.height !== img.height) {
    canvas.width = img.width;
    canvas.height = img.height;
    canvas.style.width = `${(img.width * scale) / dpr}px`;
    canvas.style.height = `${(img.height * scale) / dpr}px`;
  }
  if (sceneRes.active) {
    sceneRes.present(fb, ctx, hudCtx);
    hudShown = true;
    return;
  }
  if (hudShown) { hudCtx.clearRect(0, 0, hudCanvas.width, hudCanvas.height); hudShown = false; }
  ctx.putImageData(fb.image, 0, 0);
}


/** Render resources that belong to one sector. */
interface SectorGfx {
  backdrop: Backdrop;
  planets: PlanetRenderer;
  /** The sector's star (or The Maw's black hole): its body in the sky and its glare over the picture. */
  sun: SunFx;
  nebula: NebulaGas;
  minimap: Uint32Array;
  /** A planet surface's ground, sky and clouds (it stands in for the backdrop, planets, nebula and sun disc). */
  terrain: TerrainRenderer | TrenchRenderer | null;
}

async function boot(): Promise<void> {
  preloadVoices();
  // Crashes in the hosted game are reported to its server (net/pulse.ts).
  watchErrors();
  resize();
  const bootEl = document.getElementById('boot');
  const t0 = performance.now();

  // The original game's ships, stations and jump gate, voxelized into sprite stacks (tools/voxelize.mjs).
  const ids = new Set<string>();
  for (const r of RACES) for (const c of CLASSES) ids.add(`${r.key}_${c.key}`);
  for (const id of STATION_MODEL) if (id) ids.add(id);
  // The stations' moving parts (each its own model, listed in a sidecar per station model).
  for (const id of await loadStationParts(STATION_MODEL.filter((s): s is string => !!s))) ids.add(id);
  ids.add('jump_gate');
  ids.add('jump_gate_ring');
  // The bugs of LUMEN SHARD, a model per wing pose (tools/models/bugs).
  for (const id of BUG_MODEL_IDS) ids.add(id);
  await loadVoxelModels([...ids], (done, total) => {
    if (bootEl) bootEl.textContent = `RAZZMATAZZ\nLOADING FLEET ${done}/${total}`;
  });
  if (bootEl) bootEl.textContent = 'RAZZMATAZZ\nGENERATING SECTOR...';
  await new Promise((r) => setTimeout(r, 30));

  const models = buildModels();
  const stacks = new StackRenderer(fb, cam);
  let world = new World(models, stacks);
  const MINI = 72;
  /** A model at least this big (world radius, as drawn) is a landmark: drawn as far out as the layout is spread (see maxDepth). */
  const LANDMARK = 300;
  const gfxCache = new Map<number, SectorGfx>();
  function sectorGfx(i: number): SectorGfx {
    let g = gfxCache.get(i);
    if (!g) {
      const def = sectorDef(i);
      const sector = world.sectorAt(i);
      const backdrop = new Backdrop(def.sky.seed, def.sun, def.sky.hues);
      const surf = isSurface(i) ? world.surfaceAt(i) : null;
      g = {
        backdrop,
        sun: new SunFx(parentSector(i), backdrop),
        planets: new PlanetRenderer(def.planets, def.sun.travel),
        nebula: new NebulaGas(sector),
        minimap: surf ? (surf.def.trench ? buildTrenchImage(MINI, surf.def.span) : buildSurfaceImage(surf, MINI)) : buildSectorImage(sector, MINI),
        // (The Seam on the Spindle's hull is metal, not ground: render/trench.ts.)
        terrain: surf ? (surf.def.trench ? new TrenchRenderer(surf, def.sun.travel, def.sun.light) : new TerrainRenderer(surf, def.sun.travel, def.sun.light)) : null,
      };
      gfxCache.set(i, g);
    }
    return g;
  }
  sectorGfx(world.sectorIndex);
  // Sparse drifting dust (a fifth of the original 420 motes) for a sense of speed.
  const dust = new SpaceDust(77, 84);
  const streaks = new SpaceDust(91, 150);
  const rig = new CameraRig(world.local.ship);
  // The first-person seat (docs/views-3d.md): the helm's station on the real hull, or a gunner's turret.
  const seat = new SeatView();
  const cockpitMesh = new Cockpit3d(fb, cam);
  const input = new Input(canvas);
  // Touch and game controllers (docs/mobile-plan.md): the touch flight controls, a pad's reader, the settings.
  const touch = new TouchPad();
  // (The pad's layer: its reader, rumble, on-screen keyboard, pointer and toasts: docs/controllers.md.)
  const padL = new PadLayer();
  const pads = padL.reader;
  const prefs = loadPrefs();
  pads.settings = cleanPad(prefs.pad);
  padL.rumble.strength = pads.settings.rumble;
  // The flight's juice (game/juice.ts): the optional shake (off unless OPTIONS says), the hit-stop, the sight's kill flash,
  // the boost's push, the enemy pilots' shouts; and the phone's buzz (core/vibrate.ts), which a browser allows only after a touch.
  const juice = new Juice();
  juice.shake.on = prefs.shake === true;
  const buzz = new Buzz();
  buzz.on = prefs.vibrate !== false;
  for (const ev of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(ev, () => buzz.arm(), { passive: true });
  /** The shake's push on the camera's screen centre as drawn last frame (taken back first thing, so the aim never sees it). */
  const shaken = { x: 0, y: 0 };
  /** What the rumble saw last frame (main loop: hits, the ship lost, landing, the warp's beat). */
  const rumbleWas = { ship: null as Ship | null, hp: 0, alive: false, landed: false, beat: 0 };
  // The rumble that follows the sounds: the pilot's own shots (stronger on the beat), missiles, boost, the
  // shield going down, explosions near by (by how near), the warp and gate drives, docking clamps.
  sound.watch = (name, o) => {
    const padRumble = input.source === 'pad' && padL.rumble.motor;
    const me = world.local, s = me.crewOf ?? me.ship, t = performance.now();
    const d = o.x === undefined || o.y === undefined ? 0 : Math.hypot(o.x - s.x, o.y - s.y);
    if (name === 'explode') {
      const reach = 450 + (o.size ?? 20) * 4;
      if (d < reach) {
        const power = 1 - d / reach;
        if (padRumble) padL.rumble.kick(KICKS.blast(power), t);
        // (The view's jolt, if she wants it: a capital's blast is a bigger one.)
        juice.shake.add(power * (0.15 + Math.min(1, (o.size ?? 20) / 300) * 0.55));
        if (hasCockpitMesh(s.race, s.cls) && o.x !== undefined && o.y !== undefined)
          cockpitMesh.explosion(o.x, o.y, 0, world.time, power);
      }
      return;
    }
    const R = padL.rumble;
    // The pilot's own kill (the sound is hers alone: World.kill): the sight flashes, a held frame for the small ones, a kick in the hand.
    if (name === 'killConfirm' || name === 'killBig') {
      juice.kill(t, name === 'killBig');
      if (padRumble) R.kick(KICKS.kill, t);
      buzz.pulse(BUZZES.kill, t);
      return;
    }
    if (name === 'missile') {
      if (d < 40 + s.length) { juice.shake.add(0.12); buzz.pulse(BUZZES.missile, t); }
      if (padRumble && d < 40 + s.length) R.kick(KICKS.missile, t);
      return;
    }
    // (Only her own: another ship's Null Pulse or tether across the sector plays here too, with its place.)
    const mine = d < 40 + s.length;
    if (name === 'shieldDown' && mine) buzz.pulse(BUZZES.shieldDown, t);
    if (name === 'dockClamp' && mine) { juice.shake.add(0.3); buzz.pulse(BUZZES.landing, t); }
    if (!padRumble) return;
    if (name === 'laser' || name === 'cannon') { if (o.x !== undefined && d < 30 + s.length) R.kick(o.at !== undefined ? KICKS.shotBeat : KICKS.shot, t); }
    else if (name === 'boost') R.kick(KICKS.boost, t);
    else if (name === 'shieldDown') R.kick(KICKS.shieldDown, t);
    else if (name === 'warpJump' || name === 'warpArrive' || name === 'gateJump') R.kick(KICKS.warpPulse, t);
    else if (name === 'dockClamp') R.kick(KICKS.landing, t);
    else if (name === 'bHurt') R.kick(KICKS.hit(0.35), t);
    // The Seam's count to the Bellows' opening: a tick on 3, 2, 1, a thump on NOW.
    else if (world.trench.active && name === 'bCountdown') R.kick(KICKS.shotBeat, t);
    else if (world.trench.active && name === 'lockOn') R.kick(KICKS.warpPulse, t);
  };
  /** The first-person aim's cursor by pad (screen pixels from the centre), panned by the right stick. */
  const padLook = { x: 0, y: 0, on: false };
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (coarse) input.source = 'touch';
  let chosenView: number | undefined;
  rig.onModeChosen = (mode) => { chosenView = mode; writeSpaceView(mode); };
  const restoreSpaceView = (ship: Ship): void => {
    rig.restoreMode(readSpaceView(coarse || prefs.controls === 'touch', chosenView), ship);
  };
  let wasInSpace = false;
  /** Last frame the ship was being flown: a pad then flies rather than working the menus. */
  let padFlight: PadMode = false;
  /** Keys a touch button holds down. */
  const touchHeld = new Set<string>();
  /** The flight prompt's action, for the touch controls' context button ('' for none), and where it sits. */
  let contextLabel = '', contextY = 0;
  /** The prize and the deck where the offer was made, if the pilot is aboard. */
  let commandConfirm: { target: Ship; deck: typeof world.local.boarding } | null = null;
  /** The screen is clearly portrait: the game asks for the phone to be turned. */
  let turnAsk = false;
  /** Counts frames, and the last one the touch controls were live in (fingers are dropped when they come back). */
  let tickNo = 0, touchLiveAt = -2;
  /** A double tap's jink leads with alternate sides. */
  let jinkSide = 1;
  const menu = new DockMenu();
  const journal = new Journal();
  const map = new SectorMap();
  // Browsers allow sound only after a key or a click.
  let anyKey = false;
  window.addEventListener('keydown', () => { sound.unlock(); anyKey = true; });
  window.addEventListener('mousedown', () => { sound.unlock(); anyKey = true; });
  // A tap counts too; on a touch screen it is also the gesture that goes fullscreen.
  input.onGesture = () => { sound.unlock(); anyKey = true; if (input.source === 'touch' && prefs.controls !== 'keyboard') fullscreenOnce(); };
  /** The opening titles, in front of everything until the logo leaves. */
  const intro = new Intro();
  /** How far ahead the world looks for the music's grid lines: about a frame, so it catches each one just before it sounds. */
  let frameAhead = 1 / 60;
  let transportBeat: number | null = null;
  /** Seconds the combat music holds on after the last sign of danger. */
  let danger = 0;
  // ---- menus, saving and loading
  const menuOpts = {
    sfx: () => sound.level, sfxStep: (d: number) => { sound.volume(d); },
    music: () => music.level, musicStep: (d: number) => { music.volume(d); },
    musical: () => sound.musical, musicalToggle: () => { sound.musicalToggle(); },
    // DIFFICULTY: in a game, the game's (a guest's is the host's, and locked); on the title, a new game's. Either way it is
    // remembered as the next new game's.
    difficulty: (inGame: boolean) => inGame ? world.difficulty : cleanDifficulty(prefs.difficulty),
    difficultyLocked: (inGame: boolean) => inGame && world.mirror,
    difficultyStep: (d: number, inGame: boolean) => {
      const n = DIFFICULTIES.length, v = ((inGame ? world.difficulty : cleanDifficulty(prefs.difficulty)) + d + n) % n;
      if (inGame && !world.mirror) world.difficulty = v;
      if (inGame && world.combatTest) return;
      prefs.difficulty = v;
      savePrefs(prefs);
    },
    sharp: sharpTextOn, sharpToggle: () => { sharpTextToggle(); },
    outlines: () => outlines, outlinesToggle: () => { outlines = !outlines; },
    dof: () => prefs.dof ?? !touchUi, dofToggle: () => { prefs.dof = !(prefs.dof ?? !touchUi); savePrefs(prefs); },
    worldPulse: () => prefs.worldPulse !== false,
    worldPulseToggle: () => { prefs.worldPulse = prefs.worldPulse === false; savePrefs(prefs); },
    shake: () => prefs.shake === true,
    shakeToggle: () => { prefs.shake = prefs.shake !== true; juice.shake.on = prefs.shake; savePrefs(prefs); },
    vibrate: () => prefs.vibrate !== false,
    vibrateToggle: () => { prefs.vibrate = prefs.vibrate === false; buzz.on = prefs.vibrate; savePrefs(prefs); },
    dashManual: () => prefs.dashManual === true,
    dashManualToggle: () => { prefs.dashManual = prefs.dashManual !== true; savePrefs(prefs); },
    subtitles: () => prefs.subtitles === true,
    subtitlesToggle: () => { prefs.subtitles = prefs.subtitles !== true; savePrefs(prefs); },
    controls: () => PREF_NAMES[prefs.controls],
    controlsStep: (d: number) => { const i = PREF_ORDER.indexOf(prefs.controls); prefs.controls = PREF_ORDER[(i + d + PREF_ORDER.length) % PREF_ORDER.length]; savePrefs(prefs); },
    lefty: () => prefs.lefty, leftyToggle: () => { prefs.lefty = !prefs.lefty; savePrefs(prefs); },
    freeCam: () => prefs.freeCam === true,
    freeCamToggle: () => {
      if (prefs.freeCam) delete prefs.freeCam; else prefs.freeCam = true;
      savePrefs(prefs);
      if (!prefs.freeCam) rig.resetFree();
    },
    // RAZZ page: change the look or tone everywhere Razz is drawn and in the pilot, which saves them (the default tone is not written).
    razzLook: () => razzLook,
    razzLookToggle: () => { setRazzLook(razzLook === 'f' ? 'm' : 'f'); world.local.razzLook = razzLook; },
    razzTone: () => razzTone,
    pad: () => pads.settings,
    padSet: (s: PadSettings) => { pads.settings = s; padL.rumble.strength = s.rumble; prefs.pad = s; savePrefs(prefs); if (s.rumble > 0) padL.rumble.kick(KICKS.ui, performance.now()); },
    padKind: () => padKind(pads.current?.id),
    razzToneStep: (d: number) => { setRazzTone((razzTone + d + RAZZ_TONES.length) % RAZZ_TONES.length); world.local.razzTone = razzTone === RAZZ_TONE_DEFAULT ? undefined : razzTone; },
  };
  /** A right-button drag in progress (the free camera): where the pointer last was, and how far it has gone. */
  let rDrag: { x: number; y: number; moved: number; up?: boolean } | null = null;
  let showHelp = false, outlines = true, debug = false, paused = false;
  /** The help screen's open page (ui/hud.ts HELP_PAGES). */
  let helpPage = 0;
  let last = performance.now(), fpsSmooth = 60, msSmooth = 16;
  let shownSector = world.sectorIndex, titleLeft = 0;
  /** 1 -> 0 after launching from a station: the dissolve back to space. */
  let cutFade = 0;
  /** The surface last flown (the climb's haze is its air). */
  let lastSurface = -1;
  let wasAboard = false;
  let campaignLive = false, resumeUntil = 0;
  const titleMenu = new GameMenu('title', menuOpts);
  const pauseMenu = new GameMenu('pause', menuOpts);
  const debugMenu = new DebugMenu();
  const debugTrigger = new DebugTrigger();
  /** The pause menu is open (Esc in flight). */
  let pausedMenu = false;
  /** A new game's opening scenes (Razz's cabin, the attorney's call, the starter ship); null once Razz launches. */
  let opening: Opening | null = null;
  /** Then the arcade by the flight deck, where Razz sits down at the flight sim (ui/arcade.ts); null once the sim begins. */
  let arcade: Arcade | null = null;
  let replay: ArcadePlay | null = null;
  /**
   * Razz walking between the port and the ship (ui/walkScene.ts), and what follows it (the launch,
   * or the real game after the flight sim). It covers the screen only: the world runs on under it.
   */
  let walk: PortWalk | null = null;
  let walkThen: (() => void) | null = null;
  /** Ports Razz has walked through already this run: the walk is quicker there. */
  const walked = new Set<string>();
  /** Start a walk at a base (or, for the starter ship, at the first station in the sector). */
  const startWalk = (st: Station | null, dir: WalkDirection, then: (() => void) | null, hull: { race: number; cls: number } = world.local.ship): void => {
    const key = st ? `${world.sectorIndex}:${st.index}` : 'start';
    const ctx: SceneContext = st
      ? { kind: st.planet ? 'planet' : 'station', type: st.def.type, race: st.def.race, planetKind: st.planet?.kind, atmo: st.planet?.atmo, seed: 5 + st.index * 97 + world.sectorIndex * 1009, name: st.def.name, services: ['launch'], hull: { race: hull.race, cls: hull.cls } }
      : { kind: 'station', type: 0, race: hull.race, seed: 5, name: '', services: ['launch'], hull: { race: hull.race, cls: hull.cls } };
    walk = new PortWalk(ctx, dir, dir === 'starter' ? WALK_STARTER : walked.has(key) ? WALK_AGAIN : WALK_FIRST);
    walked.add(key);
    walkThen = then;
  };
  /** A walk over (or skipped): on to what follows it. */
  const endWalk = (): void => {
    const then = walkThen;
    walk = null;
    walkThen = null;
    then?.();
  };
  /** Reads the key rhythms that call evasive maneuvers. */
  const combos = new ComboReader();
  // ---- multiplayer: a session this machine hosts, or one it has joined (net/session.ts)
  /** ?net=local joins tabs of one browser with no network at all (for testing); otherwise WebRTC through the signaling service. */
  const netKind: TransportKind = new URLSearchParams(location.search).get('net') === 'local' ? 'local' : 'rtc';
  let hostS: HostSession | null = null;
  let guestS: GuestSession | null = null;
  /** The host launched while this guest sat in the lobby: into the game. */
  let launchNow = false;
  /** Counts sessions asked for, so an answer that comes back after the player has moved on is dropped. */
  let netTry = 0;
  const REST: Controls = { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false };
  /** The line of pilot chat being typed, or null when the game has the keys. */
  let chat: string | null = null;
  /** The session this machine hosts as a save: the world, every pilot in it, and its code (to ask for again). */
  const sessionSave = (s: HostSession): SessionSave => ({ ...s.world.sessionState(), code: s.code });
  /**
   * The session this machine hosts, written to the sessions' autosave slot; and that this browser is
   * hosting it (with the code's token), so a reload or a deploy finds CONTINUE hosting it again.
   */
  const keepSession = (s: HostSession): void => {
    writeSession('auto', sessionSave(s));
    writeHosting({ code: s.code, token: s.token, at: Date.now() });
  };
  const autosaveSession = (): void => { if (hostS && hostS.launched) keepSession(hostS); };
  /** A guest's own pilot as the host last sent it, and the name it is kept under (game/keep.ts). */
  let guestKeep: { name: string; s: StoredPilot; code: string; key: string } | null = null;
  const keepGuest = (): void => { if (guestKeep) writePilot(guestKeep.name, guestKeep.s, guestKeep.code, guestKeep.key); };
  // A session's new pilots start, as a new single-player game does, in a fighter, a shuttle or a transport of
  // any race (three fixed race-and-hull pairs before): race by race, class by class, so the menu's RACE and SHIP
  // rows make one index.
  const HULL_CHOICES = RACES.flatMap((_, race) => CLASSES.slice(0, STARTER_HULLS).map((__, cls) => ({ race, cls })));
  input.onKeyDown = (e) => {
    const me = world.local;
    const allowed = !debugMenu.open && !intro.active && !opening && !arcade && !replay
      && !pausedMenu && chat === null && !feedbackOpen() && !commandConfirm
      && !me.boarding && me.boardSeq.phase === 0 && me.hiveSeq.phase === 0
      && world.jump.phase === 0 && world.descent.phase === 0 && world.canDebug(me);
    if (!debugTrigger.key(e.code, e.repeat, performance.now(), allowed) || !debugMenu.show(world)) return false;
    touch.live = false;
    touch.cancel();
    input.touch = null;
    padFlight = false;
    music.muffle(true);
    sfx('uiSelect');
    return true;
  };
  window.addEventListener('blur', () => debugTrigger.reset());

  const adopt = (w: typeof world): void => {
    debugMenu.close();
    debugTrigger.reset();
    if (w !== world) {
      markResumeSession(w.multiplayer);
      if (w.multiplayer) clearResume();
    }
    world = w;
    campaignLive = w === replay?.port;
    resumeUntil = 0;
    wasInSpace = false;
    restoreSpaceView(w.local.ship);
    if (w.local.docked) menu.open(w, w.local.docked);
    pauseMenu.combatTest = w.combatTest;
    commandConfirm = null;
    // (The danger was the old world's: its combat music does not carry into this one.)
    danger = 0;
    // Guns and the boost refill keep time with the music (as heard).
    world.beatClock = () => {
      const hostBeat = guestS?.hostBeatAt(performance.now());
      return transportBeat ?? (hostBeat !== undefined && Number.isFinite(hostBeat) ? hostBeat : null);
    };
    world.beatTime = (b: number) => music.timeOfBeat(b);
    // Docking and sector arrivals autosave to the single-player or host session slot.
    world.onAutosave = () => {
      // (A combat test's world is thrown away: it never writes over a save.)
      if (w.combatTest) return;
      if (!world.multiplayer) saveWorld('auto', w);
      else if (hostS && hostS.world === world) autosaveSession();
    };
    journal.open = false;
    chat = null;
    arcade = null;
    walk = null;
    walkThen = null;
    (window as unknown as Record<string, unknown>).razz = { ...((window as unknown as Record<string, Record<string, unknown>>).razz ?? {}), world };
  };
  const fresh = (d: SaveData | null, motion?: ResumeMotion): void => {
    replay = null;
    const w = new World(models, stacks);
    if (d) {
      w.loadState(d, motion);
      setRazzLook(d.razzLook);
      setRazzTone(d.razzTone);
    }
    if (!motion) clearResume();
    adopt(w);
    campaignLive = d !== null;
  };
  /** Out of a new game's flight sim: its world is dropped, and the real game begins as a new game always has, with Mara's call. */
  const endSim = (): void => {
    const sim = world.tutorial;
    if (!sim) return;
    if (replay) {
      const record = replay.finish();
      adopt(replay.port);
      replay = null;
      menu.backFromCabinet(record);
      return;
    }
    // (The difficulty picked in the opening goes with Razz into the real game.)
    const diff = world.difficulty;
    fresh(null);
    // (Razz's look first: the story's first call is written out as it begins, and names Rasputin or Rasputina.)
    world.local.razzLook = razzLook;
    world.local.razzTone = razzTone === RAZZ_TONE_DEFAULT ? undefined : razzTone;
    beginReal(world, sim.real ?? sim.ship, sim.flags, sim.log);
    world.difficulty = diff;
    campaignLive = true;
    cutFade = 1;
  };
  /** Out of any session (closing it, if this machine hosts), and the menus back to single player. */
  const dropSession = (): void => {
    netTry++;
    // A session closing is kept as it stood (LOAD SESSION, AUTOSAVE); and having left it on purpose,
    // CONTINUE on the title is the single player's again.
    autosaveSession();
    clearHosting();
    keepGuest();
    guestKeep = null;
    hostS?.close();
    guestS?.leave();
    hostS = null;
    guestS = null;
    launchNow = false;
    titleMenu.lobby = { role: null, code: '', pilots: [], status: '', busy: false };
    pauseMenu.session = null;
    pauseMenu.sessionCode = '';
  };
  /** Back to the title (from the pause menu, or because a session ended: `why` then shows under the menu). */
  const toTitle = (why = ''): void => {
    if (!world.combatTest) dropSession();
    fresh(null);
    opening = null;
    pausedMenu = false;
    paused = false;
    const bar = Math.floor(music.pos().bars) + 1;
    music.want('title');
    // (The title's screens return before the frame's sound section: a pause menu or the map that muffled the music would keep it so.)
    music.muffle(false);
    // (And a line being spoken over the comm stops: the voice hook is in that sound section too.)
    stopVoice();
    if (!intro.active || intro.stage === 'leave') intro.restart(bar);
    titleMenu.reset();
    if (why) titleMenu.notice(why);
  };
  /**
   * HOST GAME: a world of this machine's, the host's campaign for the party (a new one, or a saved session's: its world, the
   * host's pilot, and every friend's pilot waiting for them to join under their name), a code for
   * it, and the lobby while friends join.
   */
  const hostGame = (name: string, hull: number, load?: SessionSlot): void => {
    // (Read before anything is closed: closing a session writes the autosave slot.)
    const saved = load ? readSession(load) : null;
    const was = readHosting();
    dropSession();
    if (load && !saved) { titleMenu.showMain(); titleMenu.notice('THAT SESSION COULD NOT BE READ'); return; }
    // A saved session asks for its old code, so friends rejoin with the one they have (the service
    // gives it if it is free, or if this browser still holds its token; else another).
    const mine = ++netTry, code = (saved?.code && normaliseCode(saved.code)) || makeCode();
    const token = was && was.code === code ? was.token : '';
    // (The host's campaign is the party's: docs/coop-story.md. A new session begins at Mara's call, without the opening.)
    const w = new World(models, stacks, { multiplayer: true, story: true });
    if (saved) w.loadSession(saved);
    else {
      const st = HULL_CHOICES[hull] ?? HULL_CHOICES[1];
      w.chooseStarter(w.host, st.race, st.cls);
      // (A bigger hull, a thinner purse, as in a new single-player game.)
      w.host.credits = starterCredits(st.cls);
      w.difficulty = cleanDifficulty(prefs.difficulty);
    }
    w.host.name = name || saved?.hostName || 'HOST';
    adopt(w);
    opening = null;
    titleMenu.lobby = { role: 'host', code, pilots: [w.host.name], status: 'OPENING THE SESSION...', busy: true };
    titleMenu.shareNote = '';
    titleMenu.showLobby();
    openHost(netKind, code, token).then((h) => {
      if (mine !== netTry) { h.close(); return; }
      // The autosave's session (if it is another) is put aside before this one is written over it.
      asideAuto(load, saved);
      // (The code asked for may have been in use: the session has another.)
      titleMenu.lobby.code = h.code;
      const s = new HostSession(w, h, { now: () => performance.now(), epoch: () => music.epochMs(), hulls: HULL_CHOICES });
      hostS = s;
      // A saved session is written back at once (under its code as it now is): a reload in the lobby still finds it.
      if (saved) keepSession(s);
      pauseMenu.session = 'host';
      pauseMenu.sessionCode = h.code;
      titleMenu.lobby.busy = false;
      titleMenu.lobby.status = '';
      s.onLobby = () => {
        titleMenu.lobby.pilots = s.names();
        titleMenu.lobby.status = '';
        sfx('comm');
      };
    }).catch((e: unknown) => {
      if (mine !== netTry) return;
      dropSession();
      titleMenu.showMain();
      titleMenu.notice(e instanceof Error ? e.message.toUpperCase() : 'COULD NOT OPEN A SESSION');
    });
  };
  /**
   * Hosting a session other than the autosave's: the autosave's session moves aside to the earlier
   * autosave (and what that held, into an empty slot if there is one), so starting or loading one
   * session never writes over another.
   */
  const asideAuto = (load: SessionSlot | undefined, saved: SessionSave | null): void => {
    if (load === 'auto') return;
    const cur = readSession('auto');
    if (!cur || (saved?.code && cur.code === saved.code)) return;
    const prev = readSession('prev');
    if (prev && load !== 'prev') {
      const free = SLOTS.find((s) => s !== 'auto' && !readSession(s));
      if (free) writeSession(free, prev);
    }
    writeSession('prev', cur);
  };
  /** JOIN GAME: find the host by its code, say hello, and wait in the lobby (or drop straight in, if they have launched). */
  const joinGame = (typed: string, name: string, hull: number): void => {
    const code = normaliseCode(typed);
    if (!code) { titleMenu.lobby.status = 'THAT IS NOT A SESSION CODE'; return; }
    dropSession();
    const mine = ++netTry;
    titleMenu.lobby = { role: 'guest', code, pilots: [], status: 'LOOKING FOR THE HOST...', busy: true };
    joinHost(netKind, code).then((link) => {
      if (mine !== netTry) { link.close(); return; }
      // The guest's world is a mirror of the host's: the session fills it in.
      const w = new World(models, stacks, { mirror: true });
      adopt(w);
      opening = null;
      // The pilot this machine kept from a session before is offered: a host that does not know it
      // (a new session, another host) brings it in as it was. What the host sends back is kept, with
      // the key this session gave the pilot: offered on rejoining, it has them back (nobody else can).
      const keepAs = pilotName(name), kept = readPilot(keepAs);
      const s = new GuestSession(w, link, {
        name: name || 'PILOT', hull, now: () => performance.now(),
        kept,
        key: kept?.keys?.[code] ?? '',
        onKeep: (k, key) => { guestKeep = { name: keepAs, s: k, code, key }; keepGuest(); },
        beat: {
          beatAt: (ms) => music.beatOfTime(music.timeOfPerf(ms)),
          msOf: (b) => music.perfOfTime(music.timeOfBeat(b)),
          soundAt: (b) => (music.started ? music.timeOfBeat(b) : undefined),
        },
        // The host's bar lines, on this machine's clock: the music moves onto them.
        onEpoch: (ms) => { music.alignEpoch(ms); },
      });
      guestS = s;
      pauseMenu.session = 'guest';
      pauseMenu.sessionCode = code;
      titleMenu.lobby.status = 'SAYING HELLO...';
      s.onLobby = () => {
        titleMenu.lobby.pilots = s.names;
        titleMenu.lobby.busy = false;
        titleMenu.lobby.status = '';
        if (titleMenu.page !== 'lobby') titleMenu.showLobby();
      };
      s.onLaunch = () => { launchNow = true; };
      s.onSector = () => { cutFade = 1; };
      s.onEnd = (why) => {
        if (guestS !== s) return;
        guestS = null;
        toTitle(why || 'THE SESSION ENDED');
      };
    }).catch((e: unknown) => {
      if (mine !== netTry) return;
      dropSession();
      titleMenu.lobby.status = e instanceof Error ? e.message.toUpperCase() : 'COULD NOT CONNECT';
    });
  };
  /** SHARE INVITE: the phone's share sheet (messages, WhatsApp...), else the link copied, else shown. */
  const shareInvite = (): void => {
    const code = titleMenu.lobby.code;
    if (!code) return;
    const u = new URL(location.href);
    u.search = '';
    u.hash = '';
    u.searchParams.set('join', code);
    if (netKind === 'local') u.searchParams.set('net', 'local');
    const link = u.toString();
    const note = (t: string): void => { titleMenu.shareNote = t; pauseMenu.shareNote = t; };
    const copy = (): void => {
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(link).then(() => note('LINK COPIED - PASTE IT TO A FRIEND'), () => note(link));
      else note(link);
    };
    if (typeof navigator.share === 'function') {
      navigator.share({ title: 'Razzmatazz', text: `Join my Razzmatazz session: ${code}`, url: link })
        .then(() => note('INVITE SENT'), (e: unknown) => { if (!(e instanceof DOMException && e.name === 'AbortError')) copy(); });
    } else copy();
  };
  /** A line under whichever menu is up. */
  const tellMenus = (t: string): void => { titleMenu.notice(t); pauseMenu.notice(t); };
  /** EXPORT SAVES: every save, session and kept pilot in one file, downloaded (a Blob: works on phones too). */
  const exportFile = (): void => {
    const b = exportSaves(), n = Object.keys(b.saves).length;
    if (!n) { tellMenus('NO SAVES TO EXPORT YET'); return; }
    const url = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }));
    const t = new Date(), pad = (v: number): string => String(v).padStart(2, '0');
    const link = document.createElement('a');
    link.href = url;
    link.download = `razzmatazz-saves-${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}.json`;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    tellMenus(`EXPORTED ${n} SAVE${n === 1 ? '' : 'S'}`);
  };
  /** IMPORT SAVES: a hidden file input (the phone's file picker), the file read back in, newer wins per slot. */
  let picker: HTMLInputElement | null = null;
  const importFile = (): void => {
    if (!picker) {
      picker = document.createElement('input');
      picker.type = 'file';
      picker.accept = '.json,application/json';
      picker.style.display = 'none';
      document.body.appendChild(picker);
      picker.addEventListener('change', () => {
        const f = picker?.files?.[0];
        if (picker) picker.value = '';
        if (!f) return;
        if (f.size > 8 * 1024 * 1024) { tellMenus('THAT FILE IS TOO BIG TO BE SAVES'); return; }
        f.text().then((text) => { tellMenus(importSaves(text).line); }, () => tellMenus('COULD NOT READ THAT FILE'));
      });
    }
    picker.click();
  };
  // Saves live in this browser's storage: ask once that it be kept (a phone may otherwise clear it when space runs low).
  try {
    if (!localStorage.getItem('razz.persist') && navigator.storage?.persist) {
      localStorage.setItem('razz.persist', '1');
      void navigator.storage.persisted().then((p) => (p ? true : navigator.storage.persist())).catch(() => false);
    }
  } catch { /* private window */ }
  /** Both entry points stage the same fight in a world of its own. */
  const launchCombatTest = (sc: Scenario, difficulty: number): void => {
    const w = new World(models, stacks);
    w.difficulty = difficulty;
    startCombatTest(w, sc);
    opening = null;
    replay = null;
    adopt(w);
  };
  /** What a menu chose. Returns true when the game should start (from the title). */
  const act = (a: MenuAction | null): boolean => {
    if (!a) return false;
    if (a.type === 'combat-test') {
      const sc = scenarioByKey(a.key);
      if (!sc || hostS || guestS || titleMenu.lobby.role || titleMenu.lobby.busy) return false;
      clearResume();
      launchCombatTest(sc, a.difficulty);
      return true;
    }
    if (a.type === 'host') { hostGame(a.name, a.hull, a.load); return false; }
    if (a.type === 'join') { joinGame(a.code, a.name, a.hull); return false; }
    if (a.type === 'share') { shareInvite(); return false; }
    if (a.type === 'export') { exportFile(); return false; }
    if (a.type === 'import') { importFile(); return false; }
    // FEEDBACK: the form over the game, sent with where in the game it was opened.
    if (a.type === 'feedback') {
      openFeedback({ scene: world.local.docked ? 'docked' : intro.active ? 'title' : 'space', mode: hostS ? 'host' : guestS ? 'guest' : 'single', sector: world.sectorIndex, controls: input.source, shot: pausedMenu ? menuShot() : null });
      return false;
    }
    if (a.type === 'launch') { if (!hostS) return false; hostS.launch(); autosaveSession(); return true; }
    if (a.type === 'leave') { if (hostS || guestS || titleMenu.lobby.role) { dropSession(); fresh(null); } return false; }
    // Any single-player game leaves a session behind.
    if (a.type === 'new' || a.type === 'continue' || a.type === 'load') dropSession();
    // A new game opens in Razz's cabin; a saved one goes straight back to where it was.
    if (a.type === 'new') { fresh(null); setRazzLook('m'); setRazzTone(undefined); opening = new Opening(cleanDifficulty(prefs.difficulty)); return true; }
    if (a.type === 'continue') { const l = latestSave(); if (l) { fresh(l.data); opening = null; return true; } return false; }
    if (a.type === 'load') { const d = readSave(a.slot); if (d) { fresh(d); opening = null; return true; } return false; }
    // The host's save is the whole session, in the sessions' slots; a single player's is their own.
    if (a.type === 'save') {
      if (hostS) writeSession(a.slot, sessionSave(hostS));
      else if (!world.multiplayer && !world.combatTest) saveWorld(a.slot, world);
      return false;
    }
    if (a.type === 'resume') return true;
    // The pause menu's LEAVE THE SIMULATOR: the end card, then the real game.
    if (a.type === 'leave-sim') { world.tutorial?.leave(); return true; }
    // Out of a friend's crew, back in one's own ship (a guest asks the host).
    if (a.type === 'crew-launch') { world.leaveCrew(world.local); return true; }
    if (a.type === 'quit') { toTitle(); return false; }
    return false;
  };
  adopt(world);
  // A combat test (?scenario=<key>, game/scenarios.ts): a throwaway world with that matchup about the
  // pilot, straight from the title into flight. It is never saved.
  const testKey = new URLSearchParams(location.search).get('scenario');
  if (testKey) {
    const sc = scenarioByKey(testKey);
    if (!sc) console.warn(`No combat test "${testKey}". The tests: ${SCENARIOS.map((t) => t.key).join(', ')}`);
    else {
      launchCombatTest(sc, D_NORMAL);
      launchNow = true;
    }
  }
  titleMenu.races = RACES.map((r) => r.name);
  titleMenu.hulls = CLASSES.slice(0, STARTER_HULLS).map((c) => c.name);
  titleMenu.raceSel = 0;
  titleMenu.hullSel = 1;
  // An invite link (?join=CODE, from SHARE INVITE): JOIN GAME opens with the code filled in.
  const invited = normaliseCode(new URLSearchParams(location.search).get('join') ?? '');
  if (invited) titleMenu.openJoin(invited);
  else if (!testKey) {
    const saved = latestResume();
    if (saved) {
      try {
        fresh(saved, saved.motion);
        intro.stage = 'done';
        shownSector = world.sectorIndex;
        resumeUntil = performance.now() + 2800;
      } catch { clearResume(); }
    }
  }
  /** What the sound side last saw, for the things it announces on a change. */
  const heard = { journal: false, map: false, alarm: 0 };
  const bootMs = performance.now() - t0;

  bootEl?.remove();
  canvas.focus();
  window.addEventListener('resize', resize);
  // (A fold or unfold, a turn, fullscreen coming and going: all re-lay out at once, not just on the next frame.)
  window.visualViewport?.addEventListener('resize', resize);
  window.screen?.orientation?.addEventListener?.('change', resize);
  document.addEventListener('fullscreenchange', resize);

  /** How strongly the shields-down red border shows (eases in and out). */
  let shieldAlarm = 0;
  /** The special's readout: the ship it is for, her recharge last frame, and the beat its READY flashes on. */
  let spSeen: unknown = null, spWas = 0, spFlash = Infinity;
  const ray: Ray = { ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: 0 };
  const proj = { sx: 0, sy: 0, zc: 0, scale: 0 };
  const instances: StackInstance[] = [];
  const maneuvers = new Map<StackInstance, [Ship, NonNullable<ReturnType<typeof maneuverFx>>]>();
  const tethers: number[] = [];
  const guidePose: DockPose = { x: 0, y: 0, z: 0, h: 0, cx: 0, cy: 0, cz: 0, ax: 0, ay: 0, gx: 0, gy: 0, ex: 0, ey: 0, eh: 0, bx: 0, by: 0, fly: 0 };
  const blipColor = {
    merchant: hex(0xc8ccd8), patrol: hex(0x5aa0ff), pirate: hex(0xff4a4a), loot: hex(0x6ff3ff), rock: hex(0x4c4a52), objective: hex(0xf2d36b),
    gate: hex(0xe0a8ff), gateDim: hex(0x8a5ab0), wreck: hex(0x8a7ac8), job: hex(0x6ff3ff),
  };

  // Expose for debugging from the console.
  (window as unknown as Record<string, unknown>).razz = {
    world, rig, cam, fb, menu, journal, input, sound, sfx, gfx: gfxCache, pace: () => ({ every, vsync, cost: costS, frameNo }),
    // The look (render/look.ts): razz.look('classic') or a knob list; razz.lookStats for the last frame's cost.
    look: (spec = '') => { const l = setLook(spec); resize(); return { ...l }; }, lookStats, lookPresets: LOOK_PRESETS,
    // A second pilot in the world, flown by the world itself as a wingman (the multi-pilot world at work, before there is a network).
    addPilot: (o: Parameters<World['addPilot']>[0] = {}) => world.addPilot({ auto: 'wingman', ...o }),
    // The session this machine hosts or has joined, if any.
    net: () => ({ kind: netKind, host: hostS, guest: guestS }),
    // A raider warship (class 4 frigate .. 9 dreadnought) dead in space beside the local pilot, shields down, her guns silent unless `armed`: something to board (on the host, or in single player).
    prey: (cls = 4, armed = false) => world.spawnPrey(world.local, cls, armed),
    // Drop the party at the mouth of the Seam on the Spindle (game/trench.ts), the run started (on the host, or in single player).
    trench: () => world.practiceTrench(),
    // The comm line being spoken aloud, if any, and its loudness (audio/voice.ts).
    voice: voiceNow,
  };

  function storyNext(me: Pilot): void {
    const story = world.story;
    if (!commTextShown(prefs.subtitles, voiceCovers(voiceSpeaker(story.speaker, razzLook), story.text)) && story.chars < story.text.length) {
      skipVoice();
      story.chars = story.text.length;
    }
    world.storyNext(me);
  }

  /** What the cockpit or bridge instruments show this frame (ui/cockpit/feed.ts: one view, kept and filled). */
  const feed = new CockpitFeed();
  const cvHead = { x: 0, y: 0, z: 0, fov: 0, sun: 0, bow: false };
  function cockpitView(time: number, dt: number, beat: number, special: HudState['special'], hideComm: boolean): CockpitView {
    const me = world.local, pl = me.crewOf ?? me.ship;
    // From the seat: where the head is, so the window frame is drawn in depth, and which side the sun lights it from.
    let head: CockpitView['head'];
    if (rig.seat) {
      cvHead.x = seat.hx / seat.reach; cvHead.y = seat.hy / seat.reach; cvHead.z = seat.hz / seat.reach; cvHead.fov = seat.eye.fov;
      cvHead.sun = stacks.lx * cam.rx + stacks.ly * cam.ry + stacks.lz * cam.rz;
      head = cvHead;
    }
    // (An autopilot has the helm: docking, boarding, the drives, the hive, a descent or climb.)
    const auto = me.dockSeq.phase !== 0 || me.boardSeq.phase !== 0 || me.hiveSeq.phase !== 0 || me.warp.phase > 0 || world.jump.phase > 0 || world.descent.phase !== 0;
    const sh = me.docked ? null : juice.shouts.get(performance.now(), storyBusy(world));
    feed.shout = sh; feed.shoutAge = sh ? (performance.now() - sh.born) / 1000 : 0;
    // (A friendly ship's hail over a stray shot takes a shout's place: her face on the COM screen, as drawStrayHail has her words.)
    const hailing = me.strayHail;
    if (hailing && !me.docked && !storyBusy(world) && !world.jump.menu && !me.warp.menu) {
      const hs = hailing.ship;
      feed.shout = { text: STRAY_LINE, name: hs.label, color: RACES[hs.race].color, race: hs.race };
      feed.shoutAge = world.time - hailing.t;
    }
    const v = feed.fill(world, me, pl, time, dt, beat, prefs.worldPulse !== false, auto, blipColor, special, cockpitMap, head, world.time - missionFrom, hideComm);
    // The missile warning sounds as the first one comes in.
    const inc = v.incoming?.n ?? 0;
    if (inc > feed.incomingWas && feed.incomingWas === 0 && dt > 0) sfx('missileWarn');
    feed.incomingWas = inc;
    return v;
  }
  let cockpitMap: CockpitView['map'] = null;
  /** The world time she last left port (or came back from a loss): the mission clock. */
  let missionFrom = 0;

  function tick(now: number, dtRaw = Math.max(0, Math.min(0.05, (now - last) / 1000))): void {
    if (dtRaw > 0) frameAhead = Math.min(0.04, frameAhead * 0.9 + dtRaw * 0.1);
    last = now;
    const tFrame = performance.now();
    cam.cx -= shaken.x; cam.cy -= shaken.y; shaken.x = shaken.y = 0;
    buzz.touch = touchUi;
    tickNo++;
    // Docked, the pilot is inside the station (the port, the walks): the fighting outside is not heard.
    // (Set first, before any screen below returns early.)
    sound.indoors = world.local.docked !== null;
    // ---- touch, pads and the screen (docs/mobile-plan.md) -------------------------------------
    // A pad's buttons arrive as keys (menus) or as flight controls (merged below).
    const portTabs = !!world.local.docked && menu.view === 'panel' && !pausedMenu && !debugMenu.open;
    // A text field being typed: by pad, the on-screen keyboard (ui/osk.ts) takes the pad; the feedback form
    // (a page of its own over the game) takes it whole, and the game under it hears nothing from it.
    const fbOpen = feedbackOpen();
    const fieldOf = (f: 'code' | 'name' | null): string | null => (f === 'code' ? 'SESSION CODE' : f === 'name' ? 'PILOT NAME' : null);
    const fieldName = fbOpen ? feedbackTyping() : chat !== null ? 'CHAT' : intro.active && intro.menuShown(music.pos()) ? fieldOf(titleMenu.typingField())
      : pausedMenu ? fieldOf(pauseMenu.typingField()) : null;
    const oskOn = fieldName !== null && input.source === 'pad';
    if (oskOn) padL.osk.show(fieldName); else padL.osk.hide();
    pads.pointer = padL.pointer.on;
    // A screen's own keys on pad buttons (docs/controllers.md): the journal's give up and track, the map's legend
    // and BACK to close it (BACK tapped opened it), the journal from port (BACK, as J), OUTFIT's upgrade, armory,
    // spare and strip. (Under the help none: it is on top, and B, START or BACK close it.)
    const padExtra: Record<number, string> = {};
    const helpOver = showHelp && chat === null && !pausedMenu;
    if (helpOver) { /* the help's own */ }
    else if (journal.open) { padExtra[PB.X] = 'KeyX'; padExtra[PB.Y] = 'KeyT'; padExtra[PB.BACK] = 'KeyJ'; }
    else if (world.local.warp.menu) { padExtra[PB.Y] = 'KeyK'; padExtra[PB.BACK] = 'KeyM'; }
    else if (world.local.docked && !pausedMenu) { padExtra[PB.BACK] = 'KeyJ'; Object.assign(padExtra, dockPadExtras(menu)); }
    pads.extra = debugMenu.open ? {} : padExtra;
    setMenuExtras(pads.extra);
    const padF = pads.poll(typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : null, now / 1000, oskOn || fbOpen ? 'osk' : padFlight, input, portTabs);
    if (padF.active) input.source = 'pad';
    // Flight: BACK tapped is the map; held, the chat in a session, the help on your own; held with the d-pad, the zoom.
    if (padF.zoom) rig.zoomBy(Math.exp(padF.zoom * dtRaw * 1.5));
    if (padF.backTap) input.tapKey('KeyM');
    if (padF.backHold) input.tapKey(world.multiplayer ? 'KeyY' : 'KeyH');
    // (A pad's press is the "any key" of the title; browsers may still hold the sound until a real key or click.)
    if (padF.edges.length) { anyKey = true; sound.unlock(); }
    if (fbOpen) {
      if (oskOn) padL.osk.update(padF, { type: (t) => feedbackType(t), tapKey: (c) => feedbackType(c, true) });
      else feedbackPad(padF.nav, padF.edges);
    } else if (oskOn) padL.osk.update(padF, input);
    padL.rumble.motor = padL.rumble.strength > 0 ? pads.current?.vibrationActuator ?? null : null;
    setPromptDevice(input.source === 'pad' ? 'pad' : input.source === 'touch' ? 'touch' : 'keys', padKind(pads.current?.id), pads.settings.binds);
    // Pads coming and going: a toast; one dropping mid-flight (or on foot) pauses the game, as Esc would.
    if (padF.plugged) padL.toast(`${padName(padF.plugged)} CONNECTED`);
    if (padF.unplugged) {
      padL.toast(`${padName(padF.unplugged)} DISCONNECTED`, 4);
      if (padFlight !== false && !pausedMenu && input.source === 'pad') input.tapKey('Escape');
    }
    // The pointer, in the menus only, and only on the screens with targets nothing but a click reaches (the sector
    // map's chart, the shipyard's paint, OUTFIT): a deliberate push of the right stick brings it up; it stands in for
    // the mouse (A clicks). Never on the pause or title menus, the options, the opening, confirms or lists the d-pad walks.
    const ptrOk = !debugMenu.open && !pausedMenu && !helpOver && !intro.active && !opening && !arcade && chat === null && !journal.open
      && (world.local.warp.menu || (!!world.local.docked && !walk && dockPointer(menu)));
    if (padFlight === false && !oskOn && !fbOpen && input.source === 'pad') {
      const dpr0 = window.devicePixelRatio || 1;
      const clickNow = padL.pointer.update(padF, dtRaw, fb.width, fb.height, hitRects(), ptrOk);
      if (padL.pointer.on) input.padPointer((padL.pointer.x * pixelScale) / dpr0, (padL.pointer.y * pixelScale) / dpr0, clickNow);
    } else padL.pointer.hide();
    const padFlightWas = padFlight;
    padFlight = false;
    touchUi = prefs.controls === 'touch' || (prefs.controls === 'auto' && input.source === 'touch');
    input.tapLeaves = touchUi;
    titleMenu.touch = pauseMenu.touch = touchUi;
    // (By touch the port, map and journal buttons take a fingertip that lands just off them.)
    setHitSlop(touchUi ? 4 : 0);
    turnAsk = (coarse || touchUi) && askToTurn(window.innerWidth, window.innerHeight);
    // Fingers go to the flight controls only where the flight section below says so.
    input.touch = null;
    // The phone's keyboard, while a line of chat or a name or code field is being typed.
    input.softKeyboard(touchUi && (chat !== null || (intro.active && intro.menuShown(music.pos()) && titleMenu.typingField() !== null)));
    resize(); // cheap no-op unless the window (or its DPR) changed
    input.fbScale = (window.devicePixelRatio || 1) / pixelScale;
    // A guest: the host's news first (in the lobby too: the clocks are meeting).
    guestS?.before();
    const ahead = lookAhead(frameAhead);
    transportBeat = music.beatsAhead(ahead);
    const beatsNow = transportBeat ?? now * (BPM / 60000);
    setWorldBeat(transportBeat === null ? beatsNow : music.heardBeat(transportBeat, ahead), prefs.worldPulse !== false);
    // The pilot this machine flies and shows: the camera, HUD, menus, music and sounds are theirs.
    const me = world.local;
    // The ship the pilot is in: their own, or the friend's warship they crew (the camera, the instruments and the sounds are hers).
    let p = me.crewOf ?? me.ship;
    const jump = world.jump;
    const warp = me.warp;
    const story = world.story;

    // Pointer in framebuffer pixels (every menu is clickable).
    const dpr = window.devicePixelRatio || 1;
    // (While a pad is in hand a mouse resting on the screen neither hovers nor aims; the pad's pointer is the mouse then.)
    const mouseOn = input.mouseInside && (input.source !== 'pad' || padL.pointer.on);
    const mx = mouseOn ? (input.mouseX * dpr) / pixelScale : -100;
    const my = mouseOn ? (input.mouseY * dpr) / pixelScale : -100;
    // (Not while the screen asks to be turned: the menus under it are hidden.)
    const ptr: Pointer = { x: mx, y: my, click: mouseOn && input.mousePressed(0) && !turnAsk };
    const clicked = ptr.click ? hitAt(mx, my) : null;
    /** List navigation shared by the route menu, nav menu and dialogue choices (`space`: SPACE says it too, as ENTER does). */
    const pickFrom = (count: number, sel: number, prefix: string, space = true): { sel: number; go: boolean } => {
      if (input.pressed('KeyW') || input.pressed('ArrowUp')) sel = (sel + count - 1) % count;
      if (input.pressed('KeyS') || input.pressed('ArrowDown')) sel = (sel + 1) % count;
      let go = input.pressed('Enter') || (space && input.pressed('Space'));
      for (let i = 0; i < count && i < 9; i++) if (input.pressed(`Digit${i + 1}`)) { sel = i; go = true; }
      if (clicked && clicked.startsWith(prefix)) { sel = +clicked.slice(prefix.length); go = true; }
      return { sel, go };
    };
    /** ESC in flight: the pause menu. With friends in the world it does not stop: the menu opens over it and the ship flies on, controls at rest. */
    const flightPause = (): void => {
      grabMenuFrame();
      pauseMenu.reset();
      pauseMenu.crewing = me.crewOf ? `LEAVE ${me.crewOf.pilot ? `${me.crewOf.pilot.name}'S` : 'THE'} CREW IN YOUR ${me.ship.def.name}` : '';
      pausedMenu = true;
      paused = !world.multiplayer;
      sfx('uiSelect');
    };

    // ---- the opening ----------------------------------------------------------------------
    if (intro.active) {
      const mp = music.pos();
      if (intro.stage === 'wait' && anyKey) {
        // The first key or click: sound may start, and so does the title music, on its bar 0.
        const ac = sound.context, out = sound.output;
        if (ac && out) { music.start(ac, out, 'title'); intro.stage = 'play'; }
        else intro.stage = 'done';
      }
      if (intro.menuShown(mp)) {
        const k = pixelScale;
        const go = act(titleMenu.handle(input, mx * k, my * k, ptr.click)) || launchNow;
        launchNow = false;
        if (go) {
          // Into the game on the next bar line, as the music crosses into flight (or, for a new game, the opening's lounge song).
          music.want(opening ? 'bar' : 'flight');
          intro.leave(mp);
        }
      }
      intro.update(mp);
      const blocking = intro.stage === 'wait' || intro.stage === 'play' || (intro.stage === 'leave' && mp.bars < intro.leavingAt);
      if (blocking) {
        fb.beginFrame();
        sharpTextBegin(fb);
        intro.drawFb(fb, mp, now / 1000);
        intro.drawShips(fb, stacks, mp);
        sharpTextResolve(fb);
        show();
        sharpTextDraw(textCtx, pixelScale);
        intro.drawOverlay(textCtx, mp, now / 1000);
        if (intro.menuShown(mp)) titleMenu.draw(textCtx, mp, dtRaw, 0.6);
        drawTurn();
        showPointer(intro.menuShown(mp) && input.source !== 'pad');
        input.endFrame();
        anyKey = false;
        return;
      }
    }
    // A resumed game skipped the title music's gesture, so start on the first input in play.
    if (!intro.active && anyKey && !music.started && sound.context && sound.output)
      music.start(sound.context, sound.output, me.docked ? 'port' : 'flight');
    anyKey = false;

    // ---- a new game's opening scenes and the arcade: space waits until Razz is in the cockpit ------
    const scene = opening ?? arcade;
    if (scene) {
      const mp = music.pos();
      if (music.started && intro.stage !== 'leave') music.want('bar');
      music.muffle(false);
      sound.engine(-1, p.length);
      sound.ambience(arcade ? 'bar' : 'ship');
      // (By pad, B steps back where there is a step back, but never skips the whole opening: START does.)
      if (input.source === 'pad' && padF.edges.includes(PB.B) && !padF.edges.includes(PB.START) && (arcade || opening?.phase !== 'ship')) input.unpress('Escape');
      if (opening) opening.handle(input, clicked, prefs.subtitles);
      else scene.handle(input, clicked);
      scene.update(dtRaw);
      let hideWords = false;
      if (opening) {
        // (Before the hook, so a line that moves on is on the channel at once: its words never flash up.)
        opening.moveOnSaid(prefs.subtitles);
        const { who, text } = opening.voice;
        // An empty speaker closes the channel here too, including when the opening is skipped.
        followVoice(who, text, opening.serial, opening.nextVoice);
        hideWords = opening.hidesWords(prefs.subtitles);
        if (hideWords) opening.paceVoice(voiceProgress(text));
      }
      fb.beginFrame();
      sharpTextBegin(fb);
      beginUi(ptr);
      scene.draw(fb, stacks, dtRaw, hideWords);
      drawCursor(fb, ptr);
      showPointer(false);
      sharpTextResolve(fb);
      show();
      sharpTextDraw(textCtx, pixelScale);
      // The logo zooming away over the first moments.
      if (intro.active) intro.drawOverlay(textCtx, mp, now / 1000);
      drawTurn();
      input.endFrame();
      if (opening?.done) {
        // The ship is picked: first, a practice run at the arcade's flight sim.
        // (The difficulty picked on its last page is this game's, and the next new game's default.)
        world.difficulty = opening.difficulty;
        prefs.difficulty = opening.difficulty;
        savePrefs(prefs);
        arcade = new Arcade(opening.ship, opening.flags, opening.log);
        opening = null;
      } else if (arcade?.done) {
        // Into the sim, in flight, in that ship (game/tutorial.ts); Mara's first call waits until it is over.
        world.startSim(arcade.ship.race, arcade.ship.cls, arcade.flags, arcade.log);
        arcade = null;
        cutFade = 1;
      }
      return;
    }

    // ---- out to the starter ship after the flight sim: the walk covers the screen, then the real game ----
    if (walk && walk.direction === 'starter') {
      sound.engine(-1, p.length);
      walk.handle(input, clicked);
      walk.update(dtRaw);
      fb.beginFrame();
      sharpTextBegin(fb);
      beginUi(ptr);
      walk.draw(fb, stacks);
      sharpTextResolve(fb);
      show();
      sharpTextDraw(textCtx, pixelScale);
      drawTurn();
      showPointer(false);
      input.endFrame();
      if (walk.done) endWalk();
      return;
    }

    // ---- the flight sim's end card, until the real game begins ---------------------------------
    const sim = world.tutorial;
    if (sim && !pausedMenu && !journal.open && !jump.menu && !warp.menu) handleSimClick(sim, clicked);
    if (sim && sim.phase === 'card') {
      sim.cardT += dtRaw;
      sound.engine(-1, p.length);
      fb.beginFrame();
      sharpTextBegin(fb);
      beginUi(ptr);
      drawSimCard(fb, sim, now / 1000, touchUi);
      sharpTextResolve(fb);
      show();
      sharpTextDraw(textCtx, pixelScale);
      drawTurn();
      showPointer(false);
      const go = sim.cardT > 0.8 && (input.pressed('Enter') || input.pressed('Space') || input.pressed('Escape') || ptr.click);
      input.endFrame();
      if (go || sim.cardT > 12) {
        if (replay) endSim();
        else {
          const st = world.stations.find((b) => !b.planet && !b.hidden) ?? null;
          startWalk(st, 'starter', endSim, sim.real ?? sim.ship);
        }
      }
      return;
    }
    if (debugMenu.open) {
      if (!turnAsk && debugMenu.handle(input, clicked)) sfx('uiSelect');
      // Keep the session in touch while its simulation stands still.
      hostS?.after(0);
      if (!debugMenu.open) {
        if (!me.docked) { walk = null; walkThen = null; }
        input.endFrame();
        return;
      }
      fb.beginFrame();
      beginUi(ptr);
      sharpTextBegin(fb);
      debugMenu.draw(fb);
      drawCursor(fb, ptr);
      sharpTextResolve(fb);
      show();
      sharpTextDraw(textCtx, pixelScale);
      drawTurn();
      showPointer(false);
      input.endFrame();
      return;
    }
    pauseMenu.sim = sim !== null;

    // The beat grid for this frame (guns and the boost keep time with the music).
    world.beginFrame();

    const deck = me.boarding, prize = me.boardSeq.ship;
    if (deck) deck.commandOffered = prize !== null && world.canTakeCommandAboard(me, prize);
    if (commandConfirm && (commandConfirm.deck !== deck
      || (deck ? !deck.commandOffered || commandConfirm.target !== prize : commandConfirm.target !== me.commandPrompt))) {
      commandConfirm = null;
    }
    // Keep the keys and clicks on the panel even on the frame it closes.
    const confirming = commandConfirm !== null;

    // ---- touch: the flight controls, in flight with nothing open over it (elsewhere a finger is a tap)
    const touchLive = touchUi && !confirming && !turnAsk && chat === null && !paused && !pausedMenu && !journal.open && !me.docked && !me.boarding
      && !jump.menu && !warp.menu && !world.storyPicking(me);
    // (Aboard a ship on foot they are the deck's: a stick to walk, FIRE, USE and MENU; the hacking pads take fingers too.)
    const touchDeck = touchUi && !confirming && me.boarding !== null && !me.boarding.done && !turnAsk && chat === null && !paused && !pausedMenu;
    const touchOn = touchLive || touchDeck;
    if (touchOn && touchLiveAt !== tickNo - 1) touch.cancel();
    if (touchOn) touchLiveAt = tickNo;
    touch.live = touchOn;
    input.touch = touchOn ? touch : null;
    // (A hail's reply rows on the stick's half are not the controls' while no thumb holds the stick: a thumb coming down
    // there steers, and a quick tap on a reply answers it, through tf.tap. With the stick held, a finger there taps.)
    touch.hit = (x, y) => {
      const id = hitAt(x, y);
      return id !== null && !(id.startsWith('stray:') && touch.stickSide(x) && !touch.stickDown());
    };
    // (A quick tap on a cockpit screen turns its page: the touch layer reads where they were last drawn.)
    touch.screens = dash.rects;
    // (The WING button shows on a carrier or dreadnought, with the launch bay's recharge on it.)
    const wingShip = me.crewOf ? null : me.ship, wingCd = wingShip && wingSize(wingShip.cls) ? Math.ceil(wingShip.wingCd) : -1;
    touch.panel = touchDeck && me.boarding!.busy;
    touch.layout(fb.width, fb.height, { lefty: prefs.lefty, chat: world.multiplayer, context: contextLabel, contextY, muted: sound.muted && music.muted, wing: touchDeck || wingCd < 0 ? '' : wingCd > 0 ? `${wingCd}` : 'WING', deck: touchDeck });
    const tf: TouchFrame = touch.frame(now / 1000);
    if (tf.page >= 0) { pressPage(tf.page, 1); sfx('uiTab'); }
    dash.manual = prefs.dashManual === true;
    // Its buttons stand for the keys the game already reads (MAP is M, PAUSE is Esc...).
    touchKeys(touchOn ? tf : null, input, touchHeld);

    // ---- input ---------------------------------------------------------------------------
    // (The sim's hints follow the controls last used.)
    if (sim) sim.mode = promptMode(input.source, touchUi);
    const journalWasOpen = journal.open;
    // The help closes on Esc (a pad's B or START) or a pad's BACK, and the press goes no further: nothing under it
    // backs out or opens the pause menu on the same press.
    if (helpOver && !confirming && helpCloses(input, padF.edges, input.source === 'pad')) { showHelp = false; sfx('uiBack'); }
    // (Y, or /, opens the chat line: T is the next target.)
    const startChat = !confirming && world.multiplayer && (input.pressed('KeyY') || input.pressed('Slash')) && !pausedMenu && !journal.open && !jump.menu && !warp.menu && !me.boarding?.busy;
    const typing = chat !== null || startChat;
    if (commandConfirm) {
      if (!turnAsk) {
        const no = input.pressed('KeyN') || input.pressed('Escape') || clicked === 'command:no';
        const yes = input.pressed('KeyY') || input.pressed('Enter') || clicked === 'command:yes';
        if (no || yes) {
          const target = commandConfirm.target;
          commandConfirm = null;
          sfx('uiSelect');
          if (!no) {
            world.takeCommand(me, target, true);
            if (deck && !me.boarding) cutFade = 1;
          }
        }
      }
    } else if (chat !== null) {
      // Keep Enter and Esc here even on the frame the editor closes.
      for (const ch of input.typed) if (chat.length < 48 && ch >= ' ') chat += ch.toUpperCase();
      if (input.pressed('Backspace')) chat = chat.slice(0, -1);
      if (input.pressed('Enter')) { world.chat(me, chat); chat = null; }
      // (By touch, a tap on the game puts the line away: the phone's keyboard has no Esc.)
      else if (input.pressed('Escape') || (touchUi && input.mousePressed(0))) chat = null;
    } else if (startChat) {
      chat = '';
      sfx('uiSelect');
    } else if (pausedMenu) {
      // The pause menu has the keys and the pointer.
      const a = pauseMenu.handle(input, mx * pixelScale, my * pixelScale, ptr.click);
      const was = world;
      if (a && act(a)) { pausedMenu = false; paused = false; }
      if (a && a.type === 'quit') { pausedMenu = false; paused = false; }
      if (world !== was) { input.endFrame(); return; }
      if (a && a.type === 'load') { pausedMenu = false; paused = false; }
      // A game was loaded (or quit): this frame's pilot belongs to the world that is gone.
      if (world.local !== me) { input.endFrame(); return; }
    } else if (me.boarding) {
      // Aboard a warship the interior reads the other controls itself.
      // (In a session, and in the flight sim, where its menu is how to leave the simulator.)
      // (Alone it is the pause, as in flight, so a player on a touch screen or a pad can always get out; no saving aboard.)
      if (!me.boarding.busy && input.pressed('Escape')) { grabMenuFrame(); pauseMenu.reset(); pauseMenu.crewing = ''; pauseMenu.aboard = true; pausedMenu = true; paused = !world.multiplayer; sfx('uiSelect'); }
    } else if (walk && me.docked) {
      walk.handle(input, clicked);
    } else if (journal.open) {
      journal.handle(input, world, clicked);
    } else if (me.docked) {
      const base = me.docked;
      if (input.source === 'pad' && padF.edges.includes(PB.START)) {
        // A pad's START in port is the pause menu (to save, load, the options), as in flight; B is the step back.
        input.unpress('Escape');
        grabMenuFrame(); pauseMenu.reset(); pauseMenu.crewing = ''; pausedMenu = true; paused = !world.multiplayer; sfx('uiSelect');
      } else if (story.choosing) {
        // A contact reached the pilot in port: the conversation plays out over the scene.
        const r = pickFrom(story.choices.length, story.choiceSel, 'choice:');
        story.choiceSel = r.sel;
        if (r.go) world.storyPick(me, r.sel);
      } else if (story.talking) {
        if (input.pressed('Enter') || input.pressed('Space') || clicked === 'comms') storyNext(me);
      } else if (menu.handle(input, world, base, ptr, clicked)) {
        // LAUNCH: Razz walks out and climbs aboard, then the ship lifts off. The walk ends dark,
        // so space comes back through the quick dissolve (a planet's clouds follow it).
        startWalk(base, 'depart', () => {
          if (me.docked !== base) return;
          world.undock(me);
          cutFade = 1;
        });
      } else if (menu.play) {
        replay = ArcadePlay.start(world, () => new World(models, stacks), menu.play, STARTERS[menu.starter]);
        menu.play = null;
        if (replay) {
          adopt(replay.sim);
          cutFade = 1;
          input.endFrame();
          return;
        }
      }
    } else if (world.storyPicking(me)) {
      // Answer the contact: W/S or 1-3 or a click, ENTER to say it. (In a session the party votes and nothing
      // stops: the helm is back once this pilot has picked (World.storyPicking), SPACE is the guns' and not a
      // pick, and ESC is the menu, as in flight.)
      const r = pickFrom(story.choices.length, story.choiceSel, 'choice:', !world.multiplayer);
      story.choiceSel = r.sel;
      if (r.go) world.storyPick(me, r.sel);
      else if (world.multiplayer && !commandConfirm && input.pressed('Escape')) flightPause();
    } else if (jump.menu) {
      // Route menu at a hub gate.
      const links = world.gate.links;
      const r = pickFrom(links.length, jump.sel, 'jump:');
      jump.sel = r.sel;
      if (r.go) world.startJump(me, links[jump.sel]);
      else if (input.pressed('Escape') || input.pressed('Backspace') || clicked === 'jump:close') jump.menu = false;
    } else if (warp.menu) {
      // The sector map is the nav computer: it reads the keys and the clicks itself.
      map.handle(input, world, ptr, clicked);
    } else {
      // A friendly ship's hail over a stray shot: while it is up, 1 and 2 answer it (not the views), as does a click on a
      // reply, or a pad's d-pad up and down (not the flip and the kick then); each only once it has been up a moment
      // (STRAY_ARM), so a key, a click or a kick meant for the fight is not an answer. By touch a reply is a tap: a finger
      // that lands on it and lifts there within a moment (a thumb coming down on the row to steer and held there is not).
      const answer = !me.docked && !!me.strayHail?.replies && !storyBusy(world);
      const armed = answer && world.time - me.strayHail!.t >= STRAY_ARM;
      const padReply = armed && !typing ? (padF.call?.kind === 'flip' ? 0 : padF.call?.kind === 'kick' ? 1 : -1) : -1;
      if (padReply >= 0) padF.call = null;
      let reply = clicked === 'stray:0' || clicked === 'stray:1' ? clicked : null;
      if (input.source === 'touch') {
        const now = performance.now() / 1000;
        if (reply) strayTap = { id: reply, at: now };
        reply = null;
        if (strayTap && input.mouseReleased(0)) {
          if (now - strayTap.at < REPLY_TAP && hitAt(mx, my) === strayTap.id) reply = strayTap.id;
          strayTap = null;
        }
        const st = touchOn && tf.tap ? hitAt(tf.tap.x, tf.tap.y) : null;
        // (A tap that answers is no jink, nor half of one.)
        if (st === 'stray:0' || st === 'stray:1') { reply = st; tf.double = false; touch.forgetTap(); }
      } else strayTap = null;
      if (armed && (input.pressed('Digit1') || reply === 'stray:0' || padReply === 0)) world.answerStray(me, 0);
      else if (armed && (input.pressed('Digit2') || reply === 'stray:1' || padReply === 1)) world.answerStray(me, 1);
      else if (!answer) {
        if (input.pressed('Digit1')) rig.setMode(0);
        if (input.pressed('Digit2')) rig.setMode(1);
      }
      if (input.pressed('Digit3')) rig.setMode(2);
      if (input.pressed('Digit4')) rig.setMode(VIEW_FIRST);
      if (input.pressed('KeyC') || input.pressed('KeyV')) rig.cycle();
      // In a cockpit (its screens were on the last frame) Q and E turn the left and right screens' pages (a pad's LB and
      // RB arrive as them), and , and . turn them back (docs/dashboards.md); the camera has no turn to make there.
      const cockpitUp = dash.rects[2] > 0 || dash.rects[6] > 0;
      if (input.pressed('KeyQ')) { if (cockpitUp) { pressPage(0, 1); sfx('uiTab'); } else rig.rotate(-1); }
      if (input.pressed('KeyE')) { if (cockpitUp) { pressPage(1, 1); sfx('uiTab'); } else rig.rotate(1); }
      if (cockpitUp && input.pressed('Comma')) { pressPage(0, -1); sfx('uiTab'); }
      if (cockpitUp && input.pressed('Period')) { pressPage(1, -1); sfx('uiTab'); }
      if (input.pressed('KeyM')) world.toggleNav(me);
      if (input.pressed('Enter') || clicked === 'comms') {
        // (Picked already, the party's count still to come: ENTER is the flight's again.)
        if (world.story.talking && !world.story.choosing) storyNext(me);
        else if (me.gatePrompt) world.requestJump(me);
        // Aboard a friend's warship Enter launches; alongside one with a seat free it joins her crew (a guest asks the host).
        else if (me.crewOf) world.leaveCrew(me);
        else if (me.crewPrompt && p.alive) world.joinCrew(me, me.crewPrompt);
        // (A guest's prize, boarding and docking are asked of the host: the mirror world does the asking.)
        else if (me.commandPrompt && p.alive) { commandConfirm = { target: me.commandPrompt, deck: null }; sfx('uiSelect'); }
        else if (me.boardPrompt && p.alive) world.beginBoard(me, me.boardPrompt);
        else if (me.hivePrompt && p.alive) world.beginHive(me);
        else if (me.dockPrompt && p.alive) world.beginDock(me, me.dockPrompt);
        // Over a planet with a surface: take the party down. On one: climb back to orbit.
        else if (me.descendPrompt >= 0 && p.alive) world.requestDescend(me);
        else if (world.surface && p.alive) world.requestClimb(me);
        // A decisive fight waiting for Razz: ENTER calls its contact to say READY (story.ts Decisive).
        else if (p.alive) world.storyHail(me);
      }
      if (!commandConfirm && input.pressed('Escape')) flightPause();
    }
    // (While a line of chat is being typed the keys are letters, not commands.)
    if (!typing && !confirming && !commandConfirm) {
      if (!journalWasOpen && !me.boarding && !walk && !world.storyPicking(me) && input.pressed('KeyJ')) journal.open = true;
      if (input.pressed('KeyH')) showHelp = !showHelp;
      // The help's pages: TAB turns them (SHIFT+TAB back), or a click on a tab.
      if (showHelp && input.pressed('Tab')) helpPage = (helpPage + (input.down('ShiftLeft') || input.down('ShiftRight') ? helpPages().length - 1 : 1)) % helpPages().length;
      // (By pad the d-pad's left and right, or LB / RB, turn the help's pages.)
      if (showHelp && input.source === 'pad' && (input.pressed('ArrowLeft') || input.pressed('ArrowRight'))) helpPage = (helpPage + (input.pressed('ArrowLeft') ? helpPages().length - 1 : 1)) % helpPages().length;
      helpPage = Math.min(helpPage, helpPages().length - 1);
      if (showHelp && clicked?.startsWith('help:')) helpPage = Number(clicked.slice(5)) || 0;
      if (input.pressed('KeyO')) outlines = !outlines;
      if (import.meta.env.DEV && input.pressed('F8')) {
        const names = Object.keys(LOOK_PRESETS), next = names[(names.indexOf(look.name) + 1) % names.length];
        setLook(next);
        padL.toast(`LOOK ${next.toUpperCase()}`);
      }
      if (input.pressed('F3')) debug = !debug;
      if (input.pressed('KeyP') && !pausedMenu && !world.multiplayer) paused = !paused;
      if (input.pressed('F2')) world.tell(me, sharpTextToggle() ? 'SHARP TEXT' : 'PIXEL TEXT', hex(0x9aa4c8));
      if (input.pressed('KeyB')) world.tell(me, music.toggle() ? 'MUSIC ON' : 'MUSIC OFF', hex(0x9aa4c8));
      if (input.pressed('KeyN')) world.tell(me, sound.toggle() ? 'SOUND ON' : 'SOUND OFF', hex(0x9aa4c8));
      // U (on a phone, the MUTE button): everything off, or everything back on.
      if (input.pressed('KeyU')) {
        const quiet = !(sound.muted && music.muted);
        if (sound.muted !== quiet) sound.toggle();
        if (music.muted !== quiet) music.toggle();
        world.tell(me, quiet ? 'MUTED - SOUND AND MUSIC OFF' : 'SOUND AND MUSIC ON', hex(0x9aa4c8));
      }
      if (input.pressed('Minus') || input.pressed('Equal')) world.tell(me, `SOUND EFFECTS ${Math.round(sound.volume(input.pressed('Equal') ? 0.1 : -0.1) * 10)}/10`, hex(0x9aa4c8));
    }
    // The sim's instruments step sees the map and the journal open and close (they stop the world).
    sim?.seen(warp.menu, journal.open);
    if (input.wheel !== 0 && !me.boarding) rig.zoomBy(Math.exp(-input.wheel * 0.0012));
    // The free camera (a desktop's option): a right-button drag swings the view round the ship, HOME puts it
    // back. The drag is kept a frame past the release, so the target pick can tell a click from a drag.
    rig.free = prefs.freeCam === true && !touchUi && !me.boarding;
    if (rDrag?.up) rDrag = null;
    if (rig.free && input.mousePressed(2)) rDrag = { x: input.mouseX, y: input.mouseY, moved: 0 };
    if (rDrag && input.mouseDown(2)) {
      const dx = input.mouseX - rDrag.x, dy = input.mouseY - rDrag.y;
      rDrag.moved += Math.abs(dx) + Math.abs(dy);
      if (rDrag.moved > 4) rig.drag(dx, dy);
      rDrag.x = input.mouseX; rDrag.y = input.mouseY;
    } else if (rDrag) rDrag.up = true;
    if (rig.free && !typing && input.pressed('Home')) rig.resetFree();
    // Two fingers: pinch to zoom, twist to turn the camera.
    if (touchLive && tf.zoom !== 1) rig.zoomBy(tf.zoom);
    if (touchLive && tf.rotate) rig.rotate(tf.rotate);

    // Aim: cast the cursor ray onto the flight plane (one function for HUD + weapons).
    // Without a cursor over the game, guns fire straight ahead.
    const fpw = rig.weight[VIEW_FIRST];
    /** A screen point cast onto the flight plane (from the cockpit: a direction out from the ship). */
    const castAim = (sx: number, sy: number): { x: number; y: number; ok: boolean } => {
      cam.rayAt(sx, sy, ray);
      if (fpw > 0.5) {
        // (From a gunner's turret the direction is out from the turret: the guns then lie along the cursor.)
        const o = rig.seat && seat.mount?.inst ? seat.mount.inst : p;
        const l = Math.hypot(ray.dx, ray.dy);
        return l > 1e-6 ? { x: o.x + (ray.dx / l) * 900, y: o.y + (ray.dy / l) * 900, ok: true } : { x: 0, y: 0, ok: false };
      }
      if (Math.abs(ray.dz) > 1e-6) {
        const t = (p.z - ray.oz) / ray.dz;
        if (1 + cam.k * t > cam.nearW) {
          const x = ray.ox + ray.dx * t, y = ray.oy + ray.dy * t;
          return { x, y, ok: Math.hypot(x - p.x, y - p.y) < 1400 };
        }
      }
      return { x: 0, y: 0, ok: false };
    };
    // The ship on screen, and which way her nose points there (touch and pads steer by it).
    // (From the seat she is all round the eye: a pad aims out from the middle of the view.)
    const shipAt = p.alive && fpw <= 0.5 && projectPoint(cam, p.x, p.y, p.z, proj) ? { x: proj.sx, y: proj.sy } : { x: fb.width / 2, y: fb.height / 2 };
    const screenAngle = (h: number): number | null =>
      projectPoint(cam, p.x + Math.sin(h) * 200, p.y + Math.cos(h) * 200, p.z, proj) ? Math.atan2(proj.sy - shipAt.y, proj.sx - shipAt.x) : null;
    /** A direction on screen against the nose, as a turn in the world's sense (+: to starboard). From the cockpit, up is ahead. */
    const noseErr = (sx: number, sy: number): number => {
      const a0 = fpw > 0.5 ? null : screenAngle(p.heading);
      return noseError(sx, sy, a0, a0 === null ? null : screenAngle(p.heading + 0.3));
    };
    // Where the guns point, on screen and on the flight plane: the mouse; the right thumb (pulled
    // onto a hostile near it); a pad's right stick, out from the ship. Without any, straight ahead.
    // (By touch, a finger that came down on a hail's reply is a tap until it lifts: it neither aims nor fires.)
    // (A reply finger that lifted while a menu had the input is gone all the same.)
    if (strayTap && !input.mouseDown(0)) strayTap = null;
    const replyFinger = input.source === 'touch' && strayTap !== null;
    let aimSx = mx, aimSy = my, aimOn = mouseOn && !replyFinger;
    /** The hostiles on screen, for aim assist (touch and pad). */
    const foesOnScreen = (): { x: number; y: number }[] => {
      const foes: { x: number; y: number }[] = [];
      for (const s of world.ships) {
        if (!s.alive || s === p || s.stowed || world.veiled(s) === 2 || !world.hostile(s, p)) continue;
        if (projectPoint(cam, s.x, s.y, s.z, proj)) foes.push({ x: proj.sx, y: proj.sy });
      }
      return foes;
    };
    // By pad from the seat (first person, the helm or a turret): the right stick pans a cursor that stays where
    // it is left, as a mouse's would; near the edge of the view the seat turns after it (seat.ts).
    if (fpw > 0.5 && input.source === 'pad' && padFlightWas !== false) {
      if (padF.look) {
        const v = 170 * dtRaw, inv = pads.settings.invert ? -1 : 1;
        padLook.x = Math.max(-fb.width / 2 + 6, Math.min(fb.width / 2 - 6, padLook.x + padF.look.x * v));
        padLook.y = Math.max(-fb.height / 2 + 6, Math.min(fb.height / 2 - 6, padLook.y + padF.look.y * inv * v));
        padLook.on = true;
      }
    } else { padLook.x = 0; padLook.y = 0; padLook.on = false; }
    if (touchLive && tf.aim) {
      const a = assistAim(tf.aim.x, tf.aim.y, foesOnScreen(), Math.max(10, fb.height * 0.08));
      aimSx = a.x; aimSy = a.y; aimOn = true;
    } else if (padLook.on) {
      // (Pulled onto a hostile near the cursor, more gently than touch's: the stick is already precise.)
      const a = assistAim(fb.width / 2 + padLook.x, fb.height / 2 + padLook.y, foesOnScreen(), Math.max(8, fb.height * 0.05), 0.6);
      aimSx = a.x; aimSy = a.y; aimOn = true;
    } else if (padF.aim) {
      // Out from the ship the way the stick points; a hostile within a narrow cone of it takes the aim (assist).
      const r = Math.min(fb.width, fb.height) * 0.35;
      aimSx = shipAt.x + padF.aim.x * r; aimSy = shipAt.y + padF.aim.y * r; aimOn = true;
      const f = assistCone(shipAt.x, shipAt.y, padF.aim.x, padF.aim.y, foesOnScreen(), 0.2, Math.max(fb.width, fb.height) * 0.6);
      if (f) { aimSx = f.x; aimSy = f.y; }
    }
    let aimX = 0, aimY = 0, aimValid = false;
    if (aimOn) { const a = castAim(aimSx, aimSy); aimX = a.x; aimY = a.y; aimValid = a.ok; }

    // Space stands still while the game is paused or the journal or the sector map is open, and
    // while the pilot is aboard a boarded ship. World.stopped decides: with several pilots nothing
    // stops, and the pilot's ship just flies on untouched under the overlay.
    // (The help, too: in single player it pauses while it is read.)
    const overlay = confirming || commandConfirm !== null || paused || pausedMenu || journal.open || warp.menu || turnAsk || (showHelp && chat === null);
    const held = world.stopped(overlay);
    const dt = held ? 0 : dtRaw;
    if (me.boarding && world.multiplayer) {
      // In a session space has not stopped: the boarder's HUD says how their own ship, latched outside, is faring.
      const sh = me.ship;
      me.boarding.outside = { hull: sh.alive ? sh.hull / sh.hullMax : 0, shield: sh.alive && sh.shieldMax > 0 ? sh.shield / sh.shieldMax : 0, fire: sh.alive && sh.hitT < 1.5, lost: !sh.alive };
    }
    if (me.boarding && !paused) {
      // On foot: the hints follow the controls last used, and a touch screen's or a pad's frame joins the keys
      // (the pad works the deck while nothing is over it; by touch the mouse pointer is not the aim).
      const b = me.boarding, quiet = confirming || typing || chat !== null || pausedMenu;
      b.controls = promptMode(input.source, touchUi);
      b.insetL = touchDeck && prefs.lefty ? deckColumn(touch) : 0;
      if (!quiet) padFlight = 'deck';
      b.update(dtRaw, input, touchDeck ? -100 : mx, touchDeck ? -100 : my, quiet, touchDeck ? deckTouch(tf) : padFlightWas === 'deck' ? deckPad(padF) : null);
      if (b.commandRequested) {
        b.commandRequested = false;
        if (b.commandOffered && prize) {
          commandConfirm = { target: prize, deck: b };
          padFlight = false;
          sfx('uiSelect');
        }
      }
    }
    // The flight sim's boarding lessons, aboard (the world, and so its update, is stopped meanwhile).
    if (me.boarding && sim && !paused && !pausedMenu) sim.aboard(dtRaw);
    if (!held && !world.stopped(me.boarding !== null)) {
      const menuOpen = jump.menu || warp.menu || world.storyPicking(me);
      const flying = !me.berthed && !menuOpen && !overlay && !typing;
      // A click that landed on a menu or the comms panel is not a trigger pull.
      // (A gunner aboard a friend's warship has the aim, the trigger, the missile key and the target pick, not the helm.)
      const gunning = me.crewOf !== null && !menuOpen && !overlay && !typing;
      // The flight keys: the helm's, or a gunner's battery pick (A port, D starboard, S point defence: World.gunnerControl).
      const helmKeys = flying || gunning;
      let steer = helmKeys ? (input.down('KeyD') || input.down('ArrowRight') ? 1 : 0) - (input.down('KeyA') || input.down('ArrowLeft') ? 1 : 0) : 0;
      let thrust = helmKeys ? (input.down('KeyW') || input.down('ArrowUp') ? 1 : 0) - (input.down('KeyS') || input.down('ArrowDown') ? 0.6 : 0) : 0;
      // Point to fly: a touch stick or a pad's left stick takes the helm from the keys (core/controls.ts).
      const stick = (touchLive ? tf.stick : null) ?? padF.stick;
      // By pad the view decides (OPTIONS > CONTROLLER, AUTO): where the screen turns with the ship (third person, the
      // seat) the classic stick (sideways turns, up and down the throttle); over a still map (top, iso) point to fly.
      const padClassic = !(touchLive && tf.stick) && (pads.settings.flight === 'classic' || (pads.settings.flight === 'auto' && (fpw > 0.5 || rig.mode === VIEW_THIRD)));
      if (flying && stick && padClassic) ({ steer, thrust } = classicStick(stick.x * stick.push, stick.y * stick.push));
      else if (flying && stick) ({ steer, thrust } = pointToFly(noseErr(stick.x, stick.y), stick.push));
      // A gunner's stick picks the battery as the keys do: to port, to starboard, or pulled back for point defence.
      else if (gunning && stick) ({ steer, thrust } = classicStick(stick.x * stick.push, stick.y * stick.push));
      if (flying || gunning) padFlight = true;
      const fire = (flying || gunning) && ((input.mouseDown(0) && !hitAt(mx, my) && !replyFinger) || input.down('Space') || (touchLive && tf.fire) || padF.fire);
      // Middle mouse (or F) fires missiles at a completed lock; the right button selects a target.
      // (Held, it keeps the launch order standing: a missile on each beat the launchers may fire on.)
      const missile = (flying || gunning) && (input.pressed('KeyF') || input.down('KeyF') || padF.missile);
      // The middle button picks the ship under the cursor; so does the right one, unless it is the free camera's.
      // (A right click on a cockpit screen turns its page, and picks nothing; a left click never turns one.)
      // (Only flying or at a gun, and not with the free camera, whose drag the right button is.)
      const onScreen = (flying || gunning) && !rig.free && input.mousePressed(2) ? screenAt(mx, my) : -1;
      if (onScreen >= 0) { pressPage(onScreen, 1); sfx('uiTab'); }
      const pick = input.mousePressed(1) || (!rig.free && input.mousePressed(2) && onScreen < 0);
      if ((flying || gunning) && pick && aimValid) world.selectAt(me, aimX, aimY);
      // T (a pad's right stick click): the next ship in reach, nearest hostile first.
      if ((flying || gunning) && !typing && input.pressed('KeyT')) world.cycleTarget(me);
      // L (a pad's Y held, the touch WING button): a carrier or dreadnought launches her fighter wing (the host decides).
      if (flying && !typing && input.pressed('KeyL')) world.launchWing(me);
      // By touch, a quick tap on the right side picks the ship there.
      if ((flying || gunning) && touchLive && tf.select) { const a = castAim(tf.select.x, tf.select.y); if (a.ok) world.selectAt(me, a.x, a.y); }
      // Quick rhythms on the flight keys call evasive maneuvers (maneuvers.ts); by touch or pad, a flick of the stick.
      let call: ManeuverCall | null = combos.read(input, now / 1000, flying);
      if (flying && !call) {
        // (A touch stick's sideways flick rolls; a pad's jinks, its d-pad rolling. Back, either flips.)
        const tfl = touchLive ? tf.flick : null, fl = tfl ?? padF.flick;
        if (fl !== null) call = (tfl !== null ? flickManeuver : padFlick)(padClassic ? noseError(Math.cos(fl), Math.sin(fl), null, null) : noseErr(Math.cos(fl), Math.sin(fl)));
        else if (touchLive && tf.double) { call = { kind: 'jink', dir: jinkSide }; jinkSide = -jinkSide; }
        else call = padF.call;
      }
      // Z: the ship's special (held to charge the Ossar mass driver).
      const ctl: Controls = {
        steer, thrust, boost: !typing && (input.down('ShiftLeft') || input.down('ShiftRight') || (flying && padF.boost)), fire, missile, aimX, aimY, aimValid,
        special: flying && (input.down('KeyZ') || input.pressed('KeyZ') || padF.special),
      };
      if (guestS) {
        // A guest's controls go to the host, and fly the mirror's ship at once.
        if (call) guestS.maneuver(call.kind, call.dir);
        guestS.control(ctl, dt);
      } else {
        // The host hands its guests' controls to their pilots, then its own.
        hostS?.before();
        if (call) world.startManeuver(me, call.kind, call.dir);
        world.control(me, ctl);
      }
      // Build the destination's sky and planets before the gate hands off to the new sector.
      if (jump.phase === 2 && jump.t > 0.48) sectorGfx(jump.dest);
      // (And a surface's ground while the party dives into its air.)
      if (world.descent.phase === 2 && world.descent.t > 1.2) sectorGfx(world.descent.dest);
      const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
      for (let i = 0; i < steps; i++) world.update(dt / steps);
      hostS?.after(dt);
      // The docking or landing autopilot has finished: open the base.
      if (me.dockedEvent) {
        menu.open(world, me.dockedEvent);
        // Clamped: Razz climbs out and walks into the concourse, which then dissolves in.
        startWalk(me.dockedEvent, 'arrive', null);
        me.dockedEvent = null;
      }
    }
    // (They may have joined a crew or launched this frame.)
    p = me.crewOf ?? me.ship;
    const gfx = sectorGfx(world.sectorIndex);
    if (!paused) gfx.planets.update(dt);
    if (world.sectorIndex !== shownSector) {
      shownSector = world.sectorIndex;
      titleLeft = 3.2;
    }
    titleLeft = Math.max(0, titleLeft - dtRaw);

    // ---- camera --------------------------------------------------------------------------
    const inSpace = !me.docked && !me.boarding && !world.surface;
    if (inSpace && !wasInSpace) restoreSpaceView(p);
    wasInSpace = inSpace;
    // The first-person seat: placed on the ship as she is now (for a gunner, panned toward the aim), before
    // the rig takes it as that view's preset. Only while that view has any say; a pilot down on a planet has none.
    const drive = (p.pilot ?? me).warp;
    const driveSeat = p.alive && (me.crewOf !== null || !me.berthed);
    rig.followDrive(driveSeat && (jump.phase > 0 || drive.phase > 0));
    // The Seam's run: the chase view going in (the cockpit stays), the view they had back when it ends; top-down and
    // isometric turn to look up the trench (its axis runs north, yaw 0).
    rig.followSeam(world.trench.active && world.trench.phase === TR_RUN && p.alive && !me.landed ? 0 : null);
    if ((rig.mode === VIEW_FIRST || rig.weight[VIEW_FIRST] > 0) && p.alive && !me.landed) {
      const on = aimOn && aimValid;
      seat.update(dtRaw, p, me, { x: aimX, y: aimY, valid: on, u: on ? (aimSx / fb.width) * 2 - 1 : 0, v: on ? (aimSy / fb.height) * 2 - 1 : 0 }, stacks, world.bolts, world.time,
        cockpitDesign(p.race, p.cls)?.headReach);
      rig.seat = seat.eye;
    } else rig.seat = null;
    const params = rig.update(dtRaw, p, fb.height);
    cam.set(params);
    // The boost widens the view a little (about 9 degrees from behind, 3 from the seat, where the eye stays put), eased in
    // and out: not in the flat top-down views (no field of view there) and not in a warp or on the ground.
    juice.update(dtRaw, p.alive && p.boosting && !me.landed && !me.docked && drive.phase === 0 && jump.phase === 0);
    cam.widen(juice.boost * rig.weight[VIEW_THIRD] * 0.16, fb.height, false);
    cam.widen(juice.boost * rig.weight[VIEW_FIRST] * 0.05, fb.height, true);
    cam.update(fb.width, fb.height);
    // The optional shake: the screen centre only, in the chase and cockpit views (taken back at the next frame's start).
    juice.shake.update(dtRaw, now / 1000);
    if (rig.weight[VIEW_THIRD] + rig.weight[VIEW_FIRST] > 0.5 && (juice.shake.x || juice.shake.y)) {
      shaken.x = juice.shake.x; shaken.y = juice.shake.y;
      cam.cx += shaken.x; cam.cy += shaken.y;
    }
    const thirdWeight = rig.weight[VIEW_THIRD];

    // ---- sound ---------------------------------------------------------------------------
    // Effects are heard from the pilot's ship and panned across the screen; the engine follows
    // the throttle; the bed of ambience follows where the pilot is.
    sound.listener(p.x, p.y, cam.lrx, cam.lry, cam.lux, cam.luy);
    const flying = p.alive && !me.docked && !me.boarding && !paused;
    // The mission clock (a Dreyne dash's): it starts again whenever she is in port or lost.
    if (me.docked || !p.alive) missionFrom = world.time;
    sound.engine(flying ? p.throttle : -1, p.length);
    sound.ambience(me.boarding ? 'ship' : me.docked ? (menu.view === 'bar' ? 'bar' : 'port') : 'space');
    // A main character's recorded line is spoken over the comm as it comes up (audio/voice.ts). Said in full, it
    // moves the call on by itself after a breath, once its words are typed out if they are shown; ENTER still moves
    // it sooner. (A guest's comm follows the host's.)
    if (!world.mirror && !paused && story.talking && !story.choosing && voiceSaid(story.text, !story.nextComm)
      && (story.chars >= story.text.length || !commTextShown(prefs.subtitles, voiceCovers(voiceSpeaker(story.speaker, razzLook), story.text)))) {
      story.chars = story.text.length;
      world.storyNext(me);
    }
    const who = voiceSpeaker(story.speaker, razzLook);
    const next = story.nextComm;
    followVoice(story.line >= 0 ? who : '', story.text, story.serial,
      next && { who: voiceSpeaker(next.who, razzLook), text: next.text });
    const hideComm = !commTextShown(prefs.subtitles, voiceCovers(who, story.text));
    if (hideComm) {
      const progress = voiceProgress(story.text);
      // Rounding up must not give the last character to a take that is still playing.
      story.chars = Math.min(story.chars, Math.ceil(progress * story.text.length), story.text.length - (progress < 1 ? 1 : 0));
    }
    // The music follows the scene: a boarded warship, the bar, a port, a fight, or open space.
    // Danger is an enemy with the pilot as its target close by, or a hit in the last second.
    let threat = p.alive && p.hitT < 1;
    if (!threat && p.alive && !me.docked && !me.boarding)
      for (const s of world.ships)
        if (s.alive && s !== p && s.target === p && world.hostile(s, p) && Math.hypot(s.x - p.x, s.y - p.y) < 2200) { threat = true; break; }
    danger = threat ? 6 : Math.max(0, danger - dtRaw);
    if (!intro.active || intro.stage === 'leave') {
      const song: Song = me.boarding ? 'boarding' : me.docked ? (menu.view === 'bar' ? 'bar' : 'port') : danger > 0 ? 'combat' : 'flight';
      if (music.started && intro.stage !== 'leave') music.want(song);
      music.muffle(paused || journal.open || warp.menu);
    }
    if (journal.open !== heard.journal) { if (journal.open) sfx('journalOpen'); heard.journal = journal.open; }
    // What happens to the ship, in the hand and the view (the rest follows the sounds: sound.watch, set up above):
    // hits by their weight (the pad's rumble, the phone's buzz, the optional shake), the ship lost, a landing,
    // and the warp's (or a gate jump's) pulses on the beat.
    {
      const tNow = performance.now(), hp = p.hull + p.shield, pad = input.source === 'pad';
      if (p === rumbleWas.ship && p.alive && hp < rumbleWas.hp - 0.5) {
        const w = Math.min(1, ((rumbleWas.hp - hp) / Math.max(1, p.hullMax + p.shieldMax)) * 6);
        if (pad) padL.rumble.kick(KICKS.hit(w), tNow);
        juice.shake.add(0.04 + 0.6 * w);
        buzz.pulse(BUZZES.hit(w), tNow);
      }
      if (p === rumbleWas.ship && rumbleWas.alive && !p.alive) { if (pad) padL.rumble.kick(KICKS.death, tNow); buzz.pulse(BUZZES.death, tNow); }
      if (me.landed && !rumbleWas.landed) { if (pad) padL.rumble.kick(KICKS.landing, tNow); juice.shake.add(0.3); buzz.pulse(BUZZES.landing, tNow); }
      if (pad) {
        const beat = Math.floor(beatsNow);
        if ((drive.phase > 0 || jump.phase > 0) && beat !== rumbleWas.beat) padL.rumble.kick(KICKS.warpPulse, tNow);
        rumbleWas.beat = beat;
      }
      // The enemy pilots: who has picked her out, who is hurt, who is going (their shouts: game/juice.ts).
      if (p.alive && !me.docked && !me.boarding && !me.landed) juice.scan(world, p, tNow);
    }
    rumbleWas.ship = p; rumbleWas.hp = p.hull + p.shield; rumbleWas.alive = p.alive; rumbleWas.landed = me.landed;
    if (me.warp.menu !== heard.map) { if (me.warp.menu) sfx('mapOpen'); heard.map = me.warp.menu; }
    // A hull below 30% keeps warning.
    heard.alarm -= dtRaw;
    if (flying && p.hull < p.hullMax * 0.3 && heard.alarm <= 0) { sfx('hullAlarm'); heard.alarm = 1.7; }

    /** Pause veil, present, and per-frame bookkeeping (shared by every screen). */
    const finish = (): void => {
      if (commandConfirm) {
        beginUi(ptr);
        drawCommandConfirm(fb, me.ship.def.name, me.hullSale(), promptMode(input.source, touchUi));
        if (!touchUi) drawCursor(fb, ptr);
      }
      if (paused) {
        const W = fb.width, ink = hex(PAL.ink);
        for (let y = 0; y < fb.height; y += 2) for (let x = (y >> 1) & 1; x < W; x += 2) fb.color[y * W + x] = mix(fb.color[y * W + x], ink, 0.6);
      }
      if (now < resumeUntil) drawPrompt(fb, 'RESUMED', undefined, Math.round(fb.height * 0.2));
      sharpTextResolve(fb);
      const fineFrame = sceneRes.active;
      show();
      sharpTextDraw(textCtx, pixelScale);
      lookStats.renderMs = performance.now() - tRender;
      lookStats.sceneMs = sceneRes.sceneMs;
      // The finer scene gives way, for the session, on a machine too slow for it: frames averaging over
      // 14 ms for two seconds (the HUD-sized scene costs about 3/4 of that).
      if (fineFrame && !fineGaveWay) {
        slowAvg += (lookStats.renderMs - slowAvg) * 0.03;
        slowRun = slowAvg > 14 ? slowRun + 1 : 0;
        if (slowRun > 120) { fineGaveWay = true; sizeKey = ''; }
      }
      // The logo zooming away over the first moments of the game.
      if (intro.active) intro.drawOverlay(textCtx, music.pos(), performance.now() / 1000);
      if (pausedMenu) pauseMenu.draw(textCtx, music.pos(), dtRaw, 0.36);
      drawTurn();
      showPointer(pausedMenu && input.source !== 'pad');
      input.endFrame();
      const ms = performance.now() - tFrame;
      msSmooth = msSmooth * 0.95 + ms * 0.05;
      if (dtRaw > 0) fpsSmooth = fpsSmooth * 0.95 + (1 / dtRaw) * 0.05;
    };

    // ---- render --------------------------------------------------------------------------
    // The hit-stop: after a kill of her own the PICTURE holds for a few frames (the canvas keeps the last one). Only the
    // picture: the world, the session and the sound have all been stepped above, and go on.
    if (juice.stop.held(performance.now())) { input.endFrame(); return; }
    const tRender = performance.now();
    fb.beginFrame();
    sharpTextBegin(fb);
    // Aboard a boarded warship: the interior is the whole picture.
    // (In a session the host's world says when a boarder is off the ship: the picture cuts back to space.)
    if (world.multiplayer && wasAboard && !me.boarding) cutFade = 1;
    wasAboard = me.boarding !== null;
    if (me.boarding) {
      // (No cockpit screens on the deck: nothing for a right click or a tap to turn.)
      clearScreens();
      beginUi(ptr);
      me.boarding.draw(fb, stacks, performance.now() / 1000);
      // (The sim's lesson and its announcer over the deck: the hacking panel keeps the screen to itself.)
      if (sim && !me.boarding.busy) drawSimHud(fb, sim, now / 1000, !pausedMenu, touchDeck ? 12 : 0, true, touchDeck ? deckColumn(touch) : 0);
      if (!me.boarding.busy && !pausedMenu) drawChat(fb, world, chat, Math.ceil(fb.height * 0.32) + 12, touchDeck && !prefs.lefty ? deckColumn(touch) : 0);
      // The touch controls on foot (USE lit while there is something to use; with a panel open only MENU, which backs out).
      if (touchDeck && !commandConfirm) drawTouchHud(fb, touch, tf, { now: now / 1000, lit: new Set<TouchButton>(me.boarding.usable ? ['use'] : []), topOnly: me.boarding.busy });
      if (me.boarding.done) {
        world.endBoarding(me);
        cutFade = 1;
      }
      finish();
      return;
    }
    // Razz walking between the port and the ship (pulled out of port meanwhile, the walk just stops).
    if (walk && walk.direction !== 'starter') {
      if (!me.docked) { walk = null; walkThen = null; }
      else if (!pausedMenu) { walk.update(dtRaw); if (walk.done) endWalk(); }
    }
    // Inside a base the scene covers everything: space is not drawn under it.
    if (me.docked && (walk || menu.covers)) {
      clearScreens();
      beginUi(ptr);
      if (walk) walk.draw(fb, stacks);
      else menu.draw(fb, world, me.docked, stacks, dtRaw, story.talking);
      drawComms(fb, world, performance.now() / 1000, dtRaw, false, hideComm);
      if (!journal.open && !pausedMenu) drawChat(fb, world, chat);
      if (journal.open) journal.draw(fb, world, dtRaw);
      // (Under the pause menu the system pointer is the cursor.)
      if (!pausedMenu) drawCursor(fb, ptr);
      finish();
      return;
    }
    // The scene into a finer buffer than the HUD's where the screen allows (render/look.ts).
    sceneRes.begin(fb, cam);
    stackStats.instances = 0;
    stackStats.splats = 0;
    gfx.backdrop.begin(cam);

    const pl0 = p;
    // Only when the eye is really inside: every seat is within half a hull length of the centre.
    const eyeInHull = cam.k > 0 && Math.hypot(cam.eyeX - pl0.x, cam.eyeY - pl0.y) < pl0.half + 2 && Math.abs(cam.eyeZ - pl0.z) < pl0.length * 0.2 + 20;
    instances.length = 0;
    maneuvers.clear();
    for (const st of world.stations) {
      if (st.hidden) continue;
      instances.push(st.inst);
      // A city's buildings round its landing tower.
      for (const b of st.scenery) instances.push(b);
      // Its moving parts, only while the station itself is on screen.
      if (st.parts.length && stacks.visible(st.inst)) for (const p of st.parts) if (p.shown) instances.push(p.inst);
    }
    instances.push(world.gate.inst);
    if (world.gate.ring) instances.push(world.gate.ring);
    for (const r of world.rocks) instances.push(r.inst);
    // The Seam's rim guns, on the hull's top.
    if (world.trench.active) for (const t of world.trench.layout.turrets) if (t.alive) { t.inst.flash = t.flash * 0.6; instances.push(t.inst); }
    for (const s of world.ships) {
      // (A pilot down on a planet is out of sight, whoever they are.)
      if (!s.alive || s.stowed || (s === pl0 && (eyeInHull || me.landed)) || (s.pilot !== null && s.pilot !== me && s.pilot.landed)) continue;
      // Cloaked: a friend's ship is a faint ghost; anyone else's only a heat shimmer, and only close to.
      const veil = world.veiled(s);
      let ghost = 0;
      if (veil === 1) ghost = 0.42;
      else if (veil === 2) {
        const gap = world.hullGap(s, pl0);
        if (!pl0.alive || gap > SPECIALS.veil.shimmer) continue;
        ghost = 0.015 + 0.075 * (1 - Math.max(0, gap) / SPECIALS.veil.shimmer);
      }
      // The sim's practice drone is a hologram.
      if (s === sim?.drone) ghost = 0.55;
      // A lancer circling up under the high cloud is seen through it, faintly.
      if (s.fauna && s.z > 70) ghost = Math.max(ghost, 0.5);
      s.inst.ghost = ghost;
      const fx = veil !== 2 ? maneuverFx(s) : null;
      if (fx && stacks.visible(s.inst)) maneuvers.set(s.inst, [s, fx]);
      instances.push(s.inst);
      for (const m of s.mounts) if (m.inst) { m.inst.ghost = ghost; instances.push(m.inst); }
      for (const m of s.autos) if (m.inst) { m.inst.ghost = ghost; instances.push(m.inst); }
      // The broodmother's gland sacs, each its own model on her back.
      if (s.fauna) for (const c of s.fauna.sacs) if (c.alive) { c.inst.ghost = ghost; instances.push(c.inst); }
    }
    // A blink's afterimages.
    for (const g of world.specials.ghosts) instances.push(g.inst);
    stacks.ghostPhase = Math.floor(performance.now() / 110);
    stacks.time = world.time;
    for (const w of world.wrecks) {
      instances.push(w.inst);
      for (const m of w.mounts) if (m.inst) instances.push(m.inst);
    }
    for (const c of world.pickups) instances.push(c.inst);
    for (const b of world.bolts) if (b.missile) instances.push(b.missile);
    const maxDepth = world.surface ? lerp(12000, 9000, thirdWeight) : lerp(12000, 7000, thirdWeight);
    for (const inst of instances) {
      const zc = (inst.x - cam.tx) * cam.fx + (inst.y - cam.ty) * cam.fy + (inst.z - cam.tz) * cam.fz;
      // (Stations, the gate and great hulls are landmarks: they still show across the spread layout's wider gaps.)
      const size = inst.model.radius * inst.scale;
      if (zc - size > (size >= LANDMARK ? maxDepth * world.layout : maxDepth)) continue;
      // (Asteroids smaller than look.rocks HUD pixels across are left out: specks, not rocks.)
      if (look.rocks > 0 && inst.model.rhythm === 'ore' && 2 * size * cam.zoom / Math.max(1e-3, 1 + cam.k * zc) < look.rocks * (sceneRes.active ? sceneRes.r : 1)) continue;
      if (stacks.visible(inst)) {
        const active = maneuvers.get(inst);
        if (active) stacks.draw(inst, maneuverLight(active[1]));
        else stacks.draw(inst);
      }
    }
    // From the seat: the ship the eye is aboard, drawn from inside (and a gunner's own turret round them).
    const seated = eyeInHull && rig.seat !== null && pl0.alive && !me.landed;
    // (A polygon helm draws its fine bow with the hull, under the cabin window.)
    const fineBow = seated && seat.kind === 'helm' ? cockpitDesign(pl0.race, pl0.cls) : undefined;
    if (seated) seat.drawOwn(stacks, pl0, fineBow?.bowCut ?? null);
    if (fineBow) cockpitMesh.drawBow(fineBow, seat, pl0, stacks, world.shields, world.time);

    // (Pinholes in the hulls filled before anything else is drawn into them: render/look.ts.)
    if (look.fill) fillPass(fb);
    const pl = p;
    let hx = fb.width / 2, hy = fb.height / 2, shipPx = 40;
    if (pl.alive && projectPoint(cam, pl.x, pl.y, pl.z, proj)) { hx = proj.sx; hy = proj.sy; shipPx = pl.length * proj.scale; }
    const terrain = gfx.terrain;
    if (terrain) {
      // On a planet: the ground under everything, and each ship's shadow on it (what reads her height).
      if (terrain instanceof TrenchRenderer) terrain.trench = world.trench;
      terrain.draw(fb, cam, world.time);
      // Where bugs fell: splats drying on the ground.
      for (const q of world.bugs.splats) terrain.splat(fb, cam, q.x, q.y, q.r, world.bugs.fade(q), q.seed);
      for (const s of world.ships) if (s.alive && !s.stowed && !(s.pilot && s.pilot.landed) && world.veiled(s) !== 2) terrain.shadow(fb, cam, s.x, s.y, s.z, Math.max(s.rad, s.length * 0.45));
    } else {
      // (The Spindle in GRAXIS's ring wears its ward until the Bellows is hit.)
      if (gfx.planets.spindle) gfx.planets.spindle.ward = world.spindleWardUp() ? 1 : 0;
      gfx.planets.draw(fb, cam);
      // Keep a clear window in the gas around the player's ship.
      gfx.nebula.draw(fb, cam, lerp(0.62, 0.7, thirdWeight), fpw > 0.5 ? 0 : Math.min(200, Math.max(40, shipPx * 0.7)), hx, hy);
      // (The boost's speed lines: every speck trails back along her course, with more of them while it lasts.)
      dust.draw(fb, cam, juice.boost, p.vx, p.vy);
      if (juice.boost > 0.02) streaks.draw(fb, cam, juice.boost, p.vx, p.vy);
    }
    if (outlines) { if (look.ink) inkPass(fb, cam); else outlinePass(fb, cam); }

    world.particles.draw(fb, cam);
    const dock = me.dockSeq;
    if (dock.st && (dock.phase === 1 || dock.phase === 2)) {
      const point = world.dockPoints(dock.st)[dock.pt];
      if (point) {
        dockPose(stacks, dock.st.inst, point, pl, guidePose, dock.st.parts);
        drawDockLights(fb, cam, guidePose, Math.max(14, pl.rad * 0.8), point.cap);
      }
    }
    for (const b of world.bolts) {
      if (b.missile) continue;
      const l = b.len;
      // (A laser turret's beam pulse swells as it fires and thins as it fades: the beam throbs to the music.)
      const thick = isBeam(b) ? b.thick || b.life > BEAM_LIFE * 0.45 : b.thick;
      drawBeam(fb, cam, b.x, b.y, b.z, b.x - b.vx * l, b.y - b.vy * l, b.z - b.vz * l, b.core, b.glow, thick);
    }
    // A gunner's own shots, out of the barrels in front of them.
    if (seated) seat.drawShots(fb, cam, pl0, stacks);

    // Docking tethers between a berthed capital ship and the station.
    world.dockTethers(me, tethers);
    for (const q of world.pilots) world.boardTube(q, tethers);
    for (let i = 0; i < tethers.length; i += 6)
      drawBeam(fb, cam, tethers[i], tethers[i + 1], tethers[i + 2], tethers[i + 3], tethers[i + 4], tethers[i + 5], hex(0xd8f4ff), hex(0x3a9aff), false);

    if (terrain instanceof TrenchRenderer) {
      // The Spindle has no air: space over the hull, and the ward hung across it.
      gfx.backdrop.drawSky(fb, cam);
      gfx.backdrop.drawStars(fb, cam, performance.now() / 1000);
      terrain.drawSky(fb, cam, world.time);
    } else if (terrain) terrain.drawSky(fb, cam, world.time);
    else {
      gfx.backdrop.drawSky(fb, cam);
      gfx.backdrop.drawStars(fb, cam, performance.now() / 1000);
      // (The open sky dimmed a little, so what is in front of it stands out: render/look.ts.)
      fogPass(fb, look.fog);
      // The star's disc where the sky is still open, then its glare over whatever is in front.
      gfx.sun.drawBody(fb, cam, performance.now() / 1000);
      gfx.sun.drawGlare(fb, cam, performance.now() / 1000);
    }
    for (const [ship, fx] of maneuvers.values()) {
      drawManeuverEcho(stacks, ship, fx);
      drawManeuverFx(fb, cam, ship, fx, stacks);
    }
    // Shields where they are hit: a shell round each hull (from inside her own, in the seat).
    drawShields(fb, cam, stacks, world.shields, world.time,
      (s) => !s.stowed && !(s.pilot !== null && s.pilot.landed) && world.veiled(s) !== 2, eyeInHull ? pl0 : null);
    // The specials' rings, beams, tethers and shells.
    drawSpecialFx(fb, cam, world, performance.now() / 1000);
    // Depth of field: the camera focuses on the ship, more the closer in it is zoomed. Before the arcs and HUD, so those stay sharp;
    // not in the cockpit (the eye is inside the hull: nothing to focus on).
    if ((prefs.dof ?? !touchUi) && fpw < 0.5) {
      const zf = (pl.x - cam.tx) * cam.fx + (pl.y - cam.ty) * cam.fy + (pl.z - cam.tz) * cam.fz;
      const len = pl.alive ? pl.length : 46;
      depthOfField(fb, zf, len * 0.7, dofStrength(rig.closeness) * (1 - fpw * 2));
    }
    // The arcs the pilot's fixed guns can bear on: a dotted line either side of the nose, out where the
    // shots go (the widest bright, a narrower gun's sparser and dimmer).
    const arcs = me.gunArcs;
    let arcN = 0;
    if (arcs.length && pl.alive && !me.berthed && fpw < 0.5 && aimOn) {
      arcs.forEach((arc, k) => {
        const c = hex(k > 0 ? 0x2c4a5e : me.aimInArc ? 0x3a6a8a : 0xff7a3a);
        for (const side of [-1, 1]) {
          const a = pl.heading + side * arc;
          for (let r = pl.half + 26; r <= pl.half + (k > 0 ? 110 : 150); r += (k > 0 ? 14 : 9) / Math.max(0.1, look.arcs))
            if (projectPoint(cam, pl.x + Math.sin(a) * r, pl.y + Math.cos(a) * r, pl.z, proj)) {
              const x = Math.round(proj.sx), y = Math.round(proj.sy);
              if (x >= 0 && y >= 0 && x < fb.width && y < fb.height) fb.color[y * fb.width + x] = c;
            }
        }
      });
    }
    // A gunner's battery: each mount's arc as two dotted lines from the turret and a dotted sweep between them
    // (orange while the cursor is outside it), and along the barrel a line that grows as the gun reloads.
    const seatB = me.crewOf ? seatOf(me) : B_HELM;
    if (me.crewOf && seatB !== B_HELM && pl.alive && fpw < 0.5) {
      const dot = (x: number, y: number, c: number): void => {
        if (!projectPoint(cam, x, y, pl.z, proj)) return;
        const sx = Math.round(proj.sx), sy = Math.round(proj.sy);
        if (look.arcs < 1 && Math.floor(++arcN * look.arcs) === Math.floor((arcN - 1) * look.arcs)) return;
        if (sx >= 0 && sy >= 0 && sx < fb.width && sy < fb.height) fb.color[sy * fb.width + sx] = c;
      };
      for (const m of pl.mounts) {
        if (m.weapon < 0 || !m.inst || gunnerOf(pl, m) !== me) continue;
        const half = Math.min(m.hp.half, arcOf(m.weapon));
        const ox = m.inst.x, oy = m.inst.y, mid = pl.heading + m.hp.arc;
        const off = aimValid ? Math.atan2(aimX - ox, aimY - oy) - mid : 0;
        const inArc = !aimValid || Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= half + 0.02;
        const c = hex(inArc ? 0x3a6a8a : 0xff7a3a), r0 = 16, r1 = 140 + pl.length * 0.12;
        for (const side of [-1, 1]) {
          const a = mid + side * half;
          for (let r = r0; r <= r1; r += 9) dot(ox + Math.sin(a) * r, oy + Math.cos(a) * r, c);
        }
        for (let a = -half; a <= half; a += 0.09) dot(ox + Math.sin(mid + a) * r1, oy + Math.cos(mid + a) * r1, hex(0x2c4a5e));
        const ready = Math.max(0, Math.min(1, 1 - m.cd / mountReload(m))), b = pl.heading + m.yaw;
        for (let r = r0; r <= r0 + (r1 - r0 - 12) * ready; r += 4) dot(ox + Math.sin(b) * r, oy + Math.cos(b) * r, hex(ready >= 1 ? 0xeef2f6 : 0x8a94a8));
      }
    }
    // The helm of a warship: where each battery she works can bear, as a dotted wedge out from the hull,
    // lit where the cursor is inside it (those guns answer the trigger) and dim where it is not. A battery
    // a friend is working is theirs to show.
    if (!me.crewOf && pl.mounts.length && !me.gunArcs.length && pl.alive && !me.berthed && fpw < 0.5 && aimOn) {
      const dot = (x: number, y: number, c: number): void => {
        if (!projectPoint(cam, x, y, pl.z, proj)) return;
        const sx = Math.round(proj.sx), sy = Math.round(proj.sy);
        if (look.arcs < 1 && Math.floor(++arcN * look.arcs) === Math.floor((arcN - 1) * look.arcs)) return;
        if (sx >= 0 && sy >= 0 && sx < fb.width && sy < fb.height) fb.color[sy * fb.width + sx] = c;
      };
      // Each battery's guns, gathered round the mean of their bearings: the widest reach either side.
      const bats = new Map<number, { s: number; c: number; arcs: [number, number][] }>();
      for (const m of pl.mounts) {
        if (m.weapon < 0 || m.weapon === W_FLAK || m.weapon === W_MISSILE || gunnerOf(pl, m)) continue;
        const b = mountBattery(m), half = Math.min(m.hp.half, arcOf(m.weapon));
        const g = bats.get(b) ?? { s: 0, c: 0, arcs: [] };
        g.s += Math.sin(m.hp.arc); g.c += Math.cos(m.hp.arc); g.arcs.push([m.hp.arc, half]);
        bats.set(b, g);
      }
      const r0 = pl.half + 14, r1 = pl.half + 130 + pl.length * 0.1;
      for (const g of bats.values()) {
        const mid = Math.atan2(g.s, g.c);
        let lo = 0, hi = 0;
        for (const [arc, half] of g.arcs) {
          const d = Math.atan2(Math.sin(arc - mid), Math.cos(arc - mid));
          lo = Math.min(lo, d - half); hi = Math.max(hi, d + half);
        }
        lo = Math.max(lo, -Math.PI); hi = Math.min(hi, Math.PI);
        const off = aimValid ? Math.atan2(aimX - pl.x, aimY - pl.y) - pl.heading - mid : NaN;
        const rel = Math.atan2(Math.sin(off), Math.cos(off));
        const c = hex(rel >= lo - 0.02 && rel <= hi + 0.02 ? 0x4a86aa : 0x2c4a5e);
        const a0 = pl.heading + mid;
        for (const a of hi - lo < 2 * Math.PI - 0.01 ? [a0 + lo, a0 + hi] : [])
          for (let r = r0; r <= r1; r += 9) dot(pl.x + Math.sin(a) * r, pl.y + Math.cos(a) * r, c);
        for (let a = lo; a <= hi; a += 9 / r1) dot(pl.x + Math.sin(a0 + a) * r1, pl.y + Math.cos(a0 + a) * r1, c);
      }
    }
    // The sector's edge: a grid on the barrier near the pilot, rippling where she hits it.
    if (pl.alive && !me.berthed && !me.docked) {
      const top = Math.min(1, Math.max(0, (params.pitch - 0.7) / 0.6));
      drawBarrier(fb, cam, world.span, pl.x, pl.y, world.time, me.edgeHit, top);
    }
    const t = performance.now() / 1000;
    // Gate jumps and the in-sector warp drive share one effect.
    const gateDrive = jump.phase > 0;
    const phase = gateDrive ? jump.phase : drive.phase - 1;
    if (phase > 0 && driveSeat) {
      const elapsed = gateDrive ? jump.t : drive.t;
      const duration = gateDrive ? [0, 2.2, 0.55, 1.1][phase] : drive.dur;
      const beat = transportBeat === null ? world.driveBeat : music.heardBeat(world.driveBeat, ahead);
      const fraction = beat - Math.floor(beat);
      const sinceBar = beat - Math.floor(beat / 4) * 4;
      const pulse = (age: number) => Math.max(0, 1 - age * 2.5) ** 2;
      // The gate opens on a bar. Warp crosses its bar at the destination instead.
      const blackout = (gateDrive ? phase === 2 : phase === 3)
        ? pulse(Math.max(0, sinceBar - 0.25)) : 0;
      const last = phase === 3 && (duration - elapsed) * BPM / 60 + fraction <= 1 ? pulse(fraction) : 0;
      const first = rig.weight[VIEW_FIRST];
      // Her course on screen: from above the stars stream along it, from behind they open out of the point ahead.
      const hd = pl.heading, fwdX = Math.sin(hd), fwdY = Math.cos(hd);
      const fromAbove = thirdWeight + first < 0.5;
      let ux = 0, uy = -1, vx = hx, vy = hy;
      if (projectPoint(cam, pl.x + fwdX * 300, pl.y + fwdY * 300, pl.z, proj)) {
        const l = Math.hypot(proj.sx - hx, proj.sy - hy) || 1;
        ux = (proj.sx - hx) / l;
        uy = (proj.sy - hy) / l;
      }
      if (!fromAbove && projectPoint(cam, pl.x + fwdX * 30000, pl.y + fwdY * 30000, pl.z, proj)) {
        vx = Math.max(0, Math.min(fb.width, proj.sx));
        vy = Math.max(0, Math.min(fb.height, proj.sy));
      }
      // From a turret the ship's course can be outside the window. Stream along the
      // seat's sightline there, and ease the vanishing point into the canopy on entry.
      vx += (cam.cx - vx) * first;
      vy += (cam.cy - vy) * first;
      const foreground = seated ? new Set([pl.inst.id, ...pl.mounts.flatMap((m) => m.inst ? [m.inst.id] : [])]) : undefined;
      drawWarp(fb, phase, elapsed / Math.max(0.01, duration), vx, vy, t, ux, uy, !fromAbove, gateDrive, { beat, first, blackout, last, foreground });
    }

    // Landing and lift-off: the view is lost in the planet's air (or its dust).
    const landFade = me.landFade;
    if (landFade > 0) {
      const pd = me.dockSeq.st?.planet ?? me.docked?.planet;
      const air = hex(pd && pd.atmo >= 0 ? pd.atmo : 0x8a8478);
      const W = fb.width;
      for (let y = 0; y < fb.height; y++)
        for (let x = 0; x < W; x++) {
          // Dithered, thickening from the edges inward.
          const i = y * W + x;
          const edge = Math.hypot((x - hx) / W, (y - hy) / W) * 0.9;
          if (landFade * (1.2 + edge) > BAYER4[((y & 3) << 2) | (x & 3)] + 0.03) fb.color[i] = air;
        }
    }

    // Into a planet's air and out of it: the view whites out to the haze as the party dives (or climbs),
    // and the new place comes up out of it.
    const dq0 = world.descent;
    if (world.surface) lastSurface = world.sectorIndex;
    if (dq0.phase !== 0) drawDescentHaze(fb, dq0, surfaceDefOf(dq0.phase > 0 ? dq0.dest : lastSurface));

    // Just launched from a station: the view dissolves in from black.
    if (cutFade > 0) {
      const W = fb.width, ink = hex(PAL.ink);
      for (let y = 0; y < fb.height; y++)
        for (let x = 0; x < W; x++) if (BAYER4[((y & 3) << 2) | (x & 3)] < cutFade) fb.color[y * W + x] = ink;
      cutFade = Math.max(0, cutFade - dtRaw * 2.4);
    }

    sceneRes.end(fb, cam);
    // ---- HUD -----------------------------------------------------------------------------
    let lockX = 0, lockY = 0, locked = false;
    const lockShip = me.lockOn;
    if (lockShip && lockShip.alive && projectPoint(cam, lockShip.x, lockShip.y, lockShip.z, proj)) {
      lockX = proj.sx; lockY = proj.sy; locked = true;
    }
    // (In a cockpit the speaker's face is on its COM screen: the panel is the words alone, between the screens.)
    const commsCockpit = dash.rects[6] > 0;
    // (An enemy pilot's shout sits where the story's words do, and never while they are up: Shouts.get.)
    const shoutNow = me.docked ? null : juice.shouts.get(performance.now(), storyBusy(world));
    // (A friendly ship's hail over a stray shot takes that place before a shout, never before the story: drawStrayHail.)
    const strayUp = !me.docked && me.strayHail !== null && !storyBusy(world) && !world.jump.menu && !me.warp.menu;
    const comms = strayUp ? strayRect(fb, world, me, commsCockpit) : commsRect(fb, world, commsCockpit, shoutNow, 0, hideComm);
    /** By touch the context button does the prompt: its line names the action without the key. */
    // (By touch the context button says it; by pad the prompt's button is drawn: ui/prompts.ts.)
    const say = (line: string): string => (touchLive ? line.replace(/^ENTER - /, '') : keys(line, 'flight'));
    // What Enter does at a port or over a planet (the prompt line and the touch button's word).
    const land = landPrompt(me, world.host);
    // One prompt line sits just above the comms panel (or the bottom HUD); the feed stacks above it.
    const promptY = comms ? comms.y - 9 : fb.height - 62;
    const flightPanels = !me.docked && !pausedMenu && !journal.open && !jump.menu && !warp.menu && (!showHelp || chat !== null);
    const showChat = flightPanels && chatVisible(world, chat);
    const mm = MINI / world.span;
    const frustum: number[] = [];
    for (const [sx, sy] of [[0, 0], [fb.width, 0], [fb.width, fb.height], [0, fb.height]]) {
      cam.rayAt(sx, sy, ray);
      let tr = Math.abs(ray.dz) > 1e-9 ? -ray.oz / ray.dz : maxDepth;
      if (!(tr > (cam.k > 0 ? (cam.nearW - 1) / cam.k : -1e9)) || tr > 900) tr = 900;
      frustum.push((ray.ox + ray.dx * tr) * mm, MINI - (ray.oy + ray.dy * tr) * mm);
    }
    const blips: { x: number; y: number; color: number }[] = [];
    for (const r of world.rocks) if (r.size === 2) blips.push({ x: r.x * mm, y: MINI - r.y * mm, color: blipColor.rock });
    for (const st of world.stations) {
      const c = st.lawful ? hex(RACES[st.def.race].color) : blipColor.pirate;
      for (const [ox, oy] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) blips.push({ x: st.x * mm + ox, y: MINI - st.y * mm + oy, color: c });
    }
    // The gate: a small pulsing ring.
    const gx = Math.floor(world.gate.x * mm), gy = Math.floor(MINI - world.gate.y * mm);
    const gc = Math.floor(t * 2) % 2 ? blipColor.gate : blipColor.gateDim;
    // (A planet's surface has no gate.)
    if (!world.surface) for (const [ox, oy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) blips.push({ x: gx + ox, y: gy + oy, color: gc });
    for (const s of world.ships) {
      if (s === p || !s.alive || s.stowed || world.veiled(s) === 2) continue;
      const c = s.pilot ? hex(s.pilot.color) : s.role === ROLE_MERCHANT ? blipColor.merchant : s.role === ROLE_PATROL ? blipColor.patrol : blipColor.pirate;
      blips.push({ x: s.x * mm, y: MINI - s.y * mm, color: c });
    }
    for (const c of world.pickups) blips.push({ x: c.x * mm, y: MINI - c.y * mm, color: blipColor.loot });
    for (const w of world.wrecks) if (world.wreckKnown(w)) blips.push({ x: w.x * mm, y: MINI - w.y * mm, color: blipColor.wreck });
    // The tracked job: a blinking cyan mark.
    const jobAt = me.tracked ? jobPos(world, me, me.tracked) : null;
    if (jobAt && Math.floor(performance.now() / 300) % 2 === 1)
      for (const [ox, oy] of [[0, -1], [-1, 0], [0, 0], [1, 0], [0, 1]]) blips.push({ x: Math.floor(jobAt.x * mm) + ox, y: Math.floor(MINI - jobAt.y * mm) + oy, color: blipColor.job });
    const obj = world.objectivePos();
    if (obj && Math.floor(performance.now() / 300) % 2 === 0) blips.push({ x: obj.x * mm - 0.5, y: MINI - obj.y * mm - 0.5, color: blipColor.objective });

    // Who is at which battery: the gunner's own (with each of their mounts' reload), and the owner's crew.
    // A battery nobody works is the helm's (point defence: on automatic).
    let crewPanel: HudState['crew'] = null;
    if (p.crew.length && p.pilot) {
      const lines: NonNullable<HudState['crew']>['lines'] = [{ text: `HELM  ${p.pilot.name}`, color: hex(p.pilot.color) }];
      for (const b of gunBatteries(p)) {
        const q = p.crew.find((c) => c.battery === b);
        lines.push({ text: `${BATTERY_SHORT[b].padEnd(4)}  ${q ? q.name : '-'}`, color: q ? hex(q.color) : hex(0x6b7288) });
        if (q === me) for (const m of p.mounts) if (m.weapon >= 0 && gunnerOf(p, m) === me)
          lines.push({ text: `  ${WEAPONS[m.weapon].name}`, color: hex(0xeef2f6), bar: Math.max(0, Math.min(1, 1 - m.cd / mountReload(m))) });
      }
      // The gunner moves to another battery with the flight keys (or the stick).
      if (me.crewOf) lines.push({ text: touchLive ? 'STICK - CHANGE BATTERY' : input.source === 'pad' ? 'LEFT STICK - CHANGE BATTERY' : 'A / D / S - CHANGE BATTERY', color: hex(0x6b7288) });
      crewPanel = { title: me.crewOf ? `GUNNER - ${BATTERY_NAMES[seatB]}` : 'YOUR CREW', lines };
    }
    // What she is armed with: a light hull's nose guns and missiles, a warship's batteries (one a friend
    // works in their colour). A gunner has the crew panel instead.
    let weaponsList: HudState['weapons'] = null;
    if (!me.crewOf && p.alive) {
      const SHORT = ['LASER', 'CANNON', 'FLAK', 'PLASMA', 'RAIL', 'MISSILE'];
      const counted = (ws: string[]): string => {
        const n = new Map<string, number>();
        for (const w of ws) n.set(w, (n.get(w) ?? 0) + 1);
        return [...n].map(([w, k]) => (k > 1 ? `${k} ${w}` : w)).join(' ');
      };
      const plain = hex(0xb8c0d8), lockC = hex(0xff6a5a);
      weaponsList = [];
      if (p.mounts.length) {
        for (const b of [B_HELM, B_PORT, B_STARBOARD, B_PD]) {
          const ms = p.mounts.filter((m) => m.weapon >= 0 && mountBattery(m) === b);
          if (!ms.length) continue;
          const friend = ms.map((m) => gunnerOf(p, m)).find((g) => g) ?? null;
          const locked = !friend && me.lock !== null && ms.some((m) => m.weapon === W_MISSILE);
          weaponsList.push({ text: `${BATTERY_SHORT[b].padEnd(4)} ${counted(ms.map((m) => SHORT[m.weapon]))}${locked ? '  LOCK' : ''}`, color: friend ? hex(friend.color) : locked ? lockC : plain });
        }
      } else {
        const guns = p.fixed.filter((f): f is Fit => f !== null).map((f) => `${SHORT[f.weapon]} ${TIER_NAMES[f.tier]}`);
        if (guns.length) weaponsList.push({ text: counted(guns), color: plain });
        if (p.def.missiles > 0) weaponsList.push({ text: `${p.def.missiles > 1 ? `${p.def.missiles} ` : ''}MISSILES${me.lock ? '  LOCK' : ''}`, color: me.lock ? lockC : plain });
      }
      // The fighter wing's launch bay (carriers and dreadnoughts): how many are out, or how long until it is ready.
      if (wingSize(p.cls)) {
        const out = world.ships.reduce((n, o) => n + (o.wing && o.alive && o.mother === p ? 1 : 0), 0);
        weaponsList.push(p.down.includes('weapons') ? { text: 'WING  BAY DOWN', color: lockC }
          : out ? { text: `WING  ${out} OUT${p.wingCd > 0 ? `  ${Math.ceil(p.wingCd)}S` : ''}`, color: hex(0x6ff3ff) }
          : p.wingCd > 0 ? { text: `WING  ${Math.ceil(p.wingCd)}S`, color: plain } : { text: keys(`WING  READY (L)`, 'flight'), color: hex(0x8fe08a) });
      }
      // The auto turrets fire by themselves: a line to say they are fitted (greyed while they hold fire, by the same rule the turrets use).
      if (p.autos.length) {
        const held = world.autosHeld(p);
        weaponsList.push({ text: `AUTO ${TIER_NAMES[p.upgrades[U_TURRETS]]}`, color: held ? hex(0x6b7288) : hex(0x7fe6d0) });
      }
    }
    // The ship's special: charging, in use, recharging, or ready (READY flashes in on the beat after it comes back).
    const spS = me.ship, spDef = spS.special;
    if (spSeen !== spS) { spSeen = spS; spWas = spS.spCd; spFlash = Infinity; }
    if (spWas > 0 && spS.spCd <= 0) spFlash = Math.ceil(beatsNow);
    spWas = spS.spCd;
    if (beatsNow > spFlash + 1 || beatsNow < spFlash - 2) spFlash = Infinity;
    const spSpan = spDef.dur > 0 ? spDef.dur : spDef.key === 'lunge' ? SPECIALS.lunge.buff : spDef.key === 'aegis' ? SPECIALS.aegis.bleed : 1;
    const special: HudState['special'] = me.crewOf ? null : {
      name: spDef.name, color: hex(RACES[spS.race].color),
      state: spS.spCharge >= 0 ? 'charge' : spS.spT > 0 ? 'active' : spS.spCd > 0 || beatsNow < spFlash && spFlash !== Infinity ? 'recharge' : 'ready',
      frac: spS.spCharge >= 0 ? spS.spCharge / SPECIALS.driver.charge : spS.spT > 0 ? Math.min(1, spS.spT / spSpan) : spS.spCd > 0 ? 1 - spS.spCd / spDef.cd : 1,
      flash: beatsNow >= spFlash ? Math.max(0, 1 - (beatsNow - spFlash) / 0.8) : 0,
    };
    const hud: HudState = {
      special,
      viewIndex: rig.mode,
      viewNames: VIEW_NAMES,
      transition: rig.progress,
      hull: Math.max(0, p.hull), hullMax: p.hullMax,
      shield: p.shield, shieldMax: p.shieldMax,
      fuel: me.fuel, fuelMax: me.fuelMax,
      boost: p.boost, boostMax: p.boostMax, topSpeed: topSpeed(p.def),
      boostFlash: Math.max(0, 1 - (world.time - me.boostPulse) / 0.14) * 0.8,
      credits: me.credits, kills: me.kills, wave: world.wave,
      speed: p.speed,
      shipLabel: p.label,
      hold: `${me.cargoUsed()}/${me.ship.def.cargo}`,
      crew: chat !== null && fb.height < 220 ? null : crewPanel,
      // (Not on a short screen with the chat open, nor by touch, where the controls need the space.)
      weapons: (chat !== null && fb.height < 220) || touchUi ? null : weaponsList,
      messages: me.messages,
      docked: false,
      jammed: me.jammed && p.alive,
      cockpit: fpw > 0.9 && p.alive && !me.docked,
      armPlate: fpw > 0.9 && p.alive && !me.docked && !me.crewOf && p.cls === 0 && !hasCockpitMesh(p.race, p.cls),
      sector: world.sector.name,
      threat: world.sector.def.threat,
      dead: !p.alive, respawnIn: me.deadTimer,
      showHelp: showHelp && chat === null,
      time: t,
      killFlash: juice.flash,
      mouseX: me.docked || jump.menu || warp.menu || world.storyPicking(me) || journal.open || !aimOn ? -100 : aimSx,
      mouseY: me.docked || jump.menu || warp.menu || world.storyPicking(me) || journal.open || !aimOn ? -100 : aimSy,
      locked, lockX, lockY, lockProgress: me.lock === lockShip ? me.lockT : Math.min(0.99, me.lockT),
      feedBottom: promptY - 8,
      feedInGap: showChat,
      multiplayer: world.multiplayer,
      minimap: { img: gfx.minimap, size: MINI, px: p.x * mm, py: MINI - p.y * mm, heading: p.heading, blips, frustum },
      trench: world.trench.active ? { bars: world.trench.barsLeft, count: world.trench.count, shut: world.trench.shutFlash > 0, won: world.trench.phase === TR_WON, lost: world.trench.phase === TR_LOST } : null,
      debug: debug && chat === null
        ? [
            `FPS ${fpsSmooth.toFixed(0)}  CPU ${msSmooth.toFixed(1)}MS  ${fb.width}X${fb.height} X${pixelScale}`,
            `STACKS ${stackStats.instances}  SPLATS ${stackStats.splats}  PLANET PX ${gfx.planets.stats}`,
            `SHIPS ${world.ships.length}  PARTICLES ${world.particles.count}  ROCKS ${world.rocks.length}  BOOT ${bootMs.toFixed(0)}MS`,
            `YAW ${(params.yaw * 57.3).toFixed(0)} PITCH ${(params.pitch * 57.3).toFixed(0)} FOV ${(params.fov * 57.3).toFixed(0)} ZOOM ${params.zoom.toFixed(2)}`,
            `SECTOR ${world.sectorIndex} ${world.sector.name}  JUMP ${jump.phase} ${jump.t.toFixed(2)}  WARP ${warp.phase} ${warp.t.toFixed(2)}`,
            ...(hostS ? [`HOSTING ${hostS.code} (${netKind.toUpperCase()})  ${hostS.guestCount} GUESTS`]
              : guestS ? [`GUEST (${netKind.toUpperCase()})  RTT ${guestS.clock.rtt.toFixed(1)}MS  CLOCK ${guestS.clock.offset.toFixed(1)}MS  CORRECTION ${guestS.lastError.toFixed(2)}`] : []),
          ]
        : null,
    };
    if (!me.docked) drawShipBars(fb, cam, world);
    // The interior goes over the view (and the bars of ships behind its frame), under the HUD.
    if (fpw > 0.55 && pl.alive && !me.docked) {
      if (rig.seat && seat.kind === 'turret') {
        // A gunner has no dash: the turret itself is round them. Only the sight goes over the view.
        drawTurretSight(fb, hex(RACES[pl.race].color), aimOn ? (aimSx / fb.width) * 2 - 1 : 0, aimOn ? (aimSy / fb.height) * 2 - 1 : 0, seat.recoil,
          turretSightStatus(seat.mount, transportBeat ?? world.time * (BPM / 60)));
        clearScreens();
      } else {
        cockpitMap = { img: gfx.minimap, size: MINI, px: p.x * mm, py: MINI - p.y * mm, blips };
        // Put the shield ripple behind the cockpit frame.
        drawGlassRipple(fb, cam, stacks, world.shields, pl, world.time);
        const view = cockpitView(t, dt, beatsNow, hud.special, hideComm);
        const fade = Math.min(1, (fpw - 0.55) / 0.35);
        const design = cockpitDesign(pl.race, pl.cls);
        if (design) {
          cockpitMesh.killFlash = juice.flash;
          if (rig.seat) cockpitMesh.draw(design, view, seat, pl, stacks, world.shields, world.time, fade);
          else clearScreens();
        } else drawCockpit(fb, view, fade);
      }
    } else clearScreens();
    // Shields down: the borders glow red, throbbing every other beat.
    const shieldsDown = pl.alive && !me.docked && !me.boarding && pl.shieldMax > 0 && pl.shield <= pl.shieldMax * 0.01;
    shieldAlarm += ((shieldsDown ? 1 : 0) - shieldAlarm) * (1 - Math.exp(-dtRaw * (shieldsDown ? 5 : 2.5)));
    if (shieldAlarm > 0.005) {
      drawShieldAlarm(fb, shieldAlarm * (prefs.worldPulse === false ? 0.72 : 0.72 + 0.28 * Math.exp(-3 * (((beatsNow % 2) + 2) % 2))));
    }
    if (sim) drawSimView(fb, sim, cam, t);
    drawHud(fb, hud);
    drawTarget(fb, world);
    beginUi(ptr);
    if (!me.docked) {
      if (!world.combatTest) drawObjective(fb, world, cam, t);
      if (world.multiplayer && flightPanels) drawTeammates(fb, world, cam);
      drawComms(fb, world, t, dtRaw, dash.rects[6] > 0, hideComm);
      if (strayUp) drawStrayHail(fb, world, me, dtRaw, dash.rects[6] > 0);
      else if (shoutNow) drawShout(fb, world, shoutNow, performance.now(), dtRaw, dash.rects[6] > 0);
      if (sim) drawSimHud(fb, sim, t, !pausedMenu, touchLive ? 12 : 0);
      drawJumpMenu(fb, world);
      if (warp.menu) map.draw(fb, world, t);
      drawJumpCharge(fb, world, t);
      drawWarpStatus(fb, world, t);
      drawSectorTitle(fb, world.sectorIndex, titleLeft, story.talking);
      if (p.alive && !world.story.talking && !jump.menu && !warp.menu && jump.phase === 0 && warp.phase === 0) {
        if (me.gatePrompt) {
          const links = world.gate.links;
          // The host takes the party through; a guest waits in the ring.
          drawPrompt(fb, say(me !== world.host ? `${world.host.name} TAKES THE PARTY THROUGH` : links.length > 1 ? 'ENTER - OPEN JUMP ROUTES' : `ENTER - JUMP TO ${SECTORS[links[0]].name}`), hex(0xc890ff), promptY);
        } else if (me.gateTooFast) drawPrompt(fb, 'SLOW DOWN TO JUMP', hex(0xc890ff), promptY);
        else if (me.crewPrompt && me.crewPrompt.pilot) drawPrompt(fb, say(`ENTER - JOIN ${me.crewPrompt.pilot.name}'S CREW`), hex(0x6ff3ff), promptY);
        else if (me.commandPrompt) drawPrompt(fb, say(`ENTER - TAKE COMMAND  (YOUR ${me.ship.def.name} SELLS FOR ${me.hullSale()} CR)`), hex(0xffd166), promptY);
        else if (me.boardPrompt) drawPrompt(fb, say(me.boardPrompt.derelict ? `ENTER - BOARD THE ${me.boardPrompt.label}` : `ENTER - BOARD ${me.boardPrompt.label}`), hex(0xff9a4a), promptY);
        else if (me.hivePrompt) drawPrompt(fb, say('ENTER - LAND AT THE HIVE'), hex(0xc8ff6a), promptY);
        // Near the Ashgrave: what boarding her still needs (shields down, close, slow).
        else if (world.boardHint(me)) drawPrompt(fb, world.boardHint(me)!, hex(0xff9a4a), promptY);
        else if (me.scanning > 0) drawPrompt(fb, `SCANNING ${Math.round(me.scanning * 100)}% - HOLD STILL`, hex(0x6ff3ff), promptY);
        // Dock at a station, land at a city or (from orbit) on a port planet, or over a planet with a surface go down (ui/landPrompt.ts).
        // (A city down on a planet that refuses her says so ahead of the climb line: nothing else would say why she cannot land.)
        else if (land && (!land.hint || (world.surface && me.dockRefused))) drawPrompt(fb, say(land.line), land.color, promptY);
        else if (world.surface && world.descent.phase === 0) drawPrompt(fb, say(me !== world.host ? `${world.host.name} TAKES THE PARTY UP` : me.climbPrompt ? 'ENTER - CLIMB TO ORBIT' : 'HOSTILES CLOSE - NO CLIMB'), hex(0x4a8aa0), promptY);
        else {
          // Escorting, with her in convoy range and the drive free: her drive will carry the pair of you (docs/convoy.md).
          const ct = world.convoyShip(me) && !world.massLocked(me) ? world.warpTargets(me)[0] : null;
          if (ct && ct.label.startsWith('CONVOY') && !world.warpBlock(me, ct)) drawPrompt(fb, touchLive ? `MAP - ${ct.label}` : keys(`M - ${ct.label}`, 'flight'), hex(0x8fe08a), promptY);
          // Over a planet with a surface, too fast to go down: told to slow (as at the gate).
          else if (land) drawPrompt(fb, land.line, land.color, promptY);
        }
      }
      // A gunner can always go back to their own ship.
      if (me.crewOf && p.alive && !world.story.talking && !jump.menu && !warp.menu && jump.phase === 0) drawPrompt(fb, say(`ENTER - LAUNCH YOUR ${me.ship.def.name}`), hex(0x4a8aa0), promptY);
      const bq = me.boardSeq;
      if (bq.phase !== 0 && p.alive) drawPrompt(fb, `AUTOPILOT - ${bq.phase === 1 ? 'COMING ALONGSIDE' : bq.phase === 2 ? 'CUTTING IN' : 'CASTING OFF'}`, hex(0xff9a4a), promptY);
      // The docking autopilot says what it is doing.
      const dq = me.dockSeq;
      if (dq.phase !== 0 && p.alive) {
        const onPlanet = dq.mode === 'planet';
        const what = dq.phase === 1 ? (onPlanet ? 'LANDING APPROACH' : dq.mode === 'berth' ? 'COMING ALONGSIDE' : 'DOCKING APPROACH')
          : dq.phase === 2 ? (onPlanet ? 'ENTERING ATMOSPHERE' : dq.mode === 'berth' ? 'MOORING' : 'TOUCHING DOWN')
          : dq.phase === 3 ? (onPlanet ? 'TOUCHDOWN' : 'CLAMPS ENGAGED')
          : dq.phase === -1 ? (onPlanet ? 'LIFTING OFF' : dq.mode === 'berth' ? 'CASTING OFF' : 'LIFTING OFF') : 'DEPARTING';
        drawPrompt(fb, `AUTOPILOT - ${what}`, undefined, promptY);
      }
      if (showChat) {
        // A gunner can have several reload bars below the view tabs.
        const crewTop = hud.debug ? 34 + hud.debug.length * 7 : 32;
        const belowCrew = hud.crew ? crewTop + 8 + hud.crew.lines.length * 7 : crewTop;
        drawChat(fb, world, chat, Math.max(40, belowCrew));
      }
    } else {
      menu.draw(fb, world, me.docked, stacks, dtRaw, story.talking);
      drawComms(fb, world, t, dtRaw, false, hideComm);
      if (!journal.open && !pausedMenu) drawChat(fb, world, chat);
    }
    if (journal.open) journal.draw(fb, world, dtRaw);
    // The help, over everything in flight (its tabs take clicks: the pointer shows).
    const helpUp = showHelp && chat === null && !pausedMenu;
    if (helpUp) drawHelp(fb, helpPage, !world.multiplayer);
    if ((me.docked || jump.menu || warp.menu || world.storyPicking(me) || journal.open || helpUp) && !pausedMenu) drawCursor(fb, ptr);
    // The touch controls' context button: the prompt's action (what Enter would do), under the prompt line.
    contextLabel = '';
    if (!me.docked && p.alive && !jump.menu && !warp.menu && jump.phase === 0 && warp.phase === 0) {
      if (story.talking) contextLabel = 'NEXT';
      else if (me.gatePrompt) contextLabel = me === world.host ? (world.gate.links.length > 1 ? 'JUMP ROUTES' : 'JUMP') : '';
      else if (me.crewOf) contextLabel = 'LAUNCH';
      else if (me.crewPrompt && me.crewPrompt.pilot) contextLabel = 'JOIN CREW';
      else if (me.commandPrompt) contextLabel = 'TAKE COMMAND';
      else if (me.boardPrompt) contextLabel = 'BOARD';
      else if (me.hivePrompt) contextLabel = 'LAND';
      else if (land && !land.hint) contextLabel = land.button;
      else if (world.surface && world.descent.phase === 0) contextLabel = me === world.host && me.climbPrompt ? 'CLIMB' : '';
    }
    contextY = comms ? Math.max(30, promptY - 14) : promptY + 10;
    if (touchLive && !commandConfirm) {
      const lit = new Set<TouchButton>();
      if (special?.state === 'ready') lit.add('special');
      if (me.lock && me.lock.alive) lit.add('missile');
      drawTouchHud(fb, touch, tf, { now: now / 1000, lit, topOnly: false });
    }
    finish();
  }

  /** In portrait (by touch): a screen over everything asking for the phone to be turned. */
  function drawTurn(): void {
    // (Every frame ends here: the pad's toasts, keyboard and pointer go over everything.)
    padL.present(textCtx, fb.width, fb.height, pixelScale);
    if (!turnAsk) return;
    const c = textCtx, W = c.canvas.width, H = c.canvas.height;
    const size = Math.round(Math.min(W * 0.075, H * 0.05));
    c.save();
    c.fillStyle = '#0b0d14';
    c.fillRect(0, 0, W, H);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#f2d36b';
    c.font = `italic 900 ${size}px "Arial Black", "Segoe UI Black", Impact, sans-serif`;
    c.fillText('TURN YOUR PHONE', W / 2, H * 0.44);
    c.fillText('SIDEWAYS', W / 2, H * 0.44 + size * 1.3);
    c.fillStyle = 'rgba(200,190,240,0.7)';
    c.font = `bold ${Math.round(size * 0.45)}px Consolas, ui-monospace, monospace`;
    c.fillText('RAZZMATAZZ IS PLAYED IN LANDSCAPE', W / 2, H * 0.44 + size * 2.8);
    c.restore();
  }

  // A session goes on while this tab is hidden. Browsers stop requestAnimationFrame there (and slow
  // timers), so a worker keeps time and the world is stepped from its ticks, with nothing drawn: a
  // host's world keeps running for its guests, and a guest stays in touch with its controls at rest.
  // (Some tabs are starved of frames while still reporting themselves visible: a background tab in
  // an embedded browser gets about one a second. The worker steps those too.)
  function hiddenTick(): void {
    if (import.meta.env.DEV && window.__cap?.locked) return;
    if (!hostS && !guestS) return;
    if (!document.hidden && performance.now() - rafLast < 200) return;
    const now = performance.now();
    let left = Math.min(0.5, Math.max(0, (now - last) / 1000));
    last = now;
    guestS?.before();
    // Still at the title (the lobby): nothing to step.
    if (opening || arcade || (intro.active && intro.stage !== 'leave')) return;
    if (world.debugPaused) { hostS?.after(0); return; }
    while (left > 0.001) {
      const dt = Math.min(left, 1 / 30);
      left -= dt;
      transportBeat = music.beatsAhead(lookAhead(frameAhead));
      world.beginFrame();
      // (Aboard a boarded ship: this machine's boarder stands still.)
      world.local.boarding?.frame(dt, FOOT_REST);
      if (guestS) guestS.control(REST, dt);
      else { hostS?.before(); world.control(world.local, REST); }
      const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
      for (let i = 0; i < steps; i++) world.update(dt / steps);
      hostS?.after(dt);
    }
  }
  try {
    const ticker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33);'], { type: 'text/javascript' })));
    ticker.onmessage = hiddenTick;
  } catch {
    window.setInterval(hiddenTick, 33);
  }
  // Lifecycle events catch reloads, and the timer covers tabs closed without one.
  const keepResume = (): void => {
    if (campaignLive && (!intro.active || intro.stage === 'leave')) saveResume(world);
  };
  window.setInterval(keepResume, 10_000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) keepResume(); });
  window.addEventListener('pagehide', keepResume);

  // Closing the tab closes the session (guests are told) or leaves it.
  // (The host's session and a guest's own pilot are written first: this may be a deploy's reload.)
  window.addEventListener('pagehide', () => { autosaveSession(); keepGuest(); hostS?.close('THE HOST LEFT'); guestS?.leave(); });

  // Frame pacing. A frame that takes 12 ms on a 240 Hz display lands on a different refresh
  // each time (8, 13, 17 ms apart), and uneven steps read as judder however high the average
  // rate. So a frame is drawn on every k-th refresh, with k the smallest the machine reliably
  // makes: an even 60 or 80 frames a second moves more smoothly than an uneven 75.
  let frozen = false;
  let rafLast = 0, vsync = 16.7, vsN = 0, every = 1, costS = 8, calm = 0, frameNo = 0;
  const gaps = new Float32Array(90);
  function loop(now: number): void {
    requestAnimationFrame(loop);
    if (import.meta.env.DEV && window.__cap?.locked) {
      rafLast = now;
      tick(now, 1 / 30);
      frameNo++;
      return;
    }
    // The display's refresh period: the shortest gaps between callbacks lately, averaged
    // (single timestamps wobble by a few tenths of a millisecond).
    gaps[vsN++] = now - rafLast;
    rafLast = now;
    if (vsN >= gaps.length) {
      let min = 1e9, sum = 0, n = 0;
      for (const g of gaps) if (g > 1 && g < min) min = g;
      for (const g of gaps) if (g > 1 && g <= min * 1.3) { sum += g; n++; }
      if (n && min < 50) vsync = sum / n;
      vsN = 0;
    }
    if (frozen) { last = now; return; }
    if (now - last < (every - 0.5) * vsync) return; // not this refresh
    const t0 = performance.now();
    tick(now);
    frameNo++;
    // What a frame costs: quick to notice it rising, slow to believe it has dropped.
    const cost = performance.now() - t0;
    costS += (cost - costS) * (cost > costS ? 0.2 : 0.03);
    const cap = Math.max(1, Math.floor(34 / vsync));
    const want = Math.min(cap, Math.max(1, Math.ceil((costS * 1.12 + 0.8) / vsync)));
    // Slow down at once when frames stop fitting; speed up only after two seconds of clear
    // headroom (a wider margin, so a cost near the line does not flip the pace back and forth).
    if (want > every) { every = want; calm = 0; }
    else if (Math.min(cap, Math.max(1, Math.ceil((costS * 1.25 + 1) / vsync))) < every) { if (++calm > 150) { every--; calm = 0; } }
    else calm = 0;
  }
  // Debug hooks: freeze the live loop / advance n frames synchronously (works while the tab is throttled).
  (window as unknown as Record<string, unknown>).razzFreeze = (f: boolean) => { frozen = f; };
  (window as unknown as Record<string, unknown>).razzStep = (n = 1, dtMs = 16.7) => {
    for (let i = 0; i < n; i++) tick(last + dtMs);
  };
  if (import.meta.env.DEV) attachCapture?.(() => world, rig, canvas, textCanvas, hudCanvas);
  requestAnimationFrame(loop);
  // Play reports (net/pulse.ts): ready now, and what the game is doing at each beat.
  startPulse(() => ({
    scene: opening ? 'opening' : arcade ? 'arcade'
      : intro.active && intro.stage !== 'leave' ? (titleMenu.lobby.role ? 'lobby' : 'title')
      : world.tutorial ? 'sim' : world.local.boarding ? 'aboard' : world.local.docked ? 'docked' : 'space',
    mode: hostS ? 'host' : guestS ? 'guest' : 'single',
    controls: input.source,
    sector: world.sectorIndex,
    pilots: hostS || guestS ? Math.max(1, world.pilots.length) : 1,
    fps: fpsSmooth,
  }), performance.now() / 1000);
}

void boot();
