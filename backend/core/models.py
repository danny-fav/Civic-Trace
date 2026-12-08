"""CivicTrace core models.

Custom email-based user model and Organization model for Stage 4C.
"""

from django.contrib.auth.models import AbstractUser, UserManager
from django.core.validators import EmailValidator
from django.db import models
from django.db.models.functions import Lower
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver


class UserManager(UserManager):
    """Custom manager for the email-based User model.

    Normalizes email to lowercase on creation and update.
    Public registration always creates a resident account.
    """

    def normalize_email(self, email):
        """Normalize email address by lowercasing the domain part."""
        email = super().normalize_email(email)
        return email.lower()

    def create_user(self, email, password=None, **extra_fields):
        """Create and save a regular User with the given email and password."""
        email = self.normalize_email(email)
        extra_fields["role"] = "resident"
        extra_fields["is_staff"] = False
        extra_fields["is_superuser"] = False
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        """Create and save a SuperUser with the given email and password."""
        email = self.normalize_email(email)

        # Validate caller-provided values before enforcing
        if extra_fields.get("is_staff") is not None and extra_fields.get("is_staff") is not True:
            raise ValueError("Superuser must have is_staff=True.")
        if extra_fields.get("is_superuser") is not None and extra_fields.get("is_superuser") is not True:
            raise ValueError("Superuser must have is_superuser=True.")
        if extra_fields.get("role") is not None and extra_fields.get("role") != "admin":
            raise ValueError("Superuser must have role='admin'.")

        extra_fields["role"] = "admin"
        extra_fields["is_staff"] = True
        extra_fields["is_superuser"] = True
        extra_fields["is_active"] = True

        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user


class User(AbstractUser):
    """Custom email-based user model.

    Uses email as the unique identifier (USERNAME_FIELD) instead of username.
    """

    username = None
    email = models.EmailField(unique=True, validators=[EmailValidator()])
    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []

    ROLE_RESIDENT = "resident"
    ROLE_AUTHORITY = "authority"
    ROLE_ADMIN = "admin"

    ROLE_CHOICES = [
        (ROLE_RESIDENT, "Resident"),
        (ROLE_AUTHORITY, "Authority Staff"),
        (ROLE_ADMIN, "Platform Admin"),
    ]

    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default=ROLE_RESIDENT)
    # Resident-editable profile fields (Stage 4F.7.6). Kept optional with an
    # empty-string default so existing accounts remain valid after migration.
    name = models.CharField(max_length=150, blank=True, default="")
    state = models.CharField(max_length=100, blank=True, default="")
    lga = models.CharField(max_length=100, blank=True, default="")
    organization = models.ForeignKey(
        "Organization",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="members",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = UserManager()

    class Meta:
        constraints = [
            models.UniqueConstraint(
                Lower("email"),
                name="unique_lower_email",
            ),
        ]

    def save(self, *args, **kwargs):
        """Normalize email to lowercase before saving."""
        if self.email:
            self.email = self.email.lower()
        super().save(*args, **kwargs)

    def __str__(self):
        return self.email


class Organization(models.Model):
    """Organization for authority staff assignment and scoping."""

    name = models.CharField(max_length=255)
    code = models.CharField(max_length=50, unique=True)
    state = models.CharField(max_length=100)
    sectors = models.JSONField(default=list, blank=True)
    approval_status = models.CharField(
        max_length=20,
        default="pending",
    )
    contact_email = models.EmailField(blank=True)
    contact_phone = models.CharField(max_length=30, blank=True)
    headquarters = models.CharField(max_length=255, blank=True)
    submitted_at = models.DateTimeField(auto_now_add=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class Category(models.Model):
    """Issue category for report classification and routing."""

    name = models.CharField(max_length=100, unique=True)
    slug = models.SlugField(max_length=100, unique=True, db_index=True)
    description = models.TextField(blank=True)
    sla_hours = models.PositiveIntegerField(default=48)
    is_active = models.BooleanField(default=True)
    lead_agency = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class ReportCounter(models.Model):
    """Yearly counter for generating CT-YYYY-NNNN report references.

    Internal use only; never exposed through API endpoints.
    """

    year = models.PositiveIntegerField(unique=True)
    last_number = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["year"]

    def __str__(self):
        return f"{self.year}:{self.last_number}"


REPORT_STATUS_SUBMITTED = "Submitted"
REPORT_STATUS_UNDER_REVIEW = "Under Review"
REPORT_STATUS_NEEDS_INFO = "Needs Information"
REPORT_STATUS_ACCEPTED = "Accepted"
REPORT_STATUS_IN_PROGRESS = "In Progress"
REPORT_STATUS_RESOLVED = "Resolved"
REPORT_STATUS_REJECTED = "Rejected"

REPORT_STATUS_CHOICES = [
    (REPORT_STATUS_SUBMITTED, "Submitted"),
    (REPORT_STATUS_UNDER_REVIEW, "Under Review"),
    (REPORT_STATUS_NEEDS_INFO, "Needs Information"),
    (REPORT_STATUS_ACCEPTED, "Accepted"),
    (REPORT_STATUS_IN_PROGRESS, "In Progress"),
    (REPORT_STATUS_RESOLVED, "Resolved"),
    (REPORT_STATUS_REJECTED, "Rejected"),
]

REPORT_PRIORITY_LOW = "Low"
REPORT_PRIORITY_NORMAL = "Normal"
REPORT_PRIORITY_HIGH = "High"
REPORT_PRIORITY_CRITICAL = "Critical"

REPORT_PRIORITY_CHOICES = [
    (REPORT_PRIORITY_LOW, "Low"),
    (REPORT_PRIORITY_NORMAL, "Normal"),
    (REPORT_PRIORITY_HIGH, "High"),
    (REPORT_PRIORITY_CRITICAL, "Critical"),
]


class Report(models.Model):
    """Civic issue report submitted by a resident."""

    reference = models.CharField(max_length=20, unique=True, db_index=True)
    title = models.CharField(max_length=200)
    description = models.TextField()
    category = models.ForeignKey(
        Category,
        on_delete=models.PROTECT,
        related_name="reports",
    )
    status = models.CharField(
        max_length=20,
        choices=REPORT_STATUS_CHOICES,
        default=REPORT_STATUS_SUBMITTED,
    )
    priority = models.CharField(
        max_length=10,
        choices=REPORT_PRIORITY_CHOICES,
        default=REPORT_PRIORITY_NORMAL,
    )
    state = models.CharField(max_length=100)
    lga = models.CharField(max_length=100)
    location = models.CharField(max_length=255)
    latitude = models.DecimalField(
        max_digits=9, decimal_places=6, null=True, blank=True
    )
    longitude = models.DecimalField(
        max_digits=9, decimal_places=6, null=True, blank=True
    )
    reporter = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        related_name="reports",
    )
    assigned_agency = models.ForeignKey(
        Organization,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_reports",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.reference


class ReportPhoto(models.Model):
    """Photo attached to a report by the reporting resident."""

    report = models.ForeignKey(
        Report,
        on_delete=models.CASCADE,
        related_name="photos",
    )
    image = models.ImageField(upload_to="report_photos/%Y/%m/%d/")
    caption = models.CharField(max_length=255, blank=True)
    uploaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-uploaded_at"]

    def __str__(self):
        return f"Photo for {self.report.reference}"


class ReportStatusHistory(models.Model):
    """Audit trail for every report status transition.

    One row per successful status change. Actor, previous status, and new
    status are derived from server-side state; clients never supply them.
    """

    report = models.ForeignKey(
        Report,
        on_delete=models.CASCADE,
        related_name="status_history",
    )
    previous_status = models.CharField(max_length=20, choices=REPORT_STATUS_CHOICES)
    new_status = models.CharField(max_length=20, choices=REPORT_STATUS_CHOICES)
    changed_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="status_changes",
    )
    changed_at = models.DateTimeField(auto_now_add=True)
    reason = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ["-changed_at"]

    def __str__(self):
        return f"{self.report.reference}: {self.previous_status} -> {self.new_status}"


class UserStatusHistory(models.Model):
    """Audit trail for user account status changes.

    One row per successful is_active transition. Actor, previous state,
    and new state are derived from server-side state; clients never supply
    them. changed_by is nullable to distinguish system-originated changes
    from administrator-attributed changes; a future admin endpoint will
    populate it with the authenticated administrator.
    """

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="status_history",
    )
    previous_is_active = models.BooleanField()
    new_is_active = models.BooleanField()
    changed_at = models.DateTimeField(auto_now_add=True)
    changed_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="user_status_changes",
        help_text="Administrator who initiated the change, if any.",
    )
    reason = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ["-changed_at"]
        indexes = [
            models.Index(fields=["user", "-changed_at"]),
            models.Index(fields=["changed_at"]),
        ]

    def __str__(self):
        return f"{self.user.email}: {self.previous_is_active} -> {self.new_is_active}"


class UserRoleHistory(models.Model):
    """Audit trail for user account role changes.

    One row per successful role transition. Actor, previous role,
    and new role are derived from server-side state; clients never
    supply them. changed_by is nullable to distinguish system-originated
    changes from administrator-attributed changes.
    """

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="role_history",
    )
    previous_role = models.CharField(max_length=20, choices=User.ROLE_CHOICES)
    new_role = models.CharField(max_length=20, choices=User.ROLE_CHOICES)
    changed_at = models.DateTimeField(auto_now_add=True)
    changed_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="user_role_changes",
        help_text="Administrator who initiated the change, if any.",
    )
    reason = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ["-changed_at"]
        indexes = [
            models.Index(fields=["user", "-changed_at"]),
            models.Index(fields=["changed_at"]),
        ]

    def __str__(self):
        return f"{self.user.email}: {self.previous_role} -> {self.new_role}"


class ReportComment(models.Model):
    """Comment on a report by an authenticated user.

    The real author is stored server-side only and never exposed through
    public serializers; the public author label is always "Resident".
    Append-only: no replies, editing, or deletion in this stage.
    """

    report = models.ForeignKey(
        Report,
        on_delete=models.CASCADE,
        related_name="comments",
    )
    author = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="comments",
    )
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Comment on {self.report.reference}"


class ReportSupport(models.Model):
    """A single user's support for a report.

    One support record per (report, user), enforced by a database unique
    constraint. Counts are derived with .count() rather than manual
    counter increments to stay reliable under concurrency.
    """

    report = models.ForeignKey(
        Report,
        on_delete=models.CASCADE,
        related_name="supports",
    )
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="supports",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["report", "user"],
                name="unique_report_support",
            ),
        ]

    def __str__(self):
        return f"Support by user {self.user_id} for {self.report.reference}"


REPORT_FLAG_INAPPROPRIATE = "inappropriate"
REPORT_FLAG_SPAM = "spam"
REPORT_FLAG_MISLEADING = "misleading"
REPORT_FLAG_ABUSIVE = "abusive"
REPORT_FLAG_DUPLICATE = "duplicate"

REPORT_FLAG_REASON_CHOICES = [
    (REPORT_FLAG_INAPPROPRIATE, "Inappropriate"),
    (REPORT_FLAG_SPAM, "Spam"),
    (REPORT_FLAG_MISLEADING, "Misleading"),
    (REPORT_FLAG_ABUSIVE, "Abusive"),
    (REPORT_FLAG_DUPLICATE, "Duplicate"),
]


class ReportFlag(models.Model):
    """A single user's flag of a report for moderation.

    One flag record per (report, user), enforced by a database unique
    constraint, so repeated submissions by the same user are idempotent.
    Flag records and moderation state are never exposed through public or
    authority report serializers.
    """

    report = models.ForeignKey(
        Report,
        on_delete=models.CASCADE,
        related_name="flags",
    )
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="flags",
    )
    reason = models.CharField(max_length=20, choices=REPORT_FLAG_REASON_CHOICES)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["report", "user"],
                name="unique_report_flag",
            ),
        ]

    def __str__(self):
        return f"Flag ({self.reason}) on {self.report.reference}"


@receiver(pre_save, sender=User)
def _capture_previous_is_active(sender, instance, **kwargs):
    """Capture the previous is_active value before a User is saved."""
    if instance.pk:
        try:
            previous = User.objects.get(pk=instance.pk)
            instance._previous_is_active = previous.is_active
        except User.DoesNotExist:
            instance._previous_is_active = None


@receiver(post_save, sender=User)
def _blacklist_tokens_on_deactivation(sender, instance, **kwargs):
    """Invalidate all outstanding refresh tokens when a user is deactivated.

    When is_active transitions from True to False, blacklist every
    OutstandingToken for that user so previously issued refresh tokens
    can no longer be used. Access tokens for inactive users are rejected
    by SimpleJWT's JWTAuthentication (CHECK_USER_IS_ACTIVE).
    """
    was_active = getattr(instance, "_previous_is_active", True)
    if was_active is True and instance.is_active is False:
        from rest_framework_simplejwt.token_blacklist.models import (
            BlacklistedToken,
            OutstandingToken,
        )

        tokens = OutstandingToken.objects.filter(user=instance)
        for outstanding_token in tokens:
            BlacklistedToken.objects.get_or_create(token=outstanding_token)


def _create_user_status_history(
    user, previous_is_active, new_is_active, changed_by=None, reason=None
):
    """Create a UserStatusHistory record for an is_active transition.

    Called by deactivate_user() and reactivate_user(). Does not create
    a record when is_active did not change (callers guard against that).
    """
    UserStatusHistory.objects.create(
        user=user,
        previous_is_active=previous_is_active,
        new_is_active=new_is_active,
        changed_by=changed_by,
        reason=reason or "",
    )


def deactivate_user(user, changed_by=None, reason=None):
    """Deactivate a user account atomically.

    Revokes all outstanding refresh tokens and records the transition
    in UserStatusHistory. If token revocation fails, the entire
    operation rolls back and the account remains active.

    Does not enforce last-admin or self-deactivation protection; those
    belong to the API endpoint stage.
    """
    from django.db import transaction

    if not user.is_active:
        return user

    with transaction.atomic():
        user.is_active = False
        user.save(update_fields=["is_active", "updated_at"])
        # The post_save signal blacklists tokens; failure here rolls back.
        _create_user_status_history(
            user=user,
            previous_is_active=True,
            new_is_active=False,
            changed_by=changed_by,
            reason=reason,
        )
    return user


def reactivate_user(user, changed_by=None, reason=None):
    """Reactivate a user account atomically.

    Records the transition in UserStatusHistory. Does not restore
    previously blacklisted refresh tokens; they remain invalid.
    """
    from django.db import transaction

    if user.is_active:
        return user

    with transaction.atomic():
        user.is_active = True
        user.save(update_fields=["is_active", "updated_at"])
        _create_user_status_history(
            user=user,
            previous_is_active=False,
            new_is_active=True,
            changed_by=changed_by,
            reason=reason,
        )
    return user


def _create_user_role_history(
    user, previous_role, new_role, changed_by=None, reason=""
):
    """Create a UserRoleHistory record for a role transition.

    Called by change_user_role(). Does not create a record when the
    role did not change (callers guard against that).
    """
    UserRoleHistory.objects.create(
        user=user,
        previous_role=previous_role,
        new_role=new_role,
        changed_by=changed_by,
        reason=reason,
    )


def change_user_role(user, new_role, changed_by=None, reason=""):
    """Change a user's role atomically with audit and protection.

    Validates the role choice, enforces self-role-change and
    last-active-admin protection, records the transition in
    UserRoleHistory, and preserves all other user fields.

    Does not modify is_active, is_staff, or is_superuser. Does not
    invalidate tokens. Existing access/refresh tokens remain valid as
    authentication credentials; authorization checks read the current
    database role on each request.

    Raises ValueError on validation or protection failures so callers
    (API views or Django Admin) can map failures to HTTP responses.
    """
    from django.db import transaction

    # Validate role choice.
    valid_roles = {r[0] for r in User.ROLE_CHOICES}
    if new_role not in valid_roles:
        raise ValueError(f"Invalid role: {new_role!r}.")

    with transaction.atomic():
        # Re-fetch and lock the target user within the transaction.
        target = User.objects.select_for_update().get(pk=user.pk)

        # No-op: same role, no history.
        if target.role == new_role:
            return target

        # Last-active-admin protection: only when removing admin role.
        # Checked before self-role-change so system integrity
        # (no zero active admins) takes precedence over individual
        # self-protection when both apply.
        if target.role == User.ROLE_ADMIN and new_role != User.ROLE_ADMIN:
            active_admins = list(
                User.objects.filter(
                    role=User.ROLE_ADMIN, is_active=True
                )
                .select_for_update()
                .order_by("pk")
            )
            if len(active_admins) == 1 and active_admins[0].id == target.id:
                raise ValueError(
                    "Cannot change the role of the last active platform "
                    "administrator. At least one administrator must remain active."
                )

        # Self-role-change protection.
        if changed_by is not None and target.id == changed_by.id:
            raise ValueError("You cannot change your own role.")

        previous_role = target.role
        target.role = new_role
        target.save(update_fields=["role", "updated_at"])

        _create_user_role_history(
            user=target,
            previous_role=previous_role,
            new_role=new_role,
            changed_by=changed_by,
            reason=reason,
        )
    return target
