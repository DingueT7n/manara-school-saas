"""Create credentials for the private local Compose stack, once."""
import os
import secrets
from pathlib import Path

path = Path(".local/docker.env")
path.parent.mkdir(mode=0o700, exist_ok=True)
keys = ("OWNER_PASSWORD", "SECRET", "IDENTITY_SECRET", "PASSWORD_CONTROL",
        "PASSWORD_SHARED", "PASSWORD_DEDICATED", "PLATFORM_SECRET", "PLATFORM_PASSWORD")
if not path.exists():
    # Each new installation owns a distinct Compose project and database volume.
    content = f"LOCAL_STACK_ID=schoolsaas-{secrets.token_hex(8)}\n"
    content += "".join(f"LOCAL_{key}={secrets.token_urlsafe(48)}\n" for key in keys)
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "w", encoding="ascii") as output:
        output.write(content)
