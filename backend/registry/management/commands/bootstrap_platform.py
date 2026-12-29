"""Explicit, owner-only grants; never grant a platform connection to school nodes."""
import os
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from psycopg import sql
from registry.provisioning import owner_session, lock
from registry.models import PlatformRole
from platform_api.access import ADMIN, BUILT_INS


class Command(BaseCommand):
    help = 'Create the restricted platform database role and seed platform access catalog (after bootstrap_registry).'

    def handle(self, *args, **kwargs):
        name = 'school_platform_control'
        password = os.environ.get('SCHOOL_PLATFORM_PASSWORD')
        if not password or len(password) < 24:
            raise CommandError('Set a strong SCHOOL_PLATFORM_PASSWORD first.')
        with owner_session() as admin, lock(admin, 'school:platform:bootstrap'):
            row = admin.execute('''SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolcanlogin,
                EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid) FROM pg_roles r WHERE rolname=%s''', (name,)).fetchone()
            if row is None:
                admin.execute(sql.SQL('CREATE ROLE {} LOGIN PASSWORD {}').format(sql.Identifier(name), sql.Literal(password)))
            elif row != (False, False, False, False, False, True, False):
                raise CommandError('Unexpected platform database role attributes or memberships.')
            admin.execute('GRANT CONNECT ON DATABASE school_control TO school_platform_control')
            with transaction.atomic(), connection.cursor() as cur:
                cur.execute('GRANT USAGE ON SCHEMA public TO school_platform_control')
                cur.execute('GRANT SELECT ON registry_tenant TO school_platform_control')
                cur.execute('GRANT UPDATE (state, version, updated_at) ON registry_tenant TO school_platform_control')
                cur.execute('''GRANT SELECT, INSERT, UPDATE, DELETE ON registry_subscriptionplan,
                    registry_tenantsubscription, registry_tenantfeatureflag TO school_platform_control''')
                cur.execute('GRANT USAGE ON SEQUENCE registry_tenantfeatureflag_id_seq TO school_platform_control')
                cur.execute('GRANT SELECT, INSERT, UPDATE, DELETE ON registry_planquota, registry_tenantquotaoverride TO school_platform_control')
                cur.execute('GRANT USAGE ON SEQUENCE registry_planquota_id_seq, registry_tenantquotaoverride_id_seq TO school_platform_control')
                cur.execute('''GRANT SELECT, INSERT, UPDATE ON registry_platformrole, registry_platformaccount,
                    registry_platformsession, registry_platformcounter TO school_platform_control''')
                cur.execute('GRANT SELECT, INSERT ON registry_platformaudit, registry_tenantlifecycleevent TO school_platform_control')
                for name, permissions in {ADMIN: ['*'], **BUILT_INS}.items():
                    PlatformRole.objects.get_or_create(name=name, defaults={'permissions': permissions})
        self.stdout.write('Platform control-plane grants ready.')
