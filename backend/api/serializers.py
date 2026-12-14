"""JSON shaping helpers.

Responses use the same camelCase field names as the original shared domain
types, so the web client's TypeScript types read the same as the mobile app's.
"""

from datetime import datetime, timezone


def iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat().replace('+00:00', 'Z')


def amount_str(value) -> str:
    return f'{value:.2f}'


def serialize_user(user) -> dict:
    return {
        'id': user.id,
        'name': user.name,
        'email': user.email,
        'walletAddress': user.wallet_address,
        'walletVerified': user.wallet_verified,
        'phoneNumber': user.phone_number,
        'role': user.role,
        'collectionPointId': user.collection_point_id,
        'isDemo': user.is_demo,
        'createdAt': iso(user.date_joined),
    }


def serialize_scan(scan) -> dict:
    return {
        'id': scan.id,
        'userId': scan.user_id,
        'material': scan.material,
        'claimedMaterial': scan.claimed_material,
        'imageHash': scan.image_hash,
        'classifierProbabilities': scan.classifier_probabilities,
        'materialLabel': scan.material_label,
        'confidenceScore': scan.confidence_score,
        'status': scan.status,
        'classifierProvider': scan.classifier_provider,
        'disposalGuidance': scan.disposal_guidance,
        'imageUrl': scan.image_url,
        'verificationCode': scan.verification_code,
        'scannedAt': iso(scan.scanned_at),
        'scanLocation': scan.scan_location,
        'expiresAt': iso(scan.expires_at),
        'verifiedAt': iso(scan.verified_at),
        'isDemo': scan.is_demo,
    }


def serialize_reward(reward) -> dict:
    return {
        'id': reward.id,
        'scanId': reward.scan_id,
        'userId': reward.user_id,
        'amount': amount_str(reward.amount),
        'status': reward.status,
        'tokenTxHash': reward.token_tx_hash,
        'chainId': reward.chain_id,
        'proofStatus': reward.proof_status,
        'idempotencyKey': reward.idempotency_key,
        'failureReason': reward.failure_reason,
        'createdAt': iso(reward.created_at),
        'settledAt': iso(reward.settled_at),
        'expiresAt': iso(reward.expires_at),
        'isDemo': reward.is_demo,
    }


def serialize_point(point, distance_meters: int | None = None) -> dict:
    data = {
        'id': point.id,
        'name': point.name,
        'address': point.address,
        'lat': point.lat,
        'lng': point.lng,
        'qrIdentifier': point.qr_identifier,
        'acceptedMaterials': point.accepted_materials,
        'operatorUserId': point.operator_id,
        'active': point.active,
        'isDemo': point.is_demo,
    }
    if distance_meters is not None:
        data['distanceMeters'] = distance_meters
    return data


def serialize_verification(event) -> dict:
    return {
        'id': event.id,
        'scanId': event.scan_id,
        'collectionPointId': event.collection_point_id,
        'collectorId': event.collector_id,
        'weightGrams': event.weight_grams,
        'photoKey': event.photo_key,
        'observedMaterial': event.observed_material,
        'materialMismatch': event.material_mismatch,
        'outcome': event.outcome,
        'rejectionReason': event.rejection_reason,
        'createdAt': iso(event.created_at),
        'isDemo': event.is_demo,
    }
