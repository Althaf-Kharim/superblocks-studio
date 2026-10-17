import { detectLibraries } from '../libraryRequirements';
import { parseArduinoDocument } from './arduinoModel';

export type ArduinoConversionReport = {
  sourceLineCount: number;
  reviewLineCount: number;
  estimatedConversionPercent: number;
  includes: string[];
  helperFunctions: string[];
  unsupported: string[];
  recommendedBoard: 'arduino-uno' | 'esp32' | 'esp32-cam';
  unknownIncludes: string[];
  localIncludes: string[];
  requiredLibraries: string[];
  preservedSectionCount: number;
  secretsDetected: string[];
  pythonStatus: 'compatible' | 'review-required' | 'arduino-only';
  pythonGuidance: string;
};

const knownIncludes = new Set([
  'Servo.h', 'ESP32Servo.h', 'DHT.h', 'LiquidCrystal_I2C.h',
  'Adafruit_SSD1306.h', 'Adafruit_GFX.h', 'AFMotor.h', 'BlynkSimpleEsp32.h',
  'Keypad.h', 'ArduinoJson.h', 'Adafruit_BMP280.h', 'WiFi.h',
  'WiFiClientSecure.h', 'HTTPClient.h', 'WebServer.h', 'esp_camera.h',
  'esp_sleep.h', 'Wire.h', 'time.h'
]);

export function analyseArduinoSource(source: string): ArduinoConversionReport {
  const document = parseArduinoDocument(source);
  const includes = document.includes.map(include => include.header);
  const helperFunctions = document.functions
    .map(functionModel => `${functionModel.returnType} ${functionModel.name}`)
    .filter(signature => !/\s(?:setup|loop)$/.test(signature));
  const unsupported = [
    [/\bclass\s+\w+/, 'C++ classes'],
    [/\bstruct\s+\w+/, 'C++ structs'],
    [/\btemplate\s*</, 'C++ templates'],
    [/\b(?:attachInterrupt|xTaskCreate|esp_camera_init)\s*\(/, 'advanced board API'],
    [/\b(?:WebServer|AsyncWebServer|server\.(?:on|begin|handleClient|send|send_P))\b/, 'ESP32 web-server API'],
    [/\b(?:WiFi\.(?:mode|begin|status|localIP)|HTTPClient|Blynk\.)\b/, 'ESP32 network/cloud API'],
    [/\b(?:switch|case|default)\b/, 'C++ state-machine control flow'],
    [/\b(?:ledcSetup|ledcAttachPin|ledcWrite)\s*\(/, 'ESP32 LEDC PWM API']
  ]
    .flatMap(([pattern, label]) => {
      const match = source.match(pattern as RegExp);
      if (!match || match.index === undefined) return [];
      const line = source.slice(0, match.index).split('\n').length;
      return [`Line ${line}: preserved source required for ${label}.`];
    });
  for (const macro of document.functionMacros) {
    unsupported.push(`Line ${macro.line}: function-style macro ${macro.name} is preserved as raw Arduino source.`);
  }
  for (const callback of document.callbacks) {
    if (
      callback.macro === 'BLYNK_WRITE' &&
      /^V\d+$/i.test(callback.channel)
    ) {
      unsupported.push(
        `Line ${callback.line}: ${callback.macro}(${callback.channel}) is imported as a Blynk callback block; keep the Arduino target for runnable Blynk code.`
      );
      continue;
    }
    unsupported.push(`Line ${callback.line}: ${callback.macro}(${callback.channel}) callback is preserved as raw Arduino source.`);
  }
  const recommendedBoard = /esp_camera\.h/.test(source)
    ? 'esp32-cam'
    : /#include\s*[<\"](?:WiFi|BlynkSimpleEsp32|ESP32Servo|WebServer|HTTPClient)/.test(source)
      ? 'esp32'
      : 'arduino-uno';
  const unknownIncludes = includes.filter(include => !knownIncludes.has(include));
  const localIncludes = unknownIncludes.filter(include => /^secrets\.h$/i.test(include));
  const externalIncludes = unknownIncludes.filter(include => !localIncludes.includes(include));
  const requiredLibraries = detectLibraries(source).map(library => library.displayName);
  const sourceToSourceLibraryHeaders = new Set([
    'Servo.h', 'ESP32Servo.h', 'DHT.h', 'LiquidCrystal_I2C.h',
    'Adafruit_SSD1306.h', 'Adafruit_GFX.h', 'AFMotor.h', 'Keypad.h',
    'IRremote.h', 'RTClib.h', 'EEPROM.h', 'ArduinoJson.h',
    'Adafruit_BMP280.h'
  ]);
  for (const include of document.includes) {
    if (sourceToSourceLibraryHeaders.has(include.header)) {
      unsupported.push(
        `Line ${include.line}: ${include.header} is retained as a Python-style library API; use Arduino Code for upload or provide a matching Python runtime.`
      );
    }
  }
  const secretsDetected = [
    [/BLYNK_AUTH_TOKEN\s+['\"]?[^\s'\"]+/i, 'Blynk authentication token'],
    [/\b(?:char\s+)?(?:ssid|wifi_ssid)\s*\[?\]?\s*=\s*['\"][^'\"]+/i, 'Wi-Fi network name'],
    [/\b(?:pass|password|wifi_password)\s*\[?\]?\s*=\s*['\"][^'\"]+/i, 'Wi-Fi password']
  ].flatMap(([pattern, label]) => {
    const match = source.match(pattern as RegExp);
    if (!match || match.index === undefined) return [];
    const sourceLine = source.slice(0, match.index).split('\n').length;
    return [`Line ${sourceLine}: ${label} detected. Move it to a local secrets file before sharing or saving a classroom project.`];
  });

  unsupported.push(...secretsDetected);

  for (const include of externalIncludes) {
    const includeModel = document.includes.find(item => item.header === include);
    unsupported.push(`Line ${includeModel?.line ?? '?'}: unknown library header preserved: ${include}.`);
  }

  const meaningfulSourceLines = source
    .split('\n')
    .filter(lineText => {
      const trimmed = lineText.trim();
      return Boolean(trimmed) && !trimmed.startsWith('//');
    });
  const reviewLines = new Set(
    unsupported
      .map(note => note.match(/^Line\s+(\d+)/)?.[1])
      .filter((sourceLine): sourceLine is string => Boolean(sourceLine))
  );
  const sourceLineCount = meaningfulSourceLines.length;
  const reviewLineCount = reviewLines.size;
  const estimatedConversionPercent = sourceLineCount === 0
    ? 100
    : Math.max(
      0,
      Math.round(
        ((sourceLineCount - reviewLineCount) / sourceLineCount) * 100
      )
    );

  const arduinoOnlyPatterns = [
    /ESP32 web-server API/i,
    /ESP32 network\/cloud API/i,
    /advanced board API/i,
    /BLYNK_WRITE\(/i,
    /unknown library header/i,
    /C\+\+ (?:classes|structs|templates)/i
  ];
  const pythonStatus = unsupported.length === 0
    ? 'compatible'
    : unsupported.some(note => arduinoOnlyPatterns.some(pattern => pattern.test(note)))
      ? 'arduino-only'
      : 'review-required';
  const pythonGuidance = pythonStatus === 'compatible'
    ? 'This import uses supported Blocks/Python patterns. Verify the selected board and wiring before hardware use.'
    : pythonStatus === 'review-required'
      ? 'Some source is preserved for review. Check every listed line before using generated Python on hardware.'
      : 'Keep Arduino Code as the runnable target. This project uses board-specific or unsupported APIs that cannot be safely claimed as runnable generic Python.';

  return {
    sourceLineCount,
    reviewLineCount,
    estimatedConversionPercent,
    includes,
    helperFunctions,
    unsupported,
    recommendedBoard,
    unknownIncludes: externalIncludes,
    localIncludes,
    requiredLibraries,
    preservedSectionCount: unsupported.length,
    secretsDetected,
    pythonStatus,
    pythonGuidance
  };
}
