"""Tests for CivicTrace core API views."""

import json
import os
import shutil
import tempfile
from datetime import timedelta
from importlib import reload
from unittest import mock
from urllib.parse import urlparse

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.files.storage import default_storage
from django.db import IntegrityError, OperationalError
from django.test import TestCase, override_settings
from django.urls import Resolver404, clear_url_caches, resolve, reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from core.models import (
    Category,
    Notification,
    Organization,
    OrganizationClaimRequest,
    PasswordResetToken,
    Report,
    ReportAISuggestion,
    ReportCluster,
    ReportComment,
    ReportCounter,
    ReportFlag,
    ReportModerationEvent,
    ReportPhoto,
    ReportResolutionPhoto,
    ReportStatusHistory,
    ReportSupport,
    ReportTriage,
    ReportTriageDecision,
    User,
    UserOrganizationHistory,
    UserRoleHistory,
    UserStatusHistory,
)
from core.serializers import (
    ReportPhotoUploadSerializer,
    ReportStatusUpdateSerializer,
    StatusUpdateConflictError,
)
from rest_framework_simplejwt.token_blacklist.models import (
    BlacklistedToken,
    OutstandingToken,
)
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken


class HealthEndpointTests(TestCase):
    """Tests for the GET /api/v1/health/ endpoint."""

    def setUp(self):
        self.client = APIClient()
        self.url = reverse("health")

    def test_health_endpoint_returns_200(self):
        """The health endpoint returns HTTP 200 OK."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_health_endpoint_returns_expected_json(self):
        """The health endpoint returns the expected JSON payload."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["status"], "ok")
        self.assertEqual(data["service"], "civictrace-backend")

    def test_health_endpoint_accessible_without_authentication(self):
        """The health endpoint is accessible without authentication."""
        self.client.credentials()  # ensure no auth headers
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)


class CsrfTokenEndpointTests(TestCase):
    """Tests for the GET /api/v1/auth/csrf-token/ endpoint."""

    def setUp(self):
        self.client = APIClient()
        self.url = reverse("csrf_token")

    def test_csrf_token_endpoint_returns_200(self):
        """The CSRF token endpoint returns HTTP 200 OK."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_csrf_token_endpoint_returns_json_with_csrf_token(self):
        """The CSRF token endpoint returns JSON with a non-empty csrfToken."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertIn("csrfToken", data)
        self.assertIsInstance(data["csrfToken"], str)
        self.assertTrue(len(data["csrfToken"]) > 0)

    def test_csrf_token_endpoint_issues_csrf_cookie(self):
        """The CSRF token endpoint issues a CSRF cookie."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("csrftoken", response.cookies)

    def test_csrf_token_endpoint_accessible_without_authentication(self):
        """The CSRF token endpoint works without authentication."""
        self.client.credentials()
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_csrf_token_endpoint_issues_no_auth_tokens(self):
        """The CSRF token endpoint does not issue access or refresh tokens."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertNotIn("access", data)
        self.assertNotIn("refresh", data)


class SuperuserEnforcementTests(TestCase):
    """Tests for create_superuser role enforcement."""

    def setUp(self):
        self.User = get_user_model()

    def test_create_superuser_enforces_admin_role(self):
        """create_superuser always results in role='admin' when no conflicting role is passed."""
        user = self.User.objects.create_superuser(
            email="admin@example.com",
            password="SuperSecret123!",
        )
        self.assertEqual(user.role, "admin")
        self.assertTrue(user.is_staff)
        self.assertTrue(user.is_superuser)
        self.assertTrue(user.is_active)

    def test_create_superuser_rejects_conflicting_role(self):
        """create_superuser raises ValueError if caller passes a conflicting role."""
        with self.assertRaises(ValueError) as ctx:
            self.User.objects.create_superuser(
                email="admin2@example.com",
                password="SuperSecret123!",
                role="resident",  # Conflicting role — must be rejected
            )
        self.assertIn("role='admin'", str(ctx.exception))

    def test_create_superuser_rejects_conflicting_is_staff(self):
        """create_superuser raises ValueError if is_staff is not True."""
        with self.assertRaises(ValueError) as ctx:
            self.User.objects.create_superuser(
                email="admin2@example.com",
                password="SuperSecret123!",
                is_staff=False,
            )
        self.assertIn("is_staff=True", str(ctx.exception))

    def test_create_superuser_rejects_conflicting_is_superuser(self):
        """create_superuser raises ValueError if is_superuser is not True."""
        with self.assertRaises(ValueError) as ctx:
            self.User.objects.create_superuser(
                email="admin3@example.com",
                password="SuperSecret123!",
                is_superuser=False,
            )
        self.assertIn("is_superuser=True", str(ctx.exception))

    def test_create_user_forces_resident_role(self):
        """create_user always forces role='resident', even if caller passes admin."""
        user = self.User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
            role="admin",  # Conflicting role — should be overridden to 'resident'
        )
        self.assertEqual(user.role, "resident")
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)


class RegistrationTests(TestCase):
    """Tests for POST /api/v1/auth/register/."""

    def setUp(self):
        self.client = APIClient()
        self.url = reverse("register")
        self.valid_payload = {
            "email": "newuser@example.com",
            "password": "SecurePass123!",
            "password_confirm": "SecurePass123!",
            "name": "Amina Bello",
            "state": "Lagos State",
            "lga": "Ikeja",
        }
        cache.clear()

    def test_registration_creates_resident(self):
        """Valid registration creates a user with role=resident."""
        response = self.client.post(
            self.url,
            data=self.valid_payload,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        user = User.objects.get(email="newuser@example.com")
        self.assertEqual(user.role, "resident")
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)
        self.assertTrue(user.is_active)

    def test_registration_no_tokens_in_response(self):
        """Registration response does not contain access or refresh tokens."""
        response = self.client.post(
            self.url,
            data=self.valid_payload,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertNotIn("access", response.json())
        self.assertNotIn("refresh", response.json())

    def test_registration_duplicate_email(self):
        """Duplicate email registration is rejected."""
        User.objects.create_user(
            email="dup@example.com",
            password="SecurePass123!",
        )
        payload = dict(self.valid_payload, email="dup@example.com")
        response = self.client.post(
            self.url,
            data=payload,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_registration_password_too_short(self):
        """Password below minimum length is rejected."""
        payload = dict(
            self.valid_payload,
            password="short",
            password_confirm="short",
        )
        response = self.client.post(
            self.url,
            data=payload,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_registration_password_mismatch(self):
        """Password confirmation mismatch is rejected."""
        payload = dict(
            self.valid_payload,
            password_confirm="DifferentPass123!",
        )
        response = self.client.post(
            self.url,
            data=payload,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_registration_ignores_client_role(self):
        """Client-supplied role is ignored; account is always resident."""
        payload = dict(self.valid_payload, role="admin")
        response = self.client.post(
            self.url,
            data=payload,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        user = User.objects.get(email="newuser@example.com")
        self.assertEqual(user.role, "resident")

    def test_registration_ignores_client_organization(self):
        """Client-supplied organization is ignored for public registration."""
        org = Organization.objects.create(
            name="Test Org",
            code="TEST",
            state="Lagos",
        )
        payload = dict(self.valid_payload, organization=org.id)
        response = self.client.post(
            self.url,
            data=payload,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        user = User.objects.get(email="newuser@example.com")
        self.assertIsNone(user.organization)


class LoginTests(TestCase):
    """Tests for POST /api/v1/auth/login/."""

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.url = reverse("login")
        self.csrf_url = reverse("csrf_token")
        self.user = User.objects.create_user(
            email="user@example.com",
            password="SecurePass123!",
        )
        self.valid_payload = {
            "email": "user@example.com",
            "password": "SecurePass123!",
        }
        cache.clear()

    def _get_csrf_token(self):
        response = self.client.get(self.csrf_url)
        return response.cookies["csrftoken"].value

    def _post_login(self, payload=None, csrf_token=None):
        if payload is None:
            payload = self.valid_payload
        headers = {}
        if csrf_token is not None:
            headers["HTTP_X_CSRFTOKEN"] = csrf_token
        return self.client.post(
            self.url,
            data=payload,
            format="json",
            **headers,
        )

    def test_login_success_issues_access_token(self):
        """Valid credentials return access token in body."""
        csrf_token = self._get_csrf_token()
        response = self._post_login(csrf_token=csrf_token)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertIn("access", data)
        self.assertTrue(len(data["access"]) > 0)

    def test_login_success_sets_refresh_cookie(self):
        """Successful login sets HttpOnly refresh cookie."""
        csrf_token = self._get_csrf_token()
        response = self._post_login(csrf_token=csrf_token)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("refresh_token", response.cookies)
        cookie = response.cookies["refresh_token"]
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["samesite"], "Lax")

    def test_login_no_refresh_in_body(self):
        """Refresh token is never in the response body."""
        csrf_token = self._get_csrf_token()
        response = self._post_login(csrf_token=csrf_token)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertNotIn("refresh", response.json())

    def test_login_wrong_password_generic_failure(self):
        """Wrong password returns generic failure, same as unknown email."""
        csrf_token = self._get_csrf_token()
        payload = dict(self.valid_payload, password="WrongPass123!")
        response = self._post_login(payload=payload, csrf_token=csrf_token)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.json()["detail"], "Invalid email or password.")

    def test_login_unknown_email_generic_failure(self):
        """Unknown email returns same generic failure as wrong password."""
        csrf_token = self._get_csrf_token()
        payload = dict(self.valid_payload, email="nonexistent@example.com")
        response = self._post_login(payload=payload, csrf_token=csrf_token)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.json()["detail"], "Invalid email or password.")

    def test_login_inactive_user_rejected(self):
        """Inactive user cannot log in."""
        self.user.is_active = False
        self.user.save()
        csrf_token = self._get_csrf_token()
        response = self._post_login(csrf_token=csrf_token)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.json()["detail"], "Invalid email or password.")

    def test_login_without_csrf_rejected(self):
        """Login without CSRF token is rejected (403)."""
        response = self._post_login(csrf_token=None)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)


class RefreshTokenTests(TestCase):
    """Tests for POST /api/v1/auth/refresh/."""

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.url = reverse("refresh_token")
        self.csrf_url = reverse("csrf_token")
        self.login_url = reverse("login")
        self.user = User.objects.create_user(
            email="user@example.com",
            password="SecurePass123!",
        )
        cache.clear()

    def _get_csrf_token(self):
        response = self.client.get(self.csrf_url)
        return response.cookies["csrftoken"].value

    def _login_and_get_refresh(self):
        """Log in and return the refresh token from the cookie."""
        csrf_token = self._get_csrf_token()
        self.client.post(
            self.login_url,
            data={
                "email": "user@example.com",
                "password": "SecurePass123!",
            },
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        return self.client.cookies["refresh_token"].value

    def test_refresh_success_issues_new_access_token(self):
        """Valid refresh cookie returns a new access token."""
        refresh_token = self._login_and_get_refresh()
        csrf_token = self._get_csrf_token()
        response = self.client.post(
            self.url,
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("access", response.json())
        self.assertIn("refresh_token", response.cookies)

    def test_refresh_rotation_blacklists_old_token(self):
        """Rotating a refresh token blacklists the old one."""
        refresh_token = self._login_and_get_refresh()
        old_rt = RefreshToken(refresh_token)
        old_jti = old_rt.payload["jti"]

        csrf_token = self._get_csrf_token()
        # Rotate: old token should be blacklisted, new one issued
        self.client.post(
            self.url,
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertIn("refresh_token", self.client.cookies)

        # The old refresh token's JTI should be blacklisted
        self.assertTrue(
            BlacklistedToken.objects.filter(token__jti=old_jti).exists()
        )

    def test_refresh_no_cookie_rejected(self):
        """Missing refresh cookie returns 401."""
        csrf_token = self._get_csrf_token()
        response = self.client.post(
            self.url,
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_refresh_inactive_user_rejected(self):
        """Inactive user cannot refresh tokens."""
        # Log in while active to get a refresh token
        refresh_token = self._login_and_get_refresh()

        # Deactivate the user after login
        self.user.is_active = False
        self.user.save()

        # Try to refresh with the existing token - should fail
        csrf_token = self._get_csrf_token()
        response = self.client.post(
            self.url,
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_refresh_blacklist_failure_no_replacement_issued(self):
        """Failed blacklist prevents replacement token issuance (500)."""
        from unittest.mock import patch

        # Log in to get a refresh token
        refresh_token = self._login_and_get_refresh()
        csrf_token = self._get_csrf_token()

        # Simulate blacklist failure
        with patch.object(RefreshToken, "blacklist", side_effect=Exception("db error")):
            response = self.client.post(
                self.url,
                format="json",
                HTTP_X_CSRFTOKEN=csrf_token,
            )
            self.assertEqual(response.status_code, status.HTTP_500_INTERNAL_SERVER_ERROR)
            self.assertEqual(response.json()["detail"], "Token rotation failed.")
            # No replacement refresh cookie should be issued
            self.assertNotIn("refresh_token", response.cookies)


class LogoutTests(TestCase):
    """Tests for POST /api/v1/auth/logout/."""

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.url = reverse("logout")
        self.csrf_url = reverse("csrf_token")
        self.login_url = reverse("login")
        self.user = User.objects.create_user(
            email="user@example.com",
            password="SecurePass123!",
        )
        cache.clear()

    def _get_csrf_token(self):
        response = self.client.get(self.csrf_url)
        return response.cookies["csrftoken"].value

    def _login(self):
        csrf_token = self._get_csrf_token()
        self.client.post(
            self.login_url,
            data={
                "email": "user@example.com",
                "password": "SecurePass123!",
            },
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        return self.client.cookies["refresh_token"].value

    def test_logout_success_clears_cookie(self):
        """Authenticated logout clears the refresh cookie."""
        self._login()
        csrf_token = self._get_csrf_token()
        self.client.force_authenticate(user=self.user)
        response = self.client.post(
            self.url,
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        # Cookie should be deleted (max-age=0)
        self.assertIn("refresh_token", response.cookies)
        self.assertEqual(response.cookies["refresh_token"].value, "")

    def test_logout_unauthenticated_rejected(self):
        """Unauthenticated logout is rejected."""
        csrf_token = self._get_csrf_token()
        response = self.client.post(
            self.url,
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_logout_without_csrf_rejected(self):
        """Logout without CSRF token is rejected (403)."""
        self.client.force_authenticate(user=self.user)
        response = self.client.post(self.url, format="json")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)


class MeTests(TestCase):
    """Tests for GET /api/v1/auth/me/."""

    def setUp(self):
        self.client = APIClient()
        self.url = reverse("me")
        self.user = User.objects.create_user(
            email="user@example.com",
            password="SecurePass123!",
        )

    def test_me_success(self):
        """Authenticated request returns user profile."""
        self.client.force_authenticate(user=self.user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["email"], "user@example.com")
        self.assertEqual(data["role"], "resident")

    def test_me_unauthenticated_rejected(self):
        """Unauthenticated request is rejected."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_me_no_sensitive_fields(self):
        """Response does not contain password or tokens."""
        self.client.force_authenticate(user=self.user)
        response = self.client.get(self.url)
        data = response.json()
        self.assertNotIn("password", data)
        self.assertNotIn("access", data)
        self.assertNotIn("refresh", data)


class MeProfileUpdateTests(TestCase):
    """Tests for PATCH /api/v1/auth/me/."""

    def setUp(self):
        self.client = APIClient()
        self.url = reverse("me")
        self.resident = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.authority = User.objects.create_user(
            email="authority@example.com",
            password="SecurePass123!",
        )
        self.authority.role = "authority"
        self.authority.save()
        self.admin = User.objects.create_user(
            email="admin@example.com",
            password="SecurePass123!",
        )
        self.admin.role = "admin"
        self.admin.save()

    def test_resident_updates_name_state_lga(self):
        """Authenticated resident can update name, state, and lga."""
        self.client.force_authenticate(user=self.resident)
        response = self.client.patch(
            self.url,
            data={"name": "Amina Bello", "state": "Lagos State", "lga": "Lagos Mainland"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["name"], "Amina Bello")
        self.assertEqual(data["state"], "Lagos State")
        self.assertEqual(data["lga"], "Lagos Mainland")

    def test_update_persists_on_reload(self):
        """Changes persist when the user is reloaded from the database."""
        self.client.force_authenticate(user=self.resident)
        self.client.patch(
            self.url,
            data={"name": "Amina Bello", "state": "Lagos State", "lga": "Lagos Mainland"},
            format="json",
        )
        self.resident.refresh_from_db()
        self.assertEqual(self.resident.name, "Amina Bello")
        self.assertEqual(self.resident.state, "Lagos State")
        self.assertEqual(self.resident.lga, "Lagos Mainland")

    def test_unauthenticated_patch_rejected(self):
        """Unauthenticated PATCH is rejected."""
        response = self.client.patch(
            self.url, data={"name": "Amina Bello"}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_protected_fields_rejected(self):
        """Attempts to modify protected fields are rejected."""
        self.client.force_authenticate(user=self.resident)
        response = self.client.patch(
            self.url,
            data={
                "name": "Amina Bello",
                "email": "changed@example.com",
                "role": "admin",
                "organization": None,
                "is_active": False,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("non_field_errors", response.json())

    def test_protected_fields_unchanged_after_rejection(self):
        """Protected fields remain unchanged after rejected requests."""
        self.client.force_authenticate(user=self.resident)
        self.client.patch(
            self.url,
            data={"email": "changed@example.com", "role": "admin"},
            format="json",
        )
        self.resident.refresh_from_db()
        self.assertEqual(self.resident.email, "resident@example.com")
        self.assertEqual(self.resident.role, "resident")

    def test_empty_name_rejected(self):
        """Empty name is rejected."""
        self.client.force_authenticate(user=self.resident)
        response = self.client.patch(
            self.url, data={"name": ""}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("name", response.json())

    def test_whitespace_name_rejected(self):
        """Whitespace-only name is rejected."""
        self.client.force_authenticate(user=self.resident)
        response = self.client.patch(
            self.url, data={"name": "   "}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("name", response.json())

    def test_oversized_values_rejected(self):
        """Oversized values are rejected."""
        self.client.force_authenticate(user=self.resident)
        long_name = "x" * 151
        response = self.client.patch(
            self.url, data={"name": long_name}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("name", response.json())

    def test_partial_update_allowed(self):
        """Partial updates (single field) are allowed."""
        self.client.force_authenticate(user=self.resident)
        response = self.client.patch(
            self.url, data={"state": "FCT Abuja"}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["state"], "FCT Abuja")

    def test_authority_cannot_modify_protected_fields(self):
        """Authority users cannot change protected fields through this endpoint."""
        self.client.force_authenticate(user=self.authority)
        response = self.client.patch(
            self.url,
            data={"name": "New Name", "role": "admin", "is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.authority.refresh_from_db()
        self.assertEqual(self.authority.role, "authority")
        self.assertTrue(self.authority.is_active)

    def test_admin_cannot_modify_protected_fields(self):
        """Admin users cannot change protected fields through this endpoint."""
        self.client.force_authenticate(user=self.admin)
        response = self.client.patch(
            self.url,
            data={"name": "New Name", "email": "changed@example.com"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.admin.refresh_from_db()
        self.assertEqual(self.admin.email, "admin@example.com")

    def test_get_me_behavior_unchanged(self):
        """Existing GET /auth/me/ behavior remains unchanged."""
        self.client.force_authenticate(user=self.resident)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["email"], "resident@example.com")
        self.assertEqual(data["role"], "resident")
        self.assertNotIn("password", data)
        self.assertNotIn("access", data)
        self.assertNotIn("refresh", data)


class TokenInvalidationOnDeactivateTests(TestCase):
    """Tests for token invalidation when a user is deactivated."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="user@example.com",
            password="SecurePass123!",
        )
        cache.clear()

    def test_deactivation_blacklists_outstanding_tokens(self):
        """Deactivating a user blacklists all outstanding refresh tokens."""
        # RefreshToken.for_user() creates an OutstandingToken entry
        refresh = RefreshToken.for_user(self.user)
        old_jti = refresh.payload["jti"]

        self.assertTrue(
            OutstandingToken.objects.filter(user=self.user).exists()
        )

        # Deactivate the user — the signal should blacklist the token
        self.user.is_active = False
        self.user.save()

        # Outstanding token should now be blacklisted
        self.assertTrue(
            BlacklistedToken.objects.filter(token__jti=old_jti).exists()
        )

    def test_deactivated_user_cannot_login(self):
        """Inactive user cannot obtain new tokens through login."""
        self.client = APIClient(enforce_csrf_checks=True)
        self.user.is_active = False
        self.user.save()
        csrf_token = self.client.get(reverse("csrf_token")).cookies["csrftoken"].value
        response = self.client.post(
            reverse("login"),
            data={
                "email": "user@example.com",
                "password": "SecurePass123!",
            },
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_access_token_rejected_for_inactive_user(self):
        """Access token issued before deactivation is rejected after deactivation."""
        # Issue an access token while active
        access = AccessToken.for_user(self.user)

        # Deactivate the user
        self.user.is_active = False
        self.user.save()

        # Try to authenticate with the access token
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {access}"
        )
        response = self.client.get(reverse("me"))
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)


class AdminDeactivationTests(TestCase):
    """Tests for admin-based account deactivation paths.

    Covers the custom admin action (safe, triggers signal) and
    documents that QuerySet.update() bypasses the signal.
    """

    def setUp(self):
        self.client = APIClient()
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com",
            password="SuperSecret123!",
        )
        self.target_user = User.objects.create_user(
            email="target@example.com",
            password="SecurePass123!",
        )
        cache.clear()

    def test_admin_action_deactivates_and_blacklists(self):
        """Custom admin action deactivates via save() and blacklists tokens."""
        from django.contrib.admin.sites import AdminSite
        from django.contrib.messages.storage.fallback import FallbackStorage
        from django.test import RequestFactory

        from core.admin import UserAdmin, deactivate_selected_users

        # Issue an outstanding refresh token for the target user
        refresh = RefreshToken.for_user(self.target_user)
        self.assertTrue(
            OutstandingToken.objects.filter(user=self.target_user).exists()
        )

        # Simulate the admin action call with proper message storage
        factory = RequestFactory()
        request = factory.post("/admin/core/user/")
        request.user = self.admin_user
        request.session = {}
        request._messages = FallbackStorage(request)

        site = AdminSite()
        model_admin = UserAdmin(User, site)

        queryset = User.objects.filter(pk=self.target_user.pk)
        deactivate_selected_users(model_admin, request, queryset)

        # User should be deactivated
        self.target_user.refresh_from_db()
        self.assertFalse(self.target_user.is_active)

        # Outstanding token should be blacklisted
        self.assertTrue(
            BlacklistedToken.objects.filter(token__jti=refresh.payload["jti"]).exists()
        )

    def test_queryset_update_does_not_blacklist_tokens(self):
        """QuerySet.update(is_active=False) bypasses the signal — documented limitation."""
        # Issue an outstanding refresh token for the target user
        refresh = RefreshToken.for_user(self.target_user)
        old_jti = refresh.payload["jti"]
        self.assertTrue(
            OutstandingToken.objects.filter(user=self.target_user).exists()
        )

        # Direct queryset update — signal does NOT fire
        User.objects.filter(pk=self.target_user.pk).update(is_active=False)
        self.target_user.refresh_from_db()
        self.assertFalse(self.target_user.is_active)

        # Outstanding token is NOT blacklisted — limitation documented
        self.assertFalse(
            BlacklistedToken.objects.filter(token__jti=old_jti).exists()
        )


class UserAdminSaveModelTests(TestCase):
    """Tests for UserAdmin.save_model() routing is_active changes."""

    def setUp(self):
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.target_user = User.objects.create_user(
            email="target@example.com", password="SecurePass123!"
        )
        cache.clear()

    def _admin_request(self):
        """Build an admin POST request with the superuser as the actor."""
        from django.contrib.admin.sites import AdminSite
        from django.contrib.messages.storage.fallback import FallbackStorage
        from django.test import RequestFactory

        factory = RequestFactory()
        request = factory.post("/admin/core/user/")
        request.user = self.admin_user
        request.session = {}
        request._messages = FallbackStorage(request)
        return request

    def _model_admin(self):
        """Return a UserAdmin bound to a fresh AdminSite."""
        from django.contrib.admin.sites import AdminSite
        from core.admin import UserAdmin

        site = AdminSite()
        return UserAdmin(User, site)

    def test_deactivation_routes_through_deactivate_user(self):
        """Toggling is_active True->False calls deactivate_user()."""
        refresh = RefreshToken.for_user(self.target_user)
        old_jti = refresh.payload["jti"]

        request = self._admin_request()
        model_admin = self._model_admin()
        form = mock.Mock()
        form.changed_data = ["is_active"]
        form.initial = {"is_active": True}
        obj = self.target_user
        obj.is_active = False  # form already flipped it

        model_admin.save_model(request, obj, form, change=True)

        self.target_user.refresh_from_db()
        self.assertFalse(self.target_user.is_active)
        self.assertTrue(
            BlacklistedToken.objects.filter(token__jti=old_jti).exists()
        )
        history = UserStatusHistory.objects.get(user=self.target_user)
        self.assertTrue(history.previous_is_active)
        self.assertFalse(history.new_is_active)
        self.assertEqual(history.changed_by, self.admin_user)

    def test_reactivation_routes_through_reactivate_user(self):
        """Toggling is_active False->True calls reactivate_user()."""
        from core.models import deactivate_user

        deactivate_user(self.target_user)
        UserStatusHistory.objects.all().delete()

        request = self._admin_request()
        model_admin = self._model_admin()
        form = mock.Mock()
        form.changed_data = ["is_active"]
        form.initial = {"is_active": False}
        obj = self.target_user
        obj.is_active = True  # form already flipped it

        model_admin.save_model(request, obj, form, change=True)

        self.target_user.refresh_from_db()
        self.assertTrue(self.target_user.is_active)
        history = UserStatusHistory.objects.get(user=self.target_user)
        self.assertFalse(history.previous_is_active)
        self.assertTrue(history.new_is_active)
        self.assertEqual(history.changed_by, self.admin_user)

    def test_non_is_active_change_uses_default_save(self):
        """Changing a non-is_active field uses the default save_model()."""
        request = self._admin_request()
        model_admin = self._model_admin()
        form = mock.Mock()
        form.changed_data = ["name"]
        form.initial = {"name": ""}
        obj = self.target_user
        obj.name = "Updated Name"

        model_admin.save_model(request, obj, form, change=True)

        self.target_user.refresh_from_db()
        self.assertEqual(self.target_user.name, "Updated Name")
        self.assertEqual(UserStatusHistory.objects.count(), 0)

    def test_new_user_creation_skips_routing(self):
        """Creating a new user (change=False) skips deactivate/reactivate routing."""
        new_user = User.objects.create_user(
            email="new@example.com", password="SecurePass123!"
        )
        request = self._admin_request()
        model_admin = self._model_admin()
        form = mock.Mock()
        form.changed_data = ["is_active"]
        form.initial = {"is_active": False}
        obj = new_user
        obj.is_active = True

        model_admin.save_model(request, obj, form, change=False)

        new_user.refresh_from_db()
        self.assertTrue(new_user.is_active)
        self.assertEqual(UserStatusHistory.objects.count(), 0)


class UserStatusHistoryTests(TestCase):
    """Tests for UserStatusHistory audit model and service functions."""

    def setUp(self):
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.target_user = User.objects.create_user(
            email="target@example.com", password="SecurePass123!"
        )
        cache.clear()

    def test_deactivation_creates_history_record(self):
        """Deactivating a user creates a UserStatusHistory record."""
        from core.models import deactivate_user

        deactivate_user(self.target_user, changed_by=self.admin_user)
        self.target_user.refresh_from_db()
        self.assertFalse(self.target_user.is_active)

        history = UserStatusHistory.objects.get(user=self.target_user)
        self.assertTrue(history.previous_is_active)
        self.assertFalse(history.new_is_active)
        self.assertEqual(history.changed_by, self.admin_user)
        self.assertIsNotNone(history.changed_at)

    def test_reactivation_creates_history_record(self):
        """Reactivating a user creates a UserStatusHistory record."""
        from core.models import deactivate_user, reactivate_user

        deactivate_user(self.target_user)
        UserStatusHistory.objects.all().delete()

        reactivate_user(self.target_user, changed_by=self.admin_user)
        self.target_user.refresh_from_db()
        self.assertTrue(self.target_user.is_active)

        history = UserStatusHistory.objects.get(user=self.target_user)
        self.assertFalse(history.previous_is_active)
        self.assertTrue(history.new_is_active)
        self.assertEqual(history.changed_by, self.admin_user)

    def test_unchanged_is_active_creates_no_history(self):
        """Saving a user without changing is_active creates no history."""
        self.target_user.name = "Updated Name"
        self.target_user.save()

        self.assertEqual(UserStatusHistory.objects.count(), 0)

    def test_deactivation_history_without_actor(self):
        """Deactivation without an administrator records changed_by as None."""
        from core.models import deactivate_user

        deactivate_user(self.target_user)
        history = UserStatusHistory.objects.get(user=self.target_user)
        self.assertIsNone(history.changed_by)

    def test_history_records_are_readonly_in_admin(self):
        """UserStatusHistory cannot be added, changed, or deleted in admin."""
        from django.contrib.admin.sites import AdminSite
        from core.admin import UserStatusHistoryAdmin

        site = AdminSite()
        admin = UserStatusHistoryAdmin(UserStatusHistory, site)

        self.assertFalse(admin.has_add_permission(None))
        self.assertFalse(admin.has_change_permission(None))
        self.assertFalse(admin.has_delete_permission(None))


class ReliableTokenRevocationTests(TestCase):
    """Tests for reliable refresh-token revocation on deactivation."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="user@example.com", password="SecurePass123!"
        )
        cache.clear()

    def test_deactivation_blacklists_all_outstanding_tokens(self):
        """Multiple outstanding tokens are all blacklisted on deactivation."""
        from core.models import deactivate_user

        refresh1 = RefreshToken.for_user(self.user)
        refresh2 = RefreshToken.for_user(self.user)
        self.assertEqual(
            OutstandingToken.objects.filter(user=self.user).count(), 2
        )

        deactivate_user(self.user)

        blacklisted_count = BlacklistedToken.objects.filter(
            token__user=self.user
        ).count()
        self.assertEqual(blacklisted_count, 2)

    def test_deactivation_handles_already_blacklisted_tokens(self):
        """Already-blacklisted tokens are handled safely (idempotent)."""
        from core.models import deactivate_user

        refresh = RefreshToken.for_user(self.user)
        refresh.blacklist()

        # Should not raise
        deactivate_user(self.user)

        self.assertTrue(
            BlacklistedToken.objects.filter(token__jti=refresh.payload["jti"]).exists()
        )

    def test_deactivation_blacklist_failure_propagates(self):
        """Blacklisting failure raises instead of being silently swallowed."""
        from core.models import deactivate_user

        RefreshToken.for_user(self.user)

        with mock.patch(
            "rest_framework_simplejwt.token_blacklist.models."
            "BlacklistedToken.objects.get_or_create",
            side_effect=Exception("DB error"),
        ):
            with self.assertRaises(Exception):
                deactivate_user(self.user)

    def test_deactivation_blacklist_failure_rolls_back(self):
        """Blacklisting failure rolls back the account status change."""
        from core.models import deactivate_user

        RefreshToken.for_user(self.user)

        with mock.patch(
            "rest_framework_simplejwt.token_blacklist.models."
            "BlacklistedToken.objects.get_or_create",
            side_effect=Exception("DB error"),
        ):
            try:
                deactivate_user(self.user)
            except Exception:
                pass

        self.user.refresh_from_db()
        self.assertTrue(self.user.is_active)

    def test_inactive_refresh_is_rejected(self):
        """Inactive user cannot refresh tokens."""
        self.user.is_active = False
        self.user.save()

        refresh = RefreshToken.for_user(self.user)
        self.client.cookies[settings.REFRESH_TOKEN_COOKIE_NAME] = str(refresh)

        response = self.client.post(reverse("refresh_token"))
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_reactivation_does_not_restore_blacklisted_tokens(self):
        """Reactivation does not revive previously blacklisted refresh tokens."""
        from core.models import deactivate_user, reactivate_user

        refresh = RefreshToken.for_user(self.user)
        old_jti = refresh.payload["jti"]

        deactivate_user(self.user)
        self.assertTrue(
            BlacklistedToken.objects.filter(token__jti=old_jti).exists()
        )

        reactivate_user(self.user)
        self.user.refresh_from_db()
        self.assertTrue(self.user.is_active)

        # Blacklisted token remains blacklisted after reactivation
        self.assertTrue(
            BlacklistedToken.objects.filter(token__jti=old_jti).exists()
        )


class AdminDeactivationRegressionTests(TestCase):
    """Regression tests ensuring existing deactivation behavior is preserved."""

    def setUp(self):
        self.client = APIClient()
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.target_user = User.objects.create_user(
            email="target@example.com", password="SecurePass123!"
        )
        cache.clear()

    def test_admin_action_deactivates_and_blacklists(self):
        """Custom admin action deactivates via save() and blacklists tokens."""
        from django.contrib.admin.sites import AdminSite
        from django.contrib.messages.storage.fallback import FallbackStorage
        from django.test import RequestFactory

        from core.admin import UserAdmin, deactivate_selected_users

        refresh = RefreshToken.for_user(self.target_user)
        self.assertTrue(
            OutstandingToken.objects.filter(user=self.target_user).exists()
        )

        factory = RequestFactory()
        request = factory.post("/admin/core/user/")
        request.user = self.admin_user
        request.session = {}
        request._messages = FallbackStorage(request)

        site = AdminSite()
        model_admin = UserAdmin(User, site)

        queryset = User.objects.filter(pk=self.target_user.pk)
        deactivate_selected_users(model_admin, request, queryset)

        self.target_user.refresh_from_db()
        self.assertFalse(self.target_user.is_active)
        self.assertTrue(
            BlacklistedToken.objects.filter(token__jti=refresh.payload["jti"]).exists()
        )

    def test_queryset_update_does_not_blacklist_tokens(self):
        """QuerySet.update(is_active=False) bypasses the signal — documented limitation."""
        refresh = RefreshToken.for_user(self.target_user)
        old_jti = refresh.payload["jti"]
        self.assertTrue(
            OutstandingToken.objects.filter(user=self.target_user).exists()
        )

        User.objects.filter(pk=self.target_user.pk).update(is_active=False)
        self.target_user.refresh_from_db()
        self.assertFalse(self.target_user.is_active)

        self.assertFalse(
            BlacklistedToken.objects.filter(token__jti=old_jti).exists()
        )

    def test_deactivation_creates_history_via_admin_action(self):
        """Admin action creates UserStatusHistory records."""
        from django.contrib.admin.sites import AdminSite
        from django.contrib.messages.storage.fallback import FallbackStorage
        from django.test import RequestFactory

        from core.admin import UserAdmin, deactivate_selected_users

        factory = RequestFactory()
        request = factory.post("/admin/core/user/")
        request.user = self.admin_user
        request.session = {}
        request._messages = FallbackStorage(request)

        site = AdminSite()
        model_admin = UserAdmin(User, site)

        queryset = User.objects.filter(pk=self.target_user.pk)
        deactivate_selected_users(model_admin, request, queryset)

        history = UserStatusHistory.objects.get(user=self.target_user)
        self.assertTrue(history.previous_is_active)
        self.assertFalse(history.new_is_active)
        self.assertEqual(history.changed_by, self.admin_user)


class ThrottlingTests(TestCase):
    """Tests for authentication endpoint throttling."""

    def setUp(self):
        self.client = APIClient()
        self.login_url = reverse("login")
        self.register_url = reverse("register")
        cache.clear()

    def test_login_throttling(self):
        """Login is throttled at 5 attempts per minute."""
        for i in range(5):
            response = self.client.post(
                self.login_url,
                data={
                    "email": "user@example.com",
                    "password": "wrong",
                },
                format="json",
            )
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        # 6th attempt should be throttled
        response = self.client.post(
            self.login_url,
            data={
                "email": "user@example.com",
                "password": "wrong",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_registration_throttling(self):
        """Registration is throttled at 5 attempts per hour."""
        for i in range(5):
            response = self.client.post(
                self.register_url,
                data={
                    "email": f"throttle_user_{i}@example.com",
                    "password": "SecurePass123!",
                    "password_confirm": "SecurePass123!",
                    "name": "Throttle User",
                    "state": "Lagos State",
                    "lga": "Ikeja",
                },
                format="json",
            )
            self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        # 6th attempt should be throttled
        response = self.client.post(
            self.register_url,
            data={
                "email": "throttle_user_6@example.com",
                "password": "SecurePass123!",
                "password_confirm": "SecurePass123!",
                "name": "Throttle User",
                "state": "Lagos State",
                "lga": "Ikeja",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_health_not_throttled(self):
        """Health endpoint is not subject to authentication throttling."""
        for i in range(10):
            response = self.client.get(reverse("health"))
            self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_csrf_endpoint_not_throttled(self):
        """CSRF token endpoint is not subject to authentication throttling."""
        for i in range(10):
            response = self.client.get(reverse("csrf_token"))
            self.assertEqual(response.status_code, status.HTTP_200_OK)


class CsrfAuthTests(TestCase):
    """Tests for CSRF enforcement on cookie-based auth operations."""

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.user = User.objects.create_user(
            email="user@example.com",
            password="SecurePass123!",
        )
        self.login_url = reverse("login")
        self.logout_url = reverse("logout")
        self.csrf_url = reverse("csrf_token")
        cache.clear()

    def _get_csrf_token(self):
        response = self.client.get(self.csrf_url)
        return response.cookies["csrftoken"].value

    def test_login_with_valid_csrf_accepted(self):
        """Login with valid CSRF token succeeds."""
        csrf_token = self._get_csrf_token()
        response = self.client.post(
            self.login_url,
            data={
                "email": "user@example.com",
                "password": "SecurePass123!",
            },
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_login_without_csrf_rejected(self):
        """Login without CSRF token returns 403."""
        response = self.client.post(
            self.login_url,
            data={
                "email": "user@example.com",
                "password": "SecurePass123!",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_logout_with_valid_csrf_accepted(self):
        """Logout with valid CSRF token succeeds."""
        self.client.force_authenticate(user=self.user)
        csrf_token = self._get_csrf_token()
        response = self.client.post(
            self.logout_url,
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)

    def test_logout_without_csrf_rejected(self):
        """Logout without CSRF token returns 403."""
        self.client.force_authenticate(user=self.user)
        response = self.client.post(
            self.logout_url,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)


class CsrfRefreshTests(TestCase):
    """Tests for CSRF enforcement on POST /api/v1/auth/refresh/."""

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.url = reverse("refresh_token")
        self.csrf_url = reverse("csrf_token")
        self.login_url = reverse("login")
        self.user = User.objects.create_user(
            email="user@example.com",
            password="SecurePass123!",
        )
        cache.clear()

    def _get_csrf_token(self):
        response = self.client.get(self.csrf_url)
        return response.cookies["csrftoken"].value

    def _login_and_set_refresh_cookie(self):
        """Log in and leave the refresh token in the client cookie jar."""
        csrf_token = self._get_csrf_token()
        self.client.post(
            self.login_url,
            data={
                "email": "user@example.com",
                "password": "SecurePass123!",
            },
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )

    def _post_refresh(self, csrf_token=None):
        headers = {}
        if csrf_token is not None:
            headers["HTTP_X_CSRFTOKEN"] = csrf_token
        return self.client.post(
            self.url,
            format="json",
            **headers,
        )

    def test_refresh_with_valid_csrf_accepted(self):
        """Refresh with valid CSRF token succeeds and rotates tokens."""
        self._login_and_set_refresh_cookie()
        csrf_token = self._get_csrf_token()
        response = self._post_refresh(csrf_token=csrf_token)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("access", response.json())
        self.assertNotIn("refresh", response.json())
        self.assertIn("refresh_token", response.cookies)

    def test_refresh_without_csrf_rejected(self):
        """Refresh without CSRF token returns 403."""
        self._login_and_set_refresh_cookie()
        response = self._post_refresh(csrf_token=None)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_refresh_with_invalid_csrf_rejected(self):
        """Refresh with invalid CSRF token returns 403."""
        self._login_and_set_refresh_cookie()
        response = self._post_refresh(csrf_token="invalid-token")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_refresh_no_cookie_rejected_even_with_csrf(self):
        """Refresh without a refresh cookie returns 401 even with valid CSRF."""
        csrf_token = self._get_csrf_token()
        response = self._post_refresh(csrf_token=csrf_token)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)


class IsPlatformAdminTests(TestCase):
    """Tests for IsPlatformAdmin permission class."""

    def setUp(self):
        self.client = APIClient()
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com",
            password="SuperSecret123!",
        )
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.authority_user = User.objects.create_user(
            email="authority@example.com",
            password="SecurePass123!",
            role="authority",
        )

    def test_platform_admin_has_access(self):
        """User with role='admin' passes IsPlatformAdmin."""
        self.client.force_authenticate(user=self.admin_user)
        from core.permissions import IsPlatformAdmin

        permission = IsPlatformAdmin()
        # Create a mock request/view
        class MockRequest:
            user = self.admin_user

        class MockView:
            pass

        self.assertTrue(permission.has_permission(MockRequest(), MockView()))

    def test_resident_denied(self):
        """User with role='resident' is denied by IsPlatformAdmin."""
        from core.permissions import IsPlatformAdmin

        permission = IsPlatformAdmin()

        class MockRequest:
            user = self.resident_user

        class MockView:
            pass

        self.assertFalse(permission.has_permission(MockRequest(), MockView()))

    def test_authority_denied(self):
        """User with role='authority' is denied by IsPlatformAdmin."""
        from core.permissions import IsPlatformAdmin

        permission = IsPlatformAdmin()

        class MockRequest:
            user = self.authority_user

        class MockView:
            pass

        self.assertFalse(permission.has_permission(MockRequest(), MockView()))

    def test_unauthenticated_denied(self):
        """Unauthenticated user is denied by IsPlatformAdmin."""
        from core.permissions import IsPlatformAdmin

        permission = IsPlatformAdmin()

        class MockRequest:
            user = None

        class MockView:
            pass

        self.assertFalse(permission.has_permission(MockRequest(), MockView()))


class CategoryTests(TestCase):
    """Tests for GET/POST /api/v1/categories/."""

    def setUp(self):
        self.client = APIClient()
        self.url = reverse("category_list_create")
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com",
            password="SuperSecret123!",
        )
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.active_category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes and washed-out carriageways.",
            sla_hours=48,
            is_active=True,
            lead_agency="LSPWC",
        )
        self.inactive_category = Category.objects.create(
            name="Inactive Category",
            slug="inactive",
            description="Not accepting reports.",
            sla_hours=24,
            is_active=False,
            lead_agency="None",
        )
        cache.clear()

    def test_category_list_public_returns_active_only(self):
        """Public listing returns only active categories."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]["name"], "Roads and potholes")
        self.assertEqual(data[0]["slug"], "roads")

    def test_category_list_no_private_fields(self):
        """Category list does not expose private fields."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        # Category has no private fields to leak; just verify structure
        self.assertIn("name", data[0])
        self.assertIn("slug", data[0])

    def test_category_create_admin(self):
        """Platform admin can create a category."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.post(
            self.url,
            data={
                "name": "Waste management",
                "slug": "waste",
                "description": "Refuse collection and illegal dumping.",
                "sla_hours": 24,
                "is_active": True,
                "lead_agency": "LAWMA",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(Category.objects.filter(slug="waste").exists())

    def test_category_create_resident_rejected(self):
        """Resident cannot create a category."""
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.post(
            self.url,
            data={
                "name": "Waste management",
                "slug": "waste",
                "description": "Refuse collection.",
                "sla_hours": 24,
                "is_active": True,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_category_create_unauth_rejected(self):
        """Unauthenticated user cannot create a category."""
        response = self.client.post(
            self.url,
            data={
                "name": "Waste management",
                "slug": "waste",
                "description": "Refuse collection.",
                "sla_hours": 24,
                "is_active": True,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_category_duplicate_name_rejected(self):
        """Duplicate category name is rejected."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.post(
            self.url,
            data={
                "name": "Roads and potholes",
                "slug": "roads-dup",
                "description": "Duplicate name.",
                "sla_hours": 48,
                "is_active": True,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_category_duplicate_slug_rejected(self):
        """Duplicate category slug is rejected."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.post(
            self.url,
            data={
                "name": "Different name",
                "slug": "roads",
                "description": "Duplicate slug.",
                "sla_hours": 48,
                "is_active": True,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class ReportCreationTests(TestCase):
    """Tests for POST /api/v1/reports/."""

    def setUp(self):
        self.client = APIClient()
        self.url = reverse("report_list_create")
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.authority_user = User.objects.create_user(
            email="authority@example.com",
            password="SecurePass123!",
        )
        self.authority_user.role = "authority"
        self.authority_user.save()
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.inactive_category = Category.objects.create(
            name="Inactive",
            slug="inactive",
            description="Inactive.",
            sla_hours=24,
            is_active=False,
        )
        cache.clear()

    def _authenticate_resident(self):
        self.client.force_authenticate(user=self.resident_user)

    def test_report_creation_resident(self):
        """Authenticated resident can create a report."""
        self._authenticate_resident()
        response = self.client.post(
            self.url,
            data={
                "title": "Pothole on Main Street",
                "description": "A deep pothole near the junction.",
                "category": "roads",
                "state": "Lagos State",
                "lga": "Ikeja",
                "location": "Main Street near junction",
                "latitude": 6.5954,
                "longitude": 3.3532,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.json()
        self.assertIn("reference", data)
        self.assertTrue(data["reference"].startswith("CT-"))
        self.assertEqual(data["status"], "Submitted")
        self.assertEqual(data["priority"], "Normal")
        self.assertEqual(data["reporter_display"], "Resident")

    def test_report_creation_unauth_rejected(self):
        """Unauthenticated user cannot create a report."""
        response = self.client.post(
            self.url,
            data={
                "title": "Test",
                "description": "Test description.",
                "category": "roads",
                "state": "Lagos State",
                "lga": "Ikeja",
                "location": "Test location",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_report_creation_authority_rejected(self):
        """Authority user cannot create a report."""
        self.client.force_authenticate(user=self.authority_user)
        response = self.client.post(
            self.url,
            data={
                "title": "Test",
                "description": "Test description.",
                "category": "roads",
                "state": "Lagos State",
                "lga": "Ikeja",
                "location": "Test location",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_report_creation_invalid_category(self):
        """Non-existent category slug is rejected."""
        self._authenticate_resident()
        response = self.client.post(
            self.url,
            data={
                "title": "Test",
                "description": "Test description.",
                "category": "nonexistent",
                "state": "Lagos State",
                "lga": "Ikeja",
                "location": "Test location",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_report_creation_inactive_category_rejected(self):
        """Inactive category cannot be selected."""
        self._authenticate_resident()
        response = self.client.post(
            self.url,
            data={
                "title": "Test",
                "description": "Test description.",
                "category": "inactive",
                "state": "Lagos State",
                "lga": "Ikeja",
                "location": "Test location",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_report_default_status_submitted(self):
        """New reports always start as Submitted."""
        self._authenticate_resident()
        response = self.client.post(
            self.url,
            data={
                "title": "Test",
                "description": "Test description.",
                "category": "roads",
                "state": "Lagos State",
                "lga": "Ikeja",
                "location": "Test location",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.json()["status"], "Submitted")

    def test_report_default_priority_normal(self):
        """New reports default to Normal priority."""
        self._authenticate_resident()
        response = self.client.post(
            self.url,
            data={
                "title": "Test",
                "description": "Test description.",
                "category": "roads",
                "state": "Lagos State",
                "lga": "Ikeja",
                "location": "Test location",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.json()["priority"], "Normal")

    def test_report_creation_auto_reporter(self):
        """Reporter is auto-set to request.user."""
        self._authenticate_resident()
        response = self.client.post(
            self.url,
            data={
                "title": "Test",
                "description": "Test description.",
                "category": "roads",
                "state": "Lagos State",
                "lga": "Ikeja",
                "location": "Test location",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        report = Report.objects.get(reference=response.json()["reference"])
        self.assertEqual(report.reporter, self.resident_user)

    def test_report_creation_no_private_fields(self):
        """Report creation response does not expose reporter email or FK.

        The report's own integer primary key (id) is intentionally exposed
        so clients can immediately upload photos to the created report.
        Reporter private fields (email, reporter FK) remain excluded.
        """
        self._authenticate_resident()
        response = self.client.post(
            self.url,
            data={
                "title": "Test",
                "description": "Test description.",
                "category": "roads",
                "state": "Lagos State",
                "lga": "Ikeja",
                "location": "Test location",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.json()
        self.assertNotIn("email", data)
        self.assertNotIn("reporter", data)
        self.assertEqual(data["reporter_display"], "Resident")
        self.assertIn("id", data)
        self.assertIsInstance(data["id"], int)


class ReportListingTests(TestCase):
    """Tests for GET /api/v1/reports/."""

    def setUp(self):
        self.client = APIClient()
        self.url = reverse("report_list_create")
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.category2 = Category.objects.create(
            name="Waste management",
            slug="waste",
            description="Refuse.",
            sla_hours=24,
            is_active=True,
        )
        for i in range(25):
            Report.objects.create(
                reference=f"CT-2026-{i+1:04d}",
                title=f"Report {i}",
                description=f"Description {i}.",
                category=self.category,
                status="Submitted",
                state="Lagos State",
                lga="Ikeja",
                location=f"Location {i}",
                reporter=self.resident_user,
            )
        cache.clear()

    def test_report_list_public(self):
        """Public listing works without authentication."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_report_list_pagination(self):
        """Default page size is 20."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(len(data["results"]), 20)
        self.assertEqual(data["count"], 25)
        self.assertEqual(data["page"], 1)
        self.assertEqual(data["total_pages"], 2)

    def test_report_list_filter_category(self):
        """Filter by category slug."""
        Report.objects.create(
            reference="CT-2026-9998",
            title="Waste report",
            description="Refuse issue.",
            category=self.category2,
            status="Submitted",
            state="Lagos State",
            lga="Ikeja",
            location="Waste location",
            reporter=self.resident_user,
        )
        response = self.client.get(self.url, {"category": "waste"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["results"][0]["category_slug"], "waste")

    def test_report_list_filter_status(self):
        """Filter by status."""
        response = self.client.get(self.url, {"status": "Submitted"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 25)

    def test_report_list_filter_state(self):
        """Filter by state."""
        response = self.client.get(self.url, {"state": "Lagos State"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 25)

    def test_report_list_search(self):
        """Search by title or reference."""
        response = self.client.get(self.url, {"search": "Report 5"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 1)

    def test_report_list_no_private_fields(self):
        """Public list response never exposes reporter private info.

        The report's own integer primary key (id) is intentionally exposed
        so clients can navigate to the detail and photo endpoints. Reporter
        private fields (email, reporter FK) remain excluded.
        """
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        for result in data["results"]:
            self.assertNotIn("email", result)
            self.assertNotIn("reporter", result)
            self.assertEqual(result["reporter_display"], "Resident")
            self.assertIn("id", result)
            self.assertIsInstance(result["id"], int)


class ReportListingIdentifierContractTests(TestCase):
    """Stage 4F.4.2.1: Public report listing exposes integer id.

    Verifies that the listing serializer exposes the report's database
    primary key (``id``) alongside the existing ``reference`` field, and
    that the returned ``id`` is accepted by the detail and photo
    endpoints, which use ``<int:report_id>`` URL patterns.
    """

    def setUp(self):
        self.client = APIClient()
        self.list_url = reverse("report_list_create")
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.report = Report.objects.create(
            reference="CT-2026-0001",
            title="Pothole on Main Street",
            description="A deep pothole near the junction.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Main Street near junction",
            reporter=self.resident_user,
        )
        cache.clear()

    def test_listing_includes_id(self):
        """Public listing includes the report's integer id."""
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        results = response.json()["results"]
        self.assertEqual(len(results), 1)
        self.assertIn("id", results[0])

    def test_listing_id_is_integer(self):
        """The id field is a JSON integer, not a string."""
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        results = response.json()["results"]
        self.assertIsInstance(results[0]["id"], int)
        self.assertNotIsInstance(results[0]["id"], bool)

    def test_listing_id_matches_report_pk(self):
        """The listing id equals the database primary key."""
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        results = response.json()["results"]
        self.assertEqual(results[0]["id"], self.report.id)
        self.assertEqual(results[0]["id"], self.report.pk)

    def test_listing_reference_unchanged(self):
        """The reference field remains present and unchanged."""
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        results = response.json()["results"]
        self.assertIn("reference", results[0])
        self.assertEqual(results[0]["reference"], "CT-2026-0001")

    def test_listing_privacy_protections_intact(self):
        """Listing exposes no reporter private fields."""
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        results = response.json()["results"]
        for result in results:
            self.assertNotIn("email", result)
            self.assertNotIn("reporter", result)
            self.assertEqual(result["reporter_display"], "Resident")

    def test_detail_endpoint_accepts_listing_id(self):
        """The id from the listing is accepted by the detail endpoint."""
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        report_id = response.json()["results"][0]["id"]

        detail_url = reverse("report_detail_edit", args=[report_id])
        detail_response = self.client.get(detail_url)
        self.assertEqual(detail_response.status_code, status.HTTP_200_OK)
        self.assertEqual(detail_response.json()["reference"], "CT-2026-0001")

    def test_photo_endpoint_identifier_compatible(self):
        """The id from the listing is accepted by the photo endpoint.

        The photo endpoint uses the same <int:report_id> URL pattern as
        the detail endpoint, so the same id value must resolve there.
        """
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        report_id = response.json()["results"][0]["id"]

        photos_url = reverse("report_photos_list_create", args=[report_id])
        photos_response = self.client.get(photos_url)
        self.assertEqual(photos_response.status_code, status.HTTP_200_OK)

    def test_listing_id_usable_for_support_endpoint(self):
        """The id from the listing resolves on the support endpoint URL.

        The support endpoint also uses <int:report_id>; a GET is not
        supported (POST only), so we verify URL resolution by checking
        that an unauthenticated POST returns 401 (not 404).
        """
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        report_id = response.json()["results"][0]["id"]

        support_url = reverse("report_support_toggle", args=[report_id])
        support_response = self.client.post(support_url)
        self.assertEqual(support_response.status_code, status.HTTP_401_UNAUTHORIZED)


class ReportCreationIdentifierContractTests(TestCase):
    """Stage 4F.4.3.1: Report creation response exposes integer id.

    Verifies that the report creation response (ReportDetailSerializer)
    exposes the report's database primary key (``id``) so clients can
    immediately upload photos using the integer-based photo endpoint,
    without needing a separate reference-resolution request.
    """

    def setUp(self):
        self.client = APIClient()
        self.create_url = reverse("report_list_create")
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        cache.clear()

    def _create_report(self):
        return self.client.post(
            self.create_url,
            data={
                "title": "Pothole on Main Street",
                "description": "A deep pothole near the junction.",
                "category": "roads",
                "state": "Lagos State",
                "lga": "Ikeja",
                "location": "Main Street near junction",
            },
            format="json",
        )

    def test_creation_includes_id(self):
        """Report creation response includes the integer id."""
        self.client.force_authenticate(user=self.resident_user)
        response = self._create_report()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.json()
        self.assertIn("id", data)

    def test_creation_id_is_integer(self):
        """The id field is a JSON integer, not a string."""
        self.client.force_authenticate(user=self.resident_user)
        response = self._create_report()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.json()
        self.assertIsInstance(data["id"], int)
        self.assertNotIsInstance(data["id"], bool)

    def test_creation_id_matches_report_pk(self):
        """The creation id equals the database primary key."""
        self.client.force_authenticate(user=self.resident_user)
        response = self._create_report()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.json()
        report = Report.objects.get(reference=data["reference"])
        self.assertEqual(data["id"], report.id)
        self.assertEqual(data["id"], report.pk)

    def test_creation_reference_unchanged(self):
        """The reference field remains present and unchanged."""
        self.client.force_authenticate(user=self.resident_user)
        response = self._create_report()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.json()
        self.assertIn("reference", data)
        self.assertTrue(data["reference"].startswith("CT-"))
        self.assertEqual(data["reference"], Report.objects.get(id=data["id"]).reference)

    def test_creation_existing_fields_intact(self):
        """All pre-existing creation response fields remain present."""
        self.client.force_authenticate(user=self.resident_user)
        response = self._create_report()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.json()
        for field in (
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
        ):
            self.assertIn(field, data)

    def test_creation_privacy_protections_intact(self):
        """Creation response exposes no reporter private fields."""
        self.client.force_authenticate(user=self.resident_user)
        response = self._create_report()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.json()
        self.assertNotIn("email", data)
        self.assertNotIn("reporter", data)
        self.assertEqual(data["reporter_display"], "Resident")

    def test_creation_id_works_with_detail_endpoint(self):
        """The id from creation is accepted by the detail endpoint."""
        self.client.force_authenticate(user=self.resident_user)
        response = self._create_report()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        report_id = response.json()["id"]

        detail_url = reverse("report_detail_edit", args=[report_id])
        detail_response = self.client.get(detail_url)
        self.assertEqual(detail_response.status_code, status.HTTP_200_OK)
        self.assertEqual(detail_response.json()["reference"], response.json()["reference"])

    def test_creation_id_works_with_photo_endpoint(self):
        """The id from creation resolves on the photo endpoint URL.

        The photo endpoint uses <int:report_id>; an unauthenticated POST
        returns 401 (not 404), confirming the URL identifier is valid.
        """
        self.client.force_authenticate(user=self.resident_user)
        response = self._create_report()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        report_id = response.json()["id"]

        # Unauthenticated request to verify URL resolution (401, not 404).
        self.client.credentials()
        photos_url = reverse("report_photos_list_create", args=[report_id])
        photos_response = self.client.get(photos_url)
        self.assertEqual(photos_response.status_code, status.HTTP_200_OK)


class ReportRetrievalTests(TestCase):
    """Tests for GET /api/v1/reports/<id>/."""

    def setUp(self):
        self.client = APIClient()
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.report = Report.objects.create(
            reference="CT-2026-0001",
            title="Pothole on Main Street",
            description="A deep pothole near the junction.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Main Street near junction",
            latitude=6.5954,
            longitude=3.3532,
            reporter=self.resident_user,
        )
        self.url = reverse("report_detail_edit", args=[self.report.id])
        cache.clear()

    def test_report_retrieve_public(self):
        """Public retrieval works without authentication."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_report_retrieve_nonexistent(self):
        """Nonexistent report returns 404."""
        url = reverse("report_detail_edit", args=[99999])
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_report_retrieve_no_private_fields(self):
        """Public detail response never exposes reporter private info.

        The report's own integer primary key (id) is intentionally exposed
        for client navigation and photo uploads. Reporter private fields
        (email, reporter FK) remain excluded.
        """
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertNotIn("email", data)
        self.assertNotIn("reporter", data)
        self.assertEqual(data["reporter_display"], "Resident")
        self.assertEqual(data["reference"], "CT-2026-0001")
        self.assertEqual(data["title"], "Pothole on Main Street")
        self.assertIn("id", data)
        self.assertIsInstance(data["id"], int)


class ReportEditTests(TestCase):
    """Tests for PATCH /api/v1/reports/<id>/."""

    def setUp(self):
        self.client = APIClient()
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.other_resident = User.objects.create_user(
            email="other@example.com",
            password="SecurePass123!",
        )
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.category2 = Category.objects.create(
            name="Waste management",
            slug="waste",
            description="Refuse.",
            sla_hours=24,
            is_active=True,
        )
        self.report = Report.objects.create(
            reference="CT-2026-0001",
            title="Original title",
            description="Original description.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Original location",
            reporter=self.resident_user,
        )
        self.url = reverse("report_detail_edit", args=[self.report.id])
        cache.clear()

    def _authenticate(self, user):
        self.client.force_authenticate(user=user)

    def test_report_edit_own_submitted(self):
        """Reporter can edit own Submitted report."""
        self._authenticate(self.resident_user)
        response = self.client.patch(
            self.url,
            data={
                "title": "Updated title",
                "description": "Updated description.",
                "category": "waste",
                "state": "Oyo State",
                "lga": "Ibadan North",
                "location": "Updated location",
                "latitude": 7.3775,
                "longitude": 3.947,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["title"], "Updated title")
        self.assertEqual(data["description"], "Updated description.")
        self.assertEqual(data["category_slug"], "waste")

    def test_report_edit_non_submitted_rejected(self):
        """Editing denied once report leaves Submitted."""
        self.report.status = "Under Review"
        self.report.save()
        self._authenticate(self.resident_user)
        response = self.client.patch(
            self.url,
            data={"title": "Updated title"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_report_edit_other_user_rejected(self):
        """Other resident cannot edit someone else's report."""
        self._authenticate(self.other_resident)
        response = self.client.patch(
            self.url,
            data={"title": "Hacked title"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_report_edit_unauth_rejected(self):
        """Unauthenticated edit is rejected."""
        response = self.client.patch(
            self.url,
            data={"title": "Hacked title"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_report_edit_protected_fields_400(self):
        """Protected PATCH fields return HTTP 400."""
        self._authenticate(self.resident_user)
        response = self.client.patch(
            self.url,
            data={
                "reference": "CT-2026-9999",
                "status": "Resolved",
                "priority": "Critical",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_report_edit_preserves_reporter(self):
        """Reporter field is not changed by edit."""
        self._authenticate(self.resident_user)
        response = self.client.patch(
            self.url,
            data={"title": "Updated title"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.report.refresh_from_db()
        self.assertEqual(self.report.reporter, self.resident_user)


class ReferenceAllocationTests(TestCase):
    """Tests for CT-YYYY-NNNN reference allocation."""

    def setUp(self):
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        cache.clear()

    def test_reference_format(self):
        """Generated reference matches CT-YYYY-NNNN."""
        report = Report.objects.create(
            reference="CT-2026-0001",
            title="Test",
            description="Test description.",
            category=self.category,
            status="Submitted",
            state="Lagos State",
            lga="Ikeja",
            location="Test location",
            reporter=self.resident_user,
        )
        self.assertTrue(report.reference.startswith("CT-2026-"))
        self.assertEqual(len(report.reference), 12)  # CT-YYYY-NNNN = 12 chars

    def test_reference_unique(self):
        """Multiple reports receive unique references."""
        reports = []
        for i in range(5):
            report = Report.objects.create(
                reference=f"CT-2026-{i+1:04d}",
                title=f"Report {i}",
                description=f"Description {i}.",
                category=self.category,
                status="Submitted",
                state="Lagos State",
                lga="Ikeja",
                location=f"Location {i}",
                reporter=self.resident_user,
            )
            reports.append(report)
        refs = [r.reference for r in reports]
        self.assertEqual(len(refs), len(set(refs)))

    def test_different_years_separate_counters(self):
        """Different years use separate counter sequences."""
        report_2025 = Report.objects.create(
            reference="CT-2025-0001",
            title="2025 Report",
            description="From 2025.",
            category=self.category,
            status="Submitted",
            state="Lagos State",
            lga="Ikeja",
            location="Location",
            reporter=self.resident_user,
        )
        report_2026 = Report.objects.create(
            reference="CT-2026-0001",
            title="2026 Report",
            description="From 2026.",
            category=self.category,
            status="Submitted",
            state="Lagos State",
            lga="Ikeja",
            location="Location",
            reporter=self.resident_user,
        )
        self.assertEqual(report_2025.reference, "CT-2025-0001")
        self.assertEqual(report_2026.reference, "CT-2026-0001")

    def test_reference_no_zero_padding_issue(self):
        """Reference uses 0001 through 9999, never 0000."""
        report = Report.objects.create(
            reference="CT-2026-0001",
            title="First report",
            description="First.",
            category=self.category,
            status="Submitted",
            state="Lagos State",
            lga="Ikeja",
            location="Location",
            reporter=self.resident_user,
        )
        self.assertEqual(report.reference, "CT-2026-0001")


class ReportPrivacyTests(TestCase):
    """Tests for report response privacy."""

    def setUp(self):
        self.client = APIClient()
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.other_user = User.objects.create_user(
            email="other@example.com",
            password="SecurePass123!",
        )
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.report = Report.objects.create(
            reference="CT-2026-0001",
            title="Private report",
            description="Sensitive details.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Secret location",
            reporter=self.resident_user,
        )
        self.url = reverse("report_detail_edit", args=[self.report.id])
        cache.clear()

    def test_public_response_no_reporter_email(self):
        """Public detail response never exposes reporter email."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertNotIn("email", data)
        self.assertNotIn("resident@example.com", str(data))

    def test_public_response_no_reporter_id(self):
        """Public detail response never exposes the reporter FK.

        The report's own integer primary key (id) is intentionally exposed
        for navigation and photo uploads. The reporter foreign key
        (reporter) and reporter email remain excluded.
        """
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertNotIn("reporter", data)
        self.assertIn("id", data)
        self.assertIsInstance(data["id"], int)

    def test_authenticated_response_no_reporter_email(self):
        """Authenticated detail response never exposes reporter email."""
        self.client.force_authenticate(user=self.other_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertNotIn("email", data)
        self.assertNotIn("resident@example.com", str(data))

    def test_reporter_display_constant(self):
        """reporter_display is always 'Resident'."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["reporter_display"], "Resident")


class IsResidentPermissionTests(TestCase):
    """Tests for IsResident permission class."""

    def setUp(self):
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.authority_user = User.objects.create_user(
            email="authority@example.com",
            password="SecurePass123!",
        )
        self.authority_user.role = "authority"
        self.authority_user.save()
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com",
            password="SuperSecret123!",
        )

    def test_resident_passes(self):
        """Resident passes IsResident."""
        from core.permissions import IsResident

        permission = IsResident()

        class MockRequest:
            user = self.resident_user

        class MockView:
            pass

        self.assertTrue(permission.has_permission(MockRequest(), MockView()))

    def test_authority_denied(self):
        """Authority denied by IsResident."""
        from core.permissions import IsResident

        permission = IsResident()

        class MockRequest:
            user = self.authority_user

        class MockView:
            pass

        self.assertFalse(permission.has_permission(MockRequest(), MockView()))

    def test_admin_denied(self):
        """Admin denied by IsResident."""
        from core.permissions import IsResident

        permission = IsResident()

        class MockRequest:
            user = self.admin_user

        class MockView:
            pass

        self.assertFalse(permission.has_permission(MockRequest(), MockView()))

    def test_unauthenticated_denied(self):
        """Unauthenticated denied by IsResident."""
        from core.permissions import IsResident

        permission = IsResident()

        class MockRequest:
            user = None

        class MockView:
            pass

        self.assertFalse(permission.has_permission(MockRequest(), MockView()))


class IsReportReporterPermissionTests(TestCase):
    """Tests for IsReportReporter permission class."""

    def setUp(self):
        self.reporter = User.objects.create_user(
            email="reporter@example.com",
            password="SecurePass123!",
        )
        self.other_user = User.objects.create_user(
            email="other@example.com",
            password="SecurePass123!",
        )
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.report = Report.objects.create(
            reference="CT-2026-0001",
            title="Test report",
            description="Test.",
            category=self.category,
            status="Submitted",
            state="Lagos State",
            lga="Ikeja",
            location="Location",
            reporter=self.reporter,
        )

    def test_reporter_passes(self):
        """Reporter passes IsReportReporter."""
        from core.permissions import IsReportReporter

        permission = IsReportReporter()

        class MockRequest:
            user = self.reporter

        class MockView:
            pass

        self.assertTrue(
            permission.has_object_permission(MockRequest(), MockView(), self.report)
        )

    def test_other_user_denied(self):
        """Other user denied by IsReportReporter."""
        from core.permissions import IsReportReporter

        permission = IsReportReporter()

        class MockRequest:
            user = self.other_user

        class MockView:
            pass

        self.assertFalse(
            permission.has_object_permission(MockRequest(), MockView(), self.report)
        )

    def test_unauthenticated_denied(self):
        """Unauthenticated denied by IsReportReporter."""
        from core.permissions import IsReportReporter

        permission = IsReportReporter()

        class MockRequest:
            user = None

        class MockView:
            pass

        self.assertFalse(
            permission.has_object_permission(MockRequest(), MockView(), self.report)
        )


class ReportPhotoUploadTests(TestCase):
    """Tests for POST/GET /api/v1/reports/<id>/photos/."""

    def setUp(self):
        self.client = APIClient()
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.other_resident = User.objects.create_user(
            email="other@example.com",
            password="SecurePass123!",
        )
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.report = Report.objects.create(
            reference="CT-2026-0001",
            title="Test report",
            description="Test description.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Test location",
            reporter=self.resident_user,
        )
        self.url = reverse("report_photos_list_create", args=[self.report.id])
        cache.clear()

    def _create_test_image(self, format="JPEG", size=(100, 100)):
        """Create a valid test image in memory and return an uploaded file."""
        import io

        from django.core.files.uploadedfile import SimpleUploadedFile
        from PIL import Image

        img = Image.new("RGB", size, color="red")
        buffer = io.BytesIO()
        img.save(buffer, format=format)
        buffer.seek(0)
        return SimpleUploadedFile(
            f"test.{format.lower()}",
            buffer.read(),
            content_type=f"image/{format.lower()}",
        )

    def _authenticate(self, user):
        self.client.force_authenticate(user=user)

    def test_upload_valid_jpeg(self):
        """Valid JPEG upload by report owner succeeds."""
        self._authenticate(self.resident_user)
        image = self._create_test_image(format="JPEG")
        response = self.client.post(
            self.url,
            data={"image": image, "caption": "Test caption"},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(ReportPhoto.objects.filter(report=self.report).exists())

    def test_upload_valid_png(self):
        """Valid PNG upload by report owner succeeds."""
        self._authenticate(self.resident_user)
        image = self._create_test_image(format="PNG")
        response = self.client.post(
            self.url,
            data={"image": image},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_upload_valid_webp(self):
        """Valid WebP upload by report owner succeeds."""
        self._authenticate(self.resident_user)
        image = self._create_test_image(format="WEBP")
        response = self.client.post(
            self.url,
            data={"image": image},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_upload_oversized_rejected(self):
        """Image larger than 5 MB is rejected."""
        self._authenticate(self.resident_user)
        from django.core.files.uploadedfile import SimpleUploadedFile

        # Create content larger than 5 MB
        large_data = b"x" * (6 * 1024 * 1024)
        image = SimpleUploadedFile(
            "large.jpg", large_data, content_type="image/jpeg"
        )
        response = self.client.post(
            self.url,
            data={"image": image},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_upload_corrupted_rejected(self):
        """Corrupted image file is rejected."""
        self._authenticate(self.resident_user)
        from django.core.files.uploadedfile import SimpleUploadedFile

        image = SimpleUploadedFile(
            "corrupt.jpg", b"not an image at all", content_type="image/jpeg"
        )
        response = self.client.post(
            self.url,
            data={"image": image},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_upload_non_image_rejected(self):
        """Disguised non-image file (e.g. .exe renamed to .jpg) is rejected."""
        self._authenticate(self.resident_user)
        from django.core.files.uploadedfile import SimpleUploadedFile

        image = SimpleUploadedFile(
            "fake.jpg", b"MZ\x90\x00\x03\x00\x00\x00", content_type="image/jpeg"
        )
        response = self.client.post(
            self.url,
            data={"image": image},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_upload_max_photos_enforced(self):
        """5th photo on a report with 4 existing is rejected."""
        self._authenticate(self.resident_user)
        for i in range(4):
            image = self._create_test_image(format="JPEG")
            self.client.post(
                self.url,
                data={"image": image, "caption": f"Photo {i}"},
                format="multipart",
            )
        image = self._create_test_image(format="JPEG")
        response = self.client.post(
            self.url,
            data={"image": image, "caption": "Photo 5"},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_upload_non_owner_rejected(self):
        """Non-owner resident cannot upload photos to another's report."""
        self._authenticate(self.other_resident)
        image = self._create_test_image(format="JPEG")
        response = self.client.post(
            self.url,
            data={"image": image},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_upload_unauth_rejected(self):
        """Unauthenticated upload is rejected."""
        image = self._create_test_image(format="JPEG")
        response = self.client.post(
            self.url,
            data={"image": image},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_photo_urls_in_report_detail(self):
        """Photo URLs appear in report detail response."""
        self._authenticate(self.resident_user)
        image = self._create_test_image(format="JPEG")
        self.client.post(
            self.url,
            data={"image": image, "caption": "Test photo"},
            format="multipart",
        )

        detail_url = reverse("report_detail_edit", args=[self.report.id])
        response = self.client.get(detail_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertIn("photos", data)
        self.assertEqual(len(data["photos"]), 1)
        self.assertIn("image_url", data["photos"][0])
        self.assertEqual(data["photos"][0]["caption"], "Test photo")

    def test_photo_response_no_private_info(self):
        """Photo response contains no reporter private information."""
        self._authenticate(self.resident_user)
        image = self._create_test_image(format="JPEG")
        self.client.post(
            self.url,
            data={"image": image, "caption": "Test photo"},
            format="multipart",
        )

        detail_url = reverse("report_detail_edit", args=[self.report.id])
        response = self.client.get(detail_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertNotIn("email", str(data))
        self.assertNotIn("resident@example.com", str(data))

    def test_get_photos_public(self):
        """GET photos endpoint is public (no auth required)."""
        self.client.force_authenticate(user=self.resident_user)
        image = self._create_test_image(format="JPEG")
        self.client.post(
            self.url,
            data={"image": image},
            format="multipart",
        )

        self.client = APIClient()
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.json()), 1)

    def _list_stored_files(self):
        """Return set of all file paths under MEDIA_ROOT/report_photos."""
        report_photos_dir = os.path.join(settings.MEDIA_ROOT, "report_photos")
        files = set()
        if os.path.exists(report_photos_dir):
            for root, dirs, filenames in os.walk(report_photos_dir):
                for f in filenames:
                    files.add(os.path.join(root, f))
        return files

    def test_upload_db_failure_deletes_stored_file(self):
        """Stored file is deleted when DB persistence fails after storage write."""
        self._authenticate(self.resident_user)
        image = self._create_test_image(format="JPEG")

        serializer = ReportPhotoUploadSerializer(
            data={"image": image},
            context={"report": self.report},
        )
        self.assertTrue(serializer.is_valid())

        files_before = self._list_stored_files()

        def failing_create(*args, **kwargs):
            raise Exception("Database failure after storage write")

        with mock.patch.object(
            ReportPhoto.objects, "create", side_effect=failing_create
        ):
            with self.assertRaises(Exception):
                serializer.save()

        files_after = self._list_stored_files()

        # No orphaned files should remain in storage
        self.assertEqual(
            files_after,
            files_before,
            f"Orphaned files remain: {files_after - files_before}",
        )

        # No photo record should exist
        self.assertEqual(
            ReportPhoto.objects.filter(report=self.report).count(), 0
        )

    def test_upload_lock_retry_success(self):
        """Database lock OperationalError triggers retry; only one photo created."""
        self._authenticate(self.resident_user)
        image = self._create_test_image(format="JPEG")

        serializer = ReportPhotoUploadSerializer(
            data={"image": image},
            context={"report": self.report},
        )
        self.assertTrue(serializer.is_valid())

        call_count = 0
        real_create = ReportPhoto.objects.create

        def flaky_create(*args, **kwargs):
            nonlocal call_count
            call_count += 1
            if call_count == 1:
                raise OperationalError("database is locked")
            return real_create(*args, **kwargs)

        with mock.patch.object(
            ReportPhoto.objects, "create", side_effect=flaky_create
        ):
            # First save: storage writes file, DB create raises lock error,
            # cleanup deletes the stored file, exception re-raised.
            with self.assertRaises(OperationalError):
                serializer.save()

            # Second save (retry): storage writes file again, DB create succeeds.
            photo = serializer.save()

        self.assertEqual(call_count, 2, "Retry should have occurred")
        self.assertEqual(
            ReportPhoto.objects.filter(report=self.report).count(), 1,
            "Exactly one photo record should exist",
        )
        # The photo should have a stored image file
        self.assertIsNotNone(photo.image)
        self.assertTrue(default_storage.exists(photo.image.name))

    def test_upload_non_lock_operational_error_propagates(self):
        """Non-lock OperationalError is not retried and propagates."""
        self._authenticate(self.resident_user)
        image = self._create_test_image(format="JPEG")

        call_count = 0

        def always_fail(*args, **kwargs):
            nonlocal call_count
            call_count += 1
            raise OperationalError("disk I/O error")

        with mock.patch.object(
            ReportPhoto.objects, "create", side_effect=always_fail
        ):
            try:
                response = self.client.post(
                    self.url,
                    data={"image": image, "caption": "Non-lock test"},
                    format="multipart",
                )
                self.assertEqual(response.status_code, 500)
            except OperationalError:
                pass

        self.assertEqual(call_count, 1, "No retry should occur for non-lock error")
        self.assertEqual(
            ReportPhoto.objects.filter(report=self.report).count(), 0,
            "No photo record should exist",
        )


# --- Stage 4E.3: Authority report access tests ---

class AuthorityReportListTests(TestCase):
    """Tests for GET /api/v1/authority/reports/."""

    def setUp(self):
        self.client = APIClient()
        self.url = reverse("authority_reports_list")
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )

        self.org_a = Organization.objects.create(
            name="Org A",
            code="ORGA",
            state="Lagos State",
        )
        self.org_b = Organization.objects.create(
            name="Org B",
            code="ORGB",
            state="Oyo State",
        )

        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )

        self.auth_a_user = User.objects.create_user(
            email="authority-a@example.com",
            password="SecurePass123!",
        )
        self.auth_a_user.role = "authority"
        self.auth_a_user.organization = self.org_a
        self.auth_a_user.save()

        self.auth_b_user = User.objects.create_user(
            email="authority-b@example.com",
            password="SecurePass123!",
        )
        self.auth_b_user.role = "authority"
        self.auth_b_user.organization = self.org_b
        self.auth_b_user.save()

        self.auth_no_org_user = User.objects.create_user(
            email="authority-no-org@example.com",
            password="SecurePass123!",
        )
        self.auth_no_org_user.role = "authority"
        self.auth_no_org_user.organization = None
        self.auth_no_org_user.save()

        self.admin_user = User.objects.create_superuser(
            email="admin@example.com",
            password="SuperSecret123!",
        )

        self.report_a1 = Report.objects.create(
            reference="CT-2026-0001",
            title="Report A-1",
            description="Org A report 1.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Location A-1",
            reporter=self.resident_user,
            assigned_agency=self.org_a,
        )
        self.report_a2 = Report.objects.create(
            reference="CT-2026-0002",
            title="Report A-2",
            description="Org A report 2.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Location A-2",
            reporter=self.resident_user,
            assigned_agency=self.org_a,
        )
        self.report_b1 = Report.objects.create(
            reference="CT-2026-0003",
            title="Report B-1",
            description="Org B report 1.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Oyo State",
            lga="Ibadan North",
            location="Location B-1",
            reporter=self.resident_user,
            assigned_agency=self.org_b,
        )
        self.report_unassigned = Report.objects.create(
            reference="CT-2026-0004",
            title="Unassigned Report",
            description="No organization.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Unassigned location",
            reporter=self.resident_user,
            assigned_agency=None,
        )
        cache.clear()

    def test_authority_sees_only_own_org_reports(self):
        """Authority user sees only reports assigned to their organization."""
        self.client.force_authenticate(user=self.auth_a_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        references = [r["reference"] for r in data["results"]]
        self.assertIn("CT-2026-0001", references)
        self.assertIn("CT-2026-0002", references)
        self.assertNotIn("CT-2026-0003", references)  # Org B report
        self.assertNotIn("CT-2026-0004", references)  # Unassigned

    def test_authority_b_sees_only_org_b_reports(self):
        """Authority user from Org B sees only Org B reports."""
        self.client.force_authenticate(user=self.auth_b_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        references = [r["reference"] for r in data["results"]]
        self.assertIn("CT-2026-0003", references)
        self.assertNotIn("CT-2026-0001", references)
        self.assertNotIn("CT-2026-0002", references)

    def test_unassigned_reports_not_visible(self):
        """Unassigned reports are not returned to any authority."""
        self.client.force_authenticate(user=self.auth_a_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        references = [r["reference"] for r in response.json()["results"]]
        self.assertNotIn("CT-2026-0004", references)

    def test_authority_without_organization_rejected(self):
        """Authority user with no organization receives 403."""
        self.client.force_authenticate(user=self.auth_no_org_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_resident_cannot_access_authority_list(self):
        """Resident cannot access authority report list."""
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_unauthenticated_rejected(self):
        """Unauthenticated access to authority list is rejected."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_public_response_privacy_preserved(self):
        """Authority list response never exposes reporter private info.

        The report's own integer primary key (id) is exposed for navigation;
        reporter email and reporter FK remain excluded.
        """
        self.client.force_authenticate(user=self.auth_a_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        for result in response.json()["results"]:
            self.assertNotIn("email", result)
            self.assertNotIn("reporter", result)
            self.assertEqual(result["reporter_display"], "Resident")
            self.assertIn("id", result)
            self.assertIsInstance(result["id"], int)

    def test_authority_list_pagination(self):
        """Authority list paginates at 20 per page with correct counts."""
        for i in range(25):
            Report.objects.create(
                reference=f"CT-2026-2{i:03d}",
                title=f"Bulk A-{i}",
                description="Bulk report.",
                category=self.category,
                status="Submitted",
                priority="Normal",
                state="Lagos State",
                lga="Ikeja",
                location=f"Bulk location {i}",
                reporter=self.resident_user,
                assigned_agency=self.org_a,
            )

        self.client.force_authenticate(user=self.auth_a_user)
        r1 = self.client.get(self.url)
        self.assertEqual(r1.status_code, status.HTTP_200_OK)
        d1 = r1.json()
        # 2 existing Org A reports + 25 bulk reports.
        self.assertEqual(d1["count"], 27)
        self.assertEqual(d1["page"], 1)
        self.assertEqual(d1["page_size"], 20)
        self.assertEqual(d1["total_pages"], 2)
        self.assertEqual(len(d1["results"]), 20)

        r2 = self.client.get(self.url, {"page": 2})
        self.assertEqual(r2.status_code, status.HTTP_200_OK)
        d2 = r2.json()
        self.assertEqual(d2["page"], 2)
        self.assertEqual(len(d2["results"]), 7)

        refs = {r["reference"] for r in d1["results"]}
        refs |= {r["reference"] for r in d2["results"]}
        self.assertEqual(len(refs), 27)
        self.assertNotIn("CT-2026-0003", refs)  # Org B report
        self.assertNotIn("CT-2026-0004", refs)  # Unassigned report


class AuthorityStatusUpdateTests(TestCase):
    """Tests for PATCH /api/v1/authority/reports/<id>/status/."""

    def setUp(self):
        self.client = APIClient()
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )

        self.org_a = Organization.objects.create(
            name="Org A",
            code="ORGA",
            state="Lagos State",
        )
        self.org_b = Organization.objects.create(
            name="Org B",
            code="ORGB",
            state="Oyo State",
        )

        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )

        self.auth_a_user = User.objects.create_user(
            email="authority-a@example.com",
            password="SecurePass123!",
        )
        self.auth_a_user.role = "authority"
        self.auth_a_user.organization = self.org_a
        self.auth_a_user.save()

        self.auth_b_user = User.objects.create_user(
            email="authority-b@example.com",
            password="SecurePass123!",
        )
        self.auth_b_user.role = "authority"
        self.auth_b_user.organization = self.org_b
        self.auth_b_user.save()

        self.admin_user = User.objects.create_superuser(
            email="admin@example.com",
            password="SuperSecret123!",
        )

        self.report_a = Report.objects.create(
            reference="CT-2026-0001",
            title="Report A",
            description="Org A report.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Location A",
            reporter=self.resident_user,
            assigned_agency=self.org_a,
        )
        self.report_b = Report.objects.create(
            reference="CT-2026-0002",
            title="Report B",
            description="Org B report.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Oyo State",
            lga="Ibadan North",
            location="Location B",
            reporter=self.resident_user,
            assigned_agency=self.org_b,
        )
        self.report_unassigned = Report.objects.create(
            reference="CT-2026-0003",
            title="Unassigned Report",
            description="No organization.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Unassigned location",
            reporter=self.resident_user,
            assigned_agency=None,
        )
        cache.clear()

    def _url(self, report_id):
        return reverse("authority_report_status_update", args=[report_id])

    def test_permitted_transition_records_history(self):
        """Permitted status transition creates correct history record."""
        self.client.force_authenticate(user=self.auth_a_user)
        url = self._url(self.report_a.id)
        response = self.client.patch(
            url,
            data={"new_status": "Under Review", "reason": "Starting review."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.report_a.refresh_from_db()
        self.assertEqual(self.report_a.status, "Under Review")

        history = self.report_a.status_history.all()
        self.assertEqual(history.count(), 1)
        h = history.first()
        self.assertEqual(h.previous_status, "Submitted")
        self.assertEqual(h.new_status, "Under Review")
        self.assertEqual(h.changed_by, self.auth_a_user)
        self.assertEqual(h.reason, "Starting review.")
        self.assertIsNotNone(h.changed_at)

    def test_rejected_requires_reason(self):
        """Moving to Rejected requires a reason."""
        self.client.force_authenticate(user=self.auth_a_user)
        url = self._url(self.report_a.id)
        response = self.client.patch(
            url,
            data={"new_status": "Rejected"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("reason", response.json())

    def test_needs_info_requires_reason(self):
        """Moving to Needs Information requires a reason."""
        self.client.force_authenticate(user=self.auth_a_user)
        url = self._url(self.report_a.id)
        response = self.client.patch(
            url,
            data={"new_status": "Needs Information"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("reason", response.json())

    def test_forbidden_transition_rejected(self):
        """Invalid transition (Submitted -> Resolved) is rejected."""
        self.client.force_authenticate(user=self.auth_a_user)
        url = self._url(self.report_a.id)
        response = self.client.patch(
            url,
            data={"new_status": "Resolved", "reason": "Done."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.report_a.refresh_from_db()
        self.assertEqual(self.report_a.status, "Submitted")

    def test_cross_org_status_update_denied(self):
        """Authority from Org A cannot update Org B's report."""
        self.client.force_authenticate(user=self.auth_a_user)
        url = self._url(self.report_b.id)
        response = self.client.patch(
            url,
            data={"new_status": "Under Review", "reason": "Test."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.report_b.refresh_from_db()
        self.assertEqual(self.report_b.status, "Submitted")

    def test_unassigned_report_inaccessible(self):
        """Authority cannot update an unassigned report."""
        self.client.force_authenticate(user=self.auth_a_user)
        url = self._url(self.report_unassigned.id)
        response = self.client.patch(
            url,
            data={"new_status": "Under Review", "reason": "Test."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_resident_cannot_change_status(self):
        """Resident cannot access authority status endpoint."""
        self.client.force_authenticate(user=self.resident_user)
        url = self._url(self.report_a.id)
        response = self.client.patch(
            url,
            data={"new_status": "Under Review", "reason": "Test."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_unauthenticated_rejected(self):
        """Unauthenticated status update is rejected."""
        url = self._url(self.report_a.id)
        response = self.client.patch(
            url,
            data={"new_status": "Under Review", "reason": "Test."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_admin_cannot_use_authority_status_endpoint(self):
        """Platform admin cannot use the authority status endpoint."""
        # Admin is not 'authority' role, so the authority endpoint returns
        # 403. Platform admins use the dedicated admin status endpoint
        # (PATCH /api/v1/admin/reports/<id>/status/) instead.
        self.client.force_authenticate(user=self.admin_user)
        url = self._url(self.report_b.id)
        response = self.client.patch(
            url,
            data={"new_status": "Under Review", "reason": "Admin override."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_multiple_transitions_record_multiple_history(self):
        """Each successful transition appends a history record."""
        self.client.force_authenticate(user=self.auth_a_user)
        url = self._url(self.report_a.id)

        r1 = self.client.patch(
            url,
            data={"new_status": "Under Review", "reason": "Review start."},
            format="json",
        )
        self.assertEqual(r1.status_code, status.HTTP_200_OK)

        r2 = self.client.patch(
            url,
            data={"new_status": "Accepted", "reason": "Accepted."},
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_200_OK)

        self.report_a.refresh_from_db()
        self.assertEqual(self.report_a.status, "Accepted")
        history = list(self.report_a.status_history.all())
        self.assertEqual(len(history), 2)
        # Records are ordered newest-first (ordering = ['-changed_at']).
        self.assertEqual(history[0].previous_status, "Under Review")
        self.assertEqual(history[0].new_status, "Accepted")
        self.assertEqual(history[1].previous_status, "Submitted")
        self.assertEqual(history[1].new_status, "Under Review")

    def _assert_transition(self, start_status, target_status, reason="Status updated."):
        """Authenticate as auth_a_user, transition report_a, assert full result.

        Verifies HTTP response, persisted report status, the new history
        entry's previous/new status and actor, and that exactly one new
        history entry was created.
        """
        self.report_a.status = start_status
        self.report_a.save(update_fields=["status", "updated_at"])
        history_before = self.report_a.status_history.count()
        self.client.force_authenticate(user=self.auth_a_user)
        response = self.client.patch(
            self._url(self.report_a.id),
            data={"new_status": target_status, "reason": reason},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.report_a.refresh_from_db()
        self.assertEqual(self.report_a.status, target_status)
        history = list(self.report_a.status_history.all())
        self.assertEqual(len(history), history_before + 1)
        entry = history[0]
        self.assertEqual(entry.previous_status, start_status)
        self.assertEqual(entry.new_status, target_status)
        self.assertEqual(entry.changed_by, self.auth_a_user)
        self.assertEqual(entry.reason, reason)

    def test_transition_submitted_to_needs_information(self):
        """Submitted -> Needs Information succeeds and records history."""
        self._assert_transition("Submitted", "Needs Information", reason="Need details.")

    def test_transition_submitted_to_rejected(self):
        """Submitted -> Rejected succeeds and records history."""
        self._assert_transition("Submitted", "Rejected", reason="Spam report.")

    def test_transition_under_review_to_needs_information(self):
        """Under Review -> Needs Information succeeds and records history."""
        self._assert_transition("Under Review", "Needs Information", reason="Need more.")

    def test_transition_under_review_to_rejected(self):
        """Under Review -> Rejected succeeds and records history."""
        self._assert_transition("Under Review", "Rejected", reason="Duplicate.")

    def test_transition_accepted_to_in_progress(self):
        """Accepted -> In Progress succeeds and records history."""
        self._assert_transition("Accepted", "In Progress", reason="Crew dispatched.")

    def test_transition_in_progress_to_resolved(self):
        """In Progress -> Resolved succeeds and records history."""
        self._assert_transition("In Progress", "Resolved", reason="Work complete.")

    def test_transition_needs_information_to_under_review(self):
        """Needs Information -> Under Review succeeds and records history."""
        self._assert_transition("Needs Information", "Under Review", reason="Info received.")

    def test_transition_needs_information_to_rejected(self):
        """Needs Information -> Rejected succeeds and records history."""
        self._assert_transition("Needs Information", "Rejected", reason="No response.")

    def test_forbidden_authority_transitions_rejected(self):
        """Transitions outside the approved matrix are rejected without DB change."""
        forbidden = [
            ("Submitted", "Accepted"),
            ("Submitted", "Resolved"),
            ("Submitted", "In Progress"),
            ("Under Review", "Resolved"),
            ("Under Review", "In Progress"),
            ("Accepted", "Needs Information"),
            ("Accepted", "Rejected"),
            ("Accepted", "Resolved"),
            ("In Progress", "Under Review"),
            ("In Progress", "Accepted"),
            ("Needs Information", "Accepted"),
            ("Needs Information", "Resolved"),
            ("Resolved", "Under Review"),
            ("Rejected", "Under Review"),
        ]
        self.client.force_authenticate(user=self.auth_a_user)
        for start_status, target_status in forbidden:
            with self.subTest(start=start_status, target=target_status):
                self.report_a.status = start_status
                self.report_a.save(update_fields=["status", "updated_at"])
                history_before = self.report_a.status_history.count()
                response = self.client.patch(
                    self._url(self.report_a.id),
                    data={"new_status": target_status, "reason": "Attempted."},
                    format="json",
                )
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
                self.report_a.refresh_from_db()
                self.assertEqual(self.report_a.status, start_status)
                self.assertEqual(self.report_a.status_history.count(), history_before)

    def test_missing_new_status_rejected(self):
        """A request without new_status is rejected and changes nothing."""
        self.client.force_authenticate(user=self.auth_a_user)
        response = self.client.patch(
            self._url(self.report_a.id),
            data={"reason": "No status given."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("new_status", response.json())
        self.report_a.refresh_from_db()
        self.assertEqual(self.report_a.status, "Submitted")
        self.assertEqual(self.report_a.status_history.count(), 0)

    def test_invalid_new_status_value_rejected(self):
        """An unrecognized new_status value is rejected and changes nothing."""
        self.client.force_authenticate(user=self.auth_a_user)
        response = self.client.patch(
            self._url(self.report_a.id),
            data={"new_status": "Archived", "reason": "Unknown state."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("new_status", response.json())
        self.report_a.refresh_from_db()
        self.assertEqual(self.report_a.status, "Submitted")
        self.assertEqual(self.report_a.status_history.count(), 0)


# --- Stage 4E.3.1: Admin status update tests ---

class AdminStatusUpdateTests(TestCase):
    """Tests for PATCH /api/v1/admin/reports/<id>/status/ (platform admin only)."""

    def setUp(self):
        self.client = APIClient()
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )

        self.org_a = Organization.objects.create(
            name="Org A",
            code="ORGA",
            state="Lagos State",
        )
        self.org_b = Organization.objects.create(
            name="Org B",
            code="ORGB",
            state="Oyo State",
        )

        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )

        self.auth_user = User.objects.create_user(
            email="authority-a@example.com",
            password="SecurePass123!",
        )
        self.auth_user.role = "authority"
        self.auth_user.organization = self.org_a
        self.auth_user.save()

        self.admin_user = User.objects.create_superuser(
            email="admin@example.com",
            password="SuperSecret123!",
        )

        def make_report(ref, title, report_status, agency):
            return Report.objects.create(
                reference=ref,
                title=title,
                description="Test description.",
                category=self.category,
                status=report_status,
                priority="Normal",
                state="Lagos State",
                lga="Ikeja",
                location="Test location",
                reporter=self.resident_user,
                assigned_agency=agency,
            )

        self.report_submitted = make_report("CT-2026-0001", "Submitted", "Submitted", self.org_a)
        self.report_org_b = make_report("CT-2026-0002", "Org B", "Submitted", self.org_b)
        self.report_resolved = make_report("CT-2026-0003", "Resolved", "Resolved", self.org_a)
        self.report_rejected = make_report("CT-2026-0004", "Rejected", "Rejected", self.org_a)
        cache.clear()

    def _url(self, report_id):
        return reverse("admin_report_status_update", args=[report_id])

    def test_admin_reopens_resolved_report(self):
        """Platform admin reopens a Resolved report to Under Review."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.report_resolved.id),
            data={"new_status": "Under Review", "reason": "Reopening for review."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.report_resolved.refresh_from_db()
        self.assertEqual(self.report_resolved.status, "Under Review")
        history = list(self.report_resolved.status_history.all())
        self.assertEqual(len(history), 1)
        entry = history[0]
        self.assertEqual(entry.previous_status, "Resolved")
        self.assertEqual(entry.new_status, "Under Review")
        self.assertEqual(entry.changed_by, self.admin_user)
        self.assertEqual(entry.reason, "Reopening for review.")

    def test_admin_reopens_rejected_report(self):
        """Platform admin reopens a Rejected report to Under Review."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.report_rejected.id),
            data={"new_status": "Under Review", "reason": "Reconsidering rejection."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.report_rejected.refresh_from_db()
        self.assertEqual(self.report_rejected.status, "Under Review")
        history = list(self.report_rejected.status_history.all())
        self.assertEqual(len(history), 1)
        entry = history[0]
        self.assertEqual(entry.previous_status, "Rejected")
        self.assertEqual(entry.new_status, "Under Review")
        self.assertEqual(entry.changed_by, self.admin_user)

    def test_admin_performs_ordinary_transitions(self):
        """Platform admin performs ordinary transitions across organizations."""
        self.client.force_authenticate(user=self.admin_user)
        url = self._url(self.report_org_b.id)

        r1 = self.client.patch(
            url,
            data={"new_status": "Under Review", "reason": "Review."},
            format="json",
        )
        self.assertEqual(r1.status_code, status.HTTP_200_OK)

        r2 = self.client.patch(
            url,
            data={"new_status": "Accepted", "reason": "Accepted."},
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_200_OK)

        self.report_org_b.refresh_from_db()
        self.assertEqual(self.report_org_b.status, "Accepted")
        history = list(self.report_org_b.status_history.all())
        self.assertEqual(len(history), 2)
        self.assertEqual(history[0].previous_status, "Under Review")
        self.assertEqual(history[0].new_status, "Accepted")
        self.assertEqual(history[0].changed_by, self.admin_user)
        self.assertEqual(history[1].previous_status, "Submitted")
        self.assertEqual(history[1].new_status, "Under Review")
        self.assertEqual(history[1].changed_by, self.admin_user)

    def test_admin_invalid_transition_rejected(self):
        """Invalid transitions via the admin endpoint are rejected."""
        self.client.force_authenticate(user=self.admin_user)

        response = self.client.patch(
            self._url(self.report_submitted.id),
            data={"new_status": "Resolved", "reason": "Skipping steps."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        response = self.client.patch(
            self._url(self.report_resolved.id),
            data={"new_status": "Rejected", "reason": "Not allowed."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        self.report_submitted.refresh_from_db()
        self.assertEqual(self.report_submitted.status, "Submitted")
        self.report_resolved.refresh_from_db()
        self.assertEqual(self.report_resolved.status, "Resolved")
        self.assertEqual(self.report_submitted.status_history.count(), 0)
        self.assertEqual(self.report_resolved.status_history.count(), 0)

    def test_admin_rejected_requires_reason(self):
        """Admin transition to Rejected requires a reason."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.report_submitted.id),
            data={"new_status": "Rejected"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("reason", response.json())

    def test_admin_needs_information_requires_reason(self):
        """Admin transition to Needs Information requires a reason."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.report_submitted.id),
            data={"new_status": "Needs Information"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("reason", response.json())

    def test_admin_invalid_new_status_value_rejected(self):
        """An unrecognized new_status value via the admin endpoint is rejected."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.report_submitted.id),
            data={"new_status": "Archived"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("new_status", response.json())

    def test_authority_cannot_use_admin_status_endpoint(self):
        """Authority users cannot access the admin status endpoint."""
        self.client.force_authenticate(user=self.auth_user)
        response = self.client.patch(
            self._url(self.report_submitted.id),
            data={"new_status": "Under Review", "reason": "Authority attempt."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.report_submitted.refresh_from_db()
        self.assertEqual(self.report_submitted.status, "Submitted")
        self.assertEqual(self.report_submitted.status_history.count(), 0)

    def test_resident_cannot_use_admin_status_endpoint(self):
        """Residents cannot access the admin status endpoint."""
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.patch(
            self._url(self.report_submitted.id),
            data={"new_status": "Under Review", "reason": "Resident attempt."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_unauthenticated_admin_status_rejected(self):
        """Unauthenticated access to the admin status endpoint is rejected."""
        response = self.client.patch(
            self._url(self.report_submitted.id),
            data={"new_status": "Under Review", "reason": "Anon attempt."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)


# --- Stage 4E.3: Admin assignment tests ---

class AdminAssignmentTests(TestCase):
    """Tests for PATCH /api/v1/admin/reports/<id>/assignment/."""

    def setUp(self):
        self.client = APIClient()
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )

        self.org_a = Organization.objects.create(
            name="Org A",
            code="ORGA",
            state="Lagos State",
        )
        self.org_b = Organization.objects.create(
            name="Org B",
            code="ORGB",
            state="Oyo State",
        )

        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )

        self.auth_user = User.objects.create_user(
            email="authority@example.com",
            password="SecurePass123!",
        )
        self.auth_user.role = "authority"
        self.auth_user.organization = self.org_a
        self.auth_user.save()

        self.admin_user = User.objects.create_superuser(
            email="admin@example.com",
            password="SuperSecret123!",
        )

        self.report = Report.objects.create(
            reference="CT-2026-0001",
            title="Test Report",
            description="Test description.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Test location",
            reporter=self.resident_user,
            assigned_agency=None,
        )
        cache.clear()

    def _url(self, report_id):
        return reverse("admin_report_assignment", args=[report_id])

    def test_admin_can_assign_organization(self):
        """Platform admin can assign a report to an organization."""
        self.client.force_authenticate(user=self.admin_user)
        url = self._url(self.report.id)
        response = self.client.patch(
            url,
            data={"organization": self.org_a.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.report.refresh_from_db()
        self.assertEqual(self.report.assigned_agency, self.org_a)

    def test_admin_can_reassign_organization(self):
        """Platform admin can reassign to a different organization."""
        self.report.assigned_agency = self.org_a
        self.report.save()
        self.client.force_authenticate(user=self.admin_user)
        url = self._url(self.report.id)
        response = self.client.patch(
            url,
            data={"organization": self.org_b.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.report.refresh_from_db()
        self.assertEqual(self.report.assigned_agency, self.org_b)

    def test_admin_can_unassign(self):
        """Platform admin can clear the assignment."""
        self.report.assigned_agency = self.org_a
        self.report.save()
        self.client.force_authenticate(user=self.admin_user)
        url = self._url(self.report.id)
        response = self.client.patch(
            url,
            data={"organization": None},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.report.refresh_from_db()
        self.assertIsNone(self.report.assigned_agency)

    def test_authority_cannot_assign(self):
        """Authority user cannot assign reports."""
        self.client.force_authenticate(user=self.auth_user)
        url = self._url(self.report.id)
        response = self.client.patch(
            url,
            data={"organization": self.org_a.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_resident_cannot_assign(self):
        """Resident cannot assign reports."""
        self.client.force_authenticate(user=self.resident_user)
        url = self._url(self.report.id)
        response = self.client.patch(
            url,
            data={"organization": self.org_a.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_unauthenticated_rejected(self):
        """Unauthenticated assignment is rejected."""
        url = self._url(self.report.id)
        response = self.client.patch(
            url,
            data={"organization": self.org_a.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_invalid_organization_rejected(self):
        """Non-existent organization id is rejected."""
        self.client.force_authenticate(user=self.admin_user)
        url = self._url(self.report.id)
        response = self.client.patch(
            url,
            data={"organization": 99999},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


# --- Stage 4E.3: Status history tests ---

class ReportStatusHistoryTests(TestCase):
    """Tests for ReportStatusHistory model and transaction behavior."""

    def setUp(self):
        self.client = APIClient()
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.org_a = Organization.objects.create(
            name="Org A",
            code="ORGA",
            state="Lagos State",
        )
        self.auth_a_user = User.objects.create_user(
            email="authority-a@example.com",
            password="SecurePass123!",
        )
        self.auth_a_user.role = "authority"
        self.auth_a_user.organization = self.org_a
        self.auth_a_user.save()
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.report = Report.objects.create(
            reference="CT-2026-0001",
            title="Test Report",
            description="Test description.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Test location",
            reporter=self.resident_user,
            assigned_agency=self.org_a,
        )
        cache.clear()

    def test_initial_creation_no_history(self):
        """Report creation as Submitted does not create history."""
        self.assertEqual(self.report.status_history.count(), 0)

    def test_history_created_on_transition(self):
        """Every successful status transition creates a history record."""
        self.client.force_authenticate(user=self.auth_a_user)
        url = reverse("authority_report_status_update", args=[self.report.id])
        response = self.client.patch(
            url,
            data={"new_status": "Under Review", "reason": "Review."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(self.report.status_history.count(), 1)

    @mock.patch.object(
        ReportStatusHistory.objects, "create", side_effect=Exception("DB failure")
    )
    def test_history_failure_rolls_back_status(self, _mock_create):
        """If history creation fails, the status update is rolled back."""
        self.client.force_authenticate(user=self.auth_a_user)
        url = reverse("authority_report_status_update", args=[self.report.id])
        # The exception propagates; catch it and verify rollback.
        try:
            self.client.patch(
                url,
                data={"new_status": "Under Review", "reason": "Review."},
                format="json",
            )
        except Exception:
            pass
        self.report.refresh_from_db()
        self.assertEqual(self.report.status, "Submitted")
        self.assertEqual(self.report.status_history.count(), 0)


# --- Stage 4E.3.1: Stale/conflicting status-update tests ---

class StatusUpdateConflictTests(TestCase):
    """Tests for stale/conflicting status-update protection.

    The status write is a single conditional UPDATE ... WHERE id=? AND
    status=<expected previous status> inside the same transaction as the
    history insert. A request that loses the race updates 0 rows, raises
    StatusUpdateConflictError, and creates no history record. A failed
    conditional update therefore never leaves an orphaned history entry,
    and a history-insert failure still rolls the conditional update back
    (see ReportStatusHistoryTests.test_history_failure_rolls_back_status).

    Verified here on SQLite: a stale serializer save raises the conflict
    without creating history, the losing request receives 409, and the
    winning status is preserved. NOT verified here: two genuinely
    concurrent requests on PostgreSQL — this suite runs single-threaded.
    The same conditional UPDATE is atomic on PostgreSQL, but parallel
    behavior there remains unverified by these tests.
    """

    def setUp(self):
        self.client = APIClient()
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.org_a = Organization.objects.create(
            name="Org A",
            code="ORGA",
            state="Lagos State",
        )
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.auth_a_user = User.objects.create_user(
            email="authority-a@example.com",
            password="SecurePass123!",
        )
        self.auth_a_user.role = "authority"
        self.auth_a_user.organization = self.org_a
        self.auth_a_user.save()
        self.report_a = Report.objects.create(
            reference="CT-2026-0001",
            title="Report A",
            description="Org A report.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Location A",
            reporter=self.resident_user,
            assigned_agency=self.org_a,
        )
        cache.clear()

    def _serializer(self):
        return ReportStatusUpdateSerializer(
            data={"new_status": "Under Review", "reason": "Review."},
            report=self.report_a,
            user=self.auth_a_user,
            context={},
        )

    def test_stale_save_raises_conflict_without_history(self):
        """A stale report cannot transition; no history is created."""
        serializer = self._serializer()
        self.assertTrue(serializer.is_valid())

        # Simulate a concurrent request that already moved the report.
        Report.objects.filter(id=self.report_a.id).update(status="Rejected")

        with self.assertRaises(StatusUpdateConflictError):
            serializer.save()

        self.report_a.refresh_from_db()
        self.assertEqual(self.report_a.status, "Rejected")
        self.assertEqual(self.report_a.status_history.count(), 0)

    def test_view_returns_409_on_conflicting_update(self):
        """The view returns 409 and changes nothing when the conditional
        update affects zero rows (another request won the race)."""
        self.client.force_authenticate(user=self.auth_a_user)
        real_filter = Report.objects.filter

        def filter_with_zero_row_conditional_update(*args, **kwargs):
            if "status" in kwargs:
                class _NoRows:
                    def update(self, **inner):
                        return 0

                return _NoRows()
            return real_filter(*args, **kwargs)

        url = reverse("authority_report_status_update", args=[self.report_a.id])
        with mock.patch.object(
            Report.objects, "filter", side_effect=filter_with_zero_row_conditional_update
        ):
            response = self.client.patch(
                url,
                data={"new_status": "Under Review", "reason": "Review."},
                format="json",
            )

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
        self.report_a.refresh_from_db()
        self.assertEqual(self.report_a.status, "Submitted")
        self.assertEqual(self.report_a.status_history.count(), 0)

    def test_fresh_serializer_succeeds_after_conflict(self):
        """After a conflict, a fresh request re-fetches and transitions
        from the current status, recording exactly one history entry."""
        serializer = self._serializer()
        self.assertTrue(serializer.is_valid())
        Report.objects.filter(id=self.report_a.id).update(status="Under Review")
        with self.assertRaises(StatusUpdateConflictError):
            serializer.save()

        # A new request re-fetches the report before validating/saving.
        self.report_a.refresh_from_db()
        serializer2 = ReportStatusUpdateSerializer(
            data={"new_status": "Accepted", "reason": "Accepted."},
            report=self.report_a,
            user=self.auth_a_user,
            context={},
        )
        self.assertTrue(serializer2.is_valid())
        serializer2.save()

        self.report_a.refresh_from_db()
        self.assertEqual(self.report_a.status, "Accepted")
        history = list(self.report_a.status_history.all())
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0].previous_status, "Under Review")
        self.assertEqual(history[0].new_status, "Accepted")
        self.assertEqual(history[0].changed_by, self.auth_a_user)


# --- Stage 4E.4: Comments, support, and flagging tests ---

class _ReportFixtureMixin:
    """Shared setUp for Stage 4E.4 feature tests."""

    def setUp(self):
        self.client = APIClient()
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.org_a = Organization.objects.create(
            name="Org A",
            code="ORGA",
            state="Lagos State",
        )
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.other_resident = User.objects.create_user(
            email="resident2@example.com",
            password="SecurePass123!",
        )
        self.auth_user = User.objects.create_user(
            email="authority@example.com",
            password="SecurePass123!",
        )
        self.auth_user.role = "authority"
        self.auth_user.organization = self.org_a
        self.auth_user.save()
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com",
            password="SuperSecret123!",
        )
        self.report = Report.objects.create(
            reference="CT-2026-0001",
            title="Test Report",
            description="Test description.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Test location",
            reporter=self.resident_user,
            assigned_agency=self.org_a,
        )
        cache.clear()


class ReportCommentTests(_ReportFixtureMixin, TestCase):
    """Tests for GET/POST /api/v1/reports/<id>/comments/."""

    def _url(self, report_id):
        return reverse("report_comments_list_create", args=[report_id])

    def test_comment_create_authenticated(self):
        """Authenticated user can create a comment."""
        self.client.force_authenticate(user=self.other_resident)
        response = self.client.post(
            self._url(self.report.id),
            data={"body": "This is a helpful comment."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(
            ReportComment.objects.filter(report=self.report).count(), 1
        )

    def test_comment_list_public(self):
        """Comments can be listed without authentication."""
        ReportComment.objects.create(
            report=self.report, author=self.resident_user, body="Public view."
        )
        response = self.client.get(self._url(self.report.id))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]["body"], "Public view.")

    def test_comment_author_server_assigned(self):
        """Author is derived from request.user, not the client payload."""
        self.client.force_authenticate(user=self.other_resident)
        response = self.client.post(
            self._url(self.report.id),
            data={"body": "Author check.", "author": self.resident_user.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        comment = ReportComment.objects.get(report=self.report)
        self.assertEqual(comment.author, self.other_resident)

    def test_comment_client_author_ignored(self):
        """A client-supplied author field never overrides the real author."""
        self.client.force_authenticate(user=self.other_resident)
        self.client.post(
            self._url(self.report.id),
            data={"body": "Ignore author.", "author": self.resident_user.id},
            format="json",
        )
        comment = ReportComment.objects.get(report=self.report)
        self.assertNotEqual(comment.author, self.resident_user)

    def test_comment_author_label_resident(self):
        """Public author label is always the constant 'Resident'."""
        self.client.force_authenticate(user=self.other_resident)
        response = self.client.post(
            self._url(self.report.id),
            data={"body": "Label check."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.json()["author_display"], "Resident")

    def test_comment_no_pii_in_response(self):
        """Comment responses never expose author email or account id."""
        self.client.force_authenticate(user=self.other_resident)
        response = self.client.post(
            self._url(self.report.id),
            data={"body": "Privacy check."},
            format="json",
        )
        raw = response.content.decode()
        self.assertNotIn("resident2@example.com", raw)
        self.assertNotIn("resident@example.com", raw)
        self.assertNotIn("author_id", raw)

    def test_comment_empty_body_rejected(self):
        """Empty and whitespace-only bodies are rejected."""
        self.client.force_authenticate(user=self.other_resident)
        for body in ("", "   ", "\n\t "):
            with self.subTest(body=repr(body)):
                response = self.client.post(
                    self._url(self.report.id),
                    data={"body": body},
                    format="json",
                )
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_comment_oversized_body_rejected(self):
        """Bodies over 1,000 characters are rejected."""
        self.client.force_authenticate(user=self.other_resident)
        response = self.client.post(
            self._url(self.report.id),
            data={"body": "x" * 1001},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_comment_body_trimmed(self):
        """Surrounding whitespace is trimmed before storage."""
        self.client.force_authenticate(user=self.other_resident)
        self.client.post(
            self._url(self.report.id),
            data={"body": "  trimmed body  "},
            format="json",
        )
        comment = ReportComment.objects.get(report=self.report)
        self.assertEqual(comment.body, "trimmed body")

    def test_comment_create_unauth_denied(self):
        """Unauthenticated comment creation is denied."""
        response = self.client.post(
            self._url(self.report.id),
            data={"body": "Anon comment."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_comment_nonexistent_report_404(self):
        """Comments on a nonexistent report return 404 (GET and POST)."""
        url = self._url(999999)
        self.assertEqual(self.client.get(url).status_code, status.HTTP_404_NOT_FOUND)
        self.client.force_authenticate(user=self.other_resident)
        response = self.client.post(url, data={"body": "Ghost."}, format="json")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)


class ReportSupportTests(_ReportFixtureMixin, TestCase):
    """Tests for POST /api/v1/reports/<id>/support/."""

    def _url(self, report_id):
        return reverse("report_support_toggle", args=[report_id])

    def test_support_toggle_on(self):
        """First toggle creates support and reports count 1."""
        self.client.force_authenticate(user=self.other_resident)
        response = self.client.post(self._url(self.report.id))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertTrue(data["supported"])
        self.assertEqual(data["supporters_count"], 1)
        self.assertTrue(
            ReportSupport.objects.filter(
                report=self.report, user=self.other_resident
            ).exists()
        )

    def test_support_toggle_off(self):
        """Second toggle removes support and reports count 0."""
        self.client.force_authenticate(user=self.other_resident)
        self.client.post(self._url(self.report.id))
        response = self.client.post(self._url(self.report.id))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertFalse(data["supported"])
        self.assertEqual(data["supporters_count"], 0)
        self.assertFalse(
            ReportSupport.objects.filter(
                report=self.report, user=self.other_resident
            ).exists()
        )

    def test_support_count_multiple_users(self):
        """Support count reflects distinct supporting users."""
        self.client.force_authenticate(user=self.other_resident)
        self.client.post(self._url(self.report.id))
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.post(self._url(self.report.id))
        data = response.json()
        self.assertTrue(data["supported"])
        self.assertEqual(data["supporters_count"], 2)

    def test_support_one_per_user_constraint(self):
        """The database unique constraint prevents duplicate support rows."""
        from django.db import IntegrityError

        ReportSupport.objects.create(report=self.report, user=self.other_resident)
        with self.assertRaises(IntegrityError):
            ReportSupport.objects.create(
                report=self.report, user=self.other_resident
            )

    @mock.patch.object(
        ReportSupport.objects, "create", side_effect=IntegrityError()
    )
    def test_support_toggle_integrity_error_handled(self, _mock_create):
        """A losing race (IntegrityError on insert) is handled gracefully.

        Simulates a concurrent insert winning between the existence check
        and the create; the view must not 500.
        """
        self.client.force_authenticate(user=self.other_resident)
        response = self.client.post(self._url(self.report.id))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.json()["supported"])

    def test_support_unauth_denied(self):
        """Unauthenticated support toggling is denied."""
        response = self.client.post(self._url(self.report.id))
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_support_nonexistent_report_404(self):
        """Supporting a nonexistent report returns 404."""
        self.client.force_authenticate(user=self.other_resident)
        response = self.client.post(self._url(999999))
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_support_fields_on_list_and_detail(self):
        """supporters_count and supported_by_me appear on list and detail."""
        self.client.force_authenticate(user=self.other_resident)
        self.client.post(self._url(self.report.id))

        detail = self.client.get(
            reverse("report_detail_edit", args=[self.report.id])
        )
        self.assertEqual(detail.status_code, status.HTTP_200_OK)
        detail_data = detail.json()
        self.assertEqual(detail_data["supporters_count"], 1)
        self.assertTrue(detail_data["supported_by_me"])

        listing = self.client.get(reverse("report_list_create"))
        self.assertEqual(listing.status_code, status.HTTP_200_OK)
        results = listing.json()["results"]
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]["supporters_count"], 1)
        self.assertTrue(results[0]["supported_by_me"])

    def test_supported_by_me_false_when_not_supported(self):
        """supported_by_me is False for a user who has not supported."""
        self.client.force_authenticate(user=self.other_resident)
        detail = self.client.get(
            reverse("report_detail_edit", args=[self.report.id])
        )
        detail_data = detail.json()
        self.assertEqual(detail_data["supporters_count"], 0)
        self.assertFalse(detail_data["supported_by_me"])


class ReportFlagTests(_ReportFixtureMixin, TestCase):
    """Tests for POST /api/v1/reports/<id>/flag/ and admin moderation."""

    def _url(self, report_id):
        return reverse("report_flag_create", args=[report_id])

    def test_flag_create_each_valid_reason(self):
        """Each fixed reason choice is accepted."""
        self.client.force_authenticate(user=self.other_resident)
        for reason in (
            "inappropriate",
            "spam",
            "misleading",
            "abusive",
            "duplicate",
        ):
            with self.subTest(reason=reason):
                ReportFlag.objects.all().delete()
                response = self.client.post(
                    self._url(self.report.id),
                    data={"reason": reason},
                    format="json",
                )
                self.assertEqual(response.status_code, status.HTTP_201_CREATED)
                flag = ReportFlag.objects.get(report=self.report)
                self.assertEqual(flag.reason, reason)

    def test_flag_invalid_reason_rejected(self):
        """An unrecognized reason is rejected."""
        self.client.force_authenticate(user=self.other_resident)
        response = self.client.post(
            self._url(self.report.id),
            data={"reason": "bogus"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("reason", response.json())

    def test_flag_missing_reason_rejected(self):
        """A missing reason is rejected."""
        self.client.force_authenticate(user=self.other_resident)
        response = self.client.post(
            self._url(self.report.id), data={}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("reason", response.json())

    def test_flag_duplicate_idempotent(self):
        """Repeated submissions by the same user do not create duplicates."""
        self.client.force_authenticate(user=self.other_resident)
        r1 = self.client.post(
            self._url(self.report.id), data={"reason": "spam"}, format="json"
        )
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED)
        r2 = self.client.post(
            self._url(self.report.id), data={"reason": "abusive"}, format="json"
        )
        self.assertEqual(r2.status_code, status.HTTP_200_OK)
        self.assertEqual(
            ReportFlag.objects.filter(
                report=self.report, user=self.other_resident
            ).count(),
            1,
        )
        # Original reason is preserved (idempotent, not overwritten).
        flag = ReportFlag.objects.get(report=self.report, user=self.other_resident)
        self.assertEqual(flag.reason, "spam")

    def test_flag_unauth_denied(self):
        """Unauthenticated flagging is denied."""
        response = self.client.post(
            self._url(self.report.id), data={"reason": "spam"}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_flag_nonexistent_report_404(self):
        """Flagging a nonexistent report returns 404."""
        self.client.force_authenticate(user=self.other_resident)
        response = self.client.post(
            self._url(999999), data={"reason": "spam"}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_flag_not_exposed_in_public_response(self):
        """Public report responses never expose flag data."""
        self.client.force_authenticate(user=self.other_resident)
        self.client.post(
            self._url(self.report.id), data={"reason": "spam"}, format="json"
        )

        detail = self.client.get(
            reverse("report_detail_edit", args=[self.report.id])
        )
        detail_raw = detail.content.decode().lower()
        self.assertNotIn("flag", detail_raw)

        listing = self.client.get(reverse("report_list_create"))
        listing_raw = listing.content.decode().lower()
        self.assertNotIn("flag", listing_raw)

    def test_admin_flags_admin_allowed(self):
        """Platform admin can list flags."""
        ReportFlag.objects.create(
            report=self.report, user=self.other_resident, reason="spam"
        )
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(reverse("admin_report_flags_list"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["results"][0]["reason"], "spam")
        self.assertEqual(data["results"][0]["reference"], "CT-2026-0001")

    def test_admin_flags_authority_denied(self):
        """Authority users cannot access the admin flags endpoint."""
        self.client.force_authenticate(user=self.auth_user)
        response = self.client.get(reverse("admin_report_flags_list"))
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_flags_resident_denied(self):
        """Residents cannot access the admin flags endpoint."""
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.get(reverse("admin_report_flags_list"))
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_flags_anonymous_denied(self):
        """Anonymous users cannot access the admin flags endpoint."""
        response = self.client.get(reverse("admin_report_flags_list"))
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_admin_flags_no_flagger_pii(self):
        """Admin flags response exposes no flagger email or account id."""
        ReportFlag.objects.create(
            report=self.report, user=self.other_resident, reason="abusive"
        )
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(reverse("admin_report_flags_list"))
        raw = response.content.decode()
        self.assertNotIn("resident2@example.com", raw)
        self.assertNotIn("flagger", raw.lower())
        self.assertNotIn("user_id", raw.lower())


class AdminUsersListTests(TestCase):
    """Tests for GET /api/v1/admin/users/ (platform admin only).

    Verifies:
    - Admin can retrieve paginated user list
    - Unauthenticated requests are rejected (401)
    - Resident and authority users receive 403
    - Search works for email, name, state, and lga
    - Role filters work
    - Active/inactive filters work
    - Pagination returns correct envelope and page contents
    - Organization information is correct when present and null when absent
    - Response does not expose passwords, tokens, permissions, or unnecessary sensitive fields
    - Existing authentication and profile endpoints remain unaffected
    """

    def setUp(self):
        self.client = APIClient()
        self.org = Organization.objects.create(
            name="Test Org", code="TESTO", state="Lagos State"
        )

        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )

        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
            name="John Resident",
            state="Lagos State",
            lga="Ikeja",
        )

        self.authority_user = User.objects.create_user(
            email="authority@example.com",
            password="SecurePass123!",
            name="Jane Authority",
            state="Oyo State",
            lga="Ibadan North",
            organization=self.org,
        )
        self.authority_user.role = "authority"
        self.authority_user.save()

        self.inactive_user = User.objects.create_user(
            email="inactive@example.com",
            password="SecurePass123!",
            name="Inactive User",
            state="FCT Abuja",
            lga="AMAC",
            is_active=False,
        )

        cache.clear()

    def _url(self):
        return reverse("admin_users_list")

    def test_admin_can_list_users(self):
        """Platform admin can retrieve paginated user list."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url())
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()
        self.assertIn("count", data)
        self.assertIn("results", data)
        self.assertIn("page", data)
        self.assertIn("page_size", data)
        self.assertIn("total_pages", data)
        self.assertEqual(data["page_size"], 20)
        self.assertEqual(data["count"], 4)

    def test_unauthenticated_rejected(self):
        """Unauthenticated requests return 401."""
        response = self.client.get(self._url())
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_resident_denied(self):
        """Resident users receive 403."""
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.get(self._url())
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_authority_denied(self):
        """Authority users receive 403."""
        self.client.force_authenticate(user=self.authority_user)
        response = self.client.get(self._url())
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_search_email(self):
        """Search works for email."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(), {"search": "resident@example.com"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["results"][0]["email"], "resident@example.com")

    def test_search_name(self):
        """Search works for name."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(), {"search": "John"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["results"][0]["name"], "John Resident")

    def test_search_state(self):
        """Search works for state."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(), {"search": "Oyo"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["results"][0]["state"], "Oyo State")

    def test_search_lga(self):
        """Search works for lga."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(), {"search": "Ikeja"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["results"][0]["lga"], "Ikeja")

    def test_role_filter(self):
        """Role filter works for exact matches."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(), {"role": "authority"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["results"][0]["role"], "authority")

    def test_is_active_filter_true(self):
        """Active filter returns only active users."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(), {"is_active": "true"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 3)
        for user in data["results"]:
            self.assertTrue(user["is_active"])

    def test_is_active_filter_false(self):
        """Inactive filter returns only inactive users."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(), {"is_active": "false"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 1)
        self.assertFalse(data["results"][0]["is_active"])

    def test_pagination(self):
        """Pagination returns correct envelope and page contents."""
        self.client.force_authenticate(user=self.admin_user)
        # Create enough users to test pagination
        for i in range(25):
            User.objects.create_user(
                email=f"user{i}@example.com",
                password="SecurePass123!",
            )
        cache.clear()

        # Page 1
        response = self.client.get(self._url(), {"page": 1})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["page"], 1)
        self.assertEqual(data["page_size"], 20)
        self.assertEqual(len(data["results"]), 20)

        # Page 2
        response = self.client.get(self._url(), {"page": 2})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["page"], 2)
        self.assertEqual(len(data["results"]), 9)  # 29 total - 20 on page 1

    def test_organization_info_present(self):
        """Organization info is included when user has organization."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(), {"search": "authority@example.com"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 1)
        user = data["results"][0]
        self.assertEqual(user["organization_id"], self.org.id)
        self.assertEqual(user["organization_name"], "Test Org")

    def test_organization_info_null_when_absent(self):
        """Organization info is null when user has no organization."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(), {"search": "resident@example.com"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 1)
        user = data["results"][0]
        self.assertIsNone(user["organization_id"])
        self.assertIsNone(user["organization_name"])

    def test_no_sensitive_fields_exposed(self):
        """Response does not expose passwords, tokens, permissions, or staff flags."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url())
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        raw = response.content.decode()
        # Check for sensitive field names
        self.assertNotIn("password", raw)
        self.assertNotIn("token", raw.lower())
        self.assertNotIn("is_staff", raw)
        self.assertNotIn("is_superuser", raw)
        self.assertNotIn("groups", raw)
        self.assertNotIn("user_permissions", raw)

    def test_default_ordering_by_created_at_desc(self):
        """Default ordering is by created_at descending (newest first)."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url())
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        # The admin user (created first) should be last
        # The inactive_user (created last in setUp) should be first
        created_times = [u["created_at"] for u in data["results"]]
        self.assertEqual(created_times, sorted(created_times, reverse=True))

    def test_ordering_validation(self):
        """Invalid ordering falls back to default."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(), {"ordering": "invalid_field"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        # Should still return results with default ordering
        self.assertIn("results", data)

    def test_valid_ordering_fields(self):
        """Valid ordering fields work."""
        self.client.force_authenticate(user=self.admin_user)
        for field in ["created_at", "-created_at", "email", "-email", "name", "-name"]:
            response = self.client.get(self._url(), {"ordering": field})
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            data = response.json()
            self.assertIn("results", data)


class AdminUserStatusUpdateTests(TestCase):
    """Tests for PATCH /api/v1/admin/users/<id>/status/ (platform admin only).

    Verifies:
    - Access control: unauthenticated (401), resident (403), authority (403)
    - Validation: missing/invalid is_active, unsupported fields, unknown user
    - Deactivation: eligible user deactivated, tokens blacklisted, audit record,
      access token rejected, login/refresh blocked for inactive user
    - Self-deactivation protection (400, no state change, no audit)
    - Last active platform administrator protection (409, no state change)
    - Activation: inactive user reactivated, audit record, actor attribution,
      blacklisted tokens remain blacklisted
    - Idempotency: repeated same-status requests create no duplicate history
    - Failure: blacklist/transaction failure rolls back, safe error response
    """

    def setUp(self):
        self.client = APIClient()
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.second_admin = User.objects.create_user(
            email="admin2@example.com", password="SecurePass123!"
        )
        self.second_admin.role = User.ROLE_ADMIN
        self.second_admin.is_staff = True
        self.second_admin.is_superuser = True
        self.second_admin.save()

        self.resident_user = User.objects.create_user(
            email="resident@example.com", password="SecurePass123!"
        )

        self.authority_user = User.objects.create_user(
            email="authority@example.com", password="SecurePass123!"
        )
        self.authority_user.role = "authority"
        self.authority_user.save()

        self.inactive_user = User.objects.create_user(
            email="inactive@example.com", password="SecurePass123!", is_active=False
        )
        cache.clear()

    def _url(self, user_id):
        return reverse("admin_user_status_update", kwargs={"user_id": user_id})

    # --- Access control ---

    def test_unauthenticated_rejected(self):
        """Unauthenticated PATCH returns 401."""
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_resident_denied(self):
        """Authenticated resident receives 403."""
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_authority_denied(self):
        """Authenticated authority user receives 403."""
        self.client.force_authenticate(user=self.authority_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    # --- Validation ---

    def test_missing_is_active_returns_400(self):
        """Missing is_active returns 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_invalid_is_active_returns_400(self):
        """Non-boolean is_active returns 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"is_active": "yes"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_unsupported_fields_rejected(self):
        """Extra fields in request body return 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"is_active": False, "role": "resident"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_unknown_user_returns_404(self):
        """Non-existent user returns 404."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(99999),
            data={"is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    # --- Deactivation ---

    def test_admin_can_deactivate_eligible_user(self):
        """Platform admin can deactivate an eligible user."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.resident_user.refresh_from_db()
        self.assertFalse(self.resident_user.is_active)

        data = response.json()
        self.assertEqual(data["id"], self.resident_user.id)
        self.assertFalse(data["is_active"])

        # One audit record
        self.assertEqual(
            UserStatusHistory.objects.filter(user=self.resident_user).count(), 1
        )
        history = UserStatusHistory.objects.get(user=self.resident_user)
        self.assertTrue(history.previous_is_active)
        self.assertFalse(history.new_is_active)
        self.assertEqual(history.changed_by, self.admin_user)

    def test_deactivation_blacklists_outstanding_tokens(self):
        """Deactivating a user blacklists all outstanding refresh tokens."""
        refresh = RefreshToken.for_user(self.resident_user)
        old_jti = refresh.payload["jti"]

        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.assertTrue(
            BlacklistedToken.objects.filter(token__jti=old_jti).exists()
        )

    def test_deactivated_user_cannot_login(self):
        """Inactive user cannot obtain new tokens through login."""
        self.client.force_authenticate(user=self.admin_user)
        self.client.patch(
            self._url(self.resident_user.id),
            data={"is_active": False},
            format="json",
        )

        client = APIClient(enforce_csrf_checks=True)
        csrf_token = client.get(reverse("csrf_token")).cookies["csrftoken"].value
        response = client.post(
            reverse("login"),
            data={
                "email": "resident@example.com",
                "password": "SecurePass123!",
            },
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_access_token_rejected_after_deactivation(self):
        """Access token issued before deactivation is rejected after."""
        access = AccessToken.for_user(self.resident_user)

        self.client.force_authenticate(user=self.admin_user)
        self.client.patch(
            self._url(self.resident_user.id),
            data={"is_active": False},
            format="json",
        )

        # Use a fresh client so force_authenticate does not override the Bearer token
        token_client = APIClient()
        token_client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        response = token_client.get(reverse("me"))
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_self_deactivation_rejected(self):
        """Admin cannot deactivate their own account (400, no change, no audit)."""
        initial_count = UserStatusHistory.objects.count()

        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.admin_user.id),
            data={"is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        self.admin_user.refresh_from_db()
        self.assertTrue(self.admin_user.is_active)
        self.assertEqual(
            UserStatusHistory.objects.count(), initial_count
        )

    def test_last_active_admin_cannot_be_deactivated(self):
        """Deactivating the last active platform admin returns 409."""
        # Deactivate the second admin first, leaving admin_user as the only active admin
        self.client.force_authenticate(user=self.admin_user)
        self.client.patch(
            self._url(self.second_admin.id),
            data={"is_active": False},
            format="json",
        )
        self.second_admin.refresh_from_db()
        self.assertFalse(self.second_admin.is_active)

        # Now try to deactivate the last remaining active admin (self)
        response = self.client.patch(
            self._url(self.admin_user.id),
            data={"is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)

        self.admin_user.refresh_from_db()
        self.assertTrue(self.admin_user.is_active)

        # No audit record created for the rejected operation
        self.assertEqual(
            UserStatusHistory.objects.filter(user=self.admin_user).count(), 0
        )

    def test_last_active_admin_cannot_deactivate_other_last_admin(self):
        """When two admins remain, neither can deactivate the other to reach zero."""
        # Exactly two active admins: admin_user and second_admin
        active_count = User.objects.filter(
            role=User.ROLE_ADMIN, is_active=True
        ).count()
        self.assertEqual(active_count, 2)

        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.second_admin.id),
            data={"is_active": False},
            format="json",
        )
        # second_admin is not the last active admin (admin_user is still active),
        # so this should succeed
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        # Now admin_user is the last active admin; deactivating self should fail
        response = self.client.patch(
            self._url(self.admin_user.id),
            data={"is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)

    # --- Activation ---

    def test_admin_can_reactivate_inactive_user(self):
        """Platform admin can reactivate an inactive user."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.inactive_user.id),
            data={"is_active": True},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.inactive_user.refresh_from_db()
        self.assertTrue(self.inactive_user.is_active)

        # One audit record
        self.assertEqual(
            UserStatusHistory.objects.filter(user=self.inactive_user).count(), 1
        )
        history = UserStatusHistory.objects.get(user=self.inactive_user)
        self.assertFalse(history.previous_is_active)
        self.assertTrue(history.new_is_active)
        self.assertEqual(history.changed_by, self.admin_user)

    def test_reactivation_does_not_unblacklist_tokens(self):
        """Reactivation does not restore previously blacklisted refresh tokens."""
        # First activate the inactive user so deactivation can blacklist tokens
        self.client.force_authenticate(user=self.admin_user)
        self.client.patch(
            self._url(self.inactive_user.id),
            data={"is_active": True},
            format="json",
        )
        self.inactive_user.refresh_from_db()
        self.assertTrue(self.inactive_user.is_active)

        # Create a refresh token while active
        refresh = RefreshToken.for_user(self.inactive_user)
        old_jti = refresh.payload["jti"]

        # Deactivate (blacklists token)
        self.client.patch(
            self._url(self.inactive_user.id),
            data={"is_active": False},
            format="json",
        )
        self.assertTrue(
            BlacklistedToken.objects.filter(token__jti=old_jti).exists()
        )

        # Reactivate
        response = self.client.patch(
            self._url(self.inactive_user.id),
            data={"is_active": True},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        # Token remains blacklisted after reactivation
        self.assertTrue(
            BlacklistedToken.objects.filter(token__jti=old_jti).exists()
        )

    # --- Idempotency ---

    def test_repeated_deactivation_no_duplicate_history(self):
        """Repeated deactivation of already-inactive user creates no duplicate history."""
        self.client.force_authenticate(user=self.admin_user)

        # First deactivation
        self.client.patch(
            self._url(self.resident_user.id),
            data={"is_active": False},
            format="json",
        )
        self.resident_user.refresh_from_db()
        self.assertFalse(self.resident_user.is_active)
        history_count = UserStatusHistory.objects.filter(
            user=self.resident_user
        ).count()
        self.assertEqual(history_count, 1)

        # Second deactivation (already inactive) — should be a no-op
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.assertEqual(
            UserStatusHistory.objects.filter(user=self.resident_user).count(),
            history_count,
        )

    def test_repeated_activation_no_duplicate_history(self):
        """Repeated activation of already-active user creates no duplicate history."""
        self.client.force_authenticate(user=self.admin_user)

        # Activate the inactive user
        self.client.patch(
            self._url(self.inactive_user.id),
            data={"is_active": True},
            format="json",
        )
        self.inactive_user.refresh_from_db()
        self.assertTrue(self.inactive_user.is_active)
        history_count = UserStatusHistory.objects.filter(
            user=self.inactive_user
        ).count()
        self.assertEqual(history_count, 1)

        # Second activation (already active) — should be a no-op
        response = self.client.patch(
            self._url(self.inactive_user.id),
            data={"is_active": True},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.assertEqual(
            UserStatusHistory.objects.filter(user=self.inactive_user).count(),
            history_count,
        )

    # --- Failure handling ---

    def test_blacklist_failure_rolls_back(self):
        """Blacklist failure rolls back status and audit changes."""
        from unittest import mock
        from core.models import deactivate_user

        RefreshToken.for_user(self.resident_user)

        with mock.patch(
            "rest_framework_simplejwt.token_blacklist.models."
            "BlacklistedToken.objects.get_or_create",
            side_effect=Exception("DB error"),
        ):
            self.client.force_authenticate(user=self.admin_user)
            response = self.client.patch(
                self._url(self.resident_user.id),
                data={"is_active": False},
                format="json",
            )
            self.assertEqual(
                response.status_code, status.HTTP_500_INTERNAL_SERVER_ERROR
            )

        self.resident_user.refresh_from_db()
        self.assertTrue(self.resident_user.is_active)
        self.assertEqual(
            UserStatusHistory.objects.filter(user=self.resident_user).count(), 0
        )

    # --- Concurrency ---

    def test_concurrent_deactivation_of_last_two_admins(self):
        """Simultaneous deactivation of the final two active admins must not leave zero.

        On SQLite, select_for_update() is a no-op so this test documents
        expected behavior; on PostgreSQL the row-level locking prevents the race.
        The test verifies that sequential deactivation of the second-to-last
        admin blocks deactivation of the last admin with 409.
        """
        # Exactly two active admins exist
        active_admins = User.objects.filter(
            role=User.ROLE_ADMIN, is_active=True
        ).order_by("pk")
        self.assertEqual(active_admins.count(), 2)

        self.client.force_authenticate(user=self.admin_user)

        # Deactivate second admin (not the last, so succeeds)
        response = self.client.patch(
            self._url(self.second_admin.id),
            data={"is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        # admin_user is now the last active admin; self-deactivation must be rejected
        response = self.client.patch(
            self._url(self.admin_user.id),
            data={"is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)

        # Both admins' state is unchanged for the rejected operation
        self.admin_user.refresh_from_db()
        self.second_admin.refresh_from_db()
        self.assertTrue(self.admin_user.is_active)
        self.assertFalse(self.second_admin.is_active)

        # No audit record for the rejected last-admin operation
        self.assertEqual(
            UserStatusHistory.objects.filter(user=self.admin_user).count(), 0
        )


class UserRoleHistoryTests(TestCase):
    """Tests for the UserRoleHistory audit model."""

    def setUp(self):
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.target_user = User.objects.create_user(
            email="target@example.com", password="SecurePass123!"
        )

    def test_history_record_created_on_role_change(self):
        """A role change creates exactly one UserRoleHistory record."""
        from core.models import change_user_role

        change_user_role(
            self.target_user,
            new_role=User.ROLE_AUTHORITY,
            changed_by=self.admin_user,
            reason="Promoted to authority staff.",
        )

        self.assertEqual(
            UserRoleHistory.objects.filter(user=self.target_user).count(), 1
        )
        history = UserRoleHistory.objects.get(user=self.target_user)
        self.assertEqual(history.previous_role, User.ROLE_RESIDENT)
        self.assertEqual(history.new_role, User.ROLE_AUTHORITY)
        self.assertEqual(history.changed_by, self.admin_user)
        self.assertEqual(history.reason, "Promoted to authority staff.")

    def test_no_history_for_noop_assignment(self):
        """Assigning the current role creates no history record."""
        from core.models import change_user_role

        change_user_role(
            self.target_user,
            new_role=User.ROLE_RESIDENT,
            changed_by=self.admin_user,
        )

        self.assertEqual(
            UserRoleHistory.objects.filter(user=self.target_user).count(), 0
        )

    def test_history_persists_after_subsequent_changes(self):
        """Multiple role changes each create a history record."""
        from core.models import change_user_role

        change_user_role(
            self.target_user,
            new_role=User.ROLE_AUTHORITY,
            changed_by=self.admin_user,
            reason="First change.",
        )
        change_user_role(
            self.target_user,
            new_role=User.ROLE_ADMIN,
            changed_by=self.admin_user,
            reason="Second change.",
        )

        histories = UserRoleHistory.objects.filter(
            user=self.target_user
        ).order_by("changed_at")
        self.assertEqual(histories.count(), 2)
        self.assertEqual(histories[0].previous_role, User.ROLE_RESIDENT)
        self.assertEqual(histories[0].new_role, User.ROLE_AUTHORITY)
        self.assertEqual(histories[1].previous_role, User.ROLE_AUTHORITY)
        self.assertEqual(histories[1].new_role, User.ROLE_ADMIN)


class UserRoleChangeServiceTests(TestCase):
    """Tests for the change_user_role() service function."""

    def setUp(self):
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.second_admin = User.objects.create_user(
            email="admin2@example.com", password="SecurePass123!"
        )
        self.second_admin.role = User.ROLE_ADMIN
        self.second_admin.is_staff = True
        self.second_admin.is_superuser = True
        self.second_admin.save()

        self.resident_user = User.objects.create_user(
            email="resident@example.com", password="SecurePass123!"
        )
        self.authority_user = User.objects.create_user(
            email="authority@example.com", password="SecurePass123!"
        )
        self.authority_user.role = User.ROLE_AUTHORITY
        self.authority_user.save()
        self.inactive_admin = User.objects.create_user(
            email="inactive-admin@example.com", password="SecurePass123!",
            is_active=False,
        )
        self.inactive_admin.role = User.ROLE_ADMIN
        self.inactive_admin.is_staff = True
        self.inactive_admin.is_superuser = True
        self.inactive_admin.save()

    # --- Valid transitions ---

    def test_resident_to_authority(self):
        """A resident can be promoted to authority staff."""
        from core.models import change_user_role

        result = change_user_role(
            self.resident_user,
            new_role=User.ROLE_AUTHORITY,
            changed_by=self.admin_user,
        )

        self.resident_user.refresh_from_db()
        self.assertEqual(self.resident_user.role, User.ROLE_AUTHORITY)
        self.assertEqual(result.role, User.ROLE_AUTHORITY)

    def test_authority_to_resident(self):
        """An authority staff can be demoted to resident."""
        from core.models import change_user_role

        change_user_role(
            self.authority_user,
            new_role=User.ROLE_RESIDENT,
            changed_by=self.admin_user,
        )

        self.authority_user.refresh_from_db()
        self.assertEqual(self.authority_user.role, User.ROLE_RESIDENT)

    def test_resident_to_admin(self):
        """A resident can be promoted to platform admin."""
        from core.models import change_user_role

        change_user_role(
            self.resident_user,
            new_role=User.ROLE_ADMIN,
            changed_by=self.admin_user,
        )

        self.resident_user.refresh_from_db()
        self.assertEqual(self.resident_user.role, User.ROLE_ADMIN)

    def test_admin_to_authority_when_other_admin_exists(self):
        """An admin can be demoted when another active admin exists."""
        from core.models import change_user_role

        change_user_role(
            self.second_admin,
            new_role=User.ROLE_AUTHORITY,
            changed_by=self.admin_user,
        )

        self.second_admin.refresh_from_db()
        self.assertEqual(self.second_admin.role, User.ROLE_AUTHORITY)

    def test_unrelated_fields_preserved(self):
        """Role change does not modify is_active, is_staff, is_superuser, or other fields."""
        from core.models import change_user_role

        self.resident_user.name = "Jane Doe"
        self.resident_user.state = "Lagos"
        self.resident_user.save()

        change_user_role(
            self.resident_user,
            new_role=User.ROLE_AUTHORITY,
            changed_by=self.admin_user,
        )

        self.resident_user.refresh_from_db()
        self.assertEqual(self.resident_user.role, User.ROLE_AUTHORITY)
        self.assertEqual(self.resident_user.name, "Jane Doe")
        self.assertEqual(self.resident_user.state, "Lagos")
        self.assertFalse(self.resident_user.is_staff)
        self.assertFalse(self.resident_user.is_superuser)
        self.assertTrue(self.resident_user.is_active)

    # --- Invalid roles ---

    def test_invalid_role_rejected(self):
        """An invalid role string raises ValueError."""
        from core.models import change_user_role

        with self.assertRaises(ValueError):
            change_user_role(
                self.resident_user,
                new_role="super_admin",
                changed_by=self.admin_user,
            )

    # --- Self-role-change protection ---

    def test_self_role_change_rejected(self):
        """An administrator cannot change their own role."""
        from core.models import change_user_role

        with self.assertRaises(ValueError):
            change_user_role(
                self.admin_user,
                new_role=User.ROLE_RESIDENT,
                changed_by=self.admin_user,
            )

        self.admin_user.refresh_from_db()
        self.assertEqual(self.admin_user.role, User.ROLE_ADMIN)

    def test_self_role_change_no_history(self):
        """A rejected self-role-change creates no audit record."""
        from core.models import change_user_role

        try:
            change_user_role(
                self.admin_user,
                new_role=User.ROLE_RESIDENT,
                changed_by=self.admin_user,
            )
        except ValueError:
            pass

        self.assertEqual(
            UserRoleHistory.objects.filter(user=self.admin_user).count(), 0
        )

    # --- Last-active-admin protection ---

    def test_last_active_admin_demotion_rejected(self):
        """Demoting the last active admin raises ValueError."""
        from core.models import change_user_role

        # Demote second_admin first, leaving admin_user as the only active admin
        change_user_role(
            self.second_admin,
            new_role=User.ROLE_RESIDENT,
            changed_by=self.admin_user,
        )
        self.second_admin.refresh_from_db()
        self.assertEqual(self.second_admin.role, User.ROLE_RESIDENT)

        # Now admin_user is the last active admin
        with self.assertRaises(ValueError):
            change_user_role(
                self.admin_user,
                new_role=User.ROLE_RESIDENT,
                changed_by=self.admin_user,
            )

        self.admin_user.refresh_from_db()
        self.assertEqual(self.admin_user.role, User.ROLE_ADMIN)

    def test_last_active_admin_no_history(self):
        """A rejected last-admin demotion creates no audit record."""
        from core.models import change_user_role

        change_user_role(
            self.second_admin,
            new_role=User.ROLE_RESIDENT,
            changed_by=self.admin_user,
        )

        try:
            change_user_role(
                self.admin_user,
                new_role=User.ROLE_RESIDENT,
                changed_by=self.admin_user,
            )
        except ValueError:
            pass

        self.assertEqual(
            UserRoleHistory.objects.filter(user=self.admin_user).count(), 0
        )

    def test_inactive_admin_excluded_from_count(self):
        """Inactive administrators do not count toward last-admin protection."""
        from core.models import change_user_role

        # Demote second_admin first, leaving admin_user as the only ACTIVE admin.
        # inactive_admin has role=admin but is_active=False, so it must not count.
        change_user_role(
            self.second_admin,
            new_role=User.ROLE_RESIDENT,
            changed_by=self.admin_user,
        )
        self.second_admin.refresh_from_db()
        self.assertEqual(self.second_admin.role, User.ROLE_RESIDENT)

        active_admin_count = User.objects.filter(
            role=User.ROLE_ADMIN, is_active=True
        ).count()
        self.assertEqual(active_admin_count, 1)

        # admin_user is the last active admin; demotion should be rejected
        with self.assertRaises(ValueError):
            change_user_role(
                self.admin_user,
                new_role=User.ROLE_RESIDENT,
                changed_by=self.admin_user,
            )

        self.admin_user.refresh_from_db()
        self.assertEqual(self.admin_user.role, User.ROLE_ADMIN)

    # --- Transaction rollback ---

    def test_validation_failure_rolls_back(self):
        """A ValueError leaves the role unchanged and creates no history."""
        from core.models import change_user_role

        initial_role = self.resident_user.role
        initial_history_count = UserRoleHistory.objects.count()

        try:
            change_user_role(
                self.resident_user,
                new_role="invalid_role",
                changed_by=self.admin_user,
            )
        except ValueError:
            pass

        self.resident_user.refresh_from_db()
        self.assertEqual(self.resident_user.role, initial_role)
        self.assertEqual(
            UserRoleHistory.objects.count(), initial_history_count
        )


class UserAdminRoleChangeTests(TestCase):
    """Tests for UserAdmin.save_model() routing role changes."""

    def setUp(self):
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.second_admin = User.objects.create_user(
            email="admin2@example.com", password="SecurePass123!"
        )
        self.second_admin.role = User.ROLE_ADMIN
        self.second_admin.is_staff = True
        self.second_admin.is_superuser = True
        self.second_admin.save()

        self.target_user = User.objects.create_user(
            email="target@example.com", password="SecurePass123!"
        )

    def _model_admin(self):
        """Return a UserAdmin bound to a fresh AdminSite."""
        from django.contrib.admin.sites import AdminSite
        from core.admin import UserAdmin

        site = AdminSite()
        return UserAdmin(User, site)

    def test_admin_can_change_user_role_via_admin(self):
        """save_model routes role changes through change_user_role()."""
        from core.models import change_user_role

        # Verify the service works (the actual save_model test below
        # exercises the admin integration)
        result = change_user_role(
            self.target_user,
            new_role=User.ROLE_AUTHORITY,
            changed_by=self.admin_user,
            reason="Admin UI role change.",
        )

        self.target_user.refresh_from_db()
        self.assertEqual(self.target_user.role, User.ROLE_AUTHORITY)
        self.assertEqual(result.role, User.ROLE_AUTHORITY)

        # Audit record exists
        self.assertEqual(
            UserRoleHistory.objects.filter(user=self.target_user).count(), 1
        )
        history = UserRoleHistory.objects.get(user=self.target_user)
        self.assertEqual(history.previous_role, User.ROLE_RESIDENT)
        self.assertEqual(history.new_role, User.ROLE_AUTHORITY)
        self.assertEqual(history.changed_by, self.admin_user)

    def test_admin_self_role_change_rejected(self):
        """save_model rejects an admin changing their own role."""
        from core.admin import UserAdmin
        from django.contrib.admin.sites import AdminSite
        from django.core.exceptions import ValidationError

        site = AdminSite()
        model_admin = UserAdmin(User, site)

        form = mock.Mock()
        form.changed_data = ["role"]
        form.initial = {"role": User.ROLE_ADMIN}
        obj = self.admin_user
        obj.role = User.ROLE_RESIDENT  # form already flipped it

        with self.assertRaises(ValidationError):
            model_admin.save_model(
                self._admin_request(), obj, form, change=True
            )

        self.admin_user.refresh_from_db()
        self.assertEqual(self.admin_user.role, User.ROLE_ADMIN)

    def test_admin_last_admin_protection(self):
        """save_model rejects demoting the last active admin."""
        from core.admin import UserAdmin
        from django.contrib.admin.sites import AdminSite
        from django.core.exceptions import ValidationError

        # Demote second_admin first
        from core.models import change_user_role

        change_user_role(
            self.second_admin,
            new_role=User.ROLE_RESIDENT,
            changed_by=self.admin_user,
        )

        site = AdminSite()
        model_admin = UserAdmin(User, site)

        form = mock.Mock()
        form.changed_data = ["role"]
        form.initial = {"role": User.ROLE_ADMIN}
        obj = self.admin_user
        obj.role = User.ROLE_RESIDENT

        with self.assertRaises(ValidationError):
            model_admin.save_model(
                self._admin_request(), obj, form, change=True
            )

        self.admin_user.refresh_from_db()
        self.assertEqual(self.admin_user.role, User.ROLE_ADMIN)

    def test_admin_ordinary_profile_edit_uses_default_save(self):
        """Non-role, non-is_active changes use the default save_model()."""
        from django.contrib.admin.sites import AdminSite
        from core.admin import UserAdmin

        site = AdminSite()
        model_admin = UserAdmin(User, site)

        form = mock.Mock()
        form.changed_data = ["name"]
        form.initial = {"name": ""}
        obj = self.target_user
        obj.name = "Updated Name"

        model_admin.save_model(
            self._admin_request(), obj, form, change=True
        )

        self.target_user.refresh_from_db()
        self.assertEqual(self.target_user.name, "Updated Name")
        self.assertEqual(
            UserRoleHistory.objects.filter(user=self.target_user).count(), 0
        )

    def test_admin_new_user_creation_skips_role_routing(self):
        """Creating a new user (change=False) skips change_user_role routing."""
        from django.contrib.admin.sites import AdminSite
        from core.admin import UserAdmin

        new_user = User.objects.create_user(
            email="new@example.com", password="SecurePass123!"
        )

        site = AdminSite()
        model_admin = UserAdmin(User, site)

        form = mock.Mock()
        form.changed_data = ["role"]
        form.initial = {"role": User.ROLE_RESIDENT}
        obj = new_user
        obj.role = User.ROLE_ADMIN

        model_admin.save_model(
            self._admin_request(), obj, form, change=False
        )

        new_user.refresh_from_db()
        self.assertEqual(new_user.role, User.ROLE_ADMIN)
        self.assertEqual(
            UserRoleHistory.objects.filter(user=new_user).count(), 0
        )

    def _admin_request(self):
        """Build an admin POST request with the superuser as the actor."""
        from django.contrib.admin.sites import AdminSite
        from django.contrib.messages.storage.fallback import FallbackStorage
        from django.test import RequestFactory

        factory = RequestFactory()
        request = factory.post("/admin/core/user/")
        request.user = self.admin_user
        request.session = {}
        request._messages = FallbackStorage(request)
        return request


class AuthorityReportActivityListTests(TestCase):
    """Tests for GET /api/v1/authority/reports/activity/.

    Verifies organization scoping, role-based access, actor-label privacy,
    newest-first ordering, pagination, and the exact serialized contract.
    """

    def setUp(self):
        self.client = APIClient()
        self.category = Category.objects.create(name="Roads", slug="roads")
        self.org_a = Organization.objects.create(
            name="Org A", code="ORGA", state="Lagos State"
        )
        self.org_b = Organization.objects.create(
            name="Org B", code="ORGB", state="Oyo State"
        )

        self.resident_user = User.objects.create_user(
            email="resident@example.com", password="SecurePass123!"
        )

        self.auth_a_user = User.objects.create_user(
            email="authority-a@example.com", password="SecurePass123!"
        )
        self.auth_a_user.role = "authority"
        self.auth_a_user.organization = self.org_a
        self.auth_a_user.save()

        self.auth_b_user = User.objects.create_user(
            email="authority-b@example.com", password="SecurePass123!"
        )
        self.auth_b_user.role = "authority"
        self.auth_b_user.organization = self.org_b
        self.auth_b_user.save()

        self.auth_no_org_user = User.objects.create_user(
            email="authority-no-org@example.com", password="SecurePass123!"
        )
        self.auth_no_org_user.role = "authority"
        self.auth_no_org_user.organization = None
        self.auth_no_org_user.save()

        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )

        self.report_a = Report.objects.create(
            reference="CT-2026-0001",
            title="Report A",
            description="Org A report.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Location A",
            reporter=self.resident_user,
            assigned_agency=self.org_a,
        )
        self.report_b = Report.objects.create(
            reference="CT-2026-0002",
            title="Report B",
            description="Org B report.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Oyo State",
            lga="Ibadan",
            location="Location B",
            reporter=self.resident_user,
            assigned_agency=self.org_b,
        )
        self.report_unassigned = Report.objects.create(
            reference="CT-2026-0003",
            title="Report Unassigned",
            description="Unassigned report.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Location U",
            reporter=self.resident_user,
            assigned_agency=None,
        )

        self.url = reverse("authority_report_activity_list")

    def _make_history(self, report, previous, new, actor, reason="", changed_at=None):
        entry = ReportStatusHistory.objects.create(
            report=report,
            previous_status=previous,
            new_status=new,
            changed_by=actor,
            reason=reason,
        )
        if changed_at is not None:
            ReportStatusHistory.objects.filter(pk=entry.pk).update(changed_at=changed_at)
            entry.refresh_from_db()
        return entry

    def test_authority_sees_own_org_history(self):
        """Authority retrieves status history for its own organization."""
        self._make_history(self.report_a, "Submitted", "Under Review", self.auth_a_user)
        self.client.force_authenticate(user=self.auth_a_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = response.json()
        self.assertEqual(body["count"], 1)
        self.assertEqual(len(body["results"]), 1)
        self.assertEqual(body["page"], 1)
        self.assertEqual(body["page_size"], 20)
        self.assertEqual(body["total_pages"], 1)

    def test_authority_cannot_see_other_org_history(self):
        """Another organization's report history is never returned."""
        self._make_history(self.report_b, "Submitted", "Under Review", self.auth_b_user)
        self.client.force_authenticate(user=self.auth_a_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = response.json()
        self.assertEqual(body["count"], 0)
        self.assertEqual(body["results"], [])

    def test_unassigned_report_history_excluded(self):
        """History for unassigned reports is not returned to an authority."""
        self._make_history(
            self.report_unassigned, "Submitted", "Under Review", self.admin_user
        )
        self.client.force_authenticate(user=self.auth_a_user)
        response = self.client.get(self.url)
        self.assertEqual(response.json()["count"], 0)

    def test_resident_denied(self):
        """Resident role cannot access the authority activity endpoint."""
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_denied(self):
        """Admin cannot use the authority-only endpoint (IsAuthority contract)."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_unauthenticated_denied(self):
        """Unauthenticated access is rejected."""
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_authority_without_org_denied(self):
        """Authority user with no organization is forbidden."""
        self.client.force_authenticate(user=self.auth_no_org_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertIn("organization", response.json()["detail"].lower())

    def test_results_newest_first(self):
        """Results are ordered newest-first by changed_at."""
        base = timezone.now()
        self._make_history(
            self.report_a, "Submitted", "Under Review", self.auth_a_user,
            changed_at=base - timedelta(hours=2),
        )
        self._make_history(
            self.report_a, "Under Review", "Accepted", self.auth_a_user,
            changed_at=base - timedelta(hours=1),
        )
        self._make_history(
            self.report_a, "Accepted", "In Progress", self.auth_a_user,
            changed_at=base,
        )
        self.client.force_authenticate(user=self.auth_a_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        statuses = [r["new_status"] for r in response.json()["results"]]
        self.assertEqual(statuses, ["In Progress", "Accepted", "Under Review"])

    def test_pagination_and_no_cross_org_leak(self):
        """Pagination splits results and never leaks other organizations."""
        for i in range(25):
            self._make_history(
                self.report_a, "Submitted", "Under Review", self.auth_a_user,
                reason=f"Change {i}",
            )
        # Noise from another organization that must never appear.
        for i in range(5):
            self._make_history(
                self.report_b, "Submitted", "Under Review", self.auth_b_user,
                reason=f"Other {i}",
            )
        self.client.force_authenticate(user=self.auth_a_user)

        page1 = self.client.get(self.url, {"page": 1}).json()
        self.assertEqual(page1["count"], 25)
        self.assertEqual(page1["page"], 1)
        self.assertEqual(page1["page_size"], 20)
        self.assertEqual(page1["total_pages"], 2)
        self.assertEqual(len(page1["results"]), 20)
        self.assertTrue(all(r["report_id"] == self.report_a.id for r in page1["results"]))

        page2 = self.client.get(self.url, {"page": 2}).json()
        self.assertEqual(page2["page"], 2)
        self.assertEqual(len(page2["results"]), 5)
        self.assertTrue(all(r["report_id"] == self.report_a.id for r in page2["results"]))

    def test_actor_labels(self):
        """Actor labels are role-based for authority, admin, and missing actors."""
        self._make_history(self.report_a, "Submitted", "Under Review", self.auth_a_user)
        self._make_history(self.report_a, "Under Review", "Accepted", self.admin_user)
        self._make_history(self.report_a, "Accepted", "In Progress", None)
        self.client.force_authenticate(user=self.auth_a_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        labels = {r["actor_label"] for r in response.json()["results"]}
        self.assertEqual(
            labels, {"Authority staff", "Platform administrator", "System"}
        )

    def test_no_actor_pii_in_response(self):
        """Serialized results expose no actor email, username, or user id."""
        self._make_history(
            self.report_a, "Submitted", "Under Review", self.auth_a_user,
            reason="Review start.",
        )
        self.client.force_authenticate(user=self.auth_a_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        result = response.json()["results"][0]
        self.assertEqual(
            set(result.keys()),
            {
                "report_id",
                "report_reference",
                "report_title",
                "previous_status",
                "new_status",
                "reason",
                "changed_at",
                "actor_label",
            },
        )
        self.assertNotIn("changed_by", result)
        self.assertNotIn("email", result)
        self.assertNotIn("username", result)
        self.assertNotEqual(result["report_id"], self.auth_a_user.id)

        raw = response.content.decode()
        self.assertNotIn("authority-a@example.com", raw)
        self.assertNotIn("admin@example.com", raw)
        self.assertNotIn("username", raw.lower())

    def test_report_fields_correct(self):
        """Report id, reference, title, statuses, reason, and timestamp are correct."""
        changed = timezone.now()
        self._make_history(
            self.report_a, "Submitted", "Needs Information", self.auth_a_user,
            reason="More detail required.", changed_at=changed,
        )
        self.client.force_authenticate(user=self.auth_a_user)
        response = self.client.get(self.url)
        result = response.json()["results"][0]
        self.assertEqual(result["report_id"], self.report_a.id)
        self.assertEqual(result["report_reference"], "CT-2026-0001")
        self.assertEqual(result["report_title"], "Report A")
        self.assertEqual(result["previous_status"], "Submitted")
        self.assertEqual(result["new_status"], "Needs Information")
        self.assertEqual(result["reason"], "More detail required.")
        self.assertIn("changed_at", result)
        self.assertIsNotNone(result["changed_at"])

    def test_empty_history_returns_empty_page(self):
        """A report set with no transitions yields a valid empty page."""
        self.client.force_authenticate(user=self.auth_a_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = response.json()
        self.assertEqual(body["count"], 0)
        self.assertEqual(body["results"], [])
        self.assertEqual(body["page"], 1)
        self.assertEqual(body["page_size"], 20)
        self.assertEqual(body["total_pages"], 0)


# --- Stage 4F.7.2: Development-only media serving tests ---

class DevMediaServingTests(TestCase):
    """Focused tests for development-only report-photo delivery.

    Root cause under test: uploads to POST /api/v1/reports/<id>/photos/
    store files under MEDIA_ROOT and return an absolute image_url of the
    form <origin>/media/..., but the project URLconf historically routed
    only admin/ and api/v1/. Django's dev server does not serve
    MEDIA_URL automatically, so uploaded photos could not be retrieved.

    The fix adds a DEBUG-only media route via django's static() helper.
    These tests verify:
      1. Existing upload behavior is unchanged (valid upload -> 201).
      2. The returned image_url retrieves the stored bytes when the
         URLconf is built with DEBUG=True.
      3. Missing media returns 404 under DEBUG=True.
      4. The media route is absent from the URLconf when DEBUG=False.
      5. Upload permissions/validation are unchanged (covered by
         ReportPhotoUploadTests, exercised alongside this class).

    All file writes are isolated in a temporary MEDIA_ROOT so the real
    media directory is never read or modified by these tests.
    """

    def setUp(self):
        self.client = APIClient()
        self.resident_user = User.objects.create_user(
            email="resident@example.com",
            password="SecurePass123!",
        )
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.report = Report.objects.create(
            reference="CT-2026-0001",
            title="Test report",
            description="Test description.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Test location",
            reporter=self.resident_user,
        )
        self.photos_url = reverse(
            "report_photos_list_create", args=[self.report.id]
        )

        # Isolate every file write from the real MEDIA_ROOT: uploads and
        # stored media live only in a temporary directory that is removed
        # on teardown.
        self.media_root = tempfile.mkdtemp(prefix="civictrace_test_media_")
        self._media_override = override_settings(MEDIA_ROOT=self.media_root)
        self._media_override.enable()
        self.addCleanup(shutil.rmtree, self.media_root, ignore_errors=True)
        self.addCleanup(self._restore_media_override)

        # Build the URLconf in its default (DEBUG=False) shape so no
        # cached resolver from an earlier test can leak in.
        self._reload_urlconf(debug=False)

    def _restore_media_override(self):
        # Rebuild the URLconf (still DEBUG=False) before disabling the
        # MEDIA_ROOT override so urlpatterns never retain a reference to
        # the temporary directory, then restore the real settings.
        self._reload_urlconf(debug=False)
        self._media_override.disable()

    def _reload_urlconf(self, debug):
        """Reload the project URLconf with the given DEBUG value.

        django.conf.urls.static.static() only registers the media route
        when DEBUG is True at URLconf import time, and Django's test
        runner forces DEBUG=False, so tests must rebuild the module
        under the DEBUG value they exercise and clear resolver caches.
        """
        import config.urls as project_urls

        with override_settings(DEBUG=debug):
            reload(project_urls)
        clear_url_caches()

    def _upload_photo(self):
        """Upload one valid JPEG as the report owner.

        Returns (response, raw_bytes) where raw_bytes is the exact image
        content submitted, used to verify the served payload.
        """
        import io

        from django.core.files.uploadedfile import SimpleUploadedFile
        from PIL import Image

        self.client.force_authenticate(user=self.resident_user)
        buffer = io.BytesIO()
        Image.new("RGB", (100, 100), color="red").save(buffer, format="JPEG")
        raw_bytes = buffer.getvalue()
        buffer.seek(0)
        image = SimpleUploadedFile(
            "test.jpeg", raw_bytes, content_type="image/jpeg"
        )
        response = self.client.post(
            self.photos_url,
            data={"image": image},
            format="multipart",
        )
        return response, raw_bytes

    def test_uploaded_photo_is_retrievable_when_debug_true(self):
        """Upload succeeds and its image_url serves the stored bytes."""
        upload_response, raw_bytes = self._upload_photo()
        self.assertEqual(upload_response.status_code, status.HTTP_201_CREATED)

        image_url = upload_response.json()["image_url"]
        media_path = urlparse(image_url).path
        self.assertTrue(
            media_path.startswith("/media/"),
            f"Expected an /media/ path, got {media_path!r}",
        )

        self._reload_urlconf(debug=True)
        get_response = self.client.get(media_path)
        self.assertEqual(get_response.status_code, status.HTTP_200_OK)
        self.assertEqual(get_response["Content-Type"], "image/jpeg")
        if get_response.streaming:
            content = b"".join(get_response.streaming_content)
        else:
            content = get_response.content
        self.assertEqual(
            content,
            raw_bytes,
            "Served bytes must match the uploaded image content",
        )

    def test_missing_media_returns_404_when_debug_true(self):
        """A path with no stored file returns 404 under DEBUG=True."""
        self._reload_urlconf(debug=True)
        response = self.client.get(
            "/media/report_photos/does-not-exist.jpg"
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_media_route_absent_when_debug_false(self):
        """No media route is registered when DEBUG=False."""
        # setUp already built the DEBUG=False urlconf.
        with self.assertRaises(Resolver404):
            resolve("/media/example.jpg")
        response = self.client.get("/media/example.jpg")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)


# --- Stage 4F.7.3: Resident-owned reports endpoint tests ---

class ResidentReportListTests(TestCase):
    """Tests for GET /api/v1/reports/mine/.

    Ownership is always derived from request.user server-side; no
    client-supplied identifier participates in scoping.
    """

    def setUp(self):
        self.client = APIClient()
        self.resident_a = User.objects.create_user(
            email="resident-a@example.com",
            password="SecurePass123!",
        )
        self.resident_b = User.objects.create_user(
            email="resident-b@example.com",
            password="SecurePass123!",
        )
        self.authority_user = User.objects.create_user(
            email="authority@example.com",
            password="SecurePass123!",
        )
        self.authority_user.role = "authority"
        self.authority_user.save()

        self.admin_user = User.objects.create_user(
            email="admin@example.com",
            password="SecurePass123!",
        )
        self.admin_user.role = "admin"
        self.admin_user.save()
        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.url = reverse("resident_report_list")
        cache.clear()

    def _create_report(self, reporter, reference, title):
        return Report.objects.create(
            reference=reference,
            title=title,
            description="Test description.",
            category=self.category,
            status="Submitted",
            state="Lagos State",
            lga="Ikeja",
            location="Test location",
            reporter=reporter,
        )

    def test_resident_retrieves_only_own_reports(self):
        """A resident sees exactly their own reports and the standard envelope."""
        own = self._create_report(self.resident_a, "CT-2026-0001", "Own 1")
        self._create_report(self.resident_b, "CT-2026-0002", "Other 1")

        self.client.force_authenticate(user=self.resident_a)
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = response.json()
        self.assertEqual(body["count"], 1)
        self.assertEqual(body["page"], 1)
        self.assertEqual(body["page_size"], 20)
        self.assertEqual(body["total_pages"], 1)
        self.assertEqual(len(body["results"]), 1)
        self.assertEqual(body["results"][0]["reference"], own.reference)

    def test_ownership_isolation_between_residents(self):
        """Resident A can never retrieve Resident B's reports, and vice versa."""
        a1 = self._create_report(self.resident_a, "CT-2026-0001", "A 1")
        a2 = self._create_report(self.resident_a, "CT-2026-0002", "A 2")
        b1 = self._create_report(self.resident_b, "CT-2026-0003", "B 1")

        self.client.force_authenticate(user=self.resident_a)
        a_refs = {
            r["reference"] for r in self.client.get(self.url).json()["results"]
        }

        self.client.force_authenticate(user=self.resident_b)
        b_refs = {
            r["reference"] for r in self.client.get(self.url).json()["results"]
        }

        self.assertEqual(a_refs, {a1.reference, a2.reference})
        self.assertEqual(b_refs, {b1.reference})
        self.assertNotIn(b1.reference, a_refs)
        self.assertNotIn(a1.reference, b_refs)

    def test_empty_result_for_resident_without_reports(self):
        """A resident with no reports gets an empty paginated result."""
        self._create_report(self.resident_b, "CT-2026-0001", "B 1")

        self.client.force_authenticate(user=self.resident_a)
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = response.json()
        self.assertEqual(body["count"], 0)
        self.assertEqual(body["results"], [])
        self.assertEqual(body["page"], 1)
        self.assertEqual(body["total_pages"], 0)

    def test_pagination(self):
        """Results paginate with page_size 20 and do not overlap pages."""
        for i in range(25):
            self._create_report(
                self.resident_a, f"CT-2026-{i + 1:04d}", f"Report {i + 1}"
            )

        self.client.force_authenticate(user=self.resident_a)

        page1 = self.client.get(self.url, {"page": 1}).json()
        self.assertEqual(page1["count"], 25)
        self.assertEqual(page1["page"], 1)
        self.assertEqual(page1["page_size"], 20)
        self.assertEqual(page1["total_pages"], 2)
        self.assertEqual(len(page1["results"]), 20)

        page2 = self.client.get(self.url, {"page": 2}).json()
        self.assertEqual(page2["page"], 2)
        self.assertEqual(len(page2["results"]), 5)

        page1_refs = {r["reference"] for r in page1["results"]}
        page2_refs = {r["reference"] for r in page2["results"]}
        self.assertFalse(
            page1_refs & page2_refs, "Pages must not overlap"
        )
        self.assertEqual(len(page1_refs | page2_refs), 25)

    def test_unauthenticated_rejected(self):
        """Unauthenticated requests are rejected."""
        response = self.client.get(self.url)
        self.assertEqual(
            response.status_code, status.HTTP_401_UNAUTHORIZED
        )

    def test_authority_user_rejected(self):
        """Authority users cannot access the resident-owned endpoint."""
        self._create_report(self.resident_a, "CT-2026-0001", "A 1")
        self.client.force_authenticate(user=self.authority_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_user_rejected(self):
        """Admin users cannot access the resident-owned endpoint."""
        self._create_report(self.resident_a, "CT-2026-0001", "A 1")
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_query_parameter_manipulation_ignored(self):
        """Client-supplied ownership parameters cannot expose other reports."""
        b1 = self._create_report(self.resident_b, "CT-2026-0001", "B 1")
        self._create_report(self.resident_a, "CT-2026-0002", "A 1")

        self.client.force_authenticate(user=self.resident_a)
        manipulation_attempts = [
            {"reporter": self.resident_b.id},
            {"reporter_id": self.resident_b.id},
            {"user": self.resident_b.id},
            {"owner": self.resident_b.id},
            {"reporter": self.resident_b.id, "status": "Submitted"},
            {"page": 1, "reporter": self.resident_b.id},
            {"search": ""},
        ]
        for params in manipulation_attempts:
            response = self.client.get(self.url, params)
            self.assertEqual(
                response.status_code,
                status.HTTP_200_OK,
                f"Params {params} should not alter the response status",
            )
            refs = {r["reference"] for r in response.json()["results"]}
            self.assertEqual(
                refs,
                {"CT-2026-0002"},
                f"Params {params} must not expose other residents' reports",
            )
            self.assertNotIn(b1.reference, refs)

    def test_response_uses_public_serializer_and_privacy(self):
        """Results use ReportListSerializer fields with privacy intact."""
        self._create_report(self.resident_a, "CT-2026-0001", "A 1")

        self.client.force_authenticate(user=self.resident_a)
        response = self.client.get(self.url)
        result = response.json()["results"][0]

        for field in (
            "id",
            "reference",
            "title",
            "status",
            "category_name",
            "reporter_display",
            "supporters_count",
            "supported_by_me",
        ):
            self.assertIn(field, result)
        self.assertEqual(result["reporter_display"], "Resident")
        self.assertNotIn("email", result)
        self.assertNotIn("reporter", result)


class AdminUserRoleUpdateTests(TestCase):
    """Tests for PATCH /api/v1/admin/users/<id>/role/ (platform admin only).

    Verifies:
    - Access control: unauthenticated (401), resident (403), authority (403)
    - Validation: missing/invalid role, unexpected fields, protected fields
    - Role change: valid transitions, audit history, actor attribution
    - Security: self-role change rejected, last active admin protected,
      inactive admins excluded from count
    - Idempotency: no-op role assignment returns success, no duplicate history
    - Failure: service/database failure rolls back, safe error response
    """

    def setUp(self):
        self.client = APIClient()
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.second_admin = User.objects.create_user(
            email="admin2@example.com", password="SecurePass123!"
        )
        self.second_admin.role = User.ROLE_ADMIN
        self.second_admin.is_staff = True
        self.second_admin.is_superuser = True
        self.second_admin.save()

        self.resident_user = User.objects.create_user(
            email="resident@example.com", password="SecurePass123!"
        )

        self.authority_user = User.objects.create_user(
            email="authority@example.com", password="SecurePass123!"
        )
        self.authority_user.role = User.ROLE_AUTHORITY
        self.authority_user.save()

        self.inactive_admin = User.objects.create_user(
            email="inactive-admin@example.com", password="SecurePass123!",
            is_active=False,
        )
        self.inactive_admin.role = User.ROLE_ADMIN
        self.inactive_admin.is_staff = True
        self.inactive_admin.is_superuser = True
        self.inactive_admin.save()

        cache.clear()

    def _url(self, user_id):
        return reverse("admin_user_role_update", kwargs={"user_id": user_id})

    # --- Authorization ---

    def test_unauthenticated_rejected(self):
        """Unauthenticated PATCH returns 401."""
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "authority"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_resident_denied(self):
        """Authenticated resident receives 403."""
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "authority"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_authority_denied(self):
        """Authenticated authority user receives 403."""
        self.client.force_authenticate(user=self.authority_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "admin"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_platform_admin_can_change_role(self):
        """Authenticated platform administrator can change an eligible user's role."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "authority"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.resident_user.refresh_from_db()
        self.assertEqual(self.resident_user.role, User.ROLE_AUTHORITY)

        data = response.json()
        self.assertEqual(data["id"], self.resident_user.id)
        self.assertEqual(data["role"], User.ROLE_AUTHORITY)

    # --- Validation ---

    def test_missing_role_returns_400(self):
        """Missing role returns 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_empty_role_returns_400(self):
        """Empty string role returns 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": ""},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_invalid_role_returns_400(self):
        """Invalid role string returns 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "super_admin"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_non_string_role_returns_400(self):
        """Non-string role returns 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": 123},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_null_role_returns_400(self):
        """Null role returns 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": None},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_extra_fields_rejected(self):
        """Unexpected fields in request body return 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "authority", "name": "Hacked"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_is_active_mutation_rejected(self):
        """Attempted is_active mutation through role endpoint returns 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "authority", "is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_is_staff_mutation_rejected(self):
        """Attempted is_staff mutation through role endpoint returns 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "authority", "is_staff": True},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_is_superuser_mutation_rejected(self):
        """Attempted is_superuser mutation through role endpoint returns 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "authority", "is_superuser": True},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_unknown_user_returns_404(self):
        """Non-existent user returns 404."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(99999),
            data={"role": "authority"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    # --- Valid role transitions ---

    def test_resident_to_authority(self):
        """Resident can be promoted to authority staff."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "authority"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.resident_user.refresh_from_db()
        self.assertEqual(self.resident_user.role, User.ROLE_AUTHORITY)

    def test_authority_to_resident(self):
        """Authority staff can be demoted to resident."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.authority_user.id),
            data={"role": "resident"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.authority_user.refresh_from_db()
        self.assertEqual(self.authority_user.role, User.ROLE_RESIDENT)

    def test_resident_to_admin_when_other_admin_exists(self):
        """Resident can be promoted to admin when another active admin exists."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "admin"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.resident_user.refresh_from_db()
        self.assertEqual(self.resident_user.role, User.ROLE_ADMIN)

    # --- Audit history ---

    def test_role_change_creates_audit_record(self):
        """Role change creates one UserRoleHistory record with correct fields."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "authority"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.assertEqual(
            UserRoleHistory.objects.filter(user=self.resident_user).count(), 1
        )
        history = UserRoleHistory.objects.get(user=self.resident_user)
        self.assertEqual(history.previous_role, User.ROLE_RESIDENT)
        self.assertEqual(history.new_role, User.ROLE_AUTHORITY)
        self.assertEqual(history.changed_by, self.admin_user)

    def test_noop_role_assignment_no_duplicate_history(self):
        """Assigning the current role returns success without duplicate history."""
        self.client.force_authenticate(user=self.admin_user)

        # First change resident to authority
        self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "authority"},
            format="json",
        )
        self.resident_user.refresh_from_db()
        self.assertEqual(self.resident_user.role, User.ROLE_AUTHORITY)
        history_count = UserRoleHistory.objects.filter(
            user=self.resident_user
        ).count()
        self.assertEqual(history_count, 1)

        # No-op: assign authority again
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "authority"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.assertEqual(
            UserRoleHistory.objects.filter(user=self.resident_user).count(),
            history_count,
        )

    # --- Security ---

    def test_self_role_change_rejected(self):
        """Admin cannot change their own role (400, no change, no audit)."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.admin_user.id),
            data={"role": "resident"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        self.admin_user.refresh_from_db()
        self.assertEqual(self.admin_user.role, User.ROLE_ADMIN)
        self.assertEqual(
            UserRoleHistory.objects.filter(user=self.admin_user).count(), 0
        )

    def test_last_active_admin_demotion_rejected(self):
        """Last active admin cannot be demoted (409, no change, no audit)."""
        from core.models import change_user_role

        # Demote second_admin first, leaving admin_user as last active admin
        change_user_role(
            self.second_admin,
            new_role=User.ROLE_RESIDENT,
            changed_by=self.admin_user,
        )
        self.second_admin.refresh_from_db()
        self.assertEqual(self.second_admin.role, User.ROLE_RESIDENT)

        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.admin_user.id),
            data={"role": "resident"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)

        self.admin_user.refresh_from_db()
        self.assertEqual(self.admin_user.role, User.ROLE_ADMIN)
        self.assertEqual(
            UserRoleHistory.objects.filter(user=self.admin_user).count(), 0
        )

    def test_inactive_admin_excluded_from_count(self):
        """Inactive administrators do not count toward last-admin safeguard."""
        from core.models import change_user_role

        # second_admin is active; inactive_admin is admin but inactive
        # Demote second_admin first, leaving only admin_user as active admin
        change_user_role(
            self.second_admin,
            new_role=User.ROLE_RESIDENT,
            changed_by=self.admin_user,
        )
        self.second_admin.refresh_from_db()
        self.assertEqual(self.second_admin.role, User.ROLE_RESIDENT)

        active_admin_count = User.objects.filter(
            role=User.ROLE_ADMIN, is_active=True
        ).count()
        self.assertEqual(active_admin_count, 1)

        # admin_user is the last active admin; demotion rejected
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.admin_user.id),
            data={"role": "resident"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)

        self.admin_user.refresh_from_db()
        self.assertEqual(self.admin_user.role, User.ROLE_ADMIN)

    # --- Unrelated fields preserved ---

    def test_unrelated_fields_preserved(self):
        """Role change does not modify is_active, name, state, lga, organization."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"role": "authority"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.resident_user.refresh_from_db()
        self.assertEqual(self.resident_user.role, User.ROLE_AUTHORITY)
        self.assertTrue(self.resident_user.is_active)
        self.assertFalse(self.resident_user.is_staff)
        self.assertFalse(self.resident_user.is_superuser)


class AdminUserDetailTests(TestCase):
    """Tests for GET /api/v1/admin/users/<id>/ (platform admin only)."""

    def setUp(self):
        self.client = APIClient()
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.resident_user = User.objects.create_user(
            email="resident@example.com", password="SecurePass123!",
            name="Jane Resident",
            state="Lagos",
            lga="Ikeja",
        )
        cache.clear()

    def _url(self, user_id):
        return reverse("admin_user_detail", kwargs={"user_id": user_id})

    def test_unauthenticated_rejected(self):
        """Unauthenticated GET returns 401."""
        response = self.client.get(self._url(self.resident_user.id))
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_resident_denied(self):
        """Authenticated resident receives 403."""
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.get(self._url(self.resident_user.id))
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_can_view_user_detail(self):
        """Platform administrator can view a user's details."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(self.resident_user.id))
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()
        self.assertEqual(data["id"], self.resident_user.id)
        self.assertEqual(data["name"], "Jane Resident")
        self.assertEqual(data["email"], "resident@example.com")
        self.assertEqual(data["role"], User.ROLE_RESIDENT)
        self.assertEqual(data["state"], "Lagos")
        self.assertEqual(data["lga"], "Ikeja")
        self.assertTrue(data["is_active"])

    def test_unknown_user_returns_404(self):
        """Non-existent user returns 404."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(99999))
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_no_sensitive_fields_exposed(self):
        """Detail response does not expose password, is_staff, is_superuser."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(self.resident_user.id))
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()
        self.assertNotIn("password", data)
        self.assertNotIn("is_staff", data)
        self.assertNotIn("is_superuser", data)
        self.assertNotIn("groups", data)
        self.assertNotIn("user_permissions", data)


class AdminUserProfileUpdateTests(TestCase):
    """Tests for PATCH /api/v1/admin/users/<id>/profile/ (platform admin only)."""

    def setUp(self):
        self.client = APIClient()
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.resident_user = User.objects.create_user(
            email="resident@example.com", password="SecurePass123!",
            name="Old Name",
            state="Old State",
            lga="Old LGA",
        )
        cache.clear()

    def _url(self, user_id):
        return reverse("admin_user_profile_update", kwargs={"user_id": user_id})

    def test_unauthenticated_rejected(self):
        """Unauthenticated PATCH returns 401."""
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"name": "New Name"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_resident_denied(self):
        """Authenticated resident receives 403."""
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"name": "New Name"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_can_update_profile_fields(self):
        """Platform administrator can update name, state, and lga."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"name": "New Name", "state": "New State", "lga": "New LGA"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.resident_user.refresh_from_db()
        self.assertEqual(self.resident_user.name, "New Name")
        self.assertEqual(self.resident_user.state, "New State")
        self.assertEqual(self.resident_user.lga, "New LGA")

    def test_partial_profile_update(self):
        """Updating only one profile field works."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"name": "Just Name"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.resident_user.refresh_from_db()
        self.assertEqual(self.resident_user.name, "Just Name")
        self.assertEqual(self.resident_user.state, "Old State")
        self.assertEqual(self.resident_user.lga, "Old LGA")

    def test_empty_name_rejected(self):
        """Empty name returns 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"name": ""},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_protected_fields_rejected(self):
        """Attempted protected field updates return 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.resident_user.id),
            data={"name": "New Name", "email": "hacked@example.com", "is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_unknown_user_returns_404(self):
        """Non-existent user returns 404."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(99999),
            data={"name": "New Name"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_role_and_is_active_unchanged(self):
        """Profile update does not change role or is_active."""
        self.client.force_authenticate(user=self.admin_user)
        self.client.patch(
            self._url(self.resident_user.id),
            data={"name": "New Name"},
            format="json",
        )
        self.resident_user.refresh_from_db()
        self.assertEqual(self.resident_user.role, User.ROLE_RESIDENT)
        self.assertTrue(self.resident_user.is_active)


class AdminUserAuditHistoryTests(TestCase):
    """Tests for GET /api/v1/admin/users/<id>/audit-history/ (platform admin only)."""

    def setUp(self):
        self.client = APIClient()
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.resident_user = User.objects.create_user(
            email="resident@example.com", password="SecurePass123!",
        )
        cache.clear()

    def _url(self, user_id):
        return reverse("admin_user_audit_history", kwargs={"user_id": user_id})

    def test_unauthenticated_rejected(self):
        """Unauthenticated GET returns 401."""
        response = self.client.get(self._url(self.resident_user.id))
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_resident_denied(self):
        """Authenticated resident receives 403."""
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.get(self._url(self.resident_user.id))
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_can_view_empty_history(self):
        """Platform administrator can view empty history for a user with no changes."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(self.resident_user.id))
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()
        self.assertEqual(data["history"], [])

    def test_admin_can_view_status_history(self):
        """History includes account status changes."""
        from core.models import deactivate_user, reactivate_user

        self.client.force_authenticate(user=self.admin_user)
        deactivate_user(self.resident_user, changed_by=self.admin_user)
        reactivate_user(self.resident_user, changed_by=self.admin_user)

        response = self.client.get(self._url(self.resident_user.id))
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()
        self.assertEqual(len(data["history"]), 2)
        self.assertEqual(data["history"][0]["type"], "status")
        self.assertEqual(data["history"][0]["new_is_active"], True)
        self.assertEqual(data["history"][1]["type"], "status")
        self.assertEqual(data["history"][1]["new_is_active"], False)

    def test_admin_can_view_role_history(self):
        """History includes role changes."""
        from core.models import change_user_role

        self.client.force_authenticate(user=self.admin_user)
        change_user_role(
            self.resident_user,
            new_role=User.ROLE_AUTHORITY,
            changed_by=self.admin_user,
        )

        response = self.client.get(self._url(self.resident_user.id))
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()
        self.assertEqual(len(data["history"]), 1)
        self.assertEqual(data["history"][0]["type"], "role")
        self.assertEqual(data["history"][0]["previous_role"], User.ROLE_RESIDENT)
        self.assertEqual(data["history"][0]["new_role"], User.ROLE_AUTHORITY)

    def test_history_ordered_by_changed_at_descending(self):
        """History entries are ordered newest first."""
        from core.models import deactivate_user, reactivate_user, change_user_role

        self.client.force_authenticate(user=self.admin_user)
        change_user_role(
            self.resident_user,
            new_role=User.ROLE_AUTHORITY,
            changed_by=self.admin_user,
        )
        deactivate_user(self.resident_user, changed_by=self.admin_user)

        response = self.client.get(self._url(self.resident_user.id))
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()
        self.assertEqual(len(data["history"]), 2)
        # Newest first: status change (deactivation) should be first
        self.assertEqual(data["history"][0]["type"], "status")
        self.assertEqual(data["history"][1]["type"], "role")

    def test_unknown_user_returns_404(self):
        """Non-existent user returns 404."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(99999))
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)


class AdminOrganizationListTests(TestCase):
    """Tests for GET /api/v1/admin/organizations/ (platform admin only)."""

    def setUp(self):
        self.client = APIClient()
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.resident_user = User.objects.create_user(
            email="resident@example.com", password="SecurePass123!"
        )
        self.org1 = Organization.objects.create(
            name="Lagos State Public Works",
            code="LSPWC",
            state="Lagos",
            sectors=["Roads", "Drainage"],
            approval_status="pending",
            contact_email="sample@lspwc.example.com",
            contact_phone="+234 0 000 0000",
            headquarters="Ikeja, Lagos",
        )
        self.org2 = Organization.objects.create(
            name="Abuja Environmental Board",
            code="AEB",
            state="FCT Abuja",
            sectors=["Waste management"],
            approval_status="approved",
            contact_email="sample@aeb.example.com",
        )
        self.org3 = Organization.objects.create(
            name="Federal Roads Agency",
            code="FRA",
            state="FCT Abuja",
            sectors=["Roads"],
            approval_status="rejected",
        )
        cache.clear()

    def _url(self):
        return reverse("admin_organizations_list")

    def test_unauthenticated_rejected(self):
        """Unauthenticated GET returns 401."""
        response = self.client.get(self._url())
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_resident_denied(self):
        """Authenticated resident receives 403."""
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.get(self._url())
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_can_list_organizations(self):
        """Platform administrator can list organizations."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url())
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()
        self.assertEqual(data["count"], 3)
        self.assertEqual(len(data["results"]), 3)
        self.assertEqual(data["page"], 1)
        self.assertEqual(data["page_size"], 20)

    def test_list_returns_expected_fields(self):
        """List response includes expected organization fields."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url())
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()
        org = data["results"][0]
        for field in (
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
        ):
            self.assertIn(field, org)

    def test_search_filters_organizations(self):
        """Search parameter filters organizations by name/code/state."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(), {"search": "Lagos"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["results"][0]["code"], "LSPWC")

    def test_approval_status_filter(self):
        """approval_status filter returns only matching organizations."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(), {"approval_status": "approved"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["results"][0]["code"], "AEB")

    def test_pagination(self):
        """Pagination parameters work correctly."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(), {"page_size": 2, "page": 2})
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()
        self.assertEqual(data["page_size"], 2)
        self.assertEqual(data["page"], 2)
        self.assertEqual(data["total_pages"], 2)
        self.assertEqual(len(data["results"]), 1)

    def test_ordering(self):
        """Ordering parameter works correctly."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(), {"ordering": "-name"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()
        names = [o["name"] for o in data["results"]]
        self.assertEqual(names, sorted(names, reverse=True))


class AdminOrganizationDetailTests(TestCase):
    """Tests for GET/PATCH /api/v1/admin/organizations/<id>/ (platform admin only)."""

    def setUp(self):
        self.client = APIClient()
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.resident_user = User.objects.create_user(
            email="resident@example.com", password="SecurePass123!"
        )
        self.org = Organization.objects.create(
            name="Test Organization",
            code="TESTORG",
            state="Test State",
            sectors=["Roads", "Drainage"],
            approval_status="pending",
            contact_email="sample@test.example.com",
            contact_phone="+234 0 000 0000",
            headquarters="Test City",
        )
        # Create an authority user associated with this org
        self.authority_user = User.objects.create_user(
            email="authority@test.example.com", password="SecurePass123!"
        )
        self.authority_user.role = User.ROLE_AUTHORITY
        self.authority_user.organization = self.org
        self.authority_user.save()
        cache.clear()

    def _url(self, org_id):
        return reverse("admin_organization_detail", kwargs={"org_id": org_id})

    def test_unauthenticated_rejected(self):
        """Unauthenticated GET returns 401."""
        response = self.client.get(self._url(self.org.id))
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_resident_denied(self):
        """Authenticated resident receives 403."""
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.get(self._url(self.org.id))
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_can_view_organization_detail(self):
        """Platform administrator can view organization details."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(self.org.id))
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()
        self.assertEqual(data["id"], self.org.id)
        self.assertEqual(data["name"], "Test Organization")
        self.assertEqual(data["code"], "TESTORG")
        self.assertEqual(data["state"], "Test State")
        self.assertEqual(data["approval_status"], "pending")
        self.assertEqual(data["authority_count"], 1)
        self.assertEqual(len(data["authority_users"]), 1)
        self.assertEqual(data["authority_users"][0]["email"], "authority@test.example.com")

    def test_admin_can_update_permitted_fields(self):
        """Platform administrator can update permitted organization fields."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.org.id),
            data={
                "name": "Updated Name",
                "state": "Updated State",
                "contact_email": "updated@test.example.com",
                "headquarters": "New HQ",
                "sectors": ["Waste management"],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.org.refresh_from_db()
        self.assertEqual(self.org.name, "Updated Name")
        self.assertEqual(self.org.state, "Updated State")
        self.assertEqual(self.org.contact_email, "updated@test.example.com")
        self.assertEqual(self.org.headquarters, "New HQ")
        self.assertEqual(self.org.sectors, ["Waste management"])

    def test_protected_fields_rejected(self):
        """Attempted protected field updates return 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.org.id),
            data={
                "name": "Updated Name",
                "code": "NEWCODE",
                "approval_status": "approved",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        # Verify protected fields were not changed
        self.org.refresh_from_db()
        self.assertEqual(self.org.code, "TESTORG")
        self.assertEqual(self.org.approval_status, "pending")

    def test_duplicate_sectors_rejected(self):
        """Duplicate sectors in update return 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.org.id),
            data={"sectors": ["Roads", "Roads"]},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_empty_name_rejected(self):
        """Empty name in update returns 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.org.id),
            data={"name": ""},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_unknown_organization_returns_404(self):
        """Non-existent organization returns 404."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self._url(99999))
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_patch_unknown_organization_returns_404(self):
        """PATCH to non-existent organization returns 404."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(99999), data={"name": "New Name"}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)


class AdminOrganizationApprovalTests(TestCase):
    """Tests for PATCH /api/v1/admin/organizations/<id>/approval/ (platform admin only)."""

    def setUp(self):
        self.client = APIClient()
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.resident_user = User.objects.create_user(
            email="resident@example.com", password="SecurePass123!"
        )
        self.pending_org = Organization.objects.create(
            name="Pending Org",
            code="PEND01",
            state="Lagos",
            sectors=["Roads"],
            approval_status="pending",
        )
        self.approved_org = Organization.objects.create(
            name="Approved Org",
            code="APP01",
            state="Abuja",
            sectors=["Waste"],
            approval_status="approved",
        )
        self.rejected_org = Organization.objects.create(
            name="Rejected Org",
            code="REJ01",
            state="Rivers",
            sectors=["Drainage"],
            approval_status="rejected",
        )
        cache.clear()

    def _url(self, org_id):
        return reverse("admin_organization_approval", kwargs={"org_id": org_id})

    def test_unauthenticated_rejected(self):
        """Unauthenticated PATCH returns 401."""
        response = self.client.patch(
            self._url(self.pending_org.id),
            data={"approval_status": "approved"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_resident_denied(self):
        """Authenticated resident receives 403."""
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.patch(
            self._url(self.pending_org.id),
            data={"approval_status": "approved"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_can_approve_pending_organization(self):
        """Platform administrator can approve a pending organization."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.pending_org.id),
            data={"approval_status": "approved"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.pending_org.refresh_from_db()
        self.assertEqual(self.pending_org.approval_status, "approved")

    def test_admin_can_reject_pending_organization(self):
        """Platform administrator can reject a pending organization."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.pending_org.id),
            data={"approval_status": "rejected"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.pending_org.refresh_from_db()
        self.assertEqual(self.pending_org.approval_status, "rejected")

    def test_cannot_change_already_decided_organization(self):
        """Changing an already-approved or rejected organization returns 400."""
        self.client.force_authenticate(user=self.admin_user)

        response = self.client.patch(
            self._url(self.approved_org.id),
            data={"approval_status": "rejected"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.approved_org.refresh_from_db()
        self.assertEqual(self.approved_org.approval_status, "approved")

        response = self.client.patch(
            self._url(self.rejected_org.id),
            data={"approval_status": "approved"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.rejected_org.refresh_from_db()
        self.assertEqual(self.rejected_org.approval_status, "rejected")

    def test_missing_approval_status_returns_400(self):
        """Missing approval_status returns 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.pending_org.id),
            data={},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_invalid_approval_status_returns_400(self):
        """Invalid approval_status returns 400."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(self.pending_org.id),
            data={"approval_status": "under_review"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_unknown_organization_returns_404(self):
        """Non-existent organization returns 404."""
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(99999),
            data={"approval_status": "approved"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)





class NotificationCreationTests(_ReportFixtureMixin, TestCase):
    """Notifications are created on status changes, comments, and assignment."""

    def test_authority_status_change_notifies_reporter(self):
        self.client.force_authenticate(user=self.auth_user)
        response = self.client.patch(
            reverse("authority_report_status_update", args=[self.report.id]),
            data={"new_status": "Under Review", "reason": "Looking into it"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        notification = Notification.objects.get(recipient=self.resident_user)
        self.assertEqual(notification.kind, Notification.KIND_STATUS_CHANGE)
        self.assertEqual(notification.report_id, self.report.id)
        self.assertIn(self.report.reference, notification.title)
        self.assertIn("Under Review", notification.title)
        self.assertIn("Looking into it", notification.body)
        self.assertIsNone(notification.read_at)
        # Actor and unrelated users receive nothing.
        self.assertFalse(
            Notification.objects.filter(recipient=self.auth_user).exists()
        )
        self.assertFalse(
            Notification.objects.filter(recipient=self.other_resident).exists()
        )

    def test_admin_status_change_notifies_reporter(self):
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            reverse("admin_report_status_update", args=[self.report.id]),
            data={
                "new_status": "Needs Information",
                "reason": "Please add a clearer photo.",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        notification = Notification.objects.get(recipient=self.resident_user)
        self.assertEqual(notification.kind, Notification.KIND_STATUS_CHANGE)
        self.assertIn("Please add a clearer photo.", notification.body)

    def test_rejected_transition_creates_no_notification(self):
        self.client.force_authenticate(user=self.auth_user)
        response = self.client.patch(
            reverse("authority_report_status_update", args=[self.report.id]),
            data={"new_status": "Resolved"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Notification.objects.exists())

    def test_comment_notifies_reporter_not_author(self):
        self.client.force_authenticate(user=self.other_resident)
        response = self.client.post(
            reverse("report_comments_list_create", args=[self.report.id]),
            data={"body": "Any update on this?"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        notification = Notification.objects.get(recipient=self.resident_user)
        self.assertEqual(notification.kind, Notification.KIND_COMMENT)
        self.assertIn(self.report.reference, notification.title)
        self.assertIn("Any update on this?", notification.body)
        self.assertFalse(
            Notification.objects.filter(recipient=self.other_resident).exists()
        )

    def test_reporter_commenting_on_own_report_creates_no_notification(self):
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.post(
            reverse("report_comments_list_create", args=[self.report.id]),
            data={"body": "Adding more context."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertFalse(Notification.objects.exists())

    def test_long_comment_body_is_truncated(self):
        self.client.force_authenticate(user=self.other_resident)
        long_body = "x" * 300
        response = self.client.post(
            reverse("report_comments_list_create", args=[self.report.id]),
            data={"body": long_body},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        notification = Notification.objects.get(recipient=self.resident_user)
        self.assertLessEqual(len(notification.body), 166)
        self.assertIn('..."', notification.body)

    def test_assignment_notifies_active_org_authority_users(self):
        org_b = Organization.objects.create(
            name="Org B", code="ORGB", state="Lagos State"
        )
        active_b = User.objects.create_user(
            email="authority-b@example.com", password="SecurePass123!"
        )
        active_b.role = User.ROLE_AUTHORITY
        active_b.organization = org_b
        active_b.save()
        inactive_b = User.objects.create_user(
            email="inactive-b@example.com", password="SecurePass123!"
        )
        inactive_b.role = User.ROLE_AUTHORITY
        inactive_b.organization = org_b
        inactive_b.is_active = False
        inactive_b.save()

        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            reverse("admin_report_assignment", args=[self.report.id]),
            data={"organization": org_b.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(
            Notification.objects.filter(
                recipient=active_b, kind=Notification.KIND_ASSIGNMENT
            ).exists()
        )
        self.assertFalse(
            Notification.objects.filter(recipient=inactive_b).exists()
        )
        # Original org's authority user is not notified about reassignment.
        self.assertFalse(
            Notification.objects.filter(recipient=self.auth_user).exists()
        )

    def test_reassigning_to_same_org_creates_no_duplicate_notification(self):
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            reverse("admin_report_assignment", args=[self.report.id]),
            data={"organization": self.org_a.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(Notification.objects.exists())


class NotificationEndpointTests(_ReportFixtureMixin, TestCase):
    """Tests for notification list, unread count, mark-read, and read-all."""

    def _list_url(self):
        return reverse("notifications_list")

    def _unread_url(self):
        return reverse("notifications_unread_count")

    def _read_url(self, notification_id):
        return reverse("notification_mark_read", args=[notification_id])

    def _read_all_url(self):
        return reverse("notifications_read_all")

    def _create(self, recipient, read=False, title="Report update"):
        from django.utils import timezone

        return Notification.objects.create(
            recipient=recipient,
            kind=Notification.KIND_STATUS_CHANGE,
            report=self.report,
            title=title,
            body="Details.",
            read_at=timezone.now() if read else None,
        )

    def test_endpoints_require_authentication(self):
        notification = self._create(self.resident_user)
        self.assertEqual(self.client.get(self._list_url()).status_code, 401)
        self.assertEqual(self.client.get(self._unread_url()).status_code, 401)
        self.assertEqual(
            self.client.post(self._read_url(notification.id)).status_code, 401
        )
        self.assertEqual(self.client.post(self._read_all_url()).status_code, 401)

    def test_list_is_scoped_to_recipient(self):
        own = self._create(self.resident_user, title="Mine")
        self._create(self.other_resident, title="Theirs")

        self.client.force_authenticate(user=self.resident_user)
        response = self.client.get(self._list_url())
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["unread_count"], 1)
        self.assertEqual(data["results"][0]["id"], own.id)
        result = data["results"][0]
        self.assertEqual(result["kind"], Notification.KIND_STATUS_CHANGE)
        self.assertEqual(result["report_id"], self.report.id)
        self.assertEqual(result["report_reference"], self.report.reference)
        self.assertEqual(result["report_title"], self.report.title)
        self.assertFalse(result["is_read"])
        self.assertNotIn("recipient", result)

    def test_list_orders_newest_first_and_paginates(self):
        first = self._create(self.resident_user, title="First")
        second = self._create(self.resident_user, title="Second")
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.get(self._list_url())
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        results = response.json()["results"]
        self.assertEqual(results[0]["id"], second.id)
        self.assertEqual(results[1]["id"], first.id)

    def test_list_unread_filter(self):
        unread = self._create(self.resident_user, title="Unread")
        self._create(self.resident_user, read=True, title="Read")
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.get(self._list_url(), {"unread": "1"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["results"][0]["id"], unread.id)
        self.assertEqual(data["unread_count"], 1)

    def test_unread_count_endpoint(self):
        self._create(self.resident_user)
        self._create(self.resident_user)
        self._create(self.resident_user, read=True)
        self._create(self.other_resident)
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.get(self._unread_url())
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["unread_count"], 2)

    def test_mark_read_is_idempotent_and_returns_count(self):
        notification = self._create(self.resident_user)
        self.client.force_authenticate(user=self.resident_user)

        first = self.client.post(self._read_url(notification.id))
        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.assertTrue(first.json()["notification"]["is_read"])
        self.assertEqual(first.json()["unread_count"], 0)
        notification.refresh_from_db()
        first_read_at = notification.read_at
        self.assertIsNotNone(first_read_at)

        second = self.client.post(self._read_url(notification.id))
        self.assertEqual(second.status_code, status.HTTP_200_OK)
        self.assertEqual(second.json()["unread_count"], 0)
        notification.refresh_from_db()
        self.assertEqual(notification.read_at, first_read_at)

    def test_mark_read_other_users_notification_returns_404(self):
        notification = self._create(self.other_resident)
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.post(self._read_url(notification.id))
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        notification.refresh_from_db()
        self.assertIsNone(notification.read_at)

    def test_mark_read_unknown_returns_404(self):
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.post(self._read_url(999999))
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_read_all_marks_only_own_unread_notifications(self):
        n1 = self._create(self.resident_user)
        n2 = self._create(self.resident_user)
        already_read = self._create(self.resident_user, read=True)
        other = self._create(self.other_resident)
        original_read_at = already_read.read_at

        self.client.force_authenticate(user=self.resident_user)
        response = self.client.post(self._read_all_url())
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json(), {"updated": 2, "unread_count": 0})

        for notification in (n1, n2):
            notification.refresh_from_db()
            self.assertIsNotNone(notification.read_at)
        already_read.refresh_from_db()
        self.assertEqual(already_read.read_at, original_read_at)
        other.refresh_from_db()
        self.assertIsNone(other.read_at)


class AdminCategoryManagementTests(TestCase):
    """Tests for admin category listing and PATCH /api/v1/categories/<id>/."""

    def setUp(self):
        self.client = APIClient()
        self.list_url = reverse("category_list_create")
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.resident_user = User.objects.create_user(
            email="resident@example.com", password="SecurePass123!"
        )
        self.authority_user = User.objects.create_user(
            email="authority@example.com", password="SecurePass123!"
        )
        self.authority_user.role = "authority"
        self.authority_user.save()
        self.active_category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes and washed-out carriageways.",
            sla_hours=48,
            is_active=True,
            lead_agency="LSPWC",
        )
        self.inactive_category = Category.objects.create(
            name="Street lighting",
            slug="lighting",
            description="Broken street lamps.",
            sla_hours=72,
            is_active=False,
            lead_agency="LSEB",
        )

    def _detail_url(self, category_id):
        return reverse("category_detail_edit", args=[category_id])

    def test_admin_list_include_inactive(self):
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self.list_url, {"include_inactive": "1"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(len(data), 2)
        self.assertEqual(
            {item["slug"] for item in data}, {"roads", "lighting"}
        )
        self.assertIn("id", data[0])

    def test_admin_list_defaults_to_active(self):
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.json()), 1)

    def test_non_admin_cannot_include_inactive(self):
        response = self.client.get(self.list_url, {"include_inactive": "1"})
        self.assertEqual(len(response.json()), 1)
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.get(self.list_url, {"include_inactive": "1"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.json()), 1)

    def test_admin_can_edit_all_category_fields(self):
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._detail_url(self.active_category.id),
            data={
                "name": "Roads, potholes and bridges",
                "description": "Updated scope description.",
                "sla_hours": 24,
                "lead_agency": "LSPWC / FERMA",
                "is_active": True,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["id"], self.active_category.id)
        self.assertEqual(data["slug"], "roads")
        self.assertEqual(data["name"], "Roads, potholes and bridges")
        self.assertEqual(data["sla_hours"], 24)
        self.assertEqual(data["lead_agency"], "LSPWC / FERMA")

        self.active_category.refresh_from_db()
        self.assertEqual(
            self.active_category.name, "Roads, potholes and bridges"
        )
        self.assertEqual(self.active_category.sla_hours, 24)
        self.assertEqual(self.active_category.lead_agency, "LSPWC / FERMA")

    def test_admin_can_deactivate_and_reactivate_category(self):
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._detail_url(self.active_category.id),
            data={"is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(response.json()["is_active"])

        public_response = self.client.get(self.list_url)
        self.assertEqual(public_response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(public_response.json()), 0)

        reactivate = self.client.patch(
            self._detail_url(self.inactive_category.id),
            data={"is_active": True},
            format="json",
        )
        self.assertEqual(reactivate.status_code, status.HTTP_200_OK)
        self.assertTrue(reactivate.json()["is_active"])
        public_response = self.client.get(self.list_url)
        self.assertEqual(len(public_response.json()), 1)
        self.assertEqual(public_response.json()[0]["slug"], "lighting")

    def test_patch_ignores_slug_and_preserves_it(self):
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._detail_url(self.active_category.id),
            data={"slug": "changed", "name": "Roads and bridges"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["slug"], "roads")
        self.active_category.refresh_from_db()
        self.assertEqual(self.active_category.slug, "roads")

    def test_patch_validation_errors(self):
        self.client.force_authenticate(user=self.admin_user)
        duplicate = self.client.patch(
            self._detail_url(self.active_category.id),
            data={"name": "Street lighting"},
            format="json",
        )
        self.assertEqual(duplicate.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("name", duplicate.json())

        too_short = self.client.patch(
            self._detail_url(self.active_category.id),
            data={"name": "ab"},
            format="json",
        )
        self.assertEqual(too_short.status_code, status.HTTP_400_BAD_REQUEST)

        bad_sla = self.client.patch(
            self._detail_url(self.active_category.id),
            data={"sla_hours": 0},
            format="json",
        )
        self.assertEqual(bad_sla.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("sla_hours", bad_sla.json())

    def test_same_name_is_allowed_for_own_category(self):
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._detail_url(self.active_category.id),
            data={"name": "ROADS AND POTHHOLES", "sla_hours": 36},
            format="json",
        )
        # Different spelling is allowed and updated.
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_patch_permissions_and_unknown_category(self):
        url = self._detail_url(self.active_category.id)
        self.assertEqual(
            self.client.patch(url, data={"is_active": False}, format="json").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )
        self.client.force_authenticate(user=self.resident_user)
        self.assertEqual(
            self.client.patch(url, data={"is_active": False}, format="json").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.client.force_authenticate(user=self.authority_user)
        self.assertEqual(
            self.client.patch(url, data={"is_active": False}, format="json").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.client.force_authenticate(user=self.admin_user)
        self.assertEqual(
            self.client.patch(
                self._detail_url(999999), data={"is_active": False}, format="json"
            ).status_code,
            status.HTTP_404_NOT_FOUND,
        )


class FlagModerationTests(_ReportFixtureMixin, TestCase):
    """Tests for PATCH /api/v1/admin/reports/flags/<id>/."""

    def _create_flag(self, user=None, reason="spam"):
        return ReportFlag.objects.create(
            report=self.report,
            user=user or self.other_resident,
            reason=reason,
        )

    def _url(self, flag_id):
        return reverse("admin_report_flag_decision", args=[flag_id])

    def test_resolve_flag_records_decision_and_audit(self):
        flag = self._create_flag()
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(flag.id),
            data={"status": "resolved", "note": "Confirmed policy breach."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["status"], "resolved")
        self.assertEqual(data["resolution_note"], "Confirmed policy breach.")
        self.assertEqual(data["resolved_by_label"], "Platform administrator")
        self.assertIsNotNone(data["resolved_at"])
        self.assertFalse(data["report_is_hidden"])

        flag.refresh_from_db()
        self.assertEqual(flag.status, "resolved")
        self.assertEqual(flag.resolved_by, self.admin_user)
        self.report.refresh_from_db()
        self.assertFalse(self.report.is_hidden)

        event = ReportModerationEvent.objects.get(flag=flag)
        self.assertEqual(event.action, "flag_resolved")
        self.assertEqual(event.actor, self.admin_user)
        self.assertEqual(event.note, "Confirmed policy breach.")
        self.assertFalse(Notification.objects.exists())

    def test_dismiss_flag_records_decision_and_audit(self):
        flag = self._create_flag(reason="duplicate")
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(flag.id),
            data={"status": "dismissed", "note": "Not a duplicate."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["status"], "dismissed")
        event = ReportModerationEvent.objects.get(flag=flag)
        self.assertEqual(event.action, "flag_dismissed")
        self.report.refresh_from_db()
        self.assertFalse(self.report.is_hidden)

    def test_resolve_with_hide_report_hides_and_notifies(self):
        flag = self._create_flag(reason="abusive")
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(flag.id),
            data={
                "status": "resolved",
                "note": "Abusive content hidden.",
                "hide_report": True,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.json()["report_is_hidden"])

        self.report.refresh_from_db()
        self.assertTrue(self.report.is_hidden)
        self.assertIsNotNone(self.report.hidden_at)
        self.assertEqual(self.report.hidden_by, self.admin_user)

        actions = set(
            ReportModerationEvent.objects.filter(report=self.report).values_list(
                "action", flat=True
            )
        )
        self.assertEqual(actions, {"flag_resolved", "report_hidden"})

        notification = Notification.objects.get(recipient=self.resident_user)
        self.assertEqual(notification.kind, Notification.KIND_MODERATION)
        self.assertEqual(notification.report, self.report)
        self.assertIn(self.report.reference, notification.title)

        # Hidden report disappears from public detail/list and authority feeds.
        self.client.force_authenticate(user=None)
        self.assertEqual(
            self.client.get(
                reverse("report_detail_edit", args=[self.report.id])
            ).status_code,
            status.HTTP_404_NOT_FOUND,
        )
        self.assertEqual(
            self.client.get(reverse("report_list_create")).json()["count"], 0
        )
        self.client.force_authenticate(user=self.other_resident)
        self.assertEqual(
            self.client.get(
                reverse("report_detail_edit", args=[self.report.id])
            ).status_code,
            status.HTTP_404_NOT_FOUND,
        )
        self.client.force_authenticate(user=self.auth_user)
        self.assertEqual(
            self.client.get(reverse("authority_reports_list")).json()["count"], 0
        )
        self.assertEqual(
            self.client.patch(
                reverse("authority_report_status_update", args=[self.report.id]),
                data={"new_status": "Under Review"},
                format="json",
            ).status_code,
            status.HTTP_404_NOT_FOUND,
        )

        # Admin and the reporter can still open the hidden report.
        self.client.force_authenticate(user=self.admin_user)
        self.assertEqual(
            self.client.get(
                reverse("report_detail_edit", args=[self.report.id])
            ).status_code,
            status.HTTP_200_OK,
        )
        self.client.force_authenticate(user=self.resident_user)
        detail = self.client.get(
            reverse("report_detail_edit", args=[self.report.id])
        )
        self.assertEqual(detail.status_code, status.HTTP_200_OK)
        self.assertTrue(detail.json()["is_hidden"])

    def test_dismissed_flag_cannot_hide_report(self):
        flag = self._create_flag()
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.patch(
            self._url(flag.id),
            data={"status": "dismissed", "hide_report": True},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("hide_report", response.json())
        flag.refresh_from_db()
        self.assertEqual(flag.status, "pending")
        self.assertFalse(ReportModerationEvent.objects.exists())

    def test_decision_idempotent_and_final(self):
        flag = self._create_flag()
        self.client.force_authenticate(user=self.admin_user)
        first = self.client.patch(
            self._url(flag.id),
            data={"status": "resolved", "note": "First decision."},
            format="json",
        )
        self.assertEqual(first.status_code, status.HTTP_200_OK)
        repeat = self.client.patch(
            self._url(flag.id),
            data={"status": "resolved", "note": "Repeated."},
            format="json",
        )
        self.assertEqual(repeat.status_code, status.HTTP_200_OK)
        self.assertEqual(repeat.json()["resolution_note"], "First decision.")
        self.assertEqual(ReportModerationEvent.objects.count(), 1)

        conflict = self.client.patch(
            self._url(flag.id),
            data={"status": "dismissed"},
            format="json",
        )
        self.assertEqual(conflict.status_code, status.HTTP_409_CONFLICT)
        flag.refresh_from_db()
        self.assertEqual(flag.status, "resolved")

    def test_decision_permissions_and_unknown_flag(self):
        flag = self._create_flag()
        url = self._url(flag.id)
        payload = {"status": "resolved"}
        self.assertEqual(
            self.client.patch(url, data=payload, format="json").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )
        self.client.force_authenticate(user=self.resident_user)
        self.assertEqual(
            self.client.patch(url, data=payload, format="json").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.client.force_authenticate(user=self.auth_user)
        self.assertEqual(
            self.client.patch(url, data=payload, format="json").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.client.force_authenticate(user=self.admin_user)
        self.assertEqual(
            self.client.patch(
                self._url(999999), data=payload, format="json"
            ).status_code,
            status.HTTP_404_NOT_FOUND,
        )

    def test_flag_list_status_filter_and_fields(self):
        pending_flag = self._create_flag()
        resolved_flag = self._create_flag(user=self.resident_user, reason="duplicate")
        resolved_flag.status = "resolved"
        resolved_flag.resolved_by = self.admin_user
        resolved_flag.save()

        self.client.force_authenticate(user=self.admin_user)
        pending_response = self.client.get(
            reverse("admin_report_flags_list"), {"status": "pending"}
        )
        self.assertEqual(pending_response.status_code, status.HTTP_200_OK)
        data = pending_response.json()
        self.assertEqual(data["count"], 1)
        result = data["results"][0]
        self.assertEqual(result["id"], pending_flag.id)
        self.assertEqual(result["status"], "pending")
        self.assertIn("report_is_hidden", result)
        self.assertIn("resolved_by_label", result)

        raw = pending_response.content.decode()
        self.assertNotIn("resident2@example.com", raw)
        self.assertNotIn("user_id", raw.lower())
        self.assertNotIn("flagger", raw.lower())


class ReportVisibilityModerationTests(_ReportFixtureMixin, TestCase):
    """Tests for report hide/restore and moderation history endpoints."""

    def _visibility_url(self, report_id):
        return reverse("admin_report_visibility_update", args=[report_id])

    def test_visibility_permissions_and_validation(self):
        url = self._visibility_url(self.report.id)
        self.assertEqual(
            self.client.patch(
                url, data={"is_hidden": True}, format="json"
            ).status_code,
            status.HTTP_401_UNAUTHORIZED,
        )
        self.client.force_authenticate(user=self.resident_user)
        self.assertEqual(
            self.client.patch(
                url, data={"is_hidden": True}, format="json"
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.client.force_authenticate(user=self.auth_user)
        self.assertEqual(
            self.client.patch(
                url, data={"is_hidden": True}, format="json"
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.client.force_authenticate(user=self.admin_user)
        self.assertEqual(
            self.client.patch(url, data={}, format="json").status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            self.client.patch(
                self._visibility_url(999999),
                data={"is_hidden": True},
                format="json",
            ).status_code,
            status.HTTP_404_NOT_FOUND,
        )

    def test_hide_and_restore_lifecycle(self):
        self.client.force_authenticate(user=self.admin_user)
        hide = self.client.patch(
            self._visibility_url(self.report.id),
            data={"is_hidden": True, "note": "Under moderation review."},
            format="json",
        )
        self.assertEqual(hide.status_code, status.HTTP_200_OK)
        self.assertTrue(hide.json()["is_hidden"])

        self.report.refresh_from_db()
        self.assertTrue(self.report.is_hidden)
        self.assertEqual(self.report.hidden_by, self.admin_user)
        self.assertIsNotNone(self.report.hidden_at)

        event = ReportModerationEvent.objects.get(report=self.report)
        self.assertEqual(event.action, "report_hidden")
        self.assertEqual(event.actor, self.admin_user)
        self.assertEqual(event.note, "Under moderation review.")

        notification = Notification.objects.get(recipient=self.resident_user)
        self.assertEqual(notification.kind, Notification.KIND_MODERATION)
        self.assertIn("hidden", notification.title.lower())

        # Public listings exclude hidden reports; admin include_hidden shows them.
        self.client.force_authenticate(user=None)
        self.assertEqual(
            self.client.get(reverse("report_list_create")).json()["count"], 0
        )
        self.assertEqual(
            self.client.get(
                reverse("report_list_create"), {"include_hidden": "1"}
            ).json()["count"],
            0,
        )
        self.client.force_authenticate(user=self.admin_user)
        admin_listing = self.client.get(
            reverse("report_list_create"), {"include_hidden": "1"}
        )
        self.assertEqual(admin_listing.status_code, status.HTTP_200_OK)
        self.assertEqual(admin_listing.json()["count"], 1)
        row = admin_listing.json()["results"][0]
        self.assertTrue(row["is_hidden"])
        self.assertEqual(row["assigned_agency_id"], self.org_a.id)
        self.assertEqual(row["assigned_agency_name"], self.org_a.name)

        # Repeating hide is idempotent: no extra events or notifications.
        repeat = self.client.patch(
            self._visibility_url(self.report.id),
            data={"is_hidden": True},
            format="json",
        )
        self.assertEqual(repeat.status_code, status.HTTP_200_OK)
        self.assertEqual(ReportModerationEvent.objects.count(), 1)
        self.assertEqual(Notification.objects.count(), 1)

        restore = self.client.patch(
            self._visibility_url(self.report.id),
            data={"is_hidden": False, "note": "Reviewed and restored."},
            format="json",
        )
        self.assertEqual(restore.status_code, status.HTTP_200_OK)
        self.assertFalse(restore.json()["is_hidden"])
        self.report.refresh_from_db()
        self.assertFalse(self.report.is_hidden)
        self.assertIsNone(self.report.hidden_at)
        self.assertIsNone(self.report.hidden_by)

        self.assertEqual(
            ReportModerationEvent.objects.filter(
                report=self.report, action="report_restored"
            ).count(),
            1,
        )
        self.assertEqual(
            Notification.objects.filter(
                recipient=self.resident_user, kind=Notification.KIND_MODERATION
            ).count(),
            2,
        )
        self.client.force_authenticate(user=None)
        self.assertEqual(
            self.client.get(reverse("report_list_create")).json()["count"], 1
        )

    def test_authority_list_excludes_hidden_reports(self):
        self.report.is_hidden = True
        self.report.save(update_fields=["is_hidden"])
        self.client.force_authenticate(user=self.auth_user)
        response = self.client.get(reverse("authority_reports_list"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["count"], 0)

    def test_moderation_history_endpoint_and_filters(self):
        flag_one = ReportFlag.objects.create(
            report=self.report, user=self.other_resident, reason="spam"
        )
        flag_two = ReportFlag.objects.create(
            report=self.report, user=self.resident_user, reason="abusive"
        )
        self.client.force_authenticate(user=self.admin_user)
        self.client.patch(
            reverse("admin_report_flag_decision", args=[flag_one.id]),
            data={"status": "resolved", "note": "Resolved note."},
            format="json",
        )
        self.client.patch(
            reverse("admin_report_flag_decision", args=[flag_two.id]),
            data={"status": "dismissed", "note": "Dismissed note."},
            format="json",
        )
        self.client.patch(
            self._visibility_url(self.report.id),
            data={"is_hidden": True},
            format="json",
        )

        history_url = reverse("admin_report_moderation_history")
        response = self.client.get(history_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 3)
        self.assertEqual(data["results"][0]["action"], "report_hidden")
        self.assertEqual(
            data["results"][0]["actor_label"], "Platform administrator"
        )
        self.assertEqual(data["results"][0]["report_id"], self.report.id)
        raw = response.content.decode()
        self.assertNotIn("admin@example.com", raw)
        self.assertNotIn("resident@example.com", raw)

        by_flag = self.client.get(history_url, {"flag_id": flag_one.id})
        self.assertEqual(by_flag.json()["count"], 1)
        self.assertEqual(by_flag.json()["results"][0]["action"], "flag_resolved")

        by_report = self.client.get(
            history_url, {"report_id": self.report.id}
        )
        self.assertEqual(by_report.json()["count"], 3)

        self.client.force_authenticate(user=self.resident_user)
        self.assertEqual(
            self.client.get(history_url).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.client.force_authenticate(user=self.auth_user)
        self.assertEqual(
            self.client.get(history_url).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.client.force_authenticate(user=None)
        self.assertEqual(
            self.client.get(history_url).status_code,
            status.HTTP_401_UNAUTHORIZED,
        )


class AuthorityOrganizationDetailTests(_ReportFixtureMixin, TestCase):
    """Tests for GET /api/v1/authority/organization/."""

    def setUp(self):
        super().setUp()
        self.org_a.sectors = ["Roads", "Drainage"]
        self.org_a.contact_email = "desk@orga.gov.ng"
        self.org_a.contact_phone = "+2348000000000"
        self.org_a.headquarters = "1 Works Road, Ikeja"
        self.org_a.save()

    def test_authority_gets_organization_details(self):
        self.client.force_authenticate(user=self.auth_user)
        response = self.client.get(reverse("authority_organization_detail"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["id"], self.org_a.id)
        self.assertEqual(data["name"], "Org A")
        self.assertEqual(data["code"], "ORGA")
        self.assertEqual(data["state"], "Lagos State")
        self.assertEqual(data["sectors"], ["Roads", "Drainage"])
        self.assertEqual(data["contact_email"], "desk@orga.gov.ng")
        self.assertEqual(data["contact_phone"], "+2348000000000")
        self.assertEqual(data["headquarters"], "1 Works Road, Ikeja")
        self.assertEqual(data["authority_count"], 1)

    def test_unassigned_authority_gets_403(self):
        unassigned = User.objects.create_user(
            email="loner@example.com", password="SecurePass123!"
        )
        unassigned.role = "authority"
        unassigned.save()
        self.client.force_authenticate(user=unassigned)
        response = self.client.get(reverse("authority_organization_detail"))
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_non_authority_roles_blocked(self):
        url = reverse("authority_organization_detail")
        self.assertEqual(
            self.client.get(url).status_code, status.HTTP_401_UNAUTHORIZED
        )
        self.client.force_authenticate(user=self.resident_user)
        self.assertEqual(
            self.client.get(url).status_code, status.HTTP_403_FORBIDDEN
        )
        self.client.force_authenticate(user=self.admin_user)
        self.assertEqual(
            self.client.get(url).status_code, status.HTTP_403_FORBIDDEN
        )


class ResolutionEvidenceUploadTests(TestCase):
    """Tests for authority resolution evidence upload and public rendering."""

    def setUp(self):
        self.client = APIClient()
        self.media_root = tempfile.mkdtemp(
            prefix="civictrace_resolution_media_"
        )
        self._media_override = override_settings(MEDIA_ROOT=self.media_root)
        self._media_override.enable()
        self.addCleanup(self._media_override.disable)
        self.addCleanup(shutil.rmtree, self.media_root, ignore_errors=True)

        self.category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.org_a = Organization.objects.create(
            name="Org A", code="ORGA", state="Lagos State"
        )
        self.org_b = Organization.objects.create(
            name="Org B", code="ORGB", state="Oyo State"
        )
        self.resident_user = User.objects.create_user(
            email="resident@example.com", password="SecurePass123!"
        )
        self.other_resident = User.objects.create_user(
            email="other@example.com", password="SecurePass123!"
        )
        self.auth_user = User.objects.create_user(
            email="authority@example.com", password="SecurePass123!"
        )
        self.auth_user.role = "authority"
        self.auth_user.organization = self.org_a
        self.auth_user.save()
        self.other_auth = User.objects.create_user(
            email="authority-b@example.com", password="SecurePass123!"
        )
        self.other_auth.role = "authority"
        self.other_auth.organization = self.org_b
        self.other_auth.save()
        self.unassigned_auth = User.objects.create_user(
            email="authority-none@example.com", password="SecurePass123!"
        )
        self.unassigned_auth.role = "authority"
        self.unassigned_auth.save()
        self.admin_user = User.objects.create_superuser(
            email="admin@example.com", password="SuperSecret123!"
        )
        self.report = Report.objects.create(
            reference="CT-2026-0001",
            title="Test report",
            description="Test description.",
            category=self.category,
            status="In Progress",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Test location",
            reporter=self.resident_user,
            assigned_agency=self.org_a,
        )
        self.url = reverse(
            "authority_report_resolution_evidence_upload",
            args=[self.report.id],
        )
        cache.clear()

    def _create_test_image(self, format="JPEG", size=(100, 100)):
        import io

        from django.core.files.uploadedfile import SimpleUploadedFile
        from PIL import Image

        img = Image.new("RGB", size, color="green")
        buffer = io.BytesIO()
        img.save(buffer, format=format)
        buffer.seek(0)
        return SimpleUploadedFile(
            f"evidence.{format.lower()}",
            buffer.read(),
            content_type=f"image/{format.lower()}",
        )

    def _resolve_report(self):
        self.report.status = "Resolved"
        self.report.save(update_fields=["status", "updated_at"])

    def test_upload_success_after_resolved_transition(self):
        self.client.force_authenticate(user=self.auth_user)
        transition = self.client.patch(
            reverse("authority_report_status_update", args=[self.report.id]),
            data={"new_status": "Resolved", "reason": "Pothole filled."},
            format="json",
        )
        self.assertEqual(transition.status_code, status.HTTP_200_OK)

        image = self._create_test_image()
        response = self.client.post(
            self.url,
            data={"image": image, "caption": "Pothole repaired"},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.json()
        self.assertEqual(data["caption"], "Pothole repaired")
        self.assertIn("/resolution_photos/", data["image_url"])
        self.assertIn("uploaded_at", data)

        photo = ReportResolutionPhoto.objects.get(report=self.report)
        self.assertEqual(photo.uploaded_by, self.auth_user)
        self.assertEqual(photo.caption, "Pothole repaired")
        self.assertTrue(os.path.exists(photo.image.path))

    def test_upload_requires_resolved_status(self):
        self.client.force_authenticate(user=self.auth_user)
        image = self._create_test_image()
        response = self.client.post(
            self.url,
            data={"image": image},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Resolved", response.json()["detail"])
        self.assertFalse(ReportResolutionPhoto.objects.exists())

    def test_upload_permissions(self):
        self._resolve_report()
        image = self._create_test_image()
        # Anonymous
        response = self.client.post(
            self.url, data={"image": image}, format="multipart"
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        # Resident
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.post(
            self.url,
            data={"image": self._create_test_image()},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        # Admin (not an authority role)
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.post(
            self.url,
            data={"image": self._create_test_image()},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        # Authority from another organization
        self.client.force_authenticate(user=self.other_auth)
        response = self.client.post(
            self.url,
            data={"image": self._create_test_image()},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        # Authority with no organization
        self.client.force_authenticate(user=self.unassigned_auth)
        response = self.client.post(
            self.url,
            data={"image": self._create_test_image()},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(ReportResolutionPhoto.objects.exists())

    def test_upload_hidden_unassigned_and_unknown_report(self):
        self._resolve_report()
        self.client.force_authenticate(user=self.auth_user)

        unknown_url = reverse(
            "authority_report_resolution_evidence_upload", args=[999999]
        )
        response = self.client.post(
            unknown_url,
            data={"image": self._create_test_image()},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

        self.report.is_hidden = True
        self.report.save(update_fields=["is_hidden"])
        response = self.client.post(
            self.url,
            data={"image": self._create_test_image()},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

        self.report.is_hidden = False
        self.report.assigned_agency = None
        self.report.save(update_fields=["is_hidden", "assigned_agency"])
        response = self.client.post(
            self.url,
            data={"image": self._create_test_image()},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_upload_rejects_invalid_image(self):
        self._resolve_report()
        self.client.force_authenticate(user=self.auth_user)
        from django.core.files.uploadedfile import SimpleUploadedFile

        corrupt = SimpleUploadedFile(
            "corrupt.jpg", b"not an image", content_type="image/jpeg"
        )
        response = self.client.post(
            self.url,
            data={"image": corrupt},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("image", response.json())
        self.assertFalse(ReportResolutionPhoto.objects.exists())

    def test_upload_max_four_photos(self):
        self._resolve_report()
        self.client.force_authenticate(user=self.auth_user)
        for i in range(4):
            response = self.client.post(
                self.url,
                data={"image": self._create_test_image(), "caption": f"Photo {i}"},
                format="multipart",
            )
            self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        response = self.client.post(
            self.url,
            data={"image": self._create_test_image()},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Maximum", response.json()["detail"])
        self.assertEqual(
            ReportResolutionPhoto.objects.filter(report=self.report).count(), 4
        )

    def test_public_detail_and_timeline_expose_evidence_and_sla(self):
        self.client.force_authenticate(user=self.auth_user)
        self.client.patch(
            reverse("authority_report_status_update", args=[self.report.id]),
            data={"new_status": "Resolved", "reason": "Pothole filled."},
            format="json",
        )
        image = self._create_test_image()
        self.client.post(
            self.url,
            data={"image": image, "caption": "Pothole repaired"},
            format="multipart",
        )

        # Public (unauthenticated) detail response.
        self.client.force_authenticate(user=None)
        detail_response = self.client.get(
            reverse("report_detail_edit", args=[self.report.id])
        )
        self.assertEqual(detail_response.status_code, status.HTTP_200_OK)
        detail = detail_response.json()
        self.assertEqual(detail["category_sla_hours"], 48)
        self.assertEqual(len(detail["resolution_photos"]), 1)
        self.assertEqual(detail["resolution_photos"][0]["caption"], "Pothole repaired")
        self.assertIn("image_url", detail["resolution_photos"][0])

        timeline = detail["status_history"]
        self.assertEqual(len(timeline), 1)
        entry = timeline[0]
        self.assertEqual(entry["previous_status"], "In Progress")
        self.assertEqual(entry["new_status"], "Resolved")
        self.assertEqual(entry["reason"], "Pothole filled.")
        self.assertEqual(entry["actor_label"], "Authority staff")
        self.assertIn("changed_at", entry)

        raw = detail_response.content.decode()
        self.assertNotIn("authority@example.com", raw)
        self.assertNotIn("resident@example.com", raw)

        listing = self.client.get(reverse("report_list_create"))
        self.assertEqual(listing.status_code, status.HTTP_200_OK)
        row = listing.json()["results"][0]
        self.assertEqual(row["category_sla_hours"], 48)
        self.assertIn("updated_at", row)

    def test_hidden_report_evidence_not_publicly_visible(self):
        self._resolve_report()
        self.client.force_authenticate(user=self.auth_user)
        self.client.post(
            self.url,
            data={"image": self._create_test_image(), "caption": "Evidence"},
            format="multipart",
        )
        self.report.is_hidden = True
        self.report.save(update_fields=["is_hidden"])
        self.client.force_authenticate(user=None)
        response = self.client.get(
            reverse("report_detail_edit", args=[self.report.id])
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_upload_oversized_rejected(self):
        """Resolution evidence larger than 5 MB is rejected."""
        self._resolve_report()
        self.client.force_authenticate(user=self.auth_user)
        from django.core.files.uploadedfile import SimpleUploadedFile

        image = SimpleUploadedFile(
            "large.jpg",
            b"x" * (6 * 1024 * 1024),
            content_type="image/jpeg",
        )
        response = self.client.post(
            self.url,
            data={"image": image},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("image", response.json())
        self.assertFalse(ReportResolutionPhoto.objects.exists())


class ResidentRegistrationPhase5Tests(TestCase):
    """Phase 5 registration collects name/state/lga and validates them."""

    def setUp(self):
        self.client = APIClient()
        self.url = reverse("register")
        self.valid_payload = {
            "email": "newresident@example.com",
            "password": "SecurePass123!",
            "password_confirm": "SecurePass123!",
            "name": "Amina Bello",
            "state": "Lagos State",
            "lga": "Ikeja",
        }
        cache.clear()

    def test_registration_persists_name_state_lga(self):
        response = self.client.post(self.url, self.valid_payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertNotIn("access", response.json())
        self.assertNotIn("tokens", response.json())
        user = User.objects.get(email="newresident@example.com")
        self.assertEqual(user.name, "Amina Bello")
        self.assertEqual(user.state, "Lagos State")
        self.assertEqual(user.lga, "Ikeja")
        self.assertEqual(user.role, User.ROLE_RESIDENT)
        self.assertIsNone(user.organization)
        self.assertTrue(user.check_password("SecurePass123!"))

    def test_registration_requires_name_state_lga(self):
        for field in ("name", "state", "lga"):
            payload = dict(self.valid_payload)
            payload["email"] = f"missing_{field}@example.com"
            payload.pop(field)
            response = self.client.post(self.url, payload, format="json")
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
            self.assertIn(field, response.json())

    def test_registration_rejects_unsupported_state(self):
        payload = dict(self.valid_payload, state="Atlantis")
        response = self.client.post(self.url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("state", response.json())
        self.assertFalse(User.objects.filter(email=payload["email"]).exists())

    def test_registration_rejects_lga_not_in_state(self):
        payload = dict(self.valid_payload, state="Lagos State", lga="Port Harcourt")
        response = self.client.post(self.url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("lga", response.json())

    def test_registration_ignores_client_role_and_organization(self):
        org = Organization.objects.create(
            name="Lagos Agency", code="LAG-AG", state="Lagos State", approval_status="approved"
        )
        payload = dict(
            self.valid_payload,
            email="sneaky@example.com",
            role="admin",
            organization=org.id,
        )
        response = self.client.post(self.url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        user = User.objects.get(email="sneaky@example.com")
        self.assertEqual(user.role, User.ROLE_RESIDENT)
        self.assertIsNone(user.organization)
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)


class PasswordResetPhase5Tests(TestCase):
    """Password reset request/confirm and authenticated change password."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="resident@example.com",
            password="OldSecurePass123!",
            name="Amina Bello",
            state="Lagos State",
            lga="Ikeja",
        )
        self.request_url = reverse("password_reset_request")
        self.confirm_url = reverse("password_reset_confirm")
        self.change_url = reverse("change_password")
        cache.clear()
        mail.outbox = []

    def _request_token(self, email="resident@example.com"):
        response = self.client.post(self.request_url, {"email": email}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return response

    def _latest_token(self):
        body = mail.outbox[-1].body
        self.assertIn("/reset-password?token=", body)
        return body.split("/reset-password?token=")[1].split()[0]

    def test_unknown_email_returns_generic_message_and_sends_no_mail(self):
        response = self._request_token("nobody@example.com")
        self.assertIn("If an account", response.json()["detail"])
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(PasswordResetToken.objects.count(), 0)

    def test_known_email_returns_same_generic_message_and_sends_link(self):
        response = self._request_token()
        self.assertIn("If an account", response.json()["detail"])
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["resident@example.com"])
        token = self._latest_token()
        self.assertTrue(PasswordResetToken.objects.exists())
        stored = PasswordResetToken.objects.first()
        self.assertNotEqual(stored.token_hash, token)
        self.assertEqual(len(stored.token_hash), 64)

    def test_reset_token_is_single_use(self):
        self._request_token()
        token = self._latest_token()
        payload = {
            "token": token,
            "password": "NewSecurePass456!",
            "password_confirm": "NewSecurePass456!",
        }
        first = self.client.post(self.confirm_url, payload, format="json")
        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("NewSecurePass456!"))

        second = self.client.post(
            self.confirm_url,
            {
                "token": token,
                "password": "AnotherSecure789!",
                "password_confirm": "AnotherSecure789!",
            },
            format="json",
        )
        self.assertEqual(second.status_code, status.HTTP_400_BAD_REQUEST)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("NewSecurePass456!"))

    def test_expired_reset_token_is_rejected(self):
        self._request_token()
        token = self._latest_token()
        PasswordResetToken.objects.update(
            expires_at=timezone.now() - timedelta(seconds=1)
        )
        response = self.client.post(
            self.confirm_url,
            {
                "token": token,
                "password": "NewSecurePass456!",
                "password_confirm": "NewSecurePass456!",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("OldSecurePass123!"))

    def test_new_reset_request_invalidates_previous_token(self):
        self._request_token()
        first_token = self._latest_token()
        self._request_token()
        second_token = self._latest_token()
        self.assertNotEqual(first_token, second_token)

        stale = self.client.post(
            self.confirm_url,
            {
                "token": first_token,
                "password": "NewSecurePass456!",
                "password_confirm": "NewSecurePass456!",
            },
            format="json",
        )
        self.assertEqual(stale.status_code, status.HTTP_400_BAD_REQUEST)
        fresh = self.client.post(
            self.confirm_url,
            {
                "token": second_token,
                "password": "NewSecurePass456!",
                "password_confirm": "NewSecurePass456!",
            },
            format="json",
        )
        self.assertEqual(fresh.status_code, status.HTTP_200_OK)

    def test_reset_blacklists_refresh_tokens(self):
        RefreshToken.for_user(self.user)
        self.assertTrue(OutstandingToken.objects.filter(user=self.user).exists())
        self._request_token()
        token = self._latest_token()
        response = self.client.post(
            self.confirm_url,
            {
                "token": token,
                "password": "NewSecurePass456!",
                "password_confirm": "NewSecurePass456!",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(
            OutstandingToken.objects.filter(user=self.user)
            .exclude(blacklistedtoken__isnull=False)
            .exists()
        )

    def test_reset_confirm_validates_password_match_and_strength(self):
        self._request_token()
        token = self._latest_token()
        mismatch = self.client.post(
            self.confirm_url,
            {"token": token, "password": "NewSecurePass456!", "password_confirm": "Other123!"},
            format="json",
        )
        self.assertEqual(mismatch.status_code, status.HTTP_400_BAD_REQUEST)
        weak = self.client.post(
            self.confirm_url,
            {"token": token, "password": "123", "password_confirm": "123"},
            format="json",
        )
        self.assertEqual(weak.status_code, status.HTTP_400_BAD_REQUEST)

    def test_change_password_requires_authentication(self):
        response = self.client.post(
            self.change_url,
            {
                "current_password": "OldSecurePass123!",
                "new_password": "NewSecurePass456!",
                "new_password_confirm": "NewSecurePass456!",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_change_password_wrong_current_rejected(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.post(
            self.change_url,
            {
                "current_password": "WrongPass123!",
                "new_password": "NewSecurePass456!",
                "new_password_confirm": "NewSecurePass456!",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("current_password", response.json())

    def test_change_password_success_and_blacklists_refresh_tokens(self):
        RefreshToken.for_user(self.user)
        self.client.force_authenticate(user=self.user)
        response = self.client.post(
            self.change_url,
            {
                "current_password": "OldSecurePass123!",
                "new_password": "NewSecurePass456!",
                "new_password_confirm": "NewSecurePass456!",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("NewSecurePass456!"))
        self.assertFalse(self.user.check_password("OldSecurePass123!"))
        self.assertFalse(
            OutstandingToken.objects.filter(user=self.user)
            .exclude(blacklistedtoken__isnull=False)
            .exists()
        )

    def test_change_password_rejects_same_password(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.post(
            self.change_url,
            {
                "current_password": "OldSecurePass123!",
                "new_password": "OldSecurePass123!",
                "new_password_confirm": "OldSecurePass123!",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class OrganizationOnboardingPhase5Tests(TestCase):
    """Organization request/claim flow and staff-to-organization assignment."""

    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user(
            email="admin@example.com", password="SecurePass123!", name="Admin User"
        )
        self.admin.role = User.ROLE_ADMIN
        self.admin.is_staff = True
        self.admin.save()
        self.requester = User.objects.create_user(
            email="requester@example.com",
            password="SecurePass123!",
            name="Resident Requester",
            state="Lagos State",
            lga="Ikeja",
        )
        self.other = User.objects.create_user(
            email="other@example.com",
            password="SecurePass123!",
            name="Other Resident",
            state="Lagos State",
            lga="Ikeja",
        )
        self.approved_org = Organization.objects.create(
            name="Lagos State Waste Authority",
            code="LSWA",
            state="Lagos State",
            sectors=["Waste Management"],
            approval_status="approved",
        )
        self.pending_org = Organization.objects.create(
            name="Pending Works Agency",
            code="PWA",
            state="Lagos State",
            sectors=["Public Works"],
            approval_status="pending",
        )
        self.onboarding_url = reverse("organization_onboarding_request")
        self.mine_url = reverse("organization_onboarding_mine")
        self.approved_list_url = reverse("organizations_approved_list")
        self.claims_url = reverse("admin_organization_claims_list")
        cache.clear()
        mail.outbox = []

    def _new_org_payload(self, **overrides):
        payload = {
            "mode": "new",
            "name": "Ikeja Water Board",
            "code": "ikw-01",
            "state": "Lagos State",
            "sectors": ["Water Supply", "Sanitation"],
            "contact_email": "contact@ikw.example.com",
            "contact_phone": "+234-801-234-5678",
            "headquarters": "Alausa, Ikeja",
        }
        payload.update(overrides)
        return payload

    def test_public_approved_organizations_list_contains_only_approved_safe_fields(self):
        response = self.client.get(self.approved_list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        rows = response.json()
        ids = [row["id"] for row in rows]
        self.assertIn(self.approved_org.id, ids)
        self.assertNotIn(self.pending_org.id, ids)
        for row in rows:
            self.assertNotIn("contact_email", row)
            self.assertNotIn("contact_phone", row)
            self.assertNotIn("approval_status", row)

    def test_onboarding_requires_authentication(self):
        response = self.client.post(self.onboarding_url, self._new_org_payload(), format="json")
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        response = self.client.get(self.mine_url)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_admin_cannot_submit_onboarding_request(self):
        self.client.force_authenticate(user=self.admin)
        response = self.client.post(self.onboarding_url, self._new_org_payload(), format="json")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_resident_can_request_new_organization_pending_review(self):
        self.client.force_authenticate(user=self.requester)
        response = self.client.post(self.onboarding_url, self._new_org_payload(), format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.json()
        self.assertEqual(data["code"], "IKW-01")
        self.assertEqual(data["approval_status"], "pending")
        org = Organization.objects.get(code="IKW-01")
        self.assertEqual(org.submitted_by_id, self.requester.id)
        self.assertEqual(org.state, "Lagos State")

    def test_organization_request_validates_state_and_code_and_phone(self):
        self.client.force_authenticate(user=self.requester)
        bad_state = self.client.post(
            self.onboarding_url, self._new_org_payload(state="Atlantis"), format="json"
        )
        self.assertEqual(bad_state.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("state", bad_state.json())

        bad_code = self.client.post(
            self.onboarding_url, self._new_org_payload(code="LSWA"), format="json"
        )
        self.assertEqual(bad_code.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("code", bad_code.json())

        bad_phone = self.client.post(
            self.onboarding_url, self._new_org_payload(contact_phone="abc"), format="json"
        )
        self.assertEqual(bad_phone.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("contact_phone", bad_phone.json())

        dup_sectors = self.client.post(
            self.onboarding_url,
            self._new_org_payload(sectors=["Water Supply", "Water Supply"]),
            format="json",
        )
        self.assertEqual(dup_sectors.status_code, status.HTTP_400_BAD_REQUEST)

    def test_onboarding_mine_scoped_to_authenticated_user(self):
        mine_org = Organization.objects.create(
            name="Requester Org", code="REQ-ORG", state="Lagos State", submitted_by=self.requester
        )
        other_org = Organization.objects.create(
            name="Other Org", code="OTH-ORG", state="Lagos State", submitted_by=self.other
        )
        mine_claim = OrganizationClaimRequest.objects.create(
            user=self.requester, organization=self.approved_org
        )
        other_claim = OrganizationClaimRequest.objects.create(
            user=self.other, organization=self.approved_org
        )
        self.client.force_authenticate(user=self.requester)
        response = self.client.get(self.mine_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual([r["id"] for r in data["organization_requests"]], [mine_org.id])
        self.assertNotIn(other_org.id, [r["id"] for r in data["organization_requests"]])
        self.assertEqual([c["id"] for c in data["claim_requests"]], [mine_claim.id])
        self.assertNotIn(other_claim.id, [c["id"] for c in data["claim_requests"]])

    def test_claim_requires_approved_organization(self):
        self.client.force_authenticate(user=self.requester)
        response = self.client.post(
            self.onboarding_url, {"mode": "claim", "organization": self.pending_org.id}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        missing = self.client.post(
            self.onboarding_url, {"mode": "claim", "organization": 999999}, format="json"
        )
        self.assertEqual(missing.status_code, status.HTTP_404_NOT_FOUND)
        self.assertFalse(OrganizationClaimRequest.objects.exists())

    def test_resident_can_submit_claim_and_duplicate_pending_rejected(self):
        self.client.force_authenticate(user=self.requester)
        payload = {"mode": "claim", "organization": self.approved_org.id, "message": "I work here"}
        first = self.client.post(self.onboarding_url, payload, format="json")
        self.assertEqual(first.status_code, status.HTTP_201_CREATED)
        self.assertEqual(first.json()["status"], "pending")
        self.assertEqual(first.json()["user_id"], self.requester.id)
        duplicate = self.client.post(self.onboarding_url, payload, format="json")
        self.assertEqual(duplicate.status_code, status.HTTP_400_BAD_REQUEST)

    def test_claim_decision_scoped_to_platform_admin(self):
        claim = OrganizationClaimRequest.objects.create(
            user=self.requester, organization=self.approved_org
        )
        url = reverse("admin_organization_claim_decision", args=[claim.id])
        for actor in (self.requester,):
            self.client.force_authenticate(user=actor)
            response = self.client.patch(url, {"status": "approved"}, format="json")
            self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        anon = APIClient().patch(url, {"status": "approved"}, format="json")
        self.assertEqual(anon.status_code, status.HTTP_401_UNAUTHORIZED)
        claim.refresh_from_db()
        self.assertEqual(claim.status, "pending")

    def test_admin_can_list_claims_with_search_and_filters(self):
        OrganizationClaimRequest.objects.create(
            user=self.requester, organization=self.approved_org, message="Please approve"
        )
        self.client.force_authenticate(user=self.admin)
        response = self.client.get(self.claims_url, {"status": "pending", "search": "requester"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["results"][0]["user_email"], "requester@example.com")
        non_admin = APIClient()
        non_admin.force_authenticate(user=self.requester)
        forbidden = non_admin.get(self.claims_url)
        self.assertEqual(forbidden.status_code, status.HTTP_403_FORBIDDEN)

    def test_claim_approval_promotes_resident_assigns_org_and_audits(self):
        claim = OrganizationClaimRequest.objects.create(
            user=self.requester, organization=self.approved_org, message="Please approve"
        )
        self.client.force_authenticate(user=self.admin)
        url = reverse("admin_organization_claim_decision", args=[claim.id])
        response = self.client.patch(url, {"status": "approved", "decision_note": "Verified"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.requester.refresh_from_db()
        self.assertEqual(self.requester.role, User.ROLE_AUTHORITY)
        self.assertEqual(self.requester.organization_id, self.approved_org.id)
        claim.refresh_from_db()
        self.assertEqual(claim.status, "approved")
        self.assertEqual(claim.reviewed_by_id, self.admin.id)
        self.assertTrue(UserRoleHistory.objects.filter(user=self.requester, new_role="authority").exists())
        self.assertTrue(
            UserOrganizationHistory.objects.filter(
                user=self.requester, new_organization=self.approved_org
            ).exists()
        )
        # Decided claims are final
        second = self.client.patch(url, {"status": "rejected"}, format="json")
        self.assertEqual(second.status_code, status.HTTP_400_BAD_REQUEST)

    def test_claim_rejection_is_final_and_does_not_change_role_or_org(self):
        claim = OrganizationClaimRequest.objects.create(
            user=self.requester, organization=self.approved_org
        )
        self.client.force_authenticate(user=self.admin)
        url = reverse("admin_organization_claim_decision", args=[claim.id])
        response = self.client.patch(url, {"status": "rejected", "decision_note": "Not eligible"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.requester.refresh_from_db()
        self.assertEqual(self.requester.role, User.ROLE_RESIDENT)
        self.assertIsNone(self.requester.organization_id)
        again = self.client.patch(url, {"status": "approved"}, format="json")
        self.assertEqual(again.status_code, status.HTTP_400_BAD_REQUEST)

    def test_claim_approval_rejects_user_already_in_another_organization(self):
        other_org = Organization.objects.create(
            name="Other Approved Org", code="OAO", state="Lagos State", approval_status="approved"
        )
        self.requester.role = User.ROLE_AUTHORITY
        self.requester.organization = other_org
        self.requester.save()
        claim = OrganizationClaimRequest.objects.create(
            user=self.requester, organization=self.approved_org
        )
        self.client.force_authenticate(user=self.admin)
        response = self.client.patch(
            reverse("admin_organization_claim_decision", args=[claim.id]),
            {"status": "approved"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.requester.refresh_from_db()
        self.assertEqual(self.requester.organization_id, other_org.id)

    def test_claim_approval_rejects_admin_claimant(self):
        claim = OrganizationClaimRequest.objects.create(
            user=self.admin, organization=self.approved_org
        )
        self.client.force_authenticate(user=self.admin)
        response = self.client.patch(
            reverse("admin_organization_claim_decision", args=[claim.id]),
            {"status": "approved"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.admin.refresh_from_db()
        self.assertEqual(self.admin.role, User.ROLE_ADMIN)
        self.assertIsNone(self.admin.organization_id)

    def test_org_approval_records_reviewer_note_and_emails_requester(self):
        org = Organization.objects.create(
            name="New Request Org",
            code="NRO",
            state="Lagos State",
            sectors=["Health"],
            submitted_by=self.requester,
            approval_status="pending",
        )
        self.client.force_authenticate(user=self.admin)
        response = self.client.patch(
            reverse("admin_organization_approval", args=[org.id]),
            {"approval_status": "approved", "note": "Looks good"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        org.refresh_from_db()
        self.assertEqual(org.approval_status, "approved")
        self.assertEqual(org.reviewed_by_id, self.admin.id)
        self.assertEqual(org.review_note, "Looks good")
        self.assertIsNotNone(org.reviewed_at)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("approved", mail.outbox[0].subject.lower())

        detail = self.client.get(reverse("admin_organization_detail", args=[org.id]))
        self.assertEqual(detail.status_code, status.HTTP_200_OK)
        self.assertEqual(detail.json()["reviewed_by_name"], "Admin User")
        self.assertEqual(detail.json()["submitted_by_email"], "requester@example.com")

    def test_admin_org_detail_includes_authority_users_only(self):
        self.requester.role = User.ROLE_AUTHORITY
        self.requester.organization = self.approved_org
        self.requester.save()
        self.client.force_authenticate(user=self.admin)
        response = self.client.get(
            reverse("admin_organization_detail", args=[self.approved_org.id])
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        users = response.json()["authority_users"]
        self.assertEqual([u["id"] for u in users], [self.requester.id])

    def test_staff_organization_assignment_scoped_to_admin(self):
        self.requester.role = User.ROLE_AUTHORITY
        self.requester.save()
        url = reverse("admin_user_organization_update", args=[self.requester.id])
        self.client.force_authenticate(user=self.requester)
        forbidden = self.client.patch(url, {"organization": self.approved_org.id}, format="json")
        self.assertEqual(forbidden.status_code, status.HTTP_403_FORBIDDEN)
        anon = APIClient().patch(url, {"organization": self.approved_org.id}, format="json")
        self.assertEqual(anon.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_admin_assigns_and_unassigns_authority_staff_to_approved_org(self):
        self.requester.role = User.ROLE_AUTHORITY
        self.requester.save()
        self.client.force_authenticate(user=self.admin)
        url = reverse("admin_user_organization_update", args=[self.requester.id])
        response = self.client.patch(url, {"organization": self.approved_org.id}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["organization_id"], self.approved_org.id)
        self.requester.refresh_from_db()
        self.assertEqual(self.requester.organization_id, self.approved_org.id)
        history = UserOrganizationHistory.objects.get(user=self.requester)
        self.assertEqual(history.changed_by_id, self.admin.id)
        self.assertEqual(history.new_organization_id, self.approved_org.id)

        unassign = self.client.patch(url, {"organization": None}, format="json")
        self.assertEqual(unassign.status_code, status.HTTP_200_OK)
        self.assertIsNone(unassign.json()["organization_id"])
        self.requester.refresh_from_db()
        self.assertIsNone(self.requester.organization_id)
        self.assertEqual(UserOrganizationHistory.objects.filter(user=self.requester).count(), 2)

    def test_staff_assignment_rejects_non_authority_users(self):
        self.client.force_authenticate(user=self.admin)
        for target in (self.requester, self.admin):
            url = reverse("admin_user_organization_update", args=[target.id])
            response = self.client.patch(
                url, {"organization": self.approved_org.id}, format="json"
            )
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
            target.refresh_from_db()
            self.assertIsNone(target.organization_id)
        self.assertFalse(UserOrganizationHistory.objects.exists())

    def test_staff_assignment_rejects_pending_or_missing_org(self):
        self.requester.role = User.ROLE_AUTHORITY
        self.requester.save()
        self.client.force_authenticate(user=self.admin)
        url = reverse("admin_user_organization_update", args=[self.requester.id])
        pending = self.client.patch(
            url, {"organization": self.pending_org.id}, format="json"
        )
        self.assertEqual(pending.status_code, status.HTTP_400_BAD_REQUEST)
        missing = self.client.patch(url, {"organization": 999999}, format="json")
        self.assertEqual(missing.status_code, status.HTTP_400_BAD_REQUEST)
        self.requester.refresh_from_db()
        self.assertIsNone(self.requester.organization_id)

    def test_staff_assignment_rejects_extra_fields_and_missing_target(self):
        self.requester.role = User.ROLE_AUTHORITY
        self.requester.save()
        self.client.force_authenticate(user=self.admin)
        url = reverse("admin_user_organization_update", args=[self.requester.id])
        extra = self.client.patch(
            url,
            {"organization": self.approved_org.id, "role": "admin"},
            format="json",
        )
        self.assertEqual(extra.status_code, status.HTTP_400_BAD_REQUEST)
        not_found = self.client.patch(
            reverse("admin_user_organization_update", args=[999999]),
            {"organization": self.approved_org.id},
            format="json",
        )
        self.assertEqual(not_found.status_code, status.HTTP_404_NOT_FOUND)

    def test_audit_history_includes_organization_entries(self):
        self.requester.role = User.ROLE_AUTHORITY
        self.requester.save()
        self.client.force_authenticate(user=self.admin)
        self.client.patch(
            reverse("admin_user_organization_update", args=[self.requester.id]),
            {"organization": self.approved_org.id},
            format="json",
        )
        response = self.client.get(
            reverse("admin_user_audit_history", args=[self.requester.id])
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        entries = response.json()["history"]
        org_entries = [e for e in entries if e.get("type") == "organization"]
        self.assertEqual(len(org_entries), 1)
        self.assertEqual(org_entries[0]["new_organization_name"], self.approved_org.name)
        self.assertEqual(org_entries[0]["actor_label"], "Platform administrator")


class ReportMapAndLocationPhase6Tests(_ReportFixtureMixin, TestCase):
    """Phase 6: map markers, bbox filtering, live location facets, coords."""

    def setUp(self):
        super().setUp()
        ReportCounter.objects.update_or_create(
            year=timezone.now().year, defaults={"last_number": 100}
        )
        self.report.latitude = 6.5954
        self.report.longitude = 3.3532
        self.report.save(update_fields=["latitude", "longitude"])
        self.abuja_report = Report.objects.create(
            reference="CT-2026-0002",
            title="Broken streetlight in Wuse",
            description="Streetlight has been out for weeks.",
            category=self.category,
            status="Under Review",
            priority="High",
            state="FCT Abuja",
            lga="Bwari",
            location="Wuse Market Road",
            latitude=9.0765,
            longitude=7.3986,
            reporter=self.resident_user,
        )
        self.no_coords_report = Report.objects.create(
            reference="CT-2026-0003",
            title="Legacy report without coordinates",
            description="Reported before geolocation capture.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Old Secretariat",
            latitude=None,
            longitude=None,
            reporter=self.other_resident,
        )
        self.hidden_report = Report.objects.create(
            reference="CT-2026-0004",
            title="Hidden report with coordinates",
            description="Hidden by moderation.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Ikeja GRA",
            latitude=6.6,
            longitude=3.36,
            reporter=self.resident_user,
            is_hidden=True,
        )

    def test_map_markers_only_include_visible_reports_with_coordinates(self):
        response = self.client.get(reverse("report_map_markers"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        ids = {m["id"] for m in data["markers"]}
        self.assertEqual(ids, {self.report.id, self.abuja_report.id})
        self.assertEqual(data["count"], 2)
        self.assertEqual(data["returned"], 2)
        self.assertFalse(data["truncated"])
        self.assertEqual(data["limit"], 500)

    def test_map_markers_apply_state_lga_status_and_search_filters(self):
        response = self.client.get(
            reverse("report_map_markers"), {"state": "FCT Abuja", "lga": "Bwari"}
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = {m["id"] for m in response.json()["markers"]}
        self.assertEqual(ids, {self.abuja_report.id})

        status_response = self.client.get(
            reverse("report_map_markers"), {"status": "Under Review"}
        )
        self.assertEqual(
            {m["id"] for m in status_response.json()["markers"]},
            {self.abuja_report.id},
        )

        search_response = self.client.get(
            reverse("report_map_markers"), {"search": "streetlight"}
        )
        self.assertEqual(
            {m["id"] for m in search_response.json()["markers"]},
            {self.abuja_report.id},
        )

    def test_map_markers_bbox_filters_to_viewport(self):
        response = self.client.get(
            reverse("report_map_markers"),
            {"bbox": "3.0,6.2,3.8,6.9"},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual([m["id"] for m in data["markers"]], [self.report.id])

        list_response = self.client.get(
            reverse("report_list_create"), {"bbox": "3.0,6.2,3.8,6.9"}
        )
        self.assertEqual(list_response.status_code, status.HTTP_200_OK)
        self.assertEqual(list_response.json()["count"], 1)
        self.assertEqual(
            [r["id"] for r in list_response.json()["results"]], [self.report.id]
        )

    def test_bbox_validation_rejects_malformed_and_inverted_bounds(self):
        for bbox in (
            "1,2,3",
            "a,b,c,d",
            "0,0,181,10",
            "0,0,10,91",
            "10,0,5,10",
            "0,10,10,5",
            "NaN,0,10,10",
        ):
            response = self.client.get(reverse("report_list_create"), {"bbox": bbox})
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, bbox)
            self.assertIn("bbox", response.json())

    def test_map_markers_limit_and_truncation(self):
        response = self.client.get(reverse("report_map_markers"), {"limit": 1})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 2)
        self.assertEqual(data["returned"], 1)
        self.assertTrue(data["truncated"])
        self.assertEqual(len(data["markers"]), 1)

        invalid = self.client.get(reverse("report_map_markers"), {"limit": 0})
        self.assertEqual(invalid.status_code, status.HTTP_400_BAD_REQUEST)
        too_big = self.client.get(reverse("report_map_markers"), {"limit": 1001})
        self.assertEqual(too_big.status_code, status.HTTP_400_BAD_REQUEST)

    def test_map_markers_never_expose_reporter_identity(self):
        response = self.client.get(reverse("report_map_markers"))
        marker = response.json()["markers"][0]
        for field in (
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
        ):
            self.assertIn(field, marker)
        self.assertNotIn("reporter", marker)
        self.assertNotIn("reporter_email", marker)
        self.assertNotIn("email", marker)

    def test_locations_endpoint_groups_visible_reports_by_state_and_lga(self):
        response = self.client.get(reverse("report_locations"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["count"], 3)
        states = {s["state"]: s for s in data["states"]}
        self.assertEqual(set(states.keys()), {"FCT Abuja", "Lagos State"})
        self.assertEqual(states["FCT Abuja"]["count"], 1)
        self.assertEqual(states["FCT Abuja"]["lgas"], [{"lga": "Bwari", "count": 1}])
        # Hidden Ikeja report is excluded; remaining Ikeja reports are 2.
        self.assertEqual(states["Lagos State"]["count"], 2)
        self.assertEqual(states["Lagos State"]["lgas"], [{"lga": "Ikeja", "count": 2}])
        self.assertEqual([s["state"] for s in data["states"]], ["FCT Abuja", "Lagos State"])

    def _create_payload(self, **overrides):
        payload = {
            "title": "Drainage blockage on major road",
            "description": "Water has been pooling here for several days.",
            "category": self.category.slug,
            "state": "Lagos State",
            "lga": "Ikeja",
            "location": "Allen Avenue",
            "latitude": 6.6,
            "longitude": 3.35,
        }
        payload.update(overrides)
        return payload

    def test_report_create_validates_coordinate_ranges_and_completeness(self):
        self.client.force_authenticate(user=self.resident_user)
        url = reverse("report_list_create")

        for overrides in (
            {"latitude": 91},
            {"longitude": -181},
            {"latitude": 6.6, "longitude": None},
            {"latitude": None, "longitude": 3.35},
        ):
            response = self.client.post(
                url, self._create_payload(**overrides), format="json"
            )
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, overrides)

        missing_both = self._create_payload()
        missing_both.pop("latitude")
        missing_both.pop("longitude")
        response = self.client.post(url, missing_both, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertIsNone(response.json()["latitude"])

        # The frontend serializes an empty pin as explicit nulls.
        explicit_nulls = self._create_payload(latitude=None, longitude=None)
        null_response = self.client.post(url, explicit_nulls, format="json")
        self.assertEqual(null_response.status_code, status.HTTP_201_CREATED)
        self.assertIsNone(null_response.json()["latitude"])
        self.assertIsNone(null_response.json()["longitude"])

        valid = self.client.post(url, self._create_payload(), format="json")
        self.assertEqual(valid.status_code, status.HTTP_201_CREATED)
        self.assertAlmostEqual(float(valid.json()["latitude"]), 6.6, places=4)

    def test_report_edit_validates_coordinates_and_allows_clearing(self):
        self.client.force_authenticate(user=self.resident_user)
        url = reverse("report_detail_edit", args=[self.report.id])

        # Editing one coordinate preserves the existing pair, so this is valid.
        partial_ok = self.client.patch(url, {"latitude": 6.7}, format="json")
        self.assertEqual(partial_ok.status_code, status.HTTP_200_OK)
        self.assertAlmostEqual(float(partial_ok.json()["latitude"]), 6.7, places=4)

        out_of_range = self.client.patch(
            url, {"latitude": 95, "longitude": 3.35}, format="json"
        )
        self.assertEqual(out_of_range.status_code, status.HTTP_400_BAD_REQUEST)

        cleared = self.client.patch(
            url, {"latitude": None, "longitude": None}, format="json"
        )
        self.assertEqual(cleared.status_code, status.HTTP_200_OK)
        self.assertIsNone(cleared.json()["latitude"])
        self.assertIsNone(cleared.json()["longitude"])

        # With both coordinates cleared, supplying only one is rejected.
        self.report.refresh_from_db()
        self.assertIsNone(self.report.latitude)
        one_only = self.client.patch(url, {"latitude": 6.6}, format="json")
        self.assertEqual(one_only.status_code, status.HTTP_400_BAD_REQUEST)

        # Title-only edit remains valid when coordinates are absent.
        title_only = self.client.patch(url, {"title": "Updated title"}, format="json")
        self.assertEqual(title_only.status_code, status.HTTP_200_OK)

        restored = self.client.patch(
            url, {"latitude": 6.61, "longitude": 3.36}, format="json"
        )
        self.assertEqual(restored.status_code, status.HTTP_200_OK)
        self.report.refresh_from_db()
        self.assertAlmostEqual(float(self.report.latitude), 6.61, places=4)


class PlatformAnalyticsPhase7Tests(_ReportFixtureMixin, TestCase):
    """Phase 7: analytics summaries, SLA breaches, hotspots, CSV export."""

    def setUp(self):
        super().setUp()
        self.now = timezone.now()
        self.org_b = Organization.objects.create(
            name="Org B", code="ORGB", state="FCT Abuja"
        )
        self.water = Category.objects.create(
            name="Water and drainage",
            slug="water",
            description="Drainage issues.",
            sla_hours=24,
            is_active=True,
        )
        # Base report: 2h old, 48h SLA -> on track.
        Report.objects.filter(pk=self.report.pk).update(
            created_at=self.now - timedelta(hours=2)
        )
        self.late_report = Report.objects.create(
            reference="CT-2026-0101",
            title="Overdue refuse pile",
            description="Refuse has not been collected.",
            category=self.category,
            status="In Progress",
            priority="High",
            state="Lagos State",
            lga="Ikeja",
            location="Allen Avenue",
            reporter=self.other_resident,
            assigned_agency=self.org_a,
        )
        Report.objects.filter(pk=self.late_report.pk).update(
            created_at=self.now - timedelta(hours=60)
        )
        self.resolved_report = Report.objects.create(
            reference="CT-2026-0102",
            title="Leaking pipe fixed",
            description="Pipe repaired.",
            category=self.water,
            status="Resolved",
            priority="Normal",
            state="FCT Abuja",
            lga="Bwari",
            location="Wuse Market Road",
            reporter=self.other_resident,
            assigned_agency=self.org_b,
        )
        Report.objects.filter(pk=self.resolved_report.pk).update(
            created_at=self.now - timedelta(hours=30)
        )
        resolved_hist = ReportStatusHistory.objects.create(
            report=self.resolved_report,
            previous_status="In Progress",
            new_status="Resolved",
            changed_by=self.admin_user,
            reason="Fixed",
        )
        ReportStatusHistory.objects.filter(pk=resolved_hist.pk).update(
            changed_at=self.now - timedelta(hours=12)
        )
        self.breached_report = Report.objects.create(
            reference="CT-2026-0103",
            title="Late pothole repair",
            description="Pothole repaired late.",
            category=self.category,
            status="Resolved",
            priority="Normal",
            state="FCT Abuja",
            lga="Gwarinpa",
            location="3rd Avenue",
            reporter=self.other_resident,
            assigned_agency=self.org_b,
        )
        Report.objects.filter(pk=self.breached_report.pk).update(
            created_at=self.now - timedelta(hours=100)
        )
        breached_hist = ReportStatusHistory.objects.create(
            report=self.breached_report,
            previous_status="In Progress",
            new_status="Resolved",
            changed_by=self.admin_user,
            reason="Fixed late",
        )
        ReportStatusHistory.objects.filter(pk=breached_hist.pk).update(
            changed_at=self.now - timedelta(hours=40)
        )
        self.rejected_report = Report.objects.create(
            reference="CT-2026-0104",
            title="Duplicate pothole report",
            description="Duplicate entry.",
            category=self.category,
            status="Rejected",
            priority="Low",
            state="Lagos State",
            lga="Ikeja",
            location="Allen Avenue",
            reporter=self.resident_user,
        )
        ReportSupport.objects.create(report=self.report, user=self.other_resident)
        cache.clear()

    def test_admin_analytics_requires_platform_admin(self):
        for user in (None, self.resident_user, self.auth_user):
            self.client.force_authenticate(user=user)
            allowed_statuses = (
                (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN)
                if user is None
                else (status.HTTP_403_FORBIDDEN,)
            )
            response = self.client.get(reverse("admin_analytics"))
            self.assertIn(response.status_code, allowed_statuses)
            export = self.client.get(reverse("admin_analytics_export"))
            self.assertIn(export.status_code, allowed_statuses)

    def test_admin_analytics_aggregates_totals_trends_and_sla(self):
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(reverse("admin_analytics"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["scope"], "platform")

        totals = data["totals"]
        self.assertEqual(totals["total"], 5)
        self.assertEqual(totals["open"], 2)
        self.assertEqual(totals["resolved"], 2)
        self.assertEqual(totals["rejected"], 1)
        self.assertEqual(totals["total_supporters"], 1)
        self.assertEqual(totals["resolution_rate"], 40.0)

        status_counts = {row["status"]: row["count"] for row in data["status_counts"]}
        self.assertEqual(status_counts["Submitted"], 1)
        self.assertEqual(status_counts["In Progress"], 1)
        self.assertEqual(status_counts["Resolved"], 2)
        self.assertEqual(status_counts["Rejected"], 1)

        # Durations: 18h (24h SLA met) and 60h (48h SLA breached).
        resolution = data["resolution_time"]
        self.assertEqual(resolution["resolved_count"], 2)
        self.assertEqual(resolution["average_hours"], 39.0)
        self.assertEqual(resolution["median_hours"], 39.0)

        sla = data["sla"]
        self.assertEqual(sla["met"], 1)
        self.assertEqual(sla["breached"], 1)
        self.assertEqual(sla["overdue"], 1)
        self.assertEqual(sla["on_track"], 1)
        self.assertEqual(sla["closed"], 1)
        self.assertEqual(sla["tracked"], 4)
        self.assertEqual(sla["breach_total"], 2)
        self.assertEqual(sla["met_rate"], 50.0)

        self.assertEqual(len(data["trends"]), 6)
        self.assertEqual(sum(item["created"] for item in data["trends"]), 5)
        self.assertEqual(sum(item["resolved"] for item in data["trends"]), 2)
        self.assertEqual(data["trends"][-1]["month"], self.now.strftime("%Y-%m"))

        states = {row["state"]: row for row in data["hotspots"]["states"]}
        self.assertEqual(states["Lagos State"]["count"], 3)
        self.assertEqual(states["Lagos State"]["open"], 2)
        self.assertEqual(states["FCT Abuja"]["count"], 2)
        self.assertEqual(data["hotspots"]["lgas"][0]["lga"], "Ikeja")
        self.assertEqual(data["hotspots"]["lgas"][0]["count"], 3)

        categories = {row["slug"]: row for row in data["category_counts"]}
        self.assertEqual(categories["roads"]["count"], 4)
        self.assertEqual(categories["roads"]["resolved"], 1)
        self.assertEqual(categories["water"]["count"], 1)
        self.assertEqual(categories["water"]["resolved"], 1)
        self.assertEqual(categories["water"]["average_hours"], 18.0)

        serialized = str(data)
        self.assertNotIn("resident@example.com", serialized)
        self.assertNotIn("resident2@example.com", serialized)

    def test_admin_analytics_months_query_is_bounded(self):
        self.client.force_authenticate(user=self.admin_user)
        clamped = self.client.get(reverse("admin_analytics"), {"months": 99})
        self.assertEqual(clamped.status_code, status.HTTP_200_OK)
        self.assertEqual(len(clamped.json()["trends"]), 24)

        fallback = self.client.get(reverse("admin_analytics"), {"months": "abc"})
        self.assertEqual(fallback.status_code, status.HTTP_200_OK)
        self.assertEqual(len(fallback.json()["trends"]), 6)

    def test_admin_analytics_csv_export(self):
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(reverse("admin_analytics_export"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response["Content-Type"].startswith("text/csv"))
        self.assertIn("attachment; filename=", response["Content-Disposition"])
        self.assertEqual(response["X-Content-Type-Options"], "nosniff")
        text = response.content.decode("utf-8")
        lines = [line for line in text.splitlines() if line]
        self.assertEqual(lines[0].split(",")[0], "reference")
        self.assertEqual(len(lines), 6)  # header + 5 reports
        self.assertIn("CT-2026-0101", text)
        self.assertIn("breached", text)
        self.assertIn("met", text)
        self.assertNotIn("resident@example.com", text)
        self.assertNotIn("admin@example.com", text)

    def test_csv_export_neutralises_formula_injection(self):
        Report.objects.filter(pk=self.late_report.pk).update(
            title="=HYPERLINK(\"http://evil.test\",\"click\")"
        )
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(reverse("admin_analytics_export"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        text = response.content.decode("utf-8")
        self.assertIn("'=HYPERLINK(", text)
        self.assertNotIn("\n=HYPERLINK(", text)

    def test_authority_analytics_is_organization_scoped(self):
        hidden_assigned = Report.objects.create(
            reference="CT-2026-0105",
            title="Hidden assigned report",
            description="Hidden by moderation.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Ikeja GRA",
            reporter=self.resident_user,
            assigned_agency=self.org_a,
            is_hidden=True,
        )
        self.assertTrue(hidden_assigned.is_hidden)
        self.client.force_authenticate(user=self.auth_user)
        response = self.client.get(reverse("authority_analytics"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["scope"], "organization")
        self.assertEqual(data["organization"]["code"], "ORGA")
        self.assertEqual(data["totals"]["total"], 2)
        self.assertEqual(data["totals"]["open"], 2)
        self.assertEqual(data["hotspots"]["states"][0]["state"], "Lagos State")
        self.assertEqual(
            {row["slug"]: row["count"] for row in data["category_counts"]},
            {"roads": 2},
        )

        export = self.client.get(reverse("authority_analytics_export"))
        self.assertEqual(export.status_code, status.HTTP_200_OK)
        self.assertIn("ORGA-reports-", export["Content-Disposition"])
        text = export.content.decode("utf-8")
        self.assertIn("CT-2026-0001", text)
        self.assertIn("CT-2026-0101", text)
        self.assertNotIn("CT-2026-0102", text)
        self.assertNotIn("CT-2026-0103", text)
        self.assertNotIn("CT-2026-0105", text)

    def test_authority_analytics_requires_organization_and_role(self):
        unassigned = User.objects.create_user(
            email="unassigned-analytics@example.com", password="SecurePass123!"
        )
        unassigned.role = "authority"
        unassigned.organization = None
        unassigned.save()
        self.client.force_authenticate(user=unassigned)
        for name in ("authority_analytics", "authority_analytics_export"):
            response = self.client.get(reverse(name))
            self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        self.client.force_authenticate(user=self.admin_user)
        self.assertEqual(
            self.client.get(reverse("authority_analytics")).status_code,
            status.HTTP_403_FORBIDDEN,
        )


class ProductionHardeningPhase8Tests(TestCase):
    """Phase 8: uptime probes, request ids, structured logs, throttles,
    email failure handling, production checks, media opt-in and deployment
    settings (S3 storage, Redis cache, Sentry, PostgreSQL, JSON logging)."""

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.client = APIClient()

    # --- Health / readiness probes -------------------------------------

    def test_health_liveness_returns_ok_without_database(self):
        with mock.patch("core.views._database_ready") as ready:
            response = self.client.get(reverse("health"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["status"], "ok")
        ready.assert_not_called()

    def test_health_ready_returns_ok_when_database_responds(self):
        response = self.client.get(reverse("health_ready"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = response.json()
        self.assertEqual(payload["status"], "ok")
        self.assertEqual(payload["checks"]["database"], "ok")

    def test_health_ready_returns_503_without_leaking_error(self):
        with mock.patch("core.views._database_ready", return_value=False):
            response = self.client.get(reverse("health_ready"))
        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        payload = response.json()
        self.assertEqual(payload["status"], "error")
        self.assertEqual(payload["checks"]["database"], "error")
        self.assertNotIn("Traceback", response.content.decode("utf-8"))

    # --- Request correlation id middleware -----------------------------

    def test_generated_request_id_is_returned_on_response(self):
        response = self.client.get(reverse("health"))
        request_id = response["X-Request-ID"]
        self.assertRegex(request_id, r"^[0-9a-f]{32}$")

    def test_safe_client_request_id_is_preserved(self):
        supplied = "client-req_123.abc"
        response = self.client.get(reverse("health"), HTTP_X_REQUEST_ID=supplied)
        self.assertEqual(response["X-Request-ID"], supplied)

    def test_unsafe_client_request_id_is_replaced(self):
        supplied = "bad id with spaces\r\nX-Injected: 1"
        response = self.client.get(reverse("health"), HTTP_X_REQUEST_ID=supplied)
        request_id = response["X-Request-ID"]
        self.assertRegex(request_id, r"^[0-9a-f]{32}$")
        self.assertNotEqual(request_id, supplied)

    def test_request_completion_is_logged_with_correlation_id(self):
        with self.assertLogs("civictrace.requests", level="INFO") as captured:
            response = self.client.get(reverse("health"))
        request_id = response["X-Request-ID"]
        records = [
            record
            for record in captured.records
            if record.getMessage() == "request_completed"
        ]
        self.assertTrue(records, captured.output)
        completion = records[-1]
        self.assertEqual(completion.request_id, request_id)
        self.assertEqual(completion.method, "GET")
        self.assertEqual(completion.path, "/api/v1/health/")
        self.assertEqual(completion.status_code, 200)
        self.assertIn("duration_ms", completion.__dict__)

    # --- Structured JSON logging ---------------------------------------

    def test_json_formatter_emits_structured_fields(self):
        import json
        import logging
        import sys

        from config.log_formatters import JsonFormatter

        record = logging.LogRecord(
            "civictrace.requests",
            logging.INFO,
            __file__,
            1,
            "request_completed",
            (),
            None,
        )
        record.request_id = "abc123"
        record.method = "GET"
        record.path = "/api/v1/health/"
        record.status_code = 200
        record.duration_ms = 1.5
        try:
            raise ValueError("boom")
        except ValueError:
            record.exc_info = sys.exc_info()

        formatter = JsonFormatter()
        payload = json.loads(formatter.format(record))
        self.assertEqual(payload["level"], "INFO")
        self.assertEqual(payload["logger"], "civictrace.requests")
        self.assertEqual(payload["message"], "request_completed")
        self.assertEqual(payload["request_id"], "abc123")
        self.assertEqual(payload["method"], "GET")
        self.assertEqual(payload["path"], "/api/v1/health/")
        self.assertEqual(payload["status_code"], 200)
        self.assertEqual(payload["duration_ms"], 1.5)
        self.assertIn("ValueError: boom", payload["exception"])
        self.assertIn("timestamp", payload)

    def test_logging_configuration_has_json_and_console_formatters(self):
        self.assertEqual(
            settings.LOGGING["formatters"]["json"]["()"],
            "config.log_formatters.JsonFormatter",
        )
        self.assertIn("request_id", settings.LOGGING["filters"])
        self.assertEqual(
            settings.LOGGING["handlers"]["console"]["filters"], ["request_id"]
        )

    # --- Rate limits / abuse handling ----------------------------------

    def _report_payload(self, index=0):
        return {
            "title": f"Pothole report {index}",
            "description": "A deep pothole near the junction.",
            "category": "roads",
            "state": "Lagos State",
            "lga": "Ikeja",
            "location": "Main Street near junction",
            "latitude": 6.5954,
            "longitude": 3.3532,
        }

    def test_report_creation_throttled_after_ten_per_hour(self):
        from core.views import ReportCreateRateThrottle

        self.assertEqual(ReportCreateRateThrottle.rate, "10/hour")
        resident = User.objects.create_user(
            email="throttled-resident@example.com",
            password="SecurePass123!",
        )
        Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        self.client.force_authenticate(user=resident)
        url = reverse("report_list_create")
        for index in range(10):
            response = self.client.post(
                url, self._report_payload(index), format="json"
            )
            self.assertEqual(
                response.status_code,
                status.HTTP_201_CREATED,
                f"request {index + 1} failed: {response.content!r}",
            )

        blocked = self.client.post(url, self._report_payload(10), format="json")
        self.assertEqual(
            blocked.status_code, status.HTTP_429_TOO_MANY_REQUESTS
        )

        # Public listing GETs are never throttled by report creation limit.
        listing = self.client.get(url)
        self.assertEqual(listing.status_code, status.HTTP_200_OK)

        # A different resident has an independent bucket.
        other = User.objects.create_user(
            email="other-resident@example.com",
            password="SecurePass123!",
        )
        self.client.force_authenticate(user=other)
        allowed = self.client.post(url, self._report_payload(11), format="json")
        self.assertEqual(allowed.status_code, status.HTTP_201_CREATED)

    def test_photo_upload_throttled_and_get_listing_not_throttled(self):
        from core.views import MediaUploadRateThrottle

        self.assertEqual(MediaUploadRateThrottle.rate, "60/hour")
        resident = User.objects.create_user(
            email="upload-resident@example.com",
            password="SecurePass123!",
        )
        category = Category.objects.create(
            name="Roads and potholes",
            slug="roads",
            description="Potholes.",
            sla_hours=48,
            is_active=True,
        )
        report = Report.objects.create(
            reference="CT-2026-9001",
            title="Upload throttle report",
            description="Test description.",
            category=category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Test location",
            reporter=resident,
        )
        self.client.force_authenticate(user=resident)
        url = reverse("report_photos_list_create", args=[report.id])
        for _ in range(60):
            # Invalid payloads still count toward the upload throttle.
            response = self.client.post(url, {}, format="multipart")
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        blocked = self.client.post(url, {}, format="multipart")
        self.assertEqual(
            blocked.status_code, status.HTTP_429_TOO_MANY_REQUESTS
        )
        listing = self.client.get(url)
        self.assertEqual(listing.status_code, status.HTTP_200_OK)

    def test_support_and_flag_throttles_are_configured(self):
        from core.views import (
            CommentCreateRateThrottle,
            FlagRateThrottle,
            SupportRateThrottle,
        )

        self.assertEqual(SupportRateThrottle.rate, "20/min")
        self.assertEqual(FlagRateThrottle.rate, "5/min")
        self.assertEqual(CommentCreateRateThrottle.rate, "5/min")

    # --- Transactional email failure handling --------------------------

    def test_password_reset_email_failure_is_logged_not_raised(self):
        User.objects.create_user(
            email="reset-target@example.com",
            password="SecurePass123!",
        )
        with mock.patch(
            "core.views.send_mail", side_effect=RuntimeError("smtp unavailable")
        ) as mocked_send:
            with self.assertLogs("civictrace.core", level="ERROR") as captured:
                response = self.client.post(
                    reverse("password_reset_request"),
                    {"email": "reset-target@example.com"},
                    format="json",
                )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("If an account", response.json()["detail"])
        self.assertTrue(mocked_send.called)
        self.assertFalse(mocked_send.call_args.kwargs["fail_silently"])
        self.assertTrue(
            any("transactional_email_failed" in line for line in captured.output),
            captured.output,
        )

    # --- Production hardening system checks ----------------------------

    def test_hardening_checks_warn_on_development_defaults(self):
        from core.checks import production_hardening_checks

        with override_settings(
            IS_PRODUCTION=True,
            EMAIL_BACKEND="django.core.mail.backends.console.EmailBackend",
            SERVE_MEDIA_FILES=False,
            AWS_STORAGE_BUCKET_NAME="",
            SECRET_KEY="short-secret",
            SECURE_SSL_REDIRECT=False,
            REDIS_URL="",
        ):
            ids = {issue.id for issue in production_hardening_checks(None)}
        self.assertTrue(
            {"core.W001", "core.W002", "core.W003", "core.I001", "core.I002"}
            <= ids,
            ids,
        )

    def test_hardening_checks_clean_when_configured(self):
        from core.checks import production_hardening_checks

        with override_settings(
            IS_PRODUCTION=True,
            EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend",
            SERVE_MEDIA_FILES=False,
            AWS_STORAGE_BUCKET_NAME="civictrace-media",
            SECRET_KEY="x" * 64,
            SECURE_SSL_REDIRECT=True,
            REDIS_URL="redis://cache.internal:6379/1",
        ):
            self.assertEqual(production_hardening_checks(None), [])

    def test_hardening_checks_skip_outside_production(self):
        from core.checks import production_hardening_checks

        with override_settings(
            IS_PRODUCTION=False,
            EMAIL_BACKEND="django.core.mail.backends.console.EmailBackend",
            AWS_STORAGE_BUCKET_NAME="",
            SERVE_MEDIA_FILES=False,
            SECRET_KEY="dev",
            REDIS_URL="",
        ):
            self.assertEqual(production_hardening_checks(None), [])

    # --- Media storage / serving opt-in --------------------------------

    def test_default_storage_is_filesystem_in_development(self):
        self.assertEqual(
            settings.STORAGES["default"]["BACKEND"],
            "django.core.files.storage.FileSystemStorage",
        )

    def test_serve_media_files_opt_in_serves_uploaded_media(self):
        import config.urls as project_urls

        self.addCleanup(clear_url_caches)
        media_root = tempfile.mkdtemp(prefix="civictrace_serve_media_")
        self.addCleanup(shutil.rmtree, media_root, ignore_errors=True)
        os.makedirs(os.path.join(media_root, "report_photos"))
        probe_path = os.path.join(media_root, "report_photos", "probe.txt")
        with open(probe_path, "w", encoding="utf-8") as handle:
            handle.write("media-ok")

        try:
            with override_settings(
                DEBUG=False,
                SERVE_MEDIA_FILES=True,
                MEDIA_ROOT=media_root,
            ):
                reload(project_urls)
                clear_url_caches()
                response = self.client.get("/media/report_photos/probe.txt")
                self.assertEqual(response.status_code, status.HTTP_200_OK)
                if response.streaming:
                    content = b"".join(response.streaming_content)
                else:
                    content = response.content
                self.assertEqual(content, b"media-ok")
        finally:
            # Rebuild URLconf under normal settings so no route leaks.
            reload(project_urls)
            clear_url_caches()

        with self.assertRaises(Resolver404):
            resolve("/media/report_photos/probe.txt")

    # --- Production settings validation (subprocess import) ------------

    def test_production_settings_wire_s3_redis_sentry_postgres_and_json_logs(self):
        import json
        import subprocess
        import sys

        env = os.environ.copy()
        env.update(
            {
                "DJANGO_SETTINGS_MODULE": "config.settings",
                "DJANGO_ENV": "production",
                "DEBUG": "False",
                "SECRET_KEY": "s" * 64,
                "ALLOWED_HOSTS": "api.civictrace.example",
                "DATABASE_URL": (
                    "postgres://civic:secret@db.internal:5432/civictrace"
                    "?sslmode=require"
                ),
                "REDIS_URL": "redis://cache.internal:6379/1",
                "AWS_STORAGE_BUCKET_NAME": "civictrace-media",
                "AWS_S3_REGION_NAME": "eu-west-1",
                "AWS_S3_ENDPOINT_URL": "https://r2.example.test",
                "AWS_S3_CUSTOM_DOMAIN": "cdn.civictrace.example",
                "AWS_LOCATION": "uploads",
                "AWS_ACCESS_KEY_ID": "test-access-key",
                "AWS_SECRET_ACCESS_KEY": "test-secret-key",
                "AWS_QUERYSTRING_AUTH": "False",
                "EMAIL_BACKEND": "django.core.mail.backends.smtp.EmailBackend",
                "EMAIL_HOST": "smtp.example.test",
                "EMAIL_TIMEOUT": "15",
                "SENTRY_DSN": "https://public@o0.ingest.sentry.io/0",
                "SENTRY_TRACES_SAMPLE_RATE": "0.25",
                "LOG_LEVEL": "INFO",
                "APP_VERSION": "8.0.0-test",
            }
        )
        probe = (
            "import json;"
            "from django.conf import settings;"
            "from django.core.files.storage import storages;"
            "storage = storages['default'];"
            "print(json.dumps({"
            "'is_production': settings.IS_PRODUCTION,"
            "'debug': settings.DEBUG,"
            "'storage_class': type(storage).__name__,"
            "'storage_bucket': storage.bucket_name,"
            "'storage_location': storage.location,"
            "'storage_custom_domain': storage.custom_domain,"
            "'storage_backend': settings.STORAGES['default']['BACKEND'],"
            "'storage_options': settings.STORAGES['default']['OPTIONS'],"
            "'cache_backend': settings.CACHES['default']['BACKEND'],"
            "'cache_location': settings.CACHES['default']['LOCATION'],"
            "'log_formatter': settings.LOGGING['handlers']['console']['formatter'],"
            "'sentry_dsn': settings.SENTRY_DSN,"
            "'email_timeout': settings.EMAIL_TIMEOUT,"
            "'db_engine': settings.DATABASES['default']['ENGINE'],"
            "'db_conn_max_age': settings.DATABASES['default']['CONN_MAX_AGE'],"
            "'db_options': settings.DATABASES['default'].get('OPTIONS', {}),"
            "'version': settings.APP_VERSION,"
            "}))"
        )
        result = subprocess.run(
            [sys.executable, "-c", probe],
            cwd=str(settings.BASE_DIR),
            env=env,
            capture_output=True,
            text=True,
            timeout=60,
        )
        self.assertEqual(
            result.returncode,
            0,
            f"settings import failed: {result.stderr}",
        )
        payload = json.loads(result.stdout.strip().splitlines()[-1])
        self.assertTrue(payload["is_production"])
        self.assertFalse(payload["debug"])
        self.assertEqual(
            payload["storage_backend"], "storages.backends.s3.S3Storage"
        )
        self.assertEqual(payload["storage_class"], "S3Storage")
        self.assertEqual(payload["storage_bucket"], "civictrace-media")
        self.assertEqual(payload["storage_location"], "uploads")
        self.assertEqual(payload["storage_custom_domain"], "cdn.civictrace.example")
        options = payload["storage_options"]
        self.assertEqual(options["bucket_name"], "civictrace-media")
        self.assertEqual(options["region_name"], "eu-west-1")
        self.assertEqual(options["endpoint_url"], "https://r2.example.test")
        self.assertEqual(options["custom_domain"], "cdn.civictrace.example")
        self.assertEqual(options["location"], "uploads")
        self.assertFalse(options["querystring_auth"])
        self.assertEqual(
            options["access_key"], "test-access-key"
        )
        self.assertEqual(options["secret_key"], "test-secret-key")
        self.assertEqual(
            payload["cache_backend"],
            "django.core.cache.backends.redis.RedisCache",
        )
        self.assertEqual(payload["cache_location"], "redis://cache.internal:6379/1")
        self.assertEqual(payload["log_formatter"], "json")
        self.assertEqual(
            payload["sentry_dsn"], "https://public@o0.ingest.sentry.io/0"
        )
        self.assertEqual(payload["email_timeout"], 15)
        self.assertEqual(
            payload["db_engine"], "django.db.backends.postgresql"
        )
        self.assertEqual(payload["db_conn_max_age"], 600)
        self.assertEqual(payload["db_options"], {"sslmode": "require"})
        self.assertEqual(payload["version"], "8.0.0-test")



# ===========================================================================
# Phase 9: Deterministic triage, clustering and impact scoring
# ===========================================================================


class DeterministicTriagePhase9Tests(_ReportFixtureMixin, TestCase):
    """Scoring, clustering, scoping, apply/override audit and freshness."""

    def setUp(self):
        super().setUp()
        self.now = timezone.now()
        self.drainage = Category.objects.create(
            name="Drainage and flooding",
            slug="drainage",
            description="Flooding.",
            sla_hours=36,
            is_active=True,
        )
        self.org_b = Organization.objects.create(
            name="Org B", code="ORGB", state="Oyo State"
        )
        self.auth_b_user = User.objects.create_user(
            email="authority-b@example.com", password="SecurePass123!"
        )
        self.auth_b_user.role = "authority"
        self.auth_b_user.organization = self.org_b
        self.auth_b_user.save()
        cache.clear()

    def _make_report(self, reference, **overrides):
        defaults = dict(
            reference=reference,
            title="Test report",
            description="Description.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Allen Avenue",
            reporter=self.other_resident,
            assigned_agency=self.org_a,
        )
        defaults.update(overrides)
        return Report.objects.create(**defaults)

    def test_severity_keyword_scoring_is_capped_and_deterministic(self):
        from core import triage as triage_engine

        text = "Building collapse with electrocution and fire; injured residents"
        first = triage_engine.severity_score(text)
        second = triage_engine.severity_score(text)
        self.assertEqual(first, second)
        self.assertEqual(first, 25)
        self.assertEqual(triage_engine.severity_score("routine street issue"), 0)
        self.assertEqual(
            triage_engine.severity_keyword_matches("A fire and a collapse"),
            [("collapse", 8), ("fire", 7)],
        )

    def test_band_and_priority_thresholds(self):
        from core import triage as triage_engine

        self.assertEqual(triage_engine.priority_for_score(0), "Low")
        self.assertEqual(triage_engine.priority_for_score(21), "Low")
        self.assertEqual(triage_engine.priority_for_score(22), "Normal")
        self.assertEqual(triage_engine.priority_for_score(45), "High")
        self.assertEqual(triage_engine.priority_for_score(70), "Critical")
        self.assertEqual(triage_engine.band_for_score(22), "Medium")
        self.assertEqual(triage_engine.band_for_score(45), "High")
        self.assertEqual(triage_engine.band_for_score(70), "Critical")
        self.assertEqual(triage_engine.band_for_score(10), "Low")

    def test_impact_factors_sum_to_score_and_explain_each_factor(self):
        from core import triage as triage_engine

        report = self._make_report(
            "CT-2026-2001",
            title="Collapsed culvert causing flooding",
            description="Residents are trapped and a child was injured.",
            created_at=self.now - timedelta(hours=2),
        )
        # Force created_at in the past (auto_now_add overrides on create).
        Report.objects.filter(pk=report.pk).update(
            created_at=self.now - timedelta(hours=2)
        )
        report.refresh_from_db()
        ReportSupport.objects.create(report=report, user=self.resident_user)
        ReportSupport.objects.create(report=report, user=self.other_resident)
        factors, score = triage_engine.compute_impact_factors(
            report, cluster=None, now=self.now
        )
        self.assertEqual(len(factors), 6)
        self.assertEqual(score, sum(item["value"] for item in factors))
        keys = {item["key"] for item in factors}
        self.assertEqual(
            keys,
            {
                "severity",
                "support",
                "cluster",
                "recency",
                "sla_pressure",
                "category_urgency",
            },
        )
        values = {item["key"]: item for item in factors}
        self.assertEqual(values["support"]["value"], 2)
        self.assertEqual(values["recency"]["value"], 15)
        self.assertEqual(values["category_urgency"]["value"], 4)
        self.assertGreater(values["severity"]["value"], 15)
        for item in factors:
            self.assertIn("detail", item)
            self.assertLessEqual(item["value"], item["max"])

        factors_again, score_again = triage_engine.compute_impact_factors(
            report, cluster=None, now=self.now
        )
        self.assertEqual(factors, factors_again)
        self.assertEqual(score, score_again)

    def test_closed_report_has_no_sla_pressure(self):
        from core import triage as triage_engine

        report = self._make_report(
            "CT-2026-2002", status="Resolved", description="Fixed."
        )
        Report.objects.filter(pk=report.pk).update(
            created_at=self.now - timedelta(hours=100)
        )
        report.refresh_from_db()
        factors, _ = triage_engine.compute_impact_factors(
            report, cluster=None, now=self.now
        )
        values = {item["key"]: item for item in factors}
        self.assertEqual(values["sla_pressure"]["value"], 0)
        self.assertIn("closed", values["sla_pressure"]["detail"].lower())

    def test_nearby_same_category_reports_cluster(self):
        from core import triage as triage_engine

        first = self._make_report(
            "CT-2026-2010",
            latitude=6.595400,
            longitude=3.353200,
            title="Pothole on Main Street",
        )
        triage_a = triage_engine.refresh_report_triage(first, now=self.now)
        self.assertIsNotNone(triage_a.cluster_id)
        self.assertEqual(triage_a.cluster.report_count, 1)

        second = self._make_report(
            "CT-2026-2011",
            latitude=6.595800,
            longitude=3.353500,
            title="Another pothole nearby",
        )
        triage_b = triage_engine.refresh_report_triage(second, now=self.now)
        self.assertEqual(triage_b.cluster_id, triage_a.cluster_id)
        triage_a.refresh_from_db()
        self.assertEqual(triage_b.cluster.report_count, 2)
        cluster_factor = {
            item["key"]: item["value"] for item in triage_b.factors
        }["cluster"]
        self.assertEqual(cluster_factor, 3)

        # Same location but a different category must not join the cluster.
        flood = self._make_report(
            "CT-2026-2012",
            category=self.drainage,
            latitude=6.595500,
            longitude=3.353300,
            title="Blocked drain",
        )
        triage_c = triage_engine.refresh_report_triage(flood, now=self.now)
        self.assertNotEqual(triage_c.cluster_id, triage_a.cluster_id)
        self.assertEqual(triage_c.cluster.report_count, 1)

        # Same category but far away must not join either.
        far = self._make_report(
            "CT-2026-2013",
            latitude=6.700000,
            longitude=3.500000,
            title="Far pothole",
        )
        triage_d = triage_engine.refresh_report_triage(far, now=self.now)
        self.assertNotEqual(triage_d.cluster_id, triage_a.cluster_id)

    def test_cluster_window_excludes_stale_clusters(self):
        from core import triage as triage_engine

        stale = self._make_report(
            "CT-2026-2020",
            latitude=7.000000,
            longitude=4.000000,
        )
        Report.objects.filter(pk=stale.pk).update(
            created_at=self.now - timedelta(days=60)
        )
        stale.refresh_from_db()
        stale_triage = triage_engine.refresh_report_triage(stale, now=self.now)
        fresh = self._make_report(
            "CT-2026-2021",
            latitude=7.000100,
            longitude=4.000100,
        )
        fresh_triage = triage_engine.refresh_report_triage(fresh, now=self.now)
        self.assertNotEqual(stale_triage.cluster_id, fresh_triage.cluster_id)

    def test_hidden_report_leaves_cluster_and_restores(self):
        from core import triage as triage_engine

        first = self._make_report(
            "CT-2026-2030", latitude=6.595400, longitude=3.353200
        )
        triage_engine.refresh_report_triage(first, now=self.now)
        second = self._make_report(
            "CT-2026-2031", latitude=6.595500, longitude=3.353300
        )
        triage_b = triage_engine.refresh_report_triage(second, now=self.now)
        cluster_id = triage_b.cluster_id
        self.assertEqual(triage_b.cluster.report_count, 2)

        second.is_hidden = True
        second.save(update_fields=["is_hidden"])
        triage_b = triage_engine.refresh_report_triage(second, now=self.now)
        self.assertIsNone(triage_b.cluster_id)
        cluster = triage_engine.ReportCluster.objects.get(pk=cluster_id)
        self.assertEqual(cluster.report_count, 1)

        second.is_hidden = False
        second.save(update_fields=["is_hidden"])
        triage_b = triage_engine.refresh_report_triage(second, now=self.now)
        self.assertEqual(triage_b.cluster_id, cluster_id)

    def test_report_creation_and_support_toggle_refresh_triage(self):
        from core.models import ReportTriage as TriageModel

        # Remove the fixture report so reference allocation starts fresh.
        self.report.delete()
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.post(
            reverse("report_list_create"),
            data={
                "title": "Exposed live wire on street",
                "description": "A dangerous exposed wire is hanging near the school.",
                "category": "roads",
                "state": "Lagos State",
                "lga": "Ikeja",
                "location": "Main Street",
                "latitude": 6.5954,
                "longitude": 3.3532,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        report_id = response.json()["id"]
        triage = TriageModel.objects.get(report_id=report_id)
        self.assertGreater(triage.score, 0)
        self.assertEqual(len(triage.factors), 6)
        support_before = {
            f["key"]: f["value"] for f in triage.factors
        }["support"]

        self.client.force_authenticate(user=self.other_resident)
        toggle = self.client.post(
            reverse("report_support_toggle", args=[report_id])
        )
        self.assertEqual(toggle.status_code, status.HTTP_200_OK)
        triage.refresh_from_db()
        support_after = {
            f["key"]: f["value"] for f in triage.factors
        }["support"]
        self.assertEqual(support_after, support_before + 1)

    def test_triage_overview_is_scoped_and_excludes_hidden(self):
        from core import triage as triage_engine

        own = self._make_report(
            "CT-2026-2040",
            title="Collapsed bridge",
            description="Collapsed bridge, injured residents.",
            latitude=6.5954,
            longitude=3.3532,
        )
        other = self._make_report(
            "CT-2026-2041",
            title="Other organization issue",
            description="Fire outbreak.",
            assigned_agency=self.org_b,
            latitude=6.5955,
            longitude=3.3533,
        )
        hidden = self._make_report(
            "CT-2026-2042",
            title="Hidden report",
            description="Collapse and fire.",
            is_hidden=True,
        )
        for report in (own, other, hidden):
            triage_engine.refresh_report_triage(report, now=self.now)

        self.client.force_authenticate(user=self.auth_user)
        response = self.client.get(reverse("authority_triage_overview"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = response.json()
        self.assertEqual(body["scope"], "organization")
        references = [item["report"]["reference"] for item in body["top_reports"]]
        self.assertIn("CT-2026-2040", references)
        self.assertNotIn("CT-2026-2041", references)
        self.assertNotIn("CT-2026-2042", references)
        # Authority cluster payload is limited to its own org's reports.
        for cluster in body["clusters"]:
            self.assertEqual(cluster["report_count"], 1)
            self.assertEqual(
                [m["reference"] for m in cluster["members"]], ["CT-2026-2040"]
            )

        self.client.force_authenticate(user=self.admin_user)
        admin_response = self.client.get(reverse("admin_triage_overview"))
        self.assertEqual(admin_response.status_code, status.HTTP_200_OK)
        admin_refs = [
            item["report"]["reference"]
            for item in admin_response.json()["top_reports"]
        ]
        self.assertIn("CT-2026-2040", admin_refs)
        self.assertIn("CT-2026-2041", admin_refs)
        self.assertNotIn("CT-2026-2042", admin_refs)
        admin_clusters = {
            c["report_count"]: c for c in admin_response.json()["clusters"]
        }
        self.assertIn(2, admin_clusters)

    def test_triage_detail_hides_reporter_identity(self):
        from core import triage as triage_engine

        report = self._make_report(
            "CT-2026-2050",
            latitude=6.5954,
            longitude=3.3532,
            title="Burst water pipe",
            description="Water is gushing out.",
        )
        triage_engine.refresh_report_triage(report, now=self.now)
        self.client.force_authenticate(user=self.admin_user)
        response = self.client.get(
            reverse("admin_report_triage", args=[report.id])
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = response.json()
        raw = response.content.decode("utf-8")
        self.assertNotIn("resident2@example.com", raw)
        self.assertNotIn("reporter", raw)
        self.assertNotIn('"email"', raw)
        self.assertEqual(body["score"], sum(f["value"] for f in body["factors"]))
        self.assertEqual(body["report"]["reference"], "CT-2026-2050")
        self.assertIsNotNone(body["cluster"])

    def test_authority_triage_detail_scope(self):
        report = self._make_report("CT-2026-2055")
        self.client.force_authenticate(user=self.auth_user)
        ok = self.client.get(reverse("authority_report_triage", args=[report.id]))
        self.assertEqual(ok.status_code, status.HTTP_200_OK)
        self.client.force_authenticate(user=self.auth_b_user)
        denied = self.client.get(
            reverse("authority_report_triage", args=[report.id])
        )
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)
        self.client.force_authenticate(user=self.resident_user)
        resident = self.client.get(
            reverse("authority_report_triage", args=[report.id])
        )
        self.assertEqual(resident.status_code, status.HTTP_403_FORBIDDEN)

    def test_apply_and_override_priority_with_audit(self):
        from core.models import ReportTriageDecision

        report = self._make_report("CT-2026-2060")
        self.client.force_authenticate(user=self.admin_user)
        triage = self.client.get(
            reverse("admin_report_triage", args=[report.id])
        ).json()
        suggested = triage["suggested_priority"]

        applied = self.client.post(
            reverse("admin_report_triage_apply", args=[report.id]),
            data={"decision": "accept", "note": "Matches score."},
            format="json",
        )
        self.assertEqual(applied.status_code, status.HTTP_200_OK)
        body = applied.json()
        self.assertEqual(body["decision"]["decision"], "accepted")
        self.assertEqual(body["decision"]["new_priority"], suggested)
        self.assertEqual(body["triage"]["current_priority"], suggested)
        report.refresh_from_db()
        self.assertEqual(report.priority, suggested)

        override = self.client.post(
            reverse("admin_report_triage_apply", args=[report.id]),
            data={"decision": "override", "priority": "Critical", "note": "VIP visit."},
            format="json",
        )
        self.assertEqual(override.status_code, status.HTTP_200_OK)
        self.assertEqual(override.json()["decision"]["decision"], "overridden")
        report.refresh_from_db()
        self.assertEqual(report.priority, "Critical")
        self.assertEqual(
            ReportTriageDecision.objects.filter(report=report).count(), 2
        )

    def test_apply_validation_and_permissions(self):
        report = self._make_report("CT-2026-2065")
        self.client.force_authenticate(user=self.admin_user)
        missing = self.client.post(
            reverse("admin_report_triage_apply", args=[report.id]),
            data={"decision": "override"},
            format="json",
        )
        self.assertEqual(missing.status_code, status.HTTP_400_BAD_REQUEST)
        invalid = self.client.post(
            reverse("admin_report_triage_apply", args=[report.id]),
            data={"decision": "override", "priority": "Urgent"},
            format="json",
        )
        self.assertEqual(invalid.status_code, status.HTTP_400_BAD_REQUEST)

        self.client.force_authenticate(user=self.auth_b_user)
        denied = self.client.post(
            reverse("authority_report_triage_apply", args=[report.id]),
            data={"decision": "accept"},
            format="json",
        )
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)
        self.client.force_authenticate(user=self.resident_user)
        resident = self.client.post(
            reverse("admin_report_triage_apply", args=[report.id]),
            data={"decision": "accept"},
            format="json",
        )
        self.assertEqual(resident.status_code, status.HTTP_403_FORBIDDEN)

    def test_authority_can_apply_for_assigned_report(self):
        report = self._make_report("CT-2026-2068")
        self.client.force_authenticate(user=self.auth_user)
        response = self.client.post(
            reverse("authority_report_triage_apply", args=[report.id]),
            data={"decision": "accept"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        report.refresh_from_db()
        self.assertEqual(report.priority, response.json()["decision"]["new_priority"])

    def test_refresh_endpoint_and_management_command(self):
        from io import StringIO

        from django.core.management import call_command

        report = self._make_report("CT-2026-2070")
        self.client.force_authenticate(user=self.admin_user)
        refreshed = self.client.post(
            reverse("admin_report_triage_refresh", args=[report.id])
        )
        self.assertEqual(refreshed.status_code, status.HTTP_200_OK)
        self.assertEqual(refreshed.json()["version"], "triage-v1")

        out = StringIO()
        call_command("refresh_triage", stdout=out)
        self.assertIn("Refreshed triage", out.getvalue())

    def test_report_edit_refreshes_triage(self):
        report = self._make_report("CT-2026-2075", reporter=self.resident_user)
        self.client.force_authenticate(user=self.resident_user)
        response = self.client.patch(
            reverse("report_detail_edit", args=[report.id]),
            data={
                "title": "Building collapse emergency",
                "description": "Building collapse with trapped and injured residents.",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        report.refresh_from_db()
        self.assertGreater(report.triage.score, 0)
        severity = {
            f["key"]: f["value"] for f in report.triage.factors
        }["severity"]
        self.assertGreater(severity, 10)


# ===========================================================================
# Phase 10: AI triage copilot
# ===========================================================================


class _FakeAIResponse:
    def __init__(self, payload):
        self._payload = payload

    def read(self):
        if isinstance(self._payload, bytes):
            return self._payload
        return str(self._payload).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class AITriageCopilotPhase10Tests(_ReportFixtureMixin, TestCase):
    """AI suggestion generation, privacy, review, shadow mode and providers."""

    def setUp(self):
        super().setUp()
        self.drainage = Category.objects.create(
            name="Drainage and flooding",
            slug="drainage",
            description="Flooding.",
            sla_hours=36,
            is_active=True,
        )
        self.org_b = Organization.objects.create(
            name="Org B", code="ORGB", state="Oyo State"
        )
        self.auth_b_user = User.objects.create_user(
            email="authority-b@example.com", password="SecurePass123!"
        )
        self.auth_b_user.role = "authority"
        self.auth_b_user.organization = self.org_b
        self.auth_b_user.save()
        self.assist_settings = override_settings(
            AI_ENABLED=True,
            AI_PROVIDER="heuristic",
            AI_SHADOW_MODE=False,
        )
        self.assist_settings.enable()
        self.addCleanup(self.assist_settings.disable)
        cache.clear()

    def _enable_ai(self):
        # AI settings are enabled in setUp for every test in this class.
        return None

    def _prepare_drainage_report(self):
        self.report.title = "Overflowing gutter causing flooding"
        self.report.description = (
            "A blocked gutter has flooded the entire street after every rain."
        )
        self.report.save()
        return self.report

    def test_ai_status_disabled_by_default_and_role_scoped(self):
        with override_settings(AI_ENABLED=False):
            self.client.force_authenticate(user=self.admin_user)
            admin = self.client.get(reverse("admin_ai_status"))
            self.assertEqual(admin.status_code, status.HTTP_200_OK)
            self.assertFalse(admin.json()["enabled"])
            self.assertFalse(admin.json()["available"])
            self.assertEqual(admin.json()["scope"], "admin")

            self.client.force_authenticate(user=self.auth_user)
            authority = self.client.get(reverse("authority_ai_status"))
            self.assertEqual(authority.status_code, status.HTTP_200_OK)
            self.assertEqual(authority.json()["scope"], "authority")

            self.client.force_authenticate(user=self.resident_user)
            resident = self.client.get(reverse("admin_ai_status"))
            self.assertEqual(resident.status_code, status.HTTP_403_FORBIDDEN)

    def test_generation_is_rejected_when_disabled(self):
        with override_settings(AI_ENABLED=False):
            self.client.force_authenticate(user=self.admin_user)
            response = self.client.post(
                reverse("admin_report_ai_suggestions", args=[self.report.id])
            )
            self.assertEqual(
                response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE
            )
            self.assertFalse(
                ReportAISuggestion.objects.filter(report=self.report).exists()
            )

    def test_heuristic_generation_produces_category_priority_summary(self):
        from core.ai import generate_ai_suggestions_for_report

        self._enable_ai()
        report = self._prepare_drainage_report()
        created = generate_ai_suggestions_for_report(report)
        kinds = {suggestion.kind for suggestion in created}
        self.assertIn("category", kinds)
        self.assertIn("priority", kinds)
        self.assertIn("summary", kinds)
        category = next(s for s in created if s.kind == "category")
        self.assertEqual(category.suggested_value, "drainage")
        self.assertEqual(category.suggested_label, "Drainage and flooding")
        self.assertGreaterEqual(category.confidence, 0.45)
        self.assertIn("gutter", category.rationale.lower())
        self.assertEqual(category.provider, "heuristic")
        self.assertEqual(category.mode, "assist")
        self.assertEqual(category.status, "pending")
        priority = next(s for s in created if s.kind == "priority")
        self.assertIn(priority.suggested_value, {"Low", "Normal", "High", "Critical"})
        summary = next(s for s in created if s.kind == "summary")
        self.assertLessEqual(len(summary.suggested_value), 200)

    def test_generate_endpoint_lists_and_returns_status(self):
        self._enable_ai()
        report = self._prepare_drainage_report()
        self.client.force_authenticate(user=self.auth_user)
        post = self.client.post(
            reverse("authority_report_ai_suggestions", args=[report.id])
        )
        self.assertEqual(post.status_code, status.HTTP_201_CREATED)
        body = post.json()
        self.assertTrue(body["generated"])
        self.assertTrue(body["ai"]["enabled"])
        self.assertTrue(body["ai"]["available"])
        self.assertGreaterEqual(len(body["suggestions"]), 2)
        kinds = {item["kind"] for item in body["suggestions"]}
        self.assertIn("category", kinds)
        self.assertTrue(all(item["can_decide"] for item in body["suggestions"]))

        get = self.client.get(
            reverse("authority_report_ai_suggestions", args=[report.id])
        )
        self.assertEqual(get.status_code, status.HTTP_200_OK)
        self.assertEqual(
            len(get.json()["suggestions"]), len(body["suggestions"])
        )

    def test_shadow_mode_blocks_review(self):
        self._enable_ai()
        with override_settings(AI_SHADOW_MODE=True):
            report = self._prepare_drainage_report()
            self.client.force_authenticate(user=self.admin_user)
            post = self.client.post(
                reverse("admin_report_ai_suggestions", args=[report.id])
            )
            self.assertEqual(post.status_code, status.HTTP_201_CREATED)
            body = post.json()
            self.assertTrue(body["ai"]["shadow_mode"])
            self.assertTrue(
                all(item["mode"] == "shadow" for item in body["suggestions"])
            )
            self.assertTrue(
                all(not item["can_decide"] for item in body["suggestions"])
            )
            suggestion = body["suggestions"][0]
            decision = self.client.post(
                reverse(
                    "admin_report_ai_suggestion_decision",
                    args=[report.id, suggestion["id"]],
                ),
                data={"decision": "accept"},
                format="json",
            )
            self.assertEqual(decision.status_code, status.HTTP_400_BAD_REQUEST)
            suggestion_row = ReportAISuggestion.objects.get(pk=suggestion["id"])
            self.assertEqual(suggestion_row.status, "pending")

    def test_accept_category_suggestion_updates_report(self):
        self._enable_ai()
        report = self._prepare_drainage_report()
        self.client.force_authenticate(user=self.admin_user)
        post = self.client.post(
            reverse("admin_report_ai_suggestions", args=[report.id])
        )
        category = next(
            item for item in post.json()["suggestions"] if item["kind"] == "category"
        )
        response = self.client.post(
            reverse(
                "admin_report_ai_suggestion_decision",
                args=[report.id, category["id"]],
            ),
            data={"decision": "accept", "note": "Confirmed."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = response.json()
        self.assertEqual(body["applied"], "category")
        self.assertEqual(body["report"]["category_slug"], "drainage")
        self.assertEqual(body["suggestion"]["status"], "accepted")
        self.assertEqual(
            body["suggestion"]["reviewed_by_label"], "Platform administrator"
        )
        self.assertIsNotNone(body["triage"])
        report.refresh_from_db()
        self.assertEqual(report.category.slug, "drainage")

        again = self.client.post(
            reverse(
                "admin_report_ai_suggestion_decision",
                args=[report.id, category["id"]],
            ),
            data={"decision": "reject"},
            format="json",
        )
        self.assertEqual(again.status_code, status.HTTP_409_CONFLICT)

    def test_accept_priority_suggestion_updates_priority_and_audit(self):
        from core.models import ReportTriageDecision

        self._enable_ai()
        self.client.force_authenticate(user=self.admin_user)
        self.client.post(
            reverse("admin_report_ai_suggestions", args=[self.report.id])
        )
        priority_item = ReportAISuggestion.objects.filter(
            report=self.report, kind="priority", status="pending"
        ).first()
        response = self.client.post(
            reverse(
                "admin_report_ai_suggestion_decision",
                args=[self.report.id, priority_item.id],
            ),
            data={"decision": "accept"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = response.json()
        self.assertEqual(body["applied"], "priority")
        self.assertEqual(body["report"]["priority"], priority_item.suggested_value)
        self.report.refresh_from_db()
        self.assertEqual(self.report.priority, priority_item.suggested_value)
        self.assertTrue(
            ReportTriageDecision.objects.filter(report=self.report).exists()
        )

    def test_reject_suggestion_does_not_change_report(self):
        self._enable_ai()
        report = self._prepare_drainage_report()
        self.client.force_authenticate(user=self.admin_user)
        post = self.client.post(
            reverse("admin_report_ai_suggestions", args=[report.id])
        )
        item = post.json()["suggestions"][0]
        response = self.client.post(
            reverse(
                "admin_report_ai_suggestion_decision",
                args=[report.id, item["id"]],
            ),
            data={"decision": "reject", "note": "Not relevant."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = response.json()
        self.assertEqual(body["applied"], "none")
        self.assertEqual(body["suggestion"]["status"], "rejected")
        self.assertEqual(body["suggestion"]["review_note"], "Not relevant.")
        report.refresh_from_db()
        self.assertEqual(report.category.slug, "roads")
        self.assertEqual(report.priority, "Normal")

    def test_regeneration_supersedes_pending_and_list_hides_superseded(self):
        self._enable_ai()
        report = self._prepare_drainage_report()
        self.client.force_authenticate(user=self.admin_user)
        first = self.client.post(
            reverse("admin_report_ai_suggestions", args=[report.id])
        ).json()["suggestions"]
        second = self.client.post(
            reverse("admin_report_ai_suggestions", args=[report.id])
        ).json()["suggestions"]
        self.assertEqual(
            ReportAISuggestion.objects.filter(
                report=report, status="superseded"
            ).count(),
            len(first),
        )
        listed = self.client.get(
            reverse("admin_report_ai_suggestions", args=[report.id])
        ).json()["suggestions"]
        self.assertEqual(
            {item["id"] for item in listed}, {item["id"] for item in second}
        )

    def test_anonymised_context_excludes_pii_and_exact_coordinates(self):
        from core import ai as ai_engine

        self.report.latitude = 6.5954123
        self.report.longitude = 3.3532123
        self.report.description = "Z" * (settings.AI_MAX_DESCRIPTION_CHARS + 500)
        self.report.save()
        context = ai_engine.build_report_context(self.report)
        serialized = __import__("json").dumps(context)
        self.assertNotIn("resident2@example.com", serialized)
        self.assertNotIn("resident@example.com", serialized)
        self.assertNotIn("CT-2026-0001", serialized)
        self.assertNotIn("reporter", serialized)
        self.assertNotIn("email", serialized)
        self.assertNotIn('"id"', serialized)
        self.assertNotIn("reference", serialized)
        self.assertNotIn("latitude\": 6.5954123", serialized)
        self.assertLessEqual(
            len(context["description"]), settings.AI_MAX_DESCRIPTION_CHARS
        )
        self.assertEqual(
            context["rounded_coordinates"],
            {"latitude": 6.595, "longitude": 3.353},
        )
        self.assertIn("available_categories", context)

    def test_openai_compatible_provider_parses_strict_json(self):
        from core import ai as ai_engine

        self._enable_ai()
        report = self._prepare_drainage_report()
        provider_content = __import__("json").dumps(
            {
                "suggestions": [
                    {
                        "kind": "category",
                        "suggested_value": "drainage",
                        "confidence": 2.5,
                        "rationale": "Flooding words.",
                    },
                    {
                        "kind": "priority",
                        "suggested_value": "Urgent",
                        "confidence": 0.9,
                    },
                    {
                        "kind": "category",
                        "suggested_value": "not-a-real-category",
                        "confidence": 0.9,
                    },
                    {
                        "kind": "summary",
                        "suggested_value": "S" * 350,
                        "confidence": -1,
                        "rationale": "Summary.",
                    },
                    {"kind": "unknown", "suggested_value": "x"},
                ]
            }
        )
        api_body = __import__("json").dumps(
            {"choices": [{"message": {"content": provider_content}}]}
        ).encode("utf-8")
        with override_settings(
            AI_ENABLED=True,
            AI_PROVIDER="openai",
            AI_API_KEY="test-api-key",
            AI_MODEL="test-model",
            AI_SHADOW_MODE=False,
        ):
            with mock.patch(
                "urllib.request.urlopen",
                return_value=_FakeAIResponse(api_body),
            ) as urlopen:
                result = ai_engine.generate_suggestions(report)
        self.assertEqual(result.provider, "openai")
        self.assertEqual(result.model_name, "test-model")
        kinds = [item["kind"] for item in result.suggestions]
        self.assertEqual(kinds, ["category", "summary"])
        category = result.suggestions[0]
        self.assertEqual(category["suggested_value"], "drainage")
        self.assertEqual(category["confidence"], 1.0)
        self.assertEqual(category["suggested_label"], "Drainage and flooding")
        summary = result.suggestions[1]
        self.assertEqual(summary["confidence"], 0.0)
        self.assertEqual(len(summary["suggested_value"]), 200)
        sent = json.loads(urlopen.call_args[0][0].data.decode("utf-8"))
        self.assertEqual(sent["model"], "test-model")
        self.assertEqual(sent["temperature"], 0)
        self.assertIn("untrusted data", sent["messages"][0]["content"])
        self.assertNotIn("resident2@example.com", sent["messages"][1]["content"])

    def test_provider_failure_falls_back_to_heuristic(self):
        from core import ai as ai_engine

        self._enable_ai()
        report = self._prepare_drainage_report()
        with override_settings(
            AI_ENABLED=True, AI_PROVIDER="openai", AI_API_KEY="bad-key"
        ):
            with mock.patch(
                "urllib.request.urlopen",
                side_effect=ai_engine.urllib.error.URLError("network down"),
            ):
                result = ai_engine.generate_suggestions(report)
        self.assertEqual(result.provider, "heuristic-fallback")
        self.assertTrue(result.suggestions)

    def test_ai_endpoints_enforce_authority_scope(self):
        self._enable_ai()
        other_report = Report.objects.create(
            reference="CT-2026-3001",
            title="Other org report",
            description="Flooding gutter.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Oyo State",
            lga="Ibadan North",
            location="Other",
            reporter=self.resident_user,
            assigned_agency=self.org_b,
        )
        hidden_report = Report.objects.create(
            reference="CT-2026-3002",
            title="Hidden report",
            description="Flooding gutter.",
            category=self.category,
            status="Submitted",
            priority="Normal",
            state="Lagos State",
            lga="Ikeja",
            location="Hidden",
            reporter=self.resident_user,
            assigned_agency=self.org_a,
            is_hidden=True,
        )
        self.client.force_authenticate(user=self.auth_user)
        unassigned = self.client.get(
            reverse("authority_report_ai_suggestions", args=[other_report.id])
        )
        self.assertEqual(unassigned.status_code, status.HTTP_403_FORBIDDEN)
        hidden = self.client.get(
            reverse("authority_report_ai_suggestions", args=[hidden_report.id])
        )
        self.assertEqual(hidden.status_code, status.HTTP_404_NOT_FOUND)
        self.client.force_authenticate(user=self.resident_user)
        resident = self.client.get(
            reverse("authority_report_ai_suggestions", args=[self.report.id])
        )
        self.assertEqual(resident.status_code, status.HTTP_403_FORBIDDEN)

    def test_authority_cannot_review_other_org_suggestion(self):
        self._enable_ai()
        self.client.force_authenticate(user=self.admin_user)
        post = self.client.post(
            reverse("admin_report_ai_suggestions", args=[self.report.id])
        )
        suggestion_id = post.json()["suggestions"][0]["id"]
        self.client.force_authenticate(user=self.auth_b_user)
        denied = self.client.post(
            reverse(
                "authority_report_ai_suggestion_decision",
                args=[self.report.id, suggestion_id],
            ),
            data={"decision": "accept"},
            format="json",
        )
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)

    def test_generate_command_and_dry_run(self):
        from io import StringIO

        from django.core.management import call_command
        from django.core.management.base import CommandError

        self._enable_ai()
        report = self._prepare_drainage_report()
        report_id = report.id

        with override_settings(AI_ENABLED=False):
            with self.assertRaises(CommandError):
                call_command("generate_ai_suggestions", report=report_id)

        before = ReportAISuggestion.objects.count()
        out = StringIO()
        call_command(
            "generate_ai_suggestions",
            report=report_id,
            dry_run=True,
            stdout=out,
        )
        self.assertEqual(ReportAISuggestion.objects.count(), before)
        self.assertIn("drainage", out.getvalue())

        out2 = StringIO()
        call_command(
            "generate_ai_suggestions",
            report=report_id,
            stdout=out2,
        )
        self.assertGreater(
            ReportAISuggestion.objects.filter(report_id=report_id).count(), 0
        )
        self.assertIn("Saved", out2.getvalue())

    def test_ai_generation_is_throttled_but_get_is_not(self):
        self._enable_ai()
        self.client.force_authenticate(user=self.admin_user)
        url = reverse("admin_report_ai_suggestions", args=[self.report.id])
        for _ in range(20):
            response = self.client.post(url)
            self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        throttled = self.client.post(url)
        self.assertEqual(
            throttled.status_code, status.HTTP_429_TOO_MANY_REQUESTS
        )
        listing = self.client.get(url)
        self.assertEqual(listing.status_code, status.HTTP_200_OK)


@override_settings(
    STORAGES={
        "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
        "staticfiles": {
            "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"
        },
    }
)
class CategoryAdminTests(TestCase):
    """Django admin registration and CRUD tests for issue categories."""

    def setUp(self):
        self.admin_user = User.objects.create_superuser(
            email="category-admin@example.com",
            password="AdminPass123!",
        )
        self.client.force_login(self.admin_user)

    def test_category_is_registered_in_admin_index(self):
        response = self.client.get(reverse("admin:index"))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "/admin/core/category/")

    def test_admin_can_add_and_edit_category(self):
        add_url = reverse("admin:core_category_add")
        self.assertEqual(self.client.get(add_url).status_code, 200)

        add_response = self.client.post(
            add_url,
            {
                "name": "Street Lighting",
                "slug": "street-lighting",
                "description": "Broken or missing public street lights.",
                "sla_hours": 72,
                "lead_agency": "State Public Works",
                "is_active": "on",
            },
        )
        self.assertEqual(add_response.status_code, 302)

        category = Category.objects.get(name="Street Lighting")
        self.assertEqual(category.slug, "street-lighting")
        self.assertEqual(category.sla_hours, 72)
        self.assertTrue(category.is_active)

        change_url = reverse("admin:core_category_change", args=[category.pk])
        self.assertEqual(self.client.get(change_url).status_code, 200)

        change_response = self.client.post(
            change_url,
            {
                "name": "Public Street Lighting",
                "slug": "public-street-lighting",
                "description": "Faulty, damaged, or absent street lights.",
                "sla_hours": 48,
                "lead_agency": "Local Council Works",
                "is_active": "",
            },
        )
        self.assertEqual(change_response.status_code, 302)

        category.refresh_from_db()
        self.assertEqual(category.name, "Public Street Lighting")
        self.assertEqual(category.slug, "public-street-lighting")
        self.assertEqual(
            category.description, "Faulty, damaged, or absent street lights."
        )
        self.assertEqual(category.sla_hours, 48)
        self.assertEqual(category.lead_agency, "Local Council Works")
        self.assertFalse(category.is_active)


class GroqProviderIntegrationTests(_ReportFixtureMixin, TestCase):
    """Verify Groq works through the existing OpenAI-compatible provider."""

    def setUp(self):
        super().setUp()
        self.drainage = Category.objects.create(
            name="Drainage and flooding",
            slug="drainage",
            description="Flooding.",
            sla_hours=36,
            is_active=True,
        )

    def test_groq_status_and_provider_selection(self):
        from core import ai as ai_engine

        with override_settings(
            AI_ENABLED=True,
            AI_PROVIDER="groq",
            AI_API_KEY="gsk_test_key",
            AI_API_BASE_URL="https://api.groq.com/openai/v1",
            AI_MODEL="openai/gpt-oss-20b",
            AI_SHADOW_MODE=True,
        ):
            payload = ai_engine.ai_status_payload()
            self.assertTrue(payload["enabled"])
            self.assertTrue(payload["available"])
            self.assertEqual(payload["configured_provider"], "groq")
            self.assertEqual(payload["effective_provider"], "groq")
            self.assertEqual(payload["model"], "openai/gpt-oss-20b")
            self.assertTrue(payload["shadow_mode"])

            provider = ai_engine.get_provider()
            self.assertIsInstance(provider, ai_engine.OpenAICompatibleProvider)
            self.assertEqual(provider.name, "groq")
            self.assertEqual(provider.model_name, "openai/gpt-oss-20b")
            self.assertEqual(provider.base_url, "https://api.groq.com/openai/v1")

    def test_groq_missing_key_falls_back_to_heuristic(self):
        from core import ai as ai_engine

        with override_settings(
            AI_ENABLED=True,
            AI_PROVIDER="groq",
            AI_API_KEY="",
            AI_MODEL="openai/gpt-oss-20b",
        ):
            payload = ai_engine.ai_status_payload()
            self.assertEqual(payload["effective_provider"], "heuristic")
            self.assertIsInstance(ai_engine.get_provider(), ai_engine.HeuristicProvider)

    def test_groq_request_sends_model_auth_and_user_agent(self):
        import json as _json

        from core import ai as ai_engine

        captured = {}

        def fake_urlopen(request, timeout=None):
            captured["url"] = request.full_url
            captured["headers"] = {k.lower(): v for k, v in request.header_items()}
            captured["body"] = _json.loads(request.data.decode("utf-8"))
            captured["timeout"] = timeout
            body = _json.dumps(
                {
                    "choices": [
                        {
                            "message": {
                                "content": _json.dumps(
                                    {
                                        "suggestions": [
                                            {
                                                "kind": "priority",
                                                "suggested_value": "High",
                                                "confidence": 0.82,
                                                "rationale": "Safety hazard.",
                                            }
                                        ]
                                    }
                                )
                            }
                        }
                    ]
                }
            )
            return _FakeAIResponse(body)

        with override_settings(
            AI_ENABLED=True,
            AI_PROVIDER="groq",
            AI_API_KEY="gsk_test_key",
            AI_API_BASE_URL="https://api.groq.com/openai/v1",
            AI_MODEL="openai/gpt-oss-20b",
            AI_SHADOW_MODE=False,
        ), mock.patch("core.ai.urllib.request.urlopen", side_effect=fake_urlopen):
            result = ai_engine.generate_suggestions(self.report)

        self.assertEqual(
            captured["url"], "https://api.groq.com/openai/v1/chat/completions"
        )
        self.assertEqual(captured["headers"]["authorization"], "Bearer gsk_test_key")
        self.assertIn("user-agent", captured["headers"])
        self.assertEqual(captured["body"]["model"], "openai/gpt-oss-20b")
        self.assertEqual(captured["body"]["response_format"], {"type": "json_object"})
        self.assertEqual(result.provider, "groq")
        self.assertEqual(result.model_name, "openai/gpt-oss-20b")
        self.assertEqual(len(result.suggestions), 1)
        self.assertEqual(result.suggestions[0]["suggested_value"], "High")

    def test_groq_http_error_falls_back_to_heuristic(self):
        import urllib.error

        from core import ai as ai_engine

        with override_settings(
            AI_ENABLED=True,
            AI_PROVIDER="groq",
            AI_API_KEY="gsk_test_key",
            AI_API_BASE_URL="https://api.groq.com/openai/v1",
            AI_MODEL="openai/gpt-oss-20b",
        ), mock.patch(
            "core.ai.urllib.request.urlopen",
            side_effect=urllib.error.HTTPError(
                "https://api.groq.com/openai/v1/chat/completions",
                429,
                "Too Many Requests",
                hdrs=None,
                fp=None,
            ),
        ):
            result = ai_engine.generate_suggestions(self.report)

        self.assertEqual(result.provider, "heuristic-fallback")
        self.assertGreaterEqual(len(result.suggestions), 1)


class CloudinaryStorageIntegrationTests(TestCase):
    """Verify optional Cloudinary media storage and upload path handling."""

    def test_public_id_and_https_url_generation(self):
        from core.storage import CloudinaryMediaStorage

        storage = CloudinaryMediaStorage(folder="civictrace", secure=True)
        self.assertEqual(
            storage._public_id_from_name("report_photos/2026/12/20/pothole.jpg"),
            "civictrace/report_photos/2026/12/20/pothole",
        )
        # Idempotent when folder prefix is already present.
        self.assertEqual(
            storage._public_id_from_name("civictrace/report_photos/2026/12/20/pothole.jpg"),
            "civictrace/report_photos/2026/12/20/pothole",
        )
        self.assertEqual(
            storage.url("https://res.cloudinary.com/demo/image/upload/sample.jpg"),
            "https://res.cloudinary.com/demo/image/upload/sample.jpg",
        )
        self.assertEqual(storage.url(""), "")

        with mock.patch("cloudinary.utils.cloudinary_url") as mock_url:
            mock_url.return_value = (
                "https://res.cloudinary.com/demo/image/upload/civictrace/report_photos/a.jpg",
                {},
            )
            generated = storage.url("civictrace/report_photos/a.jpg")
            self.assertTrue(generated.startswith("https://"))
            mock_url.assert_called_once_with(
                "civictrace/report_photos/a",
                resource_type="image",
                secure=True,
                format="jpg",
            )

    def test_save_and_delete_call_cloudinary_uploader(self):
        from io import BytesIO

        from core.storage import CloudinaryMediaStorage

        storage = CloudinaryMediaStorage(folder="civictrace", secure=True)
        with mock.patch("cloudinary.uploader.upload") as mock_upload:
            mock_upload.return_value = {
                "public_id": "civictrace/report_photos/2026/12/20/fix",
                "format": "jpg",
            }
            stored = storage._save(
                "report_photos/2026/12/20/fix.jpg", BytesIO(b"fake-image-bytes")
            )
        self.assertEqual(stored, "civictrace/report_photos/2026/12/20/fix.jpg")
        mock_upload.assert_called_once()

        with mock.patch("cloudinary.uploader.destroy") as mock_destroy:
            storage.delete(stored)
        mock_destroy.assert_called_once_with(
            "civictrace/report_photos/2026/12/20/fix",
            resource_type="image",
            invalidate=True,
        )

    def test_report_photo_upload_uses_upload_to_path(self):
        from io import BytesIO

        from PIL import Image
        from django.core.files.uploadedfile import SimpleUploadedFile

        cat = Category.objects.create(
            name="Roads Upload Test", slug="roads-upload-test", is_active=True
        )
        reporter = User.objects.create_user(
            email="upload-path-user@example.com", password="SecurePass123!"
        )
        report = Report.objects.create(
            reference="CT-2026-9901",
            title="Road damage",
            description="Deep pothole.",
            category=cat,
            state="Lagos State",
            lga="Ikeja",
            location="Main Road",
            reporter=reporter,
        )
        buf = BytesIO()
        Image.new("RGB", (10, 10), color="red").save(buf, format="JPEG")
        uploaded = SimpleUploadedFile(
            "photo.jpg", buf.getvalue(), content_type="image/jpeg"
        )
        serializer = ReportPhotoUploadSerializer(
            data={"image": uploaded, "caption": "Test"},
            context={"report": report},
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)
        captured = {}

        def fake_save(name, content):
            captured["name"] = name
            return name

        with mock.patch("django.core.files.storage.default_storage.save", side_effect=fake_save):
            photo = serializer.save()

        self.assertTrue(captured["name"].startswith("report_photos/"))
        self.assertTrue(photo.image.name.startswith("report_photos/"))

    def test_cloudinary_settings_activate_storage_backend(self):
        import os
        import subprocess
        import sys

        env = os.environ.copy()
        env.update(
            {
                "DJANGO_ENV": "production",
                "DEBUG": "False",
                "SECRET_KEY": "test-production-secret-key-long-enough-1234567890",
                "ALLOWED_HOSTS": "api.civictrace.example",
                "CLOUDINARY_CLOUD_NAME": "demo-cloud",
                "CLOUDINARY_API_KEY": "123456",
                "CLOUDINARY_API_SECRET": "secret-value",
                "CLOUDINARY_FOLDER": "civictrace-prod",
                "AWS_STORAGE_BUCKET_NAME": "should-not-override-cloudinary",
                "AI_PROVIDER": "groq",
            }
        )
        script = (
            "import os, django; "
            "os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings'); "
            "django.setup(); "
            "from django.conf import settings; "
            "print(settings.STORAGES['default']['BACKEND']); "
            "print(settings.STORAGES['default']['OPTIONS']['folder']); "
            "print(settings.AI_API_BASE_URL)"
        )
        result = subprocess.run(
            [sys.executable, "-c", script],
            cwd=str(settings.BASE_DIR),
            env=env,
            capture_output=True,
            text=True,
            check=True,
        )
        lines = [line.strip() for line in result.stdout.strip().splitlines()]
        self.assertEqual(
            lines[-3:],
            [
                "core.storage.CloudinaryMediaStorage",
                "civictrace-prod",
                "https://api.groq.com/openai/v1",
            ],
        )
