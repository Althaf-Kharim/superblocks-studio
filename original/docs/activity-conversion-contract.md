# Activity Conversion Contract

The activity pack contains two different targets. They must not be treated as
interchangeable:

| Activities | Source board | SuperBlocks Python for Robotics | MicroPython |
| --- | --- | --- | --- |
| 1–7, 9–10 | Arduino Uno | Direct learning translation that keeps the original pin names, Arduino APIs, and wiring | Not generated as a runnable Uno program; Uno cannot run MicroPython |
| 8 | ESP32 | Direct learning translation that keeps GPIO 34 and the OLED intent | ESP32 MicroPython output using the selected board's GPIO/I2C profile |

## Non-negotiable conversion rules

1. Do not silently remap Arduino Uno pins. For example, `ldrPin = A0` stays
   `ldrPin = "A0"` in Robotics Python; it must not become a Pico GPIO 26 or
   ESP32 GPIO 34.
2. Do not invent motor-driver pins for `AFMotor`. Keep `AF_DCMotor(1)` in the
   learning translation and require an explicit ESP32/Pico motor wiring profile
   before producing runnable MicroPython.
3. Preserve Arduino library APIs such as `DHT`, `Keypad`, `Adafruit_SSD1306`,
   and `AFMotor` in Robotics Python. Arduino Code remains the upload source.
4. Generated MicroPython must be labelled with its selected target board and
   must report a wiring/library adaptation when the Arduino source is Uno-only.
5. Unsupported source must be preserved for review, never dropped or replaced
   with unrelated code.

## Corpus coverage

The regression activity pack covers LDR, soil moisture, DHT, ultrasonic,
keypad, AFMotor, OLED, ESP32 ADC, and attendance counter projects. A conversion
is acceptable only when its sensor, actuator, threshold, control flow, and
original wiring identifiers remain represented in the output.
