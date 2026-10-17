# Blocks Studio Launch Readiness

This checklist records evidence, not intent. A check is only complete when the stated verification is available.

## Completed Software Safeguards

- Arduino imports use a safe workspace transaction: invalid/incomplete imports keep the existing Blocks workspace.
- Arduino import reporting identifies target board, detected libraries, secrets, preserved sections, and source coverage estimate.
- Shared project/template persistence redacts Wi-Fi and Blynk credentials.
- The server exposes Arduino library search/install and board-core status/install routes.
- Library Manager accepts trusted Arduino library ZIP archives (up to 25 MB) as well as catalog names.
- Curriculum examples include board, wiring, required libraries, expected output, and verification metadata.
- The web build and static conversion/product regression commands are available:
  - `npm run verify:arduino-model`
  - `npm run verify:activities`
  - `npm run verify:product`
  - `npm run build -w @superblocks/web`

## Required Before Launch

- [ ] Verify paste, `.ino` open, clear, save/reopen, library installation, compile/upload, and serial monitor in isolated browser contexts.
- [ ] Test upload and serial-monitor flows with Arduino Uno, Nano, Mega, ESP32 DevKit, and ESP32-CAM hardware.
- [ ] Add full source-to-block coverage for WebServer, HTTP, Wi-Fi callbacks, Blynk callbacks, camera, JSON, keypad, DHT, RFID, GPS, and advanced motor APIs.
- [ ] Supply true target-specific Python runtimes. Robotics Python is instructional output; it is not a replacement for Arduino Blynk code. MicroPython targets require installed compatible firmware and modules.
- [ ] Replace the remaining source-model/regex import paths with complete syntax-tree semantic conversion for C++ types, arrays, classes, callbacks, and nested declarations.
- [ ] Split remaining feature panels and editor orchestration from `apps/web/src/App.tsx`.
- [ ] Produce and test a fresh portable desktop artifact after freeing disk space.

## Offline Packaging Evidence

The unpacked desktop app is verified at `release-portable-current/win-unpacked` with the web build, server build, and embedded Express runtime. Portable installer creation and publication are currently blocked by insufficient disk space.

## Release Rule

Do not market an Arduino sketch as a runnable Python/MicroPython conversion when the import report contains preserved or review sections. Keep the Arduino target selected, or complete the listed manual adaptation before hardware deployment.
