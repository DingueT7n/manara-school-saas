# Architecture and tenant isolation

## Control plane vs school plane

The control database stores `Tenant`, `Membership`, login selection/challenge throttling, and Phase 6 subscription/flag metadata. School tables contain accounts and domain records. `tenancy.router.Router` routes `school` models only when a tenant is bound. Every school operation starts an outer transaction on its selected alias through `tenancy.context`; `set_config('school.tenant_id', ..., true)` makes the selector transaction-local, so pooling does not preserve it after commit or rollback.

| Boundary | Shared placement | Dedicated placement |
|---|---|---|
| Database | One physical database for multiple schools | One physical database reserved for one school |
| Data isolation | Forced row-level security, tenant UUID constraints | Same RLS and tenant constraints plus separate login/database |
| Runtime role | Restricted shared-node role | Restricted dedicated-node role |
| Schema | Same Django models and migrations | Same Django models and migrations |

The shared application login is trusted infrastructure: PostgreSQL custom settings are not a security boundary against an attacker who obtains that login or can execute arbitrary SQL. Control-plane tables are accessible to the trusted runtime according to explicit grants; governance API queries filter on the verified school UUID. Never expose database credentials to browser clients.

## Request lifecycle

```mermaid
sequenceDiagram
 participant C as Client
 participant A as Django API
 participant R as Control registry
 participant D as Selected school database
 C->>A: Bearer JWT + optional school selector
 A->>R: Resolve active placement and membership
 A->>D: Verify account and session
 A->>A: Compare path/header/host selectors
 A->>D: BEGIN and set tenant context
 A->>D: Recheck account/session and execute domain operation
 D-->>A: RLS-scoped results
 A->>D: COMMIT or ROLLBACK
 A-->>C: API response
```

## Concurrency and transfer

School operations hold a shared advisory transaction lock; data-transfer maintenance takes the exclusive form before comparing and restoring a snapshot. Attendance operations additionally serialize competing edits and compare per-record revisions. The transfer tooling verifies a target baseline and read-back, but cannot prove the converter captured every legacy field. The original runbook describes staging replay and rollback limitations.

## Deliberate design decisions

- Retain the supplied hybrid placement instead of replacing it with schema-per-tenant or SQLite.
- Keep operator credentials separate from web credentials; Phase 6b introduces a separately credentialed platform process for authorized governance writes; database provisioning stays in maintenance CLI commands.
- Do not use a school Admin token as a platform administrator token. See [the platform trust boundary](phase-6b-platform.md).
- Preserve the original frontend API surface and clearly track missing routes rather than returning fake success responses.
- Use live PostgreSQL in tests because SQLite cannot validate PostgreSQL RLS, advisory locks or role grants.
