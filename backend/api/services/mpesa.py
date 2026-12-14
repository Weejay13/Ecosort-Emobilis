"""M-Pesa B2C cash-out service.

Confirmed reward value can be paid out to a Kenyan phone number. Two modes
share one state machine:

* ``daraja`` -- the real Safaricom B2C request is sent and the result arrives
  later on the callback URL. The callback is the only thing that settles a
  payout, exactly as with a collection.
* ``simulate`` -- no request leaves the server. The payout is completed with a
  clearly fake ``SIM...`` receipt and every response is marked simulated.

Mode selection is ``MPESA_MODE``:

* ``auto`` (default) uses Daraja when every credential is present, otherwise
  the simulator. This is why a fresh checkout works with no secrets.
* ``daraja`` forces the real path and fails loudly when credentials are
  incomplete instead of silently simulating.
* ``simulate`` always simulates, even when credentials are present.

The balance is never a counter. ``available`` is minted rewards minus payouts
that have not failed, computed in ``api.services.scans``.
"""

import base64
import json
import secrets
import urllib.error
import urllib.request
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from django.conf import settings
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone

from api.exceptions import ApiError
from api.models import MpesaPayout, User
from api.serializers import amount_str, iso
from api.services import ids
from api.services.scans import aggregate_user_rewards

SANDBOX_BASE = 'https://sandbox.safaricom.co.ke'
PRODUCTION_BASE = 'https://api.safaricom.co.ke'
TERMINAL_STATUSES = ('success', 'failed')


class DarajaError(Exception):
    """The request to Safaricom did not produce a usable acknowledgement."""


def normalize_phone(raw) -> str:
    """Accept 0712..., 712..., +254712... and return 254712... ."""
    digits = ''.join(ch for ch in str(raw or '') if ch.isdigit())
    if digits.startswith('0'):
        digits = '254' + digits[1:]
    elif digits.startswith('7') or digits.startswith('1'):
        digits = '254' + digits
    if len(digits) != 12 or not digits.startswith('254') or digits[3] not in '71':
        raise ApiError.bad_request(
            'Enter a Kenyan M-Pesa number, for example 0712 345 678.'
        )
    return digits


def _decimal_setting(name: str, fallback: str) -> Decimal:
    try:
        value = Decimal(str(getattr(settings, name, fallback)))
    except (InvalidOperation, TypeError):
        return Decimal(fallback)
    return value if value > 0 else Decimal(fallback)


def config() -> dict:
    mode = str(getattr(settings, 'MPESA_MODE', 'auto')).strip().lower()
    environment = str(getattr(settings, 'MPESA_ENV', 'sandbox')).strip().lower()
    if environment not in ('sandbox', 'production'):
        environment = 'sandbox'

    consumer_key = str(getattr(settings, 'MPESA_CONSUMER_KEY', '') or '').strip()
    consumer_secret = str(getattr(settings, 'MPESA_CONSUMER_SECRET', '') or '').strip()
    shortcode = str(getattr(settings, 'MPESA_B2C_SHORTCODE', '') or '').strip()
    initiator = str(getattr(settings, 'MPESA_INITIATOR_NAME', '') or '').strip()
    credential = str(getattr(settings, 'MPESA_SECURITY_CREDENTIAL', '') or '').strip()
    callback_base = str(getattr(settings, 'MPESA_CALLBACK_BASE_URL', '') or '').strip().rstrip('/')

    missing = []
    if not consumer_key:
        missing.append('MPESA_CONSUMER_KEY')
    if not consumer_secret:
        missing.append('MPESA_CONSUMER_SECRET')
    if not shortcode:
        missing.append('MPESA_B2C_SHORTCODE')
    if not initiator:
        missing.append('MPESA_INITIATOR_NAME')
    if not credential:
        missing.append('MPESA_SECURITY_CREDENTIAL')
    if not callback_base:
        missing.append('MPESA_CALLBACK_BASE_URL')

    configured = not missing
    live = mode == 'daraja' or (mode == 'auto' and configured)
    if mode not in ('auto', 'daraja', 'simulate'):
        live = False

    return {
        'mode': mode if mode in ('auto', 'daraja', 'simulate') else 'auto',
        'live': live,
        'configured': configured,
        'missing': missing,
        'environment': environment,
        'base_url': PRODUCTION_BASE if environment == 'production' else SANDBOX_BASE,
        'consumer_key': consumer_key,
        'consumer_secret': consumer_secret,
        'shortcode': shortcode or '600000',
        'initiator': initiator or 'testapi',
        'security_credential': credential,
        'callback_base': callback_base,
        'result_url': f'{callback_base}/api/v1/mpesa/result/' if callback_base else '',
        'timeout_url': f'{callback_base}/api/v1/mpesa/timeout/' if callback_base else '',
        'rate': _decimal_setting('MPESA_KES_PER_EST', '1.00'),
        'min_kes': _decimal_setting('MPESA_MIN_KES', '10.00'),
        'max_kes': _decimal_setting('MPESA_MAX_KES', '150000.00'),
        'timeout': int(getattr(settings, 'MPESA_HTTP_TIMEOUT_SECONDS', 20) or 20),
    }


def _requested_mode(cfg: dict) -> str:
    """The mode the browser should show.

    ``auto`` falls back to the simulator when credentials are missing, but an
    explicit ``daraja`` must stay visible as Daraja so the UI can disable the
    form and explain what is missing instead of pretending to simulate.
    """
    if cfg['live'] or cfg['mode'] == 'daraja':
        return 'daraja'
    return 'simulate'


def public_config() -> dict:
    """What the browser is allowed to know about the integration."""
    cfg = config()
    mode = _requested_mode(cfg)
    if mode == 'simulate':
        detail = 'Local simulator: no request leaves this server and no money moves.'
    elif not cfg['configured']:
        detail = 'Daraja is selected but the credentials are incomplete, so cash-out is disabled.'
    elif cfg['environment'] == 'production':
        detail = 'Live M-Pesa B2C. Real money moves.'
    else:
        detail = 'Daraja sandbox: requests go to Safaricom, but no real money moves.'

    return {
        'mode': mode,
        'simulated': mode == 'simulate',
        'environment': cfg['environment'],
        'currency': 'KES',
        'rate': f"{cfg['rate']:.2f}",
        'minKes': f"{cfg['min_kes']:.2f}",
        'maxKes': f"{cfg['max_kes']:.2f}",
        'detail': detail,
        'configured': cfg['configured'],
    }


def payout_health() -> dict:
    cfg = config()
    return {
        'mode': _requested_mode(cfg),
        'environment': cfg['environment'],
        'live': cfg['live'],
        'configured': cfg['configured'],
        'missing': cfg['missing'],
    }


def serialize_payout(payout: MpesaPayout) -> dict:
    return {
        'id': payout.id,
        'phone': payout.phone,
        'amountKes': amount_str(payout.amount_kes),
        'tokenAmount': amount_str(payout.token_amount),
        'status': payout.status,
        'mode': payout.mode,
        'simulated': payout.mode == 'simulate',
        'environment': payout.environment,
        'receipt': payout.receipt,
        'resultCode': payout.result_code,
        'resultDesc': payout.result_desc,
        'failureReason': payout.failure_reason,
        'createdAt': iso(payout.created_at),
        'completedAt': iso(payout.completed_at),
        'isDemo': payout.is_demo,
    }


def list_payouts(user: User, limit: int = 20) -> list[dict]:
    rows = MpesaPayout.objects.filter(user=user)[: max(1, min(limit, 100))]
    return [serialize_payout(row) for row in rows]


def wallet_block(user: User) -> dict:
    block = public_config()
    block['payouts'] = list_payouts(user, limit=10)
    return block


def quote(user: User, amount_kes: Decimal) -> dict:
    cfg = config()
    token_amount = (amount_kes / cfg['rate']).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    balance = aggregate_user_rewards(user)
    return {
        'amountKes': amount_str(amount_kes),
        'tokenAmount': amount_str(token_amount),
        'rate': f"{cfg['rate']:.2f}",
        'available': balance['available'],
    }


def _parse_amount(raw) -> Decimal:
    try:
        amount = Decimal(str(raw))
    except (InvalidOperation, TypeError, ValueError):
        raise ApiError.bad_request('amountKes must be a number.')
    if not amount.is_finite():
        raise ApiError.bad_request('amountKes must be a number.')
    if amount <= 0:
        raise ApiError.bad_request('amountKes must be greater than zero.')
    if amount != amount.to_integral_value():
        raise ApiError.bad_request('amountKes must be a whole number of shillings.')
    return amount.quantize(Decimal('1'))


def _originator_id() -> str:
    # Daraja documents this as a short unique string; 20 hex characters is
    # plenty of entropy for matching one payout's callback.
    return secrets.token_hex(10)


def _result_body(payout: MpesaPayout, replayed: bool = False) -> dict:
    body = {
        'payout': serialize_payout(payout),
        'balance': aggregate_user_rewards(payout.user),
        'mpesa': public_config(),
    }
    if replayed:
        body['replayed'] = True
    return body


def _require_live_config(cfg: dict) -> None:
    if not cfg['configured']:
        raise ApiError(
            'M-Pesa is not configured. Add the missing Daraja values or set '
            'MPESA_MODE=simulate.',
            'mpesa_not_configured',
            503,
            {'missing': cfg['missing']},
        )


def initiate_cashout(user: User, data: dict) -> dict:
    if user.role not in ('household', 'business'):
        raise ApiError.forbidden('Only household and business accounts can cash out rewards.')

    cfg = config()
    if cfg['live']:
        _require_live_config(cfg)

    phone = normalize_phone(data.get('phone'))
    amount_kes = _parse_amount(data.get('amountKes'))
    if amount_kes < cfg['min_kes']:
        raise ApiError.bad_request(f"Minimum cash-out is KES {cfg['min_kes']:.0f}.")
    if amount_kes > cfg['max_kes']:
        raise ApiError.bad_request(f"Maximum cash-out is KES {cfg['max_kes']:.0f}.")

    token_amount = (amount_kes / cfg['rate']).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    if token_amount <= 0:
        raise ApiError.bad_request('That amount is too small to cash out.')

    idem = str(data.get('idempotencyKey') or '').strip()[:80]
    if idem:
        existing = MpesaPayout.objects.filter(user=user, idempotency_key=idem).first()
        if existing is not None:
            return _result_body(existing, replayed=True)

    try:
        with transaction.atomic():
            # Serialise a user's cash-outs. The available balance is derived,
            # so the lock is what prevents two concurrent requests from both
            # seeing the same tokens as spendable.
            User.objects.select_for_update().get(pk=user.pk)
            balance = aggregate_user_rewards(user)
            if token_amount > Decimal(balance['available']):
                max_kes = (Decimal(balance['available']) * cfg['rate']).quantize(Decimal('1'))
                raise ApiError.bad_request(
                    f'Not enough confirmed tokens. You can cash out up to KES {max_kes}.'
                )

            payout = MpesaPayout.objects.create(
                id=ids.mpesa_payout_id(),
                user=user,
                phone=phone,
                token_amount=token_amount,
                amount_kes=amount_kes,
                status='initiated',
                mode='daraja' if cfg['live'] else 'simulate',
                environment=cfg['environment'],
                originator_conversation_id=_originator_id(),
                idempotency_key=idem or None,
                is_demo=(not cfg['live']) or cfg['environment'] != 'production',
            )
            if user.phone_number != phone:
                User.objects.filter(pk=user.pk).update(phone_number=phone)
    except IntegrityError:
        existing = MpesaPayout.objects.filter(user=user, idempotency_key=idem).first()
        if existing is not None:
            return _result_body(existing, replayed=True)
        raise

    if cfg['live']:
        _send_b2c(payout, cfg)
    else:
        _complete_simulated(payout)

    payout.refresh_from_db()
    return _result_body(payout)


def _complete_simulated(payout: MpesaPayout) -> None:
    receipt = 'SIM' + secrets.token_hex(4).upper()
    MpesaPayout.objects.filter(pk=payout.pk, status='initiated').update(
        status='success',
        receipt=receipt,
        result_code=0,
        result_desc='Simulated B2C payout. Safaricom was not contacted.',
        completed_at=timezone.now(),
    )


def _access_token(cfg: dict) -> str:
    cache_key = f"mpesa:token:{cfg['environment']}:{cfg['consumer_key'][:12]}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    raw = f"{cfg['consumer_key']}:{cfg['consumer_secret']}".encode()
    basic = base64.b64encode(raw).decode()
    _, body = _http_json(
        f"{cfg['base_url']}/oauth/v1/generate?grant_type=client_credentials",
        headers={'Authorization': f'Basic {basic}'},
        timeout=cfg['timeout'],
    )
    token = body.get('access_token')
    if not token:
        raise DarajaError('Daraja did not return an access token.')
    expires = int(body.get('expires_in') or 3599)
    cache.set(cache_key, token, max(expires - 60, 30))
    return token


def _send_b2c(payout: MpesaPayout, cfg: dict) -> None:
    try:
        token = _access_token(cfg)
        _, body = _http_json(
            f"{cfg['base_url']}/mpesa/b2c/v3/paymentrequest",
            method='POST',
            headers={'Authorization': f'Bearer {token}'},
            payload={
                'OriginatorConversationID': payout.originator_conversation_id,
                'InitiatorName': cfg['initiator'],
                'SecurityCredential': cfg['security_credential'],
                'CommandID': 'BusinessPayment',
                'Amount': int(payout.amount_kes),
                'PartyA': cfg['shortcode'],
                'PartyB': payout.phone,
                'Remarks': f'EcoSort reward cash out {payout.id}',
                'QueueTimeOutURL': cfg['timeout_url'],
                'ResultURL': cfg['result_url'],
                'Occasion': 'EcoSort reward',
            },
            timeout=cfg['timeout'],
        )
    except DarajaError as exc:
        # No usable acknowledgement. Leave the payout reserved and pending:
        # Safaricom may still process it, and releasing the tokens here could
        # let the user spend the same reward twice.
        MpesaPayout.objects.filter(pk=payout.pk, status='initiated').update(
            result_desc='No acknowledgement from Daraja; waiting for the result callback.',
            failure_reason=str(exc),
        )
        raise ApiError(
            'M-Pesa did not acknowledge the request. The payout is held pending; '
            'do not retry it.',
            'mpesa_unavailable',
            502,
            {'payoutId': payout.id},
        )

    response_code = str(body.get('ResponseCode', ''))
    description = str(body.get('ResponseDescription') or '')
    if response_code != '0':
        MpesaPayout.objects.filter(pk=payout.pk, status='initiated').update(
            status='failed',
            result_code=int(response_code) if response_code.isdigit() else None,
            result_desc=description or 'M-Pesa rejected the payout request.',
            failure_reason=description or 'Rejected by Daraja.',
            completed_at=timezone.now(),
        )
        raise ApiError(
            description or 'M-Pesa rejected the payout request.',
            'mpesa_rejected',
            502,
            {'payoutId': payout.id},
        )

    MpesaPayout.objects.filter(pk=payout.pk, status='initiated').update(
        status='pending',
        conversation_id=str(body.get('ConversationID') or '') or None,
        result_desc=description or 'Accepted by Daraja; waiting for the result callback.',
    )


def handle_result(payload: dict) -> dict:
    """Apply a B2C result callback. Safe to call more than once."""
    ack = {'ResultCode': 0, 'ResultDesc': 'Accepted'}
    result = payload.get('Result') if isinstance(payload, dict) else None
    if not isinstance(result, dict):
        return ack

    originator = str(result.get('OriginatorConversationID') or '')
    conversation = str(result.get('ConversationID') or '')
    payout = None
    if originator:
        payout = MpesaPayout.objects.filter(originator_conversation_id=originator).first()
    if payout is None and conversation:
        payout = MpesaPayout.objects.filter(conversation_id=conversation).first()
    if payout is None:
        return ack

    try:
        result_code = int(result.get('ResultCode'))
    except (TypeError, ValueError):
        result_code = 1
    description = str(result.get('ResultDesc') or '')[:2000]
    parameters = {}
    raw_parameters = (result.get('ResultParameters') or {}).get('ResultParameter') or []
    if isinstance(raw_parameters, list):
        for item in raw_parameters:
            if isinstance(item, dict) and item.get('Key'):
                parameters[str(item['Key'])] = item.get('Value')
    receipt = str(parameters.get('TransactionReceipt') or result.get('TransactionID') or '')[:32]
    now = timezone.now()

    if result_code == 0:
        # A late success must win over an earlier transport-level failure.
        MpesaPayout.objects.filter(pk=payout.pk).exclude(status='success').update(
            status='success',
            receipt=receipt or None,
            result_code=0,
            result_desc=description or 'Paid by M-Pesa.',
            failure_reason=None,
            conversation_id=conversation or payout.conversation_id,
            completed_at=now,
        )
    else:
        # A failure can never overwrite an already successful payout.
        MpesaPayout.objects.filter(pk=payout.pk).exclude(status__in=TERMINAL_STATUSES).update(
            status='failed',
            result_code=result_code,
            result_desc=description or 'M-Pesa reported a failure.',
            failure_reason=description or 'M-Pesa reported a failure.',
            conversation_id=conversation or payout.conversation_id,
            completed_at=now,
        )
    return ack


def handle_timeout(payload: dict) -> dict:
    """Queue timeout: acknowledge, but do not release the payout.

    A timeout is not a final result; M-Pesa can still send the result callback.
    """
    result = payload.get('Result') if isinstance(payload, dict) else None
    if isinstance(result, dict):
        originator = str(result.get('OriginatorConversationID') or '')
        conversation = str(result.get('ConversationID') or '')
        rows = MpesaPayout.objects.filter(status__in=['initiated', 'pending'])
        if originator:
            rows = rows.filter(originator_conversation_id=originator)
        elif conversation:
            rows = rows.filter(conversation_id=conversation)
        else:
            # Without an identifier this callback cannot be matched to a
            # payout. Updating every pending row would corrupt unrelated
            # payouts, so acknowledge and change nothing.
            return {'ResultCode': 0, 'ResultDesc': 'Accepted'}
        rows.update(result_desc='M-Pesa queue timeout; waiting for the final result.')
    return {'ResultCode': 0, 'ResultDesc': 'Accepted'}


def _http_json(
    url: str,
    *,
    method: str = 'GET',
    payload: dict | None = None,
    headers: dict | None = None,
    timeout: int = 20,
) -> tuple[int, dict]:
    data = json.dumps(payload).encode('utf-8') if payload is not None else None
    request = urllib.request.Request(url, data=data, method=method)
    request.add_header('Content-Type', 'application/json')
    request.add_header('Accept', 'application/json')
    for key, value in (headers or {}).items():
        request.add_header(key, value)

    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read().decode('utf-8', 'replace')
            return response.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode('utf-8', 'replace')
        try:
            body = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            body = {'error': raw[:300]}
        detail = body.get('errorMessage') or body.get('ResponseDescription') or raw[:300]
        raise DarajaError(f'HTTP {exc.code}: {detail}') from exc
    except urllib.error.URLError as exc:
        raise DarajaError(f'Network error: {exc.reason}') from exc
    except TimeoutError as exc:
        raise DarajaError('Network timeout while contacting Daraja.') from exc
