"""Request serializers used only for OpenAPI documentation.

The API returns plain dicts shaped by ``api.serializers``; these exist so the
interactive docs describe what a request body actually accepts.
"""

from drf_spectacular.utils import inline_serializer
from rest_framework import serializers

RegisterRequest = inline_serializer(
    'Register',
    {
        'email': serializers.EmailField(),
        'password': serializers.CharField(min_length=12),
        'name': serializers.CharField(max_length=120),
        'role': serializers.ChoiceField(choices=['household', 'business'], default='household'),
        'walletAddress': serializers.CharField(required=False, allow_null=True),
    },
)

LoginRequest = inline_serializer(
    'Login',
    {
        'email': serializers.CharField(),
        'password': serializers.CharField(),
    },
)

PasswordChangeRequest = inline_serializer(
    'PasswordChange',
    {
        'currentPassword': serializers.CharField(),
        'newPassword': serializers.CharField(min_length=12),
    },
)

MpesaCashoutRequest = inline_serializer(
    'MpesaCashout',
    {
        'phone': serializers.CharField(help_text='Kenyan number, e.g. 0712 345 678'),
        'amountKes': serializers.DecimalField(max_digits=10, decimal_places=2),
        'idempotencyKey': serializers.CharField(required=False, max_length=80),
    },
)

WalletProofRequest = inline_serializer(
    'WalletProof',
    {
        'address': serializers.CharField(),
        'signature': serializers.CharField(),
        'nonce': serializers.CharField(),
    },
)

ScanRequest = inline_serializer(
    'Scan',
    {
        'imageBase64': serializers.CharField(),
        'mimeType': serializers.CharField(),
        'hint': serializers.CharField(required=False),
        'location': serializers.DictField(required=False, allow_null=True),
        'onDevice': serializers.DictField(required=False, allow_null=True),
    },
)

VerificationRequest = inline_serializer(
    'Verification',
    {
        'collectionPointQr': serializers.CharField(),
        'verificationCode': serializers.CharField(),
        'weightGrams': serializers.IntegerField(required=False, allow_null=True),
        'photoBase64': serializers.CharField(required=False, allow_null=True),
        'photoMimeType': serializers.CharField(required=False, allow_null=True),
        'observedMaterial': serializers.CharField(required=False, allow_null=True),
        'outcome': serializers.ChoiceField(
            choices=['accepted', 'rejected'], required=False, default='accepted'
        ),
        'rejectionReason': serializers.CharField(required=False, allow_null=True),
    },
)
