# Verification guide

## Backend

Run `python tests/verify.py` from `backend/` after installing `requirements-test.txt`. The process starts PostgreSQL on a temporary loopback port. To use an installed PostgreSQL distribution instead, set `PG_BINDIR` to the directory containing `initdb`, `pg_ctl` and `postgres`.

The launcher covers shared and dedicated placement, school and platform permissions, concurrent attendance writes, imports, rollback, scoped credentials, quotas and event delivery. It also exercises HTTP requests on loopback. Outbound webhook tests simulate the external receiver.

The dashboard regression test captures SQL inside an established school transaction with a known admin and date. Its ten-query limit covers the data read. Authentication, placement lookup, transaction setup and clock configuration are outside this measurement. Query counts alone do not predict response time on a production dataset.

## Client

From `frontend/`, run `pnpm install --frozen-lockfile`, then `pnpm test`, `pnpm --filter @school-saas/web test:activities` and `pnpm --filter @school-saas/web build`.

To check the built client, start the preview server from `frontend/`.

```sh
pnpm --filter @school-saas/web preview --host 127.0.0.1 --port 4173 --strictPort
```

In a second terminal at the repository root, use a Python virtual environment.

```sh
python -m pip install playwright
python -m playwright install chromium
python scripts/check_demo.py
```

The smoke test checks keyboard selection, subject filtering, horizontal overflow, the landing-page preview and navigation to the login form at 1360, 390 and 320 pixels. It also checks that the demo makes no fetch or XHR requests. Authenticated browser workflows require a running API and a test school.

## Deployment checks

Use synthetic accounts for local testing. Validate real schema compatibility, backups, tenant placement, webhook destinations and operational limits before deploying. Keep database exports, school photos and runtime credentials outside version control.
