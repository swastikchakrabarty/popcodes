import hashlib

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from pydantic import ValidationError

from backend.config import Settings
from backend.core.canonical import canonical, digest
from backend.core.crypto import decode, encode, generate_key, load_public, public_key, sign, verify


def test_wire_signature_uses_digest_bytes(key):
    statement = {"action": "read_task", "nonce": 1}
    raw = hashlib.sha256(b'{"action":"read_task","nonce":1}').digest()
    signed = sign(key, statement)
    assert isinstance(key, Ed25519PrivateKey)
    key.public_key().verify(decode(signed, 64), raw)
    assert verify(public_key(key), statement, signed)
    assert not verify(public_key(generate_key()), statement, signed)
    assert not verify(public_key(key), {**statement, "nonce": 2}, signed)
    assert not verify(public_key(key), statement, signed[:-1])
    assert not verify("!" * 44, statement, signed)


@pytest.mark.parametrize(
    "bad", ["!", encode(bytes(31)), encode(bytes(32)), encode(b"\x01" + bytes(31))]
)
def test_invalid_public_keys(bad):
    with pytest.raises(ValueError):
        load_public(bad)


def test_nested_payload_hash():
    payload = {"β": [True, None, {"z": 2, "a": "é"}], "a": 1}
    expected = '{"a":1,"β":[true,null,{"a":"é","z":2}]}'.encode()
    assert canonical(payload) == expected
    assert digest(dict(reversed(payload.items()))) == hashlib.sha256(expected).hexdigest()
    assert digest({"x": [1, 2]}) != digest({"x": [2, 1]})


@pytest.mark.parametrize(
    "value",
    [
        1.0,
        1.5,
        float("nan"),
        float("inf"),
        float("-inf"),
        2**53,
        -(2**53),
        {1: "a"},
        b"secret",
        "\ud800",
    ],
)
def test_reject_ambiguous_encodings(value):
    with pytest.raises(ValueError):
        canonical(value)


def test_canonical_integer_bounds_unicode_and_noncanonical_base64(key):
    import json

    assert canonical({"n": 2**53 - 1}) == b'{"n":9007199254740991}'
    assert canonical({"n": -(2**53 - 1)}) == b'{"n":-9007199254740991}'
    assert canonical(json.loads('{"n":-0}')) == b'{"n":0}'
    assert digest({"s": "\u00e9"}) != digest({"s": "e\u0301"})
    nested = {"z": {"b": 1, "a": 2}, "\u00e9": 1, "a": 0}
    assert canonical(nested) == '{"a":0,"z":{"a":2,"b":1},"é":1}'.encode()
    alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
    pk = public_key(key)
    tampered_pad = pk[:-2] + alphabet[alphabet.index(pk[-2]) ^ 1] + "="
    with pytest.raises(ValueError, match="noncanonical base64"):
        load_public(tampered_pad)


def test_nesting_limit():
    value = []
    for _ in range(33):
        value = [value]
    with pytest.raises(ValueError):
        digest(value)


def test_skew_setting(monkeypatch):
    monkeypatch.setenv("AEGIS_MAX_SKEW_SECONDS", "15")
    assert Settings(_env_file=None).max_skew_seconds == 15
    monkeypatch.setenv("AEGIS_MAX_SKEW_SECONDS", "-10")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)
