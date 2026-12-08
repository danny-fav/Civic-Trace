"""CivicTrace core API views.

Stage 3 implements only the health endpoint. Stage 4D adds authentication
endpoints. Stage 4E.1 adds report and category endpoints.
"""

import time
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import IntegrityError, OperationalError, transaction
from django.db.models import F, Q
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
    Category,
    Organization,
    Report,
    ReportComment,
    ReportCounter,
    ReportFlag,
    ReportPhoto,
    ReportStatusHistory,
    ReportSupport,
    User,
    change_user_role,
    deactivate_user,
    reactivate_user,
)
from core.permissions import IsAuthority, IsPlatformAdmin, IsReportReporter, IsResident
from core.serializers import (
    AdminUserDetailSerializer,
    AdminUserListSerializer,
    AdminUserProfileUpdateSerializer,
    CategorySerializer,
    MAX_PHOTOS_PER_REPORT,
    OrganizationApprovalSerializer,
    OrganizationSerializer,
    OrganizationUpdateSerializer,
    ReportAssignmentSerializer,
    ReportCommentCreateSerializer,
    ReportCommentSerializer,
    ReportCreateSerializer,
    ReportDetailSerializer,
    ReportEditSerializer,
    ReportFlagAdminSerializer,
    ReportFlagCreateSerializer,
    ReportListSerializer,
    ReportPhotoSerializer,
    ReportPhotoUploadSerializer,
    ReportStatusUpdateSerializer,
    ReportStatusHistorySerializer,
    StatusUpdateConflictError,
    UserProfileUpdateSerializer,
    UserRoleHistorySerializer,
    UserSerializer,
    UserStatusHistorySerializer,
)


class SequenceExhaustedError(Exception):
    """Raised when the yearly reference sequence is exhausted (0001-9999)."""


class LoginRateThrottle(AnonRateThrottle):
    """Throttle for login attempts: 5 per minute per client IP."""
    rate = "5/min"


class RegistrationRateThrottle(AnonRateThrottle):
    """Throttle for registration attempts: 5 per hour per client IP."""
    rate = "5/hour"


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
    """Health check endpoint.

    Returns a small JSON response confirming the backend is running.
    No authentication required. No sensitive configuration exposed.
    """
    return Response({"status": "ok", "service": "civictrace-backend"})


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
    """List active categories or create a new category.

    GET: Public endpoint. Returns only categories with is_active=True.
    POST: Platform administrator only. Creates a new category.
    """
    if request.method == "GET":
        categories = Category.objects.filter(is_active=True).order_by("name")
        serializer = CategorySerializer(categories, many=True)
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


@api_view(["GET", "POST"])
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


def _report_list(request):
    """List reports with optional filtering.

    Public endpoint. Supports query params:
    - category (slug)
    - status
    - state
    - lga
    - search (title, description, reference)
    - ordering (-created_at, created_at)
    """
    queryset = Report.objects.all()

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
    return Response(ReportDetailSerializer(report).data, status=status.HTTP_200_OK)


@api_view(["GET", "POST"])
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

    queryset = Report.objects.filter(assigned_agency=user_org).order_by("-created_at")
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
    return Response(
        ReportDetailSerializer(report, context={"request": request}).data,
        status=status.HTTP_200_OK,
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

    serializer.save()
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


@api_view(["GET"])
@permission_classes([IsPlatformAdmin])
def admin_report_flags_list(request):
    """Paginated list of report flags for platform administrators.

    Exposes only minimal moderation data (report reference, reason,
    timestamp). Never exposes flagger identity or reporter private data.
    """
    queryset = ReportFlag.objects.select_related("report").order_by("-created_at")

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

    # Normalize entries with a type field and merge-sort by changed_at.
    for entry in status_history:
        entry["type"] = "status"
    for entry in role_history:
        entry["type"] = "role"

    combined = sorted(
        status_history + role_history,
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

    queryset = Organization.objects.all().order_by(ordering)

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

    serializer = OrganizationSerializer(page_queryset, many=True)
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
        org = Organization.objects.get(id=org_id)
    except Organization.DoesNotExist:
        return Response(
            {"detail": "Organization not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    if request.method == "GET":
        serializer = OrganizationSerializer(org)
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

    detail_serializer = OrganizationSerializer(org)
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
    org.approval_status = new_status
    org.save(update_fields=["approval_status", "updated_at"])

    detail_serializer = OrganizationSerializer(org)
    return Response(detail_serializer.data, status=status.HTTP_200_OK)
