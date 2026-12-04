# Supabase migration reconciliation — 2026-12-04

## Status: deployment blocked

Do not run `supabase db push`, `supabase migration repair`, or reset either hosted project from this branch until this inventory is reconciled and reviewed.

This document is based on a read-only comparison of the repository branch and the two connected hosted projects on 2026-12-04.

## Inventory

| Source | Recorded migrations | Version range |
|---|---:|---|
| Repository `supabase/migrations` | 74 SQL files | mixed three-digit and 14-digit prefixes |
| Production `hxjwibtpxgpdxemqqwjh` | 54 | 20261030113751–20261112093420 |
| QA `laneosajzwskktschhex` | 145 | 20261106092817–20261204141026 |

Repository files split into:
- 55 files with three-digit prefixes (for example `001_schema.sql`).
- 21 files with 14-digit timestamp prefixes.
- Duplicate three-digit version prefixes: `005`, `015`, `016`, and `034`.

The three-digit files do not match the timestamp-based versions recorded by either hosted project. Supabase CLI may treat these as unapplied local migrations. The timestamped subset is also incomplete relative to both hosted histories. Therefore, a normal push from this repository is not a safe synchronization strategy.

## Review-only files still in the active migrations directory

- `013_super_admin_rbac_foundation.sql`
- `014_staff_rbac_enforcement_and_management.sql`

Their comments explicitly say they are not to be executed / are for review only. Comments do not prevent the CLI from applying a SQL file. The hosted projects already have timestamped RBAC migrations, so these numbered files must not be blindly applied.

## Current hosted-state observations

- The production project has 54 recorded migrations and currently ends at `20261112093420`.
- QA has 145 recorded migrations and currently ends at `20261204141026`.
- QA contains newer AZUL payment, wallet and support functionality that production does not yet have.
- The current `admin_set_user_role` definitions queried in both projects require super-admin authorization for granting or revoking administrator role. Do not replay the older numbered RBAC scripts to "fix" this.
- QA's AZUL reconciliation admin RPCs currently have unnecessary EXECUTE grants for `anon`; a separate guarded migration has been added to this branch. It has not been applied to either hosted project.

## Edge Function source drift

A read-only inventory of hosted Edge Functions found:
- Production: 3 active functions — `auto-assign-booking`, `dispatch-notifications`, and `booking-route-eta`.
- QA: 9 active functions. In addition to the 3 shared functions, QA has `support-refund`, `support-admin-draft`, `support-chat`, `stripe-create-payment-intent`, `stripe-create-checkout-session`, and `stripe-webhook`.
- The repository currently contains only the 3 shared function directories under `supabase/functions`. The 6 QA-only deployed functions have no corresponding source directories in this branch.
- No AZUL checkout / callback Edge Function is currently deployed in either project or present in the repository. QA has AZUL-related database migrations and RPCs, but that is not a complete hosted checkout integration.

Treat the QA-only functions as deployed artifacts, not reproducible source. Before further changes, export and review their full source, dependencies, environment-variable names, and deployment settings; then bring reviewed code under version control. Do not copy Stripe-specific functions into production while AZUL remains the documented initial provider.

## Required reconciliation procedure

1. Freeze hosted migration writes from this branch.
2. Export each project's complete migration history and schema snapshot independently.
3. Build a reviewed mapping from each repository SQL file to the exact hosted migration version and checksum / resulting schema change.
4. Identify files that are obsolete, already represented by hosted migrations, or review-only. Preserve their contents in an archive outside the active migrations directory before changing paths.
5. Reconstruct a canonical timestamped baseline for local development without pretending that one hosted project is the source of truth for the other.
6. Reconcile QA-only features (AZUL, Stripe experiments, wallet, support) into explicit product decisions and a staged production rollout.
7. Validate the resulting migration sequence against clean local databases and disposable QA clones.
8. Only then propose a separately reviewed QA migration and, after QA acceptance, a production rollout.

## Safety constraints

- No migration was executed while preparing this inventory.
- No hosted schema, row, auth setting, secret, Edge Function, or payment configuration was modified.
- Do not use `migration repair` to make the version lists appear aligned; it changes migration bookkeeping, not the actual schema.
- Do not copy QA's complete migration history into production as a bulk operation.
