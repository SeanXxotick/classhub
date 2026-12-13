/** The exact 7 emoji reactions allowed on announcements and their comments. */
export const REACTIONS = [
  { id: 'like', emoji: '👍', label: 'Like' },
  { id: 'dislike', emoji: '👎', label: 'Dislike' },
  { id: 'heart', emoji: '❤️', label: 'Heart' },
  { id: 'laugh', emoji: '😂', label: 'Laugh' },
  { id: 'wow', emoji: '😮', label: 'Wow' },
  { id: 'sad', emoji: '😢', label: 'Sad' },
  { id: 'angry', emoji: '😡', label: 'Angry' },
] as const;

export type ReactionId = (typeof REACTIONS)[number]['id'];
export type RawReactionMark = ReactionId | 1 | -1 | 0;

const VALID_IDS = new Set<string>(REACTIONS.map((r) => r.id));

/**
 * Converts a stored mark into one of the 7 valid reactions, or null if cleared/invalid.
 * Legacy numeric upvotes (1) and downvotes (-1) map automatically to 'like' and 'dislike'.
 */
export function normalizeReaction(raw: unknown): ReactionId | null {
  if (raw === 1) return 'like';
  if (raw === -1) return 'dislike';
  if (typeof raw === 'string' && VALID_IDS.has(raw)) return raw as ReactionId;
  return null;
}

export interface ReactionTally {
  counts: Record<ReactionId, number>;
  mine: ReactionId | null;
  total: number;
}

export interface ReactionMarksDoc {
  id: string;
  marks: Record<string, unknown>;
}

/** Counts each of the 7 reactions for one target (counting current members only when memberIds is given) and returns this user's choice. */
export function tallyReactions(
  votes: readonly ReactionMarksDoc[],
  targetId: string,
  memberIds: Set<string> | null,
  myUid: string,
): ReactionTally {
  const counts: Record<ReactionId, number> = {
    like: 0,
    dislike: 0,
    heart: 0,
    laugh: 0,
    wow: 0,
    sad: 0,
    angry: 0,
  };
  let mine: ReactionId | null = null;
  let total = 0;
  for (const v of votes) {
    if (memberIds && !memberIds.has(v.id)) continue;
    const reaction = normalizeReaction(v.marks?.[targetId]);
    if (!reaction) continue;
    counts[reaction]++;
    total++;
    if (v.id === myUid) mine = reaction;
  }
  return { counts, mine, total };
}

/** Active reactions (count > 0), sorted from highest count to lowest (canonical order breaks ties). */
export function sortedActiveReactions(tally: ReactionTally) {
  return REACTIONS.filter((r) => tally.counts[r.id] > 0).sort((a, b) => tally.counts[b.id] - tally.counts[a.id]);
}
