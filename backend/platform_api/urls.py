from django.urls import path
from . import views as v


def route(view, methods, **kwargs):
    return view.as_view(http_method_names=[*methods, 'options'], **kwargs)


urlpatterns = [
    path('api/platform/identity/login/email', v.Login.as_view()),
    path('api/platform/identity/refresh', v.Refresh.as_view()),
    path('api/platform/identity/logout', v.Logout.as_view()),
    path('api/platform/plans', route(v.Plans, ['get','post'])),
    path('api/platform/plans/<uuid:pk>', route(v.Plans, ['get','put','delete'])),
    path('api/platform/plans/get-plan<uuid:pk>', route(v.Plans, ['get'])),
    path('api/platform/subscriptions', route(v.Subscriptions, ['get','post'])),
    path('api/platform/subscriptions/<uuid:pk>', route(v.Subscriptions, ['get','put','delete'])),
    path('api/platform/subscriptions/get-subscription-by-id<uuid:pk>', route(v.Subscriptions, ['get'])),
    path('api/platform/tenants', route(v.Tenants, ['get'])),
    path('api/platform/tenants/page', route(v.Tenants, ['get']), {'paged': True}),
    path('api/platform/tenants/<uuid:tenant_id>', route(v.Tenants, ['get'])),
    path('api/platform/tenants/<uuid:tenant_id>/health', route(v.TenantHealth, ['get'])),
    path('api/platform/tenants/<uuid:tenant_id>/provisioning-status', route(v.ProvisioningStatus, ['get'])),
    path('api/platform/tenants/<uuid:tenant_id>/lifecycle-events', route(v.Lifecycle, ['get'])),
    path('api/platform/tenants/<uuid:tenant_id>/feature-flags', route(v.Flags, ['get'])),
    path('api/platform/tenants/<uuid:tenant_id>/feature-flags/<str:feature>', route(v.Flags, ['put','delete'])),
    path('api/platform/access/catalog', route(v.Catalog, ['get'])),
    path('api/platform/access/roles', route(v.Roles, ['get','post'])),
    path('api/platform/access/roles/<str:name>/permissions', route(v.Roles, ['put'])),
    path('api/platform/access/users', route(v.Staff, ['get','post'])),
    path('api/platform/access/users/page', route(v.Staff, ['get']), {'paged': True}),
    path('api/platform/access/users/<uuid:pk>/role', route(v.Staff, ['put'])),
    path('api/platform/ops/audit', route(v.Audit, ['get'])),
]
for action in ('suspend','unsuspend','activate','lock','unlock','archive','restore'):
    urlpatterns.append(path('api/platform/tenants/<uuid:tenant_id>/' + action, route(v.Lifecycle, ['post']), {'action': action}))

from . import quotas
urlpatterns += [
    path('api/platform/quotas/plans/<uuid:plan_id>', route(quotas.Plans, ['get','post'])),
    path('api/platform/quotas/plans/<uuid:plan_id>/<str:metric>', route(quotas.Plans, ['delete'])),
    path('api/platform/quotas/tenants/<uuid:tenant_id>', route(quotas.Overrides, ['get','post'])),
    path('api/platform/quotas/tenants/<uuid:tenant_id>/<str:metric>', route(quotas.Overrides, ['delete'])),
]
