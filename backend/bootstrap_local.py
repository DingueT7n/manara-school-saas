"""Initialise the local Compose database and prompt for missing demo accounts."""
import os
from getpass import getpass

import django
from django.core.management import call_command


def main():
    os.environ["DJANGO_SETTINGS_MODULE"] = "config.maintenance"
    django.setup()
    from identity.accounts import create_account
    from registry.models import PlatformAccount, Tenant, TenantSubscription, SubscriptionPlan
    from registry.provisioning import provision
    from school.models import Account
    from tenancy.context import worker_scope

    call_command("bootstrap_registry")
    call_command("bootstrap_platform")
    for slug, node in (("alpha", "shared"), ("beta", "shared"), ("gamma", "dedicated")):
        existing = Tenant.objects.filter(slug=slug).first()
        if existing and existing.state not in {"active", "provisioning"}:
            continue
        provision(slug, node, None if existing else f"{slug.title()} School")

    school = Tenant.objects.get(slug="alpha")
    if school.state == "active":
        if not TenantSubscription.objects.filter(tenant=school).exists():
            if not SubscriptionPlan.objects.filter(code="BASIC").exists():
                call_command("governance", "plan", "BASIC", "Basic", "--price", "10.00", "--max-users", "50")
            call_command("governance", "subscribe", "alpha", "BASIC")
            call_command("governance", "flag", "alpha", "reports", "on")

        with worker_scope(school.id, school.version):
            needs_owner = not Account.objects.filter(owner=True).exists()
        if needs_owner:
            email = "alpha-admin@example.test"
            print(f"Create the school login for {email}.")
            while True:
                password = getpass("School password (12-256 characters, not just digits): ")
                if 12 <= len(password) <= 256 and not password.isdecimal() and password == getpass("Confirm: "):
                    break
                print("Invalid password or confirmation. Try again.")
            with worker_scope(school.id, school.version):
                create_account("email", email, password, "Admin", "School", "Admin", owner=True)

    if not PlatformAccount.objects.exists():
        print("Create the platform login for platform-admin@example.test.")
        print("Choose a separate password of 12-256 characters, not just digits.")
        call_command("create_platform_admin", "platform-admin@example.test")
    print("Local database ready.")


if __name__ == "__main__":
    main()
