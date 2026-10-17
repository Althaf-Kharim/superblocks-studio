# SuperBlocks Studio MVP

## Run The Edited Workspace

Use this workspace copy when testing the current app:

```powershell
cd "C:\\Users\\ACER\\OneDrive\\Documents\\intepreter\\superblocks-studio-mvp-fixed"
npm install
npm run dev
```

Open `http://localhost:5173`. If that port is busy:

```powershell
npm run dev -w @superblocks/web -- --host=127.0.0.1 --port=5174
```

The Downloads folder contains a separate older copy and will not show these changes.

## Offline Browser App

Build and preview the installable offline shell:

```powershell
npm run build
npm run preview -w @superblocks/web -- --host=127.0.0.1 --port=4173
```

Open `http://127.0.0.1:4173`, then install **SuperBlocks Studio** from Chrome's menu.
The editor UI, blocks, styles, logo, and project data are cached after the first load.
Web Serial still requires browser permission and a local secure origin.

## Full Offline Windows App

The Windows desktop build uses Electron. It opens the built editor locally and
starts the local API server inside the app, so project editing, gateway features,
board detection, compile, upload, and serial monitor use the same code as the
browser version.

From the repository root:

```powershell
npm install
npm run desktop:dev
```

Create an installer and a portable Windows executable:

```powershell
npm run desktop:package
```

Artifacts are written to `release/`. Arduino CLI must be installed separately
for real board compilation, upload, and serial monitoring; the editor and local
project features remain available without internet.

A local-first educational Arduino/ESP32 IDE prototype with:

- Blockly-based Arduino programming
- Generated, editable Arduino C/C++
- Board detection through Arduino CLI
- Compile and upload controls
- Arduino Uno and ESP32 starter support
- Safe server-side CLI execution without shell command interpolation

## Current scope and conversion safety

SuperBlocks Studio includes Arduino Code, Blocks, Python for Robotics, MicroPython,
library search/install, and a serial monitor. The reliable production path is:

```text
Blocks -> Arduino Code -> Compile -> Upload -> Serial Monitor
```

Arduino-to-Blocks and Arduino-to-Python imports are best-effort learning aids. The
editor shows conversion warnings and preserves advanced Arduino source instead of
silently dropping it. ESP32 Wi-Fi, Blynk, web server, camera, RTOS, and custom C++
projects require board-specific support and must be verified in generated Arduino
code before upload.

AI Studio, IoT Dashboard, Circuit Lab, and Teacher Hub are experimental workspaces;
they are not a replacement for hardware verification in Blocks Studio.

## Architecture

```text
Browser (React + Blockly + Monaco)
            |
            | HTTP on localhost
            v
Local Node service (Express)
            |
            v
Arduino CLI -> board core/toolchain -> USB board
```

A hosted website cannot directly run Arduino CLI on a user's computer. For the MVP, the Node service runs locally beside the browser. Later, this can be packaged as an Electron or Tauri desktop app.

## Prerequisites

- Node.js 20 or newer
- Arduino CLI available in PATH
- USB drivers required by the chosen board

Confirm Arduino CLI:

```bash
arduino-cli version
```

## Install board packages

### Windows PowerShell

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-boards.ps1
```

### macOS/Linux

```bash
./scripts/setup-boards.sh
```

The ESP32 package URL comes from Espressif's official Arduino-ESP32 installation documentation.

## Run

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

## First hardware test

1. Connect an Arduino Uno or ESP32.
2. Click **Detect Board**.
3. Load the Blink example.
4. For an Uno, pin 13 is the built-in LED.
5. For many ESP32 boards, change both pin blocks to pin 2.
6. Click **Compile**, then **Upload**.

## Environment variables

Set a custom Arduino CLI executable path when it is not in PATH:

### PowerShell

```powershell
$env:ARDUINO_CLI_PATH = "C:\\Tools\\arduino-cli.exe"
npm run dev
```

### macOS/Linux

```bash
ARDUINO_CLI_PATH=/opt/homebrew/bin/arduino-cli npm run dev
```

## Recommended development sequence

1. Harden Arduino Uno + ESP32 compile/upload.
2. Add board-aware pin lists and validation.
3. Add digital input, analog input/output, servo, tone, ultrasonic, DHT, OLED, and motor blocks.
4. Add serial monitor streaming.
5. Add project save/load and block/code round-trip rules.
6. Package as desktop app.
7. Add constrained Python-like language and transpiler.
8. Add TinyML templates and ESP32-CAM/microphone blocks.

## Important design rule

Blocks remain the source of truth for block-built projects. Importing Arduino code is
supported only when the converter can preserve the source safely. Always read the
conversion report before changing a source project into blocks or Python.
