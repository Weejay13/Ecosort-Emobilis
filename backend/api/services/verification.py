"""
Verification service -- the ONLY place a reward can be settled.

The gate, in order:

1. The caller must hold a verifier role (collector/recycler).
2. The site QR must resolve to a real, active collection point.
3. The caller must be the operator of that point.
4. The scan must exist and still be ``pending``.
5. The scan must not have expired.
6. The item must be in a stream the site actually accepts.
7. A collector may not confirm their own scan.
8. Then, and only then: reward -> verified -> mint -> minted.

Every state change is a compare-and-swap inside a transaction, so a concurrent
double-confirm cannot double-settle.
"""

from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from api.exceptions import ApiError
from api.models import MATERIALS, CollectionPoint, Reward, Scan, User, VerificationEvent
from api.serializers import serialize_reward, serialize_scan, serialize_verification
from api.services import ids, schedule
from api.services.minter import get_minter


def _normalise_material(value) -> str | None:
    return value if value in MATERIALS else None


def _normalise_weight(value) -> int | None:
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number <= 0:
        return None
    return min(round(number), 500_000)


def _assert_photo_within_budget(photo_base64: str | None) -> None:
    if not photo_base64:
        return
    approx_bytes = (len(photo_base64) * 3) // 4
    if approx_bytes > settings.MAX_PHOTO_BYTES:
        raise ApiError.bad_request(
            f'Photo is ~{round(approx_bytes / 1024)}KB, over the '
            f'{round(settings.MAX_PHOTO_BYTES / 1024)}KB limit. Re-take at a lower quality.'
        )


def _expire(scan: Scan) -> None:
    if Scan.objects.filter(id=scan.id, status='pending').update(status='expired'):
        Reward.objects.filter(scan_id=scan.id, status__in=['pending', 'verified']).update(status='expired')


def _chain(receipt: dict | None = None) -> dict:
    minter = get_minter()
    return {
        'txHash': receipt['txHash'] if receipt else None,
        'chainId': receipt['chainId'] if receipt else None,
        'network': minter.network,
        'simulated': minter.is_simulated,
    }


def _settle(reward: Reward, amount: float, now) -> tuple[Reward, dict, bool]:
    """Mint, then flip to minted. The chain call happens BEFORE the status flip,
    so a crash mid-flight leaves the reward in ``verified`` (retryable), not
    ``minted`` with no transaction behind it."""
    minter = get_minter()
    receipt = minter.mint(reward, f'{amount:.2f}')
    idempotency_key = f'ecosort:v1:{reward.id}'

    settled = Reward.objects.filter(id=reward.id, status='verified').update(
        status='minted',
        amount=Decimal(f'{amount:.2f}'),
        token_tx_hash=receipt['txHash'],
        chain_id=receipt['chainId'],
        proof_status=receipt['proofStatus'],
        idempotency_key=idempotency_key,
        settled_at=now,
    )
    reward.refresh_from_db()
    return reward, receipt, bool(settled)


def verify(collector: User, data: dict) -> dict:
    """Expire a dead scan durably first, then run the transactional gate.

    The pre-check is outside a transaction on purpose: an expiry recorded
    inside the gate would be rolled back by the conflict we raise right after
    it. The compare-and-swap updates inside ``_verify_atomic`` still make a
    concurrent double-confirm impossible.
    """
    scan = Scan.objects.filter(verification_code=data.get('verificationCode')).first()
    if scan and scan.status == 'pending' and scan.expires_at <= timezone.now():
        _expire(scan)
        raise ApiError.conflict(
            'scan_expired',
            'This reward expired before it was confirmed. The user needs to scan the item again.',
        )
    return _verify_atomic(collector, data)


@transaction.atomic
def _verify_atomic(collector: User, data: dict) -> dict:
    collector = User.objects.select_for_update().get(pk=collector.pk)
    if not collector.can_verify:
        raise ApiError.forbidden(
            f'Role "{collector.role}" cannot confirm items. Only collectors and recyclers can.'
        )

    point = (
        CollectionPoint.objects.select_for_update()
        .filter(qr_identifier=data.get('collectionPointQr'))
        .first()
    )
    if point is None:
        raise ApiError.bad_request(
            'That QR code is not a registered collection point. Check you are scanning the '
            'sign at the site.'
        )
    if not point.active:
        raise ApiError.forbidden('This collection point is not currently accepting verifications.')
    if point.operator_id != collector.id:
        raise ApiError.forbidden('You are not signed in as the operator of this collection point.')

    scan = Scan.objects.select_for_update().filter(verification_code=data.get('verificationCode')).first()
    if scan is None:
        raise ApiError.not_found('That code does not match any scan. Ask the user to rescan.')
    if scan.status == 'verified':
        raise ApiError.conflict('already_verified', 'This item has already been confirmed.')
    if scan.status == 'expired':
        raise ApiError.conflict(
            'scan_expired',
            'This reward expired before it was confirmed. The user needs to scan the item again.',
        )
    if scan.status == 'rejected':
        raise ApiError.conflict('scan_not_pending', 'This item was rejected at the site.')

    now = timezone.now()
    if scan.expires_at <= now:
        _expire(scan)
        raise ApiError.conflict(
            'scan_expired',
            'This reward expired before it was confirmed. The user needs to scan the item again.',
        )
    if scan.user_id == collector.id:
        raise ApiError.forbidden('A collector cannot confirm their own scan.', 'self_verification')

    # The material actually observed wins over what the classifier guessed.
    observed = _normalise_material(data.get('observedMaterial')) or scan.material
    accepted = point.accepted_materials or []
    if observed not in accepted:
        raise ApiError.forbidden(
            f'{point.name} does not accept {observed}. Accepted here: {", ".join(accepted)}.',
            'material_not_accepted',
        )

    weight_grams = _normalise_weight(data.get('weightGrams'))
    _assert_photo_within_budget(data.get('photoBase64'))

    rejected = data.get('outcome') == 'rejected'
    rejection_reason = (data.get('rejectionReason') or '').strip()
    if rejected and not rejection_reason:
        raise ApiError.bad_request('A rejection must include a reason.')

    reward = Reward.objects.select_for_update().filter(scan_id=scan.id).first()
    if reward is None:
        raise ApiError.internal(f'Scan {scan.id} has no reward record')

    material_changed = observed != scan.material
    claim_disagreed = bool(scan.claimed_material and scan.claimed_material != observed)

    # --- rejection: void the reward and close the scan. No mint, no balance. ---
    if rejected:
        moved = Scan.objects.filter(id=scan.id, status='pending').update(status='rejected')
        if not moved:
            raise ApiError.conflict('already_verified', 'This item was just confirmed by someone else.')
        event = VerificationEvent.objects.create(
            id=ids.new_id('ve'),
            scan=scan,
            collection_point=point,
            collector=collector,
            weight_grams=weight_grams,
            photo_key=None,
            observed_material=observed if material_changed else None,
            material_mismatch=claim_disagreed,
            outcome='rejected',
            rejection_reason=rejection_reason,
            created_at=now,
        )
        Reward.objects.filter(id=reward.id, status__in=['pending', 'verified']).update(status='void')
        reward.refresh_from_db()
        scan.refresh_from_db()
        return {
            'verification': serialize_verification(event),
            'scan': serialize_scan(scan),
            'reward': serialize_reward(reward),
            'minted': False,
            'chain': _chain(),
        }

    # --- accept path ---
    if reward.status == 'minted':
        # Idempotent replay: already settled. Return the existing truth.
        event = VerificationEvent.objects.filter(scan=scan, outcome='accepted').first()
        return {
            'verification': serialize_verification(event) if event else None,
            'scan': serialize_scan(scan),
            'reward': serialize_reward(reward),
            'minted': True,
            'chain': {
                'txHash': reward.token_tx_hash,
                'chainId': reward.chain_id,
                'network': get_minter().network,
                'simulated': get_minter().is_simulated,
            },
        }
    if reward.status != 'pending':
        raise ApiError.conflict(
            'reward_already_settled', f'Reward is {reward.status} and cannot be verified.'
        )

    # Weight may only raise the quote, and it is re-derived server side.
    amount = (
        schedule.quote_reward(observed, weight_grams)
        if material_changed or weight_grams is not None
        else float(reward.amount)
    )

    # pending -> verified, compare-and-swap.
    moved_reward = Reward.objects.filter(id=reward.id, status='pending').update(status='verified')
    if not moved_reward:
        raise ApiError.conflict(
            'already_verified', 'This item was confirmed by another collector a moment ago.'
        )
    moved_scan = Scan.objects.filter(id=scan.id, status='pending').update(
        status='verified', verified_at=now
    )
    if not moved_scan:
        # Roll the reward back so we do not leave a verified reward on a
        # non-verified scan.
        Reward.objects.filter(id=reward.id, status='verified').update(status='void')
        raise ApiError.conflict(
            'already_verified', 'This item was confirmed by another collector a moment ago.'
        )

    event = VerificationEvent.objects.create(
        id=ids.new_id('ve'),
        scan=scan,
        collection_point=point,
        collector=collector,
        weight_grams=weight_grams,
        photo_key=None,
        observed_material=observed if material_changed else None,
        material_mismatch=claim_disagreed,
        outcome='accepted',
        created_at=now,
    )

    reward.refresh_from_db()
    reward, receipt, minted = _settle(reward, amount, now)
    scan.refresh_from_db()
    return {
        'verification': serialize_verification(event),
        'scan': serialize_scan(scan),
        'reward': serialize_reward(reward),
        'minted': minted,
        'chain': _chain(receipt),
    }


def preview(collector: User, code: str) -> dict:
    """Resolve a user code without verifying it. Read-only; mints nothing."""
    if not collector.can_verify:
        raise ApiError.forbidden('Only collectors and recyclers can confirm items.')

    scan = Scan.objects.filter(verification_code=code).first()
    if scan is None:
        raise ApiError.not_found('That code does not match any scan.')

    reward = Reward.objects.filter(scan_id=scan.id).first()
    expired = scan.status == 'pending' and scan.expires_at <= timezone.now()
    owner = scan.user
    can_settle = owner.wallet_verified or owner.is_demo
    can_verify = bool(
        scan.status == 'pending'
        and not expired
        and scan.user_id != collector.id
        and reward is not None
        and reward.status == 'pending'
    )
    return {
        'scan': serialize_scan(scan),
        'reward': serialize_reward(reward) if reward else None,
        'canVerify': can_verify,
        'expired': expired,
        'canSettle': can_settle,
        'blockedReason': _describe_block(
            scan.status, expired, scan.user_id == collector.id,
            reward.status if reward else None, can_settle,
        ),
    }


def _describe_block(status, expired, self_scan, reward_status, can_settle) -> str | None:
    if self_scan:
        return 'You cannot confirm your own scan.'
    if expired:
        return 'This reward has expired and can no longer be confirmed.'
    if status == 'verified':
        return 'This item has already been confirmed.'
    if status == 'rejected':
        return 'This item was rejected at the site.'
    if status == 'expired':
        return 'This reward has expired and can no longer be confirmed.'
    if reward_status and reward_status != 'pending':
        return f'Reward is {reward_status} and cannot be confirmed.'
    if not can_settle:
        return (
            'This user has not linked a wallet, so tokens cannot be issued to them. '
            'Ask them to link one first.'
        )
    return None


@transaction.atomic
def retry_settlement(reward_id: str) -> dict:
    reward = Reward.objects.select_for_update().filter(id=reward_id).first()
    if reward is None:
        raise ApiError.not_found(f'Reward {reward_id} not found')
    if reward.status != 'verified':
        raise ApiError.conflict(
            'reward_already_settled', f'Reward is {reward.status}; only a verified reward can be retried.'
        )
    event = VerificationEvent.objects.filter(scan_id=reward.scan_id, outcome='accepted').first()
    if event is None:
        raise ApiError.internal(
            'This reward is marked verified but has no accepted verification record. Needs manual review.'
        )
    now = timezone.now()
    reward, receipt, minted = _settle(reward, float(reward.amount), now)
    return {
        'reward': serialize_reward(reward),
        'minted': minted,
        'chain': _chain(receipt),
    }
