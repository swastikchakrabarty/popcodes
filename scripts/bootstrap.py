"""Approve or revoke an identity through trusted local filesystem access."""

import argparse

from pydantic import ValidationError

from backend.config import Settings
from backend.core.permissions import GRANTABLE
from backend.database.session import make_engine, transaction
from backend.exceptions import Problem
from backend.schemas.agents import Identity
from backend.services.governance import enroll_operator
from backend.services.registration import enroll
from backend.services.registry import configure
from backend.services.revocation import revoke


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="operation", required=True)
    approve = commands.add_parser("enroll")
    approve.add_argument("--agent", required=True)
    approve.add_argument("--owner", required=True)
    approve.add_argument("--public-key", required=True)
    approve.add_argument("--scope", action="append", required=True, choices=sorted(GRANTABLE))
    remove = commands.add_parser("revoke")
    remove.add_argument("--agent", required=True)
    target = remove.add_mutually_exclusive_group(required=True)
    target.add_argument("--scope", choices=sorted(GRANTABLE))
    target.add_argument("--key", action="store_true")
    limits = commands.add_parser("limits")
    limits.add_argument("--agent", required=True)
    limits.add_argument("--maximum", type=int, required=True)
    limits.add_argument("--stake", type=int)
    limits.add_argument("--draining", action=argparse.BooleanOptionalAction, required=True)
    operator = commands.add_parser("operator")
    operator.add_argument("--operator", required=True)
    operator.add_argument("--public-key", required=True)
    args = parser.parse_args()
    if args.operation == "limits" and not 0 <= args.maximum <= 10000:
        parser.error("Maximum must be between 0 and 10000")
    engine = make_engine(Settings())
    try:
        with transaction(engine, write=True) as session:
            if args.operation == "enroll":
                identity = Identity(
                    agent_id=args.agent, owner_id=args.owner, public_key_ed25519=args.public_key
                )
                enroll(session, identity, set(args.scope))
            elif args.operation == "limits":
                configure(session, args.agent, args.maximum, args.draining, args.stake)
            elif args.operation == "operator":
                enroll_operator(session, args.operator, args.public_key)
            else:
                revoke(session, args.agent, args.scope)
    except Problem as exc:
        parser.error(exc.message)
    except ValidationError:
        parser.error("Invalid identity or Ed25519 public key")
    finally:
        engine.dispose()
    print("Operator change committed.")


if __name__ == "__main__":
    main()
