# Easel Ops Firestore Security Specification

## 1. Data Invariants
1. Every document across all 7 collections (`ideas`, `schedule`, `outputs`, `personas`, `accounts`, `rss_sources`, `performance_logs`) MUST be owned by an authenticated, email-verified user (`ownerId == request.auth.uid`).
2. `ownerId` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` MUST equal `request.time` on create, and `updatedAt` MUST equal `request.time` on update.
3. No shadow/extra fields are allowed on create (`keys().hasOnly(...)`) or update (`affectedKeys().hasOnly(...)`).
4. Every string field is strictly bounded by its `firebase-blueprint.json` `maxLength` and every document ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars).
5. `allow list` MUST evaluate `resource.data.ownerId == request.auth.uid` on the server so unauthorized list scraping is impossible.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Identity Spoofing on Create**: `POST /ideas/idea_1` with `{ ownerId: "victim_uid", ... }` by `attacker_uid`.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` creating `/ideas/idea_2`.
3. **Shadow Field Injection (Create)**: Creating `/ideas/idea_3` with extra field `isAdmin: true`.
4. **Shadow Field Injection (Update)**: Updating `/ideas/idea_1` with extra field `ghostFlag: 1`.
5. **Owner Reassignment (Update)**: Updating `/ideas/idea_1` changing `ownerId` from `userA` to `userB`.
6. **Timestamp Forgery (Create)**: Creating `/schedule/s1` with client-supplied past timestamp instead of `request.time`.
7. **Immutable `createdAt` Tampering (Update)**: Updating `/outputs/o1` modifying `createdAt`.
8. **ID Poisoning**: Creating `/ideas/../../../etc/passwd` or 200-char document ID.
9. **Resource Exhaustion (Value Poisoning)**: Creating `/ideas/idea_4` with `title` length 500 (> 200 max) or `note` length 20000 (> 8000 max).
10. **Invalid Enum Injection**: Creating `/ideas/idea_5` with `status: "hacked"` (not in `pending|doing|done`).
11. **Cross-User Read/List**: User B running `get` or unbounded `list` on `/personas` owned by User A.
12. **Negative Metric Poisoning**: Creating `/performance_logs/p1` with `views: -500` or invalid `publishedDate: "not-a-date"`.
