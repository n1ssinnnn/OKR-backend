# Key Results & Check-ins Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users create and manage key results under an objective and record check-ins that update KR values, KR health and the objective's cached progress.

**Architecture:** Follows the existing router → service → repository → Drizzle flow. Pure progress math and access rules live in small functions covered by `bun test`; two new services (`KeyResultService`, `CheckInService`) do all writes inside one transaction that locks the objective row, then the KR row, and recomputes `objective.progress`.

**Tech Stack:** Bun, Elysia (TypeBox `t`), Drizzle ORM (postgres-js), PostgreSQL. No schema change or migration.

**Spec:** `docs/superpowers/specs/2026-12-01-key-result-check-in-design.md`

## Global Constraints

- Follow `CLAUDE.md`: services wrap work in try/catch and use the existing `toServiceError` pattern; repos accept `executor: DbOrTx = db`; new services/repos are wired in `app/src/service-di.ts`.
- Optional enum fields in **query** params use `optionalEnum` (see `app/src/requests/objective.ts`); body fields may use `t.Optional(t.UnionEnum(...))`.
- Prettier: single quotes, semicolons, 2-space indent, width 100. Run `bun run format` before each commit.
- Numeric limits from the schema: values `numeric(14,4)` → request bounds `minimum: -9999999999, maximum: 9999999999`; `weight` `numeric(5,2)` → `exclusiveMinimum: 0, maximum: 999.99`; `confidence` integer 1–10.
- Not visible → 404, never 403 (do not reveal existence). Lock order in every write transaction: objective row, then KR row.
- Error messages are English, matching existing services.
- Typecheck command: `bunx tsc --noEmit -p .` (must print nothing).
- Manual API tests run against the **local** DB only: from `app/`, `bun --env-file ../.env.local src/index.ts` (port 3001; check nothing else listens on it).

## Review Focus

1. **Concurrent check-ins on two KRs of one objective** → `objective.progress` must equal the weighted average of both new values (objective row locked first). Test: Task 4 Step 6 (parallel curl).
2. **Decreasing targets and out-of-range values** (target < start; value past target; value behind start) → KR progress clamped to 0–100, never negative or >100. Test: Task 1 Step 1.
3. **Deleted / invisible KR or objective** (KR soft-deleted, objective soft-deleted, employee of another department) → 404, not 500/403. Test: Task 3 Step 7 and Task 4 Step 6.
4. **Invalid edits that the DB would reject** (target = start, startValue change after a check-in) → 400 / 409 with a message, not a 500 from a CHECK constraint. Test: Task 3 Step 7.
5. **All KRs cancelled or deleted** → objective progress 0, no division by zero. Test: Task 1 Step 1.

---

### Task 1: Progress math, check-in access rule, shared cycle constant

**Files:**

- Create: `packages/services/key-result-progress.ts`
- Create: `packages/services/key-result-progress.test.ts`
- Create: `packages/services/objective-access.test.ts`
- Modify: `packages/services/objective-access.ts` (append)
- Modify: `packages/domains/entities/cycle.ts` (add constant)
- Modify: `packages/services/objective-service.ts:30-31` (import the constant instead of the local one)
- Modify: `package.json` (add `"test": "bun test"`)

**Interfaces:**

- Produces:
  - `keyResultProgress(kr: Pick<KeyResult, 'startValue' | 'targetValue' | 'currentValue'>): number` — 0–100, 2 decimals
  - `objectiveProgress(krs: Pick<KeyResult, 'startValue' | 'targetValue' | 'currentValue' | 'weight' | 'status'>[]): number` — weighted average excluding `cancelled`, 0 when empty, 2 decimals
  - `canCheckIn(actor: Actor, objective: ManagedTarget, keyResult: Pick<KeyResult, 'ownerId'>): boolean`
  - `assertCanCheckIn(actor, objective, keyResult): void` — throws `Errors.Forbidden('Only the key result owner or people who manage its objective can check in')`
  - `OPEN_CYCLE_STATUSES: readonly CycleStatus[] = ['planning', 'active']` exported from `packages/domains/entities/cycle.ts`

- [ ] **Step 1: Write the failing tests** in `packages/services/key-result-progress.test.ts` (`import { describe, expect, test } from 'bun:test'`)

```ts
const kr = (startValue: number, targetValue: number, currentValue: number) => ({
  startValue,
  targetValue,
  currentValue,
});

test('increasing target', () => expect(keyResultProgress(kr(0, 200, 50))).toBe(25));
test('decreasing target', () => expect(keyResultProgress(kr(50, 10, 30))).toBe(50));
test('past target clamps to 100', () => expect(keyResultProgress(kr(0, 100, 150))).toBe(100));
test('behind start clamps to 0', () => expect(keyResultProgress(kr(50, 10, 60))).toBe(0));
test('rounds to 2 decimals', () => expect(keyResultProgress(kr(0, 3, 1))).toBe(33.33));

const w = (current: number, weight: number, status = 'active') =>
  ({ startValue: 0, targetValue: 100, currentValue: current, weight, status }) as const;

test('weighted average', () => expect(objectiveProgress([w(100, 1), w(0, 3)])).toBe(25));
test('cancelled KRs excluded', () =>
  expect(objectiveProgress([w(80, 1), w(0, 5, 'cancelled')])).toBe(80));
test('done KRs count at their real progress', () =>
  expect(objectiveProgress([w(60, 1, 'done')])).toBe(60));
test('no KRs → 0', () => expect(objectiveProgress([])).toBe(0));
test('only cancelled → 0', () => expect(objectiveProgress([w(90, 1, 'cancelled')])).toBe(0));
```

And in `packages/services/objective-access.test.ts`, `canCheckIn` cases (build `Actor` with `id`, `role`, `departmentId`):

- employee who owns the KR on a department objective → `true`
- employee, not KR owner, same department → `false`
- manager of the objective's department, not KR owner → `true`
- executive on an `individual` objective, not KR owner → `false`
- admin → `true`

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test packages/services`
Expected: FAIL — module `./key-result-progress` not found / `canCheckIn` is not exported.

- [ ] **Step 3: Implement** `keyResultProgress`, `objectiveProgress` in `key-result-progress.ts`; `canCheckIn` / `assertCanCheckIn` in `objective-access.ts` (`kr.ownerId === actor.id || canManageObjective(actor, objective)`); move `OPEN_CYCLE_STATUSES` to `entities/cycle.ts` and import it in `objective-service.ts`; add the `test` script. Round with `Math.round(x * 100) / 100`.

- [ ] **Step 4: Run tests and typecheck**

Run: `bun test packages/services && bunx tsc --noEmit -p .`
Expected: all tests PASS; tsc prints nothing.

- [ ] **Step 5: Commit**

```bash
git add package.json packages/services/key-result-progress.ts packages/services/key-result-progress.test.ts packages/services/objective-access.ts packages/services/objective-access.test.ts packages/domains/entities/cycle.ts packages/services/objective-service.ts
git commit -m "feat: key result progress math and check-in access rule"
```

---

### Task 2: Entities, DTOs and repositories

**Files:**

- Modify: `packages/domains/entities/key-result.ts`
- Modify: `packages/domains/dto/key-result.ts`
- Modify: `packages/domains/dto/objective.ts` (add `ObjectiveDetail`)
- Modify: `packages/repositories/key-result-repo.ts`
- Create: `packages/repositories/key-result-check-in-repo.ts`
- Modify: `packages/repositories/objective-repo.ts`

**Interfaces:**

- Consumes: `keyResultProgress` (Task 1).
- Produces:
  - Entities: `KeyResult` gains `progress: number` (derived in the repo's row mapper with `keyResultProgress`). `KeyResultCheckIn` gains `authorName: string`. Export `KEY_RESULT_STATUS_TRANSITIONS: Record<KeyResultStatus, readonly KeyResultStatus[]> = { active: ['done', 'cancelled'], done: [], cancelled: [] }`.
  - DTOs (replace the existing two types; `keyResultId` comes from the path, `objectiveId` from the create body):
    - `CreateKeyResultRequest = { objectiveId: string; title: string; details?: string; metricType?: MetricType; unit?: string; startValue?: number; targetValue: number; weight?: number; ownerId?: string }`
    - `UpdateKeyResultRequest = { title: string; details: string | null; metricType: MetricType; unit: string | null; startValue: number; targetValue: number; weight: number; ownerId: string }` (full PUT; blank `details`/`unit` → null)
    - `CreateCheckInRequest = { value: number; confidence?: number; note?: string; health?: KeyResultHealth }`
    - `CheckInResult = { checkIn: KeyResultCheckIn; keyResult: KeyResult; objectiveProgress: number }`
    - `DeleteKeyResultResult = { id: string; objectiveProgress: number }`
    - In `dto/objective.ts`: `ObjectiveDetail = Objective & { keyResults: KeyResult[] }`
  - `KeyResultRepository` (all non-deleted only, all take `executor: DbOrTx = db`):
    - `create(input: NewKeyResult, createdBy: string, executor?): Promise<KeyResult>` where `NewKeyResult = { objectiveId; title; details: string | null; metricType; unit: string | null; startValue; targetValue; weight; ownerId }` (currentValue = startValue)
    - `findById(id, executor?): Promise<KeyResult | null>`
    - `findByIdForUpdate(id, tx: Tx): Promise<KeyResult | null>` — `.for('update')`
    - `findByObjectiveId(objectiveId, executor?): Promise<KeyResult[]>` — ordered `createdAt asc, id asc`
    - `update(id, changes: Omit<NewKeyResult, 'objectiveId'>, updatedBy, executor?): Promise<KeyResult>`
    - `updateStatus(id, from: KeyResultStatus, to: KeyResultStatus, updatedBy, executor?): Promise<KeyResult | null>` — `null` when the row is no longer in `from`
    - `applyCheckIn(id, currentValue: number, health: KeyResultHealth | undefined, updatedBy, executor?): Promise<KeyResult>`
    - `softDelete(id, deletedBy, executor?): Promise<boolean>`
    - keep `softDeleteByObjectiveId`
  - `KeyResultCheckInRepository`:
    - `create(input: { keyResultId; previousValue; value; confidence: number | null; note: string | null }, createdBy, executor?): Promise<KeyResultCheckIn>`
    - `findByKeyResultId(keyResultId, paging: PagingParams, orderDirection: OrderDirection, executor?): Promise<PagingResult<KeyResultCheckIn>>` — joins `user` for `authorName`, orders `createdAt` then `id asc` (copy the shape of `ObjectiveCommentRepository.findByObjectiveId`)
    - `existsForKeyResult(keyResultId, executor?): Promise<boolean>`
  - `ObjectiveRepository`:
    - `findByIdForUpdate(id, tx: Tx): Promise<Objective | null>` — non-deleted, `.for('update')`
    - `updateProgress(id, progress: number, executor?): Promise<void>`

- [ ] **Step 1: Write the entity/DTO changes and repository methods listed above.**

- [ ] **Step 2: Typecheck**

Run: `bunx tsc --noEmit -p .`
Expected: no output.

- [ ] **Step 3: Run unit tests (unchanged, must still pass)**

Run: `bun test`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
bun run format
git add packages/domains packages/repositories
git commit -m "feat: key result and check-in repositories"
```

---

### Task 3: KeyResultService, KR routes (CRUD + status)

**Files:**

- Create: `packages/services/key-result-service.ts`
- Create: `app/src/requests/key-result.ts`
- Create: `app/src/routers/key-result-route.ts`
- Modify: `packages/services/objective-service.ts` (`getObjectiveById` embeds `keyResults`)
- Modify: `app/src/service-di.ts`
- Modify: `app/src/index.ts:40` (`.use(keyResultRoute)` after `objectiveRoute`)
- Modify: `CLAUDE.md` (one bullet: KR management uses `canManageObjective`; check-in = KR owner or manager; progress recomputed per write with objective row locked first)

**Interfaces:**

- Consumes: Task 1 (`objectiveProgress`, `OPEN_CYCLE_STATUSES`, `assertCanManageObjective`, `canViewObjective`), Task 2 repos and DTOs.
- Produces:
  - `recalculateObjectiveProgress(objectiveId: string, keyResultRepo: KeyResultRepository, objectiveRepo: ObjectiveRepository, tx: Tx): Promise<number>` exported from `key-result-progress.ts` (reads `findByObjectiveId` in `tx`, `objectiveProgress`, `updateProgress`, returns the value)
  - `class KeyResultService { constructor(keyResultRepo, checkInRepo: KeyResultCheckInRepository, objectiveRepo, cycleRepo, userRepo) }` with:
    - `getKeyResultById(id: string, actor: Actor): Promise<KeyResult>`
    - `createKeyResult(input: CreateKeyResultRequest, actor: Actor): Promise<KeyResult>` — served by `POST /key-result`; the objective comes from `input.objectiveId` (missing, deleted or not visible → `NotFound('Objective not found')`)
    - `updateKeyResult(id: string, input: UpdateKeyResultRequest, actor: Actor): Promise<KeyResult>`
    - `changeKeyResultStatus(id: string, status: KeyResultStatus, actor: Actor): Promise<KeyResult>`
    - `deleteKeyResult(id: string, actor: Actor): Promise<DeleteKeyResultResult>`
  - `ObjectiveService.getObjectiveById(id: string, actor: Actor): Promise<ObjectiveDetail>` — after the existing visibility check, adds `keyResults: await this.keyResultRepo.findByObjectiveId(id)` (oldest first, unpaged). No other `ObjectiveService` method changes its return type.
  - Request schemas in `app/src/requests/key-result.ts`: `keyResultIdParams`, `createKeyResultRequest` (includes `objectiveId: requiredText`; define `requiredText` like `app/src/requests/objective.ts`), `updateKeyResultRequest`, `changeKeyResultStatusRequest` (`{ status: t.UnionEnum(KEY_RESULT_STATUSES) }`), and (for Task 4) `listCheckInsQuery` = paging without `orderBy`, `createCheckInRequest`.

Rules each write method enforces, in this order, inside `db.transaction`:

1. `objectiveRepo.findByIdForUpdate` → missing or `!canViewObjective` → `NotFound('Objective not found')`. For methods taking a KR id: first `keyResultRepo.findById` (missing → `NotFound('Key result not found')`), then lock its objective, then `findByIdForUpdate` the KR.
2. `assertCanManageObjective(actor, objective)`.
3. Objective status in `OPEN_OBJECTIVE_STATUSES` else `Conflict('Objective is <status> and its key results can no longer be changed')`; cycle status in `OPEN_CYCLE_STATUSES` else `Conflict('Cycle is <status>; key results can no longer be changed')`.
4. Update only: KR status must be `active` else `Conflict('Key result is <status> and can no longer be edited')`; `startValue` changed and `checkInRepo.existsForKeyResult` → `Conflict('startValue cannot change after the first check-in')`.
5. Create/update: `targetValue === startValue` → `BadRequest('targetValue must differ from startValue')`. Owner: `userRepo.findById(ownerId ?? objective.ownerId)` missing → `BadRequest('Owner not found')`; objective has a department and owner's `departmentId` differs → `BadRequest('The key result owner must belong to the objective department')`.
6. Status: not in `KEY_RESULT_STATUS_TRANSITIONS[current]` → `Conflict('Cannot change status from X to Y; …')` (same wording style as `ObjectiveService.changeObjectiveStatus`).
7. Write, then `recalculateObjectiveProgress` in the same `tx`.

`getKeyResultById` needs no transaction: load objective with `findById`, check `canViewObjective`, 404 otherwise.

- [ ] **Step 1: Implement `recalculateObjectiveProgress`, `KeyResultService`, requests, routes and DI.** Routes return the service result directly, like `objective-route.ts`.

- [ ] **Step 2: Typecheck and unit tests**

Run: `bunx tsc --noEmit -p . && bun test`
Expected: no tsc output; tests PASS.

- [ ] **Step 3: Start the API on the local DB**

Run (from `app/`, background): `bun --env-file ../.env.local src/index.ts`
Expected: listening on 3001; `GET http://localhost:3001/openapi` lists the new Key Result routes.

- [ ] **Step 4: Sign in and prepare data**

`curl -c /tmp/okr.jar -H 'content-type: application/json' -d '{"email":"…","password":"…"}' localhost:3001/api/v1/auth/sign-in` with the local admin from `db:create-admin:local`. Use an existing `active` cycle and create an `active` department objective (via `/api/v1/objective` + `/status`), or reuse one.

- [ ] **Step 5: Happy path**

- `POST /api/v1/key-result` `{"objectiveId":"<id>","title":"Signups","targetValue":200}` → 200, `startValue 0`, `currentValue 0`, `progress 0`, `ownerId` = objective owner.
- Second KR `{"title":"Bugs","startValue":50,"targetValue":10,"weight":3}` → 200.
- `GET /api/v1/objective/:id` → `keyResults` holds both, oldest first, each with `progress`; objective `progress 0`.
- `GET /api/v1/objective/` → items have no `keyResults` field.
- `PUT /api/v1/key-result/:krId` full body with `targetValue 100` → 200.
- An objective with no KRs: `GET /api/v1/objective/:id` → `keyResults: []`.

- [ ] **Step 6: Status and delete**

- `PATCH /api/v1/key-result/:krId/status` `{"status":"cancelled"}` → 200; again with `{"status":"active"}` → 409.
- `DELETE /api/v1/key-result/:krId` → `{ id, objectiveProgress }`; `GET` it → 404; it is gone from `GET /api/v1/objective/:id` `keyResults`.

- [ ] **Step 7: Error cases (Review Focus 3, 4)**

- create with `targetValue` = `startValue` → 400 `targetValue must differ from startValue`.
- `weight: 0` → 422 (schema), `targetValue: 1e12` → 422.
- signed in as an employee of another department: `GET /api/v1/key-result/:id` of a department objective → 404; as an employee of the same department (not manager): `POST /api/v1/key-result` → 403.
- `POST /api/v1/key-result` with an unknown `objectiveId` → 404 `Objective not found`; without `objectiveId` → 422.
- KR of a soft-deleted objective → 404.

- [ ] **Step 8: Commit**

```bash
bun run format
git add packages/services app/src CLAUDE.md
git commit -m "feat: key result management endpoints"
```

---

### Task 4: CheckInService and check-in routes

**Files:**

- Create: `packages/services/check-in-service.ts`
- Modify: `app/src/routers/key-result-route.ts` (`GET/POST /:id/check-in`)
- Modify: `app/src/service-di.ts`

**Interfaces:**

- Consumes: Task 1 `assertCanCheckIn`; Task 2 repos/DTOs; Task 3 `recalculateObjectiveProgress`, `listCheckInsQuery`, `createCheckInRequest`, `keyResultIdParams`.
- Produces: `class CheckInService { constructor(keyResultRepo, checkInRepo, objectiveRepo, cycleRepo) }` with
  - `getCheckIns(keyResultId: string, paging: PagingParams, orderDirection: OrderDirection, actor: Actor): Promise<PagingResult<KeyResultCheckIn>>`
  - `createCheckIn(keyResultId: string, input: CreateCheckInRequest, actor: Actor): Promise<CheckInResult>`

`createCheckIn` inside one `db.transaction`, in this order:

1. `keyResultRepo.findById` → missing → `NotFound('Key result not found')`; `objectiveRepo.findByIdForUpdate(kr.objectiveId)` → missing or not visible → `NotFound('Key result not found')`; `keyResultRepo.findByIdForUpdate` (re-check not deleted).
2. `assertCanCheckIn(actor, objective, kr)`.
3. Objective `active` else `Conflict('Check-ins need an active objective; it is <status>')`; cycle `active` else `Conflict('Check-ins need an active cycle; it is <status>')`; KR `active` else `Conflict('Key result is <status>; check-ins are closed')`.
4. `checkInRepo.create({ previousValue: locked.currentValue, value, confidence ?? null, note: trimmed or null })`, `keyResultRepo.applyCheckIn(id, value, input.health, actor.id)`, `recalculateObjectiveProgress`.

`createCheckInRequest`: `value: t.Number({ minimum: -9999999999, maximum: 9999999999 })`, `confidence: t.Optional(t.Integer({ minimum: 1, maximum: 10 }))`, `note: t.Optional(t.String({ maxLength: 2000 }))`, `health: t.Optional(t.UnionEnum(KEY_RESULT_HEALTHS))`.

- [ ] **Step 1: Implement `CheckInService`, the two routes and DI wiring.**

- [ ] **Step 2: Typecheck and unit tests**

Run: `bunx tsc --noEmit -p . && bun test`
Expected: no tsc output; tests PASS.

- [ ] **Step 3: Restart the API** (as in Task 3 Step 3).

- [ ] **Step 4: Happy path** (objective with KR A `0→100 w1` and KR B `50→10 w3`, both active)

- `POST /api/v1/key-result/:A/check-in` `{"value":40,"confidence":7,"note":"week 1","health":"at_risk"}` → `checkIn.previousValue 0`, `keyResult.currentValue 40`, `keyResult.health "at_risk"`, `keyResult.progress 40`, `objectiveProgress 10`.
- `POST …/:B/check-in` `{"value":30}` → `keyResult.progress 50`, `health` unchanged, `objectiveProgress 47.5`.
- `GET /api/v1/key-result/:A/check-in` → newest first, `authorName` set; `?orderDirection=asc` → oldest first.
- `PUT /api/v1/key-result/:A` changing `startValue` → 409 `startValue cannot change after the first check-in`.

- [ ] **Step 5: Window and permission errors**

- objective in `draft` → 409; KR `done` → 409.
- employee of the same department who is not the KR owner → 403; the KR owner (employee) → 200.
- `confidence: 11` → 422.

- [ ] **Step 6: Concurrency (Review Focus 1)**

Fire two check-ins at once, on A (`value 100`) and B (`value 10`):
`curl … :A/check-in & curl … :B/check-in & wait` then `GET /api/v1/objective/:id` → `progress 100` (A 100 w1, B 100 w3). Repeat three times with different values; the progress must always match the KRs' `progress` weighted average.

- [ ] **Step 7: Stop the API and commit**

```bash
bun run format
git add packages/services app/src
git commit -m "feat: key result check-ins"
```
