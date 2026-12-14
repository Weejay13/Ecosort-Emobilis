"""HTTP layer.

Note what routes do NOT exist:

* ``POST /rewards/:id/mint``      -- minting is not a client action
* ``POST /scans/:id/verify``      -- verification requires a site QR + a collector
* ``PATCH /wallet/balance``       -- a balance is not writable
* anything that sets a role      -- privileged roles are provisioned, not registered

A client cannot ask for a token. It can only ask a collector to confirm an
item, and that is the only thing that leads to one.
"""

from django.conf import settings
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from api.exceptions import ApiError
from api.models import User
from api.schema import (
    LoginRequest,
    MpesaCashoutRequest,
    PasswordChangeRequest,
    RegisterRequest,
    ScanRequest,
    VerificationRequest,
    WalletProofRequest,
)
from api.serializers import serialize_user
from api.services import auth as auth_service
from api.services import mpesa as mpesa_service
from api.services import recycler as recycler_service
from api.services import scans as scan_service
from api.services import schedule, verification as verification_service, wallet as wallet_service
from api.services import wallet_link


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def require_verifier(user: User) -> User:
    if not user.can_verify:
        raise ApiError.forbidden('Only collectors and recyclers can do that.')
    return user


def require_recycler(user: User) -> User:
    if user.role != 'recycler':
        raise ApiError.forbidden('That operation is restricted to recycler accounts.')
    return user


def clamp_int(raw, fallback: int, low: int, high: int) -> int:
    if raw is None or raw == '':
        return fallback
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return fallback
    return min(max(value, low), high)


def _coord(value) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        raise ApiError.bad_request('lat and lng must be numbers')


# ---------------------------------------------------------------------------
# Public
# ---------------------------------------------------------------------------


class HealthView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(tags=['health'], summary='Which providers are actually active', responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        return Response(wallet_service.health())


class RatesView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(tags=['rates'], summary='The EcoToken rate card', responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        return Response(
            {
                'rates': schedule.REWARD_SCHEDULE,
                'pendingRewardTtlHours': settings.PENDING_REWARD_TTL_HOURS,
                'note': (
                    'Rates are the prices EcoSort sets per accepted item. They are not '
                    'measured environmental outcomes.'
                ),
            }
        )


class RegisterView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['auth'],
        summary='Register a household or business account',
        description=(
            'Collector and recycler accounts cannot be self-registered. They are provisioned '
            'by EcoSort.'
        ),
        request=RegisterRequest,
        responses={201: OpenApiTypes.OBJECT, 400: OpenApiTypes.OBJECT, 403: OpenApiTypes.OBJECT},
    )
    def post(self, request):
        user, token = auth_service.register(request.data)
        return Response(
            {'user': serialize_user(user), 'token': token, 'expiresAt': None},
            status=201,
        )


class LoginView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['auth'],
        summary='Log in and receive a bearer token',
        request=LoginRequest,
        responses={200: OpenApiTypes.OBJECT, 400: OpenApiTypes.OBJECT, 429: OpenApiTypes.OBJECT},
    )
    def post(self, request):
        user, token = auth_service.login(request.data, auth_service.client_ip(request))
        return Response({'user': serialize_user(user), 'token': token, 'expiresAt': None})


# ---------------------------------------------------------------------------
# Authenticated: account
# ---------------------------------------------------------------------------


class MeView(APIView):
    @extend_schema(tags=['auth'], summary='The user behind this token', responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        return Response({'user': serialize_user(request.user)})


class LogoutView(APIView):
    @extend_schema(tags=['auth'], summary='Revoke this token', request=None, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        if request.auth is not None:
            request.auth.delete()
        return Response({'revoked': True})


class LogoutAllView(APIView):
    @extend_schema(tags=['auth'], summary='Revoke every token for this account', request=None, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        from rest_framework.authtoken.models import Token

        count = Token.objects.filter(user=request.user).delete()[0]
        return Response({'revoked': count})


class PasswordView(APIView):
    @extend_schema(
        tags=['auth'],
        summary='Change password',
        description='Re-authenticates with the current password, then revokes every session.',
        request=PasswordChangeRequest,
        responses={200: OpenApiTypes.OBJECT},
    )
    def post(self, request):
        current = request.data.get('currentPassword') or ''
        new = request.data.get('newPassword') or ''
        revoked = auth_service.change_password(request.user, current, new)
        return Response({'revoked': revoked})


class WalletChallengeView(APIView):
    @extend_schema(tags=['wallet'], summary='Issue a single-use wallet-linking challenge', request=None, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        return Response(wallet_link.request_challenge(request.user))


class WalletProofView(APIView):
    @extend_schema(
        tags=['wallet'],
        summary='Complete wallet linking with a signed challenge',
        request=WalletProofRequest,
        responses={200: OpenApiTypes.OBJECT},
    )
    def post(self, request):
        data = request.data
        user = wallet_link.complete_link(
            request.user,
            data.get('address') or '',
            data.get('signature') or '',
            data.get('nonce') or '',
        )
        return Response({'user': serialize_user(user)})


# ---------------------------------------------------------------------------
# Scans, balance, collection points
# ---------------------------------------------------------------------------


class ScanListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=['scans'],
        summary='List your scans',
        operation_id='scans_list',
        parameters=[
            OpenApiParameter('limit', OpenApiTypes.INT, description='Default 50, max 200'),
            OpenApiParameter('offset', OpenApiTypes.INT, description='Default 0'),
        ],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request):
        limit = clamp_int(request.query_params.get('limit'), 50, 1, 200)
        offset = clamp_int(request.query_params.get('offset'), 0, 0, 100_000)
        return Response({'scans': scan_service.list_scans(request.user, limit, offset)})

    @extend_schema(
        tags=['scans'],
        summary='Scan an item',
        description=(
            'Classifies the photo and opens a reward in `pending` with no transaction hash. '
            'There is no parameter that mints. The amount is quoted from the server-side rate '
            'card, never from the request.'
        ),
        request=ScanRequest,
        responses={201: OpenApiTypes.OBJECT, 403: OpenApiTypes.OBJECT, 409: OpenApiTypes.OBJECT},
    )
    def post(self, request):
        if request.user.role not in ('household', 'business'):
            raise ApiError.forbidden(
                'Collector and recycler accounts verify items, they do not scan for rewards.'
            )
        result = scan_service.create_scan(request.user, request.data)
        return Response(result, status=201)


class ScanDetailView(APIView):
    @extend_schema(
        tags=['scans'],
        summary='One scan and its reward',
        operation_id='scans_detail',
        responses={200: OpenApiTypes.OBJECT, 403: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT},
    )
    def get(self, request, scan_id: str):
        return Response(scan_service.get_scan(request.user, scan_id))


class BalanceView(APIView):
    @extend_schema(tags=['wallet'], summary='Settled and pending balance, derived from rewards', responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        return Response({'balance': scan_service.get_balance(request.user)})


class CollectionPointListView(APIView):
    @extend_schema(
        tags=['scans'],
        summary='Active collection points, optionally sorted by distance',
        parameters=[
            OpenApiParameter('lat', OpenApiTypes.NUMBER),
            OpenApiParameter('lng', OpenApiTypes.NUMBER),
        ],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request):
        lat, lng = request.query_params.get('lat'), request.query_params.get('lng')
        from_location = None
        if lat is not None and lng is not None:
            from_location = {'lat': _coord(lat), 'lng': _coord(lng)}
        return Response({'collectionPoints': scan_service.list_collection_points(from_location)})


# ---------------------------------------------------------------------------
# Collector verification: the only route to a minted token
# ---------------------------------------------------------------------------


class VerificationCreateView(APIView):
    @extend_schema(
        tags=['verification'],
        summary='Confirm an item (the only route to a settled token)',
        description=(
            'Requires a verifier role, the QR of an active site the caller operates, and a '
            'pending scan code. A collector cannot confirm their own scan. On acceptance the '
            'reward is minted exactly once.'
        ),
        request=VerificationRequest,
        responses={
            201: OpenApiTypes.OBJECT,
            400: OpenApiTypes.OBJECT,
            403: OpenApiTypes.OBJECT,
            409: OpenApiTypes.OBJECT,
        },
    )
    def post(self, request):
        collector = require_verifier(request.user)
        result = verification_service.verify(collector, request.data)
        return Response(result, status=201)


class VerificationPreviewView(APIView):
    @extend_schema(
        tags=['verification'],
        summary='Resolve a user code without verifying it',
        description='Read-only: returns the scan, the reward and whether it can be confirmed. Mints nothing.',
        parameters=[OpenApiParameter('code', OpenApiTypes.STR, required=True)],
        responses={200: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT},
    )
    def get(self, request):
        collector = require_verifier(request.user)
        code = request.query_params.get('code')
        if not code:
            raise ApiError.bad_request('code query parameter is required')
        return Response(verification_service.preview(collector, code))


class RetrySettlementView(APIView):
    @extend_schema(
        tags=['verification'],
        summary='Retry settlement of a verified reward',
        description='Idempotent: the reward id is the mint idempotency key, so a retry cannot mint twice.',
        request=None,
        responses={200: OpenApiTypes.OBJECT, 409: OpenApiTypes.OBJECT},
    )
    def post(self, request, reward_id: str):
        require_verifier(request.user)
        return Response(verification_service.retry_settlement(reward_id))


# ---------------------------------------------------------------------------
# Recycler / collector dashboard
# ---------------------------------------------------------------------------


class RecyclerDashboardView(APIView):
    @extend_schema(
        tags=['recycler'],
        summary='Recovery dashboard, derived from accepted verifications',
        description=(
            'Weight is only counted where a scale was used; `weightDataCompleteness` states '
            'what fraction that is. Demo rows are flagged.'
        ),
        parameters=[
            OpenApiParameter('windowDays', OpenApiTypes.INT, description='Default 30, 1-365'),
            OpenApiParameter('collectionPointId', OpenApiTypes.STR, required=False),
        ],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request):
        user = require_verifier(request.user)
        window = clamp_int(request.query_params.get('windowDays'), 30, 1, 365)
        point_id = request.query_params.get('collectionPointId') or None
        return Response(recycler_service.dashboard(user, window, point_id))


class RecyclerVerificationsView(APIView):
    @extend_schema(
        tags=['recycler'],
        summary='Recent verifications at your sites',
        parameters=[OpenApiParameter('limit', OpenApiTypes.INT, description='Default 25, max 200')],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request):
        user = require_verifier(request.user)
        limit = clamp_int(request.query_params.get('limit'), 25, 1, 200)
        return Response({'verifications': recycler_service.recent_verifications(user, limit)})


class PublicRecentConfirmationsView(APIView):
    """Anonymised recent confirmations for the landing-page ticker."""

    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['public'],
        summary='Recent confirmations (anonymised public ticker)',
        parameters=[OpenApiParameter('limit', OpenApiTypes.INT, description='Default 8, max 20')],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request):
        limit = clamp_int(request.query_params.get('limit'), 8, 1, 20)
        return Response({'confirmations': recycler_service.public_recent_confirmations(limit)})


# ---------------------------------------------------------------------------
# Ops
# ---------------------------------------------------------------------------


class AdminExpireView(APIView):
    @extend_schema(tags=['ops'], summary='Expire stale pending scans and rewards', request=None, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        require_recycler(request.user)
        return Response(scan_service.sweep_expired())


class AuthHealthView(APIView):
    @extend_schema(tags=['ops'], summary='Login-throttle configuration', responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        require_recycler(request.user)
        return Response(
            {
                'limiter': {
                    'maxFailuresPerIdentifier': settings.LOGIN_MAX_FAILURES_PER_IDENTIFIER,
                    'maxFailuresPerIp': settings.LOGIN_MAX_FAILURES_PER_IP,
                    'windowSeconds': settings.LOGIN_WINDOW_SECONDS,
                    'backend': 'in-process cache',
                },
                'note': 'The login throttle does not coordinate across instances.',
            }
        )


class WalletView(APIView):
    @extend_schema(
        tags=['wallet'],
        summary='Balance, transactions, pending rewards, M-Pesa payouts and chain status',
        description=(
            '`settled` only counts rewards that minted WITH a transaction hash. '
            '`available` subtracts payouts that are initiated, pending or successful. '
            '`onChain` is kept separate so a chain outage never makes the local balance look lost.'
        ),
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request):
        return Response(wallet_service.summary(request.user))


# ---------------------------------------------------------------------------
# M-Pesa B2C cash-out
# ---------------------------------------------------------------------------


class MpesaCashoutView(APIView):
    @extend_schema(
        tags=['mpesa'],
        summary='Cash out confirmed rewards to M-Pesa',
        description=(
            'Debits confirmed tokens and sends the KES value to the given phone. With no '
            'Daraja credentials the local simulator returns a SIM receipt; with credentials '
            'the real B2C request is sent and the callback settles it. The client may send an '
            '`idempotencyKey` to make retries safe.'
        ),
        request=MpesaCashoutRequest,
        responses={
            201: OpenApiTypes.OBJECT,
            200: OpenApiTypes.OBJECT,
            400: OpenApiTypes.OBJECT,
            403: OpenApiTypes.OBJECT,
            502: OpenApiTypes.OBJECT,
            503: OpenApiTypes.OBJECT,
        },
    )
    def post(self, request):
        result = mpesa_service.initiate_cashout(request.user, request.data)
        return Response(result, status=200 if result.get('replayed') else 201)


class MpesaPayoutListView(APIView):
    @extend_schema(
        tags=['mpesa'],
        summary='Your M-Pesa cash-out history',
        parameters=[OpenApiParameter('limit', OpenApiTypes.INT, description='Default 20, max 100')],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request):
        limit = clamp_int(request.query_params.get('limit'), 20, 1, 100)
        return Response({'payouts': mpesa_service.list_payouts(request.user, limit)})


class MpesaResultView(APIView):
    """Safaricom's B2C result callback. Public by necessity; not user data."""

    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['mpesa'],
        summary='Daraja B2C result callback',
        description=(
            'Called by Safaricom, not by the browser. Matches the payout by '
            'OriginatorConversationID or ConversationID and settles it once. '
            'Always acknowledges, as Daraja requires.'
        ),
        request=None,
        responses={200: OpenApiTypes.OBJECT},
    )
    def post(self, request):
        return Response(mpesa_service.handle_result(request.data))


class MpesaTimeoutView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['mpesa'],
        summary='Daraja B2C queue timeout callback',
        description='A queue timeout is not a final result. The payout stays reserved.',
        request=None,
        responses={200: OpenApiTypes.OBJECT},
    )
    def post(self, request):
        return Response(mpesa_service.handle_timeout(request.data))
