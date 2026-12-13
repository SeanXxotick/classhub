import { collection, deleteDoc, doc, query, setDoc, where, type Firestore } from 'firebase/firestore';
import { newId, nowMillis } from './dataEnv';
import { contentsOf } from './classDataRepo';
import { deleteFile } from './files';
import { commitLogged } from './history';
import { fromDoc, useQueryList } from './live';
import { newContentItem, newContentSubmission, type ContentSubmission } from './models';
import { queueNotice } from './notify';

/*
 * Member-submitted class contents waiting for approval by a CONTENTS_MANAGE officer.
 * Firestore: classes/{classId}/contentSubmissions/{id}
 */

export const contentSubmissionsOf = (db: Firestore, classId: string) =>
  collection(db, 'classes', classId, 'contentSubmissions');

/**
 * Live submissions visible to this user:
 * - Officers with CONTENTS_MANAGE see every PENDING submission in the class.
 * - Regular members see only their own submissions (PENDING or DECLINED).
 */
export function useContentSubmissions(
  db: Firestore,
  classId: string,
  uid: string,
  enabled: boolean,
  canManage: boolean,
) {
  const q = !enabled
    ? null
    : canManage
      ? query(contentSubmissionsOf(db, classId), where('status', '==', 'PENDING'))
      : query(contentSubmissionsOf(db, classId), where('submittedByUid', '==', uid));
  return useQueryList<ContentSubmission>(
    `contentSubmissions/${classId}/${uid}/${enabled}/${canManage}`,
    q,
    (d) => fromDoc(newContentSubmission({}), d),
  );
}

/** Regular member submits a link or uploaded file for officer approval. */
export async function submitContent(
  db: Firestore,
  classId: string,
  uid: string,
  submitterName: string,
  draft: Pick<ContentSubmission, 'courseId' | 'title' | 'url' | 'kind' | 'note' | 'icon' | 'color' | 'file'>,
): Promise<string> {
  const id = newId();
  const cleanTitle = draft.title.trim().slice(0, 80);
  const cleanName = submitterName.trim().slice(0, 90) || 'A classmate';
  const docData = {
    courseId: draft.courseId,
    title: cleanTitle,
    url: draft.file ? '' : draft.url.trim(),
    kind: draft.file ? ('FILE' as const) : draft.kind,
    note: draft.note.trim().slice(0, 120),
    icon: draft.icon,
    color: draft.color,
    file: draft.file,
    submittedByUid: uid,
    submittedByName: cleanName,
    submittedAtMillis: nowMillis(),
    status: 'PENDING' as const,
    decidedByUid: '',
    decidedAtMillis: 0,
    declineReason: '',
  };
  await setDoc(doc(contentSubmissionsOf(db, classId), id), docData);
  void queueNotice(db, uid, classId, {
    kind: 'CONTENT_SUBMITTED',
    audience: 'PERMISSION',
    audienceId: 'CONTENTS_MANAGE',
    title: `${cleanName} submitted content`,
    body: cleanTitle,
  });
  return id;
}

/** Officer approves a pending submission: publishes it to Contents, deletes the submission, and notifies the student. */
export async function approveContentSubmission(
  db: Firestore,
  officerUid: string,
  classId: string,
  submission: ContentSubmission,
): Promise<void> {
  const contentId = newId();
  const published = newContentItem({
    id: '',
    courseId: submission.courseId,
    title: submission.title.trim(),
    url: submission.file ? '' : submission.url,
    kind: submission.file ? 'FILE' : submission.kind,
    note: submission.note.trim(),
    icon: submission.icon,
    color: submission.color,
    file: submission.file,
    createdByUid: submission.submittedByUid,
    createdAtMillis: nowMillis(),
    submittedByUid: submission.submittedByUid,
    submittedByName: submission.submittedByName,
  });
  await commitLogged(
    db,
    classId,
    {
      actorUid: officerUid,
      kind: 'CONTENT_APPROVED',
      text: `Approved ${submission.file ? 'file' : 'link'} "${submission.title}" from ${submission.submittedByName}`,
    },
    (b) => {
      b.set(doc(contentsOf(classId), contentId), published);
      b.delete(doc(contentSubmissionsOf(db, classId), submission.id));
    },
  );
  void queueNotice(db, officerUid, classId, {
    kind: 'CONTENT_DECIDED',
    audience: 'USER',
    audienceId: submission.submittedByUid,
    title: 'Your content was approved',
    body: `"${submission.title}" is now visible in Contents.`,
  });
}

/** Officer declines a pending submission: marks it DECLINED, deletes any uploaded R2 file, and notifies the student. */
export async function declineContentSubmission(
  db: Firestore,
  officerUid: string,
  classId: string,
  submission: ContentSubmission,
  reason: string,
): Promise<void> {
  const cleanReason = reason.trim().slice(0, 200);
  await commitLogged(
    db,
    classId,
    {
      actorUid: officerUid,
      kind: 'CONTENT_DECLINED',
      text: `Declined "${submission.title}" from ${submission.submittedByName}${cleanReason ? `: ${cleanReason}` : ''}`,
    },
    (b) => {
      b.update(doc(contentSubmissionsOf(db, classId), submission.id), {
        status: 'DECLINED',
        decidedByUid: officerUid,
        decidedAtMillis: nowMillis(),
        declineReason: cleanReason,
        file: null,
      });
    },
  );
  if (submission.file) {
    void deleteFile(classId, submission.file.key).catch(() => undefined);
  }
  void queueNotice(db, officerUid, classId, {
    kind: 'CONTENT_DECIDED',
    audience: 'USER',
    audienceId: submission.submittedByUid,
    title: 'Your content submission was declined',
    body: cleanReason ? `"${submission.title}": ${cleanReason}` : `"${submission.title}" was not added to Contents.`,
  });
}

/** Student withdraws a pending submission (deleting its uploaded file too) or dismisses a declined one. */
export async function deleteContentSubmission(
  db: Firestore,
  classId: string,
  submission: ContentSubmission,
): Promise<void> {
  await deleteDoc(doc(contentSubmissionsOf(db, classId), submission.id));
  if (submission.status === 'PENDING' && submission.file) {
    void deleteFile(classId, submission.file.key).catch(() => undefined);
  }
}
