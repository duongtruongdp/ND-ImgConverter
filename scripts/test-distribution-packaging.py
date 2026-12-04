#!/usr/bin/env python3
import hashlib
import importlib.util
import json
import tempfile
import zipfile
from pathlib import Path
from types import SimpleNamespace

MODULE_PATH = Path(__file__).with_name("package-distribution.py")
SPEC = importlib.util.spec_from_file_location("package_distribution", MODULE_PATH)
assert SPEC and SPEC.loader
package_distribution = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(package_distribution)


def main() -> None:
    repo = Path(__file__).resolve().parents[1]
    package_distribution.verify_document_assets()
    assert hashlib.sha256((repo / "assets/distribution/donation/vpbank-qr-clean.png").read_bytes()).hexdigest() == package_distribution.DONATION_ASSETS["vpbank"]["sha256"]
    assert hashlib.sha256((repo / "assets/distribution/donation/momo-qr.png").read_bytes()).hexdigest() == package_distribution.DONATION_ASSETS["momo"]["sha256"]
    for name, expected in package_distribution.ORIGINAL_DONATION_ASSET_HASHES.items():
        assert hashlib.sha256((repo / f"assets/distribution/donation/{name}-qr.png").read_bytes()).hexdigest() == expected
    locked = json.loads((repo / "scripts/release-candidate-artifacts.json").read_text(encoding="utf-8"))
    assert locked["originalWorkflowRunId"] == "47351841765"
    assert locked["applicationSourceSha"] == "ba7a151480fd7397816a97354615c01631bc28af"
    assert locked["arm64"]["artifactId"] == "15853089716"
    assert locked["intel"]["artifactId"] == "15853295174"
    assert locked["windows"]["artifactId"] == "15852822085"
    specs = package_distribution.PLATFORMS
    with tempfile.TemporaryDirectory(prefix="nd-packaging-test-") as temp:
        root = Path(temp)
        artifacts = root / "artifacts"
        expected = {}
        artifact_ids = {}
        for index, (key, spec) in enumerate(specs.items(), start=1):
            name = f"fixture-{key}"
            artifact_root = artifacts / name
            artifact_root.mkdir(parents=True)
            payload = (f"fixture installer {key} {index}\n").encode()
            installer = artifact_root / spec["installer"]
            installer.write_bytes(payload)
            (artifact_root / "BUILD-METADATA.txt").write_text(
                f"target={spec['target']}\ncommit=fixture-source\n", encoding="utf-8"
            )
            expected[key] = {"bytes": len(payload), "sha256": hashlib.sha256(payload).hexdigest()}
            artifact_ids[key] = {"name": name, "artifactId": f"fixture-{index}"}

        expected_file = root / "expected.json"
        expected_file.write_text(json.dumps(expected), encoding="utf-8")
        ids_file = root / "ids.json"
        ids_file.write_text(json.dumps(artifact_ids), encoding="utf-8")
        args = SimpleNamespace(
            artifacts_root=str(artifacts),
            output_dir=str(root / "output"),
            expected_json=str(expected_file),
            artifact_ids_json=str(ids_file),
            application_source_sha="fixture-source",
            packaging_source_sha="fixture-packaging",
            original_run_id="fixture-run",
        )
        package_distribution.package(args)
        output = root / "output"
        assert (output / "SHA256SUMS").is_file()
        assert (output / "RELEASE-CANDIDATE-INVENTORY.json").is_file()
        for key, spec in specs.items():
            with zipfile.ZipFile(output / spec["zip"]) as archive:
                top_level = {name.split("/", 1)[0] for name in archive.namelist()}
                assert top_level == {spec["installer"], "Installation Guide.pdf", "LICENSE.txt", "Third-party Licenses"}
                assert archive.read(spec["installer"]) == (output / "raw" / spec["installer"]).read_bytes()
        licenses = [(output / spec["zip"]).read_bytes() for spec in specs.values()]
        assert all(licenses)
        print("distribution packaging fixture: PASS")


if __name__ == "__main__":
    main()
