"""Guarded offline demo database reset and seeder for AegisMesh."""

from __future__ import annotations

import argparse
import asyncio
import json
import os
from pathlib import Path
from typing import Any

from backend.app import create_app
from backend.config import Settings, now_ms
from backend.core.crypto import encode
from backend.database.session import make_engine, migrate
from scripts.demo_phase4 import scenario as seed_phase4_scenario
from scripts.market_client import MarketLab
from scripts.offline import offline_client

DEFAULT_DEMO_DB = Path("data/demo_aegismesh.sqlite3")


def keyring_path_for(target: Path) -> Path:
    """Return the local-only gitignored client keyring path paired with a demo DB."""
    return Path(f"{target}.keyring.json")


def assert_safe_demo_path(target: Path) -> Path:
    """Block destructive operations against non-demo or user production databases."""
    resolved = target.resolve()
    name = resolved.name.lower()
    parent_name = resolved.parent.name.lower()
    if "demo" not in name and parent_name != "demo":
        raise ValueError(
            f"Refusing to reset non-demo database '{target}': filename must include 'demo' "
            "or reside inside a 'demo/' directory."
        )
    return resolved


def _write_demo_keyring(target: Path, clients: dict[str, Any]) -> None:
    """Persist ephemeral demo client seeds locally with owner-only permissions (0600)."""
    kr_path = keyring_path_for(target)
    payload = {
        "agents": {
            agent_id: encode(client.key.private_bytes_raw())
            for agent_id, client in sorted(clients.items())
        }
    }
    kr_path.write_text(json.dumps(payload, indent=2) + "\n")
    os.chmod(kr_path, 0o600)


async def _seed_demo(db_path: Path) -> dict[str, Any]:
    now = now_ms() + 10_000
    cfg = Settings.model_construct(db_path=db_path)
    engine = make_engine(cfg)
    migrate(engine, "head")
    app = create_app(cfg, clock=lambda: now)
    try:
        async with offline_client(app) as client:
            lab = MarketLab(client, engine, now)
            summary = await seed_phase4_scenario(lab)
            _write_demo_keyring(db_path, lab.clients)
            return summary
    finally:
        engine.dispose()


def reset_demo_database(target: Path = DEFAULT_DEMO_DB, *, seed: bool = True) -> dict[str, Any]:
    """Safely wipe only a clearly scoped demo SQLite database and re-apply clean schema/data."""
    safe_path = assert_safe_demo_path(target)
    safe_path.parent.mkdir(parents=True, exist_ok=True)
    for suffix in ("", "-wal", "-shm", ".keyring.json"):
        candidate = Path(f"{safe_path}{suffix}")
        if candidate.exists():
            candidate.unlink()

    if not seed:
        cfg = Settings.model_construct(db_path=safe_path)
        engine = make_engine(cfg)
        try:
            migrate(engine, "head")
        finally:
            engine.dispose()
        return {"db_path": str(safe_path), "seeded": False, "verified_events": 0}

    summary = asyncio.run(_seed_demo(safe_path))
    return {
        "db_path": str(safe_path),
        "seeded": True,
        "verified_events": summary["ledger"]["verified_count"],
        "replay_hash": summary["replay"]["replay_hash"],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Reset synthetic AegisMesh demo database safely")
    parser.add_argument(
        "--db",
        type=Path,
        default=DEFAULT_DEMO_DB,
        help="Target demo SQLite path (must contain 'demo' in filename or parent folder)",
    )
    parser.add_argument(
        "--reset-only",
        action="store_true",
        help="Apply clean migrations without seeding Phase 4 Control Room fixtures",
    )
    args = parser.parse_args()
    result = reset_demo_database(args.db, seed=not args.reset_only)
    print(
        f"Demo DB reset: {result['db_path']} (seeded={result['seeded']}, "
        f"events={result['verified_events']})"
    )


if __name__ == "__main__":
    main()
