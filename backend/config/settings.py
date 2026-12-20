"""CivicTrace Django configuration."""

import sys
from datetime import timedelta

from decouple import config
from django.core.exceptions import ImproperlyConfigured
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlparse

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent

# Determine environment explicitly; defaults to local development.
DJANGO_ENV = config("DJANGO_ENV", default="development")
APP_VERSION = config("APP_VERSION", default="1.0.0")
IS_PRODUCTION = DJANGO_ENV == "production"

if IS_PRODUCTION:
    # Production: all security-critical settings must be explicitly provided.
    _debug_raw = config("DEBUG", default=None)
    if _debug_raw is None:
        raise ImproperlyConfigured("DEBUG must be explicitly set in production.")
    _debug_value = str(_debug_raw).strip().lower()
    if _debug_value not in ("true", "false", "1", "0", "yes", "no"):
        raise ImproperlyConfigured("DEBUG must be a valid boolean value in production.")
    DEBUG = _debug_value in ("true", "1", "yes")
    if DEBUG is True:
        raise ImproperlyConfigured("DEBUG must be False in production.")

    SECRET_KEY = config("SECRET_KEY", default="")
    if not SECRET_KEY:
        raise ImproperlyConfigured("SECRET_KEY must be explicitly set in production.")

    _allowed_raw = config("ALLOWED_HOSTS", default="")
    ALLOWED_HOSTS = [h.strip() for h in _allowed_raw.split(",") if h.strip()]
    if not ALLOWED_HOSTS:
        raise ImproperlyConfigured("ALLOWED_HOSTS must be explicitly configured in production.")
else:
    # Development: convenient defaults for local development.
    DEBUG = config("DEBUG", default=True, cast=bool)
    SECRET_KEY = config("SECRET_KEY", default="django-insecure-change-me-in-production")
    ALLOWED_HOSTS = [
        host.strip()
        for host in config("ALLOWED_HOSTS", default="localhost,127.0.0.1").split(",")
        if host.strip()
    ]

# Application definition

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third-party apps
    "rest_framework",
    "corsheaders",
    # Local apps
    "core",
    # Token blacklist for Simple JWT
    "rest_framework_simplejwt.token_blacklist",
]

MIDDLEWARE = [
    "config.middleware.RequestLoggingMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

# Database
# https://docs.djangoproject.com/en/stable/ref/settings/#databases
#
# SQLite is the default for local development. Set DATABASE_URL
# (postgres://user:password@host:port/dbname) in the environment for
# PostgreSQL deployments (Render, etc.); requires psycopg[binary],
# listed in requirements.txt. Parsed with the standard library only.


def _database_config_from_url(database_url):
    parsed = urlparse(database_url)
    scheme = parsed.scheme.lower()
    if scheme in ("postgres", "postgresql"):
        database = {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": unquote(parsed.path.lstrip("/")),
            "USER": unquote(parsed.username or ""),
            "PASSWORD": unquote(parsed.password or ""),
            "HOST": parsed.hostname or "",
            "PORT": str(parsed.port or ""),
            "CONN_MAX_AGE": 600,
            "CONN_HEALTH_CHECKS": True,
        }
        options = dict(parse_qsl(parsed.query))
        if options:
            database["OPTIONS"] = options
        return database
    if scheme == "sqlite":
        if parsed.netloc == ":memory:" or parsed.path in ("", "/:memory:"):
            name = ":memory:"
        elif database_url.startswith("sqlite:////"):
            name = parsed.path
        else:
            name = parsed.path.lstrip("/")
        return {"ENGINE": "django.db.backends.sqlite3", "NAME": name}
    raise ImproperlyConfigured(
        f"Unsupported DATABASE_URL scheme: {parsed.scheme!r}. "
        "Expected postgres://, postgresql://, or sqlite://."
    )


_database_url = config("DATABASE_URL", default="")
if _database_url:
    DATABASES = {"default": _database_config_from_url(_database_url)}
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "db.sqlite3",
        }
    }

# Shared cache for DRF throttling and other cache-backed state. Without
# REDIS_URL Django uses the per-process LocMemCache (fine for local dev and
# tests, but rate limits are per-worker). Set REDIS_URL=redis://host:6379/1 in
# multi-worker/production deployments so throttle counters are shared.
REDIS_URL = config("REDIS_URL", default="").strip()
if REDIS_URL:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": REDIS_URL,
            "KEY_PREFIX": config("CACHE_KEY_PREFIX", default="civictrace"),
            "TIMEOUT": 300,
        }
    }

# Password validation
# https://docs.djangoproject.com/en/stable/ref/settings/#auth-password-validators

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
]

# Use a fast password hasher when running the test suite (not production).
# The default PBKDF2 hasher makes hundreds of test users prohibitively slow.
if "test" in sys.argv:
    PASSWORD_HASHERS = [
        "django.contrib.auth.hashers.MD5PasswordHasher",
    ]

# Internationalization
# https://docs.djangoproject.com/en/stable/topics/i18n/

LANGUAGE_CODE = "en-us"

TIME_ZONE = "Africa/Lagos"

USE_I18N = True

USE_TZ = True

# Static files (CSS, JavaScript, Images)
# https://docs.djangoproject.com/en/stable/howto/static-files/

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

# Media files (user-uploaded report photos and resolution evidence)
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"

# Django 5.x storage configuration. Static files are served by WhiteNoise with
# a compressed manifest; media defaults to local disk in development.
STORAGES = {
    "default": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
    },
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage",
    },
}

# Optional Cloudinary persistent media storage (preferred when configured;
# returns HTTPS delivery URLs without relying on local container disk).
# Accepts either CLOUDINARY_URL or the three individual credentials.
# Requires `cloudinary` (in requirements.txt).
CLOUDINARY_URL = config("CLOUDINARY_URL", default="").strip()
CLOUDINARY_CLOUD_NAME = config("CLOUDINARY_CLOUD_NAME", default="").strip()
CLOUDINARY_API_KEY = config("CLOUDINARY_API_KEY", default="").strip()
CLOUDINARY_API_SECRET = config("CLOUDINARY_API_SECRET", default="").strip()
CLOUDINARY_FOLDER = config("CLOUDINARY_FOLDER", default="civictrace").strip("/")
CLOUDINARY_CONFIGURED = bool(
    CLOUDINARY_URL
    or (CLOUDINARY_CLOUD_NAME and CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET)
)

# Optional S3-compatible persistent media storage (AWS S3, DigitalOcean
# Spaces, Cloudflare R2, MinIO, Wasabi, etc.). Set AWS_STORAGE_BUCKET_NAME
# plus credentials (instance profile/IRSA also works when keys are omitted).
# Requires `django-storages[s3]` (in requirements.txt).
AWS_STORAGE_BUCKET_NAME = config("AWS_STORAGE_BUCKET_NAME", default="").strip()
if CLOUDINARY_CONFIGURED:
    import cloudinary

    if CLOUDINARY_URL:
        cloudinary.config(cloudinary_url=CLOUDINARY_URL, secure=True)
    else:
        cloudinary.config(
            cloud_name=CLOUDINARY_CLOUD_NAME,
            api_key=CLOUDINARY_API_KEY,
            api_secret=CLOUDINARY_API_SECRET,
            secure=True,
        )
    STORAGES["default"] = {
        "BACKEND": "core.storage.CloudinaryMediaStorage",
        "OPTIONS": {
            "folder": CLOUDINARY_FOLDER,
            "secure": True,
        },
    }
elif AWS_STORAGE_BUCKET_NAME:
    STORAGES["default"] = {
        "BACKEND": "storages.backends.s3.S3Storage",
        "OPTIONS": {
            "bucket_name": AWS_STORAGE_BUCKET_NAME,
            "region_name": config("AWS_S3_REGION_NAME", default="") or None,
            "endpoint_url": config("AWS_S3_ENDPOINT_URL", default="") or None,
            "custom_domain": config("AWS_S3_CUSTOM_DOMAIN", default="") or None,
            "location": config("AWS_LOCATION", default="media"),
            "access_key": config("AWS_ACCESS_KEY_ID", default="") or None,
            "secret_key": config("AWS_SECRET_ACCESS_KEY", default="") or None,
            "addressing_style": config("AWS_S3_ADDRESSING_STYLE", default="") or None,
            "querystring_auth": config("AWS_QUERYSTRING_AUTH", default=True, cast=bool),
            "file_overwrite": False,
            "default_acl": None,
        },
    }

# Serve MEDIA_ROOT through Django only when explicitly enabled for single-node
# or Docker Compose parity deployments without object storage. Production
# deployments should use S3-compatible storage or a reverse proxy/CDN.
SERVE_MEDIA_FILES = config("SERVE_MEDIA_FILES", default=False, cast=bool)

# Default primary key field type
# https://docs.djangoproject.com/en/stable/ref/settings/#default-auto-field

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Custom user model: email-based authentication
AUTH_USER_MODEL = "core.User"

# Public frontend base URL used to build password-reset links.
FRONTEND_URL = config("FRONTEND_URL", default="http://localhost:5173")

# Password reset token lifetime (minutes). Tokens are also single-use.
PASSWORD_RESET_TIMEOUT_MINUTES = config(
    "PASSWORD_RESET_TIMEOUT_MINUTES", default=30, cast=int
)

# Transactional email configuration.
# Development defaults to console output; tests use Django's locmem backend.
EMAIL_BACKEND = config(
    "EMAIL_BACKEND",
    default="django.core.mail.backends.console.EmailBackend",
)
EMAIL_HOST = config("EMAIL_HOST", default="localhost")
EMAIL_PORT = config("EMAIL_PORT", default=587, cast=int)
EMAIL_HOST_USER = config("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = config("EMAIL_HOST_PASSWORD", default="")
EMAIL_USE_TLS = config("EMAIL_USE_TLS", default=True, cast=bool)
EMAIL_USE_SSL = config("EMAIL_USE_SSL", default=False, cast=bool)
EMAIL_TIMEOUT = config("EMAIL_TIMEOUT", default=10, cast=int)
DEFAULT_FROM_EMAIL = config(
    "DEFAULT_FROM_EMAIL", default="CivicTrace <no-reply@civictrace.ng>"
)

# Django REST Framework configuration
REST_FRAMEWORK = {
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.AllowAny",
    ],
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
    ],
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 20,
}

# CORS allowed origins — configurable via CORS_ALLOWED_ORIGINS env var
# (comma-separated). Defaults to localhost for local development.
_cors_origins_raw = config("CORS_ALLOWED_ORIGINS", default="http://localhost:3000,http://127.0.0.1:3000")
CORS_ALLOWED_ORIGINS = [
    origin.strip() for origin in _cors_origins_raw.split(",") if origin.strip()
]

CORS_ALLOW_CREDENTIALS = True

# Expose the request correlation id so clients can quote it in bug reports.
CORS_EXPOSE_HEADERS = ["X-Request-ID"]

# Allow all headers needed by the frontend API client
CORS_ALLOW_HEADERS = [
    "accept",
    "accept-encoding",
    "authorization",
    "content-type",
    "dnt",
    "origin",
    "user-agent",
    "x-csrftoken",
    "x-requested-with",
]

# Simple JWT configuration
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(
        minutes=config("ACCESS_TOKEN_LIFETIME_MINUTES", default=15, cast=int)
    ),
    "REFRESH_TOKEN_LIFETIME": timedelta(
        days=config("REFRESH_TOKEN_LIFETIME_DAYS", default=7, cast=int)
    ),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "AUTH_HEADER_TYPES": ("Bearer",),
}

# Refresh token cookie configuration
# HttpOnly refresh token cookie — never accessible to JavaScript
REFRESH_TOKEN_COOKIE_NAME = "refresh_token"
SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_HTTPONLY = True  # Frontend reads CSRF token from JSON response body, not document.cookie

# CSRF trusted origins for cookie-based refresh/logout across Vite proxy.
# Configurable via CSRF_TRUSTED_ORIGINS env var (comma-separated).
# Defaults to localhost for local development.
_csrf_origins_raw = config("CSRF_TRUSTED_ORIGINS", default="http://localhost:3000,http://127.0.0.1:3000")
CSRF_TRUSTED_ORIGINS = [
    origin.strip() for origin in _csrf_origins_raw.split(",") if origin.strip()
]

# Cookie domain: host-only by default (unset). Set only if shared-domain
# deployment architecture requires it.
SESSION_COOKIE_DOMAIN = None
CSRF_COOKIE_DOMAIN = None

# Cookie SameSite: "Lax" by default. For cross-site frontend/backend
# deployments, set SESSION_COOKIE_SAMESITE=None and CSRF_COOKIE_SAMESITE=None
# (requires Secure=true, which IS_PRODUCTION provides).
SESSION_COOKIE_SAMESITE = config("SESSION_COOKIE_SAMESITE", default="Lax")
CSRF_COOKIE_SAMESITE = config("CSRF_COOKIE_SAMESITE", default="Lax")

# Secure flag: False for local HTTP development, True in production
SESSION_COOKIE_SECURE = IS_PRODUCTION
CSRF_COOKIE_SECURE = IS_PRODUCTION

# Production HTTPS hardening (only active when IS_PRODUCTION is True).
# SECURE_SSL_REDIRECT assumes the deployment terminates TLS at the app or
# a load balancer that forwards via HTTP; set SECURE_PROXY_SSL_HEADER if
# behind a proxy. SECURE_HSTS_SECONDS enables HSTS once HTTPS is confirmed.
if IS_PRODUCTION:
    SECURE_SSL_REDIRECT = config("SECURE_SSL_REDIRECT", default=False, cast=bool)
    SECURE_CONTENT_TYPE_NOSNIFF = True
    SECURE_BROWSER_XSS_FILTER = True
    _proxy_ssl = config("SECURE_PROXY_SSL_HEADER", default="")
    if _proxy_ssl:
        # Format: "HTTP_X_FORWARDED_PROTO,https"
        _parts = [p.strip() for p in _proxy_ssl.split(",")]
        if len(_parts) == 2:
            SECURE_PROXY_SSL_HEADER = tuple(_parts)
    _hsts = config("SECURE_HSTS_SECONDS", default="0")
    try:
        SECURE_HSTS_SECONDS = int(_hsts)
    except ValueError:
        SECURE_HSTS_SECONDS = 0
    if SECURE_HSTS_SECONDS > 0:
        SECURE_HSTS_INCLUDE_SUBDOMAINS = config("SECURE_HSTS_INCLUDE_SUBDOMAINS", default=False, cast=bool)
        SECURE_HSTS_PRELOAD = config("SECURE_HSTS_PRELOAD", default=False, cast=bool)


# ---------------------------------------------------------------------------
# Phase 8: Observability (Sentry + structured logging)
# ---------------------------------------------------------------------------

# Optional error tracking. No-op when SENTRY_DSN is unset.
SENTRY_DSN = config("SENTRY_DSN", default="").strip()
SENTRY_TRACES_SAMPLE_RATE = config(
    "SENTRY_TRACES_SAMPLE_RATE", default=0.0, cast=float
)
if SENTRY_DSN:
    try:
        import sentry_sdk
        from sentry_sdk.integrations.django import DjangoIntegration
    except ImportError as exc:
        raise ImproperlyConfigured(
            "SENTRY_DSN is set but sentry-sdk is not installed. "
            "Install backend requirements."
        ) from exc
    sentry_sdk.init(
        dsn=SENTRY_DSN,
        integrations=[DjangoIntegration()],
        environment=DJANGO_ENV,
        release=f"civictrace@{APP_VERSION}",
        traces_sample_rate=max(0.0, min(1.0, SENTRY_TRACES_SAMPLE_RATE)),
        send_default_pii=False,
    )

# ---------------------------------------------------------------------------
# Phase 10: Optional AI triage copilot
# ---------------------------------------------------------------------------

# AI suggestions are strictly optional and advisory. When disabled (the
# default) endpoints report availability=false and generation is rejected;
# the deterministic triage engine (Phase 9) keeps working independently.
AI_ENABLED = config("AI_ENABLED", default=False, cast=bool)
AI_PROVIDER = config("AI_PROVIDER", default="heuristic").strip().lower()
_default_ai_base_url = (
    "https://api.groq.com/openai/v1"
    if AI_PROVIDER == "groq"
    else "https://api.openai.com/v1"
)
AI_API_BASE_URL = config(
    "AI_API_BASE_URL", default=_default_ai_base_url
).strip().rstrip("/")
AI_API_KEY = config("AI_API_KEY", default="").strip()
AI_MODEL = config("AI_MODEL", default="gpt-4o-mini").strip()
try:
    AI_TIMEOUT_SECONDS = max(1, min(int(config("AI_TIMEOUT_SECONDS", default=15)), 120))
except (TypeError, ValueError):
    AI_TIMEOUT_SECONDS = 15
try:
    AI_MAX_OUTPUT_TOKENS = max(64, min(int(config("AI_MAX_OUTPUT_TOKENS", default=600)), 2000))
except (TypeError, ValueError):
    AI_MAX_OUTPUT_TOKENS = 600
AI_MAX_DESCRIPTION_CHARS = 4000
AI_SHADOW_MODE = config("AI_SHADOW_MODE", default=True, cast=bool)
AI_MIN_CONFIDENCE = 0.35

LOG_LEVEL = config("LOG_LEVEL", default="INFO").upper()
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "filters": {
        "request_id": {"()": "config.middleware.RequestIdFilter"},
    },
    "formatters": {
        "console": {
            "format": "{asctime} {levelname} {name} [{request_id}] {message}",
            "style": "{",
        },
        "json": {"()": "config.log_formatters.JsonFormatter"},
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "filters": ["request_id"],
            "formatter": "json" if IS_PRODUCTION else "console",
        },
    },
    "root": {
        "handlers": ["console"],
        "level": LOG_LEVEL,
    },
    "loggers": {
        "django": {
            "handlers": ["console"],
            "level": LOG_LEVEL,
            "propagate": False,
        },
        "civictrace": {
            "handlers": ["console"],
            "level": LOG_LEVEL,
            "propagate": False,
        },
    },
}
