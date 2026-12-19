"""Django system checks for production hardening (Phase 8)."""

from django.conf import settings
from django.core.checks import Info, Warning, register


@register()
def production_hardening_checks(app_configs, **kwargs):
    """Warn about common production misconfigurations.

    These are advisory warnings so a deployment is never blocked; use
    ``python manage.py check --deploy`` during release review.
    """
    issues = []
    if not getattr(settings, "IS_PRODUCTION", False):
        return issues

    email_backend = str(getattr(settings, "EMAIL_BACKEND", ""))
    if any(
        marker in email_backend
        for marker in ("console", "locmem", "filebased", "dummy")
    ):
        issues.append(
            Warning(
                "Transactional email uses a non-delivering backend in production.",
                hint=(
                    "Set EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend "
                    "and configure EMAIL_HOST, EMAIL_PORT, EMAIL_HOST_USER, "
                    "EMAIL_HOST_PASSWORD and DEFAULT_FROM_EMAIL."
                ),
                id="core.W001",
            )
        )

    has_s3 = bool(getattr(settings, "AWS_STORAGE_BUCKET_NAME", ""))
    serve_local = bool(getattr(settings, "SERVE_MEDIA_FILES", False))
    if not has_s3 and not serve_local:
        issues.append(
            Warning(
                "Uploaded media is stored on local disk but is not served over HTTP.",
                hint=(
                    "Configure S3-compatible storage (AWS_STORAGE_BUCKET_NAME, "
                    "and optionally AWS_S3_ENDPOINT_URL / AWS_S3_CUSTOM_DOMAIN). "
                    "For a single-node deployment with a persistent volume, set "
                    "SERVE_MEDIA_FILES=True."
                ),
                id="core.W002",
            )
        )

    secret_key = str(getattr(settings, "SECRET_KEY", ""))
    if len(secret_key) < 50 or secret_key.startswith("django-insecure"):
        issues.append(
            Warning(
                "SECRET_KEY looks weak for production.",
                hint="Use a cryptographically random secret of at least 50 characters.",
                id="core.W003",
            )
        )

    if getattr(settings, "SECURE_SSL_REDIRECT", False) is False:
        issues.append(
            Info(
                "SECURE_SSL_REDIRECT is disabled.",
                hint=(
                    "Enable SECURE_SSL_REDIRECT unless TLS is enforced strictly at "
                    "a reverse proxy/load balancer."
                ),
                id="core.I001",
            )
        )

    if not getattr(settings, "REDIS_URL", ""):
        issues.append(
            Info(
                "REDIS_URL is not set; DRF throttling uses per-process LocMemCache.",
                hint=(
                    "Set REDIS_URL=redis://host:6379/1 so rate-limit counters are "
                    "shared across Gunicorn workers and survive restarts."
                ),
                id="core.I002",
            )
        )

    return issues
