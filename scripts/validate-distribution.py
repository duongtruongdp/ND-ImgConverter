#!/usr/bin/env python3
"""Deterministic validation for release-candidate PDFs and distribution ZIPs."""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import re
import shutil
import subprocess
import sys
import unicodedata
import zipfile
from pathlib import Path
from typing import Any

from pypdf import PdfReader


MODULE_PATH = Path(__file__).with_name("package-distribution.py")
SPEC = importlib.util.spec_from_file_location("package_distribution", MODULE_PATH)
assert SPEC and SPEC.loader
package_distribution = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(package_distribution)

TOOLS = ("pdfinfo", "pdftotext", "pdftoppm", "zbarimg")
EXPECTED_LINKS = (
    "https://duongtruongdp.net",
    "https://github.com/duongtruongdp/ND-ImgConverter",
    "https://www.facebook.com/nhatduong.truongnguyen",
)
MAC_COMMAND = 'sudo xattr -cr "/Applications/ND Image Converter.app"'


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def normalize(value: str) -> str:
    value = unicodedata.normalize("NFKC", value)
    return " ".join(value.split())


def parse_pdfinfo(output: str, key: str) -> str:
    match = re.search(rf"^{re.escape(key)}:\s*(.+)$", output, re.MULTILINE)
    return match.group(1).strip() if match else "<missing>"


def tool_result(args: list[str], timeout: int = 120) -> dict[str, Any]:
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=timeout, check=False)
    except FileNotFoundError as exc:
        return {"args": args, "exit_status": None, "stdout": "", "stderr": str(exc)}
    except subprocess.TimeoutExpired as exc:
        return {
            "args": args,
            "exit_status": None,
            "stdout": exc.stdout or "",
            "stderr": f"timeout after {timeout}s",
        }
    return {
        "args": args,
        "exit_status": result.returncode,
        "stdout": result.stdout,
        "stderr": result.stderr,
    }


class ValidationReport:
    def __init__(self, diagnostics_dir: Path):
        self.records: list[dict[str, Any]] = []
        self.diagnostics_dir = diagnostics_dir
        diagnostics_dir.mkdir(parents=True, exist_ok=True)

    def add(
        self,
        platform: str,
        artifact: str,
        assertion_id: str,
        description: str,
        expected: Any,
        actual: Any,
        status: str,
        page: int | None = None,
        exit_status: int | None = None,
        diagnostic: str = "",
    ) -> None:
        record = {
            "platform": platform,
            "artifact": artifact,
            "page": page,
            "assertionId": assertion_id,
            "description": description,
            "expected": expected,
            "actual": actual,
            "status": status,
            "toolExitStatus": exit_status,
            "diagnostic": diagnostic[:1200],
        }
        self.records.append(record)
        location = f"{platform} | {assertion_id}"
        if page is not None:
            location += f" | page {page}"
        print(f"[{status}] {location}: expected={expected!r} actual={actual!r}")
        if status == "FAIL" and diagnostic:
            print(f"       diagnostic: {diagnostic[:600]}")

    def write(self, output: Path, tool_versions: dict[str, str]) -> None:
        failures = [record for record in self.records if record["status"] == "FAIL"]
        payload = {
            "schemaVersion": 1,
            "overall": "FAIL" if failures else "PASS",
            "toolVersions": tool_versions,
            "assertions": self.records,
        }
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


class DistributionValidator:
    def __init__(self, repo: Path, report: ValidationReport, render_dir: Path, dpi: int):
        self.repo = repo
        self.report = report
        self.render_dir = render_dir
        self.dpi = dpi
        self.tool_versions: dict[str, str] = {}
        self.expected_qr: list[str] | None = None

    def check_dependencies(self) -> bool:
        available = True
        for tool in TOOLS:
            path = shutil.which(tool)
            if not path:
                available = False
                self.report.add("all", tool, "DEPENDENCY", "Required validation tool is installed", "available", "missing", "FAIL")
                continue
            result = tool_result([tool, "-v"], timeout=20)
            version = (result["stdout"] + result["stderr"]).strip().splitlines()
            self.tool_versions[tool] = version[0] if version else path
            self.report.add("all", tool, "DEPENDENCY", "Required validation tool is installed", "available", path, "PASS", exit_status=result["exit_status"])
        try:
            self.tool_versions["pypdf"] = __import__("pypdf").__version__
            self.report.add("all", "python", "DEPENDENCY_PYPDF", "PDF annotation parser is installed", "available", self.tool_versions["pypdf"], "PASS")
        except Exception as exc:
            available = False
            self.report.add("all", "python", "DEPENDENCY_PYPDF", "PDF annotation parser is installed", "available", "missing", "FAIL", diagnostic=str(exc))
        return available

    def assertion(self, platform: str, artifact: str, assertion_id: str, description: str, expected: Any, actual: Any, page: int | None = None) -> bool:
        passed = actual == expected
        self.report.add(platform, artifact, assertion_id, description, expected, actual, "PASS" if passed else "FAIL", page=page)
        return passed

    def contains(self, platform: str, artifact: str, text: str, phrase: str, assertion_id: str, page: int | None = None) -> bool:
        actual = phrase if phrase in normalize(text) else "<not found>"
        return self.assertion(platform, artifact, assertion_id, "Required semantic text is present", phrase, actual, page)

    def absent(self, platform: str, artifact: str, text: str, phrase: str, assertion_id: str) -> bool:
        actual = "absent" if phrase not in normalize(text) else "present"
        return self.assertion(platform, artifact, assertion_id, "Inappropriate platform-specific text is absent", "absent", actual)

    def prepare_expected_qr(self) -> None:
        source_paths = [
            self.repo / "assets/distribution/donation/vpbank-qr-clean.png",
            self.repo / "assets/distribution/donation/momo-qr.png",
        ]
        decoded: list[str] = []
        for path in source_paths:
            result = tool_result(["zbarimg", "--raw", str(path)])
            payloads = self.decode_stdout(result["stdout"])
            ok = result["exit_status"] == 0 and len(payloads) == 1
            self.report.add("all", path.name, "QR_SOURCE_DECODE", "Approved QR source decodes exactly once", "one payload", payloads, "PASS" if ok else "FAIL", exit_status=result["exit_status"], diagnostic=result["stderr"])
            decoded.extend(payloads)
        self.expected_qr = sorted(decoded) if len(decoded) == 2 and len(set(decoded)) == 2 else None

    @staticmethod
    def decode_stdout(stdout: str) -> list[str]:
        values = []
        for line in stdout.splitlines():
            value = line.strip()
            if not value:
                continue
            if value.startswith("QR-Code:"):
                value = value.split(":", 1)[1]
            values.append(value)
        return values

    def validate_qr_page(self, platform: str, pdf_name: str, page: int, image: Path) -> None:
        if self.expected_qr is None:
            self.report.add(platform, pdf_name, "QR_PAGE_DECODE", "Rendered donation page contains both approved payloads", "two known payloads", "NOT_RUN: source QR decode failed", "NOT_RUN", page=page)
            return
        result = tool_result(["zbarimg", "--raw", str(image)])
        actual = sorted(self.decode_stdout(result["stdout"]))
        passed = result["exit_status"] == 0 and actual == self.expected_qr
        self.report.add(platform, pdf_name, "QR_PAGE_DECODE", "Rendered donation page contains both approved payloads", self.expected_qr, actual, "PASS" if passed else "FAIL", page=page, exit_status=result["exit_status"], diagnostic=result["stderr"])

    def validate_pdf(self, platform: str, pdf: Path, artifact: str) -> None:
        pdf_name = pdf.name
        info = tool_result(["pdfinfo", str(pdf)])
        if info["exit_status"] != 0:
            self.report.add(platform, artifact, "PDF_READABLE", "PDF metadata can be read", "exit status 0", info["exit_status"], "FAIL", diagnostic=info["stderr"])
            return
        self.report.add(platform, artifact, "PDF_READABLE", "PDF metadata can be read", 0, info["exit_status"], "PASS", exit_status=info["exit_status"])
        pages_text = parse_pdfinfo(info["stdout"], "Pages")
        self.assertion(platform, artifact, "PDF_PAGE_COUNT", "Accepted four-page structure", "4", pages_text)
        page_size = parse_pdfinfo(info["stdout"], "Page size")
        page_geometry_ok = page_size.startswith("595") and "841" in page_size
        self.report.add(platform, artifact, "PDF_PAGE_GEOMETRY", "A4 page geometry", "595 x 841 pts", page_size, "PASS" if page_geometry_ok else "FAIL")

        text_result = tool_result(["pdftotext", "-enc", "UTF-8", str(pdf), "-"])
        if text_result["exit_status"] != 0:
            self.report.add(platform, artifact, "PDF_TEXT_EXTRACT", "PDF text is extractable", 0, text_result["exit_status"], "FAIL", exit_status=text_result["exit_status"], diagnostic=text_result["stderr"])
            return
        text = text_result["stdout"]
        text_path = self.report.diagnostics_dir / "text" / f"{platform}-Installation-Guide.txt"
        text_path.parent.mkdir(parents=True, exist_ok=True)
        text_path.write_text(text, encoding="utf-8")
        self.report.add(platform, artifact, "PDF_TEXT_EXTRACT", "PDF text is extractable", "non-empty UTF-8 text", f"{len(text)} chars", "PASS", exit_status=text_result["exit_status"])

        try:
            reader = PdfReader(str(pdf))
            for index, page_obj in enumerate(reader.pages, start=1):
                page_text = page_obj.extract_text() or ""
                self.report.add(platform, artifact, "PDF_PAGE_CONTENT", "Each page contains readable content", "non-empty text", f"{len(page_text)} chars", "PASS" if page_text.strip() else "FAIL", page=index)
            links = []
            for page_obj in reader.pages:
                for annotation in page_obj.get("/Annots", []) or []:
                    obj = annotation.get_object()
                    action = obj.get("/A")
                    if action and action.get("/URI"):
                        links.append(str(action["/URI"]))
            for url in EXPECTED_LINKS:
                self.report.add(platform, artifact, "PDF_LINK_ANNOTATION", "Required support link has a PDF URI annotation", url, url if url in links else "<missing>", "PASS" if url in links else "FAIL")
        except Exception as exc:
            self.report.add(platform, artifact, "PDF_LINK_ANNOTATION", "PDF annotations can be inspected", "readable annotations", "parser error", "FAIL", diagnostic=str(exc))

        spec = package_distribution.PLATFORMS[platform]
        required = [
            ("APP_NAME", "ND Image Converter"),
            ("VERSION", "0.9.2"),
            ("INSTALLER_FILENAME", spec["installer"]),
            ("AUTHOR", "Trương Nguyễn Nhật Dương"),
            ("VPBANK_ACCOUNT", "155917962"),
            ("MOMO_PHONE", "0934121362"),
            ("RECIPIENT", "TRUONG NGUYEN NHAT DUONG"),
            ("VI_SUPPORT", "Hỗ trợ & góp ý"),
            ("EN_SUPPORT", "Support & Feedback"),
            ("VI_DONATION", "Ủng hộ tác giả"),
            ("EN_DONATION", "Support My Work"),
        ]
        for assertion_id, phrase in required:
            self.contains(platform, artifact, text, phrase, assertion_id)
        if platform in {"arm64", "intel"}:
            for assertion_id, phrase in [("SHA256SUMS_REFERENCE", "SHA256SUMS"), ("MAC_COMMAND", MAC_COMMAND), ("MAC_OPEN_ANYWAY", "Open Anyway"), ("MAC_PRIVACY", "Privacy & Security")]:
                self.contains(platform, artifact, text, phrase, assertion_id)
        else:
            for assertion_id, phrase in [
                ("WINDOWS_WARNING", "Windows protected your PC"),
                ("WINDOWS_MORE_INFO", "More info"),
                ("WINDOWS_RUN_ANYWAY", "Run anyway"),
                ("WINDOWS_ADMIN", "Run as administrator"),
                ("WINDOWS_ADMIN_CONDITIONAL_VI", "Nếu gặp lỗi liên quan đến quyền truy cập khi cài đặt"),
                ("WINDOWS_ADMIN_CONDITIONAL_EN", "If you encounter permission-related errors during installation"),
            ]:
                self.contains(platform, artifact, text, phrase, assertion_id)
            normalized_text = normalize(text)
            admin_phrase = "Run as administrator"
            admin_positions = [match.start() for match in re.finditer(re.escape(admin_phrase), normalized_text)]
            vi_position = normalized_text.find("Nếu gặp lỗi liên quan đến quyền truy cập khi cài đặt")
            en_position = normalized_text.find("If you encounter permission-related errors during installation")
            ordered = len(admin_positions) == 2 and vi_position < admin_positions[0] < en_position < admin_positions[1]
            self.report.add(
                platform,
                artifact,
                "WINDOWS_ADMIN_OPTIONAL",
                "Administrator guidance follows conditional permission-error wording in both language sections",
                "VI condition -> VI action -> EN condition -> EN action",
                "ordered" if ordered else {"adminPositions": admin_positions, "viPosition": vi_position, "enPosition": en_position},
                "PASS" if ordered else "FAIL",
            )
            for assertion_id, phrase in [("WINDOWS_NO_GATEKEEPER", "Gatekeeper"), ("WINDOWS_NO_HOMEBREW", "Homebrew"), ("WINDOWS_NO_XATTR", "xattr")]:
                self.absent(platform, artifact, text, phrase, assertion_id)

        render_root = self.render_dir / platform
        render_root.mkdir(parents=True, exist_ok=True)
        prefix = render_root / platform
        render = tool_result(["pdftoppm", "-png", "-r", str(self.dpi), str(pdf), str(prefix)], timeout=180)
        rendered = sorted(render_root.glob(f"{platform}-*.png"))
        self.report.add(platform, artifact, "PDF_RENDER", "All PDF pages render to PNG", 4, len(rendered), "PASS" if render["exit_status"] == 0 and len(rendered) == 4 else "FAIL", exit_status=render["exit_status"], diagnostic=render["stderr"])
        diagnostic_render = self.report.diagnostics_dir / "renders" / platform
        diagnostic_render.mkdir(parents=True, exist_ok=True)
        for image in rendered:
            shutil.copy2(image, diagnostic_render / image.name)
        if len(rendered) >= 4:
            self.validate_qr_page(platform, pdf_name, 2, render_root / f"{platform}-2.png")
            self.validate_qr_page(platform, pdf_name, 4, render_root / f"{platform}-4.png")

    def validate_zip(self, platform: str, zip_path: Path, zip_root: Path) -> Path | None:
        spec = package_distribution.PLATFORMS[platform]
        artifact = zip_path.name
        try:
            with zipfile.ZipFile(zip_path) as archive:
                bad = archive.testzip()
                self.report.add(platform, artifact, "ZIP_INTEGRITY", "Distribution ZIP is readable", None, bad or "OK", "PASS" if bad is None else "FAIL")
                names = archive.namelist()
                unsafe = [name for name in names if name.startswith("/") or ".." in Path(name).parts or name.startswith("__MACOSX/") or name.endswith("/.DS_Store")]
                self.report.add(platform, artifact, "ZIP_SAFE_PATHS", "ZIP contains no unsafe or unwanted paths", [], unsafe, "PASS" if not unsafe else "FAIL")
                expected_names = {spec["installer"], "Installation Guide.pdf", "LICENSE.txt", "Third-party Licenses"}
                top_level = {name.split("/", 1)[0] for name in names}
                self.report.add(platform, artifact, "ZIP_STRUCTURE", "ZIP preserves the approved top-level structure", sorted(expected_names), sorted(top_level), "PASS" if top_level == expected_names else "FAIL")
                pdf_path = self.report.diagnostics_dir / "pdfs" / f"{platform}-Installation-Guide.pdf"
                pdf_path.parent.mkdir(parents=True, exist_ok=True)
                pdf_path.write_bytes(archive.read("Installation Guide.pdf"))
                self.render_dir.mkdir(parents=True, exist_ok=True)
                (self.render_dir / f"{platform}-Installation-Guide.pdf").write_bytes(pdf_path.read_bytes())
                raw_path = zip_root / "raw" / spec["installer"]
                if raw_path.is_file():
                    embedded = archive.read(spec["installer"])
                    raw = raw_path.read_bytes()
                    self.report.add(platform, artifact, "EMBEDDED_INSTALLER_EQUALITY", "Embedded installer equals the verified raw installer", sha256(raw_path), sha256_bytes(embedded), "PASS" if embedded == raw else "FAIL")
                else:
                    self.report.add(platform, artifact, "EMBEDDED_INSTALLER_EQUALITY", "Verified raw installer is available for byte comparison", "raw installer present", "missing", "FAIL")
                return pdf_path
        except Exception as exc:
            self.report.add(platform, artifact, "ZIP_READABLE", "Distribution ZIP can be inspected", "readable ZIP", "error", "FAIL", diagnostic=str(exc))
            return None

    def validate_sha256sums(self, zip_root: Path) -> None:
        sums = zip_root / "SHA256SUMS"
        if not sums.is_file():
            self.report.add("all", "SHA256SUMS", "SHA256SUMS_PRESENT", "Final checksum inventory exists", "file", "missing", "FAIL")
            return
        entries = {}
        for line in sums.read_text(encoding="utf-8").splitlines():
            parts = line.split()
            if len(parts) >= 2:
                entries[parts[-1]] = parts[0]
        expected = []
        for spec in package_distribution.PLATFORMS.values():
            expected.extend([spec["installer"], spec["zip"]])
        self.report.add("all", "SHA256SUMS", "SHA256SUMS_ENTRIES", "Checksum inventory covers six final distribution assets", sorted(expected), sorted(entries), "PASS" if set(expected) == set(entries) else "FAIL")
        for filename, expected_hash in entries.items():
            path = zip_root / filename
            if not path.is_file():
                raw_candidate = zip_root / "raw" / filename
                if raw_candidate.is_file():
                    path = raw_candidate
            actual = sha256(path) if path.is_file() else "missing"
            self.report.add("all", filename, "SHA256SUMS_MATCH", "Recorded checksum matches actual artifact", expected_hash, actual, "PASS" if actual == expected_hash else "FAIL")


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo-root", default=str(Path(__file__).resolve().parents[1]))
    parser.add_argument("--pdf-dir", help="Directory containing standalone platform PDFs")
    parser.add_argument("--zip-dir", help="Directory containing final ZIPs and raw/ artifacts")
    parser.add_argument("--diagnostics-dir", required=True)
    parser.add_argument("--render-dir", required=True)
    parser.add_argument("--output-json", required=True)
    parser.add_argument("--render-dpi", type=int, default=144)
    parser.add_argument("--platform", choices=["arm64", "intel", "windows"], action="append")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    repo = Path(args.repo_root).resolve()
    diagnostics = Path(args.diagnostics_dir).resolve()
    render_dir = Path(args.render_dir).resolve()
    report = ValidationReport(diagnostics)
    validator = DistributionValidator(repo, report, render_dir, args.render_dpi)
    selected = args.platform or list(package_distribution.PLATFORMS)
    if not validator.check_dependencies():
        report.write(Path(args.output_json), validator.tool_versions)
        return 1
    try:
        package_distribution.verify_document_assets()
        for name, expected in package_distribution.ORIGINAL_DONATION_ASSET_HASHES.items():
            original = repo / "assets/distribution/donation" / f"{name}-qr.png"
            validator.assertion("all", original.name, "QR_SOURCE_HASH", "Original approved donation asset is unchanged", expected, sha256(original))
        validator.prepare_expected_qr()
    except Exception as exc:
        report.add("all", "donation-assets", "QR_SOURCE_ASSETS", "Approved donation assets are present and unchanged", "valid", "error", "FAIL", diagnostic=str(exc))

    for platform in selected:
        spec = package_distribution.PLATFORMS[platform]
        pdf_path: Path | None = None
        if args.zip_dir:
            zip_path = Path(args.zip_dir) / spec["zip"]
            if zip_path.is_file():
                pdf_path = validator.validate_zip(platform, zip_path, Path(args.zip_dir))
            else:
                report.add(platform, spec["zip"], "ZIP_PRESENT", "Platform distribution ZIP exists", "file", "missing", "FAIL")
        elif args.pdf_dir:
            candidate = Path(args.pdf_dir) / f"{platform}-Installation-Guide.pdf"
            if candidate.is_file():
                pdf_path = candidate
            else:
                report.add(platform, candidate.name, "PDF_PRESENT", "Standalone platform PDF exists", "file", "missing", "FAIL")
        else:
            report.add(platform, "input", "INPUT_PRESENT", "A PDF or ZIP input directory is provided", "--pdf-dir or --zip-dir", "missing", "FAIL")
        if pdf_path:
            validator.validate_pdf(platform, pdf_path, pdf_path.name)
    if args.zip_dir:
        validator.validate_sha256sums(Path(args.zip_dir))

    output = Path(args.output_json)
    report.write(output, validator.tool_versions)
    failures = [record for record in report.records if record["status"] == "FAIL"]
    print(f"Validation summary: {len(report.records) - len(failures)} passed, {len(failures)} failed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
