"""
Deterministic stub classifier. Default provider.

This is NOT a model and does not pretend to be one. It hashes the image bytes to
pick a material, so the same photo always yields the same label and different
photos yield different labels. A hint always wins, so a developer can exercise
every branch on purpose.

``is_authoritative`` is False and the API forwards that to the client, which is
required to label the result as an estimate. No accuracy number is claimed
anywhere, because none has been measured.
"""

import hashlib
import re

from api.models import MATERIALS
from api.services.guidance import MATERIAL_LABELS, guidance_for

LABELS = {
    'plastic': ['HDPE bottle', 'PET bottle', 'Mixed plastic container', 'Plastic film or wrap'],
    'paper': ['Corrugated cardboard', 'Mixed paper', 'Cardboard box', 'Office paper'],
    'glass': ['Glass bottle', 'Glass jar', 'Mixed glass container'],
    'metal': ['Aluminium can', 'Steel tin can', 'Metal scrap'],
    'organic': ['Food waste', 'Garden waste', 'Mixed compostable organics'],
    'ewaste': ['Small device', 'Battery pack', 'Cables and chargers'],
    'residual': ['Unrecognised item', 'Mixed composite item'],
}

# Ordered: the first match wins, so specific phrases are listed before bare
# material names. Every material is reachable from a hint.
HINTS = [
    (re.compile(r'\bbottl|\bpet\b|\bhdpe\b', re.I), 'plastic', 'HDPE bottle'),
    (re.compile(r'\bresidual\b|\btrash\b|\brubbish\b|\blandfill\b', re.I), 'residual', 'Unrecognised item'),
    (re.compile(r'\bbattery\b|\bdevice\b|\bphone\b|\bcable\b|\be-?waste\b', re.I), 'ewaste', 'Battery pack'),
    (re.compile(r'\bfood\b|\borganic\b|\bcompost\b|\bgarden\b', re.I), 'organic', 'Food waste'),
    (re.compile(r'\bcan\b|\btin\b|\bscrap\b|\bsteel\b|\baluminium\b|\baluminum\b', re.I), 'metal', 'Aluminium can'),
    (re.compile(r'\bcardboard\b|\bbox\b|\bpaper\b', re.I), 'paper', 'Corrugated cardboard'),
    (re.compile(r'\bglass\b|\bjar\b', re.I), 'glass', 'Glass bottle'),
    (re.compile(r'\bplastic\b', re.I), 'plastic', 'Mixed plastic container'),
    (re.compile(r'\bpaper\b', re.I), 'paper', 'Mixed paper'),
    (re.compile(r'\bglass\b', re.I), 'glass', 'Mixed glass container'),
    (re.compile(r'\bmetal\b', re.I), 'metal', 'Metal scrap'),
    (re.compile(r'\borganic\b', re.I), 'organic', 'Mixed compostable organics'),
    (re.compile(r'\bewaste\b', re.I), 'ewaste', 'Small device'),
    (re.compile(r'\bresidual\b', re.I), 'residual', 'Unrecognised item'),
]

# Bias slightly toward the streams a household actually produces most.
WEIGHTED_MATERIALS = [
    'plastic', 'plastic', 'plastic', 'plastic',
    'paper', 'paper', 'paper',
    'metal', 'metal',
    'glass',
    'organic', 'organic',
    'ewaste',
    'residual',
]


def _round3(n: float) -> float:
    return round(n * 1000) / 1000


def _result(material: str, label: str, confidence: float, from_hint: bool) -> dict:
    return {
        'material': material,
        'materialLabel': label,
        'confidence': _round3(confidence),
        'disposalGuidance': guidance_for(material),
        # Even a confident hint is not a real model, so this stays false.
        'modelAuthoritative': False,
        'classifierProvider': f'mock{"+hint" if from_hint else ""}',
    }


def classify(image_base64: str, mime_type: str, hint: str | None = None) -> dict:
    if hint:
        for pattern, material, label in HINTS:
            if pattern.search(hint):
                return _result(material, label, 0.94, True)

    # Base64 whitespace differs between encodings; strip it so the same image
    # hashes the same.
    normalised = re.sub(r'\s', '', image_base64)
    digest = hashlib.sha256(normalised.encode('utf-8')).digest()

    material = WEIGHTED_MATERIALS[digest[0] % len(WEIGHTED_MATERIALS)]
    labels = LABELS[material]
    label = labels[digest[1] % len(labels)]
    confidence = 0.42 + (digest[2] / 255) * 0.55
    return _result(material, label, confidence, False)


def material_label(material: str) -> str:
    return MATERIAL_LABELS.get(material, material)


IS_AUTHORITATIVE = False
NAME = 'mock'
ALL_MATERIALS = MATERIALS
