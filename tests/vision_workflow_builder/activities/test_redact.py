"""Tests for vision_workflow_builder.activities.redact."""

from pathlib import Path

from vision_workflow_builder.activities.redact import MASK, log_tail, mask_secrets, mask_value, out_of_memory

FAKE_HF = "hf_" + "a1B2c3D4e5F6g7H8"
FAKE_GH = "ghp_" + "0123456789abcdefABCD"


def test_mask_secrets_hides_known_token_shapes() -> None:
    """Tokens, bearer headers and key=value secrets are masked; plain text is kept."""
    text = (
        f"token {FAKE_HF} and {FAKE_GH}; Authorization: Bearer abcdefgh12345678; "
        "password=hunter22 api_key: XYZ987654 normal words"
    )
    masked = mask_secrets(text)
    assert FAKE_HF not in masked and FAKE_GH not in masked
    assert "hunter22" not in masked and "XYZ987654" not in masked and "abcdefgh12345678" not in masked
    assert "hf_***" in masked and "Bearer ***" in masked and "normal words" in masked


def test_mask_value_walks_json() -> None:
    """Texts nested in objects and lists are masked; other values are kept."""
    value = {"a": [f"x {FAKE_HF}", 3], "b": {"c": "password=abc123"}, "d": None}
    assert mask_value(value) == {"a": ["x hf_***", 3], "b": {"c": "password=***"}, "d": None}


def test_log_tail_keeps_last_lines_masked(tmp_path: Path) -> None:
    """Only the last lines are kept, with secrets masked; a missing file gives an empty text."""
    log = tmp_path / "err.log"
    log.write_text("\n".join([f"line {number}" for number in range(10)] + [FAKE_HF]), encoding="utf-8")
    assert log_tail(log, lines=2) == "line 9\nhf_***"
    assert log_tail(tmp_path / "missing.log") == ""


def test_out_of_memory_detection() -> None:
    """Memory errors are recognised in names and messages."""
    assert out_of_memory("torch.OutOfMemoryError")
    assert out_of_memory("ok", "CUDA out of memory. Tried to allocate")
    assert not out_of_memory("ValueError", "")


def test_mask_secrets_hides_environment_and_quoted_values() -> None:
    """Prefixed variable names, quoted values and JSON pairs are masked too."""
    text = (
        "HF_TOKEN=abc123 GITHUB_TOKEN=def456 AWS_SECRET_ACCESS_KEY=ghi789 MY_PASSWORD=x "
        'password=\'a b\' {"password": "q w"}'
    )
    masked = mask_secrets(text)
    for secret in ("abc123", "def456", "ghi789", "MY_PASSWORD=x", "a b", "q w"):
        assert secret not in masked


def test_mask_secrets_hides_more_token_shapes() -> None:
    """JWTs, Slack, Google and Stripe keys, URL credentials, Basic auth and PEM keys are masked."""
    fakes = [
        "eyJ" + "hbGciOiJIUzI1" + "." + "eyJzdWIiOiIx" + "." + "c2lnbmF0dXJl",
        "xoxb-" + "1234567890-abcdef",
        "AIza" + "B" * 35,
        "sk_live_" + "C" * 24,
        "https://user:" + "s3cretpw" + "@example.org/x",
        "Authorization: Basic " + "dXNlcjpwYXNz",
        "-----BEGIN RSA PRIVATE KEY-----\nMIIBOgIBAAJB\n-----END RSA PRIVATE KEY-----",
    ]
    for fake in fakes:
        masked = mask_secrets(f"before {fake} after")
        assert masked.startswith("before ") and masked.endswith(" after"), masked
        assert MASK in masked
    assert "s3cretpw" not in mask_secrets(fakes[4]) and "dXNlcjpwYXNz" not in mask_secrets(fakes[5])


def test_mask_secrets_keeps_ordinary_text() -> None:
    """Common words next to "bearer" are not taken for tokens."""
    assert mask_secrets("Bearer authentication failed") == "Bearer authentication failed"


def test_mask_value_masks_by_key_name() -> None:
    """A text under a key naming a secret is masked whole, at any depth."""
    value = {"api_key": "plain", "nested": {"Authorization": "Basic abc", "HF_TOKEN": "zz"}, "token_count": 3}
    assert mask_value(value) == {
        "api_key": MASK,
        "nested": {"Authorization": MASK, "HF_TOKEN": MASK},
        "token_count": 3,
    }
