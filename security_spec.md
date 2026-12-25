# Security Specification — Firestore Rules TDD

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections is strictly private to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. Every subcollection document (`songs`, `aiMemory`, `meta`) MUST include `ownerId == request.auth.uid` and `ownerId == userId`, AND the parent `/users/{userId}` document MUST exist (Master Gate).
3. All document IDs (`userId`, `songId`, `memoryId`, `metaId`) match `^[a-zA-Z0-9_\-]+$` with length `1..128`.
4. All timestamps (`createdAt`, `updatedAt`) MUST equal `request.time` on creation; `createdAt` and `ownerId` (and `id` on songs) are immutable on update; `updatedAt` MUST equal `request.time` on update.
5. No shadow fields or unvalidated keys are allowed on `create` (`hasAll` + `hasOnly`) or `update` (`affectedKeys().hasOnly(...)`).
6. No PII (`email`, `phone`, `address`) is stored in Firestore documents; user identity is enforced via Firebase Auth tokens.
7. List queries are strictly bound to `isOwner(userId)` AND `resource.data.ownerId == request.auth.uid`.
8. Arrays (`tags`) are strictly bounded to `<= 10` items with string type and length `<= 40` checked on index `0` when non-empty.
9. Default-deny catch-all blocks every unspecified collection and path (including unauthenticated `test/connection` reads unless explicitly scoped; `testConnection` handles `permission-denied` gracefully without failing startup).

## 2. The "Dirty Dozen" Attack Payloads (All MUST fail with `PERMISSION_DENIED`)
1. **Unauthenticated read on `/users/u1/songs/s1`** — `auth: null`.
2. **Cross-user read on `/users/u2/songs/s1`** — `auth.uid: "u1"`.
3. **Unverified email write on `/users/u1`** — `email_verified: false`.
4. **Identity spoofing on song create** — `ownerId: "u2"` while `auth.uid: "u1"`.
5. **Shadow field injection on profile create** — `{ ownerId: "u1", displayName: "A", isAdmin: true, createdAt, updatedAt }`.
6. **Shadow field injection on song update** — `{ title: "New", role: "admin", updatedAt }`.
7. **ID poisoning** — document ID containing spaces, slashes, or 200-char string.
8. **Size exhaustion on `title` / `notes` / `value`** — 5,000-character string in `title` or `value`.
9. **Array overflow on `aiMemory.tags`** — 15 tags (exceeds max 10) or non-string first element (`[123]`).
10. **Immutable field tampering on song update** — changing `ownerId`, `id`, or `createdAt`.
11. **Client-forged timestamp** — `createdAt` or `updatedAt` set to a past date instead of `request.time`.
12. **Orphaned subcollection write** — creating `/users/u1/songs/s1` when parent `/users/u1` does not exist.
