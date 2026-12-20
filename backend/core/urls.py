"""CivicTrace core API URL configuration.

Routes /api/v1/health/ to the health view, /api/v1/auth/csrf-token/
to the CSRF token issuance view, Stage 4D authentication endpoints
(register, login, refresh, logout, me), and Stage 4E.1 report and
category endpoints.
"""

from django.urls import path

from . import views

urlpatterns = [
    path("health/", views.health, name="health"),
    path("chat/", views.public_chat, name="public_chat"),
    path("health/ready/", views.health_ready, name="health_ready"),
    path("auth/csrf-token/", views.csrf_token, name="csrf_token"),
    path("auth/register/", views.register, name="register"),
    path("auth/login/", views.login, name="login"),
    path("auth/account-appeal/", views.account_appeal, name="account_appeal"),
    path("auth/refresh/", views.refresh_token, name="refresh_token"),
    path("auth/logout/", views.logout, name="logout"),
    path("auth/me/", views.me, name="me"),
    path("auth/password-reset/", views.password_reset_request, name="password_reset_request"),
    path("auth/password-reset/confirm/", views.password_reset_confirm, name="password_reset_confirm"),
    path("auth/change-password/", views.change_password, name="change_password"),
    path("organizations/approved/", views.organizations_approved_list, name="organizations_approved_list"),
    path("organizations/onboarding/", views.organization_onboarding_request, name="organization_onboarding_request"),
    path("organizations/onboarding/mine/", views.organization_onboarding_mine, name="organization_onboarding_mine"),
    path("categories/", views.category_list_create, name="category_list_create"),
    path("categories/<int:category_id>/", views.category_detail_edit, name="category_detail_edit"),
    path("reports/", views.report_list_create, name="report_list_create"),
    path("reports/map/", views.report_map_markers, name="report_map_markers"),
    path("reports/locations/", views.report_locations, name="report_locations"),
    path("reports/mine/", views.resident_report_list, name="resident_report_list"),
    path("reports/<int:report_id>/photos/", views.report_photos_list_create, name="report_photos_list_create"),
    path("reports/<int:report_id>/photos/<int:photo_id>/", views.report_photo_delete, name="report_photo_delete"),
    path("reports/<int:report_id>/comments/", views.report_comments_list_create, name="report_comments_list_create"),
    path("reports/<int:report_id>/support/", views.report_support_toggle, name="report_support_toggle"),
    path("reports/<int:report_id>/flag/", views.report_flag_create, name="report_flag_create"),
    path("reports/<int:report_id>/", views.report_detail_edit, name="report_detail_edit"),
    path("authority/organization/", views.authority_organization_detail, name="authority_organization_detail"),
    path("authority/reports/", views.authority_reports_list, name="authority_reports_list"),
    path("authority/reports/<int:report_id>/resolution-evidence/", views.authority_report_resolution_evidence_upload, name="authority_report_resolution_evidence_upload"),
    path("authority/reports/activity/", views.authority_report_activity_list, name="authority_report_activity_list"),
    path("authority/reports/<int:report_id>/status/", views.authority_report_status_update, name="authority_report_status_update"),
    path("admin/reports/<int:report_id>/assignment/", views.admin_report_assignment, name="admin_report_assignment"),
    path("admin/reports/<int:report_id>/status/", views.admin_report_status_update, name="admin_report_status_update"),
    path("notifications/", views.notifications_list, name="notifications_list"),
    path("notifications/unread-count/", views.notifications_unread_count, name="notifications_unread_count"),
    path("notifications/read-all/", views.notifications_read_all, name="notifications_read_all"),
    path("notifications/<int:notification_id>/read/", views.notification_mark_read, name="notification_mark_read"),
    path("authority/analytics/", views.authority_analytics, name="authority_analytics"),
    path(
        "authority/analytics/export/",
        views.authority_analytics_export,
        name="authority_analytics_export",
    ),
    path("admin/analytics/", views.admin_analytics, name="admin_analytics"),
    path(
        "admin/analytics/export/",
        views.admin_analytics_export,
        name="admin_analytics_export",
    ),
    # Phase 9: deterministic triage
    path("admin/triage/", views.admin_triage_overview, name="admin_triage_overview"),
    path(
        "authority/triage/",
        views.authority_triage_overview,
        name="authority_triage_overview",
    ),
    path(
        "admin/reports/<int:report_id>/triage/",
        views.admin_report_triage,
        name="admin_report_triage",
    ),
    path(
        "authority/reports/<int:report_id>/triage/",
        views.authority_report_triage,
        name="authority_report_triage",
    ),
    path(
        "admin/reports/<int:report_id>/triage/refresh/",
        views.admin_report_triage_refresh,
        name="admin_report_triage_refresh",
    ),
    path(
        "authority/reports/<int:report_id>/triage/refresh/",
        views.authority_report_triage_refresh,
        name="authority_report_triage_refresh",
    ),
    path(
        "admin/reports/<int:report_id>/triage/apply/",
        views.admin_report_triage_apply,
        name="admin_report_triage_apply",
    ),
    path(
        "authority/reports/<int:report_id>/triage/apply/",
        views.authority_report_triage_apply,
        name="authority_report_triage_apply",
    ),
    # Phase 10: AI triage copilot
    path("admin/ai/status/", views.admin_ai_status, name="admin_ai_status"),
    path("authority/ai/status/", views.authority_ai_status, name="authority_ai_status"),
    path(
        "admin/reports/<int:report_id>/ai-suggestions/",
        views.admin_report_ai_suggestions,
        name="admin_report_ai_suggestions",
    ),
    path(
        "authority/reports/<int:report_id>/ai-suggestions/",
        views.authority_report_ai_suggestions,
        name="authority_report_ai_suggestions",
    ),
    path(
        "admin/reports/<int:report_id>/ai-suggestions/<int:suggestion_id>/decision/",
        views.admin_report_ai_suggestion_decision,
        name="admin_report_ai_suggestion_decision",
    ),
    path(
        "authority/reports/<int:report_id>/ai-suggestions/<int:suggestion_id>/decision/",
        views.authority_report_ai_suggestion_decision,
        name="authority_report_ai_suggestion_decision",
    ),
    path("admin/reports/flags/", views.admin_report_flags_list, name="admin_report_flags_list"),
    path("admin/reports/flags/<int:flag_id>/", views.admin_report_flag_decision, name="admin_report_flag_decision"),
    path("admin/reports/moderation-history/", views.admin_report_moderation_history, name="admin_report_moderation_history"),
    path("admin/reports/<int:report_id>/visibility/", views.admin_report_visibility_update, name="admin_report_visibility_update"),
    path("admin/users/", views.admin_users_list, name="admin_users_list"),
    path("admin/users/<int:user_id>/status/", views.admin_user_status_update, name="admin_user_status_update"),
    path("admin/users/<int:user_id>/role/", views.admin_user_role_update, name="admin_user_role_update"),
    path("admin/users/<int:user_id>/", views.admin_user_detail, name="admin_user_detail"),
    path("admin/account-appeals/", views.admin_account_appeals, name="admin_account_appeals"),
    path("admin/account-appeals/<int:appeal_id>/", views.admin_account_appeal_decide, name="admin_account_appeal_decide"),
    path("admin/users/<int:user_id>/profile/", views.admin_user_profile_update, name="admin_user_profile_update"),
    path("admin/users/<int:user_id>/organization/", views.admin_user_organization_update, name="admin_user_organization_update"),
    path("admin/users/<int:user_id>/audit-history/", views.admin_user_audit_history, name="admin_user_audit_history"),
    path("admin/organizations/", views.admin_organizations_list, name="admin_organizations_list"),
    path("admin/organizations/<int:org_id>/", views.admin_organization_detail, name="admin_organization_detail"),
    path("admin/organizations/<int:org_id>/approval/", views.admin_organization_approval, name="admin_organization_approval"),
    path("admin/organization-claims/", views.admin_organization_claims_list, name="admin_organization_claims_list"),
    path("admin/organization-claims/<int:claim_id>/", views.admin_organization_claim_decision, name="admin_organization_claim_decision"),
]
