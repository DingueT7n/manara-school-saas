"""Generate private, shell-compatible local settings. Never overwrite secrets."""
import os
import secrets
from pathlib import Path

root = Path(__file__).resolve().parents[1]
folder = root / '.local'
folder.mkdir(mode=0o700, exist_ok=True)
settings = {
    'PGHOST': '127.0.0.1', 'PGPORT': '55432',
    'SCHOOL_NODES': '{"shared":"shared","dedicated":"dedicated"}',
    'SCHOOL_HOSTS': 'localhost,127.0.0.1',
    'SCHOOL_EMAIL_BACKEND': 'django.core.mail.backends.console.EmailBackend',
    'SCHOOL_ACCOUNT_URL': 'http://localhost:3000',
    'SCHOOL_SECRET': secrets.token_urlsafe(48),
    'SCHOOL_IDENTITY_SECRET': secrets.token_urlsafe(48),
    **{'SCHOOL_PASSWORD_' + slot: secrets.token_urlsafe(32) for slot in ('CONTROL', 'SHARED', 'DEDICATED')},
}
files = {
    'runtime.env': settings,
    'owner.env': {'SCHOOL_OWNER': 'postgres', 'SCHOOL_OWNER_PASSWORD': secrets.token_urlsafe(32)},
}
if any((folder / name).exists() for name in files):
    raise SystemExit('Existing demo credentials were not overwritten. Use them, or explicitly remove the disposable DB and both files.')
for name, values in files.items():
    fd = os.open(folder / name, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, 'w') as stream:
        for key, value in values.items():
            stream.write(f"{key}='{value}'\n")
print('Created .local/runtime.env and .local/owner.env (ignored by Git).')
