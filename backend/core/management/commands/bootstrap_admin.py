"""Management command to bootstrap the initial platform administrator.

Usage:
    python manage.py bootstrap_admin --email admin@civictrace.ng

The password is prompted interactively (never accepted as a CLI argument).
Validates against Django's configured password validators.
Prevents duplicate bootstrap administrators.
"""

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError

from core.models import User


class Command(BaseCommand):
    help = "Bootstrap the initial platform administrator account."

    def add_arguments(self, parser):
        parser.add_argument(
            "--email",
            required=True,
            help="Email address for the platform administrator account.",
        )

    def handle(self, *args, **options):
        email = options["email"].strip().lower()

        # Prevent duplicate bootstrap administrators
        if User.objects.filter(role=User.ROLE_ADMIN).exists():
            raise CommandError(
                "A platform administrator already exists. "
                "Bootstrap cannot be run again."
            )

        # Prompt for password interactively
        import getpass

        password1 = getpass.getpass("Enter password for platform administrator: ")
        if not password1:
            raise CommandError("Password cannot be empty.")

        password2 = getpass.getpass("Confirm password: ")
        if password1 != password2:
            raise CommandError("Password confirmation does not match.")

        # Validate password using Django's configured validators
        try:
            validate_password(password1, user=None)
        except ValidationError as exc:
            raise CommandError("; ".join(exc.messages))

        # Create the administrator account
        user = User.objects.create_superuser(
            email=email,
            password=password1,
        )

        self.stdout.write(
            self.style.SUCCESS(
                f"Platform administrator created: {user.email} "
                f"(role=admin, is_staff=True, is_superuser=True, is_active=True)"
            )
        )
