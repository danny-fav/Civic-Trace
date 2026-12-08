"""CivicTrace URL configuration.

The `urlpatterns` list routes URLs to views. All API endpoints are
versioned under /api/v1/ to match the frontend API client's base URL.

Uploaded report photos are stored under MEDIA_ROOT and exposed via
image_url values of the form <origin>/media/... . In local development
(DEBUG=True) those files are served by Django's static() helper.
static() registers no route when DEBUG is False, so this development
convenience can never expose local media files when DEBUG=False.
Production media serving is intentionally out of scope for this
configuration and must be provided by the deployment layer.
"""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/v1/", include("core.urls")),
]

if settings.DEBUG:
    # Development-only serving of user-uploaded report photos so that
    # image_url values returned by the API resolve in local development.
    # The explicit DEBUG guard keeps this route out of the production
    # urlpatterns; static() additionally returns [] when DEBUG is False.
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)