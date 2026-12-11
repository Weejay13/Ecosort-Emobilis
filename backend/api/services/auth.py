"""Registration, login, sessions and password policy.

Two rules are enforced here and are not negotiable:

1. A registrant chooses between 'household' and 'business' and nothing else.
   There is no code path that lets a public request create a collector.
2. A user is identified by a session token, never by a client-supplied id.
"""

import re

from django.conf import settings
from django.contrib.auth import authenticate
from django.core.cache import cache
from rest_framework.authtoken.models import Token

from api.exceptions import ApiError
from api.models import User

PASSWORD_MIN_LENGTH = 12
PASSWORD_MAX_LENGTH = 256

SELF_SERVICE_ROLES = ('household', 'business')

EMAIL_RE = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')


def check_password_policy(password: str) -> None:
    if len(password) < PASSWORD_MIN_LENGTH:
        raise ApiError.bad_request(f'Use at least {PASSWORD_MIN_LENGTH} characters.')
    if len(password) > PASSWORD_MAX_LENGTH:
        raise ApiError.bad_request(f'Use at most {PASSWORD_MAX_LENGTH} characters.')


def normalise_email(email: str) -> str:
    return email.strip().lower()


def _fail_key(email: str) -> str:
    return f'login:fail:{email}'


def _ip_key(ip: str) -> str:
    return f'login:fail:ip:{ip}'


def check_login_limit(email: str, ip: str | None) -> None:
    window = settings.LOGIN_WINDOW_SECONDS
    email_failures = cache.get(_fail_key(email), 0)
    if email_failures >= settings.LOGIN_MAX_FAILURES_PER_IDENTIFIER:
        raise ApiError(
            f'Too many failed attempts. Try again in {window // 60} minute(s).',
            'rate_limited',
            429,
        )
    if ip:
        ip_failures = cache.get(_ip_key(ip), 0)
        if ip_failures >= settings.LOGIN_MAX_FAILURES_PER_IP:
            raise ApiError(
                f'Too many failed attempts. Try again in {window // 60} minute(s).',
                'rate_limited',
                429,
            )


def record_failure(email: str, ip: str | None) -> None:
    window = settings.LOGIN_WINDOW_SECONDS
    key = _fail_key(email)
    cache.set(key, cache.get(key, 0) + 1, window)
    if ip:
        key = _ip_key(ip)
        cache.set(key, cache.get(key, 0) + 1, window)


def record_success(email: str) -> None:
    cache.delete(_fail_key(email))


def client_ip(request) -> str | None:
    forwarded = request.META.get('HTTP_X_FORWARDED_FOR')
    if forwarded:
        return forwarded.split(',')[0].strip()
    return request.META.get('REMOTE_ADDR')


def issue_token(user: User) -> str:
    # One live token per user keeps "sign out everywhere" simple and honest.
    Token.objects.filter(user=user).delete()
    return Token.objects.create(user=user).key


def register(data: dict) -> tuple[User, str]:
    email = normalise_email(data.get('email') or '')
    password = data.get('password') or ''
    name = (data.get('name') or '').strip()
    role = data.get('role') or 'household'
    wallet_address = data.get('walletAddress')

    if not EMAIL_RE.match(email) or len(email) > 320:
        raise ApiError.bad_request('Enter a valid email address.')
    if role not in SELF_SERVICE_ROLES:
        raise ApiError.forbidden(
            'That account type cannot be self-registered. Collector and recycler accounts are '
            'provisioned by EcoSort.'
        )
    check_password_policy(password)
    if not (1 <= len(name) <= 120):
        raise ApiError.bad_request('Name must be between 1 and 120 characters.')

    if wallet_address:
        wallet_address = normalise_address(wallet_address)

    if User.objects.filter(email=email).exists():
        # Deliberately the same message a wrong password produces -- otherwise
        # the registration form becomes an account-enumeration oracle.
        raise ApiError.bad_request('Email or password is incorrect.')

    user = User.objects.create_user(
        email=email,
        password=password,
        name=name,
        role=role,
        wallet_address=wallet_address,
    )
    return user, issue_token(user)


def login(data: dict, ip: str | None) -> tuple[User, str]:
    email = normalise_email(data.get('email') or '')
    password = data.get('password') or ''
    check_login_limit(email, ip)

    user = authenticate(username=email, password=password)
    if user is None:
        record_failure(email, ip)
        raise ApiError.bad_request('Email or password is incorrect.')

    record_success(email)
    return user, issue_token(user)


def change_password(user: User, current_password: str, new_password: str) -> int:
    # Re-authenticate before changing a password, so a stolen token cannot lock
    # the real owner out.
    if not user.check_password(current_password):
        raise ApiError.bad_request('Email or password is incorrect.')
    check_password_policy(new_password)
    user.set_password(new_password)
    user.save(update_fields=['password'])
    # Every existing session is now suspect.
    return Token.objects.filter(user=user).delete()[0]


ADDRESS_RE = re.compile(r'^0x[0-9a-fA-F]{40}$')


def normalise_address(address: str) -> str:
    trimmed = (address or '').strip()
    if not ADDRESS_RE.match(trimmed):
        raise ApiError.bad_request('That is not a valid wallet address.')
    return trimmed.lower()
