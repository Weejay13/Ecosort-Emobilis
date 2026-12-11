"""
Deterministic local minter. Default provider -- no chain, no keys, no network.

It produces a well-formed 32-byte hex transaction hash derived from the
idempotency key. Two properties matter:

1. IDEMPOTENT. The same idempotency key always yields the same hash, so a
   retried mint looks identical to the first and cannot be mistaken for a
   second settlement.
2. HONEST. ``is_simulated`` is True, and every receipt says so. The UI labels
   these as not being on a real chain.

This is a development and test double. It is not a ledger.
"""

import hashlib

from django.conf import settings


class StubMinter:
    name = 'stub'
    network = 'local-simulated'
    is_simulated = True

    def __init__(self, chain_id: int | None = None):
        self.chain_id = chain_id if chain_id is not None else settings.CHAIN_ID

    def mint(self, reward, amount: str) -> dict:
        # Same derivation as the original: sha256("tx:" + idempotencyKey).
        key = f'ecosort:v1:{reward.id}'
        tx_hash = hashlib.sha256(f'tx:{key}'.encode()).hexdigest()
        block = 1_000_000 + int(hashlib.sha256(f'block:{key}'.encode()).hexdigest()[:6], 16) % 9_000_000
        return {
            'txHash': tx_hash,
            'chainId': self.chain_id,
            'blockNumber': block,
            'logIndex': 0,
            'network': self.network,
            'proofStatus': 'confirmed',
            'simulated': True,
            'provider': self.name,
        }

    def balance_of(self, address: str) -> str:
        """Simulated on-chain balance: the sum of this address's settled rewards."""
        from django.db.models import Sum

        from api.models import Reward

        total = (
            Reward.objects.filter(
                user__wallet_address__iexact=address,
                status='minted',
                token_tx_hash__isnull=False,
            ).aggregate(total=Sum('amount'))['total']
        )
        return f'{total or 0:.2f}'

    def health_check(self) -> dict:
        return {
            'ok': True,
            'detail': 'Stub minter ready. No chain is contacted; receipts are simulated.',
        }


def get_minter() -> StubMinter:
    return StubMinter()
