"""CivicTrace Django configuration."""

from datetime import timedelta

from decouple import config
from django.core.exceptions import ImproperlyConfigured
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlparse

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent

# Determine environment explicitly; defaults to local development.
DJANGO_ENV = config("DJANGO_ENV", default="development")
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
STATICFILES_STORAGE = "whitenoise.storage.CompressedManifestStaticFilesStorage"

# Media files (user-uploaded report photos)
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"

# Default primary key field type
# https://docs.djangoproject.com/en/stable/ref/settings/#default-auto-field

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Custom user model: email-based authentication
AUTH_USER_MODEL = "core.User"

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
