"""Generate private platform-only credentials without touching existing school settings."""
import os
import secrets
from pathlib import Path

folder = Path(__file__).resolve().parents[1] / '.local'
folder.mkdir(mode=0o700, exist_ok=True)
path = folder / 'platform.env'
settings = {'PGHOST': '127.0.0.1', 'PGPORT': '55432', 'SCHOOL_HOSTS': 'localhost,127.0.0.1',
            'SCHOOL_PLATFORM_PASSWORD': secrets.token_urlsafe(32), 'SCHOOL_PLATFORM_SECRET': secrets.token_urlsafe(48)}
try:
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
except FileExistsError:
    raise SystemExit('Existing platform credentials were not overwritten.')
with os.fdopen(fd, 'w') as stream:
    for key, value in settings.items():
        stream.write(f"{key}='{value}'\n")
print('Created .local/platform.env (ignored by Git).')
