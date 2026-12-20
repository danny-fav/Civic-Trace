"""Optional Cloudinary media storage backend for Django 5.x ``STORAGES``.

Only activated when Cloudinary credentials are configured in settings.
Stores report photos and resolution evidence under a configurable folder
prefix, returns HTTPS delivery URLs, and handles cleanup safely.
"""

from __future__ import annotations

import logging
import os
import posixpath
import uuid

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.files.storage import Storage
from django.utils.deconstruct import deconstructible

logger = logging.getLogger("civictrace.storage")


def _get_cloudinary():
    try:
        import cloudinary
        import cloudinary.api
        import cloudinary.uploader
        import cloudinary.utils
    except ImportError as exc:
        raise ImproperlyConfigured(
            "Cloudinary storage is configured but the 'cloudinary' package is "
            "not installed. Install backend requirements."
        ) from exc
    return cloudinary


@deconstructible
class CloudinaryMediaStorage(Storage):
    """Django Storage backend backed by Cloudinary for uploaded images."""

    def __init__(self, folder=None, secure=True, resource_type="image"):
        self.folder = (
            folder
            if folder is not None
            else getattr(settings, "CLOUDINARY_FOLDER", "civictrace")
        ).strip("/")
        self.secure = bool(secure)
        self.resource_type = resource_type

    def _public_id_from_name(self, name):
        """Convert a storage path like ``report_photos/2026/01/a.jpg`` to a public_id."""
        normalized = posixpath.normpath(str(name).replace("\\", "/")).lstrip("/")
        base, _ext = os.path.splitext(normalized)
        if not base or base == ".":
            base = uuid.uuid4().hex
        if self.folder and not base.startswith(f"{self.folder}/"):
            return f"{self.folder}/{base}"
        return base

    def _save(self, name, content):
        cloudinary = _get_cloudinary()
        public_id = self._public_id_from_name(name)
        if hasattr(content, "seek"):
            content.seek(0)
        result = cloudinary.uploader.upload(
            content,
            public_id=public_id,
            resource_type=self.resource_type,
            overwrite=False,
            unique_filename=False,
        )
        # Store the returned public_id (plus extension if provided) so both
        # url() and delete() remain deterministic and exact.
        returned_id = result.get("public_id") or public_id
        fmt = (result.get("format") or "").strip().lstrip(".")
        return f"{returned_id}.{fmt}" if fmt else returned_id

    def delete(self, name):
        if not name:
            return
        cloudinary = _get_cloudinary()
        public_id = self._public_id_from_name(name)
        try:
            cloudinary.uploader.destroy(
                public_id,
                resource_type=self.resource_type,
                invalidate=True,
            )
        except Exception:
            logger.warning(
                "cloudinary_delete_failed",
                extra={"event": "cloudinary_delete_failed", "public_id": public_id},
            )

    def exists(self, name):
        # Always allow Django to delegate unique naming to _save / caller.
        # Returning False avoids an extra network round-trip on every upload.
        return False

    def url(self, name):
        if not name:
            return ""
        raw = str(name)
        if raw.startswith(("http://", "https://")):
            return raw
        cloudinary = _get_cloudinary()
        normalized = posixpath.normpath(raw.replace("\\", "/")).lstrip("/")
        public_id, ext = os.path.splitext(normalized)
        options = {
            "resource_type": self.resource_type,
            "secure": self.secure,
        }
        if ext:
            options["format"] = ext.lstrip(".")
        delivery_url, _ = cloudinary.utils.cloudinary_url(public_id, **options)
        return delivery_url
