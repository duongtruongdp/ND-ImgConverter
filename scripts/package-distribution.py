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
from reportlab.lib.enums import TA_LEFT, TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as pdf_canvas
from reportlab.platypus import (
    BaseDocTemplate,
    Flowable,
    Frame,
    HRFlowable,
    Image as RLImage,
    KeepTogether,
    NextPageTemplate,
    PageBreak,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)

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
        "path": REPO / "assets/distribution/donation/vpbank-qr-clean.png",
        "sha256": "5bd4ef6fed0c03acbee5d10b613521fb6ef15c76d3b66980f7bee0ac1be18102",
    },
    "momo": {
        "path": REPO / "assets/distribution/donation/momo-qr.png",
        "sha256": "aa313f45068a5b540630661d212ca556b3648bb207d3ab1f05de343e4cdd4409",
    },
}
ORIGINAL_DONATION_ASSET_HASHES = {
    "vpbank": "298a074afd8f87575f5fb315e81a7a2e8cb5d2cff218217aa1e28cc16d7faa7d",
    "momo": "aa313f45068a5b540630661d212ca556b3648bb207d3ab1f05de343e4cdd4409",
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


def register_document_fonts() -> tuple[str, str, str]:
    regular = "NDPackagingFont"
    bold = "NDPackagingFont-Bold"
    symbols = "NDPackagingSymbols"
    pdfmetrics.registerFont(TTFont(regular, str(choose_font())))
    pdfmetrics.registerFont(TTFont(bold, str(choose_bold_font())))
    symbol_path = Path("/System/Library/Fonts/Apple Symbols.ttf")
    if symbol_path.is_file():
        pdfmetrics.registerFont(TTFont(symbols, str(symbol_path)))
    else:
        symbols = "Helvetica"
    return regular, bold, symbols


def document_styles(font_name: str, bold_name: str) -> dict[str, ParagraphStyle]:
    styles = getSampleStyleSheet()
    return {
        "title": ParagraphStyle("NDGuideTitle", parent=styles["Title"], fontName=bold_name, fontSize=21, leading=26, textColor=TEXT, alignment=TA_LEFT, spaceAfter=6),
        "section": ParagraphStyle("NDGuideSection", parent=styles["Heading2"], fontName=bold_name, fontSize=14, leading=19, textColor=TEXT, spaceBefore=0, spaceAfter=6),
        "subsection": ParagraphStyle("NDGuideSubsection", parent=styles["Heading3"], fontName=bold_name, fontSize=11.5, leading=16, textColor=BLUE, spaceBefore=8, spaceAfter=5),
        "body": ParagraphStyle("NDGuideBody", parent=styles["BodyText"], fontName=font_name, fontSize=10.5, leading=15, textColor=TEXT, spaceBefore=0, spaceAfter=7),
        "body_compact": ParagraphStyle("NDGuideBodyCompact", parent=styles["BodyText"], fontName=font_name, fontSize=10.5, leading=14, textColor=TEXT, spaceBefore=0, spaceAfter=5),
        "step": ParagraphStyle("NDGuideStep", parent=styles["BodyText"], fontName=font_name, fontSize=11, leading=16, textColor=TEXT, spaceBefore=0, spaceAfter=0),
        "metadata": ParagraphStyle("NDGuideMetadata", parent=styles["BodyText"], fontName=font_name, fontSize=9, leading=13, textColor=MUTED, spaceBefore=0, spaceAfter=7),
        "small": ParagraphStyle("NDGuideSmall", parent=styles["BodyText"], fontName=font_name, fontSize=9.5, leading=13, textColor=MUTED, spaceBefore=0, spaceAfter=6),
        "command": ParagraphStyle("NDGuideCommand", parent=styles["Code"], fontName="Courier", fontSize=10, leading=15, textColor=TEXT, spaceBefore=0, spaceAfter=0),
        "provider": ParagraphStyle("NDGuideProvider", parent=styles["BodyText"], fontName=bold_name, fontSize=11, leading=15, textColor=TEXT, spaceBefore=0, spaceAfter=4),
        "payment": ParagraphStyle("NDGuidePayment", parent=styles["BodyText"], fontName=font_name, fontSize=10, leading=14, textColor=TEXT, spaceBefore=0, spaceAfter=2),
        "support_heading": ParagraphStyle("NDGuideSupportHeading", parent=styles["Heading2"], fontName=bold_name, fontSize=14, leading=19, textColor=TEXT, spaceBefore=0, spaceAfter=6),
        "link": ParagraphStyle("NDGuideLink", parent=styles["BodyText"], fontName=font_name, fontSize=9.5, leading=13, textColor=BLUE, spaceBefore=0, spaceAfter=0),
        "caption": ParagraphStyle("NDGuideCaption", parent=styles["BodyText"], fontName=font_name, fontSize=9.5, leading=13, textColor=MUTED, alignment=TA_CENTER, spaceBefore=0, spaceAfter=0),
    }


def platform_display_label(spec: dict) -> str:
    if spec["target"] == "aarch64-apple-darwin":
        return "macOS — Apple Silicon (M-series)"
    if spec["target"] == "x86_64-apple-darwin":
        return "macOS — Intel"
    return "Windows — 64-bit"


def draw_header(c: pdf_canvas.Canvas, spec: dict, page_language: str, font_name: str, bold_name: str) -> None:
    icon_size = 56
    c.drawImage(ImageReader(str(APP_ICON)), 36, PAGE_HEIGHT - 88, icon_size, icon_size, preserveAspectRatio=True, mask="auto")
    c.setFillColor(TEXT)
    c.setFont(bold_name, 23)
    c.drawString(108, PAGE_HEIGHT - 47, "ND Image Converter")
    c.setFillColor(MUTED)
    c.setFont(font_name, 11)
    c.drawString(108, PAGE_HEIGHT - 68, f"v{VERSION} · {platform_display_label(spec)}")
    c.setStrokeColor(LINE)
    c.setLineWidth(0.9)
    c.line(36, PAGE_HEIGHT - 100, PAGE_WIDTH - 36, PAGE_HEIGHT - 100)
    c.setFillColor(BLUE)
    c.setFont(bold_name, 9)
    c.drawRightString(PAGE_WIDTH - 36, PAGE_HEIGHT - 47, page_language)


def draw_footer(c: pdf_canvas.Canvas, page_number: int, total_pages: int, font_name: str) -> None:
    c.setStrokeColor(LINE)
    c.setLineWidth(0.8)
    c.line(36, 24, PAGE_WIDTH - 36, 24)
    c.setFillColor(MUTED)
    c.setFont(font_name, 8.5)
    c.drawString(36, 10, "Free & Open Source · GPL-3.0")
    c.drawRightString(PAGE_WIDTH - 36, 10, f"{page_number:02d} / {total_pages:02d}")


class NumberedCanvas(pdf_canvas.Canvas):
    def __init__(self, *args, font_name: str, **kwargs):
        super().__init__(*args, **kwargs)
        self.font_name = font_name
        self._saved_page_states: list[dict] = []

    def showPage(self) -> None:
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self) -> None:
        total_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            draw_footer(self, self._pageNumber, total_pages, self.font_name)
            super().showPage()
        super().save()


class GuideDocTemplate(BaseDocTemplate):
    def __init__(self, path: Path, spec: dict, font_name: str, bold_name: str):
        frame = Frame(36, 42, PAGE_WIDTH - 72, PAGE_HEIGHT - 42 - 112, id="guide", leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
        super().__init__(str(path), pagesize=A4, leftMargin=36, rightMargin=36, topMargin=112, bottomMargin=42)
        self.spec = spec
        self.font_name = font_name
        self.bold_name = bold_name
        self.addPageTemplates([
            PageTemplate(id="vi", frames=[frame], onPage=self._draw_vi_header),
            PageTemplate(id="en", frames=[frame], onPage=self._draw_en_header),
        ])

    def _draw_vi_header(self, c: pdf_canvas.Canvas, doc) -> None:
        draw_header(c, self.spec, "TIẾNG VIỆT", self.font_name, self.bold_name)

    def _draw_en_header(self, c: pdf_canvas.Canvas, doc) -> None:
        draw_header(c, self.spec, "ENGLISH", self.font_name, self.bold_name)


class StepMarker(Flowable):
    def __init__(self, number: int):
        super().__init__()
        self.number = number
        self.width = 20
        self.height = 20

    def wrap(self, avail_width: float, avail_height: float) -> tuple[float, float]:
        return self.width, self.height

    def draw(self) -> None:
        self.canv.setFillColor(BLUE)
        self.canv.circle(10, 10, 9, fill=1, stroke=0)
        self.canv.setFillColor(white)
        self.canv.setFont("Helvetica-Bold", 9)
        self.canv.drawCentredString(10, 7, str(self.number))


class CommandBlock(Flowable):
    def __init__(self, command: str):
        super().__init__()
        self.command = command
        self.height = 38

    def wrap(self, avail_width: float, avail_height: float) -> tuple[float, float]:
        self.width = avail_width
        return avail_width, self.height

    def draw(self) -> None:
        self.canv.setFillColor(LIGHT)
        self.canv.roundRect(0, 0, self.width, self.height, 5, fill=1, stroke=0)
        self.canv.setFillColor(TEXT)
        self.canv.setFont("Courier", 10)
        self.canv.drawString(12, 13, self.command)


def major_heading(text: str, styles: dict[str, ParagraphStyle]) -> list[Flowable]:
    return [HRFlowable(width="100%", thickness=0.8, color=LINE, spaceBefore=5, spaceAfter=10), Paragraph(text, styles["section"]), Spacer(1, 2)]


def step_table(number: int, text: str, styles: dict[str, ParagraphStyle], width: float) -> Table:
    table = Table([[StepMarker(number), Paragraph(text, styles["step"])]], colWidths=[26, width - 26], hAlign="LEFT")
    table.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
    ]))
    return table


def plain_step(number: int, text: str, styles: dict[str, ParagraphStyle]) -> Paragraph:
    return Paragraph(f"{number}. {text}", styles["body_compact"])


def support_story(language: str, styles: dict[str, ParagraphStyle], width: float) -> list[Flowable]:
    vietnamese = language == "vi"
    heading = "Hỗ trợ & góp ý" if vietnamese else "Support & Feedback"
    message = "Nếu bạn gặp lỗi trong quá trình cài đặt hoặc có bất kỳ góp ý nào cho ND Image Converter, cứ inbox cho mình nhé!" if vietnamese else "If you encounter any installation issues or have feedback about ND Image Converter, feel free to send me a message!"
    thanks = "Cảm ơn mọi người đã sử dụng." if vietnamese else "Thank you for using the app."
    labels = ("Website", "Mã nguồn", "Facebook") if vietnamese else ("Website", "Source Code", "Facebook")
    urls = ("https://duongtruongdp.net", "https://github.com/duongtruongdp/ND-ImgConverter", "https://www.facebook.com/nhatduong.truongnguyen")
    links = "  ·  ".join(f'<link href="{url}" color="#1769aa"><u>{label}</u></link>' for label, url in zip(labels, urls))
    return major_heading(heading, styles) + [
        Paragraph(message, styles["body_compact"]),
        Paragraph(thanks, styles["body_compact"]),
        Paragraph(("<b>Tác giả:</b> Trương Nguyễn Nhật Dương" if vietnamese else "<b>Author:</b> Trương Nguyễn Nhật Dương"), styles["body_compact"]),
        Paragraph(links, styles["link"]),
        Spacer(1, 8),
    ]


def donation_group(provider: str, detail_lines: list[str], styles: dict[str, ParagraphStyle], width: float) -> Table:
    qr = RLImage(str(DONATION_ASSETS[provider.lower()]["path"]), width=112, height=112)
    details = [Paragraph(provider, styles["provider"])]
    details.extend(Paragraph(line, styles["payment"]) for line in detail_lines)
    details_table = Table([[item] for item in details], colWidths=[width - 122], hAlign="LEFT")
    details_table.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    group = Table([[qr, details_table]], colWidths=[116, width - 116], hAlign="LEFT")
    group.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
    ]))
    return group


def donation_story(language: str, styles: dict[str, ParagraphStyle], width: float) -> list[Flowable]:
    vietnamese = language == "vi"
    heading = "Ủng hộ tác giả" if vietnamese else "Support My Work"
    intro = "ND Image Converter là ứng dụng miễn phí và mã nguồn mở. Nếu ứng dụng hữu ích với bạn, bạn có thể ủng hộ mình để tiếp tục cải thiện ứng dụng và phát triển thêm những dự án thú vị khác." if vietnamese else "ND Image Converter is free and open-source software. If you find it useful, consider supporting my work to help me improve the app and develop more exciting projects."
    appreciation = "Mọi sự đóng góp đều được trân trọng. Cảm ơn bạn đã đồng hành!" if vietnamese else "Every contribution is appreciated. Thank you for your support!"
    reminder = "Vui lòng kiểm tra đúng tên người nhận trước khi chuyển khoản." if vietnamese else "Please confirm the recipient name before transferring."
    caption = "Hoàn toàn tự nguyện. Ứng dụng luôn miễn phí." if vietnamese else "Completely voluntary. The app is always free."
    half_width = (width - 16) / 2
    groups = Table([[
        donation_group("VPBank", [("Số tài khoản: 155917962" if vietnamese else "Account number: 155917962"), ("Người nhận: TRUONG NGUYEN NHAT DUONG" if vietnamese else "Recipient: TRUONG NGUYEN NHAT DUONG")], styles, half_width),
        donation_group("MoMo", [("Số điện thoại: 0934121362" if vietnamese else "Phone number: 0934121362"), ("Người nhận: TRUONG NGUYEN NHAT DUONG" if vietnamese else "Recipient: TRUONG NGUYEN NHAT DUONG")], styles, half_width),
    ]], colWidths=[half_width, half_width], hAlign="LEFT")
    groups.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
    ]))
    return major_heading(heading, styles) + [
        Paragraph(intro, styles["body_compact"]),
        Paragraph(appreciation, styles["body_compact"]),
        Spacer(1, 6),
        groups,
        Spacer(1, 8),
        Paragraph(reminder, styles["caption"]),
        Paragraph(caption, styles["caption"]),
    ]


def language_story(spec: dict, language: str, installer: str, styles: dict[str, ParagraphStyle], width: float, symbols: str) -> list[Flowable]:
    vietnamese = language == "vi"
    windows = spec["target"] == "x86_64-pc-windows-msvc"
    story: list[Flowable] = [
        Paragraph("Hướng dẫn cài đặt" if vietnamese else "Quick Start Guide", styles["title"]),
        Paragraph(f"{'File cài đặt' if vietnamese else 'Installer'}: {installer}", styles["metadata"]),
    ]
    install_steps = (
        (["Mở file cài đặt .exe vừa tải về.", "Làm theo các bước hướng dẫn trên màn hình để hoàn tất quá trình cài đặt.", "Mở ND Image Converter từ Desktop hoặc Start Menu."] if vietnamese else ["Open the downloaded .exe installer.", "Follow the steps shown on screen to complete the installation.", "Open ND Image Converter from the Desktop or Start Menu."])
        if windows
        else (["Mở file .dmg vừa tải về.", "Kéo ND Image Converter vào thư mục Applications.", "Mở ND Image Converter từ thư mục Applications."] if vietnamese else ["Open the downloaded .dmg file.", "Drag ND Image Converter to the Applications folder.", "Open ND Image Converter from Applications."])
    )
    story.extend(step_table(index, text, styles, width) for index, text in enumerate(install_steps, 1))

    if windows:
        story.extend(major_heading("Nếu Windows hiển thị cảnh báo" if vietnamese else "If Windows shows a warning", styles))
        story.append(Paragraph('Windows có thể hiển thị thông báo "Windows protected your PC".' if vietnamese else 'Windows may display “Windows protected your PC”.', styles["body_compact"]))
        warning_text = "<b>Windows protected your PC</b><br/><font color='#4b6380'>Chỉ tiếp tục với bộ cài chính thức đã xác minh.</font>" if vietnamese else "<b>Windows protected your PC</b><br/><font color='#4b6380'>Continue only with the verified official installer.</font>"
        warning = Table([[Paragraph(warning_text, styles["body_compact"])]], colWidths=[width], hAlign="LEFT")
        warning.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), HexColor("#eef5fb")),
            ("LINEBEFORE", (0, 0), (0, -1), 3, BLUE),
            ("LEFTPADDING", (0, 0), (-1, -1), 14),
            ("RIGHTPADDING", (0, 0), (-1, -1), 12),
            ("TOPPADDING", (0, 0), (-1, -1), 9),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
        ]))
        story.extend([warning, Spacer(1, 8)])
        action_steps = (["Nhấn More info.", "Nhấn Run anyway.", "Tiếp tục quá trình cài đặt."] if vietnamese else ["Select More info.", "Select Run anyway.", "Continue the installation."])
        story.extend(plain_step(index, text, styles) for index, text in enumerate(action_steps, 1))
        story.append(Paragraph(("Nếu Windows yêu cầu xác nhận quyền cài đặt, chọn Yes để tiếp tục. Không cần tắt Windows Defender hoặc SmartScreen trên toàn hệ thống. Chỉ thực hiện các bước này với bộ cài chính thức đã xác minh; không vượt qua cảnh báo về phần mềm độc hại hoặc chính sách bảo mật do tổ chức quản lý." if vietnamese else "If Windows requests installation permission, select Yes. Do not disable Windows Defender or SmartScreen globally. Use these steps only with the verified official installer; do not override malware warnings or organization-managed security policies."), styles["body"]))
        story.append(Paragraph(("Nếu gặp lỗi liên quan đến quyền truy cập khi cài đặt, hãy nhấp chuột phải vào file cài đặt và chọn <b>Run as administrator</b> để thử lại." if vietnamese else "If you encounter permission-related errors during installation, right-click the installer and select <b>Run as administrator</b> to try again."), styles["body"]))
        story.append(PageBreak())
        story.append(KeepTogether(support_story(language, styles, width) + donation_story(language, styles, width)))
        return story

    story.extend(major_heading("Nếu macOS không cho phép mở ứng dụng" if vietnamese else "If macOS does not allow the app to open", styles))
    story.append(Paragraph(("Ứng dụng chưa được Apple notarize nên macOS có thể hiển thị cảnh báo khi mở lần đầu. Chỉ tiếp tục nếu bạn đã tải bộ cài từ <link href='https://github.com/duongtruongdp/ND-ImgConverter/releases' color='#1769aa'><u>trang GitHub Releases chính thức</u></link> và kiểm tra SHA256SUMS, một tệp phát hành riêng không nằm trong file ZIP." if vietnamese else "This app is not Apple-notarized, so macOS may show a warning on first launch. Continue only after downloading the installer from the <link href='https://github.com/duongtruongdp/ND-ImgConverter/releases' color='#1769aa'><u>official GitHub Releases page</u></link> and checking SHA256SUMS, a separate release asset that is not inside the distribution ZIP."), styles["body"]))
    story.append(Paragraph("Cách 1 — Không cần Terminal" if vietnamese else "Method 1 — No Terminal", styles["subsection"]))
    system_steps = (["Mở System Settings (Cài đặt hệ thống).", "Chọn Privacy & Security (Quyền riêng tư & Bảo mật).", "Cuộn xuống phần Security.", "Nhấn Open Anyway.", "Xác nhận mở ứng dụng."] if vietnamese else ["Open System Settings.", "Select Privacy & Security.", "Scroll to the Security section.", "Select Open Anyway.", "Confirm that you want to open the app."])
    story.extend(plain_step(index, text, styles) for index, text in enumerate(system_steps, 1))
    story.append(Paragraph(("Trên một số phiên bản macOS cũ, bạn cũng có thể nhấn chuột phải vào ứng dụng trong Applications, chọn Open và xác nhận. Cách này không có trên mọi phiên bản macOS." if vietnamese else "On some older macOS versions, you can also right-click the app in Applications, choose Open, and confirm. This option is not available on every macOS version."), styles["body"]))
    story.append(Paragraph("Cách 2 — Sử dụng Terminal" if vietnamese else "Method 2 — Terminal", styles["subsection"]))
    story.append(Paragraph("Nếu cách trên không thành công:" if vietnamese else "If the steps above do not work:", styles["body_compact"]))
    terminal_steps = ([f"Nhấn Command (<font name='{symbols}'>⌘</font>) + Space.", "Gõ Terminal và mở ứng dụng.", "Copy nguyên dòng lệnh bên dưới, dán vào Terminal và nhấn Return."] if vietnamese else [f"Press Command (<font name='{symbols}'>⌘</font>) + Space.", "Type Terminal and open the app.", "Copy the command below, paste it into Terminal, and press Return."])
    story.extend(plain_step(index, text, styles) for index, text in enumerate(terminal_steps, 1))
    story.extend([
        Spacer(1, 3),
        CommandBlock('sudo xattr -cr "/Applications/ND Image Converter.app"'),
        Spacer(1, 7),
        Paragraph(("4. Nhập mật khẩu đăng nhập máy Mac nếu được yêu cầu. 5. Mở lại ND Image Converter." if vietnamese else "4. Enter your Mac login password if asked. 5. Open ND Image Converter again."), styles["body_compact"]),
        Paragraph(("Khi nhập mật khẩu, Terminal sẽ không hiển thị ký tự. Đây là hiện tượng bình thường. Lệnh trên chỉ xóa các thuộc tính mở rộng của ứng dụng được chỉ định, bao gồm quarantine. Chỉ sử dụng với ứng dụng chính thức đã xác minh tại đường dẫn nêu trên. Không dùng lệnh này để bỏ qua cảnh báo về phần mềm độc hại hoặc tệp tải về bị hỏng." if vietnamese else "When entering your password, Terminal will not display the characters. This is normal. The command removes extended attributes, including quarantine, only from the specified app. Use it only with the verified official app at the path shown above. Do not use it to bypass malware warnings or damaged downloads."), styles["body"]),
        PageBreak(),
    ])
    story.append(KeepTogether(support_story(language, styles, width) + donation_story(language, styles, width)))
    return story


def generate_pdf(path: Path, spec: dict, installer: str) -> None:
    verify_document_assets()
    font_name, bold_name, symbols = register_document_fonts()
    styles = document_styles(font_name, bold_name)
    doc = GuideDocTemplate(path, spec, font_name, bold_name)
    width = PAGE_WIDTH - 72
    story = language_story(spec, "vi", installer, styles, width, symbols)
    story.extend([NextPageTemplate("en"), PageBreak()])
    story.extend(language_story(spec, "en", installer, styles, width, symbols))
    doc.build(story, canvasmaker=lambda *args, **kwargs: NumberedCanvas(*args, font_name=font_name, **kwargs))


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
    original_dir = REPO / "assets/distribution/donation"
    for name, expected in ORIGINAL_DONATION_ASSET_HASHES.items():
        original = original_dir / f"{name}-qr.png"
        if not original.is_file() or sha256(original) != expected:
            raise RuntimeError(f"Original donation asset changed or missing: {original}")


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
