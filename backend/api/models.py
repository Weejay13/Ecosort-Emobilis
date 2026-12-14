"""
EcoSort domain models.

The anti-fraud rule is represented in the schema as well as in the services:

* a scan opens a reward that is ``pending`` with no transaction hash
* a reward can only reach ``minted`` with a transaction hash and a settlement
  time (database check constraint)
* an accepted verification is unique per scan (partial unique index)
* a rejection must carry a reason (check constraint)

State transitions themselves are compare-and-swap updates in
``api.services.verification``, so a concurrent double-confirm cannot
double-settle.
"""

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models
from django.db.models import Q
from django.utils import timezone

from .services import ids

# ---------------------------------------------------------------------------
# Domain vocabulary
# ---------------------------------------------------------------------------

MATERIALS = ['plastic', 'paper', 'glass', 'metal', 'organic', 'ewaste', 'residual']
MATERIAL_CHOICES = [(m, m) for m in MATERIALS]

REWARDABLE_MATERIALS = ['plastic', 'paper', 'glass', 'metal', 'organic', 'ewaste']

ROLE_CHOICES = [
    ('household', 'household'),
    ('business', 'business'),
    ('collector', 'collector'),
    ('recycler', 'recycler'),
]
VERIFIER_ROLES = ['collector', 'recycler']

SCAN_STATUS_CHOICES = [
    ('pending', 'pending'),
    ('verified', 'verified'),
    ('expired', 'expired'),
    ('rejected', 'rejected'),
]

REWARD_STATUS_CHOICES = [
    ('pending', 'pending'),
    ('verified', 'verified'),
    ('minted', 'minted'),
    ('failed', 'failed'),
    ('expired', 'expired'),
    ('void', 'void'),
    ('revoked', 'revoked'),
]

PROOF_STATUS_CHOICES = [
    ('absent', 'absent'),
    ('submitted', 'submitted'),
    ('confirmed', 'confirmed'),
    ('failed', 'failed'),
    ('reorged', 'reorged'),
]

MPESA_PAYOUT_STATUS_CHOICES = [
    ('initiated', 'initiated'),
    ('pending', 'pending'),
    ('success', 'success'),
    ('failed', 'failed'),
]

MPESA_MODE_CHOICES = [('simulate', 'simulate'), ('daraja', 'daraja')]

OUTCOME_CHOICES = [('accepted', 'accepted'), ('rejected', 'rejected')]

# The ONLY legal reward transitions. ``pending -> minted`` is absent on purpose:
# there is no path by which scanning alone can settle a reward.
REWARD_TRANSITIONS = {
    'pending': {'verified', 'expired', 'void'},
    'verified': {'minted', 'failed'},
    'minted': {'revoked'},
    'failed': set(),
    'expired': set(),
    'void': set(),
    'revoked': set(),
}


# ---------------------------------------------------------------------------
# Users
# ---------------------------------------------------------------------------


class UserManager(BaseUserManager):
    use_in_migrations = True

    def create_user(self, email, password=None, **extra_fields):
        if not email:
            raise ValueError('An email address is required')
        email = self.normalize_email(email).lower()
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        extra_fields.setdefault('role', 'recycler')
        if extra_fields.get('is_staff') is not True:
            raise ValueError('Superuser must have is_staff=True.')
        if extra_fields.get('is_superuser') is not True:
            raise ValueError('Superuser must have is_superuser=True.')
        return self.create_user(email, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    id = models.CharField(primary_key=True, max_length=40, default=ids.user_id, editable=False)
    email = models.EmailField(unique=True)
    name = models.CharField(max_length=120)
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='household')

    # EVM address tokens are minted to. ``wallet_verified_at`` is set only after
    # the user signs a server-issued challenge proving they control it.
    wallet_address = models.CharField(max_length=64, null=True, blank=True)
    wallet_verified_at = models.DateTimeField(null=True, blank=True)

    # Optional, stored in E.164 form (2547XXXXXXXX) after the first M-Pesa
    # cash-out. Kept out of registration on purpose.
    phone_number = models.CharField(max_length=20, null=True, blank=True)

    # Present for collector/recycler users: the site they operate.
    collection_point = models.ForeignKey(
        'CollectionPoint',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='staff',
    )

    is_demo = models.BooleanField(default=False)
    is_staff = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    date_joined = models.DateTimeField(default=timezone.now)

    objects = UserManager()

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['name']

    class Meta:
        ordering = ['-date_joined']

    def __str__(self) -> str:
        return f'{self.name} <{self.email}>'

    @property
    def wallet_verified(self) -> bool:
        return self.wallet_verified_at is not None

    @property
    def can_verify(self) -> bool:
        return self.role in VERIFIER_ROLES


# ---------------------------------------------------------------------------
# Collection points
# ---------------------------------------------------------------------------


class CollectionPoint(models.Model):
    id = models.CharField(primary_key=True, max_length=40, default=ids.collection_point_id, editable=False)
    name = models.CharField(max_length=160)
    address = models.CharField(max_length=240)
    lat = models.FloatField()
    lng = models.FloatField()
    # Identifier encoded in the physical QR sign at the site.
    qr_identifier = models.CharField(max_length=120, unique=True)
    accepted_materials = models.JSONField(default=list)
    operator = models.ForeignKey(
        User,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='operated_points',
    )
    active = models.BooleanField(default=True)
    is_demo = models.BooleanField(default=False)

    class Meta:
        ordering = ['name']

    def __str__(self) -> str:
        return self.name


# ---------------------------------------------------------------------------
# Scans, rewards, verification events
# ---------------------------------------------------------------------------


class Scan(models.Model):
    id = models.CharField(primary_key=True, max_length=40, default=ids.scan_id, editable=False)
    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name='scans')
    material = models.CharField(max_length=16, choices=MATERIAL_CHOICES)
    claimed_material = models.CharField(max_length=16, choices=MATERIAL_CHOICES, null=True, blank=True)
    image_hash = models.CharField(max_length=64, null=True, blank=True, db_index=True)
    classifier_probabilities = models.JSONField(null=True, blank=True)
    material_label = models.CharField(max_length=120, null=True, blank=True)
    confidence_score = models.FloatField()
    status = models.CharField(max_length=12, choices=SCAN_STATUS_CHOICES, default='pending')
    classifier_provider = models.CharField(max_length=80)
    disposal_guidance = models.TextField()
    image_url = models.CharField(max_length=500, null=True, blank=True)
    verification_code = models.CharField(max_length=32, unique=True)
    scanned_at = models.DateTimeField(default=timezone.now)
    scan_location = models.JSONField(null=True, blank=True)
    expires_at = models.DateTimeField()
    verified_at = models.DateTimeField(null=True, blank=True)
    is_demo = models.BooleanField(default=False)

    class Meta:
        ordering = ['-scanned_at']
        indexes = [models.Index(fields=['user', '-scanned_at'])]

    def __str__(self) -> str:
        return f'{self.material} scan by {self.user_id}'


class Reward(models.Model):
    id = models.CharField(primary_key=True, max_length=40, default=ids.reward_id, editable=False)
    scan = models.OneToOneField(Scan, on_delete=models.PROTECT, related_name='reward')
    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name='rewards')
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    status = models.CharField(max_length=12, choices=REWARD_STATUS_CHOICES, default='pending')
    token_tx_hash = models.CharField(max_length=128, null=True, blank=True)
    chain_id = models.IntegerField(null=True, blank=True)
    proof_status = models.CharField(max_length=12, choices=PROOF_STATUS_CHOICES, default='absent')
    idempotency_key = models.CharField(max_length=160, null=True, blank=True, unique=True)
    failure_reason = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    settled_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField()
    is_demo = models.BooleanField(default=False)

    class Meta:
        ordering = ['-created_at']
        indexes = [models.Index(fields=['user', 'status'])]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gte=0), name='reward_amount_non_negative'),
            # A reward is money only when it minted AND we hold the tx hash.
            models.CheckConstraint(
                condition=~Q(status='minted') | (Q(token_tx_hash__isnull=False) & Q(settled_at__isnull=False)),
                name='minted_requires_tx_and_settlement',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.amount} EST ({self.status})'


class VerificationEvent(models.Model):
    id = models.CharField(primary_key=True, max_length=40, default=ids.verification_id, editable=False)
    scan = models.ForeignKey(Scan, on_delete=models.PROTECT, related_name='verifications')
    collection_point = models.ForeignKey(CollectionPoint, on_delete=models.PROTECT, related_name='verifications')
    collector = models.ForeignKey(User, on_delete=models.PROTECT, related_name='verifications')
    weight_grams = models.IntegerField(null=True, blank=True)
    photo_key = models.CharField(max_length=300, null=True, blank=True)
    observed_material = models.CharField(max_length=16, choices=MATERIAL_CHOICES, null=True, blank=True)
    material_mismatch = models.BooleanField(default=False)
    outcome = models.CharField(max_length=12, choices=OUTCOME_CHOICES)
    rejection_reason = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    is_demo = models.BooleanField(default=False)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.CheckConstraint(
                condition=~Q(outcome='rejected') | ~Q(rejection_reason=''),
                name='rejection_requires_reason',
            ),
            # A scan can be confirmed at most once. The partial unique index is
            # portable across SQLite and Postgres.
            models.UniqueConstraint(
                fields=['scan'],
                condition=Q(outcome='accepted'),
                name='one_accepted_verification_per_scan',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.outcome} by {self.collector_id}'


# ---------------------------------------------------------------------------
# Wallet linking
# ---------------------------------------------------------------------------


class MpesaPayout(models.Model):
    """A request to send confirmed reward value to a user's M-Pesa number.

    The reward balance is never stored on the user. ``available`` is derived as
    minted rewards minus every payout that has not failed, so a payout that is
    pending still reserves its tokens and cannot be spent twice.

    ``mode`` records whether the request actually went to Daraja or was answered
    by the local simulator; both are surfaced in the API and the UI.
    """

    id = models.CharField(primary_key=True, max_length=40, default=ids.mpesa_payout_id, editable=False)
    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name='mpesa_payouts')
    phone = models.CharField(max_length=20)
    token_amount = models.DecimalField(max_digits=10, decimal_places=2)
    amount_kes = models.DecimalField(max_digits=10, decimal_places=2)
    status = models.CharField(max_length=12, choices=MPESA_PAYOUT_STATUS_CHOICES, default='initiated')
    mode = models.CharField(max_length=12, choices=MPESA_MODE_CHOICES, default='simulate')
    environment = models.CharField(max_length=12, default='sandbox')

    # B2C round-trip identifiers. The originator id is generated before the
    # request and is the only safe way to match an asynchronous callback.
    originator_conversation_id = models.CharField(max_length=64, unique=True)
    conversation_id = models.CharField(max_length=64, null=True, blank=True, db_index=True)
    idempotency_key = models.CharField(max_length=80, null=True, blank=True)

    receipt = models.CharField(max_length=32, null=True, blank=True)
    result_code = models.IntegerField(null=True, blank=True)
    result_desc = models.TextField(null=True, blank=True)
    failure_reason = models.TextField(null=True, blank=True)

    is_demo = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [models.Index(fields=['user', '-created_at'])]
        constraints = [
            models.CheckConstraint(condition=Q(token_amount__gt=0), name='payout_tokens_positive'),
            models.CheckConstraint(condition=Q(amount_kes__gt=0), name='payout_kes_positive'),
            # Two users may independently choose the same retry key; it only
            # has to be unique for the wallet that sends it.
            models.UniqueConstraint(
                fields=['user', 'idempotency_key'],
                condition=Q(idempotency_key__isnull=False),
                name='unique_payout_idempotency_per_user',
            ),
        ]

    def __str__(self) -> str:
        return f'KES {self.amount_kes} to {self.phone} ({self.status})'


class WalletChallenge(models.Model):
    nonce = models.CharField(primary_key=True, max_length=64)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='wallet_challenges')
    message = models.TextField()
    created_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)

    @property
    def is_live(self) -> bool:
        return self.used_at is None and self.expires_at > timezone.now()
