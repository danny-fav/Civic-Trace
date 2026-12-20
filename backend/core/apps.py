"""CivicTrace core application configuration."""

from django.apps import AppConfig


class CoreConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "core"

    def ready(self):
        # Register advisory production hardening checks.
        from . import checks  # noqa: F401
