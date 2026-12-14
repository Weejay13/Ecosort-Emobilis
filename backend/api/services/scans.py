"""
Scan service.

``create_scan`` creates a scan and a reward, and the reward is ALWAYS
``pending`` with a null transaction hash. There is no parameter, flag or code
path through this function that mints anything. The amount is computed
server-side from the rate card and the classifier's own output; a client cannot
ask for a larger reward.
"""

import math
import re
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.utils import timezone

from api.exceptions import ApiError
from api.models import (
    MATERIALS,
    REWARDABLE_MATERIALS,
    CollectionPoint,
    MpesaPayout,
    Reward,
    Scan,
    User,
)
from api.serializers import amount_str, serialize_point, serialize_reward, serialize_scan
from api.services import classifier, ids, schedule
from api.services.guidance import MATERIAL_BLURB, MATERIAL_LABELS, guidance_for

MIME_RE = re.compile(r'^image/(jpeg|jpg|webp|png)$', re.I)
SHA256_RE = re.compile(r'^[0-9a-f]{64}$', re.I)


def _validate_scan_body(data: dict) -> None:
    image = data.get('imageBase64') or ''
    if len(image) < 16:
        raise ApiError.bad_request('imageBase64 is required and must contain a compressed image')
    if len(image) > 8_000_000:
        raise ApiError.bad_request('imageBase64 is too large')
    mime = data.get('mimeType') or ''
    if not MIME_RE.match(mime):
        raise ApiError.bad_request('mimeType must be an image type')

    location = data.get('location')
    if location is not None:
        lat, lng = location.get('lat'), location.get('lng')
        if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
            raise ApiError.bad_request('location must contain numeric lat and lng')
        if not (-90 <= lat <= 90) or not (-180 <= lng <= 180):
            raise ApiError.bad_request('location is out of range')

    on_device = data.get('onDevice')
    if on_device is not None:
        if on_device.get('material') not in MATERIALS:
            raise ApiError.bad_request('onDevice.material is not a known material')
        confidence = on_device.get('confidence')
        if not isinstance(confidence, (int, float)) or not (0 <= confidence <= 1):
            raise ApiError.bad_request('onDevice.confidence must be between 0 and 1')
        if not SHA256_RE.match(on_device.get('imageHash') or ''):
            raise ApiError.bad_request('imageHash must be a sha256 hex digest')
        if not on_device.get('provider'):
            raise ApiError.bad_request('onDevice.provider is required')


@transaction.atomic
def create_scan(user: User, data: dict) -> dict:
    if user.role in ('collector', 'recycler'):
        raise ApiError.forbidden(
            'Collector and recycler accounts verify items, they do not scan for rewards.'
        )
    _validate_scan_body(data)

    on_device = data.get('onDevice')

    # Photo dedupe, before anything is created: on-device classification makes
    # bulk submission cheap, so without this a user could script hundreds of
    # rewards from one image.
    if on_device:
        existing = Scan.objects.filter(image_hash=on_device['imageHash']).exists()
        if existing:
            raise ApiError.conflict(
                'already_verified',
                'This exact photo has already been scanned. Take a new picture of the item.',
            )

    if on_device:
        classification = {
            'material': on_device['material'],
            'materialLabel': MATERIAL_LABELS.get(on_device['material'], on_device['material']),
            'confidence': float(on_device['confidence']),
            'disposalGuidance': guidance_for(on_device['material']),
            # A client-side model is a prediction from an unverified device; the
            # UI must not present it as authoritative.
            'modelAuthoritative': False,
            'classifierProvider': f"on-device:{on_device['provider']}",
        }
    else:
        classification = classifier.classify(
            data['imageBase64'],
            data['mimeType'],
            data.get('hint'),
        )

    now = timezone.now()
    expires_at = now + timedelta(hours=settings.PENDING_REWARD_TTL_HOURS)

    low_confidence = classification['confidence'] < settings.MIN_CONFIDENCE_TO_REWARD
    unrewardable = classification['material'] not in REWARDABLE_MATERIALS
    amount = 0.0 if (low_confidence or unrewardable) else schedule.quote_reward(
        classification['material'], None
    )

    scan = Scan.objects.create(
        id=ids.new_id('scan'),
        user=user,
        material=classification['material'],
        claimed_material=classification['material'] if on_device else None,
        image_hash=on_device['imageHash'] if on_device else None,
        classifier_probabilities=(on_device.get('probabilities') if on_device else None),
        material_label=classification['materialLabel'],
        confidence_score=classification['confidence'],
        classifier_provider=classification['classifierProvider'],
        disposal_guidance=classification['disposalGuidance'],
        image_url=None,
        verification_code=ids.new_verification_code(),
        scanned_at=now,
        scan_location=data.get('location'),
        expires_at=expires_at,
    )
    reward = Reward.objects.create(
        id=ids.new_id('rw'),
        scan=scan,
        user=user,
        amount=Decimal(f'{amount:.2f}'),
        expires_at=expires_at,
    )

    result = {
        'scan': serialize_scan(scan),
        'reward': serialize_reward(reward),
        'classification': {
            'material': classification['material'],
            'materialLabel': classification['materialLabel'],
            'materialBlurb': MATERIAL_BLURB.get(classification['material'], ''),
            'confidence': classification['confidence'],
            'disposalGuidance': classification['disposalGuidance'],
            'modelAuthoritative': classification['modelAuthoritative'],
            'classifierProvider': classification['classifierProvider'],
        },
        'minted': False,
        'rewardWithheld': low_confidence or unrewardable,
        'expiresAt': expires_at.isoformat().replace('+00:00', 'Z'),
        'needsWalletToSettle': not user.wallet_verified,
    }
    if low_confidence:
        result['reason'] = 'low_confidence'
    elif unrewardable:
        result['reason'] = 'unrewardable_material'
    return result


def _expire_if_stale(scan: Scan, reward: Reward | None = None) -> None:
    if scan.status != 'pending' or scan.expires_at > timezone.now():
        return
    moved = Scan.objects.filter(id=scan.id, status='pending').update(status='expired')
    if not moved:
        return
    Reward.objects.filter(scan_id=scan.id, status__in=['pending', 'verified']).update(status='expired')


def get_scan(user: User, scan_id: str) -> dict:
    scan = Scan.objects.filter(id=scan_id).first()
    if scan is None:
        raise ApiError.not_found(f'Scan {scan_id} not found')
    if scan.user_id != user.id:
        raise ApiError.forbidden('That scan belongs to another user')

    reward = Reward.objects.filter(scan_id=scan.id).first()
    if reward is None:
        raise ApiError.internal(f'Scan {scan_id} has no reward record')

    _expire_if_stale(scan, reward)
    scan.refresh_from_db()
    reward.refresh_from_db()
    return {'scan': serialize_scan(scan), 'reward': serialize_reward(reward)}


def list_scans(user: User, limit: int = 50, offset: int = 0) -> list[dict]:
    for scan in Scan.objects.filter(user=user)[: limit + offset]:
        _expire_if_stale(scan)
    return [serialize_scan(s) for s in Scan.objects.filter(user=user)[offset: offset + limit]]


def aggregate_user_rewards(user: User) -> dict:
    """The balance is derived from rewards that actually minted with a tx hash.

    There is no counter to drift out of sync with reality.
    """
    rewards = Reward.objects.filter(user=user)
    settled_qs = rewards.filter(status='minted', token_tx_hash__isnull=False)
    settled = settled_qs.aggregate(total=Sum('amount'))['total'] or Decimal('0')
    pending = (
        rewards.filter(status__in=['pending', 'verified']).aggregate(total=Sum('amount'))['total']
        or Decimal('0')
    )
    lifetime = rewards.filter(status='minted').aggregate(total=Sum('amount'))['total'] or Decimal('0')
    # A payout that is initiated, pending or successful has reserved its
    # tokens. Only a failed payout releases them again.
    paid_out = (
        MpesaPayout.objects.filter(
            user=user, status__in=['initiated', 'pending', 'success']
        ).aggregate(total=Sum('token_amount'))['total']
        or Decimal('0')
    )
    available = max(settled - paid_out, Decimal('0'))
    counts = rewards.aggregate(
        pending=Count('id', filter=Q(status__in=['pending', 'verified'])),
        minted=Count('id', filter=Q(status='minted')),
        expired=Count('id', filter=Q(status='expired')),
    )
    return {
        'settled': amount_str(settled),
        'available': amount_str(available),
        'paidOut': amount_str(paid_out),
        'pending': amount_str(pending),
        'lifetimeMinted': amount_str(lifetime),
        'counts': {
            'pending': counts['pending'],
            'minted': counts['minted'],
            'expired': counts['expired'],
        },
    }


def get_balance(user: User) -> dict:
    return aggregate_user_rewards(user)


def haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> int:
    radius = 6_371_000
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return round(2 * radius * math.asin(math.sqrt(a)))


def list_collection_points(from_location: dict | None = None) -> list[dict]:
    points = list(CollectionPoint.objects.filter(active=True))
    out = []
    for point in points:
        distance = None
        if from_location:
            distance = haversine_meters(
                from_location['lat'], from_location['lng'], point.lat, point.lng
            )
        out.append(serialize_point(point, distance))
    out.sort(key=lambda p: p['distanceMeters'] if p.get('distanceMeters') is not None else float('inf'))
    return out


def sweep_expired() -> dict:
    now = timezone.now()
    stale = list(Scan.objects.filter(status='pending', expires_at__lte=now))
    for scan in stale:
        _expire_if_stale(scan)
    rewards = Reward.objects.filter(status__in=['pending', 'verified'], expires_at__lte=now).update(
        status='expired'
    )
    return {'scans': len(stale), 'rewards': rewards}
