"""Agent-side signing and server-side verification share a canonical wire format."""

import base64
import binascii

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from nacl.bindings import crypto_core_ed25519_is_valid_point

from backend.core.canonical import digest


def generate_key() -> Ed25519PrivateKey:
    return Ed25519PrivateKey.generate()


def encode(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def decode(value: str, size: int) -> bytes:
    try:
        raw = base64.b64decode(value, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise ValueError("Invalid base64") from exc
    if len(raw) != size or encode(raw) != value:
        raise ValueError("Invalid length or noncanonical base64")
    return raw


def public_key(private: Ed25519PrivateKey) -> str:
    return encode(private.public_key().public_bytes_raw())


def load_public(value: str) -> Ed25519PublicKey:
    raw = decode(value, 32)
    if not crypto_core_ed25519_is_valid_point(raw):
        raise ValueError("Invalid Ed25519 public key")
    return Ed25519PublicKey.from_public_bytes(raw)


def sign(private: Ed25519PrivateKey, statement: object) -> str:
    return encode(private.sign(bytes.fromhex(digest(statement))))


def verify(key: str, statement: object, signature: str) -> bool:
    try:
        load_public(key).verify(decode(signature, 64), bytes.fromhex(digest(statement)))
    except (ValueError, InvalidSignature):
        return False
    return True
