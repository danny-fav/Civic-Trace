"""Structured JSON log formatting for production deployments."""

import json
import logging
from datetime import datetime, timezone


class JsonFormatter(logging.Formatter):
    """Render log records as single-line JSON for log aggregators.

    Includes the request id injected by ``RequestIdFilter`` and selected
    structured ``extra`` fields emitted by ``RequestLoggingMiddleware``.
    Exceptions are serialized as strings with tracebacks.
    """

    EXTRA_FIELDS = ("method", "path", "status_code", "duration_ms")

    def format(self, record):
        payload = {
            "timestamp": datetime.fromtimestamp(
                record.created, tz=timezone.utc
            ).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "request_id": getattr(record, "request_id", "-"),
        }
        for field in self.EXTRA_FIELDS:
            if hasattr(record, field):
                payload[field] = getattr(record, field)
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str, separators=(",", ":"))
