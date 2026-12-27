"""Only these exact action and scope pairs may be admitted."""

ACTIONS = {
    "read_contract": "read:contract",
    "read_brief": "read:brief",
    "submit_claims": "emit:claims",
    "submit_verdicts": "emit:verdicts",
    "submit_memo": "emit:memo",
    "submit_bid": "submit:bid",
    "read_task": "read:task",
}
GRANTABLE = frozenset(ACTIONS.values())
