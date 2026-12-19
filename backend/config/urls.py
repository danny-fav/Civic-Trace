"""CivicTrace URL configuration.

The `urlpatterns` list routes URLs to views. All API endpoints are
versioned under /api/v1/ to match the frontend API client's base URL.

Uploaded report photos are stored under MEDIA_ROOT and exposed via
image_url values of the form <origin>/media/... . In local development
(DEBUG=True) those files are served by Django's static() helper.
Production media is served from S3-compatible storage (default) or, for
single-node/Compose parity only, via SERVE_MEDIA_FILES=True.
"""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path, re_path
from django.views.static import serve

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/v1/", include("core.urls")),
]

if settings.DEBUG:
    # Development-only serving of user-uploaded report photos so that
    # image_url values returned by the API resolve in local development.
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
elif getattr(settings, "SERVE_MEDIA_FILES", False):
    # Explicit opt-in for single-node / Docker Compose parity deployments
    # without object storage. Prefer S3-compatible storage or a reverse
    # proxy in real production.
    _media_prefix = settings.MEDIA_URL.lstrip("/")
    urlpatterns += [
        re_path(
            rf"^{_media_prefix}(?P<path>.*)$",
            serve,
            {"document_root": settings.MEDIA_ROOT},
        ),
    ]