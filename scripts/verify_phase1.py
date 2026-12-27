"""Run all independent acceptance gates and report any failures together."""

import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory


def main() -> int:
    if sys.version_info < (3, 12) or sys.prefix == sys.base_prefix:
        raise SystemExit("Use a Python 3.12+ virtual environment")
    checks = [
        "pip check",
        "alembic upgrade head",
        "alembic check",
        "ruff check .",
        "ruff format --check .",
        "mypy",
        "pytest -q -W error::ResourceWarning -W error::pytest.PytestUnraisableExceptionWarning --junitxml=artifacts/phase2-tests.xml --cov=backend --cov-report=term-missing --cov-report=xml:artifacts/coverage.xml",
        "scripts.demo_phase1",
    ]
    failed = []
    with TemporaryDirectory(prefix="aegis-check-") as directory:
        env = {**os.environ, "AEGIS_DB_PATH": str(Path(directory) / "verify.sqlite3")}
        for check in checks:
            print(f"→ {check}", flush=True)
            result = subprocess.run([sys.executable, "-m", *check.split()], env=env, check=False)
            if result.returncode:
                failed.append(check)
    if failed:
        print("Failed checks", *failed, sep="\n  ", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
