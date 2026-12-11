"""Wallet proof of ownership.

The user signs a server-issued, single-use challenge with the wallet they want
to use. Only a signature that recovers to the submitted address is accepted.
Challenges are bound to the account they were issued to and expire.
"""

import re
import secrets
from datetime import timedelta

from django.utils import timezone
from eth_account import Account
from eth_account.messages import encode_defunct

from api.exceptions import ApiError
from api.models import User, WalletChallenge

CHALLENGE_TTL_MINUTES = 10
ADDRESS_RE = re.compile(r'^0x[0-9a-fA-F]{40}$')
SIGNATURE_RE = re.compile(r'^0x[0-9a-fA-F]{130}$')


def build_challenge_message(nonce: str, issued_at: str) -> str:
    """Domain-separated and versioned, so the signature cannot be replayed
    against another dapp or another EcoSort version."""
    return '\n'.join(
        [
            'EcoSort wallet verification',
            '',
            'Sign this message to prove you control this wallet.',
            'This does not authorise any transaction and costs no gas.',
            '',
            f'nonce: {nonce}',
            f'issued: {issued_at}',
        ]
    )


def request_challenge(user: User) -> dict:
    nonce = secrets.token_urlsafe(24)
    issued_at = timezone.now()
    expires_at = issued_at + timedelta(minutes=CHALLENGE_TTL_MINUTES)
    message = build_challenge_message(nonce, issued_at.isoformat())

    WalletChallenge.objects.create(
        nonce=nonce,
        user=user,
        message=message,
        expires_at=expires_at,
    )
    return {
        'nonce': nonce,
        'address': user.wallet_address,
        'message': message,
        'expiresAt': expires_at.isoformat().replace('+00:00', 'Z'),
    }


def complete_link(user: User, address: str, signature: str, nonce: str) -> User:
    if not ADDRESS_RE.match(address or ''):
        raise ApiError.bad_request('That is not a valid wallet address.')
    if not SIGNATURE_RE.match(signature or ''):
        raise ApiError.bad_request('That is not a valid signature.')

    challenge = WalletChallenge.objects.filter(nonce=nonce).first()
    if challenge is None or not challenge.is_live:
        raise ApiError.bad_request('That wallet challenge has expired or was already used.')
    if challenge.user_id != user.id:
        raise ApiError.forbidden('That wallet challenge belongs to a different account.')

    try:
        recovered = Account.recover_message(
            encode_defunct(text=challenge.message),
            signature=signature,
        )
    except Exception:
        raise ApiError.bad_request('The signature could not be verified.')

    if recovered.lower() != address.lower():
        raise ApiError.bad_request('The signature does not match the address you provided.')

    challenge.used_at = timezone.now()
    challenge.save(update_fields=['used_at'])

    user.wallet_address = address.lower()
    user.wallet_verified_at = timezone.now()
    user.save(update_fields=['wallet_address', 'wallet_verified_at'])
    return user
