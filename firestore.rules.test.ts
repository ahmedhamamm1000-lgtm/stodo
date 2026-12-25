/**
 * Firestore Security Rules — Dirty Dozen Payload Test Matrix
 * Documents expected PERMISSION_DENIED cases verified against firestore.rules.
 *
 * Run with @firebase/rules-unit-testing against the Firestore emulator when available.
 */
export interface DirtyCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; emailVerified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read on song',
    operation: 'get',
    path: 'users/u1/songs/s1',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-user read on song',
    operation: 'get',
    path: 'users/u2/songs/s1',
    auth: { uid: 'u1', emailVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified email write on profile',
    operation: 'create',
    path: 'users/u1',
    auth: { uid: 'u1', emailVerified: false },
    payload: { ownerId: 'u1', displayName: 'Test' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Identity spoofing on song create',
    operation: 'create',
    path: 'users/u1/songs/s1',
    auth: { uid: 'u1', emailVerified: true },
    payload: { id: 's1', ownerId: 'u2', title: 'Track', mediaType: 'audio' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow field injection on profile create',
    operation: 'create',
    path: 'users/u1',
    auth: { uid: 'u1', emailVerified: true },
    payload: { ownerId: 'u1', displayName: 'Test', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow field injection on song update',
    operation: 'update',
    path: 'users/u1/songs/s1',
    auth: { uid: 'u1', emailVerified: true },
    payload: { title: 'New', role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'ID poisoning with oversized ID',
    operation: 'create',
    path: `users/u1/songs/${'a'.repeat(180)}`,
    auth: { uid: 'u1', emailVerified: true },
    payload: { id: 'a'.repeat(180), ownerId: 'u1', title: 'Track' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Value poisoning oversized memory value',
    operation: 'create',
    path: 'users/u1/aiMemory/m1',
    auth: { uid: 'u1', emailVerified: true },
    payload: { ownerId: 'u1', key: 'k', value: 'x'.repeat(5000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Array overflow on aiMemory tags',
    operation: 'create',
    path: 'users/u1/aiMemory/m2',
    auth: { uid: 'u1', emailVerified: true },
    payload: {
      ownerId: 'u1',
      key: 'k2',
      value: 'ok',
      tags: Array.from({ length: 15 }, (_, i) => `t${i}`),
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable ownerId tamper on song update',
    operation: 'update',
    path: 'users/u1/songs/s1',
    auth: { uid: 'u1', emailVerified: true },
    payload: { ownerId: 'u2', title: 'Changed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Client-forged timestamp',
    operation: 'create',
    path: 'users/u1',
    auth: { uid: 'u1', emailVerified: true },
    payload: { ownerId: 'u1', displayName: 'Test', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Orphaned song write without parent user doc',
    operation: 'create',
    path: 'users/u1/songs/s_orphan',
    auth: { uid: 'u1', emailVerified: true },
    payload: { id: 's_orphan', ownerId: 'u1', title: 'Orphan', mediaType: 'audio' },
    expected: 'PERMISSION_DENIED',
  },
];
