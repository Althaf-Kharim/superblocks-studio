#!/usr/bin/env bash
set -euo pipefail

arduino-cli config init || true
arduino-cli core update-index
arduino-cli core install arduino:avr
arduino-cli core update-index --additional-urls "https://espressif.github.io/arduino-esp32/package_esp32_index.json"
arduino-cli core install esp32:esp32 --additional-urls "https://espressif.github.io/arduino-esp32/package_esp32_index.json"

echo "Arduino Uno and ESP32 board packages are installed."
arduino-cli core list
