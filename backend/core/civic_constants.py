"""Canonical Nigerian state and LGA options for backend validation.

Mirrors the supported state/LGA list in the frontend
``src/utils/civicConstants.js`` (``NIGERIAN_STATES``). Keep these two
lists in sync: public registration and organization onboarding validate
state/LGA selections against this canonical set so clients cannot submit
unsupported jurisdictions.
"""

from django.core.exceptions import ValidationError

SUPPORTED_STATES = {
    "Lagos State": [
        "Ikeja",
        "Eti-Osa",
        "Lagos Mainland",
        "Surulere",
        "Alimosho",
        "Kosofe",
    ],
    "FCT Abuja": [
        "Abuja Municipal (AMAC)",
        "Bwari",
        "Gwagwalada",
        "Kuje",
    ],
    "Oyo State": [
        "Ibadan North",
        "Ibadan South-West",
        "Ibadan North-East",
        "Egbeda",
    ],
    "Rivers State": [
        "Port Harcourt",
        "Obio-Akpor",
        "Eleme",
        "Ikwerre",
    ],
    "Kano State": [
        "Kano Municipal",
        "Fagge",
        "Nassarawa",
        "Tarauni",
    ],
    "Kaduna State": [
        "Kaduna North",
        "Kaduna South",
        "Chikun",
        "Zaria",
    ],
}

SUPPORTED_STATE_NAMES = list(SUPPORTED_STATES.keys())


def validate_state_and_lga(state, lga=None):
    """Validate a state (and optional LGA) against the canonical list.

    Raises Django ``ValidationError`` with a field-keyed dictionary suitable
    for DRF serializers. If ``lga`` is omitted, only the state is checked.
    """
    errors = {}
    state = (state or "").strip()
    if state not in SUPPORTED_STATES:
        errors["state"] = "Select a supported state."
    elif lga is not None:
        lga = (lga or "").strip()
        if lga not in SUPPORTED_STATES[state]:
            errors["lga"] = (
                "Select a valid Local Government Area for the selected state."
            )
    if errors:
        raise ValidationError(errors)
    return state
