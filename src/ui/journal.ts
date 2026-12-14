/**
 * The journal (J): everything the pilot has on, in one list. The story, the station
 * contracts and the side jobs; under it the selected entry in full: what to do, where
 * it is from here and how far, and buttons to put the HUD's cyan waypoint on it or to
 * give it up. Space stands still while the journal is open.
 */
import type { FrameBuffer } from '../render/framebuffer';
import type { Input } from '../core/input';
import type { World } from '../game/world';
import { sfx } from '../audio/sound';
import { journalEntries } from '../game/quests';
import { hex, PAL } from '../render/color';
import { fillRect, textWidth } from './font';
import { keys, touchPrompts } from './prompts';
import { border, button, region, text, wrap } from './menus';

const INK = hex(PAL.ink), GOLD = hex(PAL.gold), WHITE = hex(PAL.white), CYAN = hex(PAL.cyan), ALERT = hex(PAL.alert);
const DIM = hex(0x6b7288), BODY = hex(0xb8c0d8), SEL = hex(0x2a3150), HOVER = hex(0x222842);

export class Journal {
  open = false;
  private sel = 0;
  private msg = '';
  private msgT = 0;
  /** Giving a job up asks twice. */
  private confirm = false;

  /** Keys and clicks while the journal is open (\`clicked\` is the id of the button under last frame's click). */
  handle(input: Input, world: World, clicked: string | null): void {
    const entries = journalEntries(world, world.local);
    const n = entries.length;
    if (input.pressed('Escape') || input.pressed('KeyJ') || input.pressed('Backspace') || clicked === 'jr:close') {
      sfx('uiBack');
      this.open = false;
      this.confirm = false;
      return;
    }
    const pick = (i: number) => { if (i !== this.sel) sfx('uiMove'); this.sel = i; this.confirm = false; };
    if (input.pressed('KeyW') || input.pressed('ArrowUp')) pick((this.sel + n - 1) % n);
    if (input.pressed('KeyS') || input.pressed('ArrowDown')) pick((this.sel + 1) % n);
    if (clicked && clicked.startsWith('jr:row:')) pick(+clicked.slice(7));
    if (this.sel >= n) this.sel = n - 1;
    const m = entries[this.sel]?.mission ?? null;
    if (!m) {
      // Between chapters: CONTINUE THE STORY has the contact call now (the journal closes so the call is seen); while a
      // side episode runs the same button is LEAVE THE SIDE STORY.
      if (entries[this.sel]?.group === 'STORY' && world.story.interlude && !world.story.offering
        && (input.pressed('Enter') || input.pressed('Space') || input.pressed('KeyC') || clicked === 'jr:story')) {
        if (world.storyContinue(world.local)) { sfx('uiSelect'); this.open = false; this.confirm = false; }
      }
      return;
    }
    if (input.pressed('Enter') || input.pressed('Space') || input.pressed('KeyT') || clicked === 'jr:track') {
      world.port.do('track', [world.local.tracked === m ? 0 : world.missionId(m)]);
      sfx('uiSelect');
      this.confirm = false;
    }
    if (input.pressed('KeyX') || input.pressed('Delete') || clicked === 'jr:drop') {
      if (!this.confirm) { this.confirm = true; sfx('uiSelect'); }
      else {
        world.port.do('abandon', [world.missionId(m)], (r) => { this.msg = r.text; this.msgT = 3; });
        this.confirm = false;
      }
    }
  }

  draw(fb: FrameBuffer, world: World, dt: number): void {
    this.msgT = Math.max(0, this.msgT - dt);
    const W = fb.width, H = fb.height;
    const entries = journalEntries(world, world.local);
    if (this.sel >= entries.length) this.sel = entries.length - 1;
    const pw = Math.min(W - 8, 340), ph = Math.min(H - 20, 230);
    const px = Math.floor((W - pw) / 2), py = Math.floor((H - ph) / 2);
    // Dim whatever is behind (space, or the port scene).
    for (let y = 0; y < H; y++) for (let x = y & 1; x < W; x += 2) fb.color[y * W + x] = INK;
    fillRect(fb, px, py, pw, ph, hex(0x0f111c));
    border(fb, px, py, pw, ph, GOLD);
    region(px, py, pw, ph, 'jr:panel'); // swallow clicks on the panel's empty space
    text(fb, 'JOURNAL', px + 6, py + 5, GOLD);
    const head = `${world.sector.name}  CR ${world.local.credits}`;
    text(fb, head, px + pw - 6 - textWidth(head), py + 5, DIM);
    fillRect(fb, px + 4, py + 13, pw - 8, 1, DIM);

    // The list: one row per entry under its group heading.
    let y = py + 17;
    let group = '';
    entries.forEach((e, i) => {
      if (e.group !== group) {
        group = e.group;
        const count = group === 'CONTRACTS' ? `  ${world.local.contracts.length}/3` : group === 'SIDE JOBS' ? `  ${world.local.sideJobs.length}/3` : '';
        text(fb, group + count, px + 6, y, DIM);
        y += 8;
      }
      const hot = region(px + 4, y - 2, pw - 8, 9, `jr:row:${i}`);
      const sel = i === this.sel;
      if (sel || hot) fillRect(fb, px + 4, y - 2, pw - 8, 9, sel ? SEL : HOVER);
      // The tracked job carries the waypoint's diamond.
      if (e.tracked) for (let k = -2; k <= 2; k++) fillRect(fb, px + 9 + k, y + 2 - (2 - Math.abs(k)), 1, (2 - Math.abs(k)) * 2 + 1, CYAN);
      const right = `${e.status}${e.status && e.reward ? '  ' : ''}${e.reward}`;
      const rw = textWidth(right);
      const room = Math.floor((pw - 26 - (right ? rw + 8 : 0)) / 4);
      const title = e.title.length > room ? `${e.title.slice(0, Math.max(3, room - 2))}..` : e.title;
      text(fb, title, px + 15, y, sel ? WHITE : e.group === 'STORY' ? GOLD : BODY);
      if (right) text(fb, right, px + pw - 8 - rw, y, e.tracked ? CYAN : GOLD);
      y += 9;
    });
    if (entries.length === 1) {
      y += 2;
      for (const l of wrap('NOTHING ELSE ON THE BOOKS. STATIONS POST CONTRACTS, BARKEEPS KNOW OF ODD JOBS, AND WRECKS WAIT OUT IN THE DARK.', pw - 16)) {
        text(fb, l, px + 8, y, DIM);
        y += 7;
      }
    }

    // The selected entry in full.
    y += 2;
    fillRect(fb, px + 4, y, pw - 8, 1, DIM);
    y += 5;
    const e = entries[this.sel];
    const bottom = py + ph - 26;
    for (const para of e.lines) {
      for (const l of wrap(para, pw - 16)) {
        if (y <= bottom - 7) text(fb, l, px + 8, y, BODY);
        y += 7;
      }
      y += 2;
    }
    if (e.where && y <= bottom) text(fb, `WHERE: ${e.where}`.slice(0, Math.floor((pw - 16) / 4)), px + 8, Math.min(y, bottom), e.tracked ? CYAN : WHITE);

    // Buttons.
    const by = py + ph - 13;
    const cl = keys('CLOSE (J)');
    if (e.mission) {
      const bw = button(fb, keys(e.tracked ? 'UNTRACK (T)' : 'TRACK (T)'), px + 6, by, 'jr:track', CYAN);
      button(fb, this.confirm ? 'SURE? PRESS AGAIN' : keys('GIVE UP (X)'), px + 10 + bw, by, 'jr:drop', this.confirm ? ALERT : DIM);
    } else if (e.group === 'STORY' && world.story.interlude) {
      const missing = world.story.side ? '' : world.story.missing()[0];
      if (world.story.offering) {
        text(fb, 'A CALL IS RINGING', px + 8, by + 2, DIM);
      } else if (missing) {
        const room = Math.floor((pw - 22 - textWidth(cl)) / 4);
        const label = missing.length > room ? `${missing.slice(0, room - 2)}..` : missing;
        text(fb, label, px + 8, by + 2, ALERT);
      } else if (world.story.side) {
        const bw = button(fb, keys(touchPrompts() ? 'LEAVE THE SIDE STORY' : 'LEAVE THE SIDE STORY (ENTER)'), px + 6, by, 'jr:story', GOLD);
        const c = world.story.coop;
        if (c && c.party > 1) text(fb, `${c.cont.length}/${c.party} ASKED`, px + 10 + bw, by + 2, c.cont.includes(world.local.id) ? GOLD : DIM);
      } else {
        const bw = button(fb, keys(touchPrompts() ? 'CONTINUE THE STORY' : 'CONTINUE THE STORY (ENTER)'), px + 6, by, 'jr:story', GOLD);
        // In a session the party votes to go on (a majority, or half with the host).
        const c = world.story.coop;
        if (c && c.party > 1) text(fb, `${c.cont.length}/${c.party} ASKED`, px + 10 + bw, by + 2, c.cont.includes(world.local.id) ? GOLD : DIM);
      }
    } else text(fb, keys('W/S OR CLICK TO SELECT'), px + 8, by + 2, DIM);
    button(fb, cl, px + pw - 12 - textWidth(cl), by, 'jr:close', GOLD);
    if (this.msgT > 0 && this.msg) text(fb, this.msg.slice(0, Math.floor((pw - 16) / 4)), px + 8, by - 9, GOLD);
  }
}
