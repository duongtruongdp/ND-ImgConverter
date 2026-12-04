#!/usr/bin/env python3
"""Focused unit checks for the structured distribution validator."""

from __future__ import annotations

import importlib.util
import tempfile
from pathlib import Path


MODULE_PATH = Path(__file__).with_name("validate-distribution.py")
SPEC = importlib.util.spec_from_file_location("validate_distribution", MODULE_PATH)
assert SPEC and SPEC.loader
validator = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(validator)


def main() -> None:
    assert validator.normalize("  Hỗ trợ\n  & góp ý  ") == "Hỗ trợ & góp ý"
    assert validator.parse_pdfinfo("Pages:           4\nPage size:       595.276 x 841.89 pts (A4)\n", "Pages") == "4"
    assert validator.parse_pdfinfo("Pages:           4\n", "Page size") == "<missing>"
    assert validator.DistributionValidator.decode_stdout("payload-b\nQR-Code:payload-a\n") == ["payload-b", "payload-a"]

    with tempfile.TemporaryDirectory(prefix="nd-validation-test-") as temp:
        report = validator.ValidationReport(Path(temp) / "diagnostics")
        instance = validator.DistributionValidator(Path(temp), report, Path(temp) / "renders", 144)
        assert instance.contains("windows", "fixture.pdf", "Windows protected your PC", "Windows protected your PC", "WINDOWS_WARNING")
        assert instance.absent("windows", "fixture.pdf", "Windows protected your PC", "Gatekeeper", "WINDOWS_NO_GATEKEEPER")
        assert not instance.contains("windows", "fixture.pdf", "Windows protected your PC", "Run as administrator", "WINDOWS_ADMIN")
        failures = [record for record in report.records if record["status"] == "FAIL"]
        assert len(failures) == 1 and failures[0]["assertionId"] == "WINDOWS_ADMIN"
    print("distribution validation unit tests: PASS")


if __name__ == "__main__":
    main()
