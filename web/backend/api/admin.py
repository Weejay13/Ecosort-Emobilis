from django.contrib import admin

from api.models import CollectionPoint, Reward, Scan, User, VerificationEvent, WalletChallenge


@admin.register(User)
class UserAdmin(admin.ModelAdmin):
    list_display = ('email', 'name', 'role', 'wallet_address', 'is_demo', 'is_staff')
    list_filter = ('role', 'is_demo', 'is_staff')
    search_fields = ('email', 'name', 'wallet_address')


@admin.register(CollectionPoint)
class CollectionPointAdmin(admin.ModelAdmin):
    list_display = ('name', 'address', 'qr_identifier', 'operator', 'active', 'is_demo')
    list_filter = ('active', 'is_demo')
    search_fields = ('name', 'address', 'qr_identifier')


@admin.register(Scan)
class ScanAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'material', 'status', 'confidence_score', 'scanned_at', 'is_demo')
    list_filter = ('status', 'material', 'is_demo')
    search_fields = ('id', 'verification_code', 'user__email')


@admin.register(Reward)
class RewardAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'amount', 'status', 'proof_status', 'settled_at', 'is_demo')
    list_filter = ('status', 'proof_status', 'is_demo')
    search_fields = ('id', 'token_tx_hash', 'user__email')


@admin.register(VerificationEvent)
class VerificationEventAdmin(admin.ModelAdmin):
    list_display = ('id', 'scan', 'collector', 'outcome', 'weight_grams', 'created_at', 'is_demo')
    list_filter = ('outcome', 'is_demo')
    search_fields = ('id', 'scan__id', 'collector__email')


@admin.register(WalletChallenge)
class WalletChallengeAdmin(admin.ModelAdmin):
    list_display = ('nonce', 'user', 'created_at', 'expires_at', 'used_at')
