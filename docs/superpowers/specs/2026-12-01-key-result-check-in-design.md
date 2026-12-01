# Key Results & Check-ins — Design

Date: 2026-12-01. Tables `key_result` and `key_result_check_in` already exist (migration `0005_add_okr_tables.sql`); no schema change is needed.

## Decisions (agreed with the user)

1. **Managing KRs** (create, edit, change status, delete) uses the objective's rules: whoever passes `canManageObjective` for the KR's objective.
2. **Check-in** is allowed for the KR's owner **or** anyone who may manage the objective.
3. **Check-in window:** objective `active` **and** cycle `active` **and** KR `active`. Otherwise 409.
4. **Health** is chosen by the person checking in: optional `health` on the check-in; when omitted the KR keeps its current health. Health is not stored per check-in (no history).

## Defaults (proposed by Claude, open to change at plan review)

- **Viewing** KRs and check-ins follows `canViewObjective`; invisible → 404 (`Key result not found` / `Objective not found`).
- **KR editing window:** objective `draft`/`active` and cycle `planning`/`active` (same as editing objectives). Only `active` KRs can be edited; delete is allowed in any KR status.
- **KR status:** forward only — `active → done | cancelled`; `done` and `cancelled` are final.
- **KR progress** = `(current − start) / (target − start) × 100`, clamped to 0–100, rounded to 2 decimals. Works for decreasing targets (target < start).
- **Weights are percentages** (0.01–100, required on create) of the objective's score. The non-cancelled KRs' weights must total exactly 100 to move the objective from draft to active (409 otherwise, so an objective without KRs cannot be activated). While draft they may total anything; `PUT /key-result/weights` replaces all of an objective's non-cancelled KR weights at once and must total 100 (also allowed while active). `GET /objective/:id` returns `totalWeight` and `weightsBalanced`.
- **Objective progress** = `Σ(KR progress × weight) ÷ Σ weight` over its non-deleted, non-cancelled KRs; 0 when there are none. With weights totalling 100 this is `Σ(KR progress × weight%)`; when a KR is cancelled or deleted (or added) the remaining weights count proportionally, so a full score is still 100%. Recomputed in the same transaction as every KR create / update / status change / delete / check-in.
- **Check-ins are append-only:** no edit or delete; a wrong value is corrected with a new check-in. Values may go down or past the target.
- **startValue** can only change while the KR has no check-ins (409 afterwards). `target ≠ start` (400). `weight > 0`.
- **KR owner** defaults to the objective's owner; must be an active user; for department/individual objectives the owner must belong to the objective's department (so they can see it).
- No limit on the number of KRs per objective.

## API

| Method | Path                                                                          | Who                                                 |
| ------ | ----------------------------------------------------------------------------- | --------------------------------------------------- |
| GET    | `/api/v1/objective/:id` (existing; now includes `keyResults`)                 | can view objective                                  |
| POST   | `/api/v1/key-result` (`objectiveId` in body)                                  | can manage objective                                |
| GET    | `/api/v1/key-result/:id`                                                      | can view objective                                  |
| PUT    | `/api/v1/key-result/:id`                                                      | can manage objective                                |
| PUT    | `/api/v1/key-result/weights` (`objectiveId` + all weights in body, total 100) | can manage objective                                |
| PATCH  | `/api/v1/key-result/:id/status`                                               | can manage objective                                |
| DELETE | `/api/v1/key-result/:id`                                                      | can manage objective                                |
| GET    | `/api/v1/key-result/:id/check-in`                                             | can view objective (paged, newest first by default) |
| POST   | `/api/v1/key-result/:id/check-in`                                             | KR owner or can manage objective                    |

`POST .../check-in` body `{ value, confidence?, note?, health? }` returns `{ checkIn, keyResult, objectiveProgress }`. `DELETE /key-result/:id` returns `{ id, objectiveProgress }`. KR responses carry a derived `progress` (0–100).

KRs are listed by embedding them in the objective detail: `GET /objective/:id` returns the objective plus `keyResults` (non-deleted, oldest first, unpaged — an objective has only a few). There is no separate list route. `GET /objective/` (list), `PUT /objective/:id` and `PATCH /objective/:id/status` keep returning the plain objective; the list relies on the cached `progress`.

## Concurrency

Every transaction that changes a KR or its check-ins first locks the objective row (`SELECT … FOR UPDATE`), then the KR row. This serialises progress recomputation per objective (two check-ins on different KRs of one objective cannot leave a stale `objective.progress`) and fixes the lock order so they cannot deadlock. `previousValue` is read from the locked KR row.
