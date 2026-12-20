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

from core.models import (
    Category,
    Notification,
    Organization,
    OrganizationClaimRequest,
    PasswordResetToken,
    Report,
    ReportComment,
    ReportFlag,
    ReportModerationEvent,
    ReportPhoto,
    ReportResolutionPhoto,
    ReportStatusHistory,
    ReportSupport,
    UserOrganizationHistory,
    UserRoleHistory,
    UserStatusHistory,
)
from core.civic_constants import SUPPORTED_STATES, validate_state_and_lga
from core.models import REPORT_FLAG_REASON_CHOICES, REPORT_FLAG_STATUS_DISMISSED, REPORT_FLAG_STATUS_RESOLVED, REPORT_PRIORITY_CHOICES, REPORT_STATUS_CHOICES

User = get_user_model()

MAX_PHOTO_SIZE = 5 * 1024 * 1024  # 5 MB
MAX_PHOTOS_PER_REPORT = 4
MAX_RESOLUTION_PHOTOS_PER_REPORT = 4
ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}


def validate_upload_image(value):
    """Validate an uploaded image by inspecting its actual content.

    Enforces the 5 MB size limit, verifies the file decodes cleanly with
    Pillow, restricts formats to JPEG/PNG/WebP, and guards against
    decompression bombs. Shared by resident report photos and authority
    resolution evidence uploads.
    """
    if value.size > MAX_PHOTO_SIZE:
        raise serializers.ValidationError("Image file too large (max 5 MB).")

    try:
        img = Image.open(value)
        img.verify()
    except Exception:
        raise serializers.ValidationError("Invalid or corrupted image file.")

    try:
        value.seek(0)
        img = Image.open(value)
        img.load()
    except Exception:
        raise serializers.ValidationError("Invalid or corrupted image file.")

    if img.format not in ALLOWED_IMAGE_FORMATS:
        raise serializers.ValidationError(
            f"Unsupported image format: {img.format}. Allowed: JPEG, PNG, WebP."
        )

    if hasattr(Image, "MAX_IMAGE_PIXELS") and Image.MAX_IMAGE_PIXELS is not None:
        if img.width * img.height > Image.MAX_IMAGE_PIXELS:
            raise serializers.ValidationError("Image dimensions too large.")

    return value


class RegistrationSerializer(serializers.Serializer):
    """Serializer for public resident registration.

    Always creates a resident account. Never accepts role or organization
    from the client. Collects name, state, and LGA validated against the
    canonical state/LGA list shared with the frontend civicConstants.
    Password validation is enforced via Django validators.
    """

    email = serializers.EmailField(required=True)
    password = serializers.CharField(required=True, write_only=True)
    password_confirm = serializers.CharField(required=True, write_only=True)
    name = serializers.CharField(required=True, max_length=150)
    state = serializers.CharField(required=True, max_length=100)
    lga = serializers.CharField(required=True, max_length=100)

    def validate_email(self, value):
        value = value.lower().strip()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError(
                "An account with this email already exists."
            )
        return value

    def validate_name(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError(
                "Enter your full name (at least 2 characters)."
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
        state = (attrs.get("state") or "").strip()
        lga = (attrs.get("lga") or "").strip()
        try:
            validate_state_and_lga(state, lga)
        except ValidationError as exc:
            raise serializers.ValidationError(exc.message_dict)
        attrs["state"] = state
        attrs["lga"] = lga
        return attrs

    def create(self, validated_data):
        return User.objects.create_user(
            email=validated_data["email"],
            password=validated_data["password"],
            name=validated_data["name"],
            state=validated_data["state"],
            lga=validated_data["lga"],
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


class PasswordResetRequestSerializer(serializers.Serializer):
    """Request a password-reset email. Existence is never revealed."""

    email = serializers.EmailField(required=True)


class PasswordResetConfirmSerializer(serializers.Serializer):
    """Confirm a password reset with a single-use token and new password."""

    token = serializers.CharField(required=True)
    password = serializers.CharField(required=True, write_only=True)
    password_confirm = serializers.CharField(required=True, write_only=True)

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


class ChangePasswordSerializer(serializers.Serializer):
    """Change the authenticated user's password after verifying the current one."""

    current_password = serializers.CharField(required=True, write_only=True)
    new_password = serializers.CharField(required=True, write_only=True)
    new_password_confirm = serializers.CharField(required=True, write_only=True)

    def validate(self, attrs):
        user = self.context.get("user")
        if not user or not user.check_password(attrs["current_password"]):
            raise serializers.ValidationError(
                {"current_password": "Current password is incorrect."}
            )
        if attrs["new_password"] != attrs["new_password_confirm"]:
            raise serializers.ValidationError(
                {"new_password_confirm": "Password confirmation does not match."}
            )
        if attrs["current_password"] == attrs["new_password"]:
            raise serializers.ValidationError(
                {"new_password": "New password must be different from the current password."}
            )
        try:
            validate_password(attrs["new_password"], user=user)
        except ValidationError as exc:
            raise serializers.ValidationError(
                {"new_password": list(exc.messages)}
            )
        return attrs


class CategorySerializer(serializers.ModelSerializer):
    """Serializer for Category model.

    Public read for listing; admin write for creation.
    """

    class Meta:
        model = Category
        fields = ("id", "name", "slug", "description", "sla_hours", "is_active", "lead_agency")
        read_only_fields = ("id",)


class CategoryUpdateSerializer(serializers.Serializer):
    """Serializer for PATCH /api/v1/categories/<id>/ (platform admin only).

    Permits editing name, description, sla_hours, lead_agency, and the
    active flag. Slug is immutable after creation so existing references
    remain stable.
    """

    name = serializers.CharField(max_length=100, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    sla_hours = serializers.IntegerField(required=False, min_value=1, max_value=720)
    lead_agency = serializers.CharField(
        max_length=255, required=False, allow_blank=True
    )
    is_active = serializers.BooleanField(required=False)

    def __init__(self, *args, **kwargs):
        self.category = kwargs.pop("category", None)
        super().__init__(*args, **kwargs)

    def validate_name(self, value):
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise serializers.ValidationError(
                "Category name must be at least 3 characters."
            )
        qs = Category.objects.filter(name__iexact=cleaned)
        if self.category is not None:
            qs = qs.exclude(pk=self.category.pk)
        if qs.exists():
            raise serializers.ValidationError(
                "A category with this name already exists."
            )
        return cleaned

    def validate_description(self, value):
        return value.strip()

    def validate_lead_agency(self, value):
        return value.strip()


class ReportTimelineEntrySerializer(serializers.ModelSerializer):
    """Public timeline entry for a report status transition.

    Exposes the transition, optional reason, timestamp, and a safe
    role-based actor label. Never exposes the acting user's identity.
    """

    actor_label = serializers.SerializerMethodField()

    class Meta:
        model = ReportStatusHistory
        fields = (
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
        return "System"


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
    category_sla_hours = serializers.IntegerField(
        source="category.sla_hours", read_only=True
    )
    assigned_agency_id = serializers.IntegerField(
        source="assigned_agency.id", read_only=True, allow_null=True
    )
    assigned_agency_name = serializers.CharField(
        source="assigned_agency.name", read_only=True, allow_null=True
    )
    supporters_count = serializers.SerializerMethodField()
    supported_by_me = serializers.SerializerMethodField()
    photos = serializers.SerializerMethodField()
    resolution_photos = serializers.SerializerMethodField()

    class Meta:
        model = Report
        fields = (
            "id",
            "reference",
            "title",
            "description",
            "category_name",
            "category_slug",
            "category_sla_hours",
            "status",
            "priority",
            "state",
            "lga",
            "location",
            "latitude",
            "longitude",
            "reporter_display",
            "assigned_agency_id",
            "assigned_agency_name",
            "is_hidden",
            "supporters_count",
            "supported_by_me",
            "photos",
            "resolution_photos",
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

    def get_resolution_photos(self, obj):
        photos = obj.resolution_photos.all()
        return ReportResolutionPhotoSerializer(
            photos, many=True, context=self.context
        ).data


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
    category_sla_hours = serializers.IntegerField(
        source="category.sla_hours", read_only=True
    )
    assigned_agency_id = serializers.IntegerField(
        source="assigned_agency.id", read_only=True, allow_null=True
    )
    assigned_agency_name = serializers.CharField(
        source="assigned_agency.name", read_only=True, allow_null=True
    )
    photos = serializers.SerializerMethodField()
    resolution_photos = serializers.SerializerMethodField()
    status_history = serializers.SerializerMethodField()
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
            "category_sla_hours",
            "status",
            "priority",
            "state",
            "lga",
            "location",
            "latitude",
            "longitude",
            "reporter_display",
            "assigned_agency_id",
            "assigned_agency_name",
            "is_hidden",
            "photos",
            "resolution_photos",
            "status_history",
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

    def get_resolution_photos(self, obj):
        photos = obj.resolution_photos.all()
        return ReportResolutionPhotoSerializer(
            photos, many=True, context=self.context
        ).data

    def get_status_history(self, obj):
        entries = obj.status_history.select_related("changed_by").order_by(
            "changed_at", "id"
        )
        return ReportTimelineEntrySerializer(entries, many=True).data


class ReportCoordinateValidationMixin:
    """Validate optional latitude/longitude pairs on report write endpoints.

    Coordinates are optional for legacy reports, but when present they must
    form a complete WGS84 pair within valid numeric bounds. Reports with
    missing coordinates are still listed and simply omitted from the map.
    """

    def validate_latitude(self, value):
        if value is not None and not (-90 <= float(value) <= 90):
            raise serializers.ValidationError(
                "Latitude must be between -90 and 90 degrees."
            )
        return value

    def validate_longitude(self, value):
        if value is not None and not (-180 <= float(value) <= 180):
            raise serializers.ValidationError(
                "Longitude must be between -180 and 180 degrees."
            )
        return value

    def validate_coordinates(self, attrs):
        if "latitude" not in attrs and "longitude" not in attrs:
            return attrs
        instance = getattr(self, "instance", None)
        if "latitude" in attrs:
            latitude = attrs["latitude"]
        elif instance is not None:
            latitude = instance.latitude
        else:
            latitude = None

        if "longitude" in attrs:
            longitude = attrs["longitude"]
        elif instance is not None:
            longitude = instance.longitude
        else:
            longitude = None

        if (latitude is None) != (longitude is None):
            raise serializers.ValidationError(
                {
                    "non_field_errors": [
                        "Provide both latitude and longitude, or leave both empty."
                    ]
                }
            )
        return attrs


class ReportMapMarkerSerializer(serializers.ModelSerializer):
    """Lightweight, privacy-safe report representation for the public map.

    Only fields needed to plot and summarize a marker are exposed. Reporter
    identity and contact information are never included.
    """

    category_name = serializers.CharField(source="category.name", read_only=True)
    category_slug = serializers.CharField(source="category.slug", read_only=True)
    supporters_count = serializers.SerializerMethodField()

    class Meta:
        model = Report
        fields = (
            "id",
            "reference",
            "title",
            "category_name",
            "category_slug",
            "status",
            "priority",
            "state",
            "lga",
            "location",
            "latitude",
            "longitude",
            "supporters_count",
            "created_at",
        )
        read_only_fields = fields

    def get_supporters_count(self, obj):
        return len(list(obj.supports.all()))


class ReportCreateSerializer(ReportCoordinateValidationMixin, serializers.ModelSerializer):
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

    def validate(self, attrs):
        return self.validate_coordinates(attrs)

    def create(self, validated_data):
        validated_data["reporter"] = self.context["request"].user
        validated_data["status"] = "Submitted"
        return super().create(validated_data)


class ReportEditSerializer(ReportCoordinateValidationMixin, serializers.ModelSerializer):
    """Serializer for editing a resident's own Submitted report.

    Only title, description, category, state, lga, location, latitude,
    and longitude are editable. Protected fields return 400 if present.
    """

    category = serializers.SlugRelatedField(
        slug_field="slug",
        queryset=Category.objects.all(),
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

    def validate_category(self, category):
        if (
            hasattr(self, "instance")
            and self.instance is not None
            and category.pk == self.instance.category_id
        ):
            return category
        if not category.is_active:
            raise serializers.ValidationError(
                "Please choose an active category."
            )
        return category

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
        return self.validate_coordinates(attrs)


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
        return validate_upload_image(value)

    def create(self, validated_data):
        from django.core.files.storage import default_storage

        report = self.context["report"]
        image_file = validated_data["image"]
        caption = validated_data.get("caption", "")

        instance = ReportPhoto(
            report=report,
            caption=caption,
        )
        # Generate the upload_to path explicitly so the stored file follows
        # report_photos/%Y/%m/%d/ and can be cleaned up if persistence fails.
        storage = default_storage
        filename = instance.image.field.generate_filename(
            instance, image_file.name
        ).replace("\\", "/")
        stored_name = storage.save(filename, image_file)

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


class ReportResolutionPhotoSerializer(serializers.ModelSerializer):
    """Read-only serializer for authority resolution evidence photos."""

    image_url = serializers.SerializerMethodField()

    class Meta:
        model = ReportResolutionPhoto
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


class ReportResolutionPhotoUploadSerializer(serializers.Serializer):
    """Serializer for authority resolution evidence uploads.

    Uses the same content-based validation as resident photos (5 MB limit,
    JPEG/PNG/WebP only, Pillow decode check).
    """

    image = serializers.ImageField()
    caption = serializers.CharField(max_length=255, required=False, allow_blank=True)

    def validate_image(self, value):
        return validate_upload_image(value)

    def validate_caption(self, value):
        return (value or "").strip()

    def create(self, validated_data):
        from django.core.files.storage import default_storage

        report = self.context["report"]
        image_file = validated_data["image"]
        caption = validated_data.get("caption", "")

        instance = ReportResolutionPhoto(
            report=report,
            caption=caption,
            uploaded_by=self.context.get("uploaded_by"),
        )
        # Generate the upload_to path explicitly so the stored file is
        # cleaned up if database persistence fails.
        filename = instance.image.field.generate_filename(
            instance, image_file.name
        ).replace("\\", "/")
        stored_name = default_storage.save(filename, image_file)
        instance.image = stored_name

        try:
            instance.save()
        except Exception:
            try:
                default_storage.delete(stored_name)
            except Exception:
                pass
            raise

        return instance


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
        from core.models import (
            Notification,
            ReportStatusHistory,
            create_notification,
        )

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

            actor_id = getattr(self.user, "id", None)
            if self.report.reporter_id and self.report.reporter_id != actor_id:
                reason_suffix = f" Reason: {reason}" if reason else ""
                create_notification(
                    recipient=self.report.reporter,
                    report=self.report,
                    kind=Notification.KIND_STATUS_CHANGE,
                    title=f"Report {self.report.reference}: {new_status}",
                    body=(
                        f'Your report "{self.report.title}" moved from '
                        f"{previous_status} to {new_status}.{reason_suffix}"
                    ),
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


class NotificationSerializer(serializers.ModelSerializer):
    """Read-only representation of a recipient's notification.

    The recipient is never included; endpoints already scope querysets to
    request.user. Report navigation fields are flattened for the client.
    """

    is_read = serializers.BooleanField(read_only=True)
    report_id = serializers.IntegerField(source="report.id", read_only=True)
    report_reference = serializers.CharField(
        source="report.reference", read_only=True
    )
    report_title = serializers.CharField(source="report.title", read_only=True)

    class Meta:
        model = Notification
        fields = (
            "id",
            "kind",
            "title",
            "body",
            "report_id",
            "report_reference",
            "report_title",
            "is_read",
            "created_at",
        )
        read_only_fields = fields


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

    Exposes only the report reference/title, reason, moderation state,
    decision metadata, and timestamps. Never exposes the flagger's
    identity, email, or account identifiers.
    """

    reference = serializers.CharField(source="report.reference", read_only=True)
    report_id = serializers.IntegerField(source="report.id", read_only=True)
    report_title = serializers.CharField(source="report.title", read_only=True)
    report_is_hidden = serializers.BooleanField(
        source="report.is_hidden", read_only=True
    )
    resolved_by_label = serializers.SerializerMethodField()

    class Meta:
        model = ReportFlag
        fields = (
            "id",
            "report_id",
            "reference",
            "report_title",
            "report_is_hidden",
            "reason",
            "status",
            "resolution_note",
            "resolved_at",
            "resolved_by_label",
            "created_at",
        )
        read_only_fields = fields

    def get_resolved_by_label(self, obj):
        if obj.resolved_by is None:
            return None
        if obj.resolved_by.role == "admin":
            return "Platform administrator"
        if obj.resolved_by.role == "authority":
            return "Authority staff"
        return "System"


class ReportFlagDecisionSerializer(serializers.Serializer):
    """Serializer for PATCH /api/v1/admin/reports/flags/<id>/."""

    status = serializers.ChoiceField(
        choices=[
            (REPORT_FLAG_STATUS_RESOLVED, "Resolved"),
            (REPORT_FLAG_STATUS_DISMISSED, "Dismissed"),
        ],
        required=True,
    )
    note = serializers.CharField(
        required=False, allow_blank=True, max_length=255
    )
    hide_report = serializers.BooleanField(required=False, default=False)

    def validate(self, attrs):
        if attrs.get("hide_report") and attrs.get("status") != REPORT_FLAG_STATUS_RESOLVED:
            raise serializers.ValidationError(
                {"hide_report": "Only resolved flags can hide the report."}
            )
        return attrs

    def validate_note(self, value):
        return value.strip()


class ReportVisibilitySerializer(serializers.Serializer):
    """Serializer for PATCH /api/v1/admin/reports/<id>/visibility/."""

    is_hidden = serializers.BooleanField(required=True)
    note = serializers.CharField(
        required=False, allow_blank=True, max_length=255
    )

    def validate_note(self, value):
        return value.strip()


class ReportModerationEventSerializer(serializers.ModelSerializer):
    """Audit-trail representation of a moderation decision."""

    report_id = serializers.IntegerField(source="report.id", read_only=True)
    report_reference = serializers.CharField(
        source="report.reference", read_only=True
    )
    report_title = serializers.CharField(source="report.title", read_only=True)
    flag_id = serializers.IntegerField(source="flag.id", read_only=True, allow_null=True)
    actor_label = serializers.SerializerMethodField()

    class Meta:
        model = ReportModerationEvent
        fields = (
            "id",
            "report_id",
            "report_reference",
            "report_title",
            "flag_id",
            "action",
            "note",
            "actor_label",
            "created_at",
        )
        read_only_fields = fields

    def get_actor_label(self, obj):
        if obj.actor is None:
            return "System"
        if obj.actor.role == "admin":
            return "Platform administrator"
        if obj.actor.role == "authority":
            return "Authority staff"
        return "System"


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
    the status cannot be changed back to pending. An optional review note
    is stored for the requester and admin audit history.
    """

    APPROVAL_STATUSES = ("pending", "approved", "rejected")

    approval_status = serializers.ChoiceField(choices=APPROVAL_STATUSES)
    note = serializers.CharField(
        required=False, allow_blank=True, max_length=500, default=""
    )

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


class OrganizationRequestStatusSerializer(serializers.ModelSerializer):
    """Safe representation of an organization onboarding request for its requester."""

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
            "reviewed_at",
            "review_note",
        )
        read_only_fields = fields


class AdminOrganizationSerializer(OrganizationSerializer):
    """Admin view of an organization including onboarding submitter/review metadata."""

    submitted_by_name = serializers.SerializerMethodField()
    submitted_by_email = serializers.SerializerMethodField()
    reviewed_by_name = serializers.SerializerMethodField()

    class Meta(OrganizationSerializer.Meta):
        fields = OrganizationSerializer.Meta.fields + (
            "submitted_by_name",
            "submitted_by_email",
            "reviewed_by_name",
            "reviewed_at",
            "review_note",
        )
        read_only_fields = fields

    def get_submitted_by_name(self, obj):
        return obj.submitted_by.name if obj.submitted_by else ""

    def get_submitted_by_email(self, obj):
        return obj.submitted_by.email if obj.submitted_by else ""

    def get_reviewed_by_name(self, obj):
        return obj.reviewed_by.name if obj.reviewed_by else ""


class PublicOrganizationSerializer(serializers.ModelSerializer):
    """Minimal safe organization data for public/claim selection lists."""

    class Meta:
        model = Organization
        fields = ("id", "name", "code", "state", "sectors", "headquarters")
        read_only_fields = fields


class OrganizationRequestCreateSerializer(serializers.Serializer):
    """Validate a new-organization onboarding request."""

    name = serializers.CharField(required=True, max_length=255)
    code = serializers.CharField(required=True, max_length=50)
    state = serializers.ChoiceField(choices=list(SUPPORTED_STATES.keys()))
    sectors = serializers.ListField(
        child=serializers.CharField(max_length=100),
        allow_empty=False,
        max_length=12,
    )
    contact_email = serializers.EmailField(required=True)
    contact_phone = serializers.CharField(required=True, max_length=30)
    headquarters = serializers.CharField(
        required=False, allow_blank=True, max_length=255, default=""
    )

    def validate_name(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError(
                "Organization name must be at least 2 characters."
            )
        return value

    def validate_code(self, value):
        import re

        value = (value or "").strip().upper()
        if not re.match(r"^[A-Z0-9][A-Z0-9_-]{1,49}$", value):
            raise serializers.ValidationError(
                "Code must be 2-50 characters using letters, numbers, hyphens, or underscores."
            )
        if Organization.objects.filter(code__iexact=value).exists():
            raise serializers.ValidationError(
                "An organization with this code already exists."
            )
        return value

    def validate_sectors(self, value):
        cleaned = []
        seen = set()
        for sector in value:
            item = (sector or "").strip()
            if not item:
                raise serializers.ValidationError("Sector names cannot be empty.")
            if item in seen:
                raise serializers.ValidationError(
                    "Duplicate sectors are not allowed."
                )
            seen.add(item)
            cleaned.append(item)
        return cleaned

    def validate_contact_phone(self, value):
        import re

        value = (value or "").strip()
        if not re.match(r"^[0-9+()\-\s]{7,30}$", value):
            raise serializers.ValidationError("Enter a valid contact phone number.")
        return value

    def validate_headquarters(self, value):
        return (value or "").strip()


class OrganizationClaimCreateSerializer(serializers.Serializer):
    """Validate a claim request for an approved organization."""

    organization = serializers.IntegerField(required=True)
    message = serializers.CharField(
        required=False, allow_blank=True, max_length=1000, default=""
    )

    def validate_message(self, value):
        return (value or "").strip()


class OrganizationClaimDecisionSerializer(serializers.Serializer):
    """Validate an admin decision on an organization claim request."""

    status = serializers.ChoiceField(
        choices=[
            OrganizationClaimRequest.STATUS_APPROVED,
            OrganizationClaimRequest.STATUS_REJECTED,
        ]
    )
    decision_note = serializers.CharField(
        required=False, allow_blank=True, max_length=500, default=""
    )


class OrganizationClaimSerializer(serializers.ModelSerializer):
    """Organization claim request representation (admin and own-request views)."""

    user_id = serializers.IntegerField(source="user.id", read_only=True)
    user_name = serializers.CharField(source="user.name", read_only=True)
    user_email = serializers.EmailField(source="user.email", read_only=True)
    user_role = serializers.CharField(source="user.role", read_only=True)
    organization_id = serializers.IntegerField(source="organization.id", read_only=True)
    organization_name = serializers.CharField(source="organization.name", read_only=True)
    organization_code = serializers.CharField(source="organization.code", read_only=True)
    organization_state = serializers.CharField(source="organization.state", read_only=True)
    organization_approval_status = serializers.CharField(
        source="organization.approval_status", read_only=True
    )
    reviewed_by_name = serializers.SerializerMethodField()

    class Meta:
        model = OrganizationClaimRequest
        fields = (
            "id",
            "user_id",
            "user_name",
            "user_email",
            "user_role",
            "organization_id",
            "organization_name",
            "organization_code",
            "organization_state",
            "organization_approval_status",
            "message",
            "status",
            "submitted_at",
            "reviewed_by_name",
            "reviewed_at",
            "decision_note",
        )
        read_only_fields = fields

    def get_reviewed_by_name(self, obj):
        return obj.reviewed_by.name if obj.reviewed_by else ""


class UserOrganizationHistorySerializer(serializers.ModelSerializer):
    """Read-only serializer for staff organization assignment audit history."""

    actor_label = serializers.SerializerMethodField()

    class Meta:
        model = UserOrganizationHistory
        fields = (
            "previous_organization_name",
            "new_organization_name",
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


class AdminUserOrganizationUpdateSerializer(serializers.Serializer):
    """Serializer for PATCH /api/v1/admin/users/<id>/organization/.

    Body must contain only ``organization`` (an approved organization ID or
    null to unassign). All other fields are rejected.
    """

    organization = serializers.IntegerField(required=True, allow_null=True)

    def validate(self, attrs):
        extra = set(self.initial_data.keys()) - {"organization"}
        if extra:
            raise serializers.ValidationError(
                {
                    "non_field_errors": [
                        "Unsupported field(s): " + ", ".join(sorted(extra)) + "."
                    ]
                }
            )
        return attrs


# ---------------------------------------------------------------------------
# Phase 9/10: Triage and AI review serializers
# ---------------------------------------------------------------------------


class TriageApplySerializer(serializers.Serializer):
    """Accept or override a triage priority suggestion."""

    decision = serializers.ChoiceField(
        choices=["accept", "override"], default="accept"
    )
    priority = serializers.ChoiceField(
        choices=[choice[0] for choice in REPORT_PRIORITY_CHOICES],
        required=False,
    )
    note = serializers.CharField(max_length=255, required=False, allow_blank=True)

    def validate(self, attrs):
        extra = set(self.initial_data.keys()) - {"decision", "priority", "note"}
        if extra:
            raise serializers.ValidationError(
                {
                    "non_field_errors": [
                        "Unsupported field(s): " + ", ".join(sorted(extra)) + "."
                    ]
                }
            )
        decision = attrs.get("decision", "accept")
        if decision == "override" and not attrs.get("priority"):
            raise serializers.ValidationError(
                {"priority": ["Priority is required when overriding."]}
            )
        return attrs


class AIReviewDecisionSerializer(serializers.Serializer):
    """Accept or reject an AI suggestion."""

    decision = serializers.ChoiceField(choices=["accept", "reject"])
    note = serializers.CharField(max_length=255, required=False, allow_blank=True)

    def validate(self, attrs):
        extra = set(self.initial_data.keys()) - {"decision", "note"}
        if extra:
            raise serializers.ValidationError(
                {
                    "non_field_errors": [
                        "Unsupported field(s): " + ", ".join(sorted(extra)) + "."
                    ]
                }
            )
        return attrs
