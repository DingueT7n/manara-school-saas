"""Start a disposable SCRAM-authenticated PostgreSQL cluster on loopback."""

import os
import secrets
import socket
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from importlib.util import find_spec
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    binaries = os.environ.get("PG_BINDIR")
    if not binaries:
        binaries = Path(find_spec("pgserver").origin).parent / "pginstall" / "bin"
    binaries = Path(binaries)
    print(
        subprocess.check_output(
            [binaries / "postgres", "--version"], text=True
        ).strip(),
        flush=True,
    )
    with tempfile.TemporaryDirectory(prefix="schoolpg-") as raw:
        directory = Path(raw)
        data = directory / "data"
        pw = secrets.token_urlsafe(30)
        pwfile = directory / "owner.pw"
        pwfile.write_text(pw)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = str(sock.getsockname()[1])
        env = dict(
            os.environ,
            PGHOST="127.0.0.1",
            PGPORT=port,
            SCHOOL_OWNER="postgres",
            SCHOOL_OWNER_PASSWORD=pw,
            SCHOOL_HOSTS="localhost,a.test",
            SCHOOL_TENANT_HOSTS='{"a.test":"alpha"}',
            SCHOOL_NODES='{"shared":"shared","single":"dedicated"}',
            SCHOOL_SECRET=secrets.token_urlsafe(36),
            SCHOOL_POOL_SIZE="1",
            SCHOOL_PLATFORM_PASSWORD=secrets.token_urlsafe(32),
            SCHOOL_PLATFORM_SECRET=secrets.token_urlsafe(48),
        )
        for slot in ("CONTROL", "SHARED", "SINGLE"):
            env["SCHOOL_PASSWORD_" + slot] = secrets.token_urlsafe(32)
        subprocess.run(
            [
                binaries / "initdb",
                "-D",
                data,
                "-U",
                "postgres",
                "-A",
                "scram-sha-256",
                "--pwfile",
                pwfile,
                "--encoding",
                "UTF8",
                "--no-locale",
            ],
            check=True,
            stdout=subprocess.DEVNULL,
        )
        pwfile.unlink()
        started = subprocess.run(
            [
                binaries / "pg_ctl",
                "-D",
                data,
                "-l",
                directory / "server.log",
                "-w",
                "start",
                "-o",
                f"-c unix_socket_directories='' -c listen_addresses=127.0.0.1 -p {port}",
            ],
            stdout=subprocess.DEVNULL,
        )
        if started.returncode:
            raise RuntimeError((directory / "server.log").read_text())
        try:

            def manage(*args):
                return subprocess.check_output(
                    [
                        sys.executable,
                        "manage.py",
                        *args,
                        "--settings=config.maintenance",
                    ],
                    cwd=ROOT,
                    env=env,
                    text=True,
                ).strip()

            manage("bootstrap_registry")
            manage("bootstrap_registry")
            manage("bootstrap_platform")
            manage("bootstrap_platform")
            manage("shell", "-c", "from tests.platform_cases import seed; seed()")
            manage(
                "shell",
                "-c",
                "from tests.lifecycle_cases import interrupted; interrupted()",
            )
            with ThreadPoolExecutor(max_workers=4) as pool:
                tasks = [
                    pool.submit(manage, "provision_school", slug, node)
                    for slug, node in [
                        ("alpha", "shared"),
                        ("beta", "shared"),
                        ("alpha", "shared"),
                        ("gamma", "single"),
                    ]
                ]
                ids = [task.result() for task in tasks]
            assert ids[0] == ids[2] and len(set(ids)) == 3
            failed = subprocess.run(
                [
                    sys.executable,
                    "manage.py",
                    "provision_school",
                    "delta",
                    "single",
                    "--settings=config.maintenance",
                ],
                cwd=ROOT,
                env=env,
                capture_output=True,
                text=True,
            )
            assert failed.returncode and "already reserved" in failed.stderr
            manage("makemigrations", "--check", "--dry-run")
            manage(
                "shell",
                "-c",
                "from tests.lifecycle_cases import memberships, reject_manifest_drift; memberships(); reject_manifest_drift()",
            )
            manage("shell", "-c", "from tests.governance_cases import seed; seed()")
            runtime = {k: v for k, v in env.items() if not k.startswith(("SCHOOL_OWNER", "SCHOOL_PLATFORM"))}
            runtime["DJANGO_SETTINGS_MODULE"] = "config.settings"
            subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "unittest",
                    "-v",
                    "tests.isolation",
                    "tests.identity_api",
                    "tests.governance_api",
                    "tests.platform_boundary",
                ],
                cwd=ROOT,
                env=runtime,
                check=True,
            )
            subprocess.run([sys.executable,"-m","unittest","-v","tests.teaching"],cwd=ROOT,env={**runtime,"SCHOOL_POOL_SIZE":"4"},check=True)
            subprocess.run(
                [sys.executable, "-m", "tests.http_pilot"],
                cwd=ROOT, env={**runtime, "SCHOOL_POOL_SIZE": "4"}, check=True,
            )
            school_token = subprocess.check_output([sys.executable, "-m", "tests.platform_boundary", "school-token"], cwd=ROOT, env=runtime, text=True).strip()
            print(manage("shell", "-c", "from tests.transfer_cases import run; run()"))
            subprocess.run([sys.executable, "-m", "unittest", "-v", "tests.machine_rules", "tests.machine_api"], cwd=ROOT, env={**runtime, "SCHOOL_POOL_SIZE": "4"}, check=True)
            subprocess.run([sys.executable, "-m", "unittest", "-v", "tests.outbox_rules", "tests.outbox_api"], cwd=ROOT, env={**runtime, "SCHOOL_POOL_SIZE": "4"}, check=True)
            subprocess.run([sys.executable, "-m", "unittest", "-v", "tests.webhook_rules", "tests.webhook_api"], cwd=ROOT, env={**runtime, "SCHOOL_POOL_SIZE": "4"}, check=True)
            manage("shell", "-c", "from tests.quota_cases import seed; seed()")
            subprocess.run([sys.executable, "-m", "unittest", "-v", "tests.quota_rules", "tests.quota_api"], cwd=ROOT, env={**runtime, "SCHOOL_POOL_SIZE": "4"}, check=True)
            subprocess.run([sys.executable, "-m", "unittest", "-v", "tests.quota_alert_rules", "tests.quota_alert_api"], cwd=ROOT, env={**runtime, "SCHOOL_POOL_SIZE": "4"}, check=True)
            # Actual school token goes to the isolated platform process; actual platform token
            # goes back to the school process via a disposable test-only file.
            token_path = directory / "platform-token"
            platform_env = {k: v for k, v in os.environ.items() if not k.startswith("SCHOOL_")}
            platform_env.update({k: env[k] for k in ("PGHOST", "PGPORT", "SCHOOL_PLATFORM_PASSWORD", "SCHOOL_PLATFORM_SECRET")})
            platform_env.update(DJANGO_SETTINGS_MODULE="config.platform", SCHOOL_TEST_TOKEN=school_token, SCHOOL_TEST_TOKEN_PATH=str(token_path))
            subprocess.run([sys.executable, "-m", "unittest", "-v", "tests.platform_api"], cwd=ROOT, env=platform_env, check=True)
            subprocess.run([sys.executable, "-m", "tests.platform_boundary", "reject-platform", str(token_path)], cwd=ROOT, env=runtime, check=True)
            manage(
                "shell",
                "-c",
                "from tests.lifecycle_cases import suspend; suspend()",
            )
            subprocess.run(
                [
                    sys.executable,
                    "manage.py",
                    "shell",
                    "-c",
                    "from tests.lifecycle_cases import assert_suspended; assert_suspended()",
                ],
                cwd=ROOT,
                env=runtime,
                check=True,
                stdout=subprocess.DEVNULL,
            )
            print(
                "Provisioning interruption, concurrent retries, dedicated reservation, migrations and suspension passed."
            )
        finally:
            subprocess.run(
                [binaries / "pg_ctl", "-D", data, "-m", "fast", "-w", "stop"],
                check=True,
                stdout=subprocess.DEVNULL,
            )


if __name__ == "__main__":
    main()
