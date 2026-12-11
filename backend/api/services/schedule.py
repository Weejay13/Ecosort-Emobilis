"""
The EcoToken rate card.

These are PRODUCT RATES, not measured environmental outcomes. A reward is only
ever *quoted* from this table; the quoted amount becomes real only after a
collector verifies the item.
"""

from api.models import REWARDABLE_MATERIALS

REWARD_SCHEDULE = {
    'plastic': {
        'baseAmount': 15,
        'basis': 'Plastic stream -- high demand recyclate, contamination-sensitive.',
        'perKgRate': 100,
        'recyclableStream': True,
    },
    'paper': {
        'baseAmount': 12,
        'basis': 'Paper & cardboard stream -- clean, widely recycled.',
        'perKgRate': 10,
        'recyclableStream': True,
    },
    'glass': {
        'baseAmount': 20,
        'basis': 'Glass stream -- energy-intensive to remake from virgin ore.',
        'perKgRate': 20,
        'recyclableStream': True,
    },
    'metal': {
        'baseAmount': 25,
        'basis': 'Metal stream -- highest scrap value in the schedule.',
        'perKgRate': 200,
        'recyclableStream': True,
    },
    'organic': {
        'baseAmount': 5,
        'basis': 'Organic stream -- compostable, diverted from landfill but no material recovery value.',
        'perKgRate': 2,
        'recyclableStream': False,
    },
    'ewaste': {
        'baseAmount': 40,
        'basis': 'E-waste stream -- specialist handling, contains recoverable metals.',
        'perKgRate': 40,
        'recyclableStream': True,
    },
    'residual': {
        'baseAmount': 0,
        'basis': 'Residual waste is not a recyclable stream and earns no reward.',
        'perKgRate': 0,
        'recyclableStream': False,
    },
}

# Cap on how much a single weight multiplier can inflate one reward.
MAX_WEIGHT_MULTIPLIER = 5


def round2(n: float) -> float:
    return round(n * 100) / 100


def quote_reward(material: str, weight_grams: int | None) -> float:
    """Quote a reward from the rate card. Weight may only raise it."""
    q = REWARD_SCHEDULE.get(material)
    if q is None or material not in REWARDABLE_MATERIALS or q['baseAmount'] == 0:
        return 0.0
    if weight_grams is None or weight_grams <= 0:
        return float(q['baseAmount'])

    weight_bonus = (weight_grams / 1000) * q['perKgRate']
    multiplier = min(1 + weight_bonus / q['baseAmount'], MAX_WEIGHT_MULTIPLIER)
    return round2(q['baseAmount'] * multiplier)
