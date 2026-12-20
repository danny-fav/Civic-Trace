"""Request correlation ids and structured access logging."""

import contextvars
import logging
import re
import time
import uuid

request_id_var = contextvars.ContextVar("request_id", default="-")
_SAFE_REQUEST_ID = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


class RequestIdFilter(logging.Filter):
    """Attach the current request id to every log record."""

    def filter(self, record):
        if not getattr(record, "request_id", None):
            record.request_id = request_id_var.get("-")
        return True


class RequestLoggingMiddleware:
    """Assign a request id, log request completion, and expose X-Request-ID.

    Safe client-supplied ``X-Request-ID`` values (1-64 chars of alphanumerics,
    dot, underscore, dash) are preserved for cross-service correlation;
    otherwise a fresh UUID4 hex id is generated.
    """

    def __init__(self, get_response):
        self.get_response = get_response
        self.logger = logging.getLogger("civictrace.requests")

    def __call__(self, request):
        supplied = (request.headers.get("X-Request-ID") or "").strip()
        request_id = supplied if _SAFE_REQUEST_ID.match(supplied) else uuid.uuid4().hex
        token = request_id_var.set(request_id)
        request.request_id = request_id
        start = time.monotonic()
        status_code = 500
        try:
            response = self.get_response(request)
            status_code = response.status_code
            response["X-Request-ID"] = request_id
            return response
        finally:
            duration_ms = round((time.monotonic() - start) * 1000, 2)
            level = logging.ERROR if status_code >= 500 else logging.INFO
            self.logger.log(
                level,
                "request_completed",
                extra={
                    "request_id": request_id,
                    "method": request.method,
                    "path": request.path,
                    "status_code": status_code,
                    "duration_ms": duration_ms,
                },
            )
            request_id_var.reset(token)
