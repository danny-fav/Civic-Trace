"""Analytics helpers for platform-admin and authority dashboards.

Pure-Python aggregation over a Report queryset so both role scopes share one
calculation. No reporter identity is ever included in the payload or CSV.
"""

import csv
import io
from collections import defaultdict
from datetime import datetime, timedelta, timezone as dt_timezone
from statistics import median

from django.db.models import Count
from django.utils import timezone

from core.models import (
    REPORT_STATUS_CHOICES,
    REPORT_STATUS_REJECTED,
    REPORT_STATUS_RESOLVED,
    ReportStatusHistory,
    ReportSupport,
)

REPORT_STATUSES = [value for value, _label in REPORT_STATUS_CHOICES]
AT_RISK_FRACTION = 0.25
CLOSED_OPEN_EXCLUDED = {REPORT_STATUS_RESOLVED, REPORT_STATUS_REJECTED}

CSV_COLUMNS = [
    "reference",
    "title",
    "category",
    "status",
    "priority",
    "state",
    "lga",
    "location",
    "latitude",
    "longitude",
    "supporters_count",
    "created_at",
    "resolved_at",
    "sla_hours",
    "sla_state",
]


def _month_key(value):
    return f"{value.year:04d}-{value.month:02d}"


def _shift_month(year, month, delta):
    index = (year * 12 + (month - 1)) + delta
    return index // 12, (index % 12) + 1


def _month_windows(now, months):
    """Return chronological month descriptors for the trailing window."""
    windows = []
    tzinfo = now.tzinfo or dt_timezone.utc
    for offset in range(months - 1, -1, -1):
        year, month = _shift_month(now.year, now.month, -offset)
        start = datetime(year, month, 1, tzinfo=tzinfo)
        next_year, next_month = _shift_month(year, month, 1)
        end = datetime(next_year, next_month, 1, tzinfo=tzinfo)
        windows.append(
            {
                "key": f"{year:04d}-{month:02d}",
                "month": f"{year:04d}-{month:02d}",
                "start": start,
                "end": end,
            }
        )
    return windows


def _resolve_times(report_ids):
    """Map report id -> earliest timestamp it entered Resolved."""
    resolved_at = {}
    if not report_ids:
        return resolved_at
    history = (
        ReportStatusHistory.objects.filter(
            report_id__in=report_ids, new_status=REPORT_STATUS_RESOLVED
        )
        .order_by("changed_at", "id")
        .values_list("report_id", "changed_at")
    )
    for report_id, changed_at in history:
        resolved_at.setdefault(report_id, changed_at)
    return resolved_at


def _support_counts(report_ids):
    if not report_ids:
        return {}
    rows = (
        ReportSupport.objects.filter(report_id__in=report_ids)
        .values("report_id")
        .annotate(count=Count("id"))
        .values_list("report_id", "count")
    )
    return dict(rows)


def _sla_state(report, resolved_at, now):
    sla_hours = getattr(report.category, "sla_hours", None)
    if not sla_hours or sla_hours <= 0:
        return None
    deadline = report.created_at + timedelta(hours=sla_hours)
    if report.status == REPORT_STATUS_RESOLVED:
        closed_at = resolved_at or report.updated_at
        return "met" if closed_at <= deadline else "breached"
    if report.status == REPORT_STATUS_REJECTED:
        return "closed"
    remaining = (deadline - now).total_seconds()
    if remaining < 0:
        return "overdue"
    if remaining <= sla_hours * 3600 * AT_RISK_FRACTION:
        return "at_risk"
    return "on_track"


def _round2(value):
    return round(value, 2) if value is not None else None


def collect_report_rows(report_queryset, now=None):
    """Return enriched per-report rows used by the JSON summary and CSV."""
    now = now or timezone.now()
    reports = list(
        report_queryset.select_related("category").order_by("created_at", "id")
    )
    report_ids = [r.id for r in reports]
    resolve_map = _resolve_times(report_ids)
    support_map = _support_counts(report_ids)

    rows = []
    for report in reports:
        resolved_at = None
        if report.status == REPORT_STATUS_RESOLVED:
            resolved_at = resolve_map.get(report.id) or report.updated_at
        category = report.category
        rows.append(
            {
                "id": report.id,
                "reference": report.reference,
                "title": report.title,
                "category": category.name if category else "",
                "category_slug": category.slug if category else "",
                "status": report.status,
                "priority": report.priority,
                "state": report.state,
                "lga": report.lga,
                "location": report.location,
                "latitude": report.latitude,
                "longitude": report.longitude,
                "supporters_count": support_map.get(report.id, 0),
                "created_at": report.created_at,
                "updated_at": report.updated_at,
                "resolved_at": resolved_at,
                "sla_hours": getattr(category, "sla_hours", None),
                "sla_state": _sla_state(report, resolved_at, now),
            }
        )
    return rows


def _resolution_hours(row):
    if not row["resolved_at"] or not row["created_at"]:
        return None
    hours = (row["resolved_at"] - row["created_at"]).total_seconds() / 3600
    return max(hours, 0.0)


def build_analytics(report_queryset, *, months=6, now=None):
    """Build the analytics summary for the reports in ``report_queryset``."""
    now = now or timezone.now()
    months = max(1, min(int(months or 6), 24))
    rows = collect_report_rows(report_queryset, now=now)

    total = len(rows)
    resolved = sum(1 for r in rows if r["status"] == REPORT_STATUS_RESOLVED)
    rejected = sum(1 for r in rows if r["status"] == REPORT_STATUS_REJECTED)
    open_count = total - resolved - rejected
    total_supporters = sum(r["supporters_count"] for r in rows)

    status_counts = [
        {
            "status": name,
            "count": sum(1 for r in rows if r["status"] == name),
        }
        for name in REPORT_STATUSES
    ]

    durations = []
    for row in rows:
        hours = _resolution_hours(row)
        if hours is not None and row["status"] == REPORT_STATUS_RESOLVED:
            durations.append(hours)

    avg_hours = _round2(sum(durations) / len(durations)) if durations else None
    median_hours = _round2(median(durations)) if durations else None

    # Per-category aggregation, sorted by volume then name.
    category_map = {}
    for row in rows:
        entry = category_map.setdefault(
            row["category_slug"],
            {
                "category": row["category"],
                "slug": row["category_slug"],
                "count": 0,
                "resolved": 0,
                "open": 0,
                "durations": [],
            },
        )
        entry["count"] += 1
        if row["status"] == REPORT_STATUS_RESOLVED:
            entry["resolved"] += 1
        elif row["status"] != REPORT_STATUS_REJECTED:
            entry["open"] += 1
        hours = _resolution_hours(row)
        if hours is not None and row["status"] == REPORT_STATUS_RESOLVED:
            entry["durations"].append(hours)
    category_counts = []
    for entry in sorted(
        category_map.values(), key=lambda item: (-item["count"], item["category"])
    ):
        category_counts.append(
            {
                "category": entry["category"],
                "slug": entry["slug"],
                "count": entry["count"],
                "resolved": entry["resolved"],
                "open": entry["open"],
                "average_hours": (
                    _round2(sum(entry["durations"]) / len(entry["durations"]))
                    if entry["durations"]
                    else None
                ),
            }
        )

    # SLA buckets and breach totals.
    sla_counts = {
        "met": 0,
        "breached": 0,
        "overdue": 0,
        "at_risk": 0,
        "on_track": 0,
        "closed": 0,
        "untracked": 0,
    }
    for row in rows:
        state = row["sla_state"]
        if state is None:
            sla_counts["untracked"] += 1
        else:
            sla_counts[state] += 1
    tracked = total - sla_counts["closed"] - sla_counts["untracked"]
    adjudicated = sla_counts["met"] + sla_counts["breached"]
    sla = {
        **sla_counts,
        "tracked": tracked,
        "breach_total": sla_counts["breached"] + sla_counts["overdue"],
        "met_rate": (
            round((sla_counts["met"] / adjudicated) * 100, 1)
            if adjudicated
            else None
        ),
    }

    # Trailing monthly creation/resolution trend.
    windows = _month_windows(now, months)
    trend_index = {window["key"]: idx for idx, window in enumerate(windows)}
    trends = [
        {"month": window["month"], "created": 0, "resolved": 0}
        for window in windows
    ]
    for row in rows:
        created_key = _month_key(row["created_at"])
        if created_key in trend_index:
            trends[trend_index[created_key]]["created"] += 1
        if row["resolved_at"] and row["status"] == REPORT_STATUS_RESOLVED:
            resolved_key = _month_key(row["resolved_at"])
            if resolved_key in trend_index:
                trends[trend_index[resolved_key]]["resolved"] += 1

    # Hotspots: volume by state and by (state, LGA).
    state_map = defaultdict(lambda: {"count": 0, "open": 0, "resolved": 0})
    lga_map = defaultdict(lambda: {"count": 0, "open": 0, "resolved": 0})
    for row in rows:
        is_resolved = row["status"] == REPORT_STATUS_RESOLVED
        is_open = row["status"] not in CLOSED_OPEN_EXCLUDED
        state_entry = state_map[row["state"]]
        state_entry["count"] += 1
        state_entry["resolved"] += int(is_resolved)
        state_entry["open"] += int(is_open)
        lga_entry = lga_map[(row["state"], row["lga"])]
        lga_entry["count"] += 1
        lga_entry["resolved"] += int(is_resolved)
        lga_entry["open"] += int(is_open)
    top_states = sorted(
        state_map.items(), key=lambda item: (-item[1]["count"], item[0])
    )[:10]
    top_lgas = sorted(
        lga_map.items(), key=lambda item: (-item[1]["count"], item[0][0], item[0][1])
    )[:10]

    return {
        "generated_at": now.isoformat(),
        "totals": {
            "total": total,
            "open": open_count,
            "resolved": resolved,
            "rejected": rejected,
            "resolution_rate": (
                round((resolved / total) * 100, 1) if total else 0.0
            ),
            "total_supporters": total_supporters,
        },
        "status_counts": status_counts,
        "category_counts": category_counts,
        "resolution_time": {
            "resolved_count": len(durations),
            "average_hours": avg_hours,
            "median_hours": median_hours,
        },
        "sla": sla,
        "trends": trends,
        "hotspots": {
            "states": [
                {"state": name, **values}
                for name, values in top_states
            ],
            "lgas": [
                {"state": state, "lga": lga, **values}
                for (state, lga), values in top_lgas
            ],
        },
    }


def _csv_value(value):
    if value is None:
        return ""
    if hasattr(value, "isoformat"):
        return value.isoformat()
    # Neutralise spreadsheet formula injection in free-text fields.
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value
    return value


def build_reports_csv(report_queryset, now=None):
    """Serialize the scoped reports (no reporter PII) to CSV text."""
    rows = collect_report_rows(report_queryset, now=now)
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\r\n")
    writer.writerow(CSV_COLUMNS)
    for row in rows:
        writer.writerow(
            [
                _csv_value(row["reference"]),
                _csv_value(row["title"]),
                _csv_value(row["category"]),
                _csv_value(row["status"]),
                _csv_value(row["priority"]),
                _csv_value(row["state"]),
                _csv_value(row["lga"]),
                _csv_value(row["location"]),
                _csv_value(row["latitude"]),
                _csv_value(row["longitude"]),
                _csv_value(row["supporters_count"]),
                _csv_value(row["created_at"]),
                _csv_value(row["resolved_at"]),
                _csv_value(row["sla_hours"]),
                _csv_value(row["sla_state"]),
            ]
        )
    return buffer.getvalue()
