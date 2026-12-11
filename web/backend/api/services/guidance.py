"""Disposal guidance, keyed by material.

Kept separate from the classifier so the stub and any future real model show
identical copy.
"""

MATERIAL_LABELS = {
    'plastic': 'Plastic',
    'paper': 'Paper & Cardboard',
    'glass': 'Glass',
    'metal': 'Metal',
    'organic': 'Organic Waste',
    'ewaste': 'E-waste',
    'residual': 'Residual / Non-recyclable',
}

MATERIAL_ICONS = {
    'plastic': '♻️',
    'paper': '📦',
    'glass': '🍾',
    'metal': '🥫',
    'organic': '🌿',
    'ewaste': '🔌',
    'residual': '🗑️',
}

DISPOSAL_GUIDANCE = {
    'plastic': (
        'Check the resin code on the base. Bottles and containers (PET #1, HDPE #2) usually go '
        'in the plastics bay. Caps on, liquid empty, give it a quick rinse. Anything not accepted '
        'at your local site goes to general waste -- a contaminated item can spoil a whole batch.'
    ),
    'paper': (
        'Flatten boxes, remove packing tape and any plastic lining, and keep it dry. Greasy or '
        'food-soaked paper cannot be recycled and belongs in general waste. Glue-on mailing '
        'labels can usually stay.'
    ),
    'glass': (
        'Empty it, give it a rinse, and check whether your site takes glass at all -- many '
        'kerbside programs do not. Never put glass in the bottle bank if it is heat-resistant '
        'cookware or a mirror; those are residual.'
    ),
    'metal': (
        'Rinse and dry. Steel and aluminium are both valuable, and scrap metal is the '
        'highest-value stream in the schedule. Aerosol cans and pressurised containers must be '
        'handled separately -- do not put them in a metals bin.'
    ),
    'organic': (
        'Compost or use a green-waste drop-off. Remove any plastic, rubber, or woody packaging '
        'first. Food-soiled material is fine for compost; it is not fine for a recycling stream.'
    ),
    'ewaste': (
        'Never place e-waste in kerbside recycling. Take batteries, cables, and small devices to '
        'a certified e-waste collection point. Remove any personal data from storage media you '
        'hand over.'
    ),
    'residual': (
        'This does not look like a recyclable stream. Putting it in the wrong bin can contaminate '
        'a whole load, so send it to general waste. Wiping the item clean and keeping its '
        'packaging separate is usually the highest-value thing you can do next time.'
    ),
}

MATERIAL_BLURB = {
    'plastic': 'Bottles and containers',
    'paper': 'Cardboard and paper',
    'glass': 'Bottles and jars',
    'metal': 'Cans and scrap metal',
    'organic': 'Food and garden waste',
    'ewaste': 'Devices and batteries',
    'residual': 'Not a recyclable stream',
}


def guidance_for(material: str) -> str:
    return DISPOSAL_GUIDANCE.get(material, DISPOSAL_GUIDANCE['residual'])
