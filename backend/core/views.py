"""CivicTrace core API views.

Stage 3 implements only the health endpoint. Stage 4D adds authentication
endpoints. Stage 4E.1 adds report and category endpoints.
"""

import hashlib
import logging
import re
import secrets
import time
from datetime import timedelta

from decimal import Decimal, InvalidOperation
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import check_password
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.http import HttpResponse
from django.db import IntegrityError, OperationalError, connection, transaction
from django.db.models import Count, F, Q
from django.middleware.csrf import get_token
from django.utils import timezone
from django.views.decorators.csrf import csrf_protect
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle
from rest_framework_simplejwt.tokens import RefreshToken

from core.models import (
    AccountAppeal,
    AI_SUGGESTION_CATEGORY,
    AI_SUGGESTION_PRIORITY,
    AI_SUGGESTION_STATUS_ACCEPTED,
    AI_SUGGESTION_STATUS_PENDING,
    AI_SUGGESTION_STATUS_REJECTED,
    AI_SUGGESTION_STATUS_SUPERSEDED,
    AI_MODE_SHADOW,
    Category,
    MODERATION_ACTION_FLAG_DISMISSED,
    MODERATION_ACTION_FLAG_RESOLVED,
    MODERATION_ACTION_REPORT_HIDDEN,
    MODERATION_ACTION_REPORT_RESTORED,
    Notification,
    Organization,
    OrganizationClaimRequest,
    PasswordResetToken,
    REPORT_PRIORITY_CHOICES,
    Report,
    ReportAISuggestion,
    ReportComment,
    ReportCounter,
    ReportFlag,
    ReportModerationEvent,
    ReportPhoto,
    ReportResolutionPhoto,
    REPORT_FLAG_STATUS_DISMISSED,
    REPORT_FLAG_STATUS_PENDING,
    REPORT_FLAG_STATUS_RESOLVED,
    ReportStatusHistory,
    ReportSupport,
    ReportTriage,
    ReportTriageDecision,
    TRIAGE_DECISION_ACCEPTED,
    TRIAGE_DECISION_OVERRIDDEN,
    User,
    UserOrganizationHistory,
    UserRoleHistory,
    assign_user_organization,
    change_user_role,
    create_notification,
    deactivate_user,
    reactivate_user,
)
from core.ai import (
    AIProviderError,
    AIUnavailableError,
    ai_status_payload,
    generate_chat_answer,
    generate_ai_suggestions_for_report,
)
from core.analytics import build_analytics, build_reports_csv
from core.triage import (
    build_triage_overview,
    record_triage_decision,
    refresh_report_triage,
    serialize_triage,
)
from core.permissions import IsAuthority, IsPlatformAdmin, IsReportReporter, IsResident
from core.serializers import (
    AIReviewDecisionSerializer,
    AdminOrganizationSerializer,
    AdminUserDetailSerializer,
    AdminUserListSerializer,
    AdminUserOrganizationUpdateSerializer,
    AdminUserProfileUpdateSerializer,
    CategorySerializer,
    CategoryUpdateSerializer,
    ChangePasswordSerializer,
    MAX_PHOTOS_PER_REPORT,
    MAX_RESOLUTION_PHOTOS_PER_REPORT,
    NotificationSerializer,
    OrganizationApprovalSerializer,
    OrganizationClaimCreateSerializer,
    OrganizationClaimDecisionSerializer,
    OrganizationClaimSerializer,
    OrganizationRequestCreateSerializer,
    OrganizationRequestStatusSerializer,
    OrganizationSerializer,
    OrganizationUpdateSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    PublicOrganizationSerializer,
    ReportAssignmentSerializer,
    ReportCommentCreateSerializer,
    ReportCommentSerializer,
    ReportCreateSerializer,
    ReportDetailSerializer,
    ReportEditSerializer,
    ReportFlagAdminSerializer,
    ReportFlagCreateSerializer,
    ReportFlagDecisionSerializer,
    ReportListSerializer,
    ReportMapMarkerSerializer,
    ReportModerationEventSerializer,
    ReportPhotoSerializer,
    ReportPhotoUploadSerializer,
    ReportResolutionPhotoSerializer,
    ReportResolutionPhotoUploadSerializer,
    ReportStatusUpdateSerializer,
    ReportStatusHistorySerializer,
    ReportVisibilitySerializer,
    StatusUpdateConflictError,
    TriageApplySerializer,
    UserOrganizationHistorySerializer,
    UserProfileUpdateSerializer,
    UserRoleHistorySerializer,
    UserSerializer,
    UserStatusHistorySerializer,
)


class SequenceExhaustedError(Exception):
    """Raised when the yearly reference sequence is exhausted (0001-9999)."""


logger = logging.getLogger("civictrace.core")


class LoginRateThrottle(AnonRateThrottle):
    """Throttle for login attempts: 5 per minute per client IP."""
    rate = "5/min"


class RegistrationRateThrottle(AnonRateThrottle):
    """Throttle for registration attempts: 5 per hour per client IP."""
    rate = "5/hour"


class PasswordResetRateThrottle(AnonRateThrottle):
    """Throttle for password-reset requests: 5 per hour per client IP."""

    rate = "5/hour"


class PasswordResetConfirmRateThrottle(AnonRateThrottle):
    """Throttle for password-reset confirmations: 10 per minute per client IP."""

    rate = "10/min"


class ChangePasswordRateThrottle(UserRateThrottle):
    """Throttle for authenticated password changes: 5 per minute per user."""

    rate = "5/min"


class OrganizationOnboardingRateThrottle(UserRateThrottle):
    """Throttle for organization onboarding/claim submissions."""

    rate = "10/hour"


class CommentCreateRateThrottle(UserRateThrottle):
    """Throttle for comment creation: 5 per minute per authenticated user.

    Only POST requests are throttled; public comment listing (GET) is
    never throttled.
    """

    rate = "5/min"

    def allow_request(self, request, view):
        if request.method != "POST":
            return True
        return super().allow_request(request, view)


class SupportRateThrottle(UserRateThrottle):
    """Throttle for support toggles: 20 per minute per authenticated user."""
    rate = "20/min"


class FlagRateThrottle(UserRateThrottle):
    """Throttle for flag creation: 5 per minute per authenticated user."""
    rate = "5/min"


class MediaUploadRateThrottle(UserRateThrottle):
    """Throttle for photo/evidence uploads: 60 per hour per authenticated user.

    Only POST requests are throttled; read endpoints are never throttled.
    Complements per-report photo count limits and serializer file-size/type
    validation to contain storage abuse.
    """

    rate = "60/hour"

    def allow_request(self, request, view):
        if request.method != "POST":
            return True
        return super().allow_request(request, view)


class ReportCreateRateThrottle(UserRateThrottle):
    """Throttle for report submission: 10 per hour per authenticated resident.

    Only POST (report creation) is throttled; public report listing, search,
    and map queries are never throttled.
    """

    rate = "10/hour"

    def allow_request(self, request, view):
        if request.method != "POST":
            return True
        return super().allow_request(request, view)


class AISuggestionRateThrottle(UserRateThrottle):
    """Throttle for AI suggestion generation: 20 per hour per user.

    Only POST (generation) is throttled; listing status/suggestions and
    human accept/reject decisions are not throttled.
    """

    rate = "20/hour"

    def allow_request(self, request, view):
        if request.method != "POST":
            return True
        return super().allow_request(request, view)


class ChatRateThrottle(AnonRateThrottle):
    """Throttle public chatbot requests: 30 per minute per client IP."""

    rate = "30/min"


def _refresh_triage_safe(report):
    """Refresh deterministic triage without breaking the primary request."""
    try:
        refresh_report_triage(report)
    except Exception:
        logger.exception(
            "triage_refresh_failed",
            extra={
                "event": "triage_refresh_failed",
                "report_id": getattr(report, "id", None),
            },
        )


def _is_reference_uniqueness_violation(exc):
    """Identify a unique-constraint violation on Report.reference.

    Uses backend-specific diagnostics where available:
    - SQLite: error message contains "UNIQUE constraint failed" and "reference"
    - PostgreSQL (psycopg2): pgcode == '23505' (unique_violation)
    - PostgreSQL (psycopg3): sqlstate == '23505' (unique_violation)
    """
    msg = str(exc)
    if "UNIQUE constraint failed" in msg and "reference" in msg:
        return True
    pgcode = getattr(exc, "pgcode", None)
    sqlstate = getattr(exc, "sqlstate", None)
    if pgcode == "23505" or sqlstate == "23505":
        return True
    return False


def _is_retryable_lock_error(exc):
    """Identify transient database-lock/contention errors.

    - SQLite: error message contains "locked" or "busy"
    - PostgreSQL: SQLSTATE 55P03 (cannot_act_now), 40P01 (deadlock_detected),
      40001 (serialization_failure)
    """
    msg = str(exc)
    if "locked" in msg or "busy" in msg:
        return True
    pgcode = getattr(exc, "pgcode", None)
    sqlstate = getattr(exc, "sqlstate", None)
    if pgcode in ("55P03", "40P01", "40001") or sqlstate in ("55P03", "40P01", "40001"):
        return True
    return False


def allocate_reference_and_create_report(validated_data, reporter):
    """Allocate a reference and create a Report atomically.

    Valid sequence range: 0001 through 9999.
    Counter increment and report creation commit or roll back together.
    On sequence exhaustion, raises SequenceExhaustedError (transaction rolled back).
    On reference uniqueness collision, returns (None, "reference_collision").
    On transient lock error, retries up to 5 times with fresh transactions.
    """
    year = timezone.now().year
    max_attempts = 5
    retry_delay = 0.05  # 50ms bounded delay

    for attempt in range(max_attempts):
        try:
            with transaction.atomic():
                # Ensure yearly counter row exists (unique constraint on year)
                counter, _ = ReportCounter.objects.get_or_create(
                    year=year,
                    defaults={"last_number": 0},
                )

                # Atomic increment via F() — acquires write lock
                ReportCounter.objects.filter(pk=counter.pk).update(
                    last_number=F("last_number") + 1,
                )

                # Read back incremented value (same transaction, lock still held)
                counter = ReportCounter.objects.get(pk=counter.pk)
                number = counter.last_number

                # Exhaustion check: valid range 0001-9999
                if number > 9999:
                    raise SequenceExhaustedError()

                reference = f"CT-{year}-{number:04d}"

                # Create report in the SAME transaction
                report = Report.objects.create(
                    reference=reference,
                    reporter=reporter,
                    **validated_data,
                )
                return report, None

        except SequenceExhaustedError:
            # Atomic block rolled back; counter unchanged at last committed value
            return None, "exhausted"

        except IntegrityError as exc:
            # Atomic block rolled back by IntegrityError
            if _is_reference_uniqueness_violation(exc):
                return None, "reference_collision"
            # Unexpected integrity failure — propagate to server-error handling
            raise

        except OperationalError as exc:
            if not _is_retryable_lock_error(exc):
                raise  # Non-transient: normal server-error handling
            if attempt == max_attempts - 1:
                raise  # Retries exhausted — normal server-error handling
            time.sleep(retry_delay)
            continue  # Fresh transaction on next iteration

    return None, "exhausted"


@api_view(["GET"])
@permission_classes([AllowAny])
def health(request):
    """Liveness check endpoint.

    Returns a small JSON response confirming the backend process is running.
    No authentication required. No sensitive configuration exposed. Does not
    touch the database, so it stays fast for uptime probes during DB failover.
    """
    return Response({"status": "ok", "service": "civictrace-backend"})


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([ChatRateThrottle])
def public_chat(request):
    """Answer CivicTrace navigation and public report questions."""
    message = str(request.data.get("message") or "").strip()
    history = request.data.get("history")
    if not message:
        return Response(
            {"detail": "Message is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if len(message) > 500:
        return Response(
            {"detail": "Message must be 500 characters or fewer."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if not isinstance(history, list):
        history = []

    visible_reports = Report.objects.filter(is_hidden=False)
    categories = list(
        Category.objects.filter(is_active=True)
        .order_by("name")
        .values_list("name", flat=True)
    )
    context = {
        "visible_report_count": visible_reports.count(),
        "categories": categories,
        "statuses": [
            "Submitted",
            "Under Review",
            "Needs Information",
            "Accepted",
            "In Progress",
            "Resolved",
            "Rejected",
        ],
    }

    reference_match = re.search(r"\bCT-\d{4}-\d{4}\b", message.upper())
    if reference_match:
        report = visible_reports.filter(reference=reference_match.group(0)).first()
        if report:
            context["matched_report"] = {
                "reference": report.reference,
                "title": report.title,
                "category": report.category.name,
                "status": report.status,
                "state": report.state,
                "lga": report.lga,
                "location": report.location,
                "updated_at": report.updated_at.isoformat(),
            }

    try:
        result = generate_chat_answer(message, history=history, context=context)
        if reference_match and "matched_report" in context:
            report_context = context["matched_report"]
            result["answer"] = (
                f"{report_context['reference']} is “{report_context['title']}”, "
                f"reported under {report_context['category']} in "
                f"{report_context['lga']}, {report_context['state']}. "
                f"Current status: {report_context['status']}."
            )
        lower_message = message.lower()
        if reference_match:
            suggested_questions = [
                "What is the status of this report?",
                "How do report updates work?",
                "Can I support this report?",
            ]
        elif "report" in lower_message or "submit" in lower_message:
            suggested_questions = [
                "What details should I include?",
                "Which category should I choose?",
                "Can I add photos to a report?",
            ]
        elif "status" in lower_message or "track" in lower_message:
            suggested_questions = [
                "How do I find my report?",
                "What does In Progress mean?",
                "Can I receive report updates?",
            ]
        elif "find" in lower_message or "search" in lower_message:
            suggested_questions = [
                "How do I search by location?",
                "How do I filter report categories?",
                "How do I report a similar issue?",
            ]
        else:
            suggested_questions = [
                "How do I report an issue?",
                "How can I find existing reports?",
                "Explain report statuses",
            ]
        result["suggested_questions"] = suggested_questions
        return Response(result, status=status.HTTP_200_OK)
    except AIProviderError as exc:
        return Response(
            {
                "detail": str(exc),
                "answer": "The live assistant is temporarily unavailable. CivicTrace navigation and report guidance remain available.",
                "provider": "heuristic",
                "model": "civictrace-heuristic-v1",
            },
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )


def _database_ready():
    """Return True when a trivial query succeeds against the default DB."""
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
        return True
    except Exception:
        logger.exception("readiness_database_check_failed")
        return False


@api_view(["GET"])
@permission_classes([AllowAny])
def health_ready(request):
    """Readiness check endpoint (database connectivity included).

    GET /api/v1/health/ready/
    Returns 200 with ``checks.database == "ok"`` when the database responds,
    otherwise 503 with ``status == "error"`` and no sensitive details.
    """
    database_ok = _database_ready()
    payload = {
        "status": "ok" if database_ok else "error",
        "service": "civictrace-backend",
        "checks": {"database": "ok" if database_ok else "error"},
    }
    return Response(
        payload,
        status=status.HTTP_200_OK if database_ok else status.HTTP_503_SERVICE_UNAVAILABLE,
    )


@api_view(["GET"])
@permission_classes([AllowAny])
def csrf_token(request):
    """CSRF token issuance endpoint.

    Issues a CSRF cookie and returns the CSRF token in the JSON response.
    No authentication required. Does not issue access or refresh tokens.
    """
    token = get_token(request)
    return Response({"csrfToken": token})


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([RegistrationRateThrottle])
def register(request):
    """Register a new resident account.

    Public endpoint. Always creates a resident account regardless of any
    role or organization fields the client may send. Returns a generic
    success message without exposing tokens or internal details.
    """
    from core.serializers import RegistrationSerializer

    serializer = RegistrationSerializer(data=request.data)
    if serializer.is_valid():
        serializer.save()
        return Response(
            {"detail": "Account created successfully."},
            status=status.HTTP_201_CREATED,
        )
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([LoginRateThrottle])
@csrf_protect
def login(request):
    """Authenticate a user and issue access + refresh tokens.

    Validates email and password. On success, returns the access token in
    the response body and sets the refresh token in an HttpOnly cookie.
    All failures return a generic error message to avoid account
    enumeration.
    """
    from core.serializers import LoginSerializer

    submitted_email = str(request.data.get("email") or "").strip().lower()
    submitted_password = str(request.data.get("password") or "")
    inactive_user = User.objects.filter(email__iexact=submitted_email).first()
    if (
        inactive_user is not None
        and not inactive_user.is_active
        and check_password(submitted_password, inactive_user.password)
    ):
        return Response(
            {
                "detail": "Your account has been suspended.",
                "code": "account_suspended",
                "appeal_allowed": True,
            },
            status=status.HTTP_403_FORBIDDEN,
        )

    serializer = LoginSerializer(
        data=request.data, context={"request": request}
    )
    if not serializer.is_valid():
        return Response(
            {"detail": "Invalid email or password."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    user = serializer.validated_data["user"]

    refresh = RefreshToken.for_user(user)
    access = refresh.access_token

    response = Response({"access": str(access)}, status=status.HTTP_200_OK)
    response.set_cookie(
        settings.REFRESH_TOKEN_COOKIE_NAME,
        str(refresh),
        httponly=True,
        secure=settings.SESSION_COOKIE_SECURE,
        samesite=settings.SESSION_COOKIE_SAMESITE,
        path="/",
    )
    return response


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([PasswordResetRateThrottle])
def account_appeal(request):
    """Submit an appeal for a suspended account."""
    email = str(request.data.get("email") or "").strip().lower()
    message = str(request.data.get("message") or "").strip()
    if not email:
        return Response(
            {"detail": "Email address is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if len(message) < 20:
        return Response(
            {"detail": "Please explain the appeal in at least 20 characters."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if len(message) > 2000:
        return Response(
            {"detail": "The appeal must be 2000 characters or fewer."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    user = User.objects.filter(email__iexact=email).first()
    if user is not None and not user.is_active:
        AccountAppeal.objects.create(email=user.email, message=message)
    return Response(
        {
            "detail": "If this is a suspended CivicTrace account, its appeal has been submitted for review.",
        },
        status=status.HTTP_200_OK,
    )


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([LoginRateThrottle])
@csrf_protect
def refresh_token(request):
    """Rotate refresh token and issue a new access token.

    Reads the refresh token from the HttpOnly cookie. Verifies it is not
    blacklisted and the user is still active. On success, blacklists the
    old refresh token, issues a new access token and a new refresh token
    (rotation), and sets the new refresh token in the HttpOnly cookie.
    """
    refresh_token = request.COOKIES.get(settings.REFRESH_TOKEN_COOKIE_NAME)
    if not refresh_token:
        return Response(
            {"detail": "Invalid or expired refresh token."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    try:
        refresh = RefreshToken(refresh_token)
    except Exception:
        return Response(
            {"detail": "Invalid or expired refresh token."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    user_id = refresh.payload.get("user_id")
    if not user_id:
        return Response(
            {"detail": "Invalid or expired refresh token."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    try:
        user = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return Response(
            {"detail": "Invalid or expired refresh token."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    if not user.is_active:
        return Response(
            {"detail": "Invalid or expired refresh token."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    # Rotate atomically: blacklist the old refresh token and issue a new pair.
    # If either step fails, no new tokens are issued and the client gets a 500.
    try:
        with transaction.atomic():
            refresh.blacklist()
            new_refresh = RefreshToken.for_user(user)
            new_access = new_refresh.access_token
    except Exception:
        return Response(
            {"detail": "Token rotation failed."},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    response = Response({"access": str(new_access)}, status=status.HTTP_200_OK)
    response.set_cookie(
        settings.REFRESH_TOKEN_COOKIE_NAME,
        str(new_refresh),
        httponly=True,
        secure=settings.SESSION_COOKIE_SECURE,
        samesite=settings.SESSION_COOKIE_SAMESITE,
        path="/",
    )
    return response


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@csrf_protect
def logout(request):
    """Log out the authenticated user.

    Blacklists the refresh token from the HttpOnly cookie and clears the
    cookie. Requires a valid access token for authentication.
    """
    refresh_token = request.COOKIES.get(settings.REFRESH_TOKEN_COOKIE_NAME)
    if refresh_token:
        try:
            token = RefreshToken(refresh_token)
            token.blacklist()
        except Exception:
            pass

    response = Response(status=status.HTTP_204_NO_CONTENT)
    response.delete_cookie(settings.REFRESH_TOKEN_COOKIE_NAME, path="/")
    return response


def _blacklist_outstanding_refresh_tokens(user):
    """Blacklist every outstanding refresh token for a user."""
    from rest_framework_simplejwt.token_blacklist.models import (
        BlacklistedToken,
        OutstandingToken,
    )

    for outstanding in OutstandingToken.objects.filter(user=user):
        BlacklistedToken.objects.get_or_create(token=outstanding)


def _issue_password_reset_token(user):
    """Create a single active hashed reset token and return the raw token."""
    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    now = timezone.now()
    try:
        ttl_minutes = int(settings.PASSWORD_RESET_TIMEOUT_MINUTES)
    except (AttributeError, TypeError, ValueError):
        ttl_minutes = 30
    expires_at = now + timedelta(minutes=ttl_minutes)

    # Only the newest reset link remains valid for a user.
    PasswordResetToken.objects.filter(user=user, used_at__isnull=True).update(
        used_at=now
    )
    PasswordResetToken.objects.create(
        user=user,
        token_hash=token_hash,
        expires_at=expires_at,
    )
    return raw_token


def _send_password_reset_email(user, raw_token):
    """Send the reset link over the configured email backend (best effort)."""
    frontend = getattr(settings, "FRONTEND_URL", "http://localhost:5173").rstrip("/")
    reset_url = f"{frontend}/reset-password?token={raw_token}"
    ttl_minutes = getattr(settings, "PASSWORD_RESET_TIMEOUT_MINUTES", 30)
    display_name = user.name or "there"
    subject = "Reset your CivicTrace password"
    body = (
        f"Hello {display_name},\n\n"
        "We received a request to reset your CivicTrace password. "
        "Open the link below to choose a new password:\n\n"
        f"{reset_url}\n\n"
        f"This link expires in {ttl_minutes} minutes and can be used once. "
        "If you did not request a password reset, you can ignore this email.\n\n"
        "CivicTrace"
    )
    try:
        send_mail(
            subject,
            body,
            settings.DEFAULT_FROM_EMAIL,
            [user.email],
            fail_silently=False,
        )
    except Exception:
        # Email delivery must not reveal account existence or break the response.
        logger.exception(
            "transactional_email_failed",
            extra={"email_kind": "password_reset"},
        )


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([PasswordResetRateThrottle])
def password_reset_request(request):
    """Request a password reset email.

    POST /api/v1/auth/password-reset/ with {"email": "..."}

    Always returns the same generic message whether or not the account
    exists, preventing account enumeration.
    """
    serializer = PasswordResetRequestSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    email = serializer.validated_data["email"].strip().lower()
    generic_detail = (
        "If an account with that email exists, a password reset link has been sent."
    )
    user = User.objects.filter(email__iexact=email, is_active=True).first()
    if user is not None:
        raw_token = _issue_password_reset_token(user)
        _send_password_reset_email(user, raw_token)
    return Response({"detail": generic_detail}, status=status.HTTP_200_OK)


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([PasswordResetConfirmRateThrottle])
def password_reset_confirm(request):
    """Confirm a password reset with a single-use, expiring token.

    POST /api/v1/auth/password-reset/confirm/ with
    {"token": "...", "password": "...", "password_confirm": "..."}.
    """
    serializer = PasswordResetConfirmSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    raw_token = serializer.validated_data["token"].strip()
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    invalid = Response(
        {"detail": "Invalid or expired reset token."},
        status=status.HTTP_400_BAD_REQUEST,
    )

    with transaction.atomic():
        token = (
            PasswordResetToken.objects.select_for_update()
            .select_related("user")
            .filter(token_hash=token_hash)
            .first()
        )
        if token is None:
            return invalid
        now = timezone.now()
        if token.used_at is not None or token.expires_at <= now:
            return invalid
        if not token.user.is_active:
            return invalid

        user = User.objects.select_for_update().get(pk=token.user_id)
        user.set_password(serializer.validated_data["password"])
        user.save(update_fields=["password"])
        token.used_at = now
        token.save(update_fields=["used_at"])
        _blacklist_outstanding_refresh_tokens(user)

    return Response(
        {"detail": "Password has been reset successfully."},
        status=status.HTTP_200_OK,
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([ChangePasswordRateThrottle])
def change_password(request):
    """Change the authenticated user's password.

    POST /api/v1/auth/change-password/ with
    {"current_password", "new_password", "new_password_confirm"}.

    Verifies the current password, validates the new password, and
    blacklists all outstanding refresh tokens so other sessions must sign
    in again.
    """
    serializer = ChangePasswordSerializer(
        data=request.data, context={"user": request.user}
    )
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        user = User.objects.select_for_update().get(pk=request.user.pk)
        user.set_password(serializer.validated_data["new_password"])
        user.save(update_fields=["password"])
        _blacklist_outstanding_refresh_tokens(user)

    return Response(
        {"detail": "Password changed successfully."},
        status=status.HTTP_200_OK,
    )


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def me(request):
    """Return or update the current authenticated user's profile.

    GET: Return only safe, read-only fields.
    PATCH: Update only request.user's editable profile fields
    (name, state, lga). Protected fields are rejected explicitly.
    """
    if request.method == "GET":
        serializer = UserSerializer(request.user)
        return Response(serializer.data, status=status.HTTP_200_OK)

    serializer = UserProfileUpdateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    user = request.user
    if "name" in serializer.validated_data:
        user.name = serializer.validated_data["name"]
    if "state" in serializer.validated_data:
        user.state = serializer.validated_data["state"]
    if "lga" in serializer.validated_data:
        user.lga = serializer.validated_data["lga"]
    user.save()
    return Response(UserSerializer(user).data, status=status.HTTP_200_OK)


@api_view(["GET", "POST"])
@permission_classes([AllowAny])
def category_list_create(request):
    """List categories or create a new category.

    GET: Public endpoint. Returns only categories with is_active=True.
    Platform administrators may pass ``?include_inactive=1`` to include
    inactive categories for management.
    POST: Platform administrator only. Creates a new category.
    """
    if request.method == "GET":
        is_admin = bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == "admin"
        )
        include_inactive = str(
            request.query_params.get("include_inactive", "")
        ).strip().lower() in ("1", "true", "yes")
        queryset = Category.objects.all()
        if not (is_admin and include_inactive):
            queryset = queryset.filter(is_active=True)
        serializer = CategorySerializer(queryset.order_by("name"), many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    # POST: platform admin only
    if not (request.user and request.user.is_authenticated and request.user.role == "admin"):
        return Response(
            {"detail": "Platform administrator role required."},
            status=status.HTTP_403_FORBIDDEN,
        )
    serializer = CategorySerializer(data=request.data)
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(["PATCH"])
@permission_classes([IsPlatformAdmin])
def category_detail_edit(request, category_id):
    """Edit or activate/deactivate a category (platform admin only).

    PATCH /api/v1/categories/<id>/ — accepts any subset of name,
    description, sla_hours, lead_agency, and is_active. The slug is
    immutable so existing report references remain stable.
    """
    try:
        category = Category.objects.get(id=category_id)
    except Category.DoesNotExist:
        return Response(
            {"detail": "Category not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    serializer = CategoryUpdateSerializer(
        data=request.data, partial=True, category=category
    )
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    for field, value in serializer.validated_data.items():
        setattr(category, field, value)
    category.save()
    return Response(CategorySerializer(category).data, status=status.HTTP_200_OK)


@api_view(["GET", "POST"])
@throttle_classes([ReportCreateRateThrottle])
def report_list_create(request):
    """List reports or create a new report.

    GET: Public endpoint with optional filtering.
    POST: Authenticated residents only. Creates a new report.
    """
    if request.method == "GET":
        return _report_list(request)

    # POST: authenticated resident only
    if not (request.user and request.user.is_authenticated and request.user.role == "resident"):
        return Response(
            {"detail": "Resident role required."},
            status=status.HTTP_403_FORBIDDEN,
        )
    return _report_create(request)


def _parse_report_bbox(request):
    """Parse optional ``bbox=min_lng,min_lat,max_lng,max_lat``.

    Returns ``(bounds, None)`` on success (or ``(None, None)`` when the
    parameter is absent) and ``(None, error_response)`` for malformed input.
    """
    raw = request.query_params.get("bbox")
    if raw is None or not str(raw).strip():
        return None, None
    parts = [part.strip() for part in str(raw).split(",")]
    error_response = Response(
        {
            "bbox": [
                "Invalid bbox. Use min_lng,min_lat,max_lng,max_lat within "
                "longitude [-180, 180] and latitude [-90, 90], with min values "
                "less than max values."
            ]
        },
        status=status.HTTP_400_BAD_REQUEST,
    )
    if len(parts) != 4 or any(part == "" for part in parts):
        return None, error_response
    try:
        min_lng, min_lat, max_lng, max_lat = [Decimal(part) for part in parts]
    except (InvalidOperation, ValueError):
        return None, error_response
    if not all(value.is_finite() for value in (min_lng, min_lat, max_lng, max_lat)):
        return None, error_response
    if not (-180 <= min_lng < max_lng <= 180):
        return None, error_response
    if not (-90 <= min_lat < max_lat <= 90):
        return None, error_response
    return (
        {
            "min_lng": min_lng,
            "min_lat": min_lat,
            "max_lng": max_lng,
            "max_lat": max_lat,
        },
        None,
    )


def _filter_public_reports(request):
    """Build the public report queryset with visibility and shared filters.

    Supports category, status, state, lga, search, optional bbox, and the
    admin-only ``include_hidden=1`` option. Returns ``(queryset, error)``.
    """
    queryset = Report.objects.select_related("category")

    is_admin = bool(
        request.user
        and request.user.is_authenticated
        and request.user.role == "admin"
    )
    include_hidden = str(
        request.query_params.get("include_hidden", "")
    ).strip().lower() in ("1", "true", "yes")
    if not (is_admin and include_hidden):
        queryset = queryset.filter(is_hidden=False)

    category_slug = request.query_params.get("category")
    if category_slug:
        queryset = queryset.filter(category__slug=category_slug)

    status_param = request.query_params.get("status")
    if status_param:
        queryset = queryset.filter(status=status_param)

    state = request.query_params.get("state")
    if state:
        queryset = queryset.filter(state=state)

    lga = request.query_params.get("lga")
    if lga:
        queryset = queryset.filter(lga=lga)

    search = request.query_params.get("search")
    if search:
        queryset = queryset.filter(
            Q(title__icontains=search)
            | Q(description__icontains=search)
            | Q(reference__icontains=search)
        )

    bounds, bbox_error = _parse_report_bbox(request)
    if bbox_error is not None:
        return None, bbox_error
    if bounds is not None:
        queryset = queryset.filter(
            latitude__gte=bounds["min_lat"],
            latitude__lte=bounds["max_lat"],
            longitude__gte=bounds["min_lng"],
            longitude__lte=bounds["max_lng"],
        )

    return queryset, None


def _report_list(request):
    """List reports with optional filtering.

    Public endpoint. Supports query params:
    - category (slug)
    - status
    - state
    - lga
    - search (title, description, reference)
    - bbox (min_lng,min_lat,max_lng,max_lat)
    - ordering (-created_at, created_at)
    """
    queryset, filter_error = _filter_public_reports(request)
    if filter_error is not None:
        return filter_error

    ordering = request.query_params.get("ordering", "-created_at")
    if ordering in ("-created_at", "created_at"):
        queryset = queryset.order_by(ordering)
    else:
        queryset = queryset.order_by("-created_at")

    # Pagination
    page_size = 20
    try:
        page = int(request.query_params.get("page", 1))
    except (TypeError, ValueError):
        page = 1
    if page < 1:
        page = 1

    queryset = queryset.select_related(
        "category", "assigned_agency"
    ).prefetch_related("photos", "resolution_photos", "supports")
    total = queryset.count()
    start = (page - 1) * page_size
    end = start + page_size
    page_results = queryset[start:end]

    serializer = ReportListSerializer(page_results, many=True, context={"request": request})
    return Response(
        {
            "count": total,
            "page": page,
            "page_size": page_size,
            "total_pages": (total + page_size - 1) // page_size,
            "results": serializer.data,
        },
        status=status.HTTP_200_OK,
    )


@api_view(["GET"])
def report_map_markers(request):
    """Return lightweight, privacy-safe markers for plotted reports.

    Public endpoint. Applies the same visibility and filter rules as the
    public report list (category, status, state, lga, search, bbox) but
    returns only reports with complete coordinates in one bounded payload.
    Supports ``limit`` (default 500, max 1000); ``truncated`` flags when
    more matching markers exist than were returned.
    """
    queryset, filter_error = _filter_public_reports(request)
    if filter_error is not None:
        return filter_error

    queryset = queryset.filter(
        latitude__isnull=False, longitude__isnull=False
    ).order_by("-created_at")

    raw_limit = request.query_params.get("limit")
    limit = 500
    if raw_limit is not None and str(raw_limit).strip() != "":
        try:
            limit = int(str(raw_limit).strip())
        except (TypeError, ValueError):
            return Response(
                {"limit": ["Limit must be an integer between 1 and 1000."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if limit < 1 or limit > 1000:
            return Response(
                {"limit": ["Limit must be an integer between 1 and 1000."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

    total = queryset.count()
    markers = list(queryset.prefetch_related("supports")[:limit])
    serializer = ReportMapMarkerSerializer(
        markers, many=True, context={"request": request}
    )
    returned = len(serializer.data)
    return Response(
        {
            "count": total,
            "returned": returned,
            "limit": limit,
            "truncated": total > returned,
            "markers": serializer.data,
        },
        status=status.HTTP_200_OK,
    )


@api_view(["GET"])
def report_locations(request):
    """Return live state/LGA filter options with visible report counts.

    Public endpoint derived from non-hidden reports, ordered alphabetically
    by state and LGA. Used to drive dependent state/LGA filters from live
    data while skipping empty values.
    """
    rows = (
        Report.objects.filter(is_hidden=False)
        .exclude(state="")
        .exclude(lga="")
        .values("state", "lga")
        .annotate(count=Count("id"))
        .order_by("state", "lga")
    )

    state_map = {}
    for row in rows:
        state_name = (row["state"] or "").strip()
        lga_name = (row["lga"] or "").strip()
        if not state_name or not lga_name:
            continue
        entry = state_map.setdefault(state_name, {"state": state_name, "count": 0, "lgas": []})
        entry["count"] += row["count"]
        entry["lgas"].append({"lga": lga_name, "count": row["count"]})

    states = [state_map[name] for name in sorted(state_map.keys())]
    return Response(
        {
            "count": sum(item["count"] for item in states),
            "states": states,
        },
        status=status.HTTP_200_OK,
    )


def _report_create(request):
    """Create a new report.

    Authenticated residents only. New reports always start as Submitted
    with Normal priority. The reporter is set from request.user.
    """
    serializer = ReportCreateSerializer(
        data=request.data, context={"request": request}
    )
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    validated_data = serializer.validated_data
    reporter = request.user

    report, error = allocate_reference_and_create_report(validated_data, reporter)

    if error == "exhausted":
        return Response(
            {"detail": "Unable to allocate reference number."},
            status=status.HTTP_409_CONFLICT,
        )
    if error == "reference_collision":
        return Response(
            {"detail": "Unable to allocate reference number."},
            status=status.HTTP_409_CONFLICT,
        )

    _refresh_triage_safe(report)

    return Response(
        ReportDetailSerializer(report).data,
        status=status.HTTP_201_CREATED,
    )


@api_view(["GET"])
@permission_classes([IsResident])
def resident_report_list(request):
    """List reports submitted by the authenticated resident.

    The queryset is scoped exclusively to ``request.user`` as the
    reporter. No client-supplied identifier (user id, reporter id, or
    query parameter) participates in ownership scoping; any additional
    query parameters other than ``page`` are ignored.
    """
    queryset = Report.objects.filter(reporter=request.user).order_by("-created_at")
    return _paginated_envelope(queryset, request)


@api_view(["GET", "PATCH"])
def report_detail_edit(request, report_id):
    """Retrieve or edit a single report.

    GET: Public endpoint. Never exposes private reporter information.
    PATCH: Original reporter only, while status is Submitted.
    """
    try:
        report = Report.objects.get(id=report_id)
    except Report.DoesNotExist:
        return Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    if report.is_hidden:
        user = request.user
        is_admin = bool(
            user and user.is_authenticated and user.role == "admin"
        )
        is_reporter = bool(
            user and user.is_authenticated and report.reporter_id == user.id
        )
        if not (is_admin or is_reporter):
            return Response(
                {"detail": "Report not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

    if request.method == "GET":
        serializer = ReportDetailSerializer(report, context={"request": request})
        return Response(serializer.data, status=status.HTTP_200_OK)

    # PATCH: authenticated resident, reporter of this report, status=Submitted
    if not (request.user and request.user.is_authenticated and request.user.role == "resident"):
        return Response(
            {"detail": "Resident role required."},
            status=status.HTTP_403_FORBIDDEN,
        )

    if report.reporter != request.user:
        return Response(
            {"detail": "You must be the reporter of this report."},
            status=status.HTTP_403_FORBIDDEN,
        )

    if report.status != "Submitted":
        return Response(
            {"detail": "Reports can only be edited while status is Submitted."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    serializer = ReportEditSerializer(
        report, data=request.data, partial=True, context={"request": request}
    )
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    serializer.save()
    _refresh_triage_safe(report)
    return Response(ReportDetailSerializer(report).data, status=status.HTTP_200_OK)


@api_view(["GET", "POST"])
@throttle_classes([MediaUploadRateThrottle])
def report_photos_list_create(request, report_id):
    """List photos for a report or upload a new photo.

    GET: Public endpoint. Returns photo URLs and metadata for a report.
    POST: Authenticated resident who owns the report. Uploads a photo.
    """
    try:
        report = Report.objects.get(id=report_id)
    except Report.DoesNotExist:
        return Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    if request.method == "GET":
        photos = report.photos.all()
        serializer = ReportPhotoSerializer(
            photos, many=True, context={"request": request}
        )
        return Response(serializer.data, status=status.HTTP_200_OK)

    # POST: authenticated resident who owns the report
    if not (
        request.user
        and request.user.is_authenticated
        and request.user.role == "resident"
    ):
        return Response(
            {"detail": "Resident role required."},
            status=status.HTTP_403_FORBIDDEN,
        )

    if report.reporter != request.user:
        return Response(
            {"detail": "You must be the reporter of this report."},
            status=status.HTTP_403_FORBIDDEN,
        )

    # Atomic upload with concurrency-safe photo count check.
    # select_for_update() acquires a database write lock on SQLite
    # (serializing all writers; SQLite does not support row-level locks)
    # or a row-level lock on PostgreSQL.
    # This prevents concurrent uploads from exceeding the photo limit.
    photo = None
    max_lock_retries = 5
    lock_retry_delay = 0.05  # 50ms bounded delay

    for attempt in range(max_lock_retries):
        try:
            with transaction.atomic():
                locked_report = Report.objects.select_for_update().get(
                    id=report_id
                )

                existing_count = ReportPhoto.objects.filter(
                    report=locked_report
                ).count()
                if existing_count >= MAX_PHOTOS_PER_REPORT:
                    return Response(
                        {"detail": "Maximum 4 photos per report."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                serializer = ReportPhotoUploadSerializer(
                    data=request.data,
                    context={"request": request, "report": locked_report},
                )
                if not serializer.is_valid():
                    return Response(
                        serializer.errors, status=status.HTTP_400_BAD_REQUEST
                    )

                try:
                    photo = serializer.save()
                except Exception:
                    # If a new file was written to storage but the database
                    # transaction fails, attempt to delete the stored file
                    # using Django's storage backend. Do not rely on the
                    # temporary UploadedFile object; use the stored file's
                    # name/path via the storage backend.
                    try:
                        if photo is not None:
                            stored_file = getattr(photo, "image", None)
                            if stored_file and hasattr(stored_file, "storage"):
                                stored_file.storage.delete(stored_file.name)
                    except Exception:
                        pass
                    raise

                photo_serializer = ReportPhotoSerializer(
                    photo, context={"request": request}
                )
                return Response(
                    photo_serializer.data, status=status.HTTP_201_CREATED
                )

        except OperationalError as exc:
            # Only retry on SQLite "database is locked" / PostgreSQL lock
            # contention errors. Other operational errors propagate.
            msg = str(exc)
            pgcode = getattr(exc, "pgcode", None)
            sqlstate = getattr(exc, "sqlstate", None)
            is_lock_error = (
                "locked" in msg
                or "busy" in msg
                or pgcode in ("55P03", "40P01", "40001")
                or sqlstate in ("55P03", "40P01", "40001")
            )
            if not is_lock_error:
                raise
            if attempt == max_lock_retries - 1:
                return Response(
                    {"detail": "Unable to process upload. Please try again."},
                    status=status.HTTP_409_CONFLICT,
                )
            time.sleep(lock_retry_delay)
            continue

    return Response(
        {"detail": "Unable to process upload. Please try again."},
        status=status.HTTP_409_CONFLICT,
    )


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def report_photo_delete(request, report_id, photo_id):
    """Remove one photo while a resident can still edit the report."""
    try:
        report = Report.objects.get(id=report_id)
    except Report.DoesNotExist:
        return Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )
    if report.reporter_id != request.user.id:
        return Response(
            {"detail": "You must be the reporter of this report."},
            status=status.HTTP_403_FORBIDDEN,
        )
    if report.status != "Submitted":
        return Response(
            {"detail": "Photos can only be changed while the report is Submitted."},
            status=status.HTTP_403_FORBIDDEN,
        )
    try:
        photo = ReportPhoto.objects.get(id=photo_id, report=report)
    except ReportPhoto.DoesNotExist:
        return Response(
            {"detail": "Photo not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    stored_file = getattr(photo, "image", None)
    stored_name = stored_file.name if stored_file else None
    photo.delete()
    if stored_name and stored_file and hasattr(stored_file, "storage"):
        try:
            stored_file.storage.delete(stored_name)
        except Exception:
            logger.exception("report_photo_storage_delete_failed")
    return Response(status=status.HTTP_204_NO_CONTENT)


# --- Stage 4E.3: Authority and admin report workflow views ---

def _paginated_envelope(queryset, request, serializer_class=ReportListSerializer):
    """Paginate a queryset using the same scheme as public listing.

    Shared by all read-only report feeds (public listing uses its own
    inline copy with filtering; authority and resident-owned feeds reuse
    this helper). Defaults to ReportListSerializer for report lists;
    other read-only feeds (e.g. status history) may pass their own
    serializer class while reusing the same page/page_size/total_pages
    envelope.
    """
    page_size = 20
    try:
        page = int(request.query_params.get("page", 1))
    except (TypeError, ValueError):
        page = 1
    if page < 1:
        page = 1

    if getattr(queryset, "model", None) is Report:
        queryset = queryset.select_related(
            "category", "assigned_agency"
        ).prefetch_related("photos", "resolution_photos", "supports")
    total = queryset.count()
    start = (page - 1) * page_size
    end = start + page_size
    page_results = queryset[start:end]

    serializer = serializer_class(page_results, many=True, context={"request": request})
    return Response(
        {
            "count": total,
            "page": page,
            "page_size": page_size,
            "total_pages": (total + page_size - 1) // page_size,
            "results": serializer.data,
        },
        status=status.HTTP_200_OK,
    )


@api_view(["GET"])
@permission_classes([IsAuthority])
def authority_organization_detail(request):
    """Return the authority user's organization details.

    GET /api/v1/authority/organization/ — lets authority staff view the
    verified name, state, sectors, and contact details of the organization
    their account is scoped to.
    """
    user_org = request.user.organization
    if user_org is None:
        return Response(
            {"detail": "Authority user is not assigned to an organization."},
            status=status.HTTP_403_FORBIDDEN,
        )
    serializer = OrganizationSerializer(user_org)
    return Response(serializer.data, status=status.HTTP_200_OK)


@api_view(["GET"])
@permission_classes([IsAuthority])
def authority_reports_list(request):
    """List reports assigned to the authority user's organization.

    Only authenticated authority users with a non-null organization may
    access. The queryset is filtered by assigned_agency at the database
    level; unassigned reports and reports assigned to other organizations
    are never returned.
    """
    user_org = request.user.organization
    if user_org is None:
        return Response(
            {"detail": "Authority user is not assigned to an organization."},
            status=status.HTTP_403_FORBIDDEN,
        )

    queryset = Report.objects.filter(
        assigned_agency=user_org, is_hidden=False
    ).order_by("-created_at")
    return _paginated_envelope(queryset, request)


@api_view(["GET"])
@permission_classes([IsAuthority])
def authority_report_activity_list(request):
    """List status-change history for reports assigned to the authority's org.

    Only authenticated authority users with a non-null organization may
    access. The queryset is filtered by the report's current
    ``assigned_agency`` at the database level; history for unassigned
    reports and reports assigned to other organizations is never returned.

    This feed contains status transitions only. Report submissions, comment
    creation, assignment/reassignment, and login events are not recorded in
    ``ReportStatusHistory`` and therefore never appear here.

    The organization filter uses the report's *current* ``assigned_agency``.
    ``ReportStatusHistory`` does not snapshot the owning organization at the
    time of the event, so this feed does not represent which organization
    owned the report when the transition occurred (e.g. after a reassignment,
    historical entries are attributed to the current organization).
    """
    user_org = request.user.organization
    if user_org is None:
        return Response(
            {"detail": "Authority user is not assigned to an organization."},
            status=status.HTTP_403_FORBIDDEN,
        )

    queryset = (
        ReportStatusHistory.objects.filter(report__assigned_agency=user_org)
        .select_related("report", "changed_by")
        .order_by("-changed_at", "-id")
    )
    return _paginated_envelope(
        queryset, request, serializer_class=ReportStatusHistorySerializer
    )


@api_view(["PATCH"])
@permission_classes([IsAuthority])
def authority_report_status_update(request, report_id):
    """Change a report's status (authority, org-scoped).

    Authority users may only update reports assigned to their own
    organization. Transitions are validated against the approved matrix.
    Organization isolation is enforced by the explicit object-level check
    below (IsReportAssignedToUserOrganization is not invoked by DRF
    function-based views, so it is not listed in @permission_classes).
    """
    try:
        report = Report.objects.get(id=report_id)
    except Report.DoesNotExist:
        return Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    # Explicit object-level check: DRF function-based views do not
    # automatically invoke object-level permissions, so the organization
    # scoping must be enforced here.
    if report.is_hidden:
        return Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    user_org = request.user.organization
    if user_org is None or report.assigned_agency_id != user_org.id:
        return Response(
            {"detail": "Report is not assigned to your organization."},
            status=status.HTTP_403_FORBIDDEN,
        )

    serializer = ReportStatusUpdateSerializer(
        data=request.data,
        report=report,
        user=request.user,
        context={"request": request},
    )
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    try:
        serializer.save()
    except StatusUpdateConflictError as exc:
        return Response(
            {"detail": str(exc)},
            status=status.HTTP_409_CONFLICT,
        )
    _refresh_triage_safe(report)
    return Response(
        ReportDetailSerializer(report, context={"request": request}).data,
        status=status.HTTP_200_OK,
    )


@api_view(["POST"])
@permission_classes([IsAuthority])
@throttle_classes([MediaUploadRateThrottle])
def authority_report_resolution_evidence_upload(request, report_id):
    """Upload post-resolution evidence for an assigned, resolved report.

    POST /api/v1/authority/reports/<id>/resolution-evidence/ (multipart:
    image, optional caption). Only authority staff from the assigned
    organization may upload, and only after the report status is Resolved.
    """
    try:
        report = Report.objects.get(id=report_id)
    except Report.DoesNotExist:
        return Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    if report.is_hidden:
        return Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    user_org = request.user.organization
    if user_org is None or report.assigned_agency_id != user_org.id:
        return Response(
            {"detail": "Report is not assigned to your organization."},
            status=status.HTTP_403_FORBIDDEN,
        )

    if report.status != "Resolved":
        return Response(
            {
                "detail": (
                    "Resolution evidence can only be uploaded after the "
                    "report is marked Resolved."
                )
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    with transaction.atomic():
        locked_report = Report.objects.select_for_update().get(id=report_id)
        existing_count = ReportResolutionPhoto.objects.filter(
            report=locked_report
        ).count()
        if existing_count >= MAX_RESOLUTION_PHOTOS_PER_REPORT:
            return Response(
                {
                    "detail": (
                        f"Maximum {MAX_RESOLUTION_PHOTOS_PER_REPORT} resolution "
                        "evidence photos per report."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = ReportResolutionPhotoUploadSerializer(
            data=request.data,
            context={
                "request": request,
                "report": locked_report,
                "uploaded_by": request.user,
            },
        )
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        photo = serializer.save()

    return Response(
        ReportResolutionPhotoSerializer(photo, context={"request": request}).data,
        status=status.HTTP_201_CREATED,
    )


@api_view(["PATCH"])
@permission_classes([IsPlatformAdmin])
def admin_report_status_update(request, report_id):
    """Change a report's status (platform admin only).

    Platform admins may perform all approved transitions, including
    reopening Resolved/Rejected reports to Under Review. Authority users
    cannot access this endpoint. Status update and history creation are
    atomic, and a conditional database update prevents stale-status races.
    """
    try:
        report = Report.objects.get(id=report_id)
    except Report.DoesNotExist:
        return Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    serializer = ReportStatusUpdateSerializer(
        data=request.data,
        report=report,
        user=request.user,
        context={"request": request},
    )
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    try:
        serializer.save()
    except StatusUpdateConflictError as exc:
        return Response(
            {"detail": str(exc)},
            status=status.HTTP_409_CONFLICT,
        )
    _refresh_triage_safe(report)
    return Response(
        ReportDetailSerializer(report, context={"request": request}).data,
        status=status.HTTP_200_OK,
    )


@api_view(["PATCH"])
@permission_classes([IsPlatformAdmin])
def admin_report_assignment(request, report_id):
    """Assign, reassign, or unassign a report (platform admin only).

    `organization` may be an existing Organization id or null to clear.
    """
    try:
        report = Report.objects.get(id=report_id)
    except Report.DoesNotExist:
        return Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    serializer = ReportAssignmentSerializer(
        data=request.data,
        report=report,
        context={"request": request},
    )
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    previous_org_id = report.assigned_agency_id
    serializer.save()
    _refresh_triage_safe(report)
    new_org = report.assigned_agency
    if new_org is not None and new_org.id != previous_org_id:
        recipients = User.objects.filter(
            role=User.ROLE_AUTHORITY,
            is_active=True,
            organization=new_org,
        ).exclude(id=request.user.id)
        for recipient in recipients:
            create_notification(
                recipient=recipient,
                report=report,
                kind=Notification.KIND_ASSIGNMENT,
                title=f"New report assigned: {report.reference}",
                body=f'"{report.title}" was assigned to {new_org.name}.',
            )
    return Response(
        ReportDetailSerializer(report, context={"request": request}).data,
        status=status.HTTP_200_OK,
    )


# --- Stage 4E.4: Comments, support, and flagging views ---

@api_view(["GET", "POST"])
@permission_classes([AllowAny])
@throttle_classes([CommentCreateRateThrottle])
def report_comments_list_create(request, report_id):
    """List or create comments on a report.

    GET: Public endpoint returning comments with a constant "Resident"
    author label; never exposes author identity or email.
    POST: Authenticated users only. Author is derived from request.user.
    """
    try:
        report = Report.objects.get(id=report_id)
    except Report.DoesNotExist:
        return Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    if request.method == "GET":
        comments = report.comments.all()
        serializer = ReportCommentSerializer(comments, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    # POST
    if not (request.user and request.user.is_authenticated):
        return Response(
            {"detail": "Authentication required."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    serializer = ReportCommentCreateSerializer(data=request.data, report=report)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    comment = serializer.save(author=request.user)
    if report.reporter_id and report.reporter_id != request.user.id:
        excerpt = comment.body if len(comment.body) <= 160 else f"{comment.body[:157]}..."
        create_notification(
            recipient=report.reporter,
            report=report,
            kind=Notification.KIND_COMMENT,
            title=f"New comment on {report.reference}",
            body=f'"{excerpt}"',
        )
    return Response(
        ReportCommentSerializer(comment).data,
        status=status.HTTP_201_CREATED,
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([SupportRateThrottle])
def report_support_toggle(request, report_id):
    """Toggle the authenticated user's support for a report.

    Idempotent per user/report via a database unique constraint. Support
    counts are derived with .count() inside a transaction to avoid
    unreliable manual counter increments.
    """
    try:
        report = Report.objects.get(id=report_id)
    except Report.DoesNotExist:
        return Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    user = request.user
    with transaction.atomic():
        existing = ReportSupport.objects.filter(report=report, user=user).first()
        if existing is not None:
            existing.delete()
            supported = False
        else:
            try:
                ReportSupport.objects.create(report=report, user=user)
                supported = True
            except IntegrityError:
                # A concurrent request created the support between the
                # existence check and the insert; treat as already supported.
                supported = True

        supporters_count = ReportSupport.objects.filter(report=report).count()

    _refresh_triage_safe(report)

    return Response(
        {"supported": supported, "supporters_count": supporters_count},
        status=status.HTTP_200_OK,
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([FlagRateThrottle])
def report_flag_create(request, report_id):
    """Flag a report for moderation (authenticated users only).

    One flag per user/report; repeated submissions are idempotent and do
    not create duplicate records.
    """
    try:
        report = Report.objects.get(id=report_id)
    except Report.DoesNotExist:
        return Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    serializer = ReportFlagCreateSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    reason = serializer.validated_data["reason"]
    user = request.user

    flag, created = ReportFlag.objects.get_or_create(
        report=report,
        user=user,
        defaults={"reason": reason},
    )

    return Response(
        {"flagged": True, "reason": flag.reason, "created": created},
        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
    )


# --- Notifications (authenticated users; strict recipient scoping) ---

def _unread_notification_count(user):
    return Notification.objects.filter(
        recipient=user, read_at__isnull=True
    ).count()


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def notifications_list(request):
    """List the authenticated user's notifications, newest first.

    Supports ``?page=N`` and optional ``?unread=1`` (or ``true``) to return
    only unread items. The response includes ``unread_count`` alongside the
    standard pagination envelope.
    """
    queryset = Notification.objects.filter(
        recipient=request.user
    ).select_related("report")
    unread_param = str(request.query_params.get("unread", "")).strip().lower()
    if unread_param in ("1", "true", "yes"):
        queryset = queryset.filter(read_at__isnull=True)
    queryset = queryset.order_by("-created_at", "-id")

    response = _paginated_envelope(
        queryset, request, serializer_class=NotificationSerializer
    )
    response.data["unread_count"] = _unread_notification_count(request.user)
    return response


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def notifications_unread_count(request):
    """Return the authenticated user's unread notification count."""
    return Response(
        {"unread_count": _unread_notification_count(request.user)},
        status=status.HTTP_200_OK,
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def notification_mark_read(request, notification_id):
    """Mark one notification as read (idempotent, recipient-scoped).

    Returns 404 for notifications owned by another user (no existence leak).
    """
    try:
        notification = Notification.objects.select_related("report").get(
            id=notification_id, recipient=request.user
        )
    except Notification.DoesNotExist:
        return Response(
            {"detail": "Notification not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    if notification.read_at is None:
        notification.read_at = timezone.now()
        notification.save(update_fields=["read_at"])

    return Response(
        {
            "notification": NotificationSerializer(notification).data,
            "unread_count": _unread_notification_count(request.user),
        },
        status=status.HTTP_200_OK,
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def notifications_read_all(request):
    """Mark all of the authenticated user's unread notifications as read."""
    updated = Notification.objects.filter(
        recipient=request.user, read_at__isnull=True
    ).update(read_at=timezone.now())
    return Response(
        {"updated": updated, "unread_count": 0},
        status=status.HTTP_200_OK,
    )


def _set_report_visibility(report, actor, hide, note=""):
    """Hide or restore a report, recording audit history and notifying the reporter.

    Idempotent: returns False (and writes nothing) when the report is
    already in the requested visibility state. Callers should invoke this
    inside a transaction.
    """
    if bool(report.is_hidden) == bool(hide):
        return False

    note = (note or "").strip()
    if hide:
        report.is_hidden = True
        report.hidden_at = timezone.now()
        report.hidden_by = actor
        action = MODERATION_ACTION_REPORT_HIDDEN
        title = f"Report {report.reference} hidden"
        body = (
            f'Your report "{report.title}" was hidden by a moderator '
            "pending review."
        )
    else:
        report.is_hidden = False
        report.hidden_at = None
        report.hidden_by = None
        action = MODERATION_ACTION_REPORT_RESTORED
        title = f"Report {report.reference} restored"
        body = (
            f'Your report "{report.title}" was restored and is visible again.'
        )
    report.save(update_fields=["is_hidden", "hidden_at", "hidden_by"])

    # Hidden reports leave triage/clusters; restored reports rejoin them.
    _refresh_triage_safe(report)

    ReportModerationEvent.objects.create(
        report=report,
        actor=actor,
        action=action,
        note=note,
    )

    actor_id = getattr(actor, "id", None)
    if report.reporter_id and report.reporter_id != actor_id:
        create_notification(
            recipient=report.reporter,
            report=report,
            kind=Notification.KIND_MODERATION,
            title=title,
            body=body,
        )
    return True


@api_view(["GET"])
@permission_classes([IsPlatformAdmin])
def admin_report_flags_list(request):
    """Paginated list of report flags for platform administrators.

    Supports an optional ``?status=pending|resolved|dismissed`` filter.
    Exposes moderation data and report state but never exposes flagger
    identity or reporter private data.
    """
    queryset = ReportFlag.objects.select_related("report", "resolved_by").order_by(
        "-created_at", "-id"
    )
    status_filter = str(request.query_params.get("status", "")).strip().lower()
    if status_filter in (
        REPORT_FLAG_STATUS_PENDING,
        REPORT_FLAG_STATUS_RESOLVED,
        REPORT_FLAG_STATUS_DISMISSED,
    ):
        queryset = queryset.filter(status=status_filter)

    page_size = 20
    try:
        page = int(request.query_params.get("page", 1))
    except (TypeError, ValueError):
        page = 1
    if page < 1:
        page = 1

    total = queryset.count()
    start = (page - 1) * page_size
    end = start + page_size
    page_results = queryset[start:end]

    serializer = ReportFlagAdminSerializer(page_results, many=True)
    return Response(
        {
            "count": total,
            "page": page,
            "page_size": page_size,
            "total_pages": (total + page_size - 1) // page_size,
            "results": serializer.data,
        },
        status=status.HTTP_200_OK,
    )


@api_view(["PATCH"])
@permission_classes([IsPlatformAdmin])
def admin_report_flag_decision(request, flag_id):
    """Resolve or dismiss a report flag (platform admin only).

    PATCH /api/v1/admin/reports/flags/<id>/ — body:
    ``{ "status": "resolved" | "dismissed", "note": "...", "hide_report": bool }``.

    Decisions are final; re-sending the same decision is idempotent and
    changing an already-decided flag returns 409 Conflict. Resolving a flag
    with ``hide_report`` also hides the report from public/authority feeds.
    Every decision is recorded in the moderation audit trail.
    """
    try:
        flag = ReportFlag.objects.select_related("report").get(id=flag_id)
    except ReportFlag.DoesNotExist:
        return Response(
            {"detail": "Flag not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    serializer = ReportFlagDecisionSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    new_status = serializer.validated_data["status"]
    note = serializer.validated_data.get("note", "")
    hide_report = serializer.validated_data.get("hide_report", False)

    with transaction.atomic():
        locked_flag = (
            ReportFlag.objects.select_for_update()
            .select_related("report")
            .get(id=flag_id)
        )
        if locked_flag.status != REPORT_FLAG_STATUS_PENDING:
            if locked_flag.status == new_status:
                return Response(
                    ReportFlagAdminSerializer(locked_flag).data,
                    status=status.HTTP_200_OK,
                )
            return Response(
                {"detail": "This flag has already been decided."},
                status=status.HTTP_409_CONFLICT,
            )

        locked_flag.status = new_status
        locked_flag.resolution_note = note
        locked_flag.resolved_at = timezone.now()
        locked_flag.resolved_by = request.user
        locked_flag.save(
            update_fields=[
                "status",
                "resolution_note",
                "resolved_at",
                "resolved_by",
            ]
        )
        action = (
            MODERATION_ACTION_FLAG_RESOLVED
            if new_status == REPORT_FLAG_STATUS_RESOLVED
            else MODERATION_ACTION_FLAG_DISMISSED
        )
        ReportModerationEvent.objects.create(
            report=locked_flag.report,
            flag=locked_flag,
            actor=request.user,
            action=action,
            note=note,
        )
        if hide_report and new_status == REPORT_FLAG_STATUS_RESOLVED:
            _set_report_visibility(
                locked_flag.report, request.user, True, note
            )

    flag = ReportFlag.objects.select_related("report", "resolved_by").get(
        id=flag_id
    )
    return Response(
        ReportFlagAdminSerializer(flag).data, status=status.HTTP_200_OK
    )


@api_view(["PATCH"])
@permission_classes([IsPlatformAdmin])
def admin_report_visibility_update(request, report_id):
    """Hide or restore a report (platform admin only).

    PATCH /api/v1/admin/reports/<id>/visibility/ — body:
    ``{ "is_hidden": bool, "note": "..." }``. Hidden reports are excluded
    from public and authority feeds; the action is audited and the reporter
    is notified.
    """
    try:
        report = Report.objects.get(id=report_id)
    except Report.DoesNotExist:
        return Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    serializer = ReportVisibilitySerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        report = Report.objects.select_for_update().get(id=report_id)
        _set_report_visibility(
            report,
            request.user,
            serializer.validated_data["is_hidden"],
            serializer.validated_data.get("note", ""),
        )

    report.refresh_from_db()
    return Response(
        ReportDetailSerializer(report, context={"request": request}).data,
        status=status.HTTP_200_OK,
    )


@api_view(["GET"])
@permission_classes([IsPlatformAdmin])
def admin_report_moderation_history(request):
    """Paginated moderation audit trail (platform admin only).

    GET /api/v1/admin/reports/moderation-history/ — supports optional
    ``report_id`` and ``flag_id`` query filters.
    """
    queryset = ReportModerationEvent.objects.select_related(
        "report", "flag", "actor"
    ).order_by("-created_at", "-id")

    report_id = request.query_params.get("report_id")
    if report_id:
        try:
            queryset = queryset.filter(report_id=int(report_id))
        except (TypeError, ValueError):
            pass

    flag_id = request.query_params.get("flag_id")
    if flag_id:
        try:
            queryset = queryset.filter(flag_id=int(flag_id))
        except (TypeError, ValueError):
            pass

    return _paginated_envelope(
        queryset, request, serializer_class=ReportModerationEventSerializer
    )


@api_view(["GET"])
@permission_classes([AllowAny])
def organizations_approved_list(request):
    """List approved organizations for claim selection.

    GET /api/v1/organizations/approved/
    Public safe fields only (no contact details or internal metadata).
    """
    queryset = Organization.objects.filter(approval_status="approved").order_by(
        "name"
    )
    serializer = PublicOrganizationSerializer(queryset, many=True)
    return Response(serializer.data, status=status.HTTP_200_OK)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def organization_onboarding_mine(request):
    """Return the authenticated user's own onboarding requests and claims.

    GET /api/v1/organizations/onboarding/mine/
    Strictly scoped to request.user.
    """
    org_requests = Organization.objects.filter(
        submitted_by=request.user
    ).order_by("-submitted_at")
    claims = (
        OrganizationClaimRequest.objects.filter(user=request.user)
        .select_related("user", "organization", "reviewed_by")
        .order_by("-submitted_at")
    )
    return Response(
        {
            "organization_requests": OrganizationRequestStatusSerializer(
                org_requests, many=True
            ).data,
            "claim_requests": OrganizationClaimSerializer(claims, many=True).data,
        },
        status=status.HTTP_200_OK,
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([OrganizationOnboardingRateThrottle])
def organization_onboarding_request(request):
    """Submit an organization onboarding request or claim.

    POST /api/v1/organizations/onboarding/

    mode="new": creates a pending Organization with the supplied details
    (validated against canonical state/LGA and sector rules) and records
    the requester. Admins approve/reject via the admin organization API.

    mode="claim": requests to join an existing approved organization as
    authority staff. Admins approve/reject via the organization claims API.
    """
    user = request.user
    if user.role == User.ROLE_ADMIN:
        return Response(
            {
                "detail": (
                    "Platform administrators manage organizations directly "
                    "and cannot submit onboarding requests."
                )
            },
            status=status.HTTP_403_FORBIDDEN,
        )

    mode = request.data.get("mode")
    if mode is None:
        mode = (
            "claim"
            if "organization" in request.data and "name" not in request.data
            else "new"
        )
    if mode not in ("new", "claim"):
        return Response(
            {"detail": "Invalid onboarding mode. Use 'new' or 'claim'."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if mode == "new":
        if user.organization_id is not None:
            return Response(
                {"detail": "You are already associated with an organization."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        serializer = OrganizationRequestCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        data = serializer.validated_data
        try:
            org = Organization.objects.create(
                name=data["name"],
                code=data["code"],
                state=data["state"],
                sectors=data["sectors"],
                approval_status="pending",
                contact_email=data["contact_email"],
                contact_phone=data["contact_phone"],
                headquarters=data.get("headquarters", ""),
                submitted_by=user,
            )
        except IntegrityError:
            return Response(
                {"code": ["An organization with this code already exists."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(
            OrganizationRequestStatusSerializer(org).data,
            status=status.HTTP_201_CREATED,
        )

    # mode == "claim"
    serializer = OrganizationClaimCreateSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    org = Organization.objects.filter(
        id=serializer.validated_data["organization"]
    ).first()
    if org is None:
        return Response(
            {"detail": "Organization not found."},
            status=status.HTTP_404_NOT_FOUND,
        )
    if org.approval_status != "approved":
        return Response(
            {"detail": "Only approved organizations can be claimed."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if user.organization_id == org.id:
        return Response(
            {"detail": "You already belong to this organization."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if user.organization_id is not None:
        return Response(
            {"detail": "You are already associated with another organization."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if OrganizationClaimRequest.objects.filter(
        user=user,
        organization=org,
        status=OrganizationClaimRequest.STATUS_PENDING,
    ).exists():
        return Response(
            {
                "detail": (
                    "You already have a pending claim for this organization."
                )
            },
            status=status.HTTP_400_BAD_REQUEST,
        )
    claim = OrganizationClaimRequest.objects.create(
        user=user,
        organization=org,
        message=serializer.validated_data.get("message", ""),
        status=OrganizationClaimRequest.STATUS_PENDING,
    )
    return Response(
        OrganizationClaimSerializer(claim).data,
        status=status.HTTP_201_CREATED,
    )


@api_view(["GET"])
@permission_classes([IsPlatformAdmin])
def admin_users_list(request):
    """Paginated list of users for platform administrators.

    Supports:
    - search: case-insensitive search across email, name, state, and lga
    - role: exact match filter (resident, authority, admin)
    - is_active: boolean filter for account status
    - ordering: validated ordering field (created_at, -created_at, email, -email, name, -name)

    Uses select_related("organization") for efficient organization retrieval.
    Returns AdminUserListSerializer with id, name, email, role, is_active,
    state, lga, created_at, organization_id, organization_name.
    """
    search = request.query_params.get("search", "").strip()
    role = request.query_params.get("role", "").strip()
    is_active = request.query_params.get("is_active", "").strip()
    ordering = request.query_params.get("ordering", "-created_at").strip()

    allowed_ordering = {
        "created_at",
        "-created_at",
        "email",
        "-email",
        "name",
        "-name",
    }
    if ordering not in allowed_ordering:
        ordering = "-created_at"

    queryset = User.objects.select_related("organization").order_by(ordering)

    if search:
        queryset = queryset.filter(
            Q(email__icontains=search)
            | Q(name__icontains=search)
            | Q(state__icontains=search)
            | Q(lga__icontains=search)
        )

    if role:
        queryset = queryset.filter(role=role)

    if is_active:
        if is_active.lower() in ("true", "1", "yes"):
            queryset = queryset.filter(is_active=True)
        elif is_active.lower() in ("false", "0", "no"):
            queryset = queryset.filter(is_active=False)

    return _paginated_envelope(queryset, request, serializer_class=AdminUserListSerializer)


@api_view(["PATCH"])
@permission_classes([IsPlatformAdmin])
def admin_user_status_update(request, user_id):
    """Activate or deactivate a user account (platform admin only).

    PATCH /api/v1/admin/users/<id>/status/
    Body: {"is_active": true|false}

    Enforces:
    - Self-deactivation protection (HTTP 400)
    - Last active platform administrator protection (HTTP 409)
    - Atomic status transition with refresh-token revocation and audit

    Concurrency:
    - Uses transaction.atomic() + select_for_update() to lock the target
      user and all active platform-administrator rows (ordered by pk) so
      concurrent deactivation requests cannot both observe a count of two
      and leave zero active administrators.
    - select_for_update() is a no-op on SQLite; the concurrency guarantee
      applies to PostgreSQL deployments. On SQLite the strongest safe
      behavior available is implemented without pretending row-level
      locking is enforced.

    Returns the updated AdminUserListSerializer representation (HTTP 200).
    """
    try:
        target = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return Response(
            {"detail": "User not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    # --- Validate request body ---
    if not isinstance(request.data, dict):
        return Response(
            {"detail": "Request body must be a JSON object."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    is_active = request.data.get("is_active")
    if is_active is None:
        return Response(
            {"detail": "is_active is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if not isinstance(is_active, bool):
        return Response(
            {"detail": "is_active must be a boolean."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    extra_fields = set(request.data.keys()) - {"is_active"}
    if extra_fields:
        return Response(
            {
                "detail": (
                    "Unsupported field(s): "
                    + ", ".join(sorted(extra_fields))
                    + "."
                )
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    with transaction.atomic():
        # Re-fetch with row lock inside the transaction.
        target = User.objects.select_for_update().get(id=user_id)

        # --- Last active platform administrator protection ---
        # Checked before self-deactivation so that system integrity
        # (no zero active admins) takes precedence over individual
        # self-deactivation prevention when both apply.
        if not is_active and target.role == User.ROLE_ADMIN:
            active_admins = list(
                User.objects.filter(
                    role=User.ROLE_ADMIN, is_active=True
                )
                .select_for_update()
                .order_by("pk")
            )
            if len(active_admins) == 1 and active_admins[0].id == target.id:
                return Response(
                    {
                        "detail": (
                            "Cannot deactivate the last active "
                            "platform administrator."
                        )
                    },
                    status=status.HTTP_409_CONFLICT,
                )

        # --- Self-deactivation protection ---
        if not is_active and target.id == request.user.id:
            return Response(
                {"detail": "You cannot deactivate your own account."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # --- No change needed: avoid duplicate audit history ---
        if target.is_active == is_active:
            serializer = AdminUserListSerializer(target)
            return Response(serializer.data, status=status.HTTP_200_OK)

        # --- Perform the atomic status transition ---
        try:
            if is_active:
                reactivate_user(target, changed_by=request.user)
            else:
                deactivate_user(target, changed_by=request.user)
        except Exception:
            return Response(
                {
                    "detail": (
                        "Account status change failed. "
                        "No changes were made."
                    )
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        target.refresh_from_db()
        serializer = AdminUserListSerializer(target)
        return Response(serializer.data, status=status.HTTP_200_OK)


@api_view(["PATCH"])
@permission_classes([IsPlatformAdmin])
def admin_user_role_update(request, user_id):
    """Change a user's role (platform admin only).

    PATCH /api/v1/admin/users/<id>/role/
    Body: {"role": "resident"|"authority"|"admin"}

    Enforces:
    - Self-role-change protection (HTTP 400)
    - Last active platform administrator protection (HTTP 409)
    - Atomic role transition with audit history via change_user_role()

    Concurrency:
    - Uses transaction.atomic() + select_for_update() through
      change_user_role() to lock the target user and all active
      platform-administrator rows (ordered by pk). See change_user_role()
      for SQLite locking limitations.

    Returns the updated AdminUserListSerializer representation (HTTP 200).
    """
    try:
        target = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return Response(
            {"detail": "User not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    # --- Validate request body ---
    if not isinstance(request.data, dict):
        return Response(
            {"detail": "Request body must be a JSON object."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    new_role = request.data.get("role")
    if new_role is None:
        return Response(
            {"detail": "role is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if not isinstance(new_role, str):
        return Response(
            {"detail": "role must be a string."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    extra_fields = set(request.data.keys()) - {"role"}
    if extra_fields:
        return Response(
            {
                "detail": (
                    "Unsupported field(s): "
                    + ", ".join(sorted(extra_fields))
                    + "."
                )
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        with transaction.atomic():
            # change_user_role re-fetches and locks the target user inside
            # the transaction; validation/protection failures raise ValueError.
            target = change_user_role(
                target,
                new_role=new_role,
                changed_by=request.user,
            )
    except ValueError as exc:
        message = str(exc)
        if message.startswith("Cannot change the role of the last active"):
            return Response(
                {"detail": message},
                status=status.HTTP_409_CONFLICT,
            )
        if message == "You cannot change your own role.":
            return Response(
                {"detail": message},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(
            {"detail": message},
            status=status.HTTP_400_BAD_REQUEST,
        )

    target.refresh_from_db()
    serializer = AdminUserListSerializer(target)
    return Response(serializer.data, status=status.HTTP_200_OK)


@api_view(["GET"])
@permission_classes([IsPlatformAdmin])
def admin_user_detail(request, user_id):
    """Return detailed information about a single user (platform admin only).

    GET /api/v1/admin/users/<id>/

    Returns all safe user fields for inspection. Never exposes passwords,
    tokens, or staff/superuser flags.
    """
    try:
        target = User.objects.select_related("organization").get(id=user_id)
    except User.DoesNotExist:
        return Response(
            {"detail": "User not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    serializer = AdminUserDetailSerializer(target)
    return Response(serializer.data, status=status.HTTP_200_OK)


@api_view(["PATCH"])
@permission_classes([IsPlatformAdmin])
def admin_user_profile_update(request, user_id):
    """Update a user's editable profile fields (platform admin only).

    PATCH /api/v1/admin/users/<id>/profile/
    Body: { "name": "...", "state": "...", "lga": "..." }

    Only name, state, and lga may be updated. Protected account fields
    (email, role, organization, is_active, passwords, tokens,
    staff/superuser flags, groups, permissions) are rejected explicitly.
    """
    try:
        target = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return Response(
            {"detail": "User not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    serializer = AdminUserProfileUpdateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)

    if "name" in serializer.validated_data:
        target.name = serializer.validated_data["name"]
    if "state" in serializer.validated_data:
        target.state = serializer.validated_data["state"]
    if "lga" in serializer.validated_data:
        target.lga = serializer.validated_data["lga"]
    target.save(update_fields=[f for f in ("name", "state", "lga") if f in serializer.validated_data])

    detail_serializer = AdminUserDetailSerializer(target)
    return Response(detail_serializer.data, status=status.HTTP_200_OK)


@api_view(["PATCH"])
@permission_classes([IsPlatformAdmin])
def admin_user_organization_update(request, user_id):
    """Assign or unassign a user's organization (platform admin only).

    PATCH /api/v1/admin/users/<id>/organization/
    Body: {"organization": <organization_id> | null}

    - Only authority staff can be assigned to an organization.
    - Only approved organizations can receive staff.
    - null unassigns the user from any organization.
    - Changes are audited in UserOrganizationHistory.
    """
    try:
        target = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return Response(
            {"detail": "User not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    serializer = AdminUserOrganizationUpdateSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    org_id = serializer.validated_data["organization"]
    organization = None
    if org_id is not None:
        try:
            organization = Organization.objects.get(id=org_id)
        except Organization.DoesNotExist:
            return Response(
                {"organization": ["Organization not found."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

    try:
        with transaction.atomic():
            target = User.objects.select_for_update().select_related("organization").get(pk=target.pk)
            if organization is not None:
                if target.role != User.ROLE_AUTHORITY:
                    raise ValueError(
                        "Only authority staff can be assigned to an organization."
                    )
                if organization.approval_status != "approved":
                    raise ValueError(
                        "Organization must be approved before staff can be assigned."
                    )
            previous = target.organization
            previous_id = previous.id if previous else None
            new_id = organization.id if organization else None

            if (previous_id or None) == (new_id or None):
                target.refresh_from_db()
            else:
                target.organization = organization
                target.save(update_fields=["organization", "updated_at"])

                try:
                    previous_name = previous.name if previous else ""
                    new_name = organization.name if organization else ""
                    with transaction.atomic():
                        UserOrganizationHistory.objects.create(
                            user=target,
                            previous_organization=previous,
                            new_organization=organization,
                            previous_organization_name=previous_name,
                            new_organization_name=new_name,
                            changed_by=request.user,
                            reason="Administrator assignment",
                        )
                except Exception:
                    logger.exception(
                        "admin_user_organization_audit_failed",
                        extra={"target_user_id": target.id, "organization_id": org_id},
                    )
    except ValueError as exc:
        return Response(
            {"detail": str(exc)},
            status=status.HTTP_400_BAD_REQUEST,
        )
    except Exception:
        logger.exception(
            "admin_user_organization_assignment_failed",
            extra={"target_user_id": target.id, "organization_id": org_id},
        )
        return Response(
            {"detail": "Unable to assign the organization. Please try again."},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    target.refresh_from_db()
    return Response(
        AdminUserListSerializer(target).data, status=status.HTTP_200_OK
    )


@api_view(["GET"])
@permission_classes([IsPlatformAdmin])
def admin_account_appeals(request):
    """List account suspension appeals for platform review."""
    status_filter = str(request.query_params.get("status") or "pending").strip().lower()
    queryset = AccountAppeal.objects.all().select_related("reviewed_by")
    if status_filter in ("pending", "reviewed"):
        queryset = queryset.filter(status=status_filter)
    data = [
        {
            "id": appeal.id,
            "email": appeal.email,
            "message": appeal.message,
            "status": appeal.status,
            "submitted_at": appeal.submitted_at.isoformat(),
            "reviewed_at": appeal.reviewed_at.isoformat() if appeal.reviewed_at else None,
            "review_note": appeal.review_note,
            "reviewed_by": appeal.reviewed_by.email if appeal.reviewed_by else None,
        }
        for appeal in queryset[:100]
    ]
    return Response({"results": data, "count": len(data)}, status=status.HTTP_200_OK)


@api_view(["PATCH"])
@permission_classes([IsPlatformAdmin])
def admin_account_appeal_decide(request, appeal_id):
    """Mark an appeal reviewed. Optionally reactivate the suspended account."""
    try:
        appeal = AccountAppeal.objects.select_related("reviewed_by").get(id=appeal_id)
    except AccountAppeal.DoesNotExist:
        return Response(
            {"detail": "Appeal not found."},
            status=status.HTTP_404_NOT_FOUND,
        )
    note = str(request.data.get("review_note") or "").strip()
    reactivate = request.data.get("reactivate") is True
    appeal.status = AccountAppeal.STATUS_REVIEWED
    appeal.reviewed_by = request.user
    appeal.reviewed_at = timezone.now()
    appeal.review_note = note[:500]
    appeal.save(update_fields=["status", "reviewed_by", "reviewed_at", "review_note"])

    if reactivate:
        user = User.objects.filter(email__iexact=appeal.email).first()
        if user is not None and not user.is_active:
            reactivate_user(user, changed_by=request.user, reason=note or "Suspension appeal reviewed")
    return Response(
        {
            "id": appeal.id,
            "email": appeal.email,
            "status": appeal.status,
            "review_note": appeal.review_note,
            "reactivated": bool(reactivate),
        },
        status=status.HTTP_200_OK,
    )


@api_view(["GET"])
@permission_classes([IsPlatformAdmin])
def admin_user_audit_history(request, user_id):
    """Return role-change and account-status audit history for a user.

    GET /api/v1/admin/users/<id>/audit-history/

    Returns combined history from UserRoleHistory and UserStatusHistory,
    ordered by changed_at descending. Each entry includes the transition,
    timestamp, and a safe actor label.
    """
    try:
        target = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return Response(
            {"detail": "User not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    status_history = UserStatusHistorySerializer(
        target.status_history.all(), many=True
    ).data
    role_history = UserRoleHistorySerializer(
        target.role_history.all(), many=True
    ).data
    organization_history = UserOrganizationHistorySerializer(
        target.organization_history.select_related("changed_by"), many=True
    ).data

    # Normalize entries with a type field and merge-sort by changed_at.
    for entry in status_history:
        entry["type"] = "status"
    for entry in role_history:
        entry["type"] = "role"
    for entry in organization_history:
        entry["type"] = "organization"

    combined = sorted(
        status_history + role_history + organization_history,
        key=lambda e: e["changed_at"],
        reverse=True,
    )

    return Response({"history": combined}, status=status.HTTP_200_OK)


@api_view(["GET"])
@permission_classes([IsPlatformAdmin])
def admin_organizations_list(request):
    """List organizations for platform administrators.

    GET /api/v1/admin/organizations/

    Supports:
    - search: case-insensitive search across name, code, state, headquarters
    - approval_status: filter by approval status (pending, approved, rejected)
    - ordering: validated ordering field (name, -name, code, -code, created_at, -created_at)

    Returns paginated OrganizationSerializer data with authority_count.
    """
    search = request.query_params.get("search", "").strip()
    approval_status = request.query_params.get("approval_status", "").strip()
    ordering = request.query_params.get("ordering", "name").strip()

    allowed_ordering = {
        "name",
        "-name",
        "code",
        "-code",
        "created_at",
        "-created_at",
    }
    if ordering not in allowed_ordering:
        ordering = "name"

    queryset = Organization.objects.select_related(
        "submitted_by", "reviewed_by"
    ).order_by(ordering)

    if search:
        queryset = queryset.filter(
            Q(name__icontains=search)
            | Q(code__icontains=search)
            | Q(state__icontains=search)
            | Q(headquarters__icontains=search)
        )

    if approval_status:
        queryset = queryset.filter(approval_status=approval_status)

    page = int(request.query_params.get("page", 1))
    page_size = int(request.query_params.get("page_size", 20))
    page = max(page, 1)
    page_size = max(min(page_size, 100), 1)

    total = queryset.count()
    start = (page - 1) * page_size
    end = start + page_size
    page_queryset = queryset[start:end]

    serializer = AdminOrganizationSerializer(page_queryset, many=True)
    return Response(
        {
            "count": total,
            "results": serializer.data,
            "page": page,
            "page_size": page_size,
            "total_pages": (total + page_size - 1) // page_size,
        },
        status=status.HTTP_200_OK,
    )


@api_view(["GET", "PATCH"])
@permission_classes([IsPlatformAdmin])
def admin_organization_detail(request, org_id):
    """Return or update a single organization's details.

    GET /api/v1/admin/organizations/<id>/
    Returns organization details plus associated authority staff members.

    PATCH /api/v1/admin/organizations/<id>/
    Updates permitted fields: name, state, contact_email, contact_phone,
    headquarters, sectors. Protected fields (code, approval_status,
    submitted_at, created_at, updated_at) are rejected.
    """
    try:
        org = Organization.objects.select_related(
            "submitted_by", "reviewed_by"
        ).get(id=org_id)
    except Organization.DoesNotExist:
        return Response(
            {"detail": "Organization not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    if request.method == "GET":
        serializer = AdminOrganizationSerializer(org)
        data = serializer.data

        # Include associated authority users (safe fields only)
        authority_users = User.objects.filter(
            organization=org, role=User.ROLE_AUTHORITY
        ).values("id", "name", "email", "is_active", "created_at")
        data["authority_users"] = list(authority_users)

        return Response(data, status=status.HTTP_200_OK)

    # PATCH: update permitted fields
    serializer = OrganizationUpdateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)

    for field in OrganizationUpdateSerializer.PERMITTED_FIELDS:
        if field in serializer.validated_data:
            setattr(org, field, serializer.validated_data[field])
    org.save()

    detail_serializer = AdminOrganizationSerializer(org)
    return Response(detail_serializer.data, status=status.HTTP_200_OK)


@api_view(["PATCH"])
@permission_classes([IsPlatformAdmin])
def admin_organization_approval(request, org_id):
    """Approve or reject an organization.

    PATCH /api/v1/admin/organizations/<id>/approval/

    Body: {"approval_status": "approved"|"rejected"}

    Only pending organizations can be approved or rejected. Once an
    organization is approved or rejected, its status cannot be changed.
    """
    try:
        org = Organization.objects.get(id=org_id)
    except Organization.DoesNotExist:
        return Response(
            {"detail": "Organization not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    if org.approval_status in ("approved", "rejected"):
        return Response(
            {
                "detail": (
                    f"Cannot change approval status from {org.approval_status}. "
                    "Organization status is final."
                )
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    serializer = OrganizationApprovalSerializer(
        data=request.data, instance=org
    )
    serializer.is_valid(raise_exception=True)

    new_status = serializer.validated_data["approval_status"]
    note = serializer.validated_data.get("note", "") or ""
    org.approval_status = new_status
    org.review_note = note
    org.reviewed_by = request.user
    org.reviewed_at = timezone.now()
    org.save(
        update_fields=[
            "approval_status",
            "review_note",
            "reviewed_by",
            "reviewed_at",
            "updated_at",
        ]
    )

    # Notify the requester (or organization contact) by email, best effort.
    recipient_email = None
    if org.submitted_by_id:
        recipient_email = org.submitted_by.email
    elif org.contact_email:
        recipient_email = org.contact_email
    if recipient_email:
        decision_word = "approved" if new_status == "approved" else "rejected"
        body = (
            f"Hello,\n\nYour CivicTrace organization request for "
            f"{org.name} ({org.code}) was {decision_word}."
        )
        if note:
            body += f"\n\nReviewer note: {note}"
        body += "\n\nCivicTrace"
        try:
            send_mail(
                f"Organization request {decision_word}: {org.name}",
                body,
                settings.DEFAULT_FROM_EMAIL,
                [recipient_email],
                fail_silently=False,
            )
        except Exception:
            logger.exception(
                "transactional_email_failed",
                extra={"email_kind": "organization_decision"},
            )

    detail_serializer = AdminOrganizationSerializer(org)
    return Response(detail_serializer.data, status=status.HTTP_200_OK)


@api_view(["GET"])
@permission_classes([IsPlatformAdmin])
def admin_organization_claims_list(request):
    """List organization claim requests for platform administrators.

    GET /api/v1/admin/organization-claims/
    Filters: status (pending/approved/rejected), organization (id), search
    across claimant name/email and organization name/code.
    """
    queryset = OrganizationClaimRequest.objects.select_related(
        "user", "organization", "reviewed_by"
    ).order_by("-submitted_at")

    status_filter = request.query_params.get("status", "").strip()
    if status_filter:
        queryset = queryset.filter(status=status_filter)

    organization_id = request.query_params.get("organization", "").strip()
    if organization_id:
        try:
            queryset = queryset.filter(organization_id=int(organization_id))
        except (TypeError, ValueError):
            pass

    search = request.query_params.get("search", "").strip()
    if search:
        queryset = queryset.filter(
            Q(user__email__icontains=search)
            | Q(user__name__icontains=search)
            | Q(organization__name__icontains=search)
            | Q(organization__code__icontains=search)
        )

    return _paginated_envelope(
        queryset, request, serializer_class=OrganizationClaimSerializer
    )


@api_view(["PATCH"])
@permission_classes([IsPlatformAdmin])
def admin_organization_claim_decision(request, claim_id):
    """Approve or reject an organization claim (platform admin only).

    PATCH /api/v1/admin/organization-claims/<id>/
    Body: {"status": "approved"|"rejected", "decision_note": "..."}

    Approving assigns the claimant to the approved organization, promotes
    a resident claimant to authority staff (with role audit history), and
    records organization assignment audit history. Decided claims are final.
    """
    try:
        claim = OrganizationClaimRequest.objects.get(id=claim_id)
    except OrganizationClaimRequest.DoesNotExist:
        return Response(
            {"detail": "Claim request not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    serializer = OrganizationClaimDecisionSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    new_status = serializer.validated_data["status"]
    note = serializer.validated_data.get("decision_note", "") or ""

    try:
        with transaction.atomic():
            claim = (
                OrganizationClaimRequest.objects.select_for_update()
                .select_related("user", "organization")
                .get(pk=claim.pk)
            )
            if claim.status != OrganizationClaimRequest.STATUS_PENDING:
                raise ValueError(
                    f"Cannot change a claim that is already {claim.status}."
                )

            if new_status == OrganizationClaimRequest.STATUS_APPROVED:
                org = Organization.objects.select_for_update().get(
                    pk=claim.organization_id
                )
                if org.approval_status != "approved":
                    raise ValueError(
                        "Organization must be approved before claims "
                        "can be approved."
                    )
                target = User.objects.select_for_update().get(pk=claim.user_id)
                if target.role == User.ROLE_ADMIN:
                    raise ValueError(
                        "Platform administrator accounts cannot be "
                        "assigned to an organization."
                    )
                if (
                    target.organization_id
                    and target.organization_id != org.id
                ):
                    raise ValueError(
                        "User is already assigned to another organization."
                    )
                if target.role == User.ROLE_RESIDENT:
                    previous_role = target.role
                    target.role = User.ROLE_AUTHORITY
                    target.organization = org
                    target.save(update_fields=["role", "organization", "updated_at"])
                    try:
                        with transaction.atomic():
                            UserRoleHistory.objects.create(
                                user=target,
                                previous_role=previous_role,
                                new_role=User.ROLE_AUTHORITY,
                                changed_by=request.user,
                                reason="Organization claim approved",
                            )
                    except Exception:
                        logger.exception(
                            "claim_role_change_audit_failed",
                            extra={"target_user_id": target.id, "claim_id": claim.id},
                        )
                    try:
                        with transaction.atomic():
                            UserOrganizationHistory.objects.create(
                                user=target,
                                previous_organization=None,
                                new_organization=org,
                                previous_organization_name="",
                                new_organization_name=org.name,
                                changed_by=request.user,
                                reason="Organization claim approved",
                            )
                    except Exception:
                        logger.exception(
                            "claim_organization_audit_failed",
                            extra={"target_user_id": target.id, "claim_id": claim.id},
                        )
                else:
                    previous = target.organization
                    target.organization = org
                    target.save(update_fields=["organization", "updated_at"])
                    try:
                        with transaction.atomic():
                            UserOrganizationHistory.objects.create(
                                user=target,
                                previous_organization=previous,
                                new_organization=org,
                                previous_organization_name=previous.name if previous else "",
                                new_organization_name=org.name,
                                changed_by=request.user,
                                reason="Organization claim approved",
                            )
                    except Exception:
                        logger.exception(
                            "claim_organization_audit_failed",
                            extra={"target_user_id": target.id, "claim_id": claim.id},
                        )

            claim.status = new_status
            claim.reviewed_by = request.user
            claim.reviewed_at = timezone.now()
            claim.decision_note = note
            claim.save(
                update_fields=[
                    "status",
                    "reviewed_by",
                    "reviewed_at",
                    "decision_note",
                ]
            )
    except ValueError as exc:
        return Response(
            {"detail": str(exc)},
            status=status.HTTP_400_BAD_REQUEST,
        )
    except Exception:
        logger.exception(
            "admin_organization_claim_decision_failed",
            extra={"claim_id": claim_id, "new_status": new_status},
        )
        return Response(
            {
                "detail": (
                    "Unable to complete the claim decision. "
                    "Please try again."
                )
            },
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    claim.refresh_from_db()
    claim = (
        OrganizationClaimRequest.objects.select_related(
            "user", "organization", "reviewed_by"
        ).get(pk=claim.pk)
    )
    return Response(
        OrganizationClaimSerializer(claim).data,
        status=status.HTTP_200_OK,
    )


# ---------------------------------------------------------------------------
# Phase 7: Platform & authority analytics + CSV export
# ---------------------------------------------------------------------------


def _analytics_months(request):
    try:
        months = int(request.query_params.get("months", 6))
    except (TypeError, ValueError):
        months = 6
    return max(1, min(months, 24))


def _csv_download(csv_text, filename):
    response = HttpResponse(csv_text, content_type="text/csv; charset=utf-8")
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    response["X-Content-Type-Options"] = "nosniff"
    return response


@api_view(["GET"])
@permission_classes([IsPlatformAdmin])
def admin_analytics(request):
    """Platform-wide report analytics (admin only).

    GET /api/v1/admin/analytics/?months=6
    Aggregates status counts, category mix, resolution time, SLA breaches,
    trailing monthly trends and hotspot lists. Reporter identity is never
    included.
    """
    queryset = Report.objects.all()
    payload = build_analytics(
        queryset, months=_analytics_months(request)
    )
    payload["scope"] = "platform"
    return Response(payload, status=status.HTTP_200_OK)


@api_view(["GET"])
@permission_classes([IsPlatformAdmin])
def admin_analytics_export(request):
    """Download every report as CSV for admin analytics (admin only)."""
    csv_text = build_reports_csv(Report.objects.all())
    stamp = timezone.now().strftime("%Y%m%d-%H%M")
    return _csv_download(csv_text, f"civictrace-reports-{stamp}.csv")


@api_view(["GET"])
@permission_classes([IsAuthority])
def authority_analytics(request):
    """Organization-scoped report analytics (authority only)."""
    user_org = request.user.organization
    if user_org is None:
        return Response(
            {"detail": "Authority user is not assigned to an organization."},
            status=status.HTTP_403_FORBIDDEN,
        )
    queryset = Report.objects.filter(
        assigned_agency=user_org, is_hidden=False
    )
    payload = build_analytics(
        queryset, months=_analytics_months(request)
    )
    payload["scope"] = "organization"
    payload["organization"] = {
        "id": user_org.id,
        "name": user_org.name,
        "code": user_org.code,
    }
    return Response(payload, status=status.HTTP_200_OK)


@api_view(["GET"])
@permission_classes([IsAuthority])
def authority_analytics_export(request):
    """Download organization-assigned reports as CSV for authority staff."""
    user_org = request.user.organization
    if user_org is None:
        return Response(
            {"detail": "Authority user is not assigned to an organization."},
            status=status.HTTP_403_FORBIDDEN,
        )
    queryset = Report.objects.filter(
        assigned_agency=user_org, is_hidden=False
    )
    csv_text = build_reports_csv(queryset)
    code = "".join(ch for ch in (user_org.code or "org") if ch.isalnum()) or "org"
    stamp = timezone.now().strftime("%Y%m%d-%H%M")
    return _csv_download(csv_text, f"civictrace-{code}-reports-{stamp}.csv")


# ---------------------------------------------------------------------------
# Phase 9: Deterministic triage, clustering and impact scoring endpoints
# ---------------------------------------------------------------------------


def _triage_limit(request):
    try:
        limit = int(request.query_params.get("limit", 10))
    except (TypeError, ValueError):
        limit = 10
    return max(1, min(limit, 50))


def _authority_org_or_none(request):
    return request.user.organization


def _triage_scope_queryset(scope, user):
    if scope == "admin":
        return Report.objects.filter(is_hidden=False)
    org = user.organization
    if org is None:
        return Report.objects.none()
    return Report.objects.filter(assigned_agency=org, is_hidden=False)


def _load_triage_target(request, report_id, scope):
    """Resolve a report for triage access, enforcing role/scope rules.

    Returns ``(report, error_response)``.
    """
    try:
        report = Report.objects.select_related(
            "category", "assigned_agency"
        ).get(id=report_id)
    except Report.DoesNotExist:
        return None, Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )
    if scope == "authority":
        org = _authority_org_or_none(request)
        if org is None:
            return None, Response(
                {"detail": "Authority user is not assigned to an organization."},
                status=status.HTTP_403_FORBIDDEN,
            )
        if report.is_hidden:
            return None, Response(
                {"detail": "Report not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if report.assigned_agency_id != org.id:
            return None, Response(
                {"detail": "Report is not assigned to your organization."},
                status=status.HTTP_403_FORBIDDEN,
            )
    return report, None


def _triage_response(request, report, scope):
    triage = (
        ReportTriage.objects.select_related("report", "cluster")
        .filter(report=report)
        .first()
    )
    if triage is None:
        triage = refresh_report_triage(report)
    scope_qs = _triage_scope_queryset(scope, request.user)
    return Response(
        serialize_triage(triage, scope_queryset=scope_qs),
        status=status.HTTP_200_OK,
    )


@api_view(["GET"])
@permission_classes([IsPlatformAdmin])
def admin_triage_overview(request):
    """Platform-wide triage overview: band counts, top reports, clusters."""
    queryset = Report.objects.filter(is_hidden=False)
    payload = build_triage_overview(
        queryset, scope="platform", limit=_triage_limit(request)
    )
    return Response(payload, status=status.HTTP_200_OK)


@api_view(["GET"])
@permission_classes([IsAuthority])
def authority_triage_overview(request):
    """Organization-scoped triage overview (non-hidden assigned reports)."""
    org = _authority_org_or_none(request)
    if org is None:
        return Response(
            {"detail": "Authority user is not assigned to an organization."},
            status=status.HTTP_403_FORBIDDEN,
        )
    queryset = Report.objects.filter(assigned_agency=org, is_hidden=False)
    payload = build_triage_overview(
        queryset, scope="organization", limit=_triage_limit(request)
    )
    payload["organization"] = {
        "id": org.id,
        "name": org.name,
        "code": org.code,
    }
    return Response(payload, status=status.HTTP_200_OK)


@api_view(["GET"])
@permission_classes([IsPlatformAdmin])
def admin_report_triage(request, report_id):
    report, error = _load_triage_target(request, report_id, "admin")
    if error is not None:
        return error
    return _triage_response(request, report, "admin")


@api_view(["GET"])
@permission_classes([IsAuthority])
def authority_report_triage(request, report_id):
    report, error = _load_triage_target(request, report_id, "authority")
    if error is not None:
        return error
    return _triage_response(request, report, "authority")


@api_view(["POST"])
@permission_classes([IsPlatformAdmin])
def admin_report_triage_refresh(request, report_id):
    report, error = _load_triage_target(request, report_id, "admin")
    if error is not None:
        return error
    refresh_report_triage(report)
    return _triage_response(request, report, "admin")


@api_view(["POST"])
@permission_classes([IsAuthority])
def authority_report_triage_refresh(request, report_id):
    report, error = _load_triage_target(request, report_id, "authority")
    if error is not None:
        return error
    refresh_report_triage(report)
    return _triage_response(request, report, "authority")


def _apply_triage_decision(request, report, scope):
    triage = (
        ReportTriage.objects.select_related("report", "cluster")
        .filter(report=report)
        .first()
    )
    if triage is None:
        triage = refresh_report_triage(report)
    serializer = TriageApplySerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    attrs = serializer.validated_data
    decision = attrs["decision"]
    note = (attrs.get("note") or "").strip()
    if decision == "accept":
        new_priority = triage.suggested_priority
        decision_constant = TRIAGE_DECISION_ACCEPTED
    else:
        new_priority = attrs["priority"]
        decision_constant = TRIAGE_DECISION_OVERRIDDEN
    record = record_triage_decision(
        report=report,
        actor=request.user,
        decision=decision_constant,
        new_priority=new_priority,
        note=note,
        triage=triage,
    )
    scope_qs = _triage_scope_queryset(scope, request.user)
    return Response(
        {
            "triage": serialize_triage(triage, scope_queryset=scope_qs),
            "decision": {
                "id": record.id,
                "decision": record.decision,
                "previous_priority": record.previous_priority,
                "suggested_priority": record.suggested_priority,
                "new_priority": record.new_priority,
                "score": record.score,
                "note": record.note,
                "created_at": record.created_at.isoformat(),
            },
        },
        status=status.HTTP_200_OK,
    )


@api_view(["POST"])
@permission_classes([IsPlatformAdmin])
def admin_report_triage_apply(request, report_id):
    report, error = _load_triage_target(request, report_id, "admin")
    if error is not None:
        return error
    return _apply_triage_decision(request, report, "admin")


@api_view(["POST"])
@permission_classes([IsAuthority])
def authority_report_triage_apply(request, report_id):
    report, error = _load_triage_target(request, report_id, "authority")
    if error is not None:
        return error
    return _apply_triage_decision(request, report, "authority")


# ---------------------------------------------------------------------------
# Phase 10: AI triage copilot endpoints
# ---------------------------------------------------------------------------


def _ai_status_response(request, scope):
    if scope == "authority" and request.user.organization is None:
        return Response(
            {"detail": "Authority user is not assigned to an organization."},
            status=status.HTTP_403_FORBIDDEN,
        )
    payload = ai_status_payload()
    payload["scope"] = scope
    return Response(payload, status=status.HTTP_200_OK)


def _load_ai_target(request, report_id, scope):
    try:
        report = Report.objects.select_related(
            "category", "assigned_agency"
        ).get(id=report_id)
    except Report.DoesNotExist:
        return None, Response(
            {"detail": "Report not found."},
            status=status.HTTP_404_NOT_FOUND,
        )
    if scope == "authority":
        org = request.user.organization
        if org is None:
            return None, Response(
                {"detail": "Authority user is not assigned to an organization."},
                status=status.HTTP_403_FORBIDDEN,
            )
        if report.is_hidden:
            return None, Response(
                {"detail": "Report not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if report.assigned_agency_id != org.id:
            return None, Response(
                {"detail": "Report is not assigned to your organization."},
                status=status.HTTP_403_FORBIDDEN,
            )
    return report, None


def _reviewer_label(user):
    if user is None:
        return ""
    if user.role == "admin":
        return "Platform administrator"
    if user.role == "authority":
        return "Authority staff"
    return "Reviewer"


def _serialize_ai_suggestion(suggestion):
    return {
        "id": suggestion.id,
        "report_id": suggestion.report_id,
        "kind": suggestion.kind,
        "suggested_value": suggestion.suggested_value,
        "suggested_label": suggestion.suggested_label,
        "confidence": suggestion.confidence,
        "rationale": suggestion.rationale,
        "data": suggestion.data or {},
        "provider": suggestion.provider,
        "model_name": suggestion.model_name,
        "mode": suggestion.mode,
        "status": suggestion.status,
        "reviewed_by_label": _reviewer_label(suggestion.reviewed_by),
        "reviewed_at": (
            suggestion.reviewed_at.isoformat() if suggestion.reviewed_at else None
        ),
        "review_note": suggestion.review_note,
        "created_at": suggestion.created_at.isoformat(),
        "can_decide": bool(
            suggestion.status == AI_SUGGESTION_STATUS_PENDING
            and suggestion.mode != AI_MODE_SHADOW
        ),
    }


def _ai_suggestions_payload(report):
    suggestions = list(
        ReportAISuggestion.objects.filter(report=report)
        .exclude(status=AI_SUGGESTION_STATUS_SUPERSEDED)
        .select_related("reviewed_by")
        .order_by("-created_at", "-id")[:20]
    )
    return {
        "report_id": report.id,
        "ai": ai_status_payload(),
        "suggestions": [
            _serialize_ai_suggestion(suggestion) for suggestion in suggestions
        ],
    }


def _ai_suggestions_response(request, report_id, scope):
    report, error = _load_ai_target(request, report_id, scope)
    if error is not None:
        return error
    if request.method == "GET":
        return Response(_ai_suggestions_payload(report), status=status.HTTP_200_OK)

    try:
        generate_ai_suggestions_for_report(report)
    except AIUnavailableError as exc:
        payload = {"detail": str(exc), "ai": ai_status_payload()}
        return Response(payload, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    except AIProviderError as exc:
        return Response(
            {"detail": str(exc), "ai": ai_status_payload()},
            status=status.HTTP_502_BAD_GATEWAY,
        )
    payload = _ai_suggestions_payload(report)
    payload["generated"] = True
    return Response(payload, status=status.HTTP_201_CREATED)


@api_view(["GET"])
@permission_classes([IsPlatformAdmin])
def admin_ai_status(request):
    return _ai_status_response(request, "admin")


@api_view(["GET"])
@permission_classes([IsAuthority])
def authority_ai_status(request):
    return _ai_status_response(request, "authority")


@api_view(["GET", "POST"])
@permission_classes([IsPlatformAdmin])
@throttle_classes([AISuggestionRateThrottle])
def admin_report_ai_suggestions(request, report_id):
    return _ai_suggestions_response(request, report_id, "admin")


@api_view(["GET", "POST"])
@permission_classes([IsAuthority])
@throttle_classes([AISuggestionRateThrottle])
def authority_report_ai_suggestions(request, report_id):
    return _ai_suggestions_response(request, report_id, "authority")


def _ai_suggestion_decision(request, report, scope, suggestion_id):
    suggestion = (
        ReportAISuggestion.objects.filter(pk=suggestion_id, report=report)
        .select_related("reviewed_by")
        .first()
    )
    if suggestion is None:
        return Response(
            {"detail": "AI suggestion not found."},
            status=status.HTTP_404_NOT_FOUND,
        )
    serializer = AIReviewDecisionSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    if suggestion.status != AI_SUGGESTION_STATUS_PENDING:
        return Response(
            {"detail": "This suggestion has already been reviewed."},
            status=status.HTTP_409_CONFLICT,
        )
    if suggestion.mode == AI_MODE_SHADOW:
        return Response(
            {
                "detail": (
                    "Shadow-mode suggestions are recorded for evaluation only "
                    "and cannot be accepted or rejected."
                )
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    decision = serializer.validated_data["decision"]
    note = (serializer.validated_data.get("note") or "").strip()[:255]
    applied = "none"
    triage_payload = None
    payload = _ai_suggestions_payload(report)

    if decision == "reject":
        suggestion.status = AI_SUGGESTION_STATUS_REJECTED
        suggestion.reviewed_by = request.user
        suggestion.reviewed_at = timezone.now()
        suggestion.review_note = note
        suggestion.save(
            update_fields=["status", "reviewed_by", "reviewed_at", "review_note"]
        )
    else:
        if suggestion.kind == AI_SUGGESTION_CATEGORY:
            category = Category.objects.filter(
                slug=suggestion.suggested_value, is_active=True
            ).first()
            if category is None:
                return Response(
                    {"detail": "Suggested category is no longer active."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            report.category = category
            report.save(update_fields=["category", "updated_at"])
            triage = refresh_report_triage(report)
            applied = "category"
            scope_qs = _triage_scope_queryset(scope, request.user)
            triage_payload = serialize_triage(
                triage, scope_queryset=scope_qs
            )
        elif suggestion.kind == AI_SUGGESTION_PRIORITY:
            if suggestion.suggested_value not in {
                choice[0] for choice in REPORT_PRIORITY_CHOICES
            }:
                return Response(
                    {"detail": "Suggested priority is not valid."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            triage = (
                ReportTriage.objects.filter(report=report).first()
                or refresh_report_triage(report)
            )
            decision_constant = (
                TRIAGE_DECISION_ACCEPTED
                if suggestion.suggested_value == triage.suggested_priority
                else TRIAGE_DECISION_OVERRIDDEN
            )
            record_triage_decision(
                report=report,
                actor=request.user,
                decision=decision_constant,
                new_priority=suggestion.suggested_value,
                note=note or "Accepted AI priority suggestion.",
                triage=triage,
            )
            applied = "priority"
            scope_qs = _triage_scope_queryset(scope, request.user)
            triage_payload = serialize_triage(
                triage, scope_queryset=scope_qs
            )
        elif suggestion.kind == "summary":
            applied = "summary"
        elif suggestion.kind == "duplicate":
            applied = "duplicate"
        suggestion.status = AI_SUGGESTION_STATUS_ACCEPTED
        suggestion.reviewed_by = request.user
        suggestion.reviewed_at = timezone.now()
        suggestion.review_note = note
        suggestion.save(
            update_fields=["status", "reviewed_by", "reviewed_at", "review_note"]
        )

    fresh = (
        ReportAISuggestion.objects.select_related("reviewed_by")
        .get(pk=suggestion.pk)
    )
    return Response(
        {
            "suggestion": _serialize_ai_suggestion(fresh),
            "decision": decision,
            "applied": applied,
            "triage": triage_payload,
            "report": {
                "id": report.id,
                "status": report.status,
                "priority": report.priority,
                "category_slug": report.category.slug,
                "category_name": report.category.name,
            },
            "ai": payload["ai"],
        },
        status=status.HTTP_200_OK,
    )


@api_view(["POST"])
@permission_classes([IsPlatformAdmin])
def admin_report_ai_suggestion_decision(request, report_id, suggestion_id):
    report, error = _load_ai_target(request, report_id, "admin")
    if error is not None:
        return error
    return _ai_suggestion_decision(request, report, "admin", suggestion_id)


@api_view(["POST"])
@permission_classes([IsAuthority])
def authority_report_ai_suggestion_decision(request, report_id, suggestion_id):
    report, error = _load_ai_target(request, report_id, "authority")
    if error is not None:
        return error
    return _ai_suggestion_decision(request, report, "authority", suggestion_id)
