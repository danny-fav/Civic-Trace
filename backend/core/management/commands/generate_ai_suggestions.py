"""Generate AI triage suggestions for reports (Phase 10).

Examples:
    python manage.py generate_ai_suggestions --limit 50
    python manage.py generate_ai_suggestions --report 123 --force
    python manage.py generate_ai_suggestions --limit 5 --dry-run
"""

import json

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from core.ai import (
    generate_ai_suggestions_for_report,
    generate_suggestions,
)
from core.models import Report


class Command(BaseCommand):
    help = (
        "Generate advisory AI suggestions (category, priority, summary, "
        "duplicate hints) for reports. Respects AI_ENABLED and AI_SHADOW_MODE."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--limit",
            type=int,
            default=20,
            help="Maximum number of reports to process (default 20).",
        )
        parser.add_argument(
            "--report",
            type=int,
            default=None,
            help="Process a single report id.",
        )
        parser.add_argument(
            "--force",
            action="store_true",
            help="Run even when AI_ENABLED is false (useful for evaluation).",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Print generated suggestions without saving them.",
        )

    def handle(self, *args, **options):
        force = options["force"]
        dry_run = options["dry_run"]
        if not settings.AI_ENABLED and not force:
            raise CommandError(
                "AI is disabled (AI_ENABLED=False). Enable it or pass --force."
            )

        queryset = Report.objects.filter(is_hidden=False).order_by("id")
        report_id = options.get("report")
        if report_id:
            queryset = queryset.filter(id=report_id)
            if not queryset.exists():
                raise CommandError(f"Report {report_id} was not found.")
        else:
            limit = options.get("limit") or 20
            queryset = queryset[: max(1, limit)]

        processed = 0
        total_suggestions = 0
        for report in queryset:
            processed += 1
            if dry_run:
                result = generate_suggestions(report)
                total_suggestions += len(result.suggestions)
                self.stdout.write(
                    json.dumps(
                        {
                            "report": report.reference,
                            "provider": result.provider,
                            "model": result.model_name,
                            "suggestions": result.suggestions,
                        },
                        ensure_ascii=False,
                    )
                )
            else:
                created = generate_ai_suggestions_for_report(
                    report, force=force
                )
                total_suggestions += len(created)
                self.stdout.write(
                    f"{report.reference}: {len(created)} suggestion(s)"
                )

        verb = "Generated" if dry_run else "Saved"
        self.stdout.write(
            self.style.SUCCESS(
                f"{verb} {total_suggestions} suggestion(s) across "
                f"{processed} report(s)."
            )
        )
