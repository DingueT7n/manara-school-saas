# Local development

## Run the full stack

Requirements: Python 3.12, Docker with Compose (for PostgreSQL), Node.js 24 and Corepack/pnpm. Use a regular non-root user for integration tests. Commands below assume a POSIX shell and run from the repository root unless stated otherwise.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
python scripts/init_demo.py
docker compose --env-file .local/owner.env up -d --wait
```

Provision three schools, two on a shared database and one dedicated. The operator environment is restricted to this subshell; the API does not receive its credentials.

```bash
(
  set -a
  source .local/runtime.env
  source .local/owner.env
  set +a
  cd backend
  python manage.py bootstrap_registry --settings=config.maintenance
  python manage.py provision_school alpha shared --name 'Alpha School' --settings=config.maintenance
  python manage.py provision_school beta shared --name 'Beta School' --settings=config.maintenance
  python manage.py provision_school gamma dedicated --name 'Gamma School' --settings=config.maintenance
  python manage.py governance plan BASIC Basic --price 10.00 --max-users 50 --settings=config.maintenance
  python manage.py governance subscribe alpha BASIC --settings=config.maintenance
  python manage.py governance flag alpha reports on --settings=config.maintenance
)
```

Start the API with runtime settings only. Create an owner for each school with the password prompt (use a different synthetic email per school, or the same email and password to demonstrate tenant selection).

```bash
(
  set -a
  source .local/runtime.env
  set +a
  unset SCHOOL_OWNER SCHOOL_OWNER_PASSWORD
  cd backend
  python manage.py create_school_admin alpha alpha-admin@example.test
  python manage.py create_school_admin beta beta-admin@example.test
  python manage.py create_school_admin gamma gamma-admin@example.test
  python manage.py runserver 127.0.0.1:8000
)
```

Start the web client in a second terminal from the repository root.

```bash
cd frontend
corepack enable
pnpm install --frozen-lockfile
cp apps/web/.env.example apps/web/.env.local
pnpm --filter @school-saas/web dev
```

Open [http://localhost:3000/login](http://localhost:3000/login). Log in using the synthetic account created above. Try creating a group and student, then switch to another school by logging in with its separate account. The same student code may exist in both schools without sharing the underlying record.

### Start the platform control plane

Phase 6b runs a separate Django service on port 8001, with its own PostgreSQL role and signing secret. See the [platform setup and contract coverage](phase-6b-platform.md) to create a synthetic platform administrator and exercise the APIs. Vite routes `/api/platform/` to this service; it never shares school runtime or owner credentials.

### Run the local outbox worker

Use the runtime environment from the API setup above in a separate terminal, then from `backend/` run `python manage.py run_outbox --once` for a bounded pass or `python manage.py run_outbox` for continuous polling. See [Phase 8a](phase-8a-local-outbox.md) for node upgrades, retry behavior, diagnostics and the synthetic demo. Do not supply owner or platform secrets to the worker.

### Run the webhook worker (opt-in)

See [Phase 8b — webhooks](phase-8b-webhooks.md) for node upgrades, separate secret encryption key, exact HTTPS host allowlist, signed ingress and synthetic test delivery. The worker is disabled unless explicitly configured; run `python manage.py run_webhooks --once` from `backend/` under the runtime credentials. Phase 8c can additionally send explicitly opted-in aggregate quota alerts; private identity events are never forwarded.

### Run quota alerts and inspect queues

See [Phase 8c — quota alerts and monitoring](phase-8c-quota-alerts.md) for node upgrades, threshold rules and worker setup. From `backend/` using runtime credentials:

```bash
python manage.py run_quota_alerts --once
python manage.py run_outbox --once
python manage.py queue_health alpha
```

Run the scanner continuously with `python manage.py run_quota_alerts --interval 60`. Alert email/push, platform monitoring and broader domain-event producers remain pending.

### Run the tests

```bash
# From the repository root, in the virtual environment:
pip install -r backend/requirements-test.txt
cd backend
python tests/verify.py
```

Alternatively, install system PostgreSQL and set `PG_BINDIR` to `pg_config --bindir`, using only `requirements.txt`. The launcher starts a disposable cluster, provisions three schools, tests identity, isolation, school endpoints and governance, replays HTTP contracts and rehearses migration/rollback. It does not need the demo Compose database. See [CI workflow](../.github/workflows/ci.yml) for the automated backend and frontend jobs.

