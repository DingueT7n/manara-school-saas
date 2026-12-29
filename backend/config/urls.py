from django.urls import path
from identity.views import AnonymousIdentity, MemberIdentity
from identity.management import Directory, Profile, Roles, Sessions

urlpatterns = [
    path("api/identity/register/email", MemberIdentity.as_view({"post": "register"})),
    path(
        "api/t/<slug:tenant>/identity/register/email",
        MemberIdentity.as_view({"post": "register"}),
    ),
    path("api/identity/password", MemberIdentity.as_view({"put": "password"})),
    path(
        "api/t/<slug:tenant>/identity/password",
        MemberIdentity.as_view({"put": "password"}),
    ),
    path(
        "api/identity/login/email", AnonymousIdentity.as_view({"post": "login_email"})
    ),
    path(
        "api/t/<slug:tenant>/identity/login/email",
        AnonymousIdentity.as_view({"post": "login_email"}),
    ),
    path(
        "api/identity/login/select-tenant",
        AnonymousIdentity.as_view({"post": "select_tenant"}),
    ),
    path(
        "api/t/<slug:tenant>/identity/login/select-tenant",
        AnonymousIdentity.as_view({"post": "select_tenant"}),
    ),
    path(
        "api/identity/login/phone", AnonymousIdentity.as_view({"post": "login_phone"})
    ),
    path(
        "api/t/<slug:tenant>/identity/login/phone",
        AnonymousIdentity.as_view({"post": "login_phone"}),
    ),
    path("api/identity/refresh", AnonymousIdentity.as_view({"post": "refresh"})),
    path(
        "api/t/<slug:tenant>/identity/refresh",
        AnonymousIdentity.as_view({"post": "refresh"}),
    ),
    path("api/identity/logout", MemberIdentity.as_view({"post": "logout"})),
    path(
        "api/t/<slug:tenant>/identity/logout",
        MemberIdentity.as_view({"post": "logout"}),
    ),
    path(
        "api/identity/invitations",
        Directory.as_view({"post": "invitation", "get": "invitation"}),
    ),
    path(
        "api/t/<slug:tenant>/identity/invitations",
        Directory.as_view({"post": "invitation", "get": "invitation"}),
    ),
    path(
        "api/identity/invitations/<uuid:id>/revoke",
        Directory.as_view({"post": "alter_invite"}),
    ),
    path(
        "api/t/<slug:tenant>/identity/invitations/<uuid:id>/revoke",
        Directory.as_view({"post": "alter_invite"}),
    ),
    path(
        "api/identity/invitations/<uuid:id>/resend",
        Directory.as_view({"post": "resend"}),
    ),
    path(
        "api/t/<slug:tenant>/identity/invitations/<uuid:id>/resend",
        Directory.as_view({"post": "resend"}),
    ),
    path(
        "api/identity/invitations/accept", AnonymousIdentity.as_view({"post": "accept"})
    ),
    path(
        "api/t/<slug:tenant>/identity/invitations/accept",
        AnonymousIdentity.as_view({"post": "accept"}),
    ),
    path("api/identity/mfa/status", MemberIdentity.as_view({"get": "mfa_status"})),
    path("api/identity/mfa/setup", MemberIdentity.as_view({"post": "setup"})),
    path("api/identity/mfa/enable", MemberIdentity.as_view({"post": "enable"})),
    path("api/identity/mfa/disable", MemberIdentity.as_view({"post": "disable"})),
    path(
        "api/identity/email/send-confirmation",
        AnonymousIdentity.as_view({"post": "send_confirmation"}),
    ),
    path("api/identity/email/confirm", AnonymousIdentity.as_view({"post": "confirm"})),
    path("api/identity/password/forgot", AnonymousIdentity.as_view({"post": "forgot"})),
    path("api/identity/password/reset", AnonymousIdentity.as_view({"post": "reset"})),
    path("api/identity/sessions", Sessions.as_view({"get": "rows"})),
    path("api/identity/sessions/revoke", Sessions.as_view({"post": "revoke"})),
    path(
        "api/identity/register/phone",
        AnonymousIdentity.as_view({"post": "register_phone"}),
    ),
    path(
        "api/t/<slug:tenant>/identity/register/phone",
        AnonymousIdentity.as_view({"post": "register_phone"}),
    ),
    path("api/members", Directory.as_view({"get": "members"})),
    path("api/t/<slug:tenant>/members", Directory.as_view({"get": "members"})),
    path("api/members/<uuid:userId>/role", Directory.as_view({"patch": "change"})),
    path(
        "api/t/<slug:tenant>/members/<uuid:userId>/role",
        Directory.as_view({"patch": "change"}),
    ),
    path("api/members/<uuid:userId>", Directory.as_view({"delete": "change"})),
    path(
        "api/t/<slug:tenant>/members/<uuid:userId>",
        Directory.as_view({"delete": "change"}),
    ),
    path("api/roles/All", Roles.as_view({"get": "listing"})),
    path("api/t/<slug:tenant>/roles/All", Roles.as_view({"get": "listing"})),
    path("api/roles/All/detailed", Roles.as_view({"get": "detailed"})),
    path("api/t/<slug:tenant>/roles/All/detailed", Roles.as_view({"get": "detailed"})),
    path("api/roles", Roles.as_view({"post": "create_role"})),
    path("api/t/<slug:tenant>/roles", Roles.as_view({"post": "create_role"})),
    path(
        "api/roles/<str:roleName>/permissions",
        Roles.as_view({"get": "change", "put": "change"}),
    ),
    path(
        "api/t/<slug:tenant>/roles/<str:roleName>/permissions",
        Roles.as_view({"get": "change", "put": "change"}),
    ),
    path("api/roles/<str:roleName>/permissions/add", Roles.as_view({"put": "add"})),
    path(
        "api/t/<slug:tenant>/roles/<str:roleName>/permissions/add",
        Roles.as_view({"put": "add"}),
    ),
    path(
        "api/roles/<str:roleName>/permissions/remove", Roles.as_view({"put": "remove"})
    ),
    path(
        "api/t/<slug:tenant>/roles/<str:roleName>/permissions/remove",
        Roles.as_view({"put": "remove"}),
    ),
    path("api/roles/catalog", Roles.as_view({"get": "catalog"})),
    path("api/t/<slug:tenant>/roles/catalog", Roles.as_view({"get": "catalog"})),
    path("api/tenant/security/sessions", Sessions.as_view({"get": "details"})),
    path(
        "api/t/<slug:tenant>/tenant/security/sessions",
        Sessions.as_view({"get": "details"}),
    ),
    path(
        "api/tenant/security/sessions/<uuid:sessionId>",
        Sessions.as_view({"delete": "single"}),
    ),
    path(
        "api/t/<slug:tenant>/tenant/security/sessions/<uuid:sessionId>",
        Sessions.as_view({"delete": "single"}),
    ),
    path(
        "api/tenant/security/sessions/revoke-others",
        Sessions.as_view({"post": "others"}),
    ),
    path(
        "api/t/<slug:tenant>/tenant/security/sessions/revoke-others",
        Sessions.as_view({"post": "others"}),
    ),
    path(
        "api/tenant/security/policies",
        Sessions.as_view({"get": "policies", "put": "policies"}),
    ),
    path(
        "api/t/<slug:tenant>/tenant/security/policies",
        Sessions.as_view({"get": "policies", "put": "policies"}),
    ),
    path("api/users/me", Profile.as_view({"get": "me"})),
    path("api/t/<slug:tenant>/users/me", Profile.as_view({"get": "me"})),
    path("api/users/me/profile", Profile.as_view({"put": "edit"})),
    path("api/t/<slug:tenant>/users/me/profile", Profile.as_view({"put": "edit"})),
    path(
        "api/users/me/profile-image",
        Profile.as_view({"put": "photo", "delete": "photo"}),
    ),
    path(
        "api/t/<slug:tenant>/users/me/profile-image",
        Profile.as_view({"put": "photo", "delete": "photo"}),
    ),
    path("api/users/me/preferences", Profile.as_view({"put": "preferences"})),
    path(
        "api/t/<slug:tenant>/users/me/preferences",
        Profile.as_view({"put": "preferences"}),
    ),
    path("api/files/<uuid:id>", Profile.as_view({"get": "file"})),
    path("api/t/<slug:tenant>/files/<uuid:id>", Profile.as_view({"get": "file"})),
]

from django.urls import include
urlpatterns += [path("api/v1/",include("school.urls")),path("api/t/<slug:tenant>/v1/",include("school.urls"))]

from registry.views import SubscriptionView, FeatureFlagsView
for prefix in ('api/', 'api/t/<slug:tenant>/'):
    urlpatterns += [
        path(prefix + 'tenant/subscription', SubscriptionView.as_view()),
        path(prefix + 'tenant/feature-flags', FeatureFlagsView.as_view()),
    ]

from registry.views import QuotasView, MeteringView, EntitlementsView
for prefix in ('api/', 'api/t/<slug:tenant>/'):
    urlpatterns += [
        path(prefix + 'tenant/quotas', QuotasView.as_view()),
        path(prefix + 'tenant/metering/quotas', QuotasView.as_view()),
        path(prefix + 'tenant/metering/quotas/<str:metric>/check', QuotasView.as_view()),
        path(prefix + 'tenant/metering/usage', MeteringView.as_view()),
        path(prefix + 'tenant/metering/usage/<str:metric>', MeteringView.as_view()),
        path(prefix + 'tenant/metering/governance', EntitlementsView.as_view()),
    ]

from identity.machine_views import ApiKeys, ServicePrincipals
for prefix in ('api/', 'api/t/<slug:tenant>/'):
    urlpatterns += [
        path(prefix + 'security/api-keys', ApiKeys.as_view({'get': 'collection', 'post': 'collection'})),
        path(prefix + 'security/api-keys/<uuid:id>/revoke', ApiKeys.as_view({'post': 'revoke'})),
    ]
    for base in ('security/service-principals', 'tenant/service-principals'):
        urlpatterns += [
            path(prefix + base, ServicePrincipals.as_view({'get': 'collection', 'post': 'collection'})),
            path(prefix + base + '/<uuid:id>/deactivate', ServicePrincipals.as_view({'post': 'deactivate'})),
            path(prefix + base + '/<uuid:id>/keys', ServicePrincipals.as_view({'post': 'keys'})),
            path(prefix + base + '/<uuid:id>/rotate-secret', ServicePrincipals.as_view({'post': 'rotate'})),
        ]

from registry.views import QuotaAlertsView
for prefix in ('api/', 'api/t/<slug:tenant>/'):
    urlpatterns.append(path(prefix + 'tenant/quota-alerts', QuotaAlertsView.as_view({'get': 'alert_settings', 'put': 'alert_settings'})))

from events.views import Notifications
for prefix in ('api/', 'api/t/<slug:tenant>/'):
    urlpatterns += [
        path(prefix + 'notifications', Notifications.as_view({'get': 'collection'})),
        path(prefix + 'notifications/<uuid:id>/read', Notifications.as_view({'patch': 'read'})),
        path(prefix + 'notifications/read-all', Notifications.as_view({'patch': 'read_all'})),
        path(prefix + 'notifications/all', Notifications.as_view({'delete': 'delete_all'})),
        path(prefix + 'notifications/bulk', Notifications.as_view({'delete': 'delete_many'})),
    ]

from events.webhook_views import Webhooks, IngressConfigurations, receive
for prefix in ('api/', 'api/t/<slug:tenant>/'):
    urlpatterns += [
        path(prefix + 'webhooks/endpoints', Webhooks.as_view({'get': 'collection', 'post': 'collection'})),
        path(prefix + 'webhooks/endpoints/<uuid:id>/deactivate', Webhooks.as_view({'post': 'deactivate'})),
        path(prefix + 'webhooks/endpoints/<uuid:id>', Webhooks.as_view({'delete': 'deactivate'})),
        path(prefix + 'tenant/webhooks', Webhooks.as_view({'get': 'collection'})),
        path(prefix + 'tenant/webhooks/<uuid:id>/rotate-secret', Webhooks.as_view({'post': 'rotate'})),
        path(prefix + 'tenant/webhooks/<uuid:id>/test', Webhooks.as_view({'post': 'test'})),
        path(prefix + 'tenant/webhooks/deliveries', Webhooks.as_view({'get': 'deliveries'})),
        path(prefix + 'tenant/webhooks/deliveries/<uuid:deliveryId>/replay', Webhooks.as_view({'post': 'replay'})),
        path(prefix + 'webhooks/inbound/configurations', IngressConfigurations.as_view({'get': 'collection', 'post': 'collection'})),
        path(prefix + 'webhooks/inbound/configurations/<uuid:id>/deactivate', IngressConfigurations.as_view({'post': 'deactivate'})),
    ]
urlpatterns.append(path('api/inbound/webhooks/<slug:tenant>/<slug:provider>', receive))
