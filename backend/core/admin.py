"""Django admin configuration for custom User model."""

from django.contrib import admin, messages
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.db import transaction

from .models import (
    Category,
    Organization,
    OrganizationClaimRequest,
    PasswordResetToken,
    User,
    UserOrganizationHistory,
    UserRoleHistory,
    UserStatusHistory,
)


def deactivate_selected_users(modeladmin, request, queryset):
    """Bulk-deactivate users via per-instance save() to trigger token invalidation.

    Uses deactivate_user() so each deactivation is atomic: the account
    status change, refresh-token blacklisting, and audit record all
    commit or roll back together. QuerySet.update() is never used because
    it bypasses the post_save signal and would leave refresh tokens valid.
    """
    from core.models import deactivate_user

    deactivated = 0
    for user in queryset:
        if user.is_active:
            deactivate_user(user, changed_by=request.user)
            deactivated += 1
    modeladmin.message_user(
        request,
        f"{deactivated} user(s) deactivated. Outstanding refresh tokens blacklisted.",
        level=messages.SUCCESS,
    )


deactivate_selected_users.short_description = (
    "Deactivate selected users (blacklists refresh tokens)"
)


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    """Admin configuration for the email-based User model."""

    model = User
    list_display = ("email", "role", "organization", "is_active", "is_staff", "is_superuser")
    list_filter = ("role", "is_active", "is_staff", "is_superuser")
    search_fields = ("email",)
    ordering = ("email",)
    actions = [deactivate_selected_users]

    def save_model(self, request, obj, form, change):
        """Route role and account-status changes through centralized services.

        Role changes go through change_user_role() which enforces self-role
        and last-active-admin protection with audit history. Account-status
        changes go through deactivate_user()/reactivate_user(). Other field
        changes proceed through the default ModelAdmin.save_model().

        Combined role and account-status changes are rejected with a clear
        error to avoid silent partial processing. Failed role changes cannot
        leave partial changes because they run inside transaction.atomic().
        """
        from core.models import change_user_role, deactivate_user, reactivate_user

        if not change:
            super().save_model(request, obj, form, change)
            return

        role_changed = "role" in form.changed_data
        is_active_changed = "is_active" in form.changed_data

        if role_changed and is_active_changed:
            from django.core.exceptions import ValidationError

            raise ValidationError(
                "Cannot change role and account status simultaneously. "
                "Please make these changes separately."
            )

        if role_changed:
            new_role = obj.role
            try:
                with transaction.atomic():
                    # change_user_role re-fetches from DB, so obj.role being
                    # already updated by the form does not affect validation.
                    change_user_role(
                        obj,
                        new_role=new_role,
                        changed_by=request.user,
                        reason="",
                    )
                    # Persist any other changed fields within the same transaction.
                    other_changed = [
                        f for f in form.changed_data
                        if f not in ("role", "is_active")
                    ]
                    if other_changed:
                        obj.save(update_fields=other_changed)
            except ValueError as exc:
                from django.core.exceptions import ValidationError

                raise ValidationError(str(exc))
        elif is_active_changed:
            previous_is_active = form.initial.get("is_active", obj.is_active)
            new_is_active = obj.is_active
            with transaction.atomic():
                if previous_is_active and not new_is_active:
                    # The form already flipped obj.is_active to False; restore
                    # so deactivate_user() does not bail on its early-return guard.
                    obj.is_active = previous_is_active
                    deactivate_user(obj, changed_by=request.user)
                elif not previous_is_active and new_is_active:
                    obj.is_active = previous_is_active
                    reactivate_user(obj, changed_by=request.user)
                # Persist any other changed fields within the same transaction.
                other_changed = [f for f in form.changed_data if f != "is_active"]
                if other_changed:
                    obj.save(update_fields=other_changed)
        else:
            super().save_model(request, obj, form, change)

    fieldsets = (
        (None, {"fields": ("email", "password")}),
        ("Role & Organization", {"fields": ("role", "organization")}),
        (
            "Permissions",
            {
                "fields": (
                    "is_active",
                    "is_staff",
                    "is_superuser",
                    "groups",
                    "user_permissions",
                ),
            },
        ),
        ("Important dates", {"fields": ("last_login", "date_joined")}),
    )

    add_fieldsets = (
        (
            None,
            {
                "classes": ("wide",),
                "fields": ("email", "role", "password1", "password2"),
            },
        ),
    )


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    """Admin configuration for issue categories."""

    list_display = (
        "name",
        "slug",
        "lead_agency",
        "sla_hours",
        "is_active",
        "updated_at",
    )
    list_filter = ("is_active",)
    search_fields = ("name", "slug", "lead_agency")
    ordering = ("name",)
    prepopulated_fields = {"slug": ("name",)}
    readonly_fields = ("created_at", "updated_at")


@admin.register(Organization)
class OrganizationAdmin(admin.ModelAdmin):
    """Admin configuration for Organization model."""

    list_display = ("name", "code", "state", "approval_status", "created_at")
    list_filter = ("approval_status", "state")
    search_fields = ("name", "code")
    ordering = ("name",)


@admin.register(UserStatusHistory)
class UserStatusHistoryAdmin(admin.ModelAdmin):
    """Read-only admin configuration for user account status audit history.

    Historical entries must not be created, edited, or deleted through
    the Django Admin. They are created exclusively by the deactivate_user()
    and reactivate_user() service functions.
    """

    list_display = ("user", "previous_is_active", "new_is_active", "changed_at", "changed_by")
    list_filter = ("new_is_active", "changed_at")
    search_fields = ("user__email",)
    ordering = ("-changed_at",)
    readonly_fields = (
        "user",
        "previous_is_active",
        "new_is_active",
        "changed_at",
        "changed_by",
        "reason",
    )

    def has_add_permission(self, request, obj=None):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(UserRoleHistory)
class UserRoleHistoryAdmin(admin.ModelAdmin):
    """Read-only admin configuration for user role change audit history.

    Historical entries must not be created, edited, or deleted through
    the Django Admin. They are created exclusively by change_user_role().
    """

    list_display = ("user", "previous_role", "new_role", "changed_at", "changed_by")
    list_filter = ("new_role", "changed_at")
    search_fields = ("user__email",)
    ordering = ("-changed_at",)
    readonly_fields = (
        "user",
        "previous_role",
        "new_role",
        "changed_at",
        "changed_by",
        "reason",
    )

    def has_add_permission(self, request, obj=None):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
