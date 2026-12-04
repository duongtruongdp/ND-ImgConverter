#!/usr/bin/env python3
"""Build and validate the v0.9.2 distribution packages from existing CI installers."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import tempfile
from pathlib import Path, PurePosixPath
from zipfile import ZIP_DEFLATED, ZipFile

from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.utils import ImageReader
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as pdf_canvas
from reportlab.platypus import Paragraph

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

APP_ICON = REPO / "src-tauri/icons/icon.png"
DONATION_ASSETS = {
    "vpbank": {
        "path": REPO / "assets/distribution/donation/vpbank-qr.png",
        "sha256": "298a074afd8f87575f5fb315e81a7a2e8cb5d2cff218217aa1e28cc16d7faa7d",
    },
    "momo": {
        "path": REPO / "assets/distribution/donation/momo-qr.png",
        "sha256": "aa313f45068a5b540630661d212ca556b3648bb207d3ab1f05de343e4cdd4409",
    },
}

BLUE = HexColor("#1769aa")
TEXT = HexColor("#202124")
MUTED = HexColor("#5f718d")
LINE = HexColor("#d9dee5")
LIGHT = HexColor("#f1f4f7")
PAGE_WIDTH, PAGE_HEIGHT = A4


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


def choose_bold_font() -> Path:
    candidates = [
        "/System/Library/Fonts/Supplemental/Verdana Bold.ttf",
        "/System/Library/Fonts/Supplemental/Arial Unicode Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        r"C:\Windows\Fonts\arialbd.ttf",
    ]
    for candidate in candidates:
        if Path(candidate).is_file():
            return Path(candidate)
    return choose_font()


def register_document_fonts() -> tuple[str, str]:
    regular = "NDPackagingFont"
    bold = "NDPackagingFont-Bold"
    pdfmetrics.registerFont(TTFont(regular, str(choose_font())))
    pdfmetrics.registerFont(TTFont(bold, str(choose_bold_font())))
    return regular, bold


def document_styles(font_name: str, bold_name: str) -> dict[str, ParagraphStyle]:
    styles = getSampleStyleSheet()
    return {
        "body": ParagraphStyle("NDBody", parent=styles["BodyText"], fontName=font_name, fontSize=9.4, leading=12.5, textColor=TEXT, spaceAfter=0),
        "small": ParagraphStyle("NDSmall", parent=styles["BodyText"], fontName=font_name, fontSize=8.2, leading=10.5, textColor=MUTED, spaceAfter=0),
        "bold": ParagraphStyle("NDBold", parent=styles["BodyText"], fontName=bold_name, fontSize=9.4, leading=12.5, textColor=TEXT, spaceAfter=0),
        "links": ParagraphStyle("NDLinks", parent=styles["BodyText"], fontName=font_name, fontSize=8.6, leading=11, textColor=BLUE, spaceAfter=0),
    }


def draw_paragraph(c: pdf_canvas.Canvas, text: str, x: float, top: float, width: float, style: ParagraphStyle) -> float:
    paragraph = Paragraph(text, style)
    _, height = paragraph.wrap(width, PAGE_HEIGHT)
    paragraph.drawOn(c, x, top - height)
    return top - height


def draw_header(c: pdf_canvas.Canvas, spec: dict, page_language: str, font_name: str, bold_name: str) -> None:
    icon_size = 52
    c.drawImage(ImageReader(str(APP_ICON)), 42, PAGE_HEIGHT - 83, icon_size, icon_size, preserveAspectRatio=True, mask="auto")
    c.setFillColor(TEXT)
    c.setFont(bold_name, 20)
    c.drawString(108, PAGE_HEIGHT - 48, "ND Image Converter")
    c.setFillColor(MUTED)
    c.setFont(font_name, 10.5)
    c.drawString(108, PAGE_HEIGHT - 66, f"v{VERSION} · {spec['label']} ({spec['architecture']})")
    c.setStrokeColor(LINE)
    c.setLineWidth(1)
    c.line(42, PAGE_HEIGHT - 99, PAGE_WIDTH - 42, PAGE_HEIGHT - 99)
    c.setFillColor(BLUE)
    c.setFont(bold_name, 8.5)
    c.drawRightString(PAGE_WIDTH - 42, PAGE_HEIGHT - 48, page_language)


def draw_section_heading(c: pdf_canvas.Canvas, text: str, x: float, y: float, font_name: str, bold_name: str, size: float = 15) -> float:
    c.setFillColor(TEXT)
    c.setFont(bold_name, size)
    c.drawString(x, y, text)
    return y - size - 8


def draw_step(c: pdf_canvas.Canvas, number: int, text: str, x: float, y: float, font_name: str, bold_name: str) -> None:
    c.setFillColor(BLUE)
    c.circle(x + 9, y + 4, 9, fill=1, stroke=0)
    c.setFillColor(white)
    c.setFont(bold_name, 9)
    c.drawCentredString(x + 9, y + 1, str(number))
    c.setFillColor(TEXT)
    c.setFont(font_name, 10.6)
    c.drawString(x + 30, y, text)


def draw_command_block(c: pdf_canvas.Canvas, command: str, x: float, top: float, width: float, font_name: str) -> float:
    height = 27
    c.setFillColor(LIGHT)
    c.roundRect(x, top - height, width, height, 5, fill=1, stroke=0)
    c.setFillColor(TEXT)
    c.setFont("Courier", 9)
    c.drawString(x + 11, top - 17, command)
    return top - height


def draw_support(c: pdf_canvas.Canvas, language: str, top: float, x: float, width: float, font_name: str, bold_name: str, styles: dict[str, ParagraphStyle]) -> None:
    c.setStrokeColor(LINE)
    c.line(x, top, x + width, top)
    c.setFillColor(TEXT)
    c.setFont(bold_name, 13,)
    c.drawString(x, top - 18, "Hỗ trợ & góp ý" if language == "vi" else "Support & Feedback")
    message = (
        "Nếu bạn gặp lỗi trong quá trình cài đặt hoặc có bất kỳ góp ý nào cho ND Image Converter, cứ inbox cho mình nhé!<br/>Cảm ơn mọi người đã sử dụng."
        if language == "vi"
        else "If you encounter any installation issues or have feedback about ND Image Converter, feel free to send me a message!<br/>Thank you for using the app."
    )
    draw_paragraph(c, message, x, top - 35, width, styles["body"])
    c.setFillColor(TEXT)
    c.setFont(bold_name, 9.4)
    c.drawString(x, top - 82, ("Tác giả: Trương Nguyễn Nhật Dương" if language == "vi" else "Author: Trương Nguyễn Nhật Dương"))
    labels = ("Website", "Mã nguồn", "Facebook") if language == "vi" else ("Website", "Source Code", "Facebook")
    urls = ("https://duongtruongdp.net", "https://github.com/duongtruongdp/ND-ImgConverter", "https://www.facebook.com/nhatduong.truongnguyen")
    cursor = x
    c.setFont(font_name, 8.6)
    for index, (label, url) in enumerate(zip(labels, urls)):
        c.setFillColor(BLUE)
        c.drawString(cursor, top - 101, label)
        label_width = pdfmetrics.stringWidth(label, font_name, 8.6)
        c.linkURL(url, (cursor, top - 103, cursor + label_width, top - 91), relative=0)
        cursor += label_width + 10
        if index < 2:
            c.setFillColor(MUTED)
            c.drawString(cursor - 5, top - 101, "·")


def draw_donation(c: pdf_canvas.Canvas, language: str, top: float, x: float, width: float, font_name: str, bold_name: str, styles: dict[str, ParagraphStyle]) -> None:
    c.setStrokeColor(LINE)
    c.line(x, top, x + width, top)
    title = "Ủng hộ tác giả" if language == "vi" else "Support My Work"
    message = (
        "ND Image Converter là ứng dụng miễn phí và mã nguồn mở. Nếu ứng dụng hữu ích với bạn, bạn có thể ủng hộ mình để tiếp tục cải thiện ứng dụng."
        if language == "vi"
        else "ND Image Converter is free and open-source software. If you find it useful, consider supporting my work to help me improve the app."
    )
    c.setFillColor(TEXT)
    c.setFont(bold_name, 13)
    c.drawString(x, top - 18, title)
    draw_paragraph(c, message, x, top - 34, width, styles["small"])
    reminder = "Hoàn toàn tự nguyện. Ứng dụng luôn miễn phí." if language == "vi" else "Completely voluntary. The app is always free."
    c.setFillColor(MUTED)
    c.setFont(font_name, 7.8)
    c.drawCentredString(PAGE_WIDTH / 2, top - 54, reminder)
    qr_size = 88
    qr_bottom = top - 145
    columns = ((x + width * 0.25, "VPBank", "STK: 155917962"), (x + width * 0.75, "MoMo", "0934121362"))
    for center, bank, account in columns:
        qr_path = DONATION_ASSETS[bank.lower()]["path"]
        c.drawImage(ImageReader(str(qr_path)), center - qr_size / 2, qr_bottom, qr_size, qr_size, preserveAspectRatio=True, mask="auto")
        c.setFillColor(TEXT)
        c.setFont(bold_name, 9.2)
        c.drawCentredString(center, qr_bottom - 11, bank)
        c.setFont(font_name, 7.3)
        c.drawCentredString(center, qr_bottom - 22, account)
        c.drawCentredString(center, qr_bottom - 32, "TRUONG NGUYEN NHAT DUONG")
    c.setFillColor(MUTED)
    c.setFont(font_name, 7.3)
    c.drawCentredString(PAGE_WIDTH / 2, top - 184, "Vui lòng kiểm tra đúng tên người nhận trước khi chuyển khoản." if language == "vi" else "Please confirm the recipient name before transferring.")


def draw_footer(c: pdf_canvas.Canvas, page_number: int, font_name: str) -> None:
    c.setStrokeColor(LINE)
    c.line(42, 20, PAGE_WIDTH - 42, 20)
    c.setFillColor(MUTED)
    c.setFont(font_name, 8)
    c.drawString(42, 8, "Free & Open Source · GPL-3.0")
    c.drawRightString(PAGE_WIDTH - 42, 8, f"{page_number:02d} / 02")


def draw_platform_content(c: pdf_canvas.Canvas, spec: dict, language: str, installer: str, font_name: str, bold_name: str, styles: dict[str, ParagraphStyle]) -> None:
    vietnamese = language == "vi"
    windows = spec["target"] == "x86_64-pc-windows-msvc"
    draw_header(c, spec, "TIẾNG VIỆT" if vietnamese else "ENGLISH", font_name, bold_name)
    y = PAGE_HEIGHT - 126
    y = draw_section_heading(c, "Hướng dẫn cài đặt" if vietnamese else "Quick Start Guide", 42, y, font_name, bold_name, 19)
    c.setFillColor(MUTED)
    c.setFont(font_name, 8.3)
    c.drawString(42, y + 2, f"{'File cài đặt' if vietnamese else 'Installer'}: {installer}")
    y -= 17
    steps = (
        (["Mở file cài đặt .exe vừa tải về.", "Làm theo các bước hướng dẫn trên màn hình.", "Mở ND Image Converter từ Desktop hoặc Start Menu."] if windows else ["Mở file .dmg vừa tải về.", "Kéo ND Image Converter vào thư mục Applications.", "Mở ND Image Converter từ thư mục Applications."])
        if vietnamese
        else (["Open the downloaded .exe installer.", "Follow the steps shown on screen.", "Open ND Image Converter from the Desktop or Start Menu."] if windows else ["Open the downloaded .dmg file.", "Drag ND Image Converter to the Applications folder.", "Open ND Image Converter from Applications."])
    )
    for number, step in enumerate(steps, 1):
        draw_step(c, number, step, 48, y, font_name, bold_name)
        y -= 25

    y -= 7
    if windows:
        y = draw_section_heading(c, "Nếu Windows hiển thị cảnh báo" if vietnamese else "If Windows shows a warning", 42, y, font_name, bold_name, 13.5)
        warning = 'Windows có thể hiển thị thông báo "Windows protected your PC".' if vietnamese else 'Windows may display “Windows protected your PC”.'
        y = draw_paragraph(c, warning, 42, y, PAGE_WIDTH - 84, styles["body"]) - 10
        c.setFillColor(BLUE)
        c.roundRect(42, y - 52, PAGE_WIDTH - 84, 52, 6, fill=1, stroke=0)
        c.setFillColor(white)
        c.setFont(bold_name, 11.5)
        c.drawString(58, y - 20, "Windows protected your PC")
        c.setFont(bold_name, 9.6)
        c.drawString(58, y - 38, "More info" if not vietnamese else "More info")
        c.setFillColor(BLUE)
        c.roundRect(145, y - 45, 83, 22, 4, fill=0, stroke=0)
        c.setFillColor(white)
        c.setFont(bold_name, 9.2)
        c.drawString(157, y - 38, "Run anyway")
        y -= 67
        text = (
            "Nếu đã tải từ trang GitHub chính thức và xác minh file: nhấn More info, rồi Run anyway. Nếu Windows yêu cầu quyền cài đặt, chọn Yes. Không cần tắt Windows Defender hoặc SmartScreen trên toàn hệ thống."
            if vietnamese
            else "After downloading from the official GitHub page and verifying the file, select More info, then Run anyway. If Windows requests permission, select Yes. Do not disable Windows Defender or SmartScreen globally."
        )
        draw_paragraph(c, text, 42, y, PAGE_WIDTH - 84, styles["body"])
    else:
        y = draw_section_heading(c, "Nếu macOS không cho phép mở ứng dụng" if vietnamese else "If macOS does not allow the app to open", 42, y, font_name, bold_name, 12.5)
        intro = (
            'Do ứng dụng chưa được Apple notarize, macOS có thể hiển thị cảnh báo khi mở lần đầu. Chỉ tiếp tục nếu bạn đã tải từ <link href="https://github.com/duongtruongdp/ND-ImgConverter/releases" color="#1769aa"><u>trang GitHub chính thức</u></link> và kiểm tra checksum trong SHA256SUMS đi kèm.'
            if vietnamese
            else 'Because this app is not Apple-notarized, macOS may show a warning on first launch. Continue only after downloading from the <link href="https://github.com/duongtruongdp/ND-ImgConverter/releases" color="#1769aa"><u>official GitHub release page</u></link> and checking the included SHA256SUMS.'
        )
        y = draw_paragraph(c, intro, 42, y, PAGE_WIDTH - 84, styles["small"]) - 9
        c.setFillColor(TEXT)
        c.setFont(bold_name, 10.1)
        c.drawString(42, y, "Cách 1 — Không cần Terminal" if vietnamese else "Method 1 — No Terminal")
        y -= 14
        system_steps = (
            ["Mở System Settings (Cài đặt hệ thống).", "Chọn Privacy & Security (Quyền riêng tư & Bảo mật).", "Cuộn xuống phần Security.", "Nhấn Open Anyway.", "Xác nhận mở ứng dụng."]
            if vietnamese
            else ["Open System Settings.", "Select Privacy & Security.", "Scroll to the Security section.", "Select Open Anyway.", "Confirm that you want to open the app."]
        )
        for index, step in enumerate(system_steps, 1):
            c.setFillColor(TEXT)
            c.setFont(font_name, 8.3)
            c.drawString(50, y, f"{index}. {step}")
            y -= 9
        c.setFillColor(TEXT)
        c.setFont(bold_name, 10.1)
        c.drawString(42, y - 2, "Cách 2 — Sử dụng Terminal" if vietnamese else "Method 2 — Terminal")
        y -= 16
        terminal_text = "Nếu cách trên không thành công:" if vietnamese else "If the steps above do not work:"
        y = draw_paragraph(c, terminal_text, 42, y, PAGE_WIDTH - 84, styles["small"]) - 4
        command = 'sudo xattr -cr "/Applications/ND Image Converter.app"'
        y = draw_command_block(c, command, 42, y, PAGE_WIDTH - 84, font_name) - 4
        note = (
            "Nhập mật khẩu đăng nhập nếu được yêu cầu; Terminal sẽ không hiển thị ký tự. Chỉ dùng lệnh này với ứng dụng chính thức đã xác minh."
            if vietnamese
            else "Enter your login password if asked; Terminal will not display the characters. Use this command only with the verified official app."
        )
        draw_paragraph(c, note, 42, y, PAGE_WIDTH - 84, styles["small"])

    draw_support(c, language, 345, 42, PAGE_WIDTH - 84, font_name, bold_name, styles)
    draw_donation(c, language, 225, 42, PAGE_WIDTH - 84, font_name, bold_name, styles)


def verify_document_assets() -> None:
    if not APP_ICON.is_file():
        raise RuntimeError(f"Official application icon is missing: {APP_ICON}")
    for name, entry in DONATION_ASSETS.items():
        path = entry["path"]
        if not path.is_file():
            raise RuntimeError(f"Donation asset is missing: {path}")
        actual = sha256(path)
        if actual != entry["sha256"]:
            raise RuntimeError(f"Donation asset changed: {name} ({actual})")


def generate_pdf(path: Path, spec: dict, installer: str) -> None:
    verify_document_assets()
    font_name, bold_name = register_document_fonts()
    styles = document_styles(font_name, bold_name)
    c = pdf_canvas.Canvas(str(path), pagesize=A4)
    for page_number, language in enumerate(("vi", "en"), 1):
        draw_platform_content(c, spec, language, installer, font_name, bold_name, styles)
        draw_footer(c, page_number, font_name)
        c.showPage()
    c.save()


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
