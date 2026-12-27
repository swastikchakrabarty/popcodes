"""Only these exact action and scope pairs may be admitted."""

ACTIONS = {
    "read_contract": "read:contract",
    "read_brief": "read:brief",
    "submit_claims": "emit:claims",
    "submit_verdicts": "emit:verdicts",
    "submit_memo": "emit:memo",
    "submit_bid": "submit:bid",
    "submit_review": "submit:review",
    "read_task": "read:task",
}
MARKET_ACTIONS = {
    "heartbeat": "agent:heartbeat",
    "create_task": "manage:task",
    "publish_task": "manage:task",
    "cancel_task": "manage:task",
    "discover": "manage:task",
    "assign_task": "manage:task",
    "execute_task": "manage:task",
    "submit_bid": "submit:bid",
    "withdraw_bid": "submit:bid",
    "submit_review": "submit:review",
}
GRANTABLE = frozenset(ACTIONS.values()) | frozenset(MARKET_ACTIONS.values())
