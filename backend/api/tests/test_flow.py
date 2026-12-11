"""End-to-end tests for the anti-fraud guarantees.

The central claim of EcoSort is that scanning alone cannot produce a token, and
that only an independent collector at a registered site can settle a reward.
These tests exercise that claim through the HTTP API.
"""

import base64
from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from api.models import CollectionPoint, Reward, Scan, User, VerificationEvent
from api.services import ids

IMAGE_B64 = base64.b64encode(b'not-really-a-jpeg-but-bytes' * 8).decode()


def make_user(email, role, **extra):
    return User.objects.create_user(email=email, password='correct-horse-battery', name=email, role=role, **extra)


def make_point(name, operator, accepted=None):
    return CollectionPoint.objects.create(
        id=ids.new_id('cp'),
        name=name,
        address='1 Test Street',
        lat=51.5,
        lng=-0.1,
        qr_identifier=f'ECOSORT-SITE-{name.upper().replace(" ", "-")}',
        accepted_materials=accepted or ['plastic', 'paper', 'glass', 'metal', 'organic', 'ewaste'],
        operator=operator,
    )


def make_scan(user, material='plastic'):
    now = timezone.now()
    scan = Scan.objects.create(
        id=ids.new_id('scan'),
        user=user,
        material=material,
        confidence_score=0.9,
        classifier_provider='test',
        disposal_guidance='test',
        verification_code=ids.new_verification_code(),
        scanned_at=now,
        expires_at=now + timedelta(hours=72),
    )
    reward = Reward.objects.create(
        id=ids.new_id('rw'),
        scan=scan,
        user=user,
        amount='15.00',
        expires_at=scan.expires_at,
    )
    return scan, reward


class AuthzMixin:
    def api(self, user):
        client = APIClient()
        token, _ = Token.objects.get_or_create(user=user)
        client.credentials(HTTP_AUTHORIZATION=f'Token {token.key}')
        return client


class RegistrationTests(TestCase, AuthzMixin):
    def test_public_registration_cannot_create_a_collector(self):
        res = APIClient().post(
            '/api/v1/auth/register/',
            {'email': 'x@example.com', 'password': 'long-enough-password', 'name': 'X', 'role': 'collector'},
            format='json',
        )
        self.assertEqual(res.status_code, 403)
        self.assertFalse(User.objects.filter(email='x@example.com').exists())

    def test_registration_and_login(self):
        client = APIClient()
        res = client.post(
            '/api/v1/auth/register/',
            {'email': 'A@Example.com', 'password': 'long-enough-password', 'name': 'A', 'role': 'household'},
            format='json',
        )
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['user']['role'], 'household')
        self.assertTrue(res.data['token'])

        res = client.post(
            '/api/v1/auth/login/',
            {'email': 'a@example.com', 'password': 'long-enough-password'},
            format='json',
        )
        self.assertEqual(res.status_code, 200, res.data)


class ScanTests(TestCase, AuthzMixin):
    def setUp(self):
        self.member = make_user('member@example.com', 'household')

    def test_scan_opens_a_pending_reward_and_never_mints(self):
        res = self.api(self.member).post(
            '/api/v1/scans/',
            {'imageBase64': IMAGE_B64, 'mimeType': 'image/jpeg', 'hint': 'bottle'},
            format='json',
        )
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['reward']['status'], 'pending')
        self.assertIsNone(res.data['reward']['tokenTxHash'])
        self.assertFalse(res.data['minted'])
        self.assertFalse(res.data['rewardWithheld'])

        balance = self.api(self.member).get('/api/v1/balance/').data['balance']
        self.assertEqual(balance['settled'], '0.00')
        self.assertNotEqual(balance['pending'], '0.00')
        self.assertEqual(balance['counts']['minted'], 0)

    def test_same_photo_cannot_be_scanned_twice(self):
        payload = {
            'imageBase64': IMAGE_B64,
            'mimeType': 'image/jpeg',
            'onDevice': {
                'material': 'plastic',
                'confidence': 0.9,
                'imageHash': 'a' * 64,
                'provider': 'test-model',
            },
        }
        client = self.api(self.member)
        self.assertEqual(client.post('/api/v1/scans/', payload, format='json').status_code, 201)
        res = client.post('/api/v1/scans/', payload, format='json')
        self.assertEqual(res.status_code, 409)

    def test_collector_cannot_scan_for_rewards(self):
        collector = make_user('collector@example.com', 'collector')
        res = self.api(collector).post(
            '/api/v1/scans/',
            {'imageBase64': IMAGE_B64, 'mimeType': 'image/jpeg', 'hint': 'bottle'},
            format='json',
        )
        self.assertEqual(res.status_code, 403)


class VerificationTests(TestCase, AuthzMixin):
    def setUp(self):
        self.collector = make_user('collector@example.com', 'collector')
        self.other_collector = make_user('other@example.com', 'collector')
        self.member = make_user('member@example.com', 'household', wallet_address='0x' + '1' * 40,
                                wallet_verified_at=timezone.now())
        self.point = make_point('Marina Hub', self.collector)
        self.other_point = make_point('East Bank', self.other_collector)
        self.scan, self.reward = make_scan(self.member)

    def verify_payload(self, point=None, **overrides):
        payload = {
            'collectionPointQr': (point or self.point).qr_identifier,
            'verificationCode': self.scan.verification_code,
            'observedMaterial': 'plastic',
            'outcome': 'accepted',
        }
        payload.update(overrides)
        return payload

    def test_site_operator_must_match(self):
        res = self.api(self.other_collector).post(
            '/api/v1/verifications/', self.verify_payload(), format='json'
        )
        self.assertEqual(res.status_code, 403)
        self.reward.refresh_from_db()
        self.assertEqual(self.reward.status, 'pending')

    def test_self_verification_refused(self):
        scan, _ = make_scan(self.collector)
        res = self.api(self.collector).post(
            '/api/v1/verifications/',
            {
                'collectionPointQr': self.point.qr_identifier,
                'verificationCode': scan.verification_code,
                'observedMaterial': 'plastic',
                'outcome': 'accepted',
            },
            format='json',
        )
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data['code'], 'self_verification')

    def test_material_not_accepted(self):
        self.point.accepted_materials = ['paper']
        self.point.save()
        res = self.api(self.collector).post(
            '/api/v1/verifications/', self.verify_payload(observedMaterial='plastic'), format='json'
        )
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data['code'], 'material_not_accepted')

    def test_verification_mints_exactly_once(self):
        client = self.api(self.collector)
        res = client.post('/api/v1/verifications/', self.verify_payload(), format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertTrue(res.data['minted'])
        self.assertEqual(res.data['reward']['status'], 'minted')
        self.assertTrue(res.data['reward']['tokenTxHash'])

        balance = self.api(self.member).get('/api/v1/balance/').data['balance']
        self.assertEqual(balance['settled'], '15.00')
        self.assertEqual(balance['counts']['minted'], 1)

        # Replaying the same code cannot mint twice.
        again = client.post('/api/v1/verifications/', self.verify_payload(), format='json')
        self.assertEqual(again.status_code, 409)
        self.assertEqual(Reward.objects.filter(user=self.member, status='minted').count(), 1)

    def test_rejection_voids_the_reward(self):
        res = self.api(self.collector).post(
            '/api/v1/verifications/',
            self.verify_payload(outcome='rejected', rejectionReason='contaminated'),
            format='json',
        )
        self.assertEqual(res.status_code, 201, res.data)
        self.assertFalse(res.data['minted'])
        self.reward.refresh_from_db()
        self.assertEqual(self.reward.status, 'void')
        balance = self.api(self.member).get('/api/v1/balance/').data['balance']
        self.assertEqual(balance['settled'], '0.00')

    def test_rejection_requires_a_reason(self):
        res = self.api(self.collector).post(
            '/api/v1/verifications/',
            self.verify_payload(outcome='rejected', rejectionReason=''),
            format='json',
        )
        self.assertEqual(res.status_code, 400)

    def test_expired_scan_cannot_be_verified(self):
        self.scan.expires_at = timezone.now() - timedelta(minutes=1)
        self.scan.save()
        res = self.api(self.collector).post('/api/v1/verifications/', self.verify_payload(), format='json')
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.data['code'], 'scan_expired')
        self.reward.refresh_from_db()
        self.assertEqual(self.reward.status, 'expired')

    def test_preview_is_read_only(self):
        res = self.api(self.collector).get(
            f'/api/v1/verifications/preview/?code={self.scan.verification_code}'
        )
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['canVerify'])
        self.reward.refresh_from_db()
        self.assertEqual(self.reward.status, 'pending')
        self.assertFalse(VerificationEvent.objects.exists())


class DatabaseGuardTests(TestCase):
    def test_minted_reward_requires_a_transaction_hash(self):
        from django.db import IntegrityError, transaction

        member = make_user('member@example.com', 'household')
        _, reward = make_scan(member)
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Reward.objects.filter(id=reward.id).update(status='minted')

    def test_two_accepted_verifications_for_one_scan_are_impossible(self):
        from django.db import IntegrityError, transaction

        collector = make_user('collector@example.com', 'collector')
        member = make_user('member@example.com', 'household')
        point = make_point('Point', collector)
        scan, _ = make_scan(member)
        VerificationEvent.objects.create(
            id=ids.new_id('ve'),
            scan=scan,
            collection_point=point,
            collector=collector,
            outcome='accepted',
        )
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                VerificationEvent.objects.create(
                    id=ids.new_id('ve'),
                    scan=scan,
                    collection_point=point,
                    collector=collector,
                    outcome='accepted',
                )
