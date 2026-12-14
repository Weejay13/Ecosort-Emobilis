"""Prefixed ids and the user-facing verification code."""

import secrets
import uuid


def new_id(prefix: str) -> str:
    return f'{prefix}_{uuid.uuid4().hex[:20]}'


# Crockford-ish alphabet: no I, O, 0, 1 -- unambiguous when read aloud across a
# counter. 32 symbols, so a byte maps onto it without modulo bias once the tail
# (250..255) is rejected.
VERIFICATION_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'


def new_verification_code() -> str:
    """The code a user shows at the collection point.

    This is the single secret that separates a real confirmation from a forged
    one, so it is 12 characters drawn from a CSPRNG and deliberately not
    derived from the scan id.
    """
    out: list[str] = []
    while len(out) < 12:
        for byte in secrets.token_bytes(16):
            if byte >= 250:
                continue
            out.append(VERIFICATION_ALPHABET[byte % 32])
            if len(out) == 12:
                break
    return ''.join(out)


def user_id() -> str:
    return new_id('usr')


def scan_id() -> str:
    return new_id('scan')


def reward_id() -> str:
    return new_id('rw')


def verification_id() -> str:
    return new_id('ve')


def collection_point_id() -> str:
    return new_id('cp')


def mpesa_payout_id() -> str:
    return new_id('mp')
