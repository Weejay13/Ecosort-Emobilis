"""
Django settings for the EcoSort web API.

Configuration is environment-driven, with safe development defaults. The
anti-fraud rules are enforced in the API layer and the database constraints,
not here.
"""

import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent

# Local configuration lives in backend/.env, or in the repository root .env.
# Existing environment variables always win over the files.
load_dotenv(BASE_DIR / '.env', override=False)
load_dotenv(BASE_DIR.parent / '.env', override=False)


def _env_first(*keys: str, default: str = '') -> str:
    for key in keys:
        value = os.environ.get(key)
        if value is not None and value != '':
            return value
    return default


def _env_bool(key: str, fallback: bool) -> bool:
    raw = os.environ.get(key)
    if raw is None or raw == '':
        return fallback
    return raw.lower() in ('true', '1', 'yes')


def _env_int(key: str, fallback: int) -> int:
    raw = os.environ.get(key)
    if raw is None or raw == '':
        return fallback
    return int(raw)


SECRET_KEY = os.environ.get(
    'DJANGO_SECRET_KEY',
    'dev-only-insecure-key-change-me-before-deploying-anywhere',
)
DEBUG = _env_bool('DJANGO_DEBUG', True)
ALLOWED_HOSTS = os.environ.get(
    'DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1,.ngrok-free.dev,.ngrok.app'
).split(',')

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'corsheaders',
    'rest_framework',
    'rest_framework.authtoken',
    'drf_spectacular',
    'api',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'ecosort.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'ecosort.wsgi.application'

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': BASE_DIR / 'db.sqlite3',
    }
}

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

# Memory-hard hashing, as in the original app. PBKDF2 stays as a fallback so
# existing hashes keep verifying.
PASSWORD_HASHERS = [
    'django.contrib.auth.hashers.ScryptPasswordHasher',
    'django.contrib.auth.hashers.PBKDF2PasswordHasher',
    'django.contrib.auth.hashers.PBKDF2SHA1PasswordHasher',
]

AUTH_USER_MODEL = 'api.User'

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True

STATIC_URL = 'static/'
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'rest_framework.authentication.TokenAuthentication',
    ],
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticated',
    ],
    'DEFAULT_SCHEMA_CLASS': 'drf_spectacular.openapi.AutoSchema',
    'EXCEPTION_HANDLER': 'api.exceptions.ecosort_exception_handler',
    'UNAUTHENTICATED_USER': None,
}

SPECTACULAR_SETTINGS = {
    'TITLE': 'EcoSort API',
    'DESCRIPTION': (
        'AI-verified recycling rewards. A reward is created pending the moment an item is '
        'scanned, and no EcoToken is minted until a collector independently confirms the item '
        'at a registered collection point. There is no HTTP route that mints.'
    ),
    'VERSION': '1.0.0',
    'SERVE_INCLUDE_SCHEMA': False,
    'COMPONENT_SPLIT_REQUEST': True,
    'SORT_OPERATIONS': False,
    'TAGS': [
        {'name': 'auth', 'description': 'Registration, login and account sessions.'},
        {'name': 'scans', 'description': 'Scanning opens a pending reward. It never mints.'},
        {'name': 'verification', 'description': 'The only route to a settled token.'},
        {'name': 'wallet', 'description': 'Balances derived from settled rewards, and wallet linking.'},
        {'name': 'mpesa', 'description': 'B2C cash-out of confirmed rewards, with a Daraja sandbox mode and a local simulator.'},
        {'name': 'recycler', 'description': 'Collector and recycler recovery data.'},
        {'name': 'ops', 'description': 'Maintenance endpoints for privileged accounts.'},
    ],
}

CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get(
        'CORS_ORIGINS',
        'http://localhost:5173,http://127.0.0.1:5173,'
        'http://localhost:5175,http://127.0.0.1:5175',
    ).split(',')
    if origin.strip()
]
CORS_ALLOW_HEADERS = [
    'accept',
    'authorization',
    'content-type',
    'origin',
    'user-agent',
    'x-csrftoken',
    'x-requested-with',
]

# The scan image travels as base64 JSON. Default Django caps bodies at 2.5 MB;
# a compressed phone photo is far smaller, but the API accepts up to 12 MB to
# match the original server's limit.
DATA_UPLOAD_MAX_MEMORY_SIZE = 12 * 1024 * 1024

# ---------------------------------------------------------------------------
# EcoSort rules
# ---------------------------------------------------------------------------

PENDING_REWARD_TTL_HOURS = _env_int('PENDING_REWARD_TTL_HOURS', 72)
MIN_CONFIDENCE_TO_REWARD = float(os.environ.get('MIN_CONFIDENCE_TO_REWARD', '0.55'))
MAX_PHOTO_BYTES = _env_int('MAX_PHOTO_BYTES', 262_144)
CHAIN_ID = _env_int('POLYGON_CHAIN_ID', 80002)
SEED_DEMO_DATA = _env_bool('SEED_DEMO_DATA', False)

# ---------------------------------------------------------------------------
# M-Pesa B2C (cash-out of confirmed rewards)
# ---------------------------------------------------------------------------
# auto = use Daraja when all credentials are present, otherwise simulate.
# daraja = force the real API and fail when credentials are incomplete.
# simulate = never contact Safaricom.
MPESA_MODE = _env_first('MPESA_MODE', default='auto')
# DARAJA_* names are accepted so an existing Daraja .env keeps working.
MPESA_ENV = _env_first('MPESA_ENV', 'DARAJA_ENVIRONMENT', default='sandbox')
MPESA_CONSUMER_KEY = _env_first('MPESA_CONSUMER_KEY', 'DARAJA_CONSUMER_KEY')
MPESA_CONSUMER_SECRET = _env_first('MPESA_CONSUMER_SECRET', 'DARAJA_CONSUMER_SECRET')
MPESA_B2C_SHORTCODE = _env_first('MPESA_B2C_SHORTCODE')
MPESA_INITIATOR_NAME = _env_first('MPESA_INITIATOR_NAME')
MPESA_SECURITY_CREDENTIAL = _env_first('MPESA_SECURITY_CREDENTIAL', 'DARAJA_SECURITY_CREDENTIAL')
MPESA_CALLBACK_BASE_URL = _env_first('MPESA_CALLBACK_BASE_URL')
MPESA_KES_PER_EST = os.environ.get('MPESA_KES_PER_EST', '1.00')
MPESA_MIN_KES = os.environ.get('MPESA_MIN_KES', '10.00')
MPESA_MAX_KES = os.environ.get('MPESA_MAX_KES', '150000.00')
MPESA_HTTP_TIMEOUT_SECONDS = _env_int('MPESA_HTTP_TIMEOUT_SECONDS', 20)

# Login throttling. In-process cache; fine for a single instance, and documented
# as a limitation rather than pretended to be distributed.
LOGIN_MAX_FAILURES_PER_IDENTIFIER = 5
LOGIN_MAX_FAILURES_PER_IP = 20
LOGIN_WINDOW_SECONDS = 15 * 60

CACHES = {
    'default': {
        'BACKEND': 'django.core.cache.backends.locmem.LocMemCache',
    }
}
