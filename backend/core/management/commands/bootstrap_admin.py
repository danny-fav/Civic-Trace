"""Management command to bootstrap the initial platform administrator.

Usage (interactive):
    python manage.py bootstrap_admin --email admin@civictrace.ng

Usage (non-interactive / deployment):
    SUPERADMIN_EMAIL=admin@civictrace.ng SUPERADMIN_PASSWORD=... \
        python manage.py bootstrap_admin --non-interactive

The password is never accepted as a CLI argument (use the env var).
Validates against Django's configured password validators.
Skips gracefully if a platform administrator already exists.
"""

import os

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError

from core.models import User


class Command(BaseCommand):
    help = "Bootstrap the initial platform administrator account."

    def add_arguments(self, parser):
        parser.add_argument(
            "--email",
            required=False,
            help="Email address for the platform administrator account.",
        )
        parser.add_argument(
            "--non-interactive",
            action="store_true",
            help="Run non-interactively using SUPERADMIN_EMAIL and "
            "SUPERADMIN_PASSWORD environment variables.",
        )

    def handle(self, *args, **options):
        email = options.get("email")
        non_interactive = options.get("non_interactive")

        # Resolve email: CLI arg > env var
        if not email:
            email = os.environ.get("SUPERADMIN_EMAIL", "")
        email = (email or "").strip().lower()
        if not email:
            if non_interactive:
                self.stdout.write(
                    self.style.WARNING(
                        "SUPERADMIN_EMAIL not set. Skipping admin bootstrap. "
                        "Set SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD in your "
                        "deployment environment, then run "
                        "`python manage.py bootstrap_admin --non-interactive`."
                    )
                )
                return
            raise CommandError(
                "Email is required. Pass --email or set SUPERADMIN_EMAIL."
            )

        # Skip gracefully if a platform administrator already exists.
        if User.objects.filter(role=User.ROLE_ADMIN).exists():
            self.stdout.write(
                self.style.WARNING(
                    f"A platform administrator already exists. "
                    f"Skipping bootstrap for {email}."
                )
            )
            return

        # Resolve password: env var only in non-interactive mode;
        # interactive prompt otherwise.
        if non_interactive:
            password = os.environ.get("SUPERADMIN_PASSWORD", "")
            if not password:
                self.stdout.write(
                    self.style.WARNING(
                        "SUPERADMIN_PASSWORD not set. Skipping admin bootstrap. "
                        "Set SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD in your "
                        "deployment environment, then run "
                        "`python manage.py bootstrap_admin --non-interactive`."
                    )
                )
                return
        else:
            import getpass

            password1 = getpass.getpass(f"Enter password for {email}: ")
            if not password1:
                raise CommandError("Password cannot be empty.")
            password2 = getpass.getpass("Confirm password: ")
            if password1 != password2:
                raise CommandError("Password confirmation does not match.")
            password = password1

        # Validate password using Django's configured password validators.
        try:
            validate_password(password, user=None)
        except ValidationError as exc:
            raise CommandError("; ".join(exc.messages))

        # Create the administrator account (role=admin is the highest role).
        user = User.objects.create_superuser(
            email=email,
            password=password,
        )

        self.stdout.write(
            self.style.SUCCESS(
                f"Platform administrator created: {user.email} "
                f"(role=admin, is_staff=True, is_superuser=True, is_active=True)"
            )
        )
