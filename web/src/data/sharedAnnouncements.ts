/*
 * Cross-class shared announcements (/sharedAnnouncements/{id}, linked to trusted partner classes via
 * classes/{classId}/sharedAnnouncementLinks/{id}). Mirrors sharedPolls in polls.ts:
 * - Host officer creates, edits content, and deletes.
 * - Any linked class officer can pin/unpin or set their own class's course tag.
 * - Members of all linked classes can read, upvote/downvote, mark seen, and comment in the shared thread.
 * - Host course tags automatically soft-match to equivalent courses in partner classes unless overridden.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  FieldPath,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  increment,
  onSnapshot,
  setDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { matchCourseByName } from '../domain/courseMatch';
import { normalizeReaction, type ReactionId } from '../domain/reactions';
import { newId, nowMillis } from './dataEnv';
import { UserError } from './errors';
import {
  newAnnouncement,
  newComment,
  type Announcement,
  type Comment,
  type SharedAnnouncementClassLink,
  type VoteMarks,
} from './features';
import { commitLogged, logToBatch, type LogNote } from './history';
import { fromDoc } from './live';
import { queueNotice } from './notify';
import { fetchPartnerEligibleCount, type PartnerClass } from './partners';
import { explainRefusal } from './paths';

export const sharedAnnouncementsCol = (db: Firestore) => collection(db, 'sharedAnnouncements');
export const sharedAnnouncementRef = (db: Firestore, postId: string) => doc(sharedAnnouncementsCol(db), postId);
export const sharedAnnouncementCommentsCol = (db: Firestore, postId: string) =>
  collection(db, 'sharedAnnouncements', postId, 'comments');
export const sharedAnnouncementVotesCol = (db: Firestore, postId: string) =>
  collection(db, 'sharedAnnouncements', postId, 'votes');
export const sharedAnnouncementSeenCol = (db: Firestore, postId: string) =>
  collection(db, 'sharedAnnouncements', postId, 'seen');
export const sharedAnnouncementLinksCol = (db: Firestore, classId: string) =>
  collection(db, 'classes', classId, 'sharedAnnouncementLinks');
export const sharedAnnouncementLinkRef = (db: Firestore, classId: string, postId: string) =>
  doc(sharedAnnouncementLinksCol(db, classId), postId);

export interface SharedSeenEntry {
  id: string;
  uid: string;
  name: string;
  classId: string;
  tag: string;
  seenAtMillis: number;
}

export interface NewSharedAnnouncementInput {
  title: string;
  body: string;
  pinned: boolean;
  commentsOff: boolean;
  courseId: string;
  courseName?: string;
  eligibleCount?: number;
  actorName: string;
  partnerClasses: PartnerClass[];
  notifyOwnClass?: boolean;
  notifyPartners?: boolean;
  hostClassName: string;
  hostTag: string;
  hostAccentColor?: string;
}

/** Creates a cross-class shared announcement (ANNOUNCEMENTS_MANAGE) linked to trusted partner classes. */
export async function createSharedAnnouncement(
  db: Firestore,
  actorUid: string,
  classId: string,
  input: NewSharedAnnouncementInput,
): Promise<string> {
  const title = input.title.trim().slice(0, 120);
  if (!title) throw new UserError('NAME_MISSING', 'Give the announcement a title.');
  const body = input.body.trim().slice(0, 4000);
  const partners = input.partnerClasses.filter((p) => p.partnerClassId && p.partnerClassId !== classId).slice(0, 3);
  if (partners.length === 0) throw new UserError('NAME_MISSING', 'Choose at least one partner class.');

  const id = newId();
  const now = nowMillis();
  const hostName = input.hostClassName.trim().slice(0, 100) || 'Host class';
  const hostTag = input.hostTag.trim().slice(0, 24) || hostName.slice(0, 24);
  const actorName = input.actorName.trim().slice(0, 100) || 'An officer';
  const courseName = (input.courseName ?? '').trim().slice(0, 100);
  const linkedClassIds = [classId, ...partners.map((p) => p.partnerClassId)];
  const linkedClasses: Record<string, SharedAnnouncementClassLink> = {
    [classId]: {
      name: hostName,
      tag: hostTag,
      courseId: input.courseId,
      ...(courseName ? { courseName } : {}),
      ...(input.pinned ? { pinned: true } : {}),
      ...(input.eligibleCount !== undefined ? { eligibleCount: Math.max(0, Math.trunc(input.eligibleCount)) } : {}),
      ...(input.hostAccentColor ? { accentColor: input.hostAccentColor } : {}),
    },
  };
  const partnerCounts = await Promise.all(
    partners.map((p) => fetchPartnerEligibleCount(db, p.partnerClassId, courseName).catch(() => undefined)),
  );
  partners.forEach((p, idx) => {
    const count = partnerCounts[idx];
    linkedClasses[p.partnerClassId] = {
      name: p.name,
      tag: p.tag,
      ...(typeof count === 'number' ? { eligibleCount: Math.max(0, Math.trunc(count)) } : {}),
      ...(p.accentColor ? { accentColor: p.accentColor } : {}),
    };
  });

  const sharedDoc = {
    title,
    body,
    pinned: input.pinned,
    commentsOff: input.commentsOff,
    commentCount: 0,
    lastCommentId: '',
    createdByUid: actorUid,
    createdByName: actorName,
    createdAtMillis: now,
    editedAtMillis: 0,
    hostClassId: classId,
    linkedClassIds,
    linkedClasses,
  };

  await explainRefusal(db, classId, () =>
    commitLogged(
      db,
      classId,
      { actorUid, kind: 'ANNOUNCEMENT_POSTED', text: `Posted shared announcement: "${title}"${input.pinned ? ' (pinned)' : ''}` },
      (b) => {
        b.set(sharedAnnouncementRef(db, id), sharedDoc);
        b.set(sharedAnnouncementLinkRef(db, classId, id), { postId: id, fromClassId: classId, linkedAtMillis: now });
        for (const p of partners) {
          b.set(sharedAnnouncementLinkRef(db, p.partnerClassId, id), { postId: id, fromClassId: classId, linkedAtMillis: now });
        }
      },
    ),
  );

  if (input.notifyOwnClass ?? true) {
    void queueNotice(db, actorUid, classId, {
      kind: 'ANNOUNCEMENT',
      audience: input.courseId ? 'COURSE' : 'CLASS',
      audienceId: input.courseId,
      title: `Announcement: ${title}`,
      body,
    });
  }
  if (input.notifyPartners ?? true) {
    for (const p of partners) {
      void queueNotice(db, actorUid, p.partnerClassId, {
        kind: 'ANNOUNCEMENT',
        audience: 'CLASS',
        audienceId: '',
        title: `Announcement: ${title}`,
        body,
        fromClassId: classId,
      });
    }
  }
  return id;
}

/** Updates a shared announcement's content (host officer) and/or own class's pin & course tag. */
export async function updateSharedAnnouncement(
  db: Firestore,
  actorUid: string,
  classId: string,
  post: Announcement,
  changes: { title: string; body: string; pinned: boolean; commentsOff: boolean; courseId: string; courseName?: string; eligibleCount?: number },
): Promise<void> {
  const title = changes.title.trim().slice(0, 120);
  if (!title) throw new UserError('NAME_MISSING', 'Give the announcement a title.');
  const body = changes.body.trim().slice(0, 4000);
  const curLink = post.linkedClasses?.[classId];
  const courseName = changes.courseId ? (changes.courseName ?? '').trim().slice(0, 100) : '';
  const nextLink: SharedAnnouncementClassLink | undefined = curLink
    ? {
        ...curLink,
        courseId: changes.courseId,
        courseName,
        pinned: changes.pinned,
        ...(changes.eligibleCount !== undefined ? { eligibleCount: Math.max(0, Math.trunc(changes.eligibleCount)) } : {}),
      }
    : undefined;
  const changedText = post.title !== title || post.body !== body;
  const changedPin = post.pinned !== changes.pinned;

  await explainRefusal(db, classId, async () => {
    const batch = writeBatch(db);
    const ref = sharedAnnouncementRef(db, post.id);
    const ownLinkArgs: unknown[] = nextLink ? [new FieldPath('linkedClasses', classId), nextLink] : [];
    batch.update(
      ref,
      new FieldPath('title'),
      title,
      new FieldPath('body'),
      body,
      new FieldPath('pinned'),
      changes.pinned,
      new FieldPath('commentsOff'),
      changes.commentsOff,
      new FieldPath('editedAtMillis'),
      nowMillis(),
      ...ownLinkArgs,
    );
    if (changedText) {
      const renamed = post.title && post.title !== title ? ` → "${title}"` : '';
      await logToBatch(batch, db, classId, actorUid, 'ANNOUNCEMENT_EDITED', `Edited shared announcement: "${post.title || title}"${renamed}`);
    }
    if (changedPin) {
      await logToBatch(batch, db, classId, actorUid, 'ANNOUNCEMENT_PINNED', `${changes.pinned ? 'Pinned' : 'Unpinned'} shared announcement: "${title}"`);
    }
    await batch.commit();
  });
}

/** Updates only this class's own pin, course tag, or eligible count on a shared announcement (host or partner officer). */
export async function updateSharedAnnouncementLocalLink(
  db: Firestore,
  actorUid: string,
  classId: string,
  post: Announcement,
  patch: { pinned?: boolean; courseId?: string; eligibleCount?: number },
): Promise<void> {
  const curLink = post.linkedClasses?.[classId];
  if (!curLink) return;
  const nextLink: SharedAnnouncementClassLink = {
    ...curLink,
    ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
    ...(patch.courseId !== undefined ? { courseId: patch.courseId } : {}),
    ...(patch.eligibleCount !== undefined ? { eligibleCount: Math.max(0, Math.trunc(patch.eligibleCount)) } : {}),
  };
  const logNote: LogNote | null =
    patch.pinned !== undefined && patch.pinned !== post.pinned
      ? {
          actorUid,
          kind: 'ANNOUNCEMENT_PINNED',
          text: `${patch.pinned ? 'Pinned' : 'Unpinned'} shared announcement: "${post.title}"`,
        }
      : null;
  await explainRefusal(db, classId, () =>
    commitLogged(db, classId, logNote, (b) =>
      b.update(sharedAnnouncementRef(db, post.id), new FieldPath('linkedClasses', classId), nextLink),
    ),
  );
}

/** Deletes a shared announcement, its comments, votes, seen marks, and links across all linked classes (host officer). */
export async function deleteSharedAnnouncement(
  db: Firestore,
  actorUid: string,
  classId: string,
  post: Announcement,
): Promise<void> {
  const [comments, votes, seenDocs] = await Promise.all([
    getDocs(sharedAnnouncementCommentsCol(db, post.id)),
    getDocs(sharedAnnouncementVotesCol(db, post.id)),
    getDocs(sharedAnnouncementSeenCol(db, post.id)),
  ]);
  const subDocs = [...comments.docs, ...votes.docs, ...seenDocs.docs];
  for (let i = 0; i < subDocs.length; i += 400) {
    const b = writeBatch(db);
    for (const d of subDocs.slice(i, i + 400)) b.delete(d.ref);
    await b.commit();
  }
  const batch = writeBatch(db);
  batch.delete(sharedAnnouncementRef(db, post.id));
  batch.delete(sharedAnnouncementLinkRef(db, classId, post.id));
  await logToBatch(batch, db, classId, actorUid, 'ANNOUNCEMENT_DELETED', `Deleted shared announcement: "${post.title}"`);
  await explainRefusal(db, classId, () => batch.commit());
  // Partner links one by one after the post is gone (a deleted partner class must not block deletion).
  await Promise.all(
    (post.linkedClassIds ?? [])
      .filter((cid) => cid !== classId)
      .map((cid) => deleteDoc(sharedAnnouncementLinkRef(db, cid, post.id)).catch(() => undefined)),
  );
}

/** Called during class deletion while the Mayor still holds permissions: removes hosted shared announcements. */
export async function cleanupSharedAnnouncementsForDeletedClass(db: Firestore, classId: string): Promise<void> {
  const links = await getDocsFromServer(sharedAnnouncementLinksCol(db, classId)).catch(() => null);
  if (!links) return;
  for (const d of links.docs) {
    const postId = d.id;
    const snap = await getDoc(sharedAnnouncementRef(db, postId)).catch(() => null);
    if (!snap?.exists()) continue;
    const data = snap.data() as { hostClassId?: string; linkedClassIds?: string[] };
    if (data.hostClassId !== classId) continue;
    const [comments, votes, seenDocs] = await Promise.all([
      getDocs(sharedAnnouncementCommentsCol(db, postId)).catch(() => null),
      getDocs(sharedAnnouncementVotesCol(db, postId)).catch(() => null),
      getDocs(sharedAnnouncementSeenCol(db, postId)).catch(() => null),
    ]);
    const subDocs = [...(comments?.docs ?? []), ...(votes?.docs ?? []), ...(seenDocs?.docs ?? [])];
    for (let i = 0; i < subDocs.length; i += 400) {
      const b = writeBatch(db);
      for (const s of subDocs.slice(i, i + 400)) b.delete(s.ref);
      await b.commit().catch(() => undefined);
    }
    await deleteDoc(sharedAnnouncementRef(db, postId)).catch(() => undefined);
    for (const cid of data.linkedClassIds ?? []) {
      if (cid !== classId) {
        await deleteDoc(sharedAnnouncementLinkRef(db, cid, postId)).catch(() => undefined);
      }
    }
  }
}

/** Records that this member has opened a shared announcement so all linked classes see cross-class Seen stats. */
export function markSharedSeen(
  db: Firestore,
  postId: string,
  entry: { uid: string; name: string; classId: string; tag: string },
): Promise<void> {
  return setDoc(doc(sharedAnnouncementSeenCol(db, postId), entry.uid), {
    uid: entry.uid,
    name: entry.name.trim().slice(0, 100) || 'Member',
    classId: entry.classId,
    tag: entry.tag.trim().slice(0, 24),
    seenAtMillis: nowMillis(),
  });
}

/** Adds a comment or reply under a shared announcement and bumps its commentCount in one batch. */
export async function addSharedComment(
  db: Firestore,
  actor: { uid: string; name: string },
  classId: string,
  tag: string,
  post: Announcement,
  parentId: string,
  text: string,
  notifyUid: string,
  notifyInOwnClass: boolean,
): Promise<void> {
  const body = text.trim().slice(0, 500);
  if (!body) throw new UserError('NAME_MISSING', 'Write a comment first.');
  const id = newId();
  const comment = {
    postId: post.id,
    parentId,
    uid: actor.uid,
    name: actor.name,
    text: body,
    createdAtMillis: nowMillis(),
    removedAtMillis: 0,
    classId,
    tag,
  };
  const batch = writeBatch(db);
  batch.set(doc(sharedAnnouncementCommentsCol(db, post.id), id), comment);
  batch.update(sharedAnnouncementRef(db, post.id), { commentCount: increment(1), lastCommentId: id });
  await explainRefusal(db, classId, () => batch.commit());
  if (notifyInOwnClass && notifyUid && notifyUid !== actor.uid) {
    const title = parentId ? `${actor.name} replied to your comment` : `${actor.name} commented on "${post.title}"`;
    void queueNotice(db, actor.uid, classId, { kind: 'COMMENT', audience: 'USER', audienceId: notifyUid, title, body });
  }
}

/** Removes a comment's text inside a shared announcement (comment author or any linked class officer). */
export const removeSharedComment = (
  db: Firestore,
  classId: string,
  postId: string,
  commentId: string,
  log?: LogNote,
) =>
  commitLogged(db, classId, log, (b) =>
    b.update(doc(sharedAnnouncementCommentsCol(db, postId), commentId), { text: '', removedAtMillis: nowMillis() }),
  );

/** Casts, changes, or clears a member's reaction on a shared announcement or one of its comments. */
export function setSharedVote(
  db: Firestore,
  postId: string,
  uid: string,
  targetId: string,
  value: ReactionId | null | 1 | -1 | 0,
): Promise<void> {
  const normalized = value === null || value === 0 ? null : normalizeReaction(value);
  return setDoc(
    doc(sharedAnnouncementVotesCol(db, postId), uid),
    { marks: { [targetId]: normalized === null ? deleteField() : normalized } },
    { merge: true },
  );
}

/** Live comments of one shared announcement, oldest first. Loaded only while its thread is open. */
export function useSharedComments(db: Firestore, postId: string, enabled: boolean) {
  const [data, setData] = useState<Comment[] | undefined>(undefined);
  useEffect(() => {
    if (!enabled || !postId) {
      setData(undefined);
      return;
    }
    const unsub = onSnapshot(
      sharedAnnouncementCommentsCol(db, postId),
      (snap) => {
        const list = snap.docs
          .map((d) => fromDoc(newComment({}), d))
          .sort((a, b) => a.createdAtMillis - b.createdAtMillis);
        setData(list);
      },
      () => setData([]),
    );
    return unsub;
  }, [db, postId, enabled]);
  return { data };
}

/**
 * Live cross-class shared announcements linked to `classId`, plus votes and cross-class seen records
 * when `loadExtras` is true. Automatically soft-matches the host's course tag to `localCourses`
 * unless this class's officer explicitly set a courseId on `linkedClasses[classId]`.
 */
export function useSharedAnnouncements(
  db: Firestore,
  classId: string,
  enabled: boolean,
  loadExtras: boolean,
  localCourses: { id: string; name: string }[] = [],
) {
  const [rawPosts, setRawPosts] = useState<Announcement[]>([]);
  const [votesByPost, setVotesByPost] = useState<Record<string, VoteMarks[]>>({});
  const [seenByPost, setSeenByPost] = useState<Record<string, SharedSeenEntry[]>>({});

  useEffect(() => {
    if (!enabled || !classId) {
      setRawPosts([]);
      setVotesByPost({});
      setSeenByPost({});
      return;
    }
    const postUnsubs = new Map<string, () => void>();
    const voteUnsubs = new Map<string, () => void>();
    const seenUnsubs = new Map<string, () => void>();
    const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
    const retryCounts = new Map<string, number>();
    const postsMap = new Map<string, Announcement>();
    let disposed = false;

    const emitPosts = () => {
      if (disposed) return;
      setRawPosts(Array.from(postsMap.values()));
    };

    const syncExtraSubs = (postId: string) => {
      if (!loadExtras) {
        voteUnsubs.get(postId)?.();
        voteUnsubs.delete(postId);
        seenUnsubs.get(postId)?.();
        seenUnsubs.delete(postId);
        return;
      }
      if (!voteUnsubs.has(postId)) {
        const unsubVotes = onSnapshot(
          sharedAnnouncementVotesCol(db, postId),
          (snap) => {
            const list = snap.docs.map((d) => fromDoc<VoteMarks>({ id: '', marks: {} }, d));
            setVotesByPost((prev) => ({ ...prev, [postId]: list }));
          },
          () => setVotesByPost((prev) => ({ ...prev, [postId]: [] })),
        );
        voteUnsubs.set(postId, unsubVotes);
      }
      if (!seenUnsubs.has(postId)) {
        const unsubSeen = onSnapshot(
          sharedAnnouncementSeenCol(db, postId),
          (snap) => {
            const list = snap.docs.map((d) =>
              fromDoc<SharedSeenEntry>({ id: '', uid: '', name: '', classId: '', tag: '', seenAtMillis: 0 }, d),
            );
            setSeenByPost((prev) => ({ ...prev, [postId]: list }));
          },
          () => setSeenByPost((prev) => ({ ...prev, [postId]: [] })),
        );
        seenUnsubs.set(postId, unsubSeen);
      }
    };

    const subscribePost = (id: string) => {
      if (disposed || postUnsubs.has(id)) return;
      const unsub = onSnapshot(
        sharedAnnouncementRef(db, id),
        (docSnap) => {
          retryCounts.delete(id);
          if (!docSnap.exists()) {
            postsMap.delete(id);
            voteUnsubs.get(id)?.();
            voteUnsubs.delete(id);
            seenUnsubs.get(id)?.();
            seenUnsubs.delete(id);
          } else {
            const parsed = fromDoc(newAnnouncement({}), docSnap);
            const ownLink = parsed.linkedClasses?.[classId];
            parsed.shared = true;
            parsed.pinned = ownLink?.pinned ?? false;
            postsMap.set(id, parsed);
            syncExtraSubs(id);
          }
          emitPosts();
        },
        () => {
          unsub();
          postUnsubs.delete(id);
          const attempts = retryCounts.get(id) ?? 0;
          if (!disposed && attempts < 2) {
            retryCounts.set(id, attempts + 1);
            const timer = setTimeout(() => {
              retryTimers.delete(id);
              subscribePost(id);
            }, 800 * (attempts + 1));
            retryTimers.set(id, timer);
          } else {
            postsMap.delete(id);
            emitPosts();
          }
        },
      );
      postUnsubs.set(id, unsub);
    };

    const unsubLinks = onSnapshot(
      sharedAnnouncementLinksCol(db, classId),
      { includeMetadataChanges: true },
      (snap) => {
        const activeIds = new Set(snap.docs.filter((d) => !d.metadata.hasPendingWrites).map((d) => d.id));
        for (const [id, unsub] of postUnsubs) {
          if (!activeIds.has(id)) {
            unsub();
            postUnsubs.delete(id);
            const timer = retryTimers.get(id);
            if (timer) {
              clearTimeout(timer);
              retryTimers.delete(id);
            }
            retryCounts.delete(id);
            voteUnsubs.get(id)?.();
            voteUnsubs.delete(id);
            seenUnsubs.get(id)?.();
            seenUnsubs.delete(id);
            postsMap.delete(id);
            setVotesByPost((prev) => {
              if (!(id in prev)) return prev;
              const next = { ...prev };
              delete next[id];
              return next;
            });
            setSeenByPost((prev) => {
              if (!(id in prev)) return prev;
              const next = { ...prev };
              delete next[id];
              return next;
            });
          }
        }
        for (const id of activeIds) {
          if (!postUnsubs.has(id) && !retryTimers.has(id)) {
            subscribePost(id);
          }
        }
        emitPosts();
      },
      () => {
        setRawPosts([]);
        setVotesByPost({});
        setSeenByPost({});
      },
    );

    return () => {
      disposed = true;
      unsubLinks();
      for (const unsub of postUnsubs.values()) unsub();
      for (const unsub of voteUnsubs.values()) unsub();
      for (const unsub of seenUnsubs.values()) unsub();
      for (const timer of retryTimers.values()) clearTimeout(timer);
    };
  }, [db, classId, enabled, loadExtras]);

  const posts = useMemo(
    () =>
      rawPosts
        .map((p) => {
          const ownLink = p.linkedClasses?.[classId];
          const hostCourseName = p.hostClassId ? p.linkedClasses?.[p.hostClassId]?.courseName : undefined;
          const courseId =
            ownLink?.courseId !== undefined
              ? ownLink.courseId
              : p.hostClassId && p.hostClassId !== classId && hostCourseName
                ? matchCourseByName(hostCourseName, localCourses)
                : '';
          return { ...p, courseId };
        })
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAtMillis - a.createdAtMillis),
    [rawPosts, classId, localCourses],
  );

  return useMemo(() => ({ posts, votesByPost, seenByPost }), [posts, votesByPost, seenByPost]);
}
