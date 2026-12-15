// Trailer shot helpers for the dev capture mode (src/dev/capture.ts).
// 1. node tools/trailer/upload.mjs clips/shots   (saves each POSTed frame on 127.0.0.1:5237)
// 2. npm run dev, open http://localhost:5181/?capture=1&scenario=ace-duel at a 1920x1080 viewport
//    (480x270 framebuffer, an exact 4x), press a real key twice to pass the title, then in the page:
//    const S = await import('/tools/trailer/shots.js'); await S.untilFlying(); S.autopilot(); S.startRecord('dog', 300);
// 3. Keep the browser visible (a hidden tab is throttled), then cut with
//    node tools/trailer/assemble.mjs clips/timeline.json clips/trailer.mp4 --sheet
// sheet.sh <prefix> <every> <cols> <rows> makes a contact sheet of a take (run inside the frames folder).

const c = () => window.__cap;
const W = () => window.__cap.world;

/** The pilot's ship flies itself: the AI's steering, guns on the target, boost and missiles on a cycle. */
export function autopilot({ missileEvery = 6, boost = true } = {}) {
  const w = W(), me = w.local, s = me.ship;
  const pick = () => {
    if (s.target && s.target.alive) return;
    let best = null, bd = 1e18;
    for (const o of w.ships) {
      if (!o.alive || o === s || o.race === s.race || o.captured) continue;
      const d = (o.x - s.x) ** 2 + (o.y - s.y) ** 2;
      if (d < bd) { bd = d; best = o; }
    }
    s.target = best;
  };
  if (!w.__ctl) w.__ctl = w.control;
  let t = 0;
  w.control = function (pilot, ctl) {
    if (pilot !== me || !s.alive) return w.__ctl.call(this, pilot, ctl);
    t += 1 / 30;
    pick();
    s.pilot = null;
    try { w.think(s, 1 / 30); } finally { s.pilot = pilot; }
    const tg = s.target;
    let fire = false, ax = 0, ay = 0, ok = false;
    if (tg && tg.alive) {
      const dx = tg.x - s.x, dy = tg.y - s.y, d = Math.hypot(dx, dy);
      const a = Math.atan2(dx, dy) - s.heading;
      fire = d < 1000 && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.5;
      ax = tg.x; ay = tg.y; ok = true;
    }
    const k = t % missileEvery;
    return w.__ctl.call(this, pilot, {
      steer: s.aiSteer, thrust: s.aiThrust, boost: boost && k < 1.4, fire,
      missile: k > 2.5 && k < 2.6, aimX: ax, aimY: ay, aimValid: ok,
    });
  };
}

/** Step until the game is in flight (World.control runs only then). */
export async function untilFlying(max = 600) {
  const w = W();
  window.__flying = false;
  const orig = w.control;
  w.control = function (...a) { window.__flying = true; return orig.apply(this, a); };
  for (let i = 0; i < max && !window.__flying; i++) await c().step(1);
  w.control = orig;
  return window.__flying;
}

export const view =(m) => c().rig.setMode(m); // 0 top, 1 iso, 2 third, 3 first

/** Kill an AI ship the way the game does (capital ships start their overload countdown). */
export function shootDown(victim, killer, overloadT) {
  const w = W();
  w.shotDown(victim, killer ?? w.local.ship, null);
  if (overloadT !== undefined && victim.overloadT >= 0) victim.overloadT = overloadT;
}

export function put(s, x, y, heading = s.heading) {
  s.x = x; s.y = y; s.heading = heading; s.vx = 0; s.vy = 0;
  if (s.inst) { s.inst.x = x; s.inst.y = y; }
}

export function quiet(w) { w.raidTimer = w.trafficTimer = w.distressTimer = 1e9; }

/** Clear everything but the player's ship. */
export function clearField(w) { for (const s of w.ships) if (s !== w.local.ship) s.alive = false; }

/** Fire-and-forget a recording so a tool call never waits on it; window.__rec says how far it got. */
export function startRecord(prefix, frames, onFrame) {
  window.__rec = { prefix, i: 0, frames, done: false, err: null };
  c().record(prefix, frames, async (i) => { window.__rec.i = i; await onFrame?.(i); })
    .then(() => { window.__rec.done = true; }, (e) => { window.__rec.err = String(e); });
  return 'recording ' + prefix;
}

/** Park the player (a god-mode fighter, out of the fight) and pull the camera back. */
export function spectate(x, y, zoom = 0.35, mode = 1) {
  const w = W(), me = w.local, s = me.ship;
  put(s, x, y, 0);
  s.target = null;
  if (!me.debugGod) w.debugToggle(me, 'debugGod');
  if (!w.__ctl) w.__ctl = w.control;
  w.control = function (pilot, ctl) {
    if (pilot !== me) return w.__ctl.call(this, pilot, ctl);
    return w.__ctl.call(this, pilot, { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false });
  };
  // Nobody shoots the camera.
  for (const o of w.ships) if (o.target === s) o.target = null;
  view(mode);
  c().rig.zoomTarget = zoom;
  if ('zoom' in c().rig) c().rig.zoom = zoom;
}

/** Keep each staged ship on its opposite number (the AI may look for the player instead). */
export function holdTargets(st) {
  const live = (l) => l.filter((s) => s.alive && s.overloadT < 0);
  const a = live(st.a), b = live(st.b);
  a.forEach((s, i) => { if (!s.target || !s.target.alive || s.target === W().local.ship) s.target = b[i % Math.max(1, b.length)] ?? null; });
  b.forEach((s, i) => { if (!s.target || !s.target.alive || s.target === W().local.ship) s.target = a[i % Math.max(1, a.length)] ?? null; });
}

export async function stageCapitals({ a, b, titan } = {}) {
  const S = await import('/src/game/scenarios.ts');
  const w = W(), me = w.local;
  quiet(w);
  clearField(w);
  await c().step(2);
  const [cx, cy] = S.openSpace(w);
  const st = S.stageScenario(w, { key: 'x', name: 'x', limit: 999, a, b, titan }, cx, cy, [], false);
  w.debugToggle(me, 'debugGod');
  return { st, cx, cy };
}
