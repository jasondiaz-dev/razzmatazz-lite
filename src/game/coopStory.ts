/**
 * The story in a session (docs/coop-story.md): the host's campaign, played by the whole party. The host's
 * World runs the Story as in single player; this counts the party's say in it.
 *
 * - Replies: every pilot picks one. The count is taken when everyone has picked, or VOTE_SECONDS after the
 *   first pick: the reply most picked wins, a tie goes to the host's pick (if the host is in the tie; else the
 *   first of the tied replies on the list). A pilot who has not picked does not count. A reply that costs
 *   credits the host no longer has (fined since it was offered) is not counted. The clock starts again if
 *   every pilot who had picked leaves; a changed pick within REVOTE_GAP of the last is not taken.
 * - A decisive beat's READY prompt is a ready check: READY when every pilot has said READY, or once the
 *   host has said READY and READY_WAIT seconds have passed; NOT YET (or the concession) when a majority picks it
 *   (half the party, if the host is in that half). If everyone has answered, or the vote's clock runs out,
 *   and neither holds while the host has not said READY, the party is not ready: NOT YET.
 * - An interlude's CONTINUE THE STORY: it goes on when a majority of the party has asked (half, with the host),
 *   checked whenever a pilot asks and every frame after (the channel may be busy with a check-in when the
 *   majority is reached, or the party may shrink to one). A pilot who answers a check-in NOT YET no longer asks.
 */
import type { CoopVotes } from './story';
import type { Pilot } from './pilot';
import type { World } from './world';

/** Seconds a vote runs from its first pick. */
export const VOTE_SECONDS = 20;
/** Seconds after the host's READY that a ready check starts the fight without the rest. */
export const READY_WAIT = 15;
/** Seconds before a pilot's changed pick is taken again (each change resends the channel to every guest). */
export const REVOTE_GAP = 0.25;

export class CoopStory {
  /** Each pilot's pick (by pilot id), when they last changed it, the channel's line count the vote is for, and its clocks. */
  private votes = new Map<number, number>();
  private votedAt = new Map<number, number>();
  private key = -1;
  private left = -1;
  private hostT = -1;
  /** This vote counter's own clock (seconds). */
  private t = 0;
  /** Pilots who have asked to go on (an interlude), and the interlude it was for. */
  private cont = new Set<number>();
  private contKey = '';
  /** Who was in the party last frame. */
  private ids = '';

  constructor(private w: World) {}

  /** The pilots who count: everyone flying in the session (not a wingman the world flies). */
  party(): Pilot[] {
    return this.w.storyParty();
  }

  /** A pilot picks reply `i` (again: their pick changes). False if there is nothing to pick, or the change came too soon. */
  vote(p: Pilot, i: number): boolean {
    const st = this.w.story;
    if (!st.choosing || !Number.isInteger(i) || i < 0 || i >= st.choices.length || !this.party().includes(p)) return false;
    if (st.interlude && st.choices[i].act === 'ready' && !st.goalsMet) return false;
    this.sync();
    const was = this.votes.get(p.id);
    if (was === i) return true;
    if (was !== undefined && this.t - (this.votedAt.get(p.id) ?? -Infinity) < REVOTE_GAP) return false;
    this.votes.set(p.id, i);
    this.votedAt.set(p.id, this.t);
    if (this.left < 0) this.left = VOTE_SECONDS;
    // (The host's READY starts its own clock; saying READY again does not set it back.)
    if (st.readyCheck && p === this.w.host) this.hostT = i === 0 ? Math.max(0, this.hostT) : -1;
    this.decide();
    this.publish();
    return true;
  }

  /** A pilot asks to CONTINUE THE STORY in an interlude. True if the ask was taken (the call comes once a majority has asked). */
  goOn(p: Pilot): boolean {
    const st = this.w.story;
    // (While an episode runs the same ask is LEAVE THE SIDE STORY: the party settles it the way it settles CONTINUE.)
    // (Not while an episode is being offered: the call is answered first, as it is in single player.)
    if (!st.interlude || st.offering || !(st.goalsMet || st.side) || !this.party().includes(p)) return false;
    this.syncCont();
    this.cont.add(p.id);
    this.settleCont();
    this.publish();
    return true;
  }

  /** Each frame: the clocks run, a count is taken when it is due, and every pilot is shown how it stands. */
  update(dt: number): void {
    this.t += dt;
    // (A pilot who joins brings their purse: it is not what the party earned in an interlude.)
    const ids = this.party().map((p) => p.id).join();
    if (ids !== this.ids) { this.ids = ids; this.w.story.resetFunds(); }
    this.sync();
    this.syncCont();
    this.settleCont();
    if (this.w.story.choosing && this.votes.size) {
      this.left = Math.max(0, this.left - dt);
      if (this.hostT >= 0) this.hostT += dt;
      this.decide();
    }
    this.publish();
  }

  /**
   * Votes are for one set of replies: a new set (or none) starts afresh; pilots who left no longer count, and
   * once nobody's pick is left the clock waits for the next first pick.
   */
  private sync(): void {
    const st = this.w.story;
    const key = st.choosing ? st.serial : -1;
    if (key !== this.key) { this.key = key; this.votes.clear(); this.votedAt.clear(); }
    const ids = new Set(this.party().map((p) => p.id));
    for (const id of [...this.votes.keys()]) if (!ids.has(id)) { this.votes.delete(id); this.votedAt.delete(id); }
    if (!this.votes.size) { this.left = -1; this.hostT = -1; }
  }

  private syncCont(): void {
    const st = this.w.story, key = st.interlude ? `${st.id}|${st.side?.ep ?? ''}` : '';
    if (key !== this.contKey) { this.contKey = key; this.cont.clear(); }
    const ids = new Set(this.party().map((p) => p.id));
    for (const id of [...this.cont]) if (!ids.has(id)) this.cont.delete(id);
  }

  /** A majority has asked to go on (half, with the host): the contact calls, as soon as the channel is free for it. */
  private settleCont(): void {
    const st = this.w.story;
    if (!st.interlude || !this.cont.size) return;
    if (!st.side && !st.goalsMet) { this.cont.clear(); return; }
    const n = this.party().length, k = this.cont.size;
    if (k * 2 > n || (k * 2 === n && this.cont.has(this.w.host.id))) {
      if (st.side ? st.leaveSide() : st.continueStory()) this.cont.clear();
    }
  }

  /** The reply the votes settle on now, or -1 (not yet). */
  pick(): number {
    const st = this.w.story;
    if (!st.choosing || !this.votes.size) return -1;
    const n = this.party().length, hostVote = this.votes.get(this.w.host.id) ?? -1;
    // (A payment offered when the host could make it, and no longer can: picks for it do not count.)
    const funds = this.w.funds();
    const payable = st.choices.map((c) => !(c.credits !== undefined && c.credits < 0 && -c.credits > funds));
    const tally = st.choices.map(() => 0);
    for (const v of this.votes.values()) if (v < tally.length && payable[v]) tally[v]++;
    const all = this.votes.size >= n, timeUp = this.left <= 0;
    if (st.readyCheck) {
      const most = (k: number): boolean => tally[k] * 2 > n || (tally[k] * 2 === n && hostVote === k);
      if (most(1)) return 1;
      if (tally.length > 2 && most(2)) return 2;
      if (tally[0] >= n) return 0;
      if (hostVote === 0) return this.hostT >= READY_WAIT || timeUp ? 0 : -1;
      return all || timeUp ? 1 : -1;
    }
    if (!all && !timeUp) return -1;
    const top = Math.max(...tally.filter((_, k) => payable[k]));
    const tied = tally.map((c, k) => (payable[k] && c === top ? k : -1)).filter((k) => k >= 0);
    return tied.includes(hostVote) ? hostVote : tied[0] ?? 0;
  }

  private decide(): void {
    const i = this.pick();
    if (i < 0) return;
    const st = this.w.story;
    // (TAKE IT clears pending CONTINUE asks; answering a check-in NOT YET withdraws that voter's CONTINUE ask.)
    if (st.interlude && st.choices[i]?.act === 'take') this.cont.clear();
    else if (st.interlude) for (const [id, v] of this.votes) if (st.choices[v]?.act === 'wait') this.cont.delete(id);
    if (st.id === 'the_choice' && [...this.votes.values()].some((v) => v !== i)) st.flags.add('choice:split');
    this.votes.clear();
    this.votedAt.clear();
    this.key = -1;
    this.left = this.hostT = -1;
    this.w.chooseReply(i);
  }

  /** How the votes stand, on the story for every pilot's screen (it goes out with the channel). */
  private publish(): void {
    const st = this.w.story;
    // (The host's READY starts the fight when its wait is up, or sooner if the vote's own clock runs out first.)
    const hostGo = Math.min(READY_WAIT - this.hostT, this.left >= 0 ? this.left : Infinity);
    const v: CoopVotes = {
      votes: [...this.votes.entries()],
      left: this.votes.size ? Math.ceil(this.left) : -1,
      hostReady: st.readyCheck && this.hostT >= 0 ? Math.max(0, Math.ceil(hostGo)) : -1,
      cont: [...this.cont],
      party: this.party().length,
    };
    st.coop = v;
  }
}
