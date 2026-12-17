# Security Specification — My EV Assistant Firestore Rules

## 1. Data Invariants
1. Every document lives strictly under `/users/{uid}/...` where `{uid}` matches `request.auth.uid` and `request.auth.token.email_verified == true`.
2. Every entity enforces strict key allowlists (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update) and explicit string length / array size bounds.
3. Immutable ownership fields (`ownerId`, `uid`, `createdAt`, `conversationId`, `documentId`) cannot be altered on update.
4. Server timestamps (`request.time`) are mandatory on `createdAt` and `updatedAt`.
5. No raw PDF binaries or base64 image strings are allowed in Firestore documents (`content <= 16000` for messages, `<= 4500` for chunks).

## 2. Dirty Dozen Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/uid1`.
2. Authenticated user `uid2` attempting `get` or `list` on `/users/uid1/vehicles`.
3. User with `email_verified: false` attempting `create` on `/users/uid1/vehicles/v1`.
4. Shadow field injection (`isAdmin: true`) in `users/uid1` creation payload.
5. Identity spoofing (`ownerId: "victim_uid"`) inside `/users/uid1/vehicles/v1`.
6. Overlong document ID (`"a".repeat(200)`) or invalid characters (`"v1$bad"`) on document creation.
7. Updating immutable `ownerId` or `createdAt` in `/users/uid1/conversations/c1`.
8. Client-forged timestamp (`createdAt: new Date("2020-01-01")`) instead of `request.time`.
9. Oversized payload (`content: "x".repeat(20000)`) in `/users/uid1/conversations/c1/messages/m1`.
10. Unbounded array injection (`searchKeywords: new Array(100).fill("ev")`) in `/users/uid1/documents/d1/chunks/ch1`.
11. Orphaned message creation referencing a mismatched `conversationId` or non-existent parent conversation.
12. Creating a preference doc at `/users/uid1/settings/arbitraryId` instead of `preferences`.
