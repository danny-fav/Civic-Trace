"""Deterministic triage, impact scoring and issue clustering (Phase 9).

The scoring engine is intentionally explainable and offline-capable: every
suggested priority is backed by an itemised list of factors that add up to a
0-100 impact score. AI suggestions (Phase 10) are layered on top as optional
advisory hints and never replace this deterministic baseline.

Privacy: triage payloads never include reporter identity, email addresses or
reporter-linked identifiers. Authority-scoped payloads only include reports
belonging to the caller's organization.
"""

from __future__ import annotations

import math
import re
from datetime import timedelta
from decimal import Decimal, ROUND_HALF_UP

from django.db.models import Count, Q
from django.utils import timezone

from core.models import (
    REPORT_PRIORITY_CRITICAL,
    REPORT_PRIORITY_HIGH,
    REPORT_PRIORITY_LOW,
    REPORT_PRIORITY_NORMAL,
    Report,
    ReportCluster,
    ReportSupport,
    ReportTriage,
    ReportTriageDecision,
    TRIAGE_BAND_CRITICAL,
    TRIAGE_BAND_HIGH,
    TRIAGE_BAND_LOW,
    TRIAGE_BAND_MEDIUM,
    TRIAGE_DECISION_ACCEPTED,
)

TRIAGE_VERSION = "triage-v1"

# Clustering parameters: same category, nearby coordinates, rolling window.
CLUSTER_RADIUS_METERS = 500
CLUSTER_WINDOW_DAYS = 45

OPEN_STATUSES = (
    "Submitted",
    "Under Review",
    "Needs Information",
    "Accepted",
    "In Progress",
)

# Weighted severity phrases. Matches are deduplicated and capped so long
# descriptions cannot inflate the score indefinitely.
SEVERITY_PHRASES = (
    ("collapse", 8),
    ("collapsed", 8),
    ("electrocution", 8),
    ("exposed wire", 8),
    ("live wire", 8),
    ("gas leak", 8),
    ("explosion", 8),
    ("fire", 7),
    ("flood", 7),
    ("flooding", 7),
    ("drowning", 8),
    ("death", 8),
    ("died", 8),
    ("casualty", 8),
    ("fatal", 8),
    ("injury", 6),
    ("injured", 6),
    ("accident", 6),
    ("outbreak", 7),
    ("contaminated", 6),
    ("contamination", 6),
    ("sewage", 5),
    ("open manhole", 6),
    ("sinkhole", 6),
    ("blocked", 3),
    ("unsafe", 4),
    ("danger", 4),
    ("dangerous", 4),
    ("urgent", 3),
    ("emergency", 4),
    ("major", 2),
    ("severe", 3),
    ("no water", 3),
    ("no power", 3),
    ("blackout", 3),
    ("overflowing", 3),
    ("overflow", 3),
    ("leaking", 2),
    ("leak", 2),
    ("pothole", 2),
    ("damaged", 2),
    ("broken", 2),
    ("illegal dumping", 2),
    ("refuse", 1),
    ("garbage", 1),
    ("trash", 1),
)

FACTOR_MAXIMA = {
    "severity": 25,
    "support": 20,
    "cluster": 15,
    "recency": 15,
    "sla_pressure": 15,
    "category_urgency": 8,
}

FACTOR_LABELS = {
    "severity": "Severity signals in wording",
    "support": "Resident supports",
    "cluster": "Nearby related reports",
    "recency": "Recency",
    "sla_pressure": "SLA pressure",
    "category_urgency": "Category urgency",
}

SCORE_THRESHOLDS = {
    "critical": 70,
    "high": 45,
    "medium": 22,
}


def _as_float(value):
    if value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def haversine_meters(lat1, lng1, lat2, lng2):
    """Great-circle distance between two WGS84 points, in metres."""
    if None in (lat1, lng1, lat2, lng2):
        return None
    lat1, lng1, lat2, lng2 = (
        float(lat1),
        float(lng1),
        float(lat2),
        float(lng2),
    )
    radius = 6371000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = (
        math.sin(d_phi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    )
    return 2 * radius * math.asin(min(1.0, math.sqrt(a)))


def severity_keyword_matches(text):
    """Return matched severity phrases with their weights.

    Pure-python and deterministic so it can be reused by the heuristic AI
    provider (Phase 10) without network access.
    """
    haystack = (text or "").lower()
    matches = []
    for phrase, weight in SEVERITY_PHRASES:
        if re.search(r"\b" + re.escape(phrase) + r"\b", haystack):
            matches.append((phrase, weight))
    return matches


def severity_score(text, maximum=FACTOR_MAXIMA["severity"]):
    total = sum(weight for _, weight in severity_keyword_matches(text))
    return min(maximum, total)


def band_for_score(score):
    if score >= SCORE_THRESHOLDS["critical"]:
        return TRIAGE_BAND_CRITICAL
    if score >= SCORE_THRESHOLDS["high"]:
        return TRIAGE_BAND_HIGH
    if score >= SCORE_THRESHOLDS["medium"]:
        return TRIAGE_BAND_MEDIUM
    return TRIAGE_BAND_LOW


def priority_for_score(score):
    if score >= SCORE_THRESHOLDS["critical"]:
        return REPORT_PRIORITY_CRITICAL
    if score >= SCORE_THRESHOLDS["high"]:
        return REPORT_PRIORITY_HIGH
    if score >= SCORE_THRESHOLDS["medium"]:
        return REPORT_PRIORITY_NORMAL
    return REPORT_PRIORITY_LOW


def _recency_points(age_days):
    if age_days <= 1:
        return 15, "Reported within the last 24 hours"
    if age_days <= 3:
        return 12, "Reported within the last 3 days"
    if age_days <= 7:
        return 9, "Reported within the last 7 days"
    if age_days <= 14:
        return 6, "Reported within the last 14 days"
    if age_days <= 30:
        return 3, "Reported within the last 30 days"
    return 0, "Older than 30 days"


def _sla_points(age_hours, sla_hours, is_open):
    if not is_open:
        return 0, "Report is closed (Resolved/Rejected)"
    if not sla_hours or sla_hours <= 0:
        return 2, "No SLA configured"
    ratio = age_hours / float(sla_hours)
    if ratio >= 1.0:
        return 15, f"SLA of {sla_hours}h exceeded ({ratio:.1f}x elapsed)"
    if ratio >= 0.75:
        return 12, f"{int(ratio * 100)}% of the {sla_hours}h SLA elapsed"
    if ratio >= 0.5:
        return 9, f"{int(ratio * 100)}% of the {sla_hours}h SLA elapsed"
    if ratio >= 0.25:
        return 5, f"{int(ratio * 100)}% of the {sla_hours}h SLA elapsed"
    return 2, f"Within the first quarter of the {sla_hours}h SLA"


def _category_urgency_points(sla_hours):
    if not sla_hours or sla_hours <= 12:
        return 8, "Category SLA is 12 hours or less"
    if sla_hours <= 24:
        return 6, f"Category SLA is {sla_hours} hours"
    if sla_hours <= 48:
        return 4, f"Category SLA is {sla_hours} hours"
    return 2, f"Category SLA is {sla_hours} hours"


def compute_impact_factors(report, cluster=None, now=None, supporter_count=None):
    """Return (factors, score) for a report.

    ``factors`` is a list of dicts:
      {key, label, value, max, detail}
    """
    now = now or timezone.now()
    created_at = report.created_at or now
    age_hours = max(0.0, (now - created_at).total_seconds() / 3600.0)
    age_days = age_hours / 24.0
    is_open = report.status in OPEN_STATUSES
    sla_hours = getattr(report.category, "sla_hours", None) or 0

    matches = severity_keyword_matches(f"{report.title} {report.description}")
    severity = min(
        FACTOR_MAXIMA["severity"], sum(weight for _, weight in matches)
    )
    matched_phrases = [phrase for phrase, _ in matches][:5]
    severity_detail = (
        "Matched: " + ", ".join(matched_phrases)
        if matched_phrases
        else "No severity keywords detected"
    )

    if supporter_count is None:
        supporter_count = ReportSupport.objects.filter(report=report).count()
    support_value = min(FACTOR_MAXIMA["support"], int(supporter_count))

    cluster_count = 0
    if cluster is not None:
        cluster_count = int(cluster.report_count or 0)
    related = max(0, cluster_count - 1)
    cluster_value = min(FACTOR_MAXIMA["cluster"], related * 3)
    cluster_detail = (
        f"{related} other report(s) in the same nearby cluster"
        if related > 0
        else "No other reports in this nearby cluster"
    )

    recency_value, recency_detail = _recency_points(age_days)
    sla_value, sla_detail = _sla_points(age_hours, sla_hours, is_open)
    urgency_value, urgency_detail = _category_urgency_points(sla_hours)

    factors = [
        {
            "key": "severity",
            "label": FACTOR_LABELS["severity"],
            "value": severity,
            "max": FACTOR_MAXIMA["severity"],
            "detail": severity_detail,
        },
        {
            "key": "support",
            "label": FACTOR_LABELS["support"],
            "value": support_value,
            "max": FACTOR_MAXIMA["support"],
            "detail": f"{supporter_count} resident support(s)",
        },
        {
            "key": "cluster",
            "label": FACTOR_LABELS["cluster"],
            "value": cluster_value,
            "max": FACTOR_MAXIMA["cluster"],
            "detail": cluster_detail,
        },
        {
            "key": "recency",
            "label": FACTOR_LABELS["recency"],
            "value": recency_value,
            "max": FACTOR_MAXIMA["recency"],
            "detail": recency_detail,
        },
        {
            "key": "sla_pressure",
            "label": FACTOR_LABELS["sla_pressure"],
            "value": sla_value,
            "max": FACTOR_MAXIMA["sla_pressure"],
            "detail": sla_detail,
        },
        {
            "key": "category_urgency",
            "label": FACTOR_LABELS["category_urgency"],
            "value": urgency_value,
            "max": FACTOR_MAXIMA["category_urgency"],
            "detail": urgency_detail,
        },
    ]
    score = min(100, sum(factor["value"] for factor in factors))
    return factors, score


def _bounding_box(lat, lng, radius_meters):
    lat_delta = radius_meters / 111000.0
    cos_lat = max(math.cos(math.radians(lat)), 0.1)
    lng_delta = radius_meters / (111000.0 * cos_lat)
    return (
        lat - lat_delta,
        lat + lat_delta,
        lng - lng_delta,
        lng + lng_delta,
    )


def _find_cluster_for_report(report, now):
    lat = _as_float(report.latitude)
    lng = _as_float(report.longitude)
    if lat is None or lng is None:
        return None
    min_lat, max_lat, min_lng, max_lng = _bounding_box(
        lat, lng, CLUSTER_RADIUS_METERS
    )
    window_start = now - timedelta(days=CLUSTER_WINDOW_DAYS)
    candidates = (
        ReportCluster.objects.filter(
            category=report.category,
            last_reported_at__gte=window_start,
            latitude__gte=min_lat,
            latitude__lte=max_lat,
            longitude__gte=min_lng,
            longitude__lte=max_lng,
        )
        .order_by("id")
    )
    best = None
    best_distance = None
    for cluster in candidates:
        distance = haversine_meters(
            lat,
            lng,
            _as_float(cluster.latitude),
            _as_float(cluster.longitude),
        )
        if distance is None or distance > CLUSTER_RADIUS_METERS:
            continue
        if best is None or distance < best_distance:
            best = cluster
            best_distance = distance
    return best


def refresh_cluster_stats(cluster):
    """Recompute a cluster from its visible member reports.

    Deletes the cluster when no visible members remain. Returns the
    refreshed cluster, or ``None`` when deleted.
    """
    if cluster is None:
        return None
    members = list(
        Report.objects.filter(triage__cluster=cluster, is_hidden=False)
        .only(
            "id",
            "category_id",
            "state",
            "lga",
            "latitude",
            "longitude",
            "created_at",
            "status",
        )
    )
    if not members:
        cluster.delete()
        return None

    member_ids = [member.id for member in members]
    supporter_count = ReportSupport.objects.filter(
        report_id__in=member_ids
    ).count()
    coordinates = [
        (_as_float(m.latitude), _as_float(m.longitude))
        for m in members
        if _as_float(m.latitude) is not None and _as_float(m.longitude) is not None
    ]
    if coordinates:
        avg_lat = sum(c[0] for c in coordinates) / len(coordinates)
        avg_lng = sum(c[1] for c in coordinates) / len(coordinates)
    else:
        avg_lat = _as_float(cluster.latitude) or 0.0
        avg_lng = _as_float(cluster.longitude) or 0.0
    # Deterministic representative location: most recent visible member.
    representative = sorted(
        members,
        key=lambda m: (m.created_at, m.id),
        reverse=True,
    )[0]
    cluster.state = representative.state or cluster.state
    cluster.lga = representative.lga or cluster.lga
    cluster.latitude = Decimal(str(avg_lat)).quantize(
        Decimal("0.000001"), rounding=ROUND_HALF_UP
    )
    cluster.longitude = Decimal(str(avg_lng)).quantize(
        Decimal("0.000001"), rounding=ROUND_HALF_UP
    )
    cluster.report_count = len(members)
    cluster.supporter_count = supporter_count
    cluster.open_count = sum(1 for m in members if m.status in OPEN_STATUSES)
    timestamps = [m.created_at for m in members if m.created_at]
    if timestamps:
        cluster.first_reported_at = min(timestamps)
        cluster.last_reported_at = max(timestamps)
    cluster.save()
    return cluster


def refresh_report_triage(report, now=None):
    """Recompute clustering and impact score for one report.

    Returns the updated ``ReportTriage`` instance.
    """
    now = now or timezone.now()
    old_triage = (
        ReportTriage.objects.select_related("cluster")
        .filter(report=report)
        .first()
    )
    old_cluster = old_triage.cluster if old_triage and old_triage.cluster_id else None

    lat = _as_float(report.latitude)
    lng = _as_float(report.longitude)
    if report.is_hidden or lat is None or lng is None:
        new_cluster = None
    else:
        new_cluster = _find_cluster_for_report(report, now)
        if new_cluster is None:
            new_cluster = ReportCluster.objects.create(
                category=report.category,
                state=report.state,
                lga=report.lga,
                latitude=report.latitude,
                longitude=report.longitude,
                first_reported_at=report.created_at or now,
                last_reported_at=report.created_at or now,
            )

    triage, _ = ReportTriage.objects.update_or_create(
        report=report,
        defaults={"cluster": new_cluster},
    )
    new_cluster = refresh_cluster_stats(new_cluster) if new_cluster else None
    if new_cluster is None and triage.cluster_id is not None:
        triage.cluster = None
        triage.save(update_fields=["cluster"])

    if old_cluster is not None and (
        new_cluster is None or old_cluster.id != new_cluster.id
    ):
        refresh_cluster_stats(old_cluster)

    if triage.cluster_id is not None:
        triage.cluster = ReportCluster.objects.filter(pk=triage.cluster_id).first()

    factors, score = compute_impact_factors(
        report, cluster=triage.cluster, now=now
    )
    triage.score = score
    triage.band = band_for_score(score)
    triage.suggested_priority = priority_for_score(score)
    triage.factors = factors
    triage.version = TRIAGE_VERSION
    triage.cluster = triage.cluster if triage.cluster_id else None
    triage.save()
    return triage


def refresh_triage_bulk(queryset=None, now=None):
    """Recompute triage for every report in ``queryset`` (default all)."""
    now = now or timezone.now()
    reports = (queryset or Report.objects.all()).select_related("category").order_by(
        "id"
    )
    count = 0
    for report in reports.iterator():
        refresh_report_triage(report, now=now)
        count += 1
    return count


def ensure_triage_for_queryset(queryset, now=None):
    """Backfill triage rows for reports in ``queryset`` that lack them."""
    missing = list(queryset.filter(triage__isnull=True).select_related("category"))
    for report in missing:
        refresh_report_triage(report, now=now)
    return len(missing)


def _serialize_public_report_brief(report):
    return {
        "id": report.id,
        "reference": report.reference,
        "title": report.title,
        "category_name": report.category.name,
        "category_slug": report.category.slug,
        "status": report.status,
        "priority": report.priority,
        "state": report.state,
        "lga": report.lga,
        "location": report.location,
        "latitude": _as_float(report.latitude),
        "longitude": _as_float(report.longitude),
        "supporters_count": report.supports.count(),
        "created_at": report.created_at.isoformat() if report.created_at else None,
    }


def serialize_cluster(cluster, scope_queryset=None, include_members=True, member_limit=10):
    """Serialize a cluster, optionally limited to a scoped report queryset."""
    members_qs = Report.objects.filter(
        triage__cluster=cluster, is_hidden=False
    ).select_related("category")
    if scope_queryset is not None:
        members_qs = members_qs.filter(
            pk__in=scope_queryset.values("pk")
        )
    members = list(members_qs.order_by("-created_at", "-id"))
    member_ids = [m.id for m in members]
    supporter_count = (
        ReportSupport.objects.filter(report_id__in=member_ids).count()
        if member_ids
        else 0
    )
    timestamps = [m.created_at for m in members if m.created_at]
    coordinates = [
        (_as_float(m.latitude), _as_float(m.longitude))
        for m in members
        if _as_float(m.latitude) is not None and _as_float(m.longitude) is not None
    ]
    if coordinates:
        lat = sum(c[0] for c in coordinates) / len(coordinates)
        lng = sum(c[1] for c in coordinates) / len(coordinates)
    else:
        lat = _as_float(cluster.latitude)
        lng = _as_float(cluster.longitude)
    representative = members[0] if members else None
    payload = {
        "id": cluster.id,
        "category_slug": cluster.category.slug,
        "category_name": cluster.category.name,
        "state": representative.state if representative else cluster.state,
        "lga": representative.lga if representative else cluster.lga,
        "latitude": lat,
        "longitude": lng,
        "report_count": len(members),
        "supporter_count": supporter_count,
        "open_count": sum(1 for m in members if m.status in OPEN_STATUSES),
        "first_reported_at": (
            min(timestamps).isoformat() if timestamps else None
        ),
        "last_reported_at": (
            max(timestamps).isoformat() if timestamps else None
        ),
    }
    if include_members:
        payload["members"] = [
            _serialize_public_report_brief(member)
            for member in members[:member_limit]
        ]
        payload["members_truncated"] = len(members) > member_limit
    return payload


def serialize_triage(triage, scope_queryset=None, include_cluster=True):
    """Serialize a triage row with explanation and optional scoped cluster."""
    report = triage.report
    payload = {
        "report": _serialize_public_report_brief(report),
        "score": triage.score,
        "band": triage.band,
        "suggested_priority": triage.suggested_priority,
        "current_priority": report.priority,
        "factors": triage.factors or [],
        "version": triage.version,
        "computed_at": triage.computed_at.isoformat() if triage.computed_at else None,
        "cluster": None,
    }
    if include_cluster and triage.cluster_id:
        cluster = (
            ReportCluster.objects.select_related("category")
            .filter(pk=triage.cluster_id)
            .first()
        )
        if cluster is not None:
            cluster_payload = serialize_cluster(
                cluster, scope_queryset=scope_queryset
            )
            # Only expose the cluster when at least one scoped member exists.
            if scope_queryset is None or cluster_payload["report_count"] > 0:
                payload["cluster"] = cluster_payload
    return payload


def build_triage_overview(queryset, scope="platform", limit=10):
    """Build the scoped triage dashboard payload.

    ``queryset`` must already be scoped and visibility-filtered. Missing
    triage rows are backfilled so existing data appears immediately.
    """
    ensure_triage_for_queryset(queryset)
    scoped_ids = list(queryset.values_list("id", flat=True))
    triage_qs = (
        ReportTriage.objects.filter(report_id__in=scoped_ids)
        .select_related("report", "report__category", "cluster")
        .order_by("-score", "-computed_at", "report_id")
    )
    band_counts = {
        TRIAGE_BAND_CRITICAL: 0,
        TRIAGE_BAND_HIGH: 0,
        TRIAGE_BAND_MEDIUM: 0,
        TRIAGE_BAND_LOW: 0,
    }
    for row in triage_qs.values("band").annotate(count=Count("id")):
        if row["band"] in band_counts:
            band_counts[row["band"]] = row["count"]
    open_total = queryset.filter(status__in=OPEN_STATUSES).count()
    top = [
        serialize_triage(triage, scope_queryset=queryset)
        for triage in triage_qs[:limit]
    ]
    cluster_ids = (
        ReportTriage.objects.filter(report_id__in=scoped_ids)
        .exclude(cluster__isnull=True)
        .values_list("cluster_id", flat=True)
        .distinct()
    )
    clusters = []
    for cluster in ReportCluster.objects.filter(id__in=list(cluster_ids)).select_related(
        "category"
    ):
        cluster_payload = serialize_cluster(cluster, scope_queryset=queryset)
        if cluster_payload["report_count"] > 0:
            clusters.append(cluster_payload)
    clusters.sort(
        key=lambda c: (-c["report_count"], -c["supporter_count"], c["id"])
    )
    return {
        "scope": scope,
        "version": TRIAGE_VERSION,
        "generated_at": timezone.now().isoformat(),
        "summary": {
            "total": len(scoped_ids),
            "open_total": open_total,
            "bands": band_counts,
        },
        "scoring": {
            "factors": [
                {"key": key, "label": FACTOR_LABELS[key], "max": value}
                for key, value in FACTOR_MAXIMA.items()
            ],
            "thresholds": SCORE_THRESHOLDS,
            "cluster_radius_meters": CLUSTER_RADIUS_METERS,
            "cluster_window_days": CLUSTER_WINDOW_DAYS,
        },
        "top_reports": top,
        "clusters": clusters[:limit],
    }


def record_triage_decision(
    report,
    actor,
    decision,
    new_priority,
    note="",
    triage=None,
    now=None,
):
    """Persist an accepted/overridden priority decision with audit trail."""
    now = now or timezone.now()
    if triage is None:
        triage = ReportTriage.objects.filter(report=report).first()
    if triage is None:
        triage = refresh_report_triage(report, now=now)
    previous_priority = report.priority
    report.priority = new_priority
    report.save(update_fields=["priority", "updated_at"])
    record = ReportTriageDecision.objects.create(
        report=report,
        actor=actor,
        decision=decision,
        previous_priority=previous_priority,
        suggested_priority=triage.suggested_priority,
        new_priority=new_priority,
        score=triage.score,
        note=(note or "")[:255],
    )
    triage.report = report
    return record


def triage_scope_filters(scope):
    """Return base Q filter for visibility-scoped triage queries."""
    if scope == "admin":
        return Q()
    return Q(is_hidden=False)
