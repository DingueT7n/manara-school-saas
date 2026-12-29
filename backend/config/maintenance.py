import os

from . import settings as runtime
from .settings import *  # noqa: F403


# Loaded only by the separately credentialed provisioning process.
def owner_connection(template):
    return {
        **template,
        "USER": os.environ["SCHOOL_OWNER"],
        "PASSWORD": os.environ["SCHOOL_OWNER_PASSWORD"],
        "OPTIONS": {},
    }


DATABASES = {
    **runtime.DATABASES,
    "default": owner_connection(runtime.DATABASES["default"]),
    **{
        "ddl_" + slot: owner_connection(runtime.DATABASES[slot])
        for slot in runtime.NODES
    },
}
