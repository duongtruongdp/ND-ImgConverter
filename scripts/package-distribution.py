#!/usr/bin/env python3
"""Build and validate the v0.9.2 distribution packages from existing CI installers."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import shutil
import sys
import tempfile
from pathlib import Path, PurePosixPath
from zipfile import ZIP_DEFLATED, ZipFile

from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer

REPO = Path(__file__).resolve().parents[1]
VERSION = "0.9.2"
EXPECTED_TOP_LEVEL = {"Installation Guide.pdf", "LICENSE.txt", "Third-party Licenses"}

PLATFORMS = {
    "arm64": {
        "label": "macOS Apple Silicon",
        "architecture": "ARM64",
        "target": "aarch64-apple-darwin",
        "installer": f"ND-Image-Converter_{VERSION}_macos-arm64.dmg",
        "zip": f"ND-Image-Converter_{VERSION}_MacOS.zip",
    },
    "intel": {
        "label": "macOS Intel",
        "architecture": "x86_64",
        "target": "x86_64-apple-darwin",
        "installer": f"ND-Image-Converter_{VERSION}_macos-x64.dmg",
        "zip": f"ND-Image-Converter_{VERSION}_macos-intel.zip",
    },
    "windows": {
        "label": "Windows",
        "architecture": "x86_64",
        "target": "x86_64-pc-windows-msvc",
        "installer": f"ND-Image-Converter_{VERSION}_windows-x64-setup.exe",
        "zip": f"ND-Image-Converter_{VERSION}_windows-x64.zip",
    },
}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def parse_metadata(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if "=" in line:
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip()
    return values


def find_unique(root: Path, filename: str) -> Path:
    matches = sorted(path for path in root.rglob(filename) if path.is_file())
    if len(matches) != 1:
        raise RuntimeError(f"Expected exactly one {filename} under {root}, found {len(matches)}")
    return matches[0]


def verify_installer(path: Path, spec: dict, expected_size: int, expected_hash: str, source_sha: str) -> dict:
    if path.stat().st_size != expected_size:
        raise RuntimeError(f"{spec['installer']}: size mismatch")
    actual_hash = sha256(path)
    if actual_hash.lower() != expected_hash.lower():
        raise RuntimeError(f"{spec['installer']}: SHA-256 mismatch ({actual_hash})")
    if path.name != spec["installer"]:
        raise RuntimeError(f"Unexpected installer filename: {path.name}")
    return {
        "filename": path.name,
        "platform": spec["label"],
        "architecture": spec["architecture"],
        "target": spec["target"],
        "bytes": path.stat().st_size,
        "sha256": actual_hash,
        "sourceSha": source_sha,
    }


def choose_font() -> Path:
    candidates = [
        os.environ.get("ND_PACKAGING_FONT", ""),
        "/System/Library/Fonts/Supplemental/Verdana.ttf",
        "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        r"C:\Windows\Fonts\arial.ttf",
    ]
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            return Path(candidate)
    raise RuntimeError("No Unicode TTF font was found for Vietnamese PDF generation")


def generate_pdf(path: Path, spec: dict, installer: str) -> None:
    font_path = choose_font()
    font_name = "NDPackagingFont"
    pdfmetrics.registerFont(TTFont(font_name, str(font_path)))
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(name="NDTitle", parent=styles["Title"], fontName=font_name, fontSize=18, leading=23, alignment=TA_CENTER, textColor="#1769aa", spaceAfter=10))
    styles.add(ParagraphStyle(name="NDHeading", parent=styles["Heading2"], fontName=font_name, fontSize=12, leading=16, spaceBefore=8, spaceAfter=4))
    styles.add(ParagraphStyle(name="NDBody", parent=styles["BodyText"], fontName=font_name, fontSize=9.5, leading=13, spaceAfter=4))
    doc = SimpleDocTemplate(str(path), pagesize=A4, rightMargin=18 * mm, leftMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm)
    story = []
    windows = spec["target"] == "x86_64-pc-windows-msvc"
    if windows:
        vi_install = "<b>Cài đặt:</b> Tải đúng installer Windows x64 và kiểm tra SHA-256 trong SHA256SUMS. Chạy installer và làm theo các bước; chỉ cấp quyền administrator khi Windows yêu cầu."
        vi_first = "<b>Lần chạy đầu:</b> Nếu SmartScreen cảnh báo, chỉ tiếp tục sau khi đã kiểm tra nguồn chính thức, checksum và publisher. Không tắt SmartScreen hoặc Defender trên toàn hệ thống."
        vi_updates = "<b>Cập nhật:</b> Mở About → Application Updates → Check for Updates. Homebrew không áp dụng cho bản Windows."
        vi_uninstall = "<b>Gỡ cài đặt:</b> Dùng Apps/Installed apps hoặc uninstaller của Windows. Không xóa media và dữ liệu người dùng ngoài ý muốn."
        en_install = "<b>Install:</b> Choose the Windows x64 installer and verify SHA-256 in SHA256SUMS. Run the installer and follow its steps; administrator permission is only needed when Windows requests it."
        en_first = "<b>First launch:</b> If SmartScreen displays a warning, continue only after verifying the official source, checksum and publisher. Do not disable SmartScreen or Defender globally."
        en_updates = "<b>Updates:</b> Open About → Application Updates → Check for Updates. Homebrew does not apply to the Windows distribution."
        en_uninstall = "<b>Uninstall:</b> Use Windows Apps/Installed apps or the application uninstaller. Do not remove user media or application data unnecessarily."
    else:
        vi_install = "<b>Cài đặt:</b> Tải đúng DMG cho kiến trúc máy và kiểm tra SHA-256 trong SHA256SUMS. Mở DMG rồi kéo ứng dụng vào Applications."
        vi_first = "<b>Lần chạy đầu:</b> Nếu macOS cảnh báo, chỉ tiếp tục sau khi đã kiểm tra nguồn chính thức, checksum và publisher. Không tắt Gatekeeper trên toàn hệ thống. Bản macOS này không có Developer ID notarization."
        vi_updates = "<b>Cập nhật:</b> Mở About → Application Updates → Check for Updates. Homebrew chỉ dùng sau khi Cask Stable tương ứng được công bố chính thức: brew install --cask duongtruongdp/tap/nd-image-converter hoặc brew upgrade --cask nd-image-converter."
        vi_uninstall = "<b>Gỡ cài đặt:</b> Xóa ứng dụng khỏi Applications. Không xóa media và dữ liệu người dùng ngoài ý muốn."
        en_install = "<b>Install:</b> Choose the DMG matching your Mac architecture and verify SHA-256 in SHA256SUMS. Open the DMG and drag the app to Applications."
        en_first = "<b>First launch:</b> If macOS displays a warning, continue only after verifying the official source, checksum and publisher. Do not disable Gatekeeper globally. This macOS build is not Developer ID notarized."
        en_updates = "<b>Updates:</b> Open About → Application Updates → Check for Updates. Homebrew is supported only after the matching Stable Cask is officially published: brew install --cask duongtruongdp/tap/nd-image-converter or brew upgrade --cask nd-image-converter."
        en_uninstall = "<b>Uninstall:</b> Remove the app from Applications. Do not remove user media or application data unnecessarily."
    sections = [
        ("TIẾNG VIỆT", [
            f"<b>ND Image Converter v{VERSION}</b> — {spec['label']} ({spec['architecture']})",
            f"<b>File cài đặt:</b> {installer}",
            vi_install,
            vi_first,
            vi_updates,
            vi_uninstall,
            "<b>Xử lý sự cố:</b> Kiểm tra kiến trúc, checksum, quyền thư mục output và Media Engines. Không cần cài FFmpeg, yt-dlp hoặc gallery-dl riêng cho bản phân phối này.",
            "<b>Nguồn:</b> https://github.com/duongtruongdp/ND-ImgConverter<br/><b>Hỗ trợ:</b> https://www.facebook.com/nhatduong.truongnguyen<br/><b>Tác giả:</b> Trương Nguyễn Nhật Dương",
        ]),
        ("ENGLISH", [
            f"<b>ND Image Converter v{VERSION}</b> — {spec['label']} ({spec['architecture']})",
            f"<b>Installer:</b> {installer}",
            en_install,
            en_first,
            en_updates,
            en_uninstall,
            "<b>Troubleshooting:</b> Confirm architecture and checksum, check output-folder permissions and Media Engines diagnostics. No separate FFmpeg, yt-dlp or gallery-dl installation is required.",
            "<b>Source:</b> https://github.com/duongtruongdp/ND-ImgConverter<br/><b>Support:</b> https://www.facebook.com/nhatduong.truongnguyen<br/><b>Author:</b> Trương Nguyễn Nhật Dương",
        ]),
    ]
    for index, (heading, paragraphs) in enumerate(sections):
        story.append(Paragraph(heading, styles["NDTitle"]))
        for paragraph in paragraphs:
            story.append(Paragraph(paragraph, styles["NDBody"]))
            story.append(Spacer(1, 2))
        if index == 0:
            story.append(PageBreak())
    doc.build(story)


def generate_license(path: Path) -> None:
    guide = (REPO / "LICENSE-GUIDE.txt").read_text(encoding="utf-8")
    vietnamese = (REPO / "LICENSE-VI.txt").read_text(encoding="utf-8")
    authoritative = (REPO / "LICENSE").read_text(encoding="utf-8")
    content = (
        "ND IMAGE CONVERTER v0.9.2\n"
        "Copyright © Trương Nguyễn Nhật Dương\n"
        "Application license: GPL-3.0-only\n\n"
        "===== GIẢI THÍCH TIẾNG VIỆT (KHÔNG CÓ GIÁ TRỊ ƯU TIÊN) =====\n"
        + guide + "\n\n" + vietnamese + "\n\n"
        "===== ENGLISH LICENSE EXPLANATION =====\n"
        "ND Image Converter is distributed under GPL-3.0-only. The authoritative text follows.\n\n"
        "===== GNU GENERAL PUBLIC LICENSE VERSION 3 (AUTHORITATIVE TEXT) =====\n"
        + authoritative
    )
    path.write_text(content, encoding="utf-8")
    if not content.endswith(authoritative):
        raise RuntimeError("Authoritative GPL text was not preserved at the end of LICENSE.txt")


def copy_third_party(destination: Path) -> None:
    sources = [REPO / "THIRD-PARTY-NOTICES.txt", *sorted((REPO / "src-tauri/resources").glob("*.txt"))]
    seen: set[str] = set()
    for source in sources:
        if source.name in seen:
            continue
        seen.add(source.name)
        shutil.copy2(source, destination / source.name)


def safe_member(name: str) -> bool:
    path = PurePosixPath(name)
    return not path.is_absolute() and ".." not in path.parts and "\\" not in name


def validate_zip(path: Path, installer: Path) -> dict:
    with ZipFile(path) as archive:
        names = archive.namelist()
        if any(not safe_member(name) for name in names):
            raise RuntimeError(f"Unsafe ZIP member in {path.name}")
        top_level = {name.split("/", 1)[0] for name in names}
        expected = EXPECTED_TOP_LEVEL | {installer.name}
        if top_level != expected:
            raise RuntimeError(f"{path.name}: top-level entries {sorted(top_level)} != {sorted(expected)}")
        if names.count("Installation Guide.pdf") != 1 or names.count("LICENSE.txt") != 1:
            raise RuntimeError(f"{path.name}: missing or duplicate consolidated documents")
        embedded = archive.read(installer.name)
    if embedded != installer.read_bytes():
        raise RuntimeError(f"{path.name}: embedded installer differs from standalone installer")
    return {"filename": path.name, "bytes": path.stat().st_size, "sha256": sha256(path)}


def package(args: argparse.Namespace) -> dict:
    output = Path(args.output_dir).resolve()
    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True)
    raw_dir = output / "raw"
    raw_dir.mkdir()
    expected = json.loads(Path(args.expected_json).read_text(encoding="utf-8"))
    source_sha = args.application_source_sha
    artifact_ids = json.loads(Path(args.artifact_ids_json).read_text(encoding="utf-8"))
    final = []
    installers: dict[str, Path] = {}
    for key, spec in PLATFORMS.items():
        artifact_root = Path(args.artifacts_root) / artifact_ids[key]["name"]
        source_installer = find_unique(artifact_root, spec["installer"])
        metadata = find_unique(artifact_root, "BUILD-METADATA.txt")
        build_metadata = parse_metadata(metadata)
        if build_metadata.get("commit") != source_sha or build_metadata.get("target") != spec["target"]:
            raise RuntimeError(f"{key}: original build metadata does not match expected source/target")
        installer = raw_dir / spec["installer"]
        shutil.copy2(source_installer, installer)
        final.append(verify_installer(installer, spec, expected[key]["bytes"], expected[key]["sha256"], source_sha))
        installers[key] = installer

    license_path = output / "LICENSE.txt"
    generate_license(license_path)
    license_hash = sha256(license_path)
    zip_records = []
    with tempfile.TemporaryDirectory(prefix="nd-distribution-") as temp_dir:
        temp_root = Path(temp_dir)
        for key, spec in PLATFORMS.items():
            package_root = temp_root / key
            third_party = package_root / "Third-party Licenses"
            third_party.mkdir(parents=True)
            shutil.copy2(installers[key], package_root / spec["installer"])
            generate_pdf(package_root / "Installation Guide.pdf", spec, spec["installer"])
            shutil.copy2(license_path, package_root / "LICENSE.txt")
            copy_third_party(third_party)
            archive_path = output / spec["zip"]
            with ZipFile(archive_path, "w", ZIP_DEFLATED) as archive:
                for file in sorted(package_root.rglob("*")):
                    if file.is_file():
                        archive.write(file, file.relative_to(package_root).as_posix())
            zip_records.append(validate_zip(archive_path, installers[key]))

    if len({license_hash, *[sha256(output / "LICENSE.txt")]}) != 1:
        raise RuntimeError("Consolidated LICENSE.txt is not stable")
    for key in PLATFORMS:
        with ZipFile(output / PLATFORMS[key]["zip"]) as archive:
            if archive.read("LICENSE.txt") != license_path.read_bytes():
                raise RuntimeError("Distribution LICENSE.txt files are not byte-identical")

    final_artifacts = final + zip_records
    checksum_lines = [f"{item['sha256']}  {item['filename']}" for item in final_artifacts]
    checksums = output / "SHA256SUMS"
    checksums.write_text("\n".join(sorted(checksum_lines)) + "\n", encoding="utf-8")
    inventory = {
        "applicationSourceSha": source_sha,
        "packagingSourceSha": args.packaging_source_sha,
        "originalWorkflowRunId": args.original_run_id,
        "originalArtifactIds": artifact_ids,
        "artifacts": final_artifacts,
        "sha256sums": sha256(checksums),
        "signing": "unchanged CI installer signing status; no packaging re-signing",
    }
    (output / "RELEASE-CANDIDATE-INVENTORY.json").write_text(json.dumps(inventory, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(inventory, indent=2))
    return inventory


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--artifacts-root", required=True)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--expected-json", required=True)
    parser.add_argument("--artifact-ids-json", required=True)
    parser.add_argument("--application-source-sha", required=True)
    parser.add_argument("--packaging-source-sha", required=True)
    parser.add_argument("--original-run-id", required=True)
    return parser.parse_args()


if __name__ == "__main__":
    package(parse_args())
