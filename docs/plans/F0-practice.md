# Plan F0 — Practice

_Status: Approved (2026-12-08)_

## Summary
This is a practice plan for testing `/feature-loop`. It has six small tasks, each adding one pure function under `app/api/src/practice/` with a Vitest unit test. Nothing else in the app changes, and no database, route or web code is involved.

## Stack and conventions
- **Back end:** Node.js (LTS) + TypeScript (`strict`), in `app/api/`. Tests as `*.test.ts` next to the code. Unit test command: `npm test` (`vitest run`). Type check: `npm run typecheck`.
- **Libraries:** none new.
- Each test names its acceptance criterion by full ID, for example `it('F0.AC1 ...', …)`.
- Functions are pure: no clock, no I/O, no shared state.

## Tasks

### F0.T1 — Greeting
- **Builds:** `greet(name)` returns `"Hello, <name>!"`.
- **Proves:** F0.AC1
- **Depends on:** none
- **Files:** `app/api/src/practice/greet.ts`, `app/api/src/practice/greet.test.ts`
- **Steps:**
  1. Write `greet(name: string): string` in `greet.ts`, returning `Hello, ${name}!`.
  2. Write the unit test in `greet.test.ts`.
- **Tests:** `F0.AC1`: `greet("Sam")` returns `"Hello, Sam!"`. Fakes: none (pure function).
- **Done when:** `npm test` and `npm run typecheck` pass in `app/api`.
- **Needs person review:** no
- **Commit:** `F0.T1: Add greeting function`

### F0.T2 — Add
- **Builds:** `add(a, b)` returns `a + b` for two numbers.
- **Proves:** F0.AC2
- **Depends on:** F0.T1
- **Files:** `app/api/src/practice/add.ts`, `app/api/src/practice/add.test.ts`
- **Steps:**
  1. Write `add(a: number, b: number): number` in `add.ts`.
  2. Write the unit test in `add.test.ts`.
- **Tests:** `F0.AC2`: `add(2, 3)` returns `5`, and `add(-1, 1)` returns `0`. Fakes: none.
- **Done when:** `npm test` and `npm run typecheck` pass in `app/api`.
- **Needs person review:** no
- **Commit:** `F0.T2: Add add function`

### F0.T3 — Multiply
- **Builds:** `multiply(a, b)` returns `a * b` for two numbers.
- **Proves:** F0.AC3
- **Depends on:** F0.T2
- **Files:** `app/api/src/practice/multiply.ts`, `app/api/src/practice/multiply.test.ts`
- **Steps:**
  1. Write `multiply(a: number, b: number): number` in `multiply.ts`.
  2. Write the unit test in `multiply.test.ts`.
- **Tests:** `F0.AC3`: `multiply(3, 4)` returns `12`, and `multiply(5, 0)` returns `0`. Fakes: none.
- **Done when:** `npm test` and `npm run typecheck` pass in `app/api`.
- **Needs person review:** no
- **Commit:** `F0.T3: Add multiply function`

### F0.T4 — Subtract
- **Builds:** `subtract(a, b)` returns `a - b` for two numbers.
- **Proves:** F0.AC4
- **Depends on:** F0.T3
- **Files:** `app/api/src/practice/subtract.ts`, `app/api/src/practice/subtract.test.ts`
- **Steps:**
  1. Write `subtract(a: number, b: number): number` in `subtract.ts`.
  2. Write the unit test in `subtract.test.ts`.
- **Tests:** `F0.AC4`: `subtract(10, 4)` returns `6`, and `subtract(2, 5)` returns `-3`. Fakes: none.
- **Done when:** `npm test` and `npm run typecheck` pass in `app/api`.
- **Needs person review:** no
- **Commit:** `F0.T4: Add subtract function`

### F0.T5 — Max
- **Builds:** `max(a, b)` returns the larger of two numbers.
- **Proves:** F0.AC5
- **Depends on:** F0.T4
- **Files:** `app/api/src/practice/max.ts`, `app/api/src/practice/max.test.ts`
- **Steps:**
  1. Write `max(a: number, b: number): number` in `max.ts`.
  2. Write the unit test in `max.test.ts`.
- **Tests:** `F0.AC5`: `max(3, 7)` returns `7`, `max(7, 3)` returns `7`, and `max(-2, -9)` returns `-2`. Fakes: none.
- **Done when:** `npm test` and `npm run typecheck` pass in `app/api`.
- **Needs person review:** no
- **Commit:** `F0.T5: Add max function`

### F0.T6 — Is even
- **Builds:** `isEven(n)` returns `true` when the integer `n` is divisible by 2, otherwise `false`.
- **Proves:** F0.AC6
- **Depends on:** F0.T5
- **Files:** `app/api/src/practice/isEven.ts`, `app/api/src/practice/isEven.test.ts`
- **Steps:**
  1. Write `isEven(n: number): boolean` in `isEven.ts`.
  2. Write the unit test in `isEven.test.ts`.
- **Tests:** `F0.AC6`: `isEven(4)` returns `true`, `isEven(7)` returns `false`, and `isEven(0)` returns `true`. Fakes: none.
- **Done when:** `npm test` and `npm run typecheck` pass in `app/api`.
- **Needs person review:** no
- **Commit:** `F0.T6: Add isEven function`

## Decisions log
- 2026-12-08: Plan created as Draft for practicing `/feature-loop` (six tasks, F0.T1 to F0.T6). Approval is pending from the user.
