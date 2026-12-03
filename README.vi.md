# ND Image Converter

**Bộ công cụ media miễn phí và mã nguồn mở cho người sáng tạo.**

**[English](README.md) · [Tiếng Việt](README.vi.md)**

ND Image Converter xử lý ảnh, video và media cục bộ trên macOS và Windows.
Ứng dụng hỗ trợ chuyển đổi ảnh hàng loạt, GIF từ video, trích xuất frame,
chuyển đổi video, downloader media tùy chọn, thư mục theo dõi và giao diện
Dark/Light.

## Tải và cài đặt

Xem các installer đã kiểm tra trên [GitHub Releases](https://github.com/duongtruongdp/ND-ImgConverter/releases).
Chọn đúng kiến trúc macOS Apple Silicon, macOS Intel hoặc Windows x64. Luôn
kiểm tra SHA-256 của installer trước khi mở.

Các bản phát hành hiện tại có thể chưa được Apple Developer ID notarize hoặc
Windows Authenticode ký. Không tắt Gatekeeper/SmartScreen toàn hệ thống; hãy
đọc cảnh báo và xác minh checksum.

## Tính năng chính

- Chuyển đổi ảnh cục bộ, resize, chất lượng, màu và metadata.
- Video to GIF với timeline In/Out chính xác, zoom/pan và render queue.
- Grab Stills với preview, play/pause, seek và stepping theo timestamp.
- Video Downloader cho URL hợp lệ, dùng engine được đóng gói hoặc quản lý.
- Media Engines: FFmpeg, FFprobe, yt-dlp, gallery-dl và PO-token provider.
- Cập nhật ứng dụng từ GitHub Releases và cập nhật engine có chữ ký.

## License và mã nguồn mở

Mã nguồn do chủ dự án viết được cấp phép theo **GPL-3.0-only**. Đọc
[LICENSE](LICENSE), [bản tham khảo tiếng Việt](LICENSE-VI.txt),
[hướng dẫn license](LICENSE-GUIDE.txt) và
[THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES.txt). License của các engine bên
thứ ba vẫn độc lập và phải được giữ nguyên.

Tác giả: **Trương Nguyễn Nhật Dương**.

## Quy trình sử dụng

- **Image Converter:** chọn file/thư mục, đặt format, quality và resize rồi
  chạy batch cục bộ; file có sẵn không bị ghi đè âm thầm.
- **Watch Folder:** chọn thư mục theo dõi và profile; file mới được xử lý khi
  watcher đang bật.
- **Video to GIF:** mở video, kéo hoặc nhập In/Out, dùng `I`/`O`, thêm nhiều
  clip độc lập vào queue rồi render bằng FFmpeg.
- **Video Converter:** chọn container/codec và tùy chọn audio, sau đó xuất bằng
  FFmpeg được đóng gói.
- **Grab Stills:** dùng Play/Pause, seek bar, Previous/Next frame rồi xuất
  timestamp thành JPEG, PNG hoặc WEBP.
- **Universal Downloader:** dán URL công khai hợp lệ, phân tích format và
  tải khi người dùng chủ động. Chỉ workflow này cần network tới dịch vụ media.

Thứ tự điều hướng là Image Converter, Video Converter, Video to GIF, Watch
Folder, Grab Stills và Download. Bản local đã feature-freeze cũng gồm
Keyboard Shortcuts Manager, profile tùy chỉnh, Global Hotkeys an toàn,
About/Update Center và Media Engine Updates có chữ ký.

## App Updates và Media Engine Updates

**App Updates** kiểm tra GitHub Releases và mở installer DMG/EXE đúng OS và
kiến trúc. **Media Engine Updates** dùng manifest riêng có chữ ký, kiểm tra
artifact, kích hoạt nguyên tử và có Restore Previous. Không có cài executable
âm thầm.

### Phân phối Homebrew tùy chọn

Phân phối Homebrew sẽ dùng tap dùng chung `duongtruongdp/tap`, nhưng hiện chưa
được công bố. Không chạy các lệnh dưới đây trước khi release Stable v0.9.2 và
Cask chính thức đã được công bố, kiểm tra URL và SHA-256.

```bash
brew install --cask duongtruongdp/tap/nd-image-converter
brew upgrade --cask nd-image-converter
brew uninstall --cask nd-image-converter
```

Homebrew là tùy chọn và không cài hoặc cập nhật FFmpeg, FFprobe, yt-dlp,
gallery-dl hay bgutil-pot. App Updates và Media Engine Updates vẫn độc lập.
Homebrew không bỏ qua cảnh báo Gatekeeper hoặc yêu cầu notarization của macOS.

## Phím tắt

- Converter: `⌘/Ctrl+O` mở file, `⌘/Ctrl+Enter` chạy, `⌘/Ctrl+Backspace` xóa.
- Video to GIF: `1`/`2` zoom, `Shift+1` fit, `I`/`O` đặt marker, phím mũi tên
  step, `Space` play/pause, `Enter` thêm clip.
- Grab Stills: Left/Right step timestamp và Space play/pause khi không sửa
  text control.

## Ảnh sản phẩm

Bộ ảnh marketing Light/Dark được giữ tại [`Marketing/v0.9.2`](Marketing/v0.9.2)
và phải được chụp từ app packaged thật, không dùng mockup hay ảnh sinh tự động.

## Riêng tư, hệ thống và hỗ trợ

Các bản phát hành nhắm tới macOS Apple Silicon, macOS Intel và Windows x64.
Chuyển đổi và kiểm tra engine chạy cục bộ. App chỉ liên hệ GitHub để kiểm tra
app update tùy chọn, feed engine có chữ ký khi người dùng kiểm tra/tải, và các
dịch vụ downloader khi người dùng yêu cầu. Cookie/trợ giúp đăng nhập là tùy
chọn và không ghi vào release log.

Xem [AGENTS.md](AGENTS.md), mở issue trên
[GitHub](https://github.com/duongtruongdp/ND-ImgConverter), hoặc gửi phản hồi
qua [Facebook](https://www.facebook.com/nhatduong.truongnguyen). Tác giả hoan
nghênh đóng góp, ghi nhận tác giả, phản hồi và liên hệ từ người sửa đổi hoặc
xây dựng trên ND Image Converter. Đây là lời mời tự nguyện, không thêm hạn
chế nào vào các quyền GPLv3.

## Phát triển

```bash
npm install
npm run tauri dev
```

Kiểm tra chuẩn:

```bash
npm run build
cargo check --manifest-path src-tauri/Cargo.toml --offline
cargo test --manifest-path src-tauri/Cargo.toml --offline
```
