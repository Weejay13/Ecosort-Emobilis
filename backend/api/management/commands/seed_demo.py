"""
Demo seed data.

Every row is marked ``is_demo`` and the API surfaces that, so a developer can
see a populated dashboard while being unable to mistake it for real collected
throughput. History is generated through the same state machine a live user
would go through, so the numbers are internally consistent -- they are simply
not real-world outcomes.

Idempotent: if the demo household account already exists, nothing is written.
"""

from datetime import timedelta
from decimal import Decimal

from django.core.management.base import BaseCommand
from django.utils import timezone

from api.models import CollectionPoint, Reward, Scan, User, VerificationEvent
from api.services import ids, schedule

DEMO_PASSWORD = 'ecosort-demo-password'

SITES = [
    {
        'id': 'cp-north-marina',
        'name': 'Marina Green Recycling Hub',
        'address': 'Pier 4, Harbour Approach',
        'lat': 51.5055,
        'lng': -0.0913,
        'accepts': ['plastic', 'paper', 'glass', 'metal', 'organic'],
    },
    {
        'id': 'cp-east-market',
        'name': 'East Market Bring Bank',
        'address': '118 Market Street',
        'lat': 51.5185,
        'lng': -0.0762,
        'accepts': ['paper', 'glass', 'metal', 'plastic'],
    },
    {
        'id': 'cp-south-ward',
        'name': 'South Ward Community Depot',
        'address': '42 Alma Road, Depot 2',
        'lat': 51.4932,
        'lng': -0.0563,
        'accepts': ['plastic', 'paper', 'organic', 'ewaste'],
    },
]

# Checksummed display addresses. No private keys are held for these accounts:
# the local minter is a database double, so they are never used to sign anything.
DEMO_WALLET = {
    'household': '0xEfaBe6ceaAC902c03ebe941b6e385ef3d087a240',
    'business': '0x70e0004C168f790d1Cb13C513A88509dfd564BcB',
    'collector': '0x3031952f55785A66dA92D471cB2516B4ce05fddf',
    'recycler': '0x49A70C16Feb218C3FA998009154a0FB8A141c0DD',
}

HOUSEHOLD_HISTORY = [
    (1, 'plastic', 45),
    (2, 'paper', 320),
    (3, 'metal', 28),
    (5, 'glass', 210),
    (6, 'organic', 640),
    (8, 'plastic', 38),
    (9, 'paper', 180),
    (12, 'ewaste', 150),
    (14, 'glass', 95),
    (17, 'metal', 55),
]

PENDING_SPECS = [('plastic', 3), ('paper', 20)]

RECYCLER_HISTORY = [
    (1, 'plastic', 1240),
    (2, 'paper', 3100),
    (3, 'glass', 2260),
    (5, 'metal', 890),
    (6, 'plastic', 1750),
    (8, 'paper', 2640),
    (11, 'organic', 4300),
    (13, 'ewaste', 320),
]


class Command(BaseCommand):
    help = 'Seed demo data (all rows flagged is_demo).'

    def handle(self, *args, **options):
        if User.objects.filter(email='household@demo.ecosort.local').exists():
            self.stdout.write(self.style.WARNING('Demo data already present; nothing written.'))
            return

        now = timezone.now()
        sites = {}
        for spec in SITES:
            point, _ = CollectionPoint.objects.get_or_create(
                id=spec['id'],
                defaults={
                    'name': spec['name'],
                    'address': spec['address'],
                    'lat': spec['lat'],
                    'lng': spec['lng'],
                    'qr_identifier': f"ECOSORT-SITE-{spec['id'].upper()}",
                    'accepted_materials': spec['accepts'],
                    'active': True,
                    'is_demo': True,
                },
            )
            sites[spec['id']] = point

        def make_user(email, name, role, wallet, point=None):
            user = User.objects.create_user(
                email=email,
                password=DEMO_PASSWORD,
                name=name,
                role=role,
                wallet_address=wallet,
                wallet_verified_at=now,
                collection_point=point,
                is_demo=True,
            )
            return user

        collector = make_user(
            'collector@demo.ecosort.local', 'Alex Mensah', 'collector',
            DEMO_WALLET['collector'], sites['cp-north-marina'],
        )
        recycler = make_user(
            'recycler@demo.ecosort.local', 'Priya Raman', 'recycler',
            DEMO_WALLET['recycler'], sites['cp-east-market'],
        )
        household = make_user(
            'household@demo.ecosort.local', 'Sam Okafor', 'household', DEMO_WALLET['household'],
        )
        business = make_user(
            'business@demo.ecosort.local', 'Delgado Cafe', 'business', DEMO_WALLET['business'],
        )

        site_operator = {}
        for i, (site_id, point) in enumerate(sites.items()):
            operator = collector if i == 0 else recycler
            point.operator = operator
            point.save(update_fields=['operator'])
            site_operator[site_id] = operator

        def make_settled_scan(user, site, material, weight, at, code):
            scan = Scan.objects.create(
                id=ids.new_id('scan'),
                user=user,
                material=material,
                material_label=None,
                confidence_score=0.82,
                classifier_provider='seed',
                disposal_guidance='Seeded demo record.',
                verification_code=code,
                scanned_at=at,
                scan_location={'lat': site.lat, 'lng': site.lng},
                expires_at=at + timedelta(days=30),
                is_demo=True,
            )
            reward = Reward.objects.create(
                id=ids.new_id('rw'),
                scan=scan,
                user=user,
                amount=Decimal(f'{schedule.quote_reward(material, weight):.2f}'),
                expires_at=scan.expires_at,
                is_demo=True,
            )
            # Walk the real state machine, not a shortcut.
            Scan.objects.filter(id=scan.id, status='pending').update(status='verified', verified_at=at)
            Reward.objects.filter(id=reward.id, status='pending').update(status='verified')
            VerificationEvent.objects.create(
                id=ids.new_id('ve'),
                scan=scan,
                collection_point=site,
                collector=site_operator[site.id],
                weight_grams=weight,
                observed_material=None,
                material_mismatch=False,
                outcome='accepted',
                created_at=at,
                is_demo=True,
            )
            # Clearly not a real transaction hash. Fabricating a 32-byte value
            # that looks like a block hash would be worse than an obvious
            # placeholder.
            Reward.objects.filter(id=reward.id, status='verified').update(
                status='minted',
                token_tx_hash=f'demo-{scan.id}',
                chain_id=80002,
                proof_status='confirmed',
                idempotency_key=f'seed:{reward.id}',
                settled_at=at,
            )
            return scan

        site_list = list(sites.values())
        for i, (days_ago, material, weight) in enumerate(HOUSEHOLD_HISTORY):
            at = now - timedelta(days=days_ago)
            site = site_list[i % len(site_list)]
            make_settled_scan(
                household, site, material, weight, at,
                f'DEMO{i:04d}'.ljust(12, 'X')[:12],
            )

        for i, (material, hours_ago) in enumerate(PENDING_SPECS):
            at = now - timedelta(hours=hours_ago)
            scan = Scan.objects.create(
                id=ids.new_id('scan'),
                user=household,
                material=material,
                material_label=None,
                confidence_score=0.79,
                classifier_provider='seed',
                disposal_guidance='Seeded demo record awaiting verification.',
                verification_code=f'DEMOPEN{i:03d}'.ljust(12, 'X')[:12],
                scanned_at=at,
                scan_location={'lat': site_list[0].lat, 'lng': site_list[0].lng},
                expires_at=now + timedelta(hours=48 - hours_ago),
                is_demo=True,
            )
            Reward.objects.create(
                id=ids.new_id('rw'),
                scan=scan,
                user=household,
                amount=Decimal(f'{schedule.quote_reward(material, None):.2f}'),
                expires_at=scan.expires_at,
                is_demo=True,
            )

        for i, (days_ago, material, weight) in enumerate(RECYCLER_HISTORY):
            at = now - timedelta(days=days_ago)
            site = site_list[i % len(site_list)]
            user = business if i % 2 == 0 else household
            make_settled_scan(
                user, site, material, weight, at,
                f'DEMOBIZ{i:04d}'.ljust(12, 'X')[:12],
            )

        self.stdout.write(
            self.style.SUCCESS(
                f'Seeded {len(SITES)} collection points, 4 demo users, '
                f'{len(HOUSEHOLD_HISTORY) + len(RECYCLER_HISTORY)} settled items, '
                f'{len(PENDING_SPECS)} pending items.'
            )
        )
        self.stdout.write(
            f'Demo accounts use the password "{DEMO_PASSWORD}": '
            'household@demo.ecosort.local, business@demo.ecosort.local, '
            'collector@demo.ecosort.local, recycler@demo.ecosort.local'
        )
