"""
Recycler / collector dashboard.

Every number is DERIVED from verification events and settled rewards -- nothing
is stored, and nothing pending is counted. Weight is only counted for items
where a scale was actually used, and ``weightDataCompleteness`` says what
fraction that is. Demo rows are flagged so a seeded dataset is never mistaken
for real throughput.
"""

from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from api.exceptions import ApiError
from api.models import CollectionPoint, User, VerificationEvent
from api.serializers import amount_str, iso


def _clamp(value: int, low: int, high: int) -> int:
    return min(max(int(value), low), high)


def dashboard(user: User, window_days: int = 30, collection_point_id: str | None = None) -> dict:
    if not user.can_verify:
        raise ApiError.forbidden('The recovery dashboard is for collectors and recyclers.')

    window_days = _clamp(window_days or 30, 1, 365)

    # A collector is scoped to their own site. A recycler may look at any site,
    # or the whole network by omitting the id.
    if user.role == 'collector':
        collection_point_id = user.collection_point_id
    else:
        collection_point_id = collection_point_id or None

    point = None
    if collection_point_id:
        point = CollectionPoint.objects.filter(id=collection_point_id).first()
        if point is None:
            raise ApiError.not_found(f'Collection point {collection_point_id} not found')

    window_start = timezone.now() - timedelta(days=window_days)
    events = list(
        VerificationEvent.objects.filter(
            outcome='accepted',
            created_at__gte=window_start,
        ).select_related('scan', 'scan__reward', 'collection_point')
    )
    if collection_point_id:
        events = [e for e in events if e.collection_point_id == collection_point_id]

    rejected_events = list(
        VerificationEvent.objects.filter(
            outcome='rejected',
            created_at__gte=window_start,
        ).values_list('collection_point_id', flat=True)
    )
    if collection_point_id:
        rejected_events = [pid for pid in rejected_events if pid == collection_point_id]

    total_items = len(events)
    items_with_weight = sum(1 for e in events if e.weight_grams is not None)
    total_weight = sum(e.weight_grams for e in events if e.weight_grams is not None)

    by_material: dict[str, dict] = {}
    by_site: dict[str, dict] = {}
    trend: dict[str, dict] = defaultdict(lambda: {'items': 0, 'weightGrams': 0})
    minted_total = Decimal('0')

    for event in events:
        material = event.scan.material
        bucket = by_material.setdefault(
            material, {'material': material, 'items': 0, 'weightGrams': 0, 'itemsWithWeight': 0}
        )
        bucket['items'] += 1
        if event.weight_grams is not None:
            bucket['weightGrams'] += event.weight_grams
            bucket['itemsWithWeight'] += 1

        site_name = event.collection_point.name if event.collection_point_id else 'Unknown site'
        site_bucket = by_site.setdefault(
            event.collection_point_id or '',
            {
                'collectionPointId': event.collection_point_id,
                'collectionPointName': site_name,
                'items': 0,
                'weightGrams': 0,
                'itemsWithWeight': 0,
            },
        )
        site_bucket['items'] += 1
        if event.weight_grams is not None:
            site_bucket['weightGrams'] += event.weight_grams
            site_bucket['itemsWithWeight'] += 1

        day = event.created_at.date().isoformat()
        trend[day]['items'] += 1
        if event.weight_grams is not None:
            trend[day]['weightGrams'] += event.weight_grams

        reward = getattr(event.scan, 'reward', None)
        if reward is not None and reward.status == 'minted':
            minted_total += reward.amount

    demo_flags = [e.is_demo for e in events]

    return {
        'collectionPointId': point.id if point else None,
        'collectionPointName': point.name if point else 'All collection points',
        'windowDays': window_days,
        'totalVerifiedItems': total_items,
        'rejectedItems': len(rejected_events),
        'totalWeightGrams': total_weight,
        'weightDataCompleteness': (items_with_weight / total_items) if total_items else 0,
        'byMaterial': sorted(by_material.values(), key=lambda m: -m['items']),
        'byCollectionPoint': sorted(by_site.values(), key=lambda s: -s['items']),
        'trend': [
            {'date': day, 'items': values['items'], 'weightGrams': values['weightGrams']}
            for day, values in sorted(trend.items())
        ],
        'totalMintedRewards': amount_str(minted_total),
        'isDemoData': bool(demo_flags) and all(demo_flags),
    }


def public_recent_confirmations(limit: int = 8) -> list[dict]:
    """Recent confirmations for the public landing-page ticker.

    Deliberately anonymised: material, outcome, weight, minted amount, site
    name and time only -- no user, collector, scan, code or transaction ids.
    """
    limit = _clamp(limit or 8, 1, 20)
    events = (
        VerificationEvent.objects.select_related('scan', 'scan__reward', 'collection_point')
        .order_by('-created_at')[:limit]
    )
    out = []
    for event in events:
        reward = getattr(event.scan, 'reward', None)
        out.append(
            {
                'id': event.id,
                'material': event.scan.material,
                'observedMaterial': event.observed_material,
                'outcome': event.outcome,
                'weightGrams': event.weight_grams,
                'rewardAmount': amount_str(reward.amount)
                if reward is not None and reward.status == 'minted'
                else None,
                'siteName': event.collection_point.name
                if event.collection_point_id
                else 'EcoSort site',
                'createdAt': iso(event.created_at),
            }
        )
    return out


def recent_verifications(user: User, limit: int = 25) -> list[dict]:
    if not user.can_verify:
        raise ApiError.forbidden('Verification history is for collectors and recyclers.')

    limit = _clamp(limit or 25, 1, 200)
    events = VerificationEvent.objects.select_related('scan', 'scan__reward').order_by('-created_at')

    if user.role == 'collector':
        events = events.filter(collection_point_id=user.collection_point_id)

    out = []
    for event in events[:limit]:
        reward = getattr(event.scan, 'reward', None)
        out.append(
            {
                'verificationId': event.id,
                'scanId': event.scan_id,
                'outcome': event.outcome,
                'material': event.scan.material,
                'observedMaterial': event.observed_material,
                'weightGrams': event.weight_grams,
                'tokenTxHash': reward.token_tx_hash if reward else None,
                'rewardStatus': reward.status if reward else 'unknown',
                'createdAt': iso(event.created_at),
            }
        )
    return out
