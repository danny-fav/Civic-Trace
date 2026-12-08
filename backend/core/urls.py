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
    path("auth/csrf-token/", views.csrf_token, name="csrf_token"),
    path("auth/register/", views.register, name="register"),
    path("auth/login/", views.login, name="login"),
    path("auth/refresh/", views.refresh_token, name="refresh_token"),
    path("auth/logout/", views.logout, name="logout"),
    path("auth/me/", views.me, name="me"),
    path("categories/", views.category_list_create, name="category_list_create"),
    path("reports/", views.report_list_create, name="report_list_create"),
    path("reports/mine/", views.resident_report_list, name="resident_report_list"),
    path("reports/<int:report_id>/photos/", views.report_photos_list_create, name="report_photos_list_create"),
    path("reports/<int:report_id>/comments/", views.report_comments_list_create, name="report_comments_list_create"),
    path("reports/<int:report_id>/support/", views.report_support_toggle, name="report_support_toggle"),
    path("reports/<int:report_id>/flag/", views.report_flag_create, name="report_flag_create"),
    path("reports/<int:report_id>/", views.report_detail_edit, name="report_detail_edit"),
    path("authority/reports/", views.authority_reports_list, name="authority_reports_list"),
    path("authority/reports/activity/", views.authority_report_activity_list, name="authority_report_activity_list"),
    path("authority/reports/<int:report_id>/status/", views.authority_report_status_update, name="authority_report_status_update"),
    path("admin/reports/<int:report_id>/assignment/", views.admin_report_assignment, name="admin_report_assignment"),
    path("admin/reports/<int:report_id>/status/", views.admin_report_status_update, name="admin_report_status_update"),
    path("admin/reports/flags/", views.admin_report_flags_list, name="admin_report_flags_list"),
    path("admin/users/", views.admin_users_list, name="admin_users_list"),
    path("admin/users/<int:user_id>/status/", views.admin_user_status_update, name="admin_user_status_update"),
    path("admin/users/<int:user_id>/role/", views.admin_user_role_update, name="admin_user_role_update"),
    path("admin/users/<int:user_id>/", views.admin_user_detail, name="admin_user_detail"),
    path("admin/users/<int:user_id>/profile/", views.admin_user_profile_update, name="admin_user_profile_update"),
    path("admin/users/<int:user_id>/audit-history/", views.admin_user_audit_history, name="admin_user_audit_history"),
    path("admin/organizations/", views.admin_organizations_list, name="admin_organizations_list"),
    path("admin/organizations/<int:org_id>/", views.admin_organization_detail, name="admin_organization_detail"),
    path("admin/organizations/<int:org_id>/approval/", views.admin_organization_approval, name="admin_organization_approval"),
]
