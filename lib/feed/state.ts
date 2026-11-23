// What a logged event does to a visitor, in one place. The API routes fold
// through here as they write, and the offline replay folds twenty thousand
// past events through the same function — so a measured replay cannot drift
// from the product it claims to describe.
import { creatorMap, getPins } from './data';
import type { IncomingEvent, UserRecord } from './store';
import type { StoredPin, TopicId } from './types';

interface EventMeta {
  action?: string;
  scope?: string;
  creatorId?: string;
  reason?: string;
  pinIds?: string[];
  skip?: boolean;
}

const FEEDBACK_ACTIONS = new Set(['save', 'unsave', 'hide', 'more', 'less', 'follow', 'unfollow']);

let pinTable: Map<string, StoredPin> | undefined;
let creatorIds: Set<string> | undefined;

function pinsById() {
  if (!pinTable) pinTable = new Map(getPins().map((pin) => [pin.id, pin]));
  return pinTable;
}

function knownCreators() {
  if (!creatorIds) creatorIds = new Set(creatorMap().keys());
  return creatorIds;
}

const markHidden = (user: UserRecord, key: string, now: number) => {
  user.hiddenAt = { ...(user.hiddenAt ?? {}), [key]: now };
};

function pushDwell(user: UserRecord, pinId: string, ms: number, now: number) {
  user.dwell.push({ pinId, ms, ts: now });
  if (user.dwell.length > 400) user.dwell = user.dwell.slice(-400);
}

function applyFeedback(user: UserRecord, action: string, pinId: string | undefined, meta: EventMeta, now: number) {
  const pin = pinId ? pinsById().get(pinId) : undefined;
  switch (action) {
    case 'save':
      if (pinId && !user.saves.some((save) => save.pinId === pinId)) {
        user.saves.push({ pinId, ts: now });
      }
      if (pinId) {
        user.hiddenPins = user.hiddenPins.filter((id) => id !== pinId);
        if (user.hiddenAt) delete user.hiddenAt[`pin:${pinId}`];
        if (pin?.image.family) {
          user.hiddenFamilies = (user.hiddenFamilies ?? []).filter((family) => family !== pin.image.family);
          if (user.hiddenAt) delete user.hiddenAt[`family:${pin.image.family}`];
        }
      }
      break;
    case 'unsave':
      if (pinId) user.saves = user.saves.filter((save) => save.pinId !== pinId);
      break;
    case 'more':
      if (pinId) {
        if (!user.saves.some((save) => save.pinId === pinId)) user.saves.push({ pinId, ts: now });
        // "More like this" is a strong signal, priced at the same dwell as the
        // modal's four-second read.
        pushDwell(user, pinId, 4200, now);
      }
      break;
    case 'less':
      if (pinId) {
        user.hiddenPins = Array.from(new Set([...user.hiddenPins, pinId]));
        markHidden(user, `pin:${pinId}`, now);
        user.saves = user.saves.filter((save) => save.pinId !== pinId);
      }
      break;
    case 'hide':
      if (pin) {
        if (meta.scope === 'creator') {
          user.hiddenCreators = Array.from(new Set([...user.hiddenCreators, pin.creatorId]));
          markHidden(user, `creator:${pin.creatorId}`, now);
        } else if (meta.scope === 'topic') {
          user.hiddenTopics = Array.from(new Set([...user.hiddenTopics, pin.topic as TopicId]));
          markHidden(user, `topic:${pin.topic}`, now);
        } else {
          user.hiddenPins = Array.from(new Set([...user.hiddenPins, pin.id]));
          markHidden(user, `pin:${pin.id}`, now);
          if (pin.image.family) {
            user.hiddenFamilies = Array.from(new Set([...(user.hiddenFamilies ?? []), pin.image.family]));
            markHidden(user, `family:${pin.image.family}`, now);
          }
        }
      }
      if (meta.scope === 'creator' && meta.creatorId) {
        user.hiddenCreators = Array.from(new Set([...user.hiddenCreators, meta.creatorId]));
        markHidden(user, `creator:${meta.creatorId}`, now);
      }
      break;
    case 'follow':
      if (meta.creatorId) user.follows = Array.from(new Set([...user.follows, meta.creatorId]));
      break;
    case 'unfollow':
      if (meta.creatorId) user.follows = user.follows.filter((id) => id !== meta.creatorId);
      break;
  }
  if (pinId) {
    user.feedback.push({
      pinId,
      action: action as 'save' | 'unsave' | 'hide' | 'more' | 'less',
      reason: meta.reason,
      ts: now
    });
    if (user.feedback.length > 300) user.feedback = user.feedback.slice(-300);
  }
}

export function applyEvent(user: UserRecord, event: IncomingEvent, now = Date.now()): void {
  const meta = (event.meta ?? {}) as EventMeta;
  const pinId = event.pinId;

  if (meta.action && FEEDBACK_ACTIONS.has(meta.action)) {
    applyFeedback(user, meta.action, pinId, meta, now);
    return;
  }

  switch (event.type) {
    case 'impression':
      if (event.sessionId) user.sessionId = event.sessionId;
      if (pinId) user.seen[pinId] = now;
      return;
    case 'open':
    case 'close':
      if (pinId) user.seen[pinId] = now;
      return;
    case 'dwell': {
      if (!pinId) return;
      // A read under 300ms is a scroll past, not attention; the route drops it
      // and so must the replay.
      const ms = Math.max(0, Math.min(Number(event.dwellMs) || 0, 120000));
      if (ms < 300) return;
      pushDwell(user, pinId, ms, now);
      user.seen[pinId] = now;
      return;
    }
    case 'calibrate': {
      if (meta.skip) {
        user.calibrationSkipped = true;
        return;
      }
      const picked = Array.from(new Set(meta.pinIds ?? [])).slice(0, 12);
      // The route rejects a short calibration without writing it, so a folded
      // history must not invent one either.
      if (picked.length < 3) return;
      user.calibration = picked;
      user.calibrationSkipped = false;
      const creators = knownCreators();
      for (const id of picked) {
        const creatorId = pinsById().get(id)?.creatorId;
        if (creatorId && creators.has(creatorId) && !user.follows.includes(creatorId)) {
          user.follows.push(creatorId);
        }
      }
      user.follows = user.follows.slice(0, 8);
      return;
    }
    default:
      // A search or a slider change is an observation about the request, not a
      // claim about taste, so it changes no state.
      return;
  }
}
