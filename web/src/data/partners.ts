/*
 * Partner classes (classes/{classId}/partners/{partnerId}):
 * Classes that have linked a shared grouping together become partner classes, allowing officers
 * to include a partner class directly when posting a poll or announcement, and allowing members
 * to include partner class rosters in the Members tab. Either class can unlink anytime.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { matchCourseByName } from '../domain/courseMatch';
import { nowMillis } from './dataEnv';
import { fromDoc, useQueryList } from './live';
import { newMember, newRole, type Course, type Member, type Role } from './models';

export interface PartnerClass {
  id: string;
  partnerClassId: string;
  name: string;
  tag: string;
  accentColor: string;
  linkedAtMillis: number;
}

export interface PartnerMemberEntry {
  member: Member;
  partner: PartnerClass;
  role: Role | null;
  isOfficer: boolean;
  courses: Course[];
}

export const newPartnerClass = (p: Partial<PartnerClass>): PartnerClass => ({
  id: '',
  partnerClassId: '',
  name: '',
  tag: '',
  accentColor: '',
  linkedAtMillis: 0,
  ...p,
});

export const partnersCol = (db: Firestore, classId: string) => collection(db, 'classes', classId, 'partners');
export const partnerRef = (db: Firestore, classId: string, partnerClassId: string) =>
  doc(partnersCol(db, classId), partnerClassId);

/** Saves or refreshes a partner class record under `classes/{classId}/partners/{partnerClassId}`. */
export async function savePartnerClass(
  db: Firestore,
  classId: string,
  partner: { partnerClassId: string; name: string; tag: string; accentColor?: string },
): Promise<void> {
  if (!partner.partnerClassId || partner.partnerClassId === classId) return;
  await setDoc(partnerRef(db, classId, partner.partnerClassId), {
    partnerClassId: partner.partnerClassId,
    name: partner.name.trim().slice(0, 100) || 'Partner class',
    tag: partner.tag.trim().slice(0, 24) || 'Partner',
    accentColor: (partner.accentColor ?? '').trim().slice(0, 9),
    linkedAtMillis: nowMillis(),
  });
  await updateDoc(doc(db, 'classes', classId), { partnerIds: arrayUnion(partner.partnerClassId) }).catch(() => undefined);
}

/** Removes a partner class so it can no longer receive direct shared polls or read rosters. */
export async function removePartnerClass(db: Firestore, classId: string, partnerClassId: string): Promise<void> {
  await deleteDoc(partnerRef(db, classId, partnerClassId));
  await updateDoc(doc(db, 'classes', classId), { partnerIds: arrayRemove(partnerClassId) }).catch(() => undefined);
}

/** Keeps `partnerIds` on `classes/{classId}` aligned with `partners/*` (best-effort self-heal for older links). */
export function syncPartnerIds(db: Firestore, classId: string, partnerIds: string[]): Promise<void> {
  const clean = [...new Set(partnerIds.filter(Boolean))].slice(0, 4);
  return updateDoc(doc(db, 'classes', classId), { partnerIds: clean }).catch(() => undefined);
}

/** Live list of partner classes for `classId`. */
export function usePartnerClasses(db: Firestore, classId: string, enabled: boolean) {
  const live = useQueryList<PartnerClass>(
    `v2/partners/${classId}/${enabled}`,
    enabled ? partnersCol(db, classId) : null,
    (d) => fromDoc(newPartnerClass({}), d),
  );
  const sorted = useMemo(
    () => (live.data ? [...live.data].sort((a, b) => a.name.localeCompare(b.name)) : live.data),
    [live.data],
  );
  return { ...live, data: sorted };
}

/**
 * Live roster (members, leader role, and courses) of trusted partner classes.
 * Only subscribes while `enabled` is true (i.e. when the user toggles "Include partner classes" on).
 */
export function usePartnerRosters(
  db: Firestore,
  partners: readonly PartnerClass[],
  enabled: boolean,
): { entries: PartnerMemberEntry[]; loading: boolean } {
  const key = enabled ? partners.map((p) => `${p.partnerClassId}:${p.tag}:${p.accentColor}`).sort().join('|') : '';
  const [state, setState] = useState<{ entries: PartnerMemberEntry[]; loading: boolean }>({ entries: [], loading: false });

  useEffect(() => {
    if (!enabled || partners.length === 0) {
      setState({ entries: [], loading: false });
      return;
    }

    const byPartner = new Map<
      string,
      { partner: PartnerClass; members: Member[] | null; roles: Role[] | null; courses: Course[] | null }
    >();
    for (const p of partners) {
      byPartner.set(p.partnerClassId, { partner: p, members: null, roles: null, courses: null });
    }

    const publish = () => {
      const entries: PartnerMemberEntry[] = [];
      let loading = false;
      for (const bucket of byPartner.values()) {
        if (bucket.members === null) {
          loading = true;
          continue;
        }
        const roles = bucket.roles ?? [];
        const courses = bucket.courses ?? [];
        for (const member of bucket.members) {
          const role = roles.find((r) => r.id === member.roleId) ?? null;
          const isOfficer = !!role && (role.locked || role.permissions.length > 0);
          entries.push({
            member,
            partner: bucket.partner,
            role,
            isOfficer,
            courses,
          });
        }
      }
      setState({ entries, loading });
    };

    setState({ entries: [], loading: true });
    const unsubs: (() => void)[] = [];

    for (const p of partners) {
      const pid = p.partnerClassId;
      unsubs.push(
        onSnapshot(
          collection(db, 'classes', pid, 'members'),
          (snap) => {
            const b = byPartner.get(pid);
            if (!b) return;
            b.members = snap.docs.map((d) => fromDoc(newMember({}), d));
            publish();
          },
          () => {
            const b = byPartner.get(pid);
            if (!b) return;
            b.members = [];
            publish();
          },
        ),
      );
      unsubs.push(
        onSnapshot(
          collection(db, 'classes', pid, 'roles'),
          (snap) => {
            const b = byPartner.get(pid);
            if (!b) return;
            b.roles = snap.docs.map((d) => fromDoc(newRole({}), d));
            publish();
          },
          () => {
            const b = byPartner.get(pid);
            if (!b) return;
            b.roles = [];
            publish();
          },
        ),
      );
      unsubs.push(
        onSnapshot(
          collection(db, 'classes', pid, 'courses'),
          (snap) => {
            const b = byPartner.get(pid);
            if (!b) return;
            b.courses = snap.docs.map((d) => fromDoc<Course>({ id: '', name: '', color: '' }, d));
            publish();
          },
          () => {
            const b = byPartner.get(pid);
            if (!b) return;
            b.courses = [];
            publish();
          },
        ),
      );
    }

    return () => {
      for (const u of unsubs) u();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, key, enabled]);

  return state;
}

const partnerSnapshotCache = new Map<string, Promise<{ members: Member[]; courses: Course[] } | null>>();

/**
 * One-shot, session-cached fetch of a partner class's eligible member count for an optional
 * course name. Returns undefined if the partner class cannot be read.
 */
export async function fetchPartnerEligibleCount(
  db: Firestore,
  partnerClassId: string,
  courseName?: string,
): Promise<number | undefined> {
  if (!partnerClassId) return undefined;
  let pending = partnerSnapshotCache.get(partnerClassId);
  if (!pending) {
    pending = Promise.all([
      getDocs(collection(db, 'classes', partnerClassId, 'members')),
      getDocs(collection(db, 'classes', partnerClassId, 'courses')),
    ])
      .then(([mSnap, cSnap]) => ({
        members: mSnap.docs.map((d) => fromDoc(newMember({}), d)),
        courses: cSnap.docs.map((d) => fromDoc<Course>({ id: '', name: '', color: '' }, d)),
      }))
      .catch(() => {
        partnerSnapshotCache.delete(partnerClassId);
        return null;
      });
    partnerSnapshotCache.set(partnerClassId, pending);
  }
  const snap = await pending;
  if (!snap) return undefined;
  const matchedCourseId = courseName ? matchCourseByName(courseName, snap.courses) : '';
  return matchedCourseId
    ? snap.members.filter((m) => !m.excludedCourseIds.includes(matchedCourseId)).length
    : snap.members.filter((m) => !m.irregular).length;
}
