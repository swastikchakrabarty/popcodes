"""AegisMesh v1 JSON profile. Deliberately excludes floating point and large integers."""

import hashlib
import json

MAX_NUMBER = 2**53 - 1


def check_json(value: object, depth: int = 0) -> None:
    if depth > 32:
        raise ValueError("Too many nesting levels")
    if value is None or isinstance(value, (bool, str)):
        return
    if isinstance(value, int) and abs(value) <= MAX_NUMBER:
        return
    if isinstance(value, list):
        for item in value:
            check_json(item, depth + 1)
        return
    if isinstance(value, dict) and all(isinstance(k, str) for k in value):
        for item in value.values():
            check_json(item, depth + 1)
        return
    raise ValueError("Unsupported JSON value")


def canonical(value: object) -> bytes:
    check_json(value)
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()


def sha256(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def digest(value: object) -> str:
    return sha256(canonical(value))
