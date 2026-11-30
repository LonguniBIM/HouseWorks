# Slices S1+ TypeScript, ESLint & Vitest Gate Profile (`HouseWorks`)

Apply these constraints into `tsconfig.json` and `eslint.config.js` (at repo root and/or `frontend/` and `worker/`) when scaffolding S1+:

## 1. `tsconfig.json` (`compilerOptions`)
- `"strict": true`
- `"noUncheckedIndexedAccess": true`
- `"exactOptionalPropertyTypes": true`
- `"noImplicitOverride": true`
- `"noFallthroughCasesInSwitch": true`
- `"noUnusedLocals": true`
- `"noUnusedParameters": true`

## 2. ESLint Enforcement Rules (`eslint.config.js`)
- Ban `@ts-ignore` / `@ts-expect-error` / `eslint-disable` without `EXEMPT(<reason>, expires=YYYY-MM-DD, approved=<owner>)` (also enforced by `arch_check.py SLOP-001`).
- Ban importing `@supabase/supabase-js` inside `frontend/src/` (`ARCH-003` same-origin Worker gateway boundary per `ED-06`).
- Ban `react`, `react-dom`, `@supabase/supabase-js`, `cloudflare:workers`, `fetch`, and `localStorage` inside pure `CALC` domain modules (`packages/domain/**` or `**/domain/**`, `ARCH-001`).
- Ban `SUPABASE_SERVICE_ROLE_KEY`, `CHILD_PIN_PEPPER`, `PIN_PEPPER`, `DATABASE_URL`, and `localStorage`/`sessionStorage` token/PIN/photo storage in browser code (`SEC-001`).
- Ban `getPublicUrl` or `public: true` on evidence buckets and service-worker caching of `/api/evidence` or `/storage/v1/object` (`SEC-002`).
- Ban naive local wall-clock methods (`.getHours()`, `.getDate()`, `.getDay()`, `.toLocaleDateString()` without `timeZone`) in domain/worker scheduling/streak code (`ARCH-002`, `ED-01`).

## 3. Required `package.json` Scripts
```json
{
  "scripts": {
    "typecheck": "tsc --noEmit",
    "lint": "eslint . --max-warnings 0",
    "test": "vitest run",
    "build": "vite build"
  }
}
```
`harness/scripts/build_verifier.py` automatically detects `package.json` (root, `frontend/`, and/or `worker/`) and runs `typecheck`, `lint`, `build`, and JSON-validated `test` (`numTotalTests >= 1`).
