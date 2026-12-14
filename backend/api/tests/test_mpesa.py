"""M-Pesa B2C cash-out tests.

The invitation to abuse this feature is obvious: rewards are money, so a payout
must reserve tokens the moment it is created, a failure must release them, and a
callback must never pay the same reward twice.
"""

from datetime import timedelta
from decimal import Decimal

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from api.models import MpesaPayout, Reward, Scan, User
from api.services import ids


def make_user(email, role='household', **extra):
    return User.objects.create_user(
        email=email, password='correct-horse-battery', name=email, role=role, **extra
    )


def make_minted_reward(user, amount='100.00'):
    now = timezone.now()
    scan = Scan.objects.create(
        id=ids.new_id('scan'),
        user=user,
        material='plastic',
        confidence_score=0.9,
        status='verified',
        classifier_provider='test',
        disposal_guidance='test',
        verification_code=ids.new_verification_code(),
        scanned_at=now,
        verified_at=now,
        expires_at=now + timedelta(hours=72),
    )
    return Reward.objects.create(
        id=ids.new_id('rw'),
        scan=scan,
        user=user,
        amount=Decimal(amount),
        status='minted',
        token_tx_hash=f'demo-{scan.id}',
        chain_id=80002,
        proof_status='confirmed',
        settled_at=now,
        expires_at=now + timedelta(hours=72),
    )


def make_payout(user, token_amount='25.00', status='pending', originator='ord-test-1'):
    return MpesaPayout.objects.create(
        id=ids.mpesa_payout_id(),
        user=user,
        phone='254712345678',
        token_amount=Decimal(token_amount),
        amount_kes=Decimal(token_amount),
        status=status,
        mode='daraja',
        environment='sandbox',
        originator_conversation_id=originator,
        is_demo=True,
    )


class AuthzMixin:
    def api(self, user):
        client = APIClient()
        token, _ = Token.objects.get_or_create(user=user)
        client.credentials(HTTP_AUTHORIZATION=f'Token {token.key}')
        return client


MPESA_SIMULATE = dict(
    MPESA_MODE='simulate',
    MPESA_ENV='sandbox',
    MPESA_CONSUMER_KEY='',
    MPESA_CONSUMER_SECRET='',
    MPESA_B2C_SHORTCODE='',
    MPESA_INITIATOR_NAME='',
    MPESA_SECURITY_CREDENTIAL='',
    MPESA_CALLBACK_BASE_URL='',
    MPESA_KES_PER_EST='1.00',
    MPESA_MIN_KES='10.00',
    MPESA_MAX_KES='150000.00',
)


@override_settings(**MPESA_SIMULATE)
class MpesaCashoutTests(TestCase, AuthzMixin):
    def setUp(self):
        self.member = make_user('member@example.com')
        make_minted_reward(self.member, '100.00')

    def cashout(self, phone='0712 345 678', amount='40', **extra):
        payload = {'phone': phone, 'amountKes': amount}
        payload.update(extra)
        return self.api(self.member).post('/api/v1/mpesa/cashout/', payload, format='json')

    def test_simulated_cashout_completes_and_reduces_available_balance(self):
        res = self.cashout()
        self.assertEqual(res.status_code, 201, res.data)
        payout = res.data['payout']
        self.assertEqual(payout['status'], 'success')
        self.assertEqual(payout['mode'], 'simulate')
        self.assertTrue(payout['simulated'])
        self.assertTrue(payout['receipt'].startswith('SIM'))
        self.assertEqual(payout['phone'], '254712345678')
        self.assertTrue(payout['isDemo'])

        balance = self.api(self.member).get('/api/v1/balance/').data['balance']
        self.assertEqual(balance['settled'], '100.00')
        self.assertEqual(balance['paidOut'], '40.00')
        self.assertEqual(balance['available'], '60.00')

        wallet = self.api(self.member).get('/api/v1/wallet/').data
        self.assertEqual(wallet['balance']['available'], '60.00')
        self.assertEqual(wallet['mpesa']['mode'], 'simulate')
        self.assertTrue(wallet['mpesa']['simulated'])
        self.assertEqual(len(wallet['mpesa']['payouts']), 1)

        self.member.refresh_from_db()
        self.assertEqual(self.member.phone_number, '254712345678')

    def test_cashout_above_available_balance_is_refused(self):
        res = self.cashout(amount='200')
        self.assertEqual(res.status_code, 400, res.data)
        self.assertIn('Not enough confirmed tokens', res.data['error'])
        self.assertEqual(MpesaPayout.objects.count(), 0)

    def test_whole_shilling_minimum_and_phone_are_validated(self):
        self.assertEqual(self.cashout(amount='5').status_code, 400)
        self.assertEqual(self.cashout(amount='12.50').status_code, 400)
        self.assertEqual(self.cashout(amount='NaN').status_code, 400)
        self.assertEqual(self.cashout(amount='Infinity').status_code, 400)
        self.assertEqual(self.cashout(phone='12345').status_code, 400)
        self.assertEqual(MpesaPayout.objects.count(), 0)

    def test_collector_cannot_cash_out(self):
        collector = make_user('collector@example.com', role='collector')
        make_minted_reward(collector, '100.00')
        res = self.api(collector).post(
            '/api/v1/mpesa/cashout/',
            {'phone': '0712345678', 'amountKes': '10'},
            format='json',
        )
        self.assertEqual(res.status_code, 403)

    def test_idempotency_key_returns_the_same_payout(self):
        first = self.cashout(idempotencyKey='cashout-123')
        second = self.cashout(idempotencyKey='cashout-123')
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(first.data['payout']['id'], second.data['payout']['id'])
        self.assertEqual(MpesaPayout.objects.count(), 1)
        balance = self.api(self.member).get('/api/v1/balance/').data['balance']
        self.assertEqual(balance['available'], '60.00')

    def test_history_contains_only_the_callers_payouts(self):
        other = make_user('other@example.com')
        make_minted_reward(other, '100.00')
        make_payout(other, originator='ord-other')
        self.cashout()
        res = self.api(self.member).get('/api/v1/mpesa/payouts/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data['payouts']), 1)
        self.assertNotEqual(res.data['payouts'][0]['id'], MpesaPayout.objects.get(user=other).id)

    def test_idempotency_keys_are_scoped_per_user(self):
        other = make_user('other@example.com')
        make_minted_reward(other, '100.00')
        mine = self.cashout(idempotencyKey='shared-key')
        theirs = self.api(other).post(
            '/api/v1/mpesa/cashout/',
            {'phone': '0712345678', 'amountKes': '10', 'idempotencyKey': 'shared-key'},
            format='json',
        )
        self.assertEqual(mine.status_code, 201)
        self.assertEqual(theirs.status_code, 201)
        self.assertNotEqual(mine.data['payout']['id'], theirs.data['payout']['id'])


@override_settings(**MPESA_SIMULATE)
class MpesaCallbackTests(TestCase, AuthzMixin):
    def setUp(self):
        self.member = make_user('member@example.com')
        make_minted_reward(self.member, '100.00')
        self.payout = make_payout(self.member, '25.00')
        self.callback = APIClient()

    def balance(self):
        return self.api(self.member).get('/api/v1/balance/').data['balance']

    def result_payload(self, code=0, receipt='QK123ABC'):
        return {
            'Result': {
                'ResultType': 0,
                'ResultCode': code,
                'ResultDesc': 'The service request is processed successfully.'
                if code == 0
                else 'The initiator information is invalid.',
                'OriginatorConversationID': self.payout.originator_conversation_id,
                'ConversationID': 'AG_20260101_000000000000000000',
                'TransactionID': receipt,
                'ResultParameters': {
                    'ResultParameter': [
                        {'Key': 'TransactionReceipt', 'Value': receipt},
                        {'Key': 'TransactionAmount', 'Value': 25},
                    ]
                },
            }
        }

    def test_success_callback_settles_once(self):
        self.assertEqual(self.balance()['available'], '75.00')
        first = self.callback.post('/api/v1/mpesa/result/', self.result_payload(), format='json')
        self.assertEqual(first.status_code, 200)
        self.payout.refresh_from_db()
        self.assertEqual(self.payout.status, 'success')
        self.assertEqual(self.payout.receipt, 'QK123ABC')
        self.assertEqual(self.payout.result_code, 0)
        self.assertEqual(self.balance()['available'], '75.00')

        # A replay must not change the receipt or move money again.
        self.callback.post('/api/v1/mpesa/result/', self.result_payload(receipt='OTHER'), format='json')
        self.payout.refresh_from_db()
        self.assertEqual(self.payout.status, 'success')
        self.assertEqual(self.payout.receipt, 'QK123ABC')

    def test_failure_callback_releases_reserved_tokens(self):
        self.callback.post('/api/v1/mpesa/result/', self.result_payload(code=2001), format='json')
        self.payout.refresh_from_db()
        self.assertEqual(self.payout.status, 'failed')
        self.assertEqual(self.payout.result_code, 2001)
        self.assertEqual(self.balance()['available'], '100.00')

    def test_queue_timeout_keeps_the_payout_reserved(self):
        res = self.callback.post('/api/v1/mpesa/timeout/', self.result_payload(), format='json')
        self.assertEqual(res.status_code, 200)
        self.payout.refresh_from_db()
        self.assertEqual(self.payout.status, 'pending')
        self.assertEqual(self.balance()['available'], '75.00')
        self.assertIn('queue timeout', self.payout.result_desc.lower())

    def test_unidentifiable_queue_timeout_changes_nothing(self):
        payload = {'Result': {'ResultCode': 0, 'ResultDesc': 'Queued'}}
        res = self.callback.post('/api/v1/mpesa/timeout/', payload, format='json')
        self.assertEqual(res.status_code, 200)
        self.payout.refresh_from_db()
        self.assertEqual(self.payout.status, 'pending')
        self.assertIsNone(self.payout.result_desc)

    def test_late_success_overrides_a_transport_failure(self):
        self.payout.status = 'failed'
        self.payout.failure_reason = 'No acknowledgement from Daraja'
        self.payout.save(update_fields=['status', 'failure_reason'])
        self.callback.post('/api/v1/mpesa/result/', self.result_payload(), format='json')
        self.payout.refresh_from_db()
        self.assertEqual(self.payout.status, 'success')
        self.assertEqual(self.payout.receipt, 'QK123ABC')

    def test_callback_matches_by_conversation_id_when_originator_is_missing(self):
        payload = self.result_payload()
        del payload['Result']['OriginatorConversationID']
        payload['Result']['ConversationID'] = 'AG_20261214_010010030glgq9f11qpp'
        self.payout.conversation_id = 'AG_20261214_010010030glgq9f11qpp'
        self.payout.save(update_fields=['conversation_id'])
        self.callback.post('/api/v1/mpesa/result/', payload, format='json')
        self.payout.refresh_from_db()
        self.assertEqual(self.payout.status, 'success')
        self.assertEqual(self.payout.receipt, 'QK123ABC')

    def test_callback_for_an_unknown_payout_changes_nothing(self):
        payload = self.result_payload()
        payload['Result']['OriginatorConversationID'] = 'not-a-real-originator'
        payload['Result']['ConversationID'] = 'AG_not_a_real_conversation'
        res = self.callback.post('/api/v1/mpesa/result/', payload, format='json')
        self.assertEqual(res.status_code, 200)
        self.payout.refresh_from_db()
        self.assertEqual(self.payout.status, 'pending')
        self.assertEqual(self.balance()['available'], '75.00')


@override_settings(
    **{**MPESA_SIMULATE, 'MPESA_MODE': 'daraja', 'MPESA_SECURITY_CREDENTIAL': ''}
)
class MpesaConfigurationTests(TestCase, AuthzMixin):
    def test_daraja_mode_without_credentials_fails_loudly(self):
        member = make_user('member@example.com')
        make_minted_reward(member, '100.00')
        res = self.api(member).post(
            '/api/v1/mpesa/cashout/',
            {'phone': '0712345678', 'amountKes': '10'},
            format='json',
        )
        self.assertEqual(res.status_code, 503)
        self.assertEqual(res.data['code'], 'mpesa_not_configured')
        self.assertEqual(MpesaPayout.objects.count(), 0)

    def test_forced_daraja_stays_visible_and_disables_the_ui(self):
        member = make_user('member@example.com')
        wallet = self.api(member).get('/api/v1/wallet/').data
        self.assertEqual(wallet['mpesa']['mode'], 'daraja')
        self.assertFalse(wallet['mpesa']['simulated'])
        self.assertFalse(wallet['mpesa']['configured'])
        self.assertIn('incomplete', wallet['mpesa']['detail'])
