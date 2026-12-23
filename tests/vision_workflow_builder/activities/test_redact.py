"""Tests for vision_workflow_builder.activities.redact."""

from pathlib import Path

from vision_workflow_builder.activities.redact import log_tail, mask_secrets, mask_value, out_of_memory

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
