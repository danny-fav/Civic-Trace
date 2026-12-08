"""Permission classes for CivicTrace authentication endpoints.

Stage 4D: role-based permissions that do not rely on Django's is_staff flag.
Stage 4E.1: report-level permissions.
"""

from rest_framework.permissions import BasePermission


class IsPlatformAdmin(BasePermission):
    """Allows access only to platform administrators (role='admin').

    Uses the application role field rather than Django's is_staff flag,
    so platform admin status is determined by the User.role field.
    """

    message = "Platform administrator role required."

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == "admin"
        )


class IsResident(BasePermission):
    """Allows access only to residents (role='resident')."""

    message = "Resident role required."

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == "resident"
        )


class IsReportReporter(BasePermission):
    """Allows access only to the reporter of a specific report.

    Object-level permission: request.user must equal report.reporter.
    """

    message = "You must be the reporter of this report."

    def has_object_permission(self, request, view, obj):
        return bool(
            request.user
            and request.user.is_authenticated
            and obj.reporter == request.user
        )


class IsAuthority(BasePermission):
    """Allows access only to authority staff (role='authority').

    Requires an authenticated user with role 'authority'.
    Organization presence is checked separately at the view level.
    """

    message = "Authority staff role required."

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == "authority"
        )


class IsReportAssignedToUserOrganization(BasePermission):
    """Object-level permission: report must be assigned to the user's organization.

    Requires request.user.organization to be set and match
    obj.assigned_agency. Unassigned reports (assigned_agency=None) are
    always denied.
    """

    message = "Report is not assigned to your organization."

    def has_object_permission(self, request, view, obj):
        if not (request.user and request.user.is_authenticated):
            return False
        user_org = getattr(request.user, "organization", None)
        if user_org is None:
            return False
        return bool(obj.assigned_agency_id == user_org.id)
