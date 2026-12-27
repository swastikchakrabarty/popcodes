from backend.config import Settings
from backend.schemas.market import Presence


def concurrency(status: str, maximum: int, config: Settings) -> int:
    return min(maximum, config.probation_concurrency) if status == "PROBATION" else maximum


def presence(
    last: int | None, now: int, threshold: int, draining: bool, load: int, maximum: int
) -> Presence:
    if last is None or not 0 <= now - last < threshold * 1000:
        return "OFFLINE"
    if draining:
        return "DRAINING"
    if load >= maximum:
        return "BUSY"
    return "ONLINE"
