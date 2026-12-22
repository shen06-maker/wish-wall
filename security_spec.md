# Security Specification — 新年許願牆 (Workshop Wishing Wall)

## Context & Access Model
- This is a **no-login, shared workshop wishing wall** explicitly requested by the user (`不用登入`, `所有人共用同一面牆`).
- Zero PII is collected or stored (no email, phone, address, auth UID, or IP).
- Anyone at the workshop may read bounded lists of wishes (`limit <= 150`), pin a new wish (`create`), and toggle a heart reaction (`update` adjusting `likes` by exactly `+1` or `-1`).
- Deletion is strictly forbidden (`allow delete: if false`) so participants cannot erase the board.

## Data Invariants
1. Every document in `/wishes/{wishId}` must have a valid ID (`^[a-zA-Z0-9_\-]+$`, `1..128` chars).
2. Every wish must contain strictly the 7 schema keys: `text`, `color`, `author`, `tilt`, `likes`, `createdAt`, `updatedAt`. No shadow/extra fields allowed.
3. `text` must be a non-empty string with length `1..140`.
4. `color` must be strictly one of: `butter`, `peach`, `mint`, `sky`, `lavender`, `cream`.
5. `author` must be a non-empty string with length `1..20`.
6. `tilt` must be a number in `[-4, 4]`.
7. On `create`, `likes` must equal `0`, and both `createdAt` and `updatedAt` must equal `request.time`.
8. On `update`, only `likes` and `updatedAt` may change; `text`, `color`, `author`, `tilt`, and `createdAt` are immutable.
9. On `update`, `likes` may change only by `+1` or `-1` (never below `0`, never exceeding `1000000`), and `updatedAt` must equal `request.time`.
10. List queries must be bounded with `limit <= 150` to guard against unbounded reads / quota abuse.

## Dirty Dozen Invalid Payloads (Must All Be Denied)
1. **Shadow field on create**: `{ ...validWish, isAdmin: true }`
2. **Oversized wish text**: `{ ...validWish, text: "願".repeat(141) }`
3. **Empty wish text**: `{ ...validWish, text: "" }`
4. **Invalid sticky note color**: `{ ...validWish, color: "neon-purple" }`
5. **Oversized author nickname**: `{ ...validWish, author: "長".repeat(21) }`
6. **Extreme tilt angle**: `{ ...validWish, tilt: 45 }`
7. **Spoofed initial likes**: `{ ...validWish, likes: 999 }`
8. **Client-spoofed createdAt timestamp**: `{ ...validWish, createdAt: "2020-01-01T00:00:00Z" }`
9. **Editing wish text on update**: `{ ...existingWish, text: "被竄改", updatedAt: serverTimestamp() }`
10. **Jumping likes by +10 on update**: `{ ...existingWish, likes: existingWish.likes + 10, updatedAt: serverTimestamp() }`
11. **Negative likes on update**: `{ ...existingWish, likes: -1, updatedAt: serverTimestamp() }`
12. **Malformed wishId / delete attempt**: `doc(db, "wishes", "bad id with spaces!")` or `deleteDoc(...)`
