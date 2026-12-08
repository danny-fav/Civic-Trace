"""Serializers for CivicTrace authentication endpoints.

Registration, login, and user profile serialization for Stage 4D.
"""

from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from rest_framework import serializers

User = get_user_model()


class RegistrationSerializer(serializers.Serializer):
    """Serializer for public resident registration.

    Always creates a resident account. Never accepts role or organization
    from the client. Password validation is enforced via Django validators.
    """

    email = serializers.EmailField(required=True)
    password = serializers.CharField(required=True, write_only=True)
    password_confirm = serializers.CharField(required=True, write_only=True)

    def validate_email(self, value):
        value = value.lower().strip()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError(
                "An account with this email already exists."
            )
        return value

    def validate(self, attrs):
        if attrs["password"] != attrs["password_confirm"]:
            raise serializers.ValidationError(
                {"password_confirm": "Password confirmation does not match."}
            )
        try:
            validate_password(attrs["password"])
        except ValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)})
        return attrs

    def create(self, validated_data):
        return User.objects.create_user(
            email=validated_data["email"],
            password=validated_data["password"],
        )


class LoginSerializer(serializers.Serializer):
    """Serializer for email/password login.

    Returns the authenticated user in validated_data["user"].
    All failures return a generic "Invalid email or password." message to
    avoid revealing whether an email exists.
    """

    email = serializers.EmailField(required=True)
    password = serializers.CharField(required=True, write_only=True)

    def validate(self, attrs):
        email = attrs.get("email", "").strip().lower()
        password = attrs.get("password", "")

        user = authenticate(
            request=self.context.get("request"), email=email, password=password
        )

        if user is None:
            raise serializers.ValidationError("Invalid email or password.")
        if not user.is_active:
            raise serializers.ValidationError("Invalid email or password.")

        attrs["user"] = user
        return attrs


"""Serializers for CivicTrace authentication endpoints.

Registration, login, and user profile serialization for Stage 4D.
Stage 4E.1 adds category and report serialization.
Stage 4E.2 adds report photo serialization.
"""

import io
from PIL import Image

from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from rest_framework import serializers

from core.models import Category, Organization, Report, ReportComment, ReportFlag, ReportPhoto, ReportStatusHistory, ReportSupport, UserRoleHistory, UserStatusHistory
from core.models import REPORT_FLAG_REASON_CHOICES, REPORT_STATUS_CHOICES

User = get_user_model()

MAX_PHOTO_SIZE = 5 * 1024 * 1024  # 5 MB
MAX_PHOTOS_PER_REPORT = 4
ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}


class RegistrationSerializer(serializers.Serializer):
    """Serializer for public resident registration.

    Always creates a resident account. Never accepts role or organization
    from the client. Password validation is enforced via Django validators.
    """

    email = serializers.EmailField(required=True)
    password = serializers.CharField(required=True, write_only=True)
    password_confirm = serializers.CharField(required=True, write_only=True)

    def validate_email(self, value):
        value = value.lower().strip()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError(
                "An account with this email already exists."
            )
        return value

    def validate(self, attrs):
        if attrs["password"] != attrs["password_confirm"]:
            raise serializers.ValidationError(
                {"password_confirm": "Password confirmation does not match."}
            )
        try:
            validate_password(attrs["password"])
        except ValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)})
        return attrs

    def create(self, validated_data):
        return User.objects.create_user(
            email=validated_data["email"],
            password=validated_data["password"],
        )


class LoginSerializer(serializers.Serializer):
    """Serializer for email/password login.

    Returns the authenticated user in validated_data["user"].
    All failures return a generic "Invalid email or password." message to
    avoid revealing whether an email exists.
    """

    email = serializers.EmailField(required=True)
    password = serializers.CharField(required=True, write_only=True)

    def validate(self, attrs):
        email = attrs.get("email", "").strip().lower()
        password = attrs.get("password", "")

        user = authenticate(
            request=self.context.get("request"), email=email, password=password
        )

        if user is None:
            raise serializers.ValidationError("Invalid email or password.")
        if not user.is_active:
            raise serializers.ValidationError("Invalid email or password.")

        attrs["user"] = user
        return attrs


class UserSerializer(serializers.ModelSerializer):
    """Serializer for the current-user profile endpoint.

    Exposes only safe, read-only fields. No password, hashes, or tokens.
    """

    class Meta:
        model = User
        fields = ("email", "role", "organization", "is_active", "created_at", "name", "state", "lga")
        read_only_fields = fields


class AdminUserListSerializer(serializers.ModelSerializer):
    """Serializer for admin user listing endpoint.

    Returns only fields needed by the Admin Users page. Includes organization
    ID and name when available, efficiently retrieved via select_related.
    Never exposes passwords, tokens, permissions, or staff/superuser flags.
    """

    organization_id = serializers.IntegerField(source="organization.id", read_only=True, allow_null=True)
    organization_name = serializers.CharField(source="organization.name", read_only=True, allow_null=True)

    class Meta:
        model = User
        fields = (
            "id",
            "name",
            "email",
            "role",
            "is_active",
            "state",
            "lga",
            "created_at",
            "organization_id",
            "organization_name",
        )
        read_only_fields = fields


class UserProfileUpdateSerializer(serializers.Serializer):
    """Serializer for PATCH /api/v1/auth/me/.

    Only the resident-editable profile fields name, state, and lga are
    writable. Protected account fields (email, role, organization,
    is_active, passwords, tokens, staff/superuser flags, groups,
    permissions) are never accepted; any attempt to send them is rejected
    with a clear validation error.
    """

    PROTECTED_FIELDS = (
        "email",
        "role",
        "organization",
        "is_active",
        "password",
        "is_staff",
        "is_superuser",
        "groups",
        "user_permissions",
    )

    name = serializers.CharField(required=False, allow_blank=False, max_length=150)
    state = serializers.CharField(required=False, allow_blank=True, max_length=100)
    lga = serializers.CharField(required=False, allow_blank=True, max_length=100)

    def validate_name(self, value):
        if value is None or not value.strip():
            raise serializers.ValidationError("Name cannot be empty.")
        return value.strip()

    def validate(self, attrs):
        protected_sent = [
            field for field in self.PROTECTED_FIELDS if field in self.initial_data
        ]
        if protected_sent:
            raise serializers.ValidationError(
                {
                    "non_field_errors": [
                        "The following fields are read-only and cannot be updated: "
                        + ", ".join(protected_sent)
                    ]
                }
            )
        return attrs


class CategorySerializer(serializers.ModelSerializer):
    """Serializer for Category model.

    Public read for listing; admin write for creation.
    """

    class Meta:
        model = Category
        fields = ("name", "slug", "description", "sla_hours", "is_active", "lead_agency")


class ReportListSerializer(serializers.ModelSerializer):
    """Serializer for public report listing.

    Never exposes private reporter information.
    reporter_display is always the constant value "Resident".

    The report's own integer primary key (``id``) is exposed so clients
    can navigate to the detail and photo endpoints, which key off the
    database primary key via ``<int:report_id>`` URL patterns.
    """

    reporter_display = serializers.SerializerMethodField()
    category_name = serializers.CharField(source="category.name", read_only=True)
    category_slug = serializers.CharField(source="category.slug", read_only=True)
    supporters_count = serializers.SerializerMethodField()
    supported_by_me = serializers.SerializerMethodField()

    class Meta:
        model = Report
        fields = (
            "id",
            "reference",
            "title",
            "description",
            "category_name",
            "category_slug",
            "status",
            "priority",
            "state",
            "lga",
            "location",
            "latitude",
            "longitude",
            "reporter_display",
            "supporters_count",
            "supported_by_me",
            "created_at",
        )
        read_only_fields = fields

    def get_reporter_display(self, obj):
        return "Resident"

    def get_supporters_count(self, obj):
        return obj.supports.count()

    def get_supported_by_me(self, obj):
        request = self.context.get("request")
        if request is None or not (request.user and request.user.is_authenticated):
            return False
        return ReportSupport.objects.filter(report=obj, user=request.user).exists()


class ReportDetailSerializer(serializers.ModelSerializer):
    """Serializer for public report detail.

    Same privacy rules as list serializer.
    Includes photo URLs for public viewing.

    The report's own integer primary key (``id``) is exposed so clients
    can immediately upload photos to the created report using the
    integer-based photo endpoint (``reports/<int:report_id>/photos/``).
    """

    reporter_display = serializers.SerializerMethodField()
    category_name = serializers.CharField(source="category.name", read_only=True)
    category_slug = serializers.CharField(source="category.slug", read_only=True)
    photos = serializers.SerializerMethodField()
    supporters_count = serializers.SerializerMethodField()
    supported_by_me = serializers.SerializerMethodField()

    class Meta:
        model = Report
        fields = (
            "id",
            "reference",
            "title",
            "description",
            "category_name",
            "category_slug",
            "status",
            "priority",
            "state",
            "lga",
            "location",
            "latitude",
            "longitude",
            "reporter_display",
            "photos",
            "supporters_count",
            "supported_by_me",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_reporter_display(self, obj):
        return "Resident"

    def get_supporters_count(self, obj):
        return obj.supports.count()

    def get_supported_by_me(self, obj):
        request = self.context.get("request")
        if request is None or not (request.user and request.user.is_authenticated):
            return False
        return ReportSupport.objects.filter(report=obj, user=request.user).exists()

    def get_photos(self, obj):
        photos = obj.photos.all()
        return ReportPhotoSerializer(photos, many=True, context=self.context).data


class ReportCreateSerializer(serializers.ModelSerializer):
    """Serializer for report creation.

    Residents can only submit content and location fields.
    reporter is set from request.user; status defaults to Submitted;
    priority defaults to Normal.
    category must reference an active category.
    """

    category = serializers.SlugRelatedField(
        slug_field="slug",
        queryset=Category.objects.filter(is_active=True),
    )

    class Meta:
        model = Report
        fields = (
            "title",
            "description",
            "category",
            "priority",
            "state",
            "lga",
            "location",
            "latitude",
            "longitude",
        )
        read_only_fields = ("priority",)

    def validate_priority(self, value):
        # Residents cannot set priority; always default to Normal
        return "Normal"

    def create(self, validated_data):
        validated_data["reporter"] = self.context["request"].user
        validated_data["status"] = "Submitted"
        return super().create(validated_data)


class ReportEditSerializer(serializers.ModelSerializer):
    """Serializer for editing a resident's own Submitted report.

    Only title, description, category, state, lga, location, latitude,
    and longitude are editable. Protected fields return 400 if present.
    """

    category = serializers.SlugRelatedField(
        slug_field="slug",
        queryset=Category.objects.filter(is_active=True),
        required=False,
    )

    class Meta:
        model = Report
        fields = (
            "title",
            "description",
            "category",
            "state",
            "lga",
            "location",
            "latitude",
            "longitude",
        )

    def validate(self, attrs):
        # Check for protected fields in the raw input
        protected_fields = (
            "reference",
            "reporter",
            "status",
            "priority",
            "assigned_agency",
            "created_at",
            "updated_at",
        )
        for field in protected_fields:
            if field in self.initial_data:
                raise serializers.ValidationError(
                    {field: "This field cannot be modified."}
                )
        return attrs


class ReportPhotoSerializer(serializers.ModelSerializer):
    """Read-only serializer for ReportPhoto.

    Exposes safe photo metadata and URL. No private account information.
    """

    image_url = serializers.SerializerMethodField()

    class Meta:
        model = ReportPhoto
        fields = ("id", "image_url", "caption", "uploaded_at")
        read_only_fields = fields

    def get_image_url(self, obj):
        request = self.context.get("request")
        if obj.image and hasattr(obj.image, "url"):
            url = obj.image.url
            if request is not None:
                return request.build_absolute_uri(url)
            return url
        return None


class ReportPhotoUploadSerializer(serializers.Serializer):
    """Serializer for uploading a photo to a report.

    Validates actual image content using Pillow (not filename or MIME type).
    Enforces 5 MB size limit and allowed formats (JPEG, PNG, WebP).
    """

    image = serializers.ImageField()
    caption = serializers.CharField(max_length=255, required=False, allow_blank=True)

    def validate_image(self, value):
        # Enforce 5 MB size limit before any image decoding
        if value.size > MAX_PHOTO_SIZE:
            raise serializers.ValidationError("Image file too large (max 5 MB).")

        # Validate actual image content using Pillow
        try:
            img = Image.open(value)
            img.verify()
        except Exception:
            raise serializers.ValidationError("Invalid or corrupted image file.")

        # Reopen and fully decode to catch truncated/corrupted files
        try:
            value.seek(0)
            img = Image.open(value)
            img.load()
        except Exception:
            raise serializers.ValidationError("Invalid or corrupted image file.")

        # Enforce allowed formats
        if img.format not in ALLOWED_IMAGE_FORMATS:
            raise serializers.ValidationError(
                f"Unsupported image format: {img.format}. Allowed: JPEG, PNG, WebP."
            )

        # Decompression bomb protection
        if hasattr(Image, "MAX_IMAGE_PIXELS") and Image.MAX_IMAGE_PIXELS is not None:
            if img.width * img.height > Image.MAX_IMAGE_PIXELS:
                raise serializers.ValidationError("Image dimensions too large.")

        return value

    def create(self, validated_data):
        from django.core.files.storage import default_storage

        report = self.context["report"]
        image_file = validated_data["image"]
        caption = validated_data.get("caption", "")

        # Write the image to storage first and capture the stored path.
        # This lets us delete the exact file if database persistence fails.
        storage = default_storage
        stored_name = storage.save(image_file.name, image_file)

        try:
            photo = ReportPhoto.objects.create(
                report=report,
                image=stored_name,
                caption=caption,
            )
        except Exception:
            # Database persistence failed; delete the orphaned stored file.
            try:
                storage.delete(stored_name)
            except Exception:
                # Do not hide the original database exception.
                pass
            raise

        return photo


# --- Stage 4E.3: Status update and assignment serializers ---

REPORT_STATUS_TRANSITIONS = {
    "Submitted": ["Under Review", "Needs Information", "Rejected"],
    "Under Review": ["Accepted", "Needs Information", "Rejected"],
    "Accepted": ["In Progress"],
    "In Progress": ["Resolved"],
    "Needs Information": ["Under Review", "Rejected"],
    "Resolved": [],  # platform admin only: Under Review
    "Rejected": [],  # platform admin only: Under Review
}

# Transitions that require a reason.
STATUS_REASON_REQUIRED = {"Needs Information", "Rejected"}

# Transitions that are platform-admin-only (not available to authority).
ADMIN_ONLY_TRANSITIONS = {
    "Resolved": ["Under Review"],
    "Rejected": ["Under Review"],
}


class StatusUpdateConflictError(Exception):
    """Raised when a report's status changed between fetch and save.

    Prevents two concurrent requests from both recording transitions
    from the same stale previous status.
    """


class ReportStatusUpdateSerializer(serializers.Serializer):
    """Serializer for changing a report's status.

    Validates the requested transition against the approved matrix,
    enforces reason requirements, and restricts admin-only reopenings
    to platform administrators. Creates a ReportStatusHistory record
    on success within the same transaction as the status update.

    The status update uses a conditional database write (UPDATE ... WHERE
    id=? AND status=previous_status) so that if another request changed
    the status between fetch and save, the update affects 0 rows and a
    StatusUpdateConflictError is raised instead of creating a history
    record with a stale previous_status. This works on SQLite (single-row
    UPDATE is atomic) and PostgreSQL.
    """

    new_status = serializers.ChoiceField(choices=REPORT_STATUS_CHOICES, required=True)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=255)

    def __init__(self, *args, **kwargs):
        self.report = kwargs.pop("report", None)
        self.user = kwargs.pop("user", None)
        super().__init__(*args, **kwargs)

    def validate_new_status(self, value):
        if self.report is None:
            raise serializers.ValidationError("Report context is required.")
        current = self.report.status
        allowed = list(REPORT_STATUS_TRANSITIONS.get(current, []))

        # Platform admin may reopen Resolved/Rejected to Under Review.
        if self.user is not None and self.user.role == "admin":
            admin_allowed = ADMIN_ONLY_TRANSITIONS.get(current, [])
            allowed = allowed + admin_allowed

        if value not in allowed:
            raise serializers.ValidationError(
                f"Cannot transition from '{current}' to '{value}'."
            )
        return value

    def validate(self, attrs):
        new_status = attrs.get("new_status")
        reason = attrs.get("reason", "") or ""

        if new_status in STATUS_REASON_REQUIRED and not reason:
            raise serializers.ValidationError(
                {"reason": f"A reason is required when changing status to '{new_status}'."}
            )
        return attrs

    def save(self):
        from django.db import transaction
        from django.utils import timezone
        from core.models import ReportStatusHistory

        new_status = self.validated_data["new_status"]
        reason = (self.validated_data.get("reason") or "").strip()

        previous_status = self.report.status

        with transaction.atomic():
            # Conditional update: only update if the report is still in
            # the expected previous_status. If another request changed it
            # between fetch and save, 0 rows are updated and we raise
            # StatusUpdateConflictError instead of creating a history
            # record with a stale previous_status.
            updated = type(self.report).objects.filter(
                id=self.report.id,
                status=previous_status,
            ).update(
                status=new_status,
                updated_at=timezone.now(),
            )

            if updated == 0:
                raise StatusUpdateConflictError(
                    f"Report status was changed by another request "
                    f"(expected '{previous_status}')."
                )

            ReportStatusHistory.objects.create(
                report=self.report,
                previous_status=previous_status,
                new_status=new_status,
                changed_by=self.user,
                reason=reason,
            )

            # Refresh the in-memory object to reflect the update.
            self.report.refresh_from_db()

        return self.report


class ReportAssignmentSerializer(serializers.Serializer):
    """Serializer for assigning/unassigning a report to an organization.

    Platform admin only. `organization` may be an existing Organization id
    or null/blank to clear the assignment.
    """

    organization = serializers.PrimaryKeyRelatedField(
        queryset=Organization.objects.all(),
        required=False,
        allow_null=True,
    )

    def __init__(self, *args, **kwargs):
        self.report = kwargs.pop("report", None)
        super().__init__(*args, **kwargs)

    def save(self):
        org = self.validated_data.get("organization")
        self.report.assigned_agency = org
        self.report.save(update_fields=["assigned_agency", "updated_at"])
        return self.report


# --- Stage 4E.4: Comments, support, and flagging serializers ---

MAX_COMMENT_LENGTH = 1000


class ReportCommentSerializer(serializers.ModelSerializer):
    """Public representation of a report comment.

    The author's real identity is never exposed; the public author label
    is always the constant "Resident".
    """

    author_display = serializers.SerializerMethodField()

    class Meta:
        model = ReportComment
        fields = ("id", "author_display", "body", "created_at")
        read_only_fields = fields

    def get_author_display(self, obj):
        return "Resident"


class ReportCommentCreateSerializer(serializers.Serializer):
    """Validates creation of a report comment.

    The author is derived from request.user by the view, never from the
    client payload. Body is trimmed and must be non-empty and at most
    MAX_COMMENT_LENGTH characters.
    """

    body = serializers.CharField(required=True, max_length=MAX_COMMENT_LENGTH)

    def __init__(self, *args, **kwargs):
        self.report = kwargs.pop("report", None)
        super().__init__(*args, **kwargs)

    def validate_body(self, value):
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Comment body cannot be empty.")
        if len(cleaned) > MAX_COMMENT_LENGTH:
            raise serializers.ValidationError(
                f"Comment body cannot exceed {MAX_COMMENT_LENGTH} characters."
            )
        return cleaned

    def save(self, author):
        from core.models import ReportComment

        return ReportComment.objects.create(
            report=self.report,
            author=author,
            body=self.validated_data["body"],
        )


class ReportFlagCreateSerializer(serializers.Serializer):
    """Validates creation of a report flag.

    `reason` must be one of the fixed moderation reason choices.
    """

    reason = serializers.ChoiceField(choices=REPORT_FLAG_REASON_CHOICES, required=True)


class ReportStatusHistorySerializer(serializers.ModelSerializer):
    """Read-only serializer for an organization-scoped status-change feed.

    Exposes only the report navigation fields, the status transition, the
    optional reason, the timestamp, and a safe role-based actor label. The
    acting user's identity (email, username, database id) is never exposed,
    and neither is the reporter or any other private information.
    """

    report_id = serializers.IntegerField(source="report.id", read_only=True)
    report_reference = serializers.CharField(source="report.reference", read_only=True)
    report_title = serializers.CharField(source="report.title", read_only=True)
    actor_label = serializers.SerializerMethodField()

    class Meta:
        model = ReportStatusHistory
        fields = (
            "report_id",
            "report_reference",
            "report_title",
            "previous_status",
            "new_status",
            "reason",
            "changed_at",
            "actor_label",
        )
        read_only_fields = fields

    def get_actor_label(self, obj):
        user = obj.changed_by
        if user is None:
            return "System"
        if user.role == "admin":
            return "Platform administrator"
        if user.role == "authority":
            return "Authority staff"
        # Status changes are only ever performed by authority or admin
        # users. Any other (unexpected) actor is reported generically and
        # its identity is never exposed.
        return "System"


class ReportFlagAdminSerializer(serializers.ModelSerializer):
    """Minimal moderation representation of a report flag.

    Exposes only the report reference, reason, and timestamps. Never
    exposes the flagger's identity, email, or account identifiers.
    """

    reference = serializers.CharField(source="report.reference", read_only=True)

    class Meta:
        model = ReportFlag
        fields = ("id", "reference", "reason", "created_at")
        read_only_fields = fields


class AdminUserDetailSerializer(serializers.ModelSerializer):
    """Serializer for admin user detail endpoint.

    Returns all safe user fields for inspection by platform administrators.
    Never exposes passwords, tokens, or staff/superuser flags.
    """

    organization_id = serializers.IntegerField(source="organization.id", read_only=True, allow_null=True)
    organization_name = serializers.CharField(source="organization.name", read_only=True, allow_null=True)

    class Meta:
        model = User
        fields = (
            "id",
            "name",
            "email",
            "role",
            "is_active",
            "state",
            "lga",
            "created_at",
            "organization_id",
            "organization_name",
        )
        read_only_fields = fields


class AdminUserProfileUpdateSerializer(serializers.Serializer):
    """Serializer for PATCH /api/v1/admin/users/<id>/profile/.

    Only the editable profile fields name, state, and lga are writable.
    Protected account fields (email, role, organization, is_active,
    passwords, tokens, staff/superuser flags, groups, permissions) are
    never accepted; any attempt to send them is rejected with a clear
    validation error.
    """

    PROTECTED_FIELDS = (
        "email",
        "role",
        "organization",
        "is_active",
        "password",
        "is_staff",
        "is_superuser",
        "groups",
        "user_permissions",
    )

    name = serializers.CharField(required=False, allow_blank=False, max_length=150)
    state = serializers.CharField(required=False, allow_blank=True, max_length=100)
    lga = serializers.CharField(required=False, allow_blank=True, max_length=100)

    def validate_name(self, value):
        if value is None or not value.strip():
            raise serializers.ValidationError("Name cannot be empty.")
        return value.strip()

    def validate(self, attrs):
        protected_sent = [
            field for field in self.PROTECTED_FIELDS if field in self.initial_data
        ]
        if protected_sent:
            raise serializers.ValidationError(
                {
                    "non_field_errors": [
                        "The following fields are read-only and cannot be updated: "
                        + ", ".join(protected_sent)
                    ]
                }
            )
        return attrs


class UserStatusHistorySerializer(serializers.ModelSerializer):
    """Read-only serializer for user account status audit history.

    Exposes only the status transition, timestamp, and a safe
    role-based actor label. The acting user's identity is never exposed.
    """

    actor_label = serializers.SerializerMethodField()

    class Meta:
        model = UserStatusHistory
        fields = (
            "previous_is_active",
            "new_is_active",
            "changed_at",
            "actor_label",
            "reason",
        )
        read_only_fields = fields

    def get_actor_label(self, obj):
        user = obj.changed_by
        if user is None:
            return "System"
        if user.role == "admin":
            return "Platform administrator"
        if user.role == "authority":
            return "Authority staff"
        return "System"


class UserRoleHistorySerializer(serializers.ModelSerializer):
    """Read-only serializer for user account role audit history.

    Exposes only the role transition, timestamp, and a safe
    role-based actor label. The acting user's identity is never exposed.
    """

    actor_label = serializers.SerializerMethodField()

    class Meta:
        model = UserRoleHistory
        fields = (
            "previous_role",
            "new_role",
            "changed_at",
            "actor_label",
            "reason",
        )
        read_only_fields = fields

    def get_actor_label(self, obj):
        user = obj.changed_by
        if user is None:
            return "System"
        if user.role == "admin":
            return "Platform administrator"
        if user.role == "authority":
            return "Authority staff"
        return "System"


class OrganizationSerializer(serializers.ModelSerializer):
    """Serializer for organization listing and detail.

    Exposes safe organization fields for platform administrator inspection.
    Includes a count of associated authority staff members.
    """

    authority_count = serializers.SerializerMethodField()

    class Meta:
        model = Organization
        fields = (
            "id",
            "name",
            "code",
            "state",
            "sectors",
            "approval_status",
            "contact_email",
            "contact_phone",
            "headquarters",
            "submitted_at",
            "created_at",
            "updated_at",
            "authority_count",
        )
        read_only_fields = fields

    def get_authority_count(self, obj):
        return obj.members.filter(role="authority").count()


class OrganizationUpdateSerializer(serializers.Serializer):
    """Serializer for PATCH /api/v1/admin/organizations/<id>/.

    Only permitted fields may be updated: name, state, contact_email,
    contact_phone, headquarters, sectors. Protected fields (code,
    approval_status, submitted_at, created_at, updated_at) are rejected.
    """

    PERMITTED_FIELDS = ("name", "state", "contact_email", "contact_phone", "headquarters", "sectors")
    PROTECTED_FIELDS = ("code", "approval_status", "submitted_at", "created_at", "updated_at")

    name = serializers.CharField(required=False, allow_blank=False, max_length=255)
    state = serializers.CharField(required=False, allow_blank=True, max_length=100)
    contact_email = serializers.EmailField(required=False, allow_blank=True)
    contact_phone = serializers.CharField(required=False, allow_blank=True, max_length=30)
    headquarters = serializers.CharField(required=False, allow_blank=True, max_length=255)
    sectors = serializers.ListField(
        required=False,
        child=serializers.CharField(max_length=100),
        allow_empty=True,
    )

    def validate_sectors(self, value):
        if value is not None:
            seen = set()
            for sector in value:
                if sector in seen:
                    raise serializers.ValidationError("Duplicate sectors are not allowed.")
                seen.add(sector)
        return value

    def validate(self, attrs):
        protected_sent = [
            field for field in self.PROTECTED_FIELDS if field in self.initial_data
        ]
        if protected_sent:
            raise serializers.ValidationError(
                {
                    "non_field_errors": [
                        "The following fields are read-only and cannot be updated: "
                        + ", ".join(protected_sent)
                    ]
                }
            )
        return attrs


class OrganizationApprovalSerializer(serializers.Serializer):
    """Serializer for PATCH /api/v1/admin/organizations/<id>/approval/.

    Changes the organization's approval_status. Supported transitions:
    pending -> approved, pending -> rejected. Once approved or rejected,
    the status cannot be changed back to pending.
    """

    APPROVAL_STATUSES = ("pending", "approved", "rejected")

    approval_status = serializers.ChoiceField(choices=APPROVAL_STATUSES)

    def validate_approval_status(self, value):
        instance = getattr(self, "instance", None)
        if instance is not None and instance.approval_status in ("approved", "rejected"):
            raise serializers.ValidationError(
                f"Cannot change approval status from {instance.approval_status}."
            )
        if instance is not None and instance.approval_status == "pending" and value not in ("approved", "rejected"):
            raise serializers.ValidationError(
                "Pending organizations can only be approved or rejected."
            )
        return value
