"""Independent platform API process: no school DB credentials, owner credentials or school signing key."""
import os
from django.core.exceptions import ImproperlyConfigured

SCHOOL_PLATFORM_SECRET = os.environ['SCHOOL_PLATFORM_SECRET']
if len(SCHOOL_PLATFORM_SECRET) < 32:
    raise ImproperlyConfigured('Set an independent platform signing secret (32+ characters).')
SECRET_KEY = SCHOOL_PLATFORM_SECRET
DEBUG = False
ALLOWED_HOSTS = os.environ.get('SCHOOL_HOSTS', 'localhost,127.0.0.1').split(',')
INSTALLED_APPS = ['registry', 'rest_framework']
MIDDLEWARE = ['config.middleware.private_api_responses', 'django.middleware.security.SecurityMiddleware']
ROOT_URLCONF = 'platform_api.urls'
USE_TZ = True
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
DATABASES = {'default': {'ENGINE': 'django.db.backends.postgresql', 'NAME': 'school_control',
                         'USER': 'school_platform_control', 'PASSWORD': os.environ['SCHOOL_PLATFORM_PASSWORD'],
                         'HOST': os.environ['PGHOST'], 'PORT': os.environ.get('PGPORT', '5432')}}
DATABASE_ROUTERS = ['tenancy.router.Router']
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': ['platform_api.auth.PlatformAuthentication'],
    'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.IsAuthenticated'],
    'UNAUTHENTICATED_USER': None,
    'DEFAULT_RENDERER_CLASSES': ['rest_framework.renderers.JSONRenderer'],
    'EXCEPTION_HANDLER': 'identity.http.problem_handler',
}
