"""
Wallet / chain-read service.

Read-only with respect to balances. The balance is always derived from rewards
that minted with a transaction hash. ``onChain`` is kept separate from the app
balance on purpose: if the chain is unreachable the app still shows the correct
local balance and says the chain figure is unavailable, rather than showing
zero and implying the user lost their tokens.
"""

from django.db import connection

from api.models import Reward, User
from api.serializers import amount_str, iso
from api.services import classifier, mpesa
from api.services.minter import get_minter
from api.services.scans import aggregate_user_rewards


def health() -> dict:
    chain = get_minter().health_check()
    return {
        'store': connection.vendor,
        'classifier': {
            'name': classifier.NAME,
            'authoritative': classifier.IS_AUTHORITATIVE,
        },
        'chain': {
            'ok': chain['ok'],
            'detail': chain['detail'],
            'simulated': get_minter().is_simulated,
            'network': get_minter().network,
        },
        'mpesa': mpesa.payout_health(),
    }


def summary(user: User) -> dict:
    minter = get_minter()
    balance = aggregate_user_rewards(user)

    all_rewards = list(
        Reward.objects.filter(user=user).select_related('scan').order_by('-created_at')[:50]
    )
    by_scan = {r.scan_id: r.scan.material for r in all_rewards if r.scan_id}

    transactions = [
        {
            'rewardId': r.id,
            'scanId': r.scan_id,
            'material': by_scan.get(r.scan_id, 'residual'),
            'amount': amount_str(r.amount),
            'tokenTxHash': r.token_tx_hash,
            'chainId': r.chain_id,
            'settledAt': iso(r.settled_at),
            # No explorer link while the chain is simulated. A URL that 404s is
            # worse than no URL, and a plausible one implies a real settlement.
            'explorerUrl': None if minter.is_simulated else _explorer_url(r.chain_id, r.token_tx_hash),
            'isDemo': r.is_demo,
        }
        for r in all_rewards
        if r.status == 'minted' and r.token_tx_hash
    ]

    pending = [
        {
            'rewardId': r.id,
            'scanId': r.scan_id,
            'material': by_scan.get(r.scan_id, 'residual'),
            'amount': amount_str(r.amount),
            'expiresAt': iso(r.expires_at),
            'verificationCode': r.scan.verification_code,
            'isDemo': r.is_demo,
        }
        for r in all_rewards
        if r.status in ('pending', 'verified')
    ]

    if user.wallet_address:
        on_chain = {
            'available': True,
            'balance': minter.balance_of(user.wallet_address),
            'detail': 'Read from the simulated chain',
        }
    else:
        on_chain = {
            'available': False,
            'balance': None,
            'detail': 'No wallet linked yet. Link one to receive tokens.',
        }

    return {
        'userId': user.id,
        'walletAddress': user.wallet_address,
        'walletVerified': user.wallet_verified,
        'balance': balance,
        'transactions': transactions,
        'pending': pending,
        'chain': {
            'network': minter.network,
            'chainId': minter.chain_id,
            'provider': minter.name,
            'simulated': minter.is_simulated,
        },
        'onChain': on_chain,
        'mpesa': mpesa.wallet_block(user),
    }


def _explorer_url(chain_id, tx_hash) -> str | None:
    if not tx_hash:
        return None
    if chain_id == 80002:
        return f'https://amoy.polygonscan.com/tx/{tx_hash}'
    if chain_id == 137:
        return f'https://polygonscan.com/tx/{tx_hash}'
    return None
