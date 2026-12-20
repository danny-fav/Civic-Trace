"""Recompute deterministic triage scores and issue clusters.

Usage:
    python manage.py refresh_triage
    python manage.py refresh_triage --limit 200
"""

from django.core.management.base import BaseCommand

from core.models import Report
from core.triage import refresh_triage_bulk


class Command(BaseCommand):
    help = (
        "Recompute deterministic impact scores, priority suggestions and "
        "nearby issue clusters for reports."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--limit",
            type=int,
            default=None,
            help="Only refresh the most recent N reports.",
        )

    def handle(self, *args, **options):
        queryset = Report.objects.all().order_by("-created_at")
        limit = options.get("limit")
        if limit is not None and limit > 0:
            queryset = queryset[:limit]
        count = refresh_triage_bulk(queryset)
        self.stdout.write(
            self.style.SUCCESS(f"Refreshed triage for {count} report(s).")
        )
