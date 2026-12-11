"""Wallet proof-of-ownership: a signature must match the address, and a
challenge is single-use."""

from eth_account import Account
from eth_account.messages import encode_defunct
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from django.test import TestCase

from api.models import User


class WalletLinkTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='member@example.com', password='correct-horse-battery', name='Member'
        )
        token, _ = Token.objects.get_or_create(user=self.user)
        self.client = APIClient()
        self.client.credentials(HTTP_AUTHORIZATION=f'Token {token.key}')

    def test_signature_links_wallet_and_challenge_is_single_use(self):
        account = Account.create()
        challenge = self.client.post('/api/v1/wallet/challenge/').data
        signed = account.sign_message(encode_defunct(text=challenge['message']))

        res = self.client.post(
            '/api/v1/wallet/proof/',
            {'address': account.address, 'signature': '0x' + signed.signature.hex(), 'nonce': challenge['nonce']},
            format='json',
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.user.refresh_from_db()
        self.assertEqual(self.user.wallet_address, account.address.lower())
        self.assertTrue(self.user.wallet_verified)

        # The same challenge cannot be redeemed twice.
        replay = self.client.post(
            '/api/v1/wallet/proof/',
            {'address': account.address, 'signature': '0x' + signed.signature.hex(), 'nonce': challenge['nonce']},
            format='json',
        )
        self.assertEqual(replay.status_code, 400)

    def test_signature_from_a_different_key_is_refused(self):
        account = Account.create()
        impostor = Account.create()
        challenge = self.client.post('/api/v1/wallet/challenge/').data
        signed = impostor.sign_message(encode_defunct(text=challenge['message']))

        res = self.client.post(
            '/api/v1/wallet/proof/',
            {'address': account.address, 'signature': '0x' + signed.signature.hex(), 'nonce': challenge['nonce']},
            format='json',
        )
        self.assertEqual(res.status_code, 400)
        self.user.refresh_from_db()
        self.assertFalse(self.user.wallet_verified)
