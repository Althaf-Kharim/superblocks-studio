export type LibraryRequirement = {
  id: string;
  displayName: string;
  installName: string;
  installable?: boolean;
  includes: string[];
  note: string;
};

export const libraryRequirements: LibraryRequirement[] = [
  {
    id: 'servo',
    displayName: 'Servo',
    installName: 'Servo',
    includes: ['Servo.h'],
    note: 'Servo motors on Arduino Uno. ESP32 may need ESP32Servo instead.'
  },
  {
    id: 'esp32-servo',
    displayName: 'ESP32Servo',
    installName: 'ESP32Servo',
    includes: ['ESP32Servo.h'],
    note: 'Servo control library for ESP32 boards.'
  },
  {
    id: 'dht',
    displayName: 'DHT Sensor Library',
    installName: 'DHT sensor library',
    includes: ['DHT.h'],
    note: 'Reads DHT11 and DHT22 temperature/humidity sensors.'
  },
  {
    id: 'lcd-i2c',
    displayName: 'LiquidCrystal I2C',
    installName: 'LiquidCrystal_I2C',
    includes: ['LiquidCrystal_I2C.h'],
    note: 'Controls common 16x2 I2C LCD modules.'
  },
  {
    id: 'adafruit-ssd1306',
    displayName: 'Adafruit SSD1306',
    installName: 'Adafruit SSD1306',
    includes: ['Adafruit_SSD1306.h'],
    note: 'Controls common 128x64 I2C OLED displays.'
  },
  {
    id: 'adafruit-gfx',
    displayName: 'Adafruit GFX',
    installName: 'Adafruit GFX Library',
    includes: ['Adafruit_GFX.h'],
    note: 'Graphics dependency used by Adafruit SSD1306.'
  },
  {
    id: 'afmotor',
    displayName: 'Adafruit Motor Shield V1',
    installName: 'Adafruit Motor Shield library',
    includes: ['AFMotor.h'],
    note: 'Required for older Adafruit motor shield robot car projects.'
  },
  {
    id: 'neopixel',
    displayName: 'Adafruit NeoPixel',
    installName: 'Adafruit NeoPixel',
    includes: ['Adafruit_NeoPixel.h'],
    note: 'Controls RGB LED strips and NeoPixel rings.'
  },
  {
    id: 'blynk',
    displayName: 'Blynk',
    installName: 'Blynk',
    includes: ['BlynkSimpleEsp32.h'],
    note: 'Connects ESP32 projects to the Blynk IoT dashboard.'
  },
  {
    id: 'keypad',
    displayName: 'Keypad',
    installName: 'Keypad',
    includes: ['Keypad.h'],
    note: 'Reads matrix keypads for menus and user input.'
  },
  {
    id: 'irremote',
    displayName: 'IRremote',
    installName: 'IRremote',
    includes: ['IRremote.h'],
    note: 'Decodes signals from infrared remote controls.'
  },
  {
    id: 'rtclib',
    displayName: 'RTClib',
    installName: 'RTClib',
    includes: ['RTClib.h'],
    note: 'Reads and sets real-time clocks like the DS3231 and DS1307.'
  },
  {
    id: 'eeprom',
    displayName: 'EEPROM Core',
    installName: 'EEPROM',
    installable: false,
    includes: ['EEPROM.h'],
    note: 'Built into Arduino and ESP32 cores for saving values between power cycles.'
  },
  {
    id: 'arduinojson',
    displayName: 'ArduinoJson',
    installName: 'ArduinoJson',
    includes: ['ArduinoJson.h'],
    note: 'Parses and creates JSON for web and AI APIs.'
  },
  {
    id: 'adafruit-bmp280',
    displayName: 'Adafruit BMP280',
    installName: 'Adafruit BMP280 Library',
    includes: ['Adafruit_BMP280.h'],
    note: 'Reads temperature and pressure from BMP280 sensors.'
  },
  {
    id: 'esp32-camera',
    displayName: 'ESP32 Camera Core',
    installName: 'esp_camera',
    installable: false,
    includes: ['esp_camera.h'],
    note: 'Built into supported ESP32-CAM board packages.'
  },
  {
    id: 'esp32-wifi',
    displayName: 'ESP32 WiFi Core',
    installName: 'WiFi',
    installable: false,
    includes: ['WiFi.h'],
    note: 'Built into the ESP32 Arduino core. Select an ESP32 board package.'
  },
  {
    id: 'esp32-http-client',
    displayName: 'ESP32 HTTP Client',
    installName: 'HTTPClient',
    installable: false,
    includes: ['HTTPClient.h'],
    note: 'Built into the ESP32 Arduino core for HTTP GET/POST requests.'
  },
  {
    id: 'esp32-wifi-secure',
    displayName: 'ESP32 WiFi Client Secure',
    installName: 'WiFiClientSecure',
    installable: false,
    includes: ['WiFiClientSecure.h'],
    note: 'Built into the ESP32 Arduino core for HTTPS connections.'
  },
  {
    id: 'esp32-web-server',
    displayName: 'ESP32 Web Server',
    installName: 'WebServer',
    installable: false,
    includes: ['WebServer.h'],
    note: 'Built into the ESP32 Arduino core for local web pages and APIs.'
  },
  {
    id: 'esp32-sleep',
    displayName: 'ESP32 Sleep Core',
    installName: 'esp_sleep',
    installable: false,
    includes: ['esp_sleep.h'],
    note: 'Built into the ESP32 Arduino core for deep-sleep projects.'
  },
  {
    id: 'esp32-time',
    displayName: 'ESP32 Time Core',
    installName: 'time',
    installable: false,
    includes: ['time.h'],
    note: 'Built into the ESP32 Arduino core for NTP time and clock features.'
  },
  {
    id: 'wire-core',
    displayName: 'Wire I2C Core',
    installName: 'Wire',
    installable: false,
    includes: ['Wire.h'],
    note: 'I2C core used by LCD, OLED, and many sensor modules.'
  }
];

export function detectLibraries(
  code: string
): LibraryRequirement[] {
  return libraryRequirements.filter(library =>
    library.includes.some(include =>
      code.includes(`#include <${include}>`) ||
      code.includes(`#include "${include}"`)
    )
  );
}
