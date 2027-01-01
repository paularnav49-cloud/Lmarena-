import { WORK_CLIPS, type Clip, type WorkClipName } from './character';

/**
 * Batch 19 §5 — work animation events.
 *
 * Rewards must not fire when a button is tapped: the swing has to land first. A claim is therefore put
 * on a small queue, keyed by a token, and paid when the animator reports the clip's contact marker. The
 * queue guarantees:
 *
 *  - exactly one payment per token, however many marker events arrive (a looping or re-emitted marker
 *    cannot double pay);
 *  - a timing fallback, so a dropped frame or a closed tab still pays out instead of losing a claim;
 *  - marker/claim matching, so the axe impact cannot pay a fishing claim.
 *
 * The module is pure (no renderer, no DOM) and unit tested.
 */

/** Which work activity plays which clip. */
const ACTIVITY_CLIPS: Record<string, WorkClipName> = {
  sow: 'hoe',
  water: 'water',
  harvest: 'gather',
  construct: 'mine',
  branches: 'gather',
  chop: 'chop',
  forage: 'gather',
  'mine-rock': 'mine',
  'mine-vein': 'mine',
  quarry: 'dig',
  fish: 'fish',
  excavate: 'dig',
  expedition: 'cheer',
  craft: 'mine',
  smelt: 'mine',
  'upgrade-tool': 'mine',
  extract: 'mine',
  transform: 'water',
  portal: 'wave',
  trade: 'wave',
  sell: 'wave'
};

export function clipForActivity(activityId: string): WorkClipName {
  return ACTIVITY_CLIPS[activityId] ?? 'gather';
}

/** The first marker of a clip: the moment that clip does its work. */
export function contactMarker(clip: Clip): { at: number; name: string } | undefined {
  if (!clip.markers.length) return undefined;
  const sorted = [...clip.markers].sort((a, b) => a.at - b.at);
  return { at: sorted[0].at * clip.duration, name: sorted[0].name };
}

/** Seconds from the start of the clip until the contact frame. */
export function contactTime(clipName: WorkClipName): number {
  const clip = WORK_CLIPS[clipName];
  const marker = contactMarker(clip);
  return marker ? marker.at : clip.duration * 0.4;
}

export interface PendingClaim {
  token: number;
  activityId: string;
  key: string;
  clip: WorkClipName;
  /** Marker name that pays this claim. */
  marker: string;
  /** Absolute timestamp (ms) after which the claim is paid regardless. */
  dueAt: number;
}

export interface WorkQueue {
  /** Queue a claim and return it. Never pays anything by itself. */
  push(activityId: string, key: string, now: number): PendingClaim;
  /** A marker fired for the given clip token. True only if this call paid a claim. */
  resolve(token: number, marker: string): boolean;
  /** Claims whose animation event never arrived; caller pays them and calls `remove`. */
  expired(now: number): PendingClaim[];
  remove(token: number): void;
  size(): number;
  clear(): void;
}

export function createWorkQueue(): WorkQueue {
  const pending = new Map<number, PendingClaim>();
  let next = 1;
  return {
    push(activityId, key, now) {
      const clip = clipForActivity(activityId);
      const marker = contactMarker(WORK_CLIPS[clip])?.name ?? 'impact';
      const claim: PendingClaim = {
        token: next++,
        activityId,
        key,
        clip,
        marker,
        // The fallback is generous: one and a half clip lengths, so a hitch delays but never loses.
        dueAt: now + (contactTime(clip) + WORK_CLIPS[clip].duration * 1.5 + 0.35) * 1000
      };
      pending.set(claim.token, claim);
      return claim;
    },
    resolve(token, marker) {
      const claim = pending.get(token);
      if (!claim || claim.marker !== marker) return false;
      // Remove before paying: a second identical event finds nothing and cannot pay twice.
      pending.delete(token);
      return true;
    },
    expired(now) {
      return [...pending.values()].filter(claim => claim.dueAt <= now);
    },
    remove(token) {
      pending.delete(token);
    },
    size() {
      return pending.size;
    },
    clear() {
      pending.clear();
    }
  };
}
