import * as Blockly from 'blockly';

const generator =
  new Blockly.CodeGenerator('Arduino');

generator.INDENT = '  ';

const ORDER_ATOMIC = 0;
const ORDER_UNARY = 3;
const ORDER_MULTIPLICATIVE = 5;
const ORDER_ADDITIVE = 6;
const ORDER_RELATIONAL = 8;
const ORDER_EQUALITY = 9;
const ORDER_LOGICAL_AND = 13;
const ORDER_LOGICAL_OR = 14;
const ORDER_CONDITIONAL = 15;
const ORDER_NONE = 99;

let activeVariableNames =
  new Map<string, string>();

let activeIncludes = new Set<string>();
let activeGlobals = new Set<string>();
let activeHelpers = new Set<string>();
let activeSetupLines = new Set<string>();

// Board-aware generation: the app calls setTargetBoard whenever the
// selected board changes so libraries (e.g. Servo vs ESP32Servo) and
// platform-specific setup are generated correctly.
type TargetBoardId =
  | 'uno'
  | 'nano'
  | 'mega'
  | 'esp32'
  | 'esp32cam'
  | 'unknown';

let activeBoardId: TargetBoardId = 'unknown';

export function setTargetBoard(
  boardId: string | null | undefined
): void {
  activeBoardId =
    boardId === 'uno' ||
    boardId === 'nano' ||
    boardId === 'mega' ||
    boardId === 'esp32' ||
    boardId === 'esp32cam'
      ? boardId
      : 'unknown';
}

function isEsp32Board(): boolean {
  return (
    activeBoardId === 'esp32' ||
    activeBoardId === 'esp32cam'
  );
}

export function activeBoardIsEsp32(): boolean {
  return isEsp32Board();
}

type ArduinoGenerator =
  Blockly.CodeGenerator & {
    scrub_: (
      block: Blockly.Block,
      code: string,
      thisOnly?: boolean
    ) => string;
  };

(generator as ArduinoGenerator).scrub_ = (
  block,
  code,
  thisOnly = false
) => {
  const nextBlock =
    block.nextConnection?.targetBlock() ??
    null;

  const nextCode =
    thisOnly || !nextBlock
      ? ''
      : String(
          generator.blockToCode(nextBlock)
        );

  return code + nextCode;
};

function sanitiseIdentifier(
  value: string
): string {
  let result = value
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/_+/g, '_');

  if (!result) {
    result = 'variable';
  }

  if (/^[0-9]/.test(result)) {
    result = `value_${result}`;
  }

  const reservedWords = new Set([
    'auto',
    'bool',
    'break',
    'byte',
    'case',
    'char',
    'class',
    'const',
    'continue',
    'default',
    'do',
    'double',
    'else',
    'enum',
    'false',
    'float',
    'for',
    'goto',
    'if',
    'int',
    'long',
    'loop',
    'new',
    'null',
    'private',
    'protected',
    'public',
    'return',
    'setup',
    'short',
    'signed',
    'static',
    'string',
    'struct',
    'switch',
    'true',
    'unsigned',
    'void',
    'volatile',
    'while'
  ]);

  if (
    reservedWords.has(
      result.toLowerCase()
    )
  ) {
    result = `user_${result}`;
  }

  return result;
}

function buildVariableNameMap(
  workspace: Blockly.Workspace
): Map<string, string> {
  const result =
    new Map<string, string>();

  const usedNames =
    new Set<string>();

  for (
    const variable of
    workspace.getVariableMap().getAllVariables()
  ) {
    const baseName =
      sanitiseIdentifier(
        variable.getName()
      );

    let finalName = baseName;
    let suffix = 2;

    while (
      usedNames.has(finalName)
    ) {
      finalName =
        `${baseName}_${suffix}`;

      suffix += 1;
    }

    usedNames.add(finalName);

    result.set(
      variable.getId(),
      finalName
    );
  }

  return result;
}

function getVariableName(
  block: Blockly.Block
): string {
  const variableId =
    String(
      block.getFieldValue('VAR') ?? ''
    );

  return (
    activeVariableNames.get(
      variableId
    ) ?? 'variable'
  );
}

function normaliseAnalogPin(
  value: unknown
): string {
  const raw = String(value)
    .trim()
    .toUpperCase();

  if (/^A\d+$/.test(raw)) {
    return raw;
  }

  if (/^\d+$/.test(raw)) {
    return raw;
  }

  return 'A0';
}

function normalisePin(value: unknown): string {
  const raw = String(value).trim().toUpperCase();
  return /^A\d+$/.test(raw) || /^\d+$/.test(raw) ? raw : '0';
}

function ensureInclude(code: string): void {
  activeIncludes.add(code);
}

function ensureGlobal(code: string): void {
  activeGlobals.add(code);
}

function ensureHelper(code: string): void {
  activeHelpers.add(code);
}

function ensureSetupLine(code: string): void {
  activeSetupLines.add(code);
}

function servoNameForPin(pin: number): string {
  return `superblocksServo${pin}`;
}

function ensureServoInclude(): void {
  ensureInclude(
    isEsp32Board()
      ? '#include <ESP32Servo.h>'
      : '#include <Servo.h>'
  );
}

function robotActionCall(action: string): string {
  switch (action) {
    case 'STOP':
      return 'stopMoving()';
    case 'LEFT':
      return 'turnLeft()';
    case 'RIGHT':
      return 'turnRight()';
    default:
      return 'moveForward()';
  }
}

function normaliseAddress(value: unknown): string {
  const raw = String(value).trim();

  if (/^0x[0-9a-fA-F]{1,2}$/.test(raw)) {
    return raw;
  }

  if (/^\d+$/.test(raw)) {
    return raw;
  }

  return '0x27';
}

function stringLiteral(value: unknown): string {
  const text =
    String(value)
      .replaceAll('\\', '\\\\')
      .replaceAll('"', '\\"')
      .replaceAll('\n', '\\n');

  return `"${text}"`;
}

function stringValue(
  block: Blockly.Block,
  codeGenerator: Blockly.CodeGenerator,
  inputName: string
): string {
  return (
    codeGenerator.valueToCode(
      block,
      inputName,
      ORDER_NONE
    ) || '""'
  );
}

function textJoinValue(
  block: Blockly.Block,
  codeGenerator: Blockly.CodeGenerator
): string {
  const itemCount = Number(
    (
      block as Blockly.Block & {
        itemCount_?: number;
      }
    ).itemCount_ ?? 0
  );

  const parts: string[] = [];

  for (let index = 0; index < itemCount; index += 1) {
    parts.push(
      codeGenerator.valueToCode(
        block,
        `ADD${index}`,
        ORDER_NONE
      ) || '""'
    );
  }

  if (!parts.length) {
    return 'String("")';
  }

  return parts
    .map(part => `String(${part})`)
    .join(' + ');
}

function ensureHttpHelpers(): void {
  ensureInclude('#include <HTTPClient.h>');
  ensureHelper(
    `String superblocksHttpGet(String url) {\n` +
      `  HTTPClient http;\n` +
      `  http.begin(url);\n` +
      `  int statusCode = http.GET();\n` +
      `  String response = statusCode > 0 ? http.getString() : String("");\n` +
      `  http.end();\n` +
      `  return response;\n` +
      `}\n`
  );
  ensureHelper(
    `String superblocksHttpPostJson(String url, String json) {\n` +
      `  HTTPClient http;\n` +
      `  http.begin(url);\n` +
      `  http.addHeader("Content-Type", "application/json");\n` +
      `  int statusCode = http.POST(json);\n` +
      `  String response = statusCode > 0 ? http.getString() : String("");\n` +
      `  http.end();\n` +
      `  return response;\n` +
      `}\n`
  );
}

function ensureJsonHelpers(): void {
  ensureInclude('#include <ArduinoJson.h>');

  ensureHelper(
    `String superblocksJsonText(String json, String key) {\n` +
      `  DynamicJsonDocument doc(2048);\n` +
      `  DeserializationError error = deserializeJson(doc, json);\n` +
      `  if (error || !doc.containsKey(key)) {\n` +
      `    return String("");\n` +
      `  }\n` +
      `  return doc[key].as<String>();\n` +
      `}\n`
  );

  ensureHelper(
    `double superblocksJsonNumber(String json, String key) {\n` +
      `  DynamicJsonDocument doc(2048);\n` +
      `  DeserializationError error = deserializeJson(doc, json);\n` +
      `  if (error || !doc.containsKey(key)) {\n` +
      `    return 0;\n` +
      `  }\n` +
      `  return doc[key].as<double>();\n` +
      `}\n`
  );
}

function ensurePreferencesHelpers(): void {
  ensureInclude('#include <Preferences.h>');
  ensureGlobal('Preferences superblocksPrefs;');
  ensureSetupLine('superblocksPrefs.begin("superblocks", false);');
}

function ensureMqttHelpers(): void {
  ensureInclude('#include <WiFi.h>');
  ensureInclude('#include <PubSubClient.h>');
  ensureGlobal('WiFiClient superblocksMqttWifiClient;');
  ensureGlobal('PubSubClient superblocksMqttClient(superblocksMqttWifiClient);');

  ensureHelper(
    `bool superblocksMqttConnect(const char* host, int port) {\n` +
      `  superblocksMqttClient.setServer(host, port);\n` +
      `  if (superblocksMqttClient.connected()) {\n` +
      `    return true;\n` +
      `  }\n` +
      `  String clientId = String("superblocks-") + String((uint32_t)millis());\n` +
      `  return superblocksMqttClient.connect(clientId.c_str());\n` +
      `}\n`
  );
}

function ensureSdHelpers(): void {
  ensureInclude('#include <FS.h>');
  ensureInclude('#include <SD.h>');
  ensureInclude('#include <SPI.h>');
  ensureGlobal('bool superblocksSdReady = false;');
  ensureHelper(
    `bool superblocksEnsureSd() {\n` +
      `  if (superblocksSdReady) {\n` +
      `    return true;\n` +
      `  }\n` +
      `  superblocksSdReady = SD.begin();\n` +
      `  return superblocksSdReady;\n` +
      `}\n`
  );
  ensureHelper(
    `String superblocksSdReadText(const char* path) {\n` +
      `  if (!superblocksEnsureSd()) {\n` +
      `    return String("");\n` +
      `  }\n` +
      `  File file = SD.open(path, FILE_READ);\n` +
      `  if (!file) {\n` +
      `    return String("");\n` +
      `  }\n` +
      `  String data = file.readString();\n` +
      `  file.close();\n` +
      `  return data;\n` +
      `}\n`
  );
}

function ensureEsp32CamHelpers(): void {
  ensureInclude('#include <WiFi.h>');
  ensureInclude('#include <HTTPClient.h>');
  ensureInclude('#include "esp_camera.h"');
  ensureInclude('#include <WebServer.h>');

  ensureGlobal('WebServer superblocksCamServer(80);');
  ensureGlobal('bool superblocksCamServerStarted = false;');

  ensureHelper(
    `void superblocksInitEsp32Cam() {\n` +
      `  static bool started = false;\n` +
      `  if (started) {\n` +
      `    return;\n` +
      `  }\n` +
      `  camera_config_t config;\n` +
      `  config.ledc_channel = LEDC_CHANNEL_0;\n` +
      `  config.ledc_timer = LEDC_TIMER_0;\n` +
      `  config.pin_d0 = 5;\n` +
      `  config.pin_d1 = 18;\n` +
      `  config.pin_d2 = 19;\n` +
      `  config.pin_d3 = 21;\n` +
      `  config.pin_d4 = 36;\n` +
      `  config.pin_d5 = 39;\n` +
      `  config.pin_d6 = 34;\n` +
      `  config.pin_d7 = 35;\n` +
      `  config.pin_xclk = 0;\n` +
      `  config.pin_pclk = 22;\n` +
      `  config.pin_vsync = 25;\n` +
      `  config.pin_href = 23;\n` +
      `  config.pin_sccb_sda = 26;\n` +
      `  config.pin_sccb_scl = 27;\n` +
      `  config.pin_pwdn = 32;\n` +
      `  config.pin_reset = -1;\n` +
      `  config.xclk_freq_hz = 20000000;\n` +
      `  config.pixel_format = PIXFORMAT_JPEG;\n` +
      `  if (psramFound()) {\n` +
      `    config.frame_size = FRAMESIZE_VGA;\n` +
      `    config.jpeg_quality = 10;\n` +
      `    config.fb_count = 2;\n` +
      `  } else {\n` +
      `    config.frame_size = FRAMESIZE_QVGA;\n` +
      `    config.jpeg_quality = 12;\n` +
      `    config.fb_count = 1;\n` +
      `  }\n` +
      `  esp_err_t error = esp_camera_init(&config);\n` +
      `  if (error != ESP_OK) {\n` +
      `    Serial.printf("Camera init failed: 0x%x\\n", error);\n` +
      `    return;\n` +
      `  }\n` +
      `  started = true;\n` +
      `}\n`
  );

  ensureHelper(
    `void superblocksStartCamServer() {\n` +
      `  if (superblocksCamServerStarted) {\n` +
      `    superblocksCamServer.handleClient();\n` +
      `    return;\n` +
      `  }\n` +
      `  superblocksCamServer.on("/", []() {\n` +
      `    superblocksCamServer.send(200, "text/plain", String("ESP32-CAM ready. Snapshot: http://") + WiFi.localIP().toString() + String("/jpg"));\n` +
      `  });\n` +
      `  superblocksCamServer.on("/jpg", HTTP_GET, []() {\n` +
      `    camera_fb_t * frame = esp_camera_fb_get();\n` +
      `    if (!frame) {\n` +
      `      superblocksCamServer.send(500, "text/plain", "Camera capture failed");\n` +
      `      return;\n` +
      `    }\n` +
      `    superblocksCamServer.sendHeader("Access-Control-Allow-Origin", "*");\n` +
      `    superblocksCamServer.send_P(200, "image/jpeg", reinterpret_cast<const char*>(frame->buf), frame->len);\n` +
      `    esp_camera_fb_return(frame);\n` +
      `  });\n` +
      `  superblocksCamServer.begin();\n` +
      `  superblocksCamServerStarted = true;\n` +
      `}\n`
  );

  ensureHelper(
    `String superblocksSendCameraFrame(String url, String prompt) {\n` +
      `  camera_fb_t * frame = esp_camera_fb_get();\n` +
      `  if (!frame) {\n` +
      `    return String("Camera capture failed");\n` +
      `  }\n` +
      `  HTTPClient http;\n` +
      `  http.begin(url);\n` +
      `  http.addHeader("Content-Type", "image/jpeg");\n` +
      `  if (prompt.length()) {\n` +
      `    http.addHeader("X-SuperBlocks-Prompt", prompt);\n` +
      `  }\n` +
      `  int statusCode = http.POST(frame->buf, frame->len);\n` +
      `  String response = statusCode > 0 ? http.getString() : String("");\n` +
      `  http.end();\n` +
      `  esp_camera_fb_return(frame);\n` +
      `  return response;\n` +
      `}\n`
  );
}

generator.forBlock.arduino_setup = (
  block,
  codeGenerator
) => {
  const branch =
    codeGenerator.statementToCode(
      block,
      'DO'
    );

  const setupLines =
    Array.from(activeSetupLines)
      .filter(line => !branch.includes(line.trim()))
      .map(line => `${generator.INDENT}${line}\n`)
      .join('');

  return (
    `void setup() {\n` +
    `${setupLines}` +
    `${branch}` +
    `}\n\n`
  );
};

generator.forBlock.arduino_loop = (
  block,
  codeGenerator
) => {
  const branch =
    codeGenerator.statementToCode(
      block,
      'DO'
    );

  return (
    `void loop() {\n` +
    `${branch}` +
    `}\n`
  );
};

generator.forBlock.arduino_pin_mode = (
  block
) => {
  const pin = normalisePin(block.getFieldValue('PIN'));

  const mode =
    String(
      block.getFieldValue('MODE')
    );

  return `pinMode(${pin}, ${mode});\n`;
};

generator.forBlock.arduino_digital_write =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );

    const state =
      String(
        block.getFieldValue('STATE')
      );

    return (
      `digitalWrite(` +
      `${pin}, ${state});\n`
    );
  };

generator.forBlock.arduino_digital_read =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );

    return [
      `digitalRead(${pin})`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_pin_state =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );

    const state =
      String(
        block.getFieldValue('STATE')
      );

    return [
      `digitalRead(${pin}) == ${state}`,
      ORDER_EQUALITY
    ];
  };

generator.forBlock.arduino_analog_read =
  block => {
    const pin =
      normaliseAnalogPin(
        block.getFieldValue('PIN')
      );

    return [
      `analogRead(${pin})`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_flame_read =
  generator.forBlock.arduino_analog_read;
generator.forBlock.arduino_sound_sensor_read =
  generator.forBlock.arduino_analog_read;
generator.forBlock.arduino_water_level_read =
  generator.forBlock.arduino_analog_read;

generator.forBlock.arduino_pulse_in =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );
    const state =
      String(
        block.getFieldValue('STATE')
      );
    const timeout =
      Number(
        block.getFieldValue('TIMEOUT')
      );

    return [
      `pulseIn(${pin}, ${state}, ${timeout}UL)`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_pwm_write = (
  block,
  codeGenerator
) => {
  const pin =
    Number(
      block.getFieldValue('PIN')
    );

  const value =
    codeGenerator.valueToCode(
      block,
      'VALUE',
      ORDER_NONE
    ) || '0';

  return (
    `analogWrite(${pin}, ` +
    `constrain(${value}, 0, 255));\n`
  );
};

generator.forBlock.arduino_led_builtin =
  block => {
    const state =
      String(
        block.getFieldValue('STATE')
      );

    return (
      `pinMode(LED_BUILTIN, OUTPUT);\n` +
      `digitalWrite(LED_BUILTIN, ${state});\n`
    );
  };

generator.forBlock.arduino_blink_pin =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );

    const onMs =
      Number(
        block.getFieldValue('ON_MS')
      );

    const offMs =
      Number(
        block.getFieldValue('OFF_MS')
      );

    return (
      `digitalWrite(${pin}, HIGH);\n` +
      `delay(${onMs});\n` +
      `digitalWrite(${pin}, LOW);\n` +
      `delay(${offMs});\n`
    );
  };

generator.forBlock.arduino_button_pressed =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );

    return [
      `digitalRead(${pin}) == LOW`,
      ORDER_EQUALITY
    ];
  };

generator.forBlock.arduino_buzzer_tone = (
  block,
  codeGenerator
) => {
  const pin =
    Number(
      block.getFieldValue('PIN')
    );

  const frequency =
    codeGenerator.valueToCode(
      block,
      'FREQUENCY',
      ORDER_NONE
    ) || '440';

  const duration =
    Number(
      block.getFieldValue('DURATION')
    );

  return `tone(${pin}, ${frequency}, ${duration});\n`;
};

generator.forBlock.arduino_buzzer_stop =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );

    return `noTone(${pin});\n`;
  };

generator.forBlock.arduino_servo_write_pin = (
  block,
  codeGenerator
) => {
  ensureServoInclude();

  const pin =
    Number(
      block.getFieldValue('PIN')
    );

  const servoName =
    servoNameForPin(pin);

  ensureGlobal(`Servo ${servoName};`);

  const angle =
    codeGenerator.valueToCode(
      block,
      'ANGLE',
      ORDER_NONE
    ) || '90';

  return (
    `if (!${servoName}.attached()) {\n` +
    `  ${servoName}.attach(${pin});\n` +
    `}\n` +
    `${servoName}.write(constrain(${angle}, 0, 180));\n`
  );
};

generator.forBlock.arduino_servo_attach_pin =
  block => {
    ensureServoInclude();

    const name =
      String(
        block.getFieldValue('NAME')
      ).trim() || 'myServo';
    const pin =
      Number(
        block.getFieldValue('PIN')
      );

    ensureGlobal(`Servo ${name};`);

    return `${name}.attach(${pin});\n`;
  };

generator.forBlock.arduino_servo_write_named = (
  block,
  codeGenerator
) => {
  const name = String(block.getFieldValue('NAME')).trim() || 'myServo';
  const angle = codeGenerator.valueToCode(block, 'ANGLE', ORDER_NONE) || '90';
  return `${name}.write(constrain(${angle}, 0, 180));\n`;
};

generator.forBlock.arduino_servo_sweep = (
  block
) => {
  ensureServoInclude();

  const pin =
    Number(
      block.getFieldValue('PIN')
    );
  const from =
    Number(
      block.getFieldValue('FROM')
    );
  const to =
    Number(
      block.getFieldValue('TO')
    );
  const step =
    Math.max(
      1,
      Number(
        block.getFieldValue('STEP')
      )
    );
  const delayMs =
    Number(
      block.getFieldValue('DELAY')
    );
  const servoName =
    servoNameForPin(pin);
  const loopStep =
    from <= to ? step : -step;
  const comparator =
    from <= to ? '<=' : '>=';

  ensureGlobal(`Servo ${servoName};`);

  return (
    `if (!${servoName}.attached()) {\n` +
    `  ${servoName}.attach(${pin});\n` +
    `}\n` +
    `for (int angle = ${from}; angle ${comparator} ${to}; angle += ${loopStep}) {\n` +
    `  ${servoName}.write(constrain(angle, 0, 180));\n` +
    `  delay(${delayMs});\n` +
    `}\n`
  );
};

generator.forBlock.arduino_ultrasonic_cm =
  block => {
    ensureHelper(
      `long superblocksReadUltrasonicCm(int trigPin, int echoPin) {\n` +
        `  pinMode(trigPin, OUTPUT);\n` +
        `  pinMode(echoPin, INPUT);\n` +
        `  digitalWrite(trigPin, LOW);\n` +
        `  delayMicroseconds(2);\n` +
        `  digitalWrite(trigPin, HIGH);\n` +
        `  delayMicroseconds(10);\n` +
        `  digitalWrite(trigPin, LOW);\n` +
        `  unsigned long duration = pulseIn(echoPin, HIGH, 30000UL);\n` +
        `  if (duration == 0) {\n` +
        `    return -1;\n` +
        `  }\n` +
        `  return duration / 58UL;\n` +
        `}\n`
    );

    const trig =
      Number(
        block.getFieldValue('TRIG')
      );

    const echo =
      Number(
        block.getFieldValue('ECHO')
      );

    return [
      `superblocksReadUltrasonicCm(${trig}, ${echo})`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_analog_threshold = (
  block,
  codeGenerator
) => {
  const pin =
    normaliseAnalogPin(
      block.getFieldValue('PIN')
    );

  const value =
    codeGenerator.valueToCode(
      block,
      'VALUE',
      ORDER_RELATIONAL
    ) || '500';

  return [
    `analogRead(${pin}) > ${value}`,
    ORDER_RELATIONAL
  ];
};

generator.forBlock.arduino_dht_read =
  block => {
    ensureInclude('#include <DHT.h>');

    const pin =
      Number(
        block.getFieldValue('PIN')
      );

    const type =
      String(
        block.getFieldValue('TYPE')
      );

    const reading =
      String(
        block.getFieldValue('READING')
      );

    const name =
      `superblocksDht${pin}`;

    ensureGlobal(`DHT ${name}(${pin}, ${type});`);
    ensureSetupLine(`${name}.begin();`);

    return [
      reading === 'HUMIDITY'
        ? `${name}.readHumidity()`
        : `${name}.readTemperature()`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_pir_motion =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );

    return [
      `digitalRead(${pin}) == HIGH`,
      ORDER_EQUALITY
    ];
  };

generator.forBlock.arduino_touch_read =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );

    return [
      `touchRead(${pin})`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_ldr_read =
  block => {
    const pin =
      normaliseAnalogPin(
        block.getFieldValue('PIN')
      );

    return [
      `analogRead(${pin})`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_temperature_sensor_read =
  block => {
    const pin =
      normaliseAnalogPin(
        block.getFieldValue('PIN')
      );

    return [
      `analogRead(${pin})`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_soil_moisture_read =
  generator.forBlock.arduino_ldr_read;
generator.forBlock.arduino_rain_sensor_read =
  generator.forBlock.arduino_ldr_read;
generator.forBlock.arduino_gas_sensor_read =
  generator.forBlock.arduino_ldr_read;

generator.forBlock.arduino_ir_sensor_detected =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );

    return [
      `digitalRead(${pin}) == LOW`,
      ORDER_EQUALITY
    ];
  };

generator.forBlock.arduino_line_follower_detected =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );
    const state =
      String(
        block.getFieldValue('STATE')
      );

    return [
      `digitalRead(${pin}) == ${state}`,
      ORDER_EQUALITY
    ];
  };

generator.forBlock.arduino_relay_set =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );

    const state =
      String(
        block.getFieldValue('STATE')
      );

    return (
      `pinMode(${pin}, OUTPUT);\n` +
      `digitalWrite(${pin}, ${state});\n`
    );
  };

generator.forBlock.arduino_motor_l298n = (
  block,
  codeGenerator
) => {
  const in1 =
    Number(
      block.getFieldValue('IN1')
    );
  const in2 =
    Number(
      block.getFieldValue('IN2')
    );
  const ena =
    Number(
      block.getFieldValue('ENA')
    );
  const direction =
    String(
      block.getFieldValue('DIR')
    );
  const speed =
    codeGenerator.valueToCode(
      block,
      'SPEED',
      ORDER_NONE
    ) || '0';

  const state =
    direction === 'BACKWARD'
      ? ['LOW', 'HIGH']
      : direction === 'STOP'
        ? ['LOW', 'LOW']
        : ['HIGH', 'LOW'];

  return (
    `pinMode(${in1}, OUTPUT);\n` +
    `pinMode(${in2}, OUTPUT);\n` +
    `pinMode(${ena}, OUTPUT);\n` +
    `digitalWrite(${in1}, ${state[0]});\n` +
    `digitalWrite(${in2}, ${state[1]});\n` +
    `analogWrite(${ena}, constrain(${speed}, 0, 255));\n`
  );
};

generator.forBlock.arduino_afmotor_declare =
  block => {
    ensureInclude('#include <AFMotor.h>');

    const name =
      String(
        block.getFieldValue('NAME')
      ).trim() || 'motor1';
    const port =
      Number(
        block.getFieldValue('PORT')
      );

    ensureGlobal(
      `AF_DCMotor ${name}(${port});`
    );

    return '';
  };

generator.forBlock.arduino_define_alias =
  block => {
    const name =
      String(
        block.getFieldValue('NAME')
      ).trim() || 'trigPin';
    const value =
      String(
        block.getFieldValue('VALUE')
      ).trim() || '0';

    return `#define ${name} ${value}\n`;
  };

generator.forBlock.arduino_robot_car_config = (
  block,
  codeGenerator
) => {
  ensureInclude('#include <AFMotor.h>');
  const trigPin =
    Number(
      block.getFieldValue('TRIG_PIN')
    );
  const echoPin =
    Number(
      block.getFieldValue('ECHO_PIN')
    );
  const speed =
    codeGenerator.valueToCode(
      block,
      'SPEED',
      ORDER_NONE
    ) || '200';

  ensureGlobal('AF_DCMotor motor1(1);');
  ensureGlobal('AF_DCMotor motor2(2);');
  ensureGlobal('AF_DCMotor motor3(3);');
  ensureGlobal('AF_DCMotor motor4(4);');

  ensureHelper(
    `int getDistance() {\n` +
      `  digitalWrite(${trigPin}, LOW);\n` +
      `  delayMicroseconds(2);\n` +
      `  digitalWrite(${trigPin}, HIGH);\n` +
      `  delayMicroseconds(10);\n` +
      `  digitalWrite(${trigPin}, LOW);\n` +
      `  unsigned long duration = pulseIn(${echoPin}, HIGH, 30000UL);\n` +
      `  if (duration == 0) {\n` +
      `    return -1;\n` +
      `  }\n` +
      `  return int(duration * 0.034 / 2);\n` +
      `}\n`
  );

  ensureHelper(
    `void moveForward() {\n` +
      `  motor1.setSpeed(${speed});\n` +
      `  motor2.setSpeed(${speed});\n` +
      `  motor3.setSpeed(${speed});\n` +
      `  motor4.setSpeed(${speed});\n` +
      `  motor1.run(FORWARD);\n` +
      `  motor2.run(FORWARD);\n` +
      `  motor3.run(FORWARD);\n` +
      `  motor4.run(FORWARD);\n` +
      `}\n`
  );

  ensureHelper(
    `void stopMoving() {\n` +
      `  motor1.run(RELEASE);\n` +
      `  motor2.run(RELEASE);\n` +
      `  motor3.run(RELEASE);\n` +
      `  motor4.run(RELEASE);\n` +
      `}\n`
  );

  ensureHelper(
    `void turnLeft() {\n` +
      `  motor1.run(BACKWARD);\n` +
      `  motor2.run(BACKWARD);\n` +
      `  motor3.run(FORWARD);\n` +
      `  motor4.run(FORWARD);\n` +
      `}\n`
  );

  ensureHelper(
    `void turnRight() {\n` +
      `  motor1.run(FORWARD);\n` +
      `  motor2.run(FORWARD);\n` +
      `  motor3.run(BACKWARD);\n` +
      `  motor4.run(BACKWARD);\n` +
      `}\n`
  );

  return (
    `pinMode(${trigPin}, OUTPUT);\n` +
    `pinMode(${echoPin}, INPUT);\n`
  );
};

generator.forBlock.arduino_robot_action =
  block =>
    `${robotActionCall(String(block.getFieldValue('ACTION') ?? 'FORWARD'))};\n`;

generator.forBlock.arduino_robot_action_timed = (
  block,
  codeGenerator
) => {
  const action =
    String(
      block.getFieldValue('ACTION') ?? 'FORWARD'
    );
  const speed =
    codeGenerator.valueToCode(
      block,
      'SPEED',
      ORDER_NONE
    ) || '180';
  const duration =
    codeGenerator.valueToCode(
      block,
      'DURATION',
      ORDER_NONE
    ) || '500';
  const brake =
    String(
      block.getFieldValue('BRAKE') ?? 'YES'
    ) === 'YES';

  const lines: string[] = [];

  if (action === 'FORWARD') {
    ensureHelper(
      `void moveForwardWithSpeed(int speed) {\n` +
        `  motor1.setSpeed(constrain(speed, 0, 255));\n` +
        `  motor2.setSpeed(constrain(speed, 0, 255));\n` +
        `  motor3.setSpeed(constrain(speed, 0, 255));\n` +
        `  motor4.setSpeed(constrain(speed, 0, 255));\n` +
        `  motor1.run(FORWARD);\n` +
        `  motor2.run(FORWARD);\n` +
        `  motor3.run(FORWARD);\n` +
        `  motor4.run(FORWARD);\n` +
        `}\n`
    );
    lines.push(`moveForwardWithSpeed(${speed});`);
  } else {
    lines.push(`${robotActionCall(action)};`);
  }

  lines.push(`delay(${duration});`);

  if (brake) {
    lines.push('stopMoving();');
  }

  return lines.join('\n') + '\n';
};

generator.forBlock.arduino_robot_distance =
  () => [
    'getDistance()',
    ORDER_ATOMIC
  ];

generator.forBlock.arduino_motor_bts7960 = (
  block,
  codeGenerator
) => {
  const lpwm =
    Number(
      block.getFieldValue('LPWM')
    );
  const rpwm =
    Number(
      block.getFieldValue('RPWM')
    );
  const direction =
    String(
      block.getFieldValue('DIRECTION') ?? 'FORWARD'
    );
  const speed =
    codeGenerator.valueToCode(
      block,
      'SPEED',
      ORDER_NONE
    ) || '180';

  const clamped =
    `constrain(${speed}, 0, 255)`;

  if (direction === 'BACKWARD') {
    return (
      `pinMode(${lpwm}, OUTPUT);\n` +
      `pinMode(${rpwm}, OUTPUT);\n` +
      `analogWrite(${lpwm}, 0);\n` +
      `analogWrite(${rpwm}, ${clamped});\n`
    );
  }

  return (
    `pinMode(${lpwm}, OUTPUT);\n` +
    `pinMode(${rpwm}, OUTPUT);\n` +
    `analogWrite(${lpwm}, ${clamped});\n` +
    `analogWrite(${rpwm}, 0);\n`
  );
};

generator.forBlock.arduino_stepper_move = (
  block,
  codeGenerator
) => {
  ensureInclude('#include <Stepper.h>');

  const pin1 =
    Number(
      block.getFieldValue('PIN1')
    );
  const pin2 =
    Number(
      block.getFieldValue('PIN2')
    );
  const pin3 =
    Number(
      block.getFieldValue('PIN3')
    );
  const pin4 =
    Number(
      block.getFieldValue('PIN4')
    );
  const steps =
    codeGenerator.valueToCode(
      block,
      'STEPS',
      ORDER_NONE
    ) || '200';
  const rpm =
    codeGenerator.valueToCode(
      block,
      'RPM',
      ORDER_NONE
    ) || '12';

  const name =
    `superblocksStepper_${pin1}_${pin2}_${pin3}_${pin4}`;

  ensureGlobal(
    `Stepper ${name}(2048, ${pin1}, ${pin3}, ${pin2}, ${pin4});`
  );

  return (
    `${name}.setSpeed(${rpm});\n` +
    `${name}.step(${steps});\n`
  );
};

generator.forBlock.arduino_pan_tilt_servo = (
  block,
  codeGenerator
) => {
  ensureServoInclude();

  const panPin =
    Number(
      block.getFieldValue('PAN_PIN')
    );
  const tiltPin =
    Number(
      block.getFieldValue('TILT_PIN')
    );
  const panAngle =
    codeGenerator.valueToCode(
      block,
      'PAN_ANGLE',
      ORDER_NONE
    ) || '90';
  const tiltAngle =
    codeGenerator.valueToCode(
      block,
      'TILT_ANGLE',
      ORDER_NONE
    ) || '90';

  const panServo =
    servoNameForPin(panPin);
  const tiltServo =
    servoNameForPin(tiltPin);

  ensureGlobal(`Servo ${panServo};`);
  ensureGlobal(`Servo ${tiltServo};`);
  ensureSetupLine(
    `if (!${panServo}.attached()) { ${panServo}.attach(${panPin}); }`
  );
  ensureSetupLine(
    `if (!${tiltServo}.attached()) { ${tiltServo}.attach(${tiltPin}); }`
  );

  return (
    `if (!${panServo}.attached()) {\n` +
    `  ${panServo}.attach(${panPin});\n` +
    `}\n` +
    `if (!${tiltServo}.attached()) {\n` +
    `  ${tiltServo}.attach(${tiltPin});\n` +
    `}\n` +
    `${panServo}.write(constrain(${panAngle}, 0, 180));\n` +
    `${tiltServo}.write(constrain(${tiltAngle}, 0, 180));\n`
  );
};

generator.forBlock.arduino_rgb_led = (
  block,
  codeGenerator
) => {
  const redPin =
    Number(
      block.getFieldValue('RED_PIN')
    );
  const greenPin =
    Number(
      block.getFieldValue('GREEN_PIN')
    );
  const bluePin =
    Number(
      block.getFieldValue('BLUE_PIN')
    );
  const red =
    codeGenerator.valueToCode(
      block,
      'RED',
      ORDER_NONE
    ) || '0';
  const green =
    codeGenerator.valueToCode(
      block,
      'GREEN',
      ORDER_NONE
    ) || '0';
  const blue =
    codeGenerator.valueToCode(
      block,
      'BLUE',
      ORDER_NONE
    ) || '0';

  return (
    `pinMode(${redPin}, OUTPUT);\n` +
    `pinMode(${greenPin}, OUTPUT);\n` +
    `pinMode(${bluePin}, OUTPUT);\n` +
    `analogWrite(${redPin}, constrain(${red}, 0, 255));\n` +
    `analogWrite(${greenPin}, constrain(${green}, 0, 255));\n` +
    `analogWrite(${bluePin}, constrain(${blue}, 0, 255));\n`
  );
};

generator.forBlock.arduino_led_set_pin =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );
    const state =
      String(
        block.getFieldValue('STATE')
      );

    return (
      `pinMode(${pin}, OUTPUT);\n` +
      `digitalWrite(${pin}, ${state});\n`
    );
  };

generator.forBlock.arduino_state_constant =
  block => [
    String(
      block.getFieldValue('STATE')
    ) || 'HIGH',
    ORDER_ATOMIC
  ];

generator.forBlock.arduino_comment_title =
  block =>
    `// ${String(block.getFieldValue('TEXT') || '').trim()}\n`;

generator.forBlock.arduino_comment_line =
  block =>
    `// ${String(block.getFieldValue('TEXT') || '').trim()}\n`;

generator.forBlock.arduino_text =
  block => {
    const text =
      String(
        block.getFieldValue('TEXT')
      )
        .replaceAll('\\', '\\\\')
        .replaceAll('"', '\\"')
        .replaceAll('\n', '\\n');

    return [`"${text}"`, ORDER_ATOMIC];
  };

generator.forBlock.arduino_text_contains = (
  block,
  codeGenerator
) => {
  const text =
    stringValue(
      block,
      codeGenerator,
      'TEXT'
    );
  const part =
    stringValue(
      block,
      codeGenerator,
      'PART'
    );

  return [
    `String(${text}).indexOf(String(${part})) >= 0`,
    ORDER_RELATIONAL
  ];
};

generator.forBlock.arduino_text_startswith = (
  block,
  codeGenerator
) => {
  const text =
    stringValue(
      block,
      codeGenerator,
      'TEXT'
    );
  const part =
    stringValue(
      block,
      codeGenerator,
      'PART'
    );

  return [
    `String(${text}).startsWith(String(${part}))`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.arduino_text_endswith = (
  block,
  codeGenerator
) => {
  const text =
    stringValue(
      block,
      codeGenerator,
      'TEXT'
    );
  const part =
    stringValue(
      block,
      codeGenerator,
      'PART'
    );

  return [
    `String(${text}).endsWith(String(${part}))`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.arduino_text_replace = (
  block,
  codeGenerator
) => {
  const text =
    stringValue(
      block,
      codeGenerator,
      'TEXT'
    );
  const from =
    stringValue(
      block,
      codeGenerator,
      'FROM'
    );
  const to =
    stringValue(
      block,
      codeGenerator,
      'TO'
    );

  return [
    `([](){ String _sb = String(${text}); _sb.replace(String(${from}), String(${to})); return _sb; })()`,
    ORDER_CONDITIONAL
  ];
};

generator.forBlock.arduino_text_change_case = (
  block,
  codeGenerator
) => {
  const text =
    stringValue(
      block,
      codeGenerator,
      'TEXT'
    );
  const mode =
    String(
      block.getFieldValue('MODE') ?? 'UPPER'
    );
  const op =
    mode === 'LOWER'
      ? 'toLowerCase'
      : 'toUpperCase';

  return [
    `([](){ String _sb = String(${text}); _sb.${op}(); return _sb; })()`,
    ORDER_CONDITIONAL
  ];
};

generator.forBlock.arduino_text_trim = (
  block,
  codeGenerator
) => {
  const text =
    stringValue(
      block,
      codeGenerator,
      'TEXT'
    );

  return [
    `([](){ String _sb = String(${text}); _sb.trim(); return _sb; })()`,
    ORDER_CONDITIONAL
  ];
};

generator.forBlock.arduino_text_char_at = (
  block,
  codeGenerator
) => {
  const index =
    codeGenerator.valueToCode(
      block,
      'INDEX',
      ORDER_NONE
    ) || '0';
  const text =
    stringValue(
      block,
      codeGenerator,
      'TEXT'
    );

  return [
    `String(String(${text}).charAt(${index}))`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.arduino_text_index_of = (
  block,
  codeGenerator
) => {
  const text =
    stringValue(
      block,
      codeGenerator,
      'TEXT'
    );
  const part =
    stringValue(
      block,
      codeGenerator,
      'PART'
    );

  return [
    `String(${text}).indexOf(String(${part}))`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.arduino_text_to_number = (
  block,
  codeGenerator
) => {
  const text =
    stringValue(
      block,
      codeGenerator,
      'TEXT'
    );

  return [
    `String(${text}).toFloat()`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.arduino_number_to_text = (
  block,
  codeGenerator
) => {
  const value =
    codeGenerator.valueToCode(
      block,
      'VALUE',
      ORDER_NONE
    ) || '0';

  return [
    `String(${value})`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.arduino_json_get_text = (
  block,
  codeGenerator
) => {
  ensureJsonHelpers();

  const key =
    stringLiteral(
      block.getFieldValue('KEY')
    );
  const json =
    stringValue(
      block,
      codeGenerator,
      'JSON'
    );

  return [
    `superblocksJsonText(String(${json}), ${key})`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.arduino_json_get_number = (
  block,
  codeGenerator
) => {
  ensureJsonHelpers();

  const key =
    stringLiteral(
      block.getFieldValue('KEY')
    );
  const json =
    stringValue(
      block,
      codeGenerator,
      'JSON'
    );

  return [
    `superblocksJsonNumber(String(${json}), ${key})`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.arduino_storage_set = (
  block,
  codeGenerator
) => {
  ensurePreferencesHelpers();

  const key =
    stringLiteral(
      block.getFieldValue('KEY')
    );
  const value =
    stringValue(
      block,
      codeGenerator,
      'VALUE'
    );

  return `superblocksPrefs.putString(${key}, String(${value}));\n`;
};

generator.forBlock.arduino_storage_get = (
  block,
  codeGenerator
) => {
  ensurePreferencesHelpers();

  const key =
    stringLiteral(
      block.getFieldValue('KEY')
    );
  const defaultValue =
    stringValue(
      block,
      codeGenerator,
      'DEFAULT'
    );

  return [
    `superblocksPrefs.getString(${key}, String(${defaultValue}))`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.arduino_raw_expression =
  block => {
    return [
      String(
        block.getFieldValue('CODE') ?? '0'
      ).trim() || '0',
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_ternary_value = (
  block,
  codeGenerator
) => {
  const condition =
    codeGenerator.valueToCode(
      block,
      'CONDITION',
      ORDER_NONE
    ) || 'false';
  const whenTrue =
    codeGenerator.valueToCode(
      block,
      'WHEN_TRUE',
      ORDER_NONE
    ) || '0';
  const whenFalse =
    codeGenerator.valueToCode(
      block,
      'WHEN_FALSE',
      ORDER_NONE
    ) || '0';

  return [
    `((${condition}) ? ${whenTrue} : ${whenFalse})`,
    ORDER_CONDITIONAL
  ];
};

generator.forBlock.arduino_raw_statement =
  block => {
    const raw =
      String(
        block.getFieldValue('CODE') ?? ''
      ).trim();

    if (!raw) {
      return '';
    }

    return raw.endsWith(';')
      ? `${raw}\n`
      : `${raw};\n`;
  };

generator.forBlock.arduino_raw_function = block => {
  const source = String(block.getFieldValue('CODE') ?? '').trim();
  return source ? `${source}\n` : '';
};

generator.forBlock.arduino_raw_global = block => {
  const source = String(block.getFieldValue('CODE') ?? '').trim();
  return source ? `${source}\n` : '';
};

generator.forBlock.arduino_return_statement =
  () => `return;\n`;

generator.forBlock.arduino_return_value = (block, codeGenerator) =>
  `return ${codeGenerator.valueToCode(block, 'VALUE', ORDER_NONE) || '0'};\n`;

generator.forBlock.arduino_break_statement =
  () => `break;\n`;

generator.forBlock.arduino_continue_statement =
  () => `continue;\n`;

generator.forBlock.arduino_lcd_print = (
  block,
  codeGenerator
) => {
  ensureInclude('#include <Wire.h>');
  ensureInclude('#include <LiquidCrystal_I2C.h>');

  const address =
    normaliseAddress(
      block.getFieldValue('ADDRESS')
    );

  const row =
    Number(
      block.getFieldValue('ROW')
    );

  const col =
    Number(
      block.getFieldValue('COL')
    );

  const text =
    stringValue(
      block,
      codeGenerator,
      'TEXT'
    );

  const name =
    `superblocksLcd${address.replace(/\W/g, '')}`;

  ensureGlobal(
    `LiquidCrystal_I2C ${name}(${address}, 16, 2);`
  );
  ensureSetupLine(`${name}.init();`);
  ensureSetupLine(`${name}.backlight();`);

  return (
    `${name}.setCursor(${col}, ${row});\n` +
    `${name}.print(${text});\n`
  );
};

generator.forBlock.arduino_lcd_init =
  block => {
    ensureInclude('#include <Wire.h>');
    ensureInclude('#include <LiquidCrystal_I2C.h>');

    const address =
      normaliseAddress(
        block.getFieldValue('ADDRESS')
      );
    const cols =
      Number(
        block.getFieldValue('COLS')
      );
    const rows =
      Number(
        block.getFieldValue('ROWS')
      );
    const state =
      String(
        block.getFieldValue('STATE')
      );
    const name =
      `superblocksLcd${address.replace(/\W/g, '')}`;

    ensureGlobal(
      `LiquidCrystal_I2C ${name}(${address}, ${cols}, ${rows});`
    );
    ensureSetupLine(`${name}.init();`);
    if (state === 'OFF') {
      ensureSetupLine(`${name}.noBacklight();`);
      return `${name}.noBacklight();\n`;
    }
    ensureSetupLine(`${name}.backlight();`);
    return `${name}.backlight();\n`;
  };

generator.forBlock.arduino_oled_print = (
  block,
  codeGenerator
) => {
  ensureOledGraphicsCommon();
  ensureHelper(
    `void superblocksOledPrintAt(int x, int y, int size, const String &text) {\n` +
      `  superblocksOled.clearDisplay();\n` +
      `  superblocksOled.setTextSize(size);\n` +
      `  superblocksOled.setTextColor(SSD1306_WHITE);\n` +
      `  superblocksOled.setCursor(x, y);\n` +
      `  superblocksOled.print(text);\n` +
      `  superblocksOled.display();\n` +
      `}\n`
  );

  const x =
    Number(
      block.getFieldValue('X')
    );
  const y =
    Number(
      block.getFieldValue('Y')
    );
  const size =
    Number(
      block.getFieldValue('SIZE')
    );
  const text =
    stringValue(
      block,
      codeGenerator,
      'TEXT'
    );

  return `superblocksOledPrintAt(${x}, ${y}, ${size}, ${text});\n`;
};

generator.forBlock.arduino_lcd_clear =
  block => {
    ensureInclude('#include <Wire.h>');
    ensureInclude('#include <LiquidCrystal_I2C.h>');

    const address =
      normaliseAddress(
        block.getFieldValue('ADDRESS')
      );

    const name =
      `superblocksLcd${address.replace(/\W/g, '')}`;

    ensureGlobal(
      `LiquidCrystal_I2C ${name}(${address}, 16, 2);`
    );
    ensureSetupLine(`${name}.init();`);
    ensureSetupLine(`${name}.backlight();`);

    return `${name}.clear();\n`;
  };

generator.forBlock.arduino_lcd_backlight =
  block => {
    ensureInclude('#include <Wire.h>');
    ensureInclude('#include <LiquidCrystal_I2C.h>');

    const address =
      normaliseAddress(
        block.getFieldValue('ADDRESS')
      );
    const state =
      String(
        block.getFieldValue('STATE')
      );

    const name =
      `superblocksLcd${address.replace(/\W/g, '')}`;

    ensureGlobal(
      `LiquidCrystal_I2C ${name}(${address}, 16, 2);`
    );
    ensureSetupLine(`${name}.init();`);
    ensureSetupLine(`${name}.backlight();`);

    return state === 'OFF'
      ? `${name}.noBacklight();\n`
      : `${name}.backlight();\n`;
  };

generator.forBlock.arduino_lcd_set_cursor =
  block => {
    ensureInclude('#include <Wire.h>');
    ensureInclude('#include <LiquidCrystal_I2C.h>');

    const address =
      normaliseAddress(
        block.getFieldValue('ADDRESS')
      );
    const row =
      Number(
        block.getFieldValue('ROW')
      );
    const col =
      Number(
        block.getFieldValue('COL')
      );

    const name =
      `superblocksLcd${address.replace(/\W/g, '')}`;

    ensureGlobal(
      `LiquidCrystal_I2C ${name}(${address}, 16, 2);`
    );
    ensureSetupLine(`${name}.init();`);
    ensureSetupLine(`${name}.backlight();`);

    return `${name}.setCursor(${col}, ${row});\n`;
  };

generator.forBlock.arduino_lcd_clear_row =
  block => {
    ensureInclude('#include <Wire.h>');
    ensureInclude('#include <LiquidCrystal_I2C.h>');

    const address =
      normaliseAddress(
        block.getFieldValue('ADDRESS')
      );
    const row =
      Number(
        block.getFieldValue('ROW')
      );
    const width =
      Number(
        block.getFieldValue('WIDTH')
      );
    const name =
      `superblocksLcd${address.replace(/\W/g, '')}`;

    ensureGlobal(
      `LiquidCrystal_I2C ${name}(${address}, 16, 2);`
    );
    ensureSetupLine(`${name}.init();`);
    ensureSetupLine(`${name}.backlight();`);
    ensureHelper(
      `String superblocksSpaces(int count) {\n` +
        `  String out = "";\n` +
        `  for (int i = 0; i < count; i++) {\n` +
        `    out += " ";\n` +
        `  }\n` +
        `  return out;\n` +
        `}\n`
    );

    return (
      `${name}.setCursor(0, ${row});\n` +
      `${name}.print(superblocksSpaces(${width}));\n` +
      `${name}.setCursor(0, ${row});\n`
    );
  };

generator.forBlock.arduino_lcd_scroll =
  block => {
    ensureInclude('#include <Wire.h>');
    ensureInclude('#include <LiquidCrystal_I2C.h>');

    const address =
      normaliseAddress(
        block.getFieldValue('ADDRESS')
      );
    const dir =
      String(
        block.getFieldValue('DIR') ?? 'LEFT'
      );
    const count =
      Number(
        block.getFieldValue('COUNT')
      );
    const name =
      `superblocksLcd${address.replace(/\W/g, '')}`;

    ensureGlobal(
      `LiquidCrystal_I2C ${name}(${address}, 16, 2);`
    );
    ensureSetupLine(`${name}.init();`);
    ensureSetupLine(`${name}.backlight();`);

    const action =
      dir === 'RIGHT'
        ? `${name}.scrollDisplayRight();`
        : `${name}.scrollDisplayLeft();`;

    return (
      `for (int i = 0; i < ${count}; i++) {\n` +
      `  ${action}\n` +
      `}\n`
    );
  };

generator.forBlock.arduino_oled_clear =
  () => {
    ensureInclude('#include <Wire.h>');
    ensureInclude('#include <Adafruit_GFX.h>');
    ensureInclude('#include <Adafruit_SSD1306.h>');

    ensureGlobal(
      'Adafruit_SSD1306 superblocksOled(128, 64, &Wire, -1);'
    );
    ensureSetupLine('superblocksOled.begin(SSD1306_SWITCHCAPVCC, 0x3C);');
    ensureSetupLine('superblocksOled.clearDisplay();');

    return (
      `superblocksOled.clearDisplay();\n` +
      `superblocksOled.display();\n`
    );
  };

generator.forBlock.arduino_oled_line = (
  block,
  codeGenerator
) => {
  ensureInclude('#include <Wire.h>');
  ensureInclude('#include <Adafruit_GFX.h>');
  ensureInclude('#include <Adafruit_SSD1306.h>');
  ensureGlobal(
    'Adafruit_SSD1306 superblocksOled(128, 64, &Wire, -1);'
  );
  ensureSetupLine('superblocksOled.begin(SSD1306_SWITCHCAPVCC, 0x3C);');
  ensureSetupLine('superblocksOled.clearDisplay();');

  const x1 =
    codeGenerator.valueToCode(
      block,
      'X1',
      ORDER_NONE
    ) || '0';
  const y1 =
    codeGenerator.valueToCode(
      block,
      'Y1',
      ORDER_NONE
    ) || '0';
  const x2 =
    codeGenerator.valueToCode(
      block,
      'X2',
      ORDER_NONE
    ) || '20';
  const y2 =
    codeGenerator.valueToCode(
      block,
      'Y2',
      ORDER_NONE
    ) || '20';

  return (
    `superblocksOled.drawLine(${x1}, ${y1}, ${x2}, ${y2}, SSD1306_WHITE);\n` +
    `superblocksOled.display();\n`
  );
};

generator.forBlock.arduino_oled_rect = (
  block,
  codeGenerator
) => {
  ensureInclude('#include <Wire.h>');
  ensureInclude('#include <Adafruit_GFX.h>');
  ensureInclude('#include <Adafruit_SSD1306.h>');
  ensureGlobal(
    'Adafruit_SSD1306 superblocksOled(128, 64, &Wire, -1);'
  );
  ensureSetupLine('superblocksOled.begin(SSD1306_SWITCHCAPVCC, 0x3C);');
  ensureSetupLine('superblocksOled.clearDisplay();');

  const mode =
    String(
      block.getFieldValue('MODE') ?? 'OUTLINE'
    );
  const x =
    codeGenerator.valueToCode(
      block,
      'X',
      ORDER_NONE
    ) || '0';
  const y =
    codeGenerator.valueToCode(
      block,
      'Y',
      ORDER_NONE
    ) || '0';
  const w =
    codeGenerator.valueToCode(
      block,
      'W',
      ORDER_NONE
    ) || '16';
  const h =
    codeGenerator.valueToCode(
      block,
      'H',
      ORDER_NONE
    ) || '16';

  const draw =
    mode === 'FILLED'
      ? `superblocksOled.fillRect(${x}, ${y}, ${w}, ${h}, SSD1306_WHITE);`
      : `superblocksOled.drawRect(${x}, ${y}, ${w}, ${h}, SSD1306_WHITE);`;

  return `${draw}\nsuperblocksOled.display();\n`;
};

generator.forBlock.arduino_wifi_connect =
  block => {
    ensureInclude('#include <WiFi.h>');

    const ssid =
      stringLiteral(
        block.getFieldValue('SSID')
      );

    const password =
      stringLiteral(
        block.getFieldValue('PASSWORD')
      );

    return (
      `WiFi.begin(${ssid}, ${password});\n` +
      `while (WiFi.status() != WL_CONNECTED) {\n` +
      `  delay(500);\n` +
      `}\n`
    );
  };

generator.forBlock.arduino_wifi_disconnect =
  () => {
    ensureInclude('#include <WiFi.h>');
    return `WiFi.disconnect(true);\n`;
  };

generator.forBlock.arduino_wifi_connected =
  () => {
    ensureInclude('#include <WiFi.h>');

    return [
      'WiFi.status() == WL_CONNECTED',
      ORDER_EQUALITY
    ];
  };

generator.forBlock.arduino_wifi_local_ip =
  () => {
    ensureInclude('#include <WiFi.h>');

    return [
      'WiFi.localIP().toString()',
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_wifi_rssi =
  () => {
    ensureInclude('#include <WiFi.h>');

    return [
      'WiFi.RSSI()',
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_wifi_wait_connected =
  block => {
    ensureInclude('#include <WiFi.h>');

    const timeout =
      Number(
        block.getFieldValue('TIMEOUT')
      ) || 10000;

    return (
      `unsigned long superblocksWifiStart = millis();\n` +
      `while (WiFi.status() != WL_CONNECTED && millis() - superblocksWifiStart < ${timeout}) {\n` +
      `  delay(200);\n` +
      `}\n`
    );
  };

generator.forBlock.arduino_wifi_status_text =
  () => {
    ensureInclude('#include <WiFi.h>');
    return [
      `(WiFi.status() == WL_CONNECTED ? String("CONNECTED") : String("DISCONNECTED"))`,
      ORDER_CONDITIONAL
    ];
  };

generator.forBlock.arduino_http_get =
  block => {
    ensureHttpHelpers();

    const url =
      stringLiteral(
        block.getFieldValue('URL')
      );

    return [
      `superblocksHttpGet(${url})`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_http_post_json = (
  block,
  codeGenerator
) => {
  ensureHttpHelpers();

  const url =
    stringLiteral(
      block.getFieldValue('URL')
    );

  const json =
    stringValue(
      block,
      codeGenerator,
      'JSON'
    );

  return [
    `superblocksHttpPostJson(${url}, ${json})`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.arduino_iot_send_value = (
  block,
  codeGenerator
) => {
  ensureHttpHelpers();

  const url =
    stringLiteral(
      block.getFieldValue('URL')
    );

  const name =
    String(
      block.getFieldValue('NAME')
    )
      .replaceAll('\\', '\\\\')
      .replaceAll('"', '\\"');

  const value =
    codeGenerator.valueToCode(
      block,
      'VALUE',
      ORDER_NONE
    ) || '0';

  return (
    `superblocksHttpPostJson(${url}, ` +
    `String("{\\"${name}\\":") + String(${value}) + String("}"));\n`
  );
};

generator.forBlock.arduino_ai_ask = (
  block,
  codeGenerator
) => {
  ensureHttpHelpers();

  const url =
    stringLiteral(
      block.getFieldValue('URL')
    );

  const prompt =
    stringValue(
      block,
      codeGenerator,
      'PROMPT'
    );

  return [
    `superblocksHttpPostJson(${url}, String("{\\"prompt\\":\\"") + ${prompt} + String("\\"}"))`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.arduino_mqtt_publish = (
  block,
  codeGenerator
) => {
  ensureMqttHelpers();

  const host =
    stringLiteral(
      block.getFieldValue('HOST')
    );
  const port =
    Number(
      block.getFieldValue('PORT')
    ) || 1883;
  const topic =
    stringLiteral(
      block.getFieldValue('TOPIC')
    );
  const payload =
    stringValue(
      block,
      codeGenerator,
      'PAYLOAD'
    );

  return (
    `superblocksMqttConnect(${host}, ${port});\n` +
    `superblocksMqttClient.publish(${topic}, String(${payload}).c_str());\n` +
    `superblocksMqttClient.loop();\n`
  );
};

generator.forBlock.arduino_mqtt_connected =
  () => {
    ensureMqttHelpers();
    return [
      'superblocksMqttClient.connected()',
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_esp32cam_begin =
  () => {
    ensureEsp32CamHelpers();
    return `superblocksInitEsp32Cam();\n`;
  };

generator.forBlock.arduino_esp32cam_stream_server =
  () => {
    ensureEsp32CamHelpers();
    return `superblocksStartCamServer();\n`;
  };

generator.forBlock.arduino_esp32cam_capture_post = (
  block,
  codeGenerator
) => {
  ensureEsp32CamHelpers();

  const url =
    stringLiteral(
      block.getFieldValue('URL')
    );

  const prompt =
    stringValue(
      block,
      codeGenerator,
      'PROMPT'
    );

  return (
    `Serial.println(superblocksSendCameraFrame(${url}, ${prompt}));\n`
  );
};

generator.forBlock.arduino_esp32cam_flash =
  block => {
    const state =
      String(
        block.getFieldValue('STATE') ?? 'OFF'
      );

    return (
      `pinMode(4, OUTPUT);\n` +
      `digitalWrite(4, ${state === 'ON' ? 'HIGH' : 'LOW'});\n`
    );
  };

generator.forBlock.arduino_sd_write_text = (
  block,
  codeGenerator
) => {
  ensureSdHelpers();

  const path =
    stringLiteral(
      block.getFieldValue('PATH')
    );
  const text =
    stringValue(
      block,
      codeGenerator,
      'TEXT'
    );

  return (
    `if (superblocksEnsureSd()) {\n` +
    `  File superblocksFile = SD.open(${path}, FILE_WRITE);\n` +
    `  if (superblocksFile) {\n` +
    `    superblocksFile.print(${text});\n` +
    `    superblocksFile.close();\n` +
    `  }\n` +
    `}\n`
  );
};

generator.forBlock.arduino_sd_read_text =
  block => {
    ensureSdHelpers();

    const path =
      stringLiteral(
        block.getFieldValue('PATH')
      );

    return [
      `superblocksSdReadText(${path})`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_dac_write = (
  block,
  codeGenerator
) => {
  const pin =
    Number(
      block.getFieldValue('PIN')
    );
  const value =
    codeGenerator.valueToCode(
      block,
      'VALUE',
      ORDER_NONE
    ) || '0';

  return `dacWrite(${pin}, constrain(${value}, 0, 255));\n`;
};

generator.forBlock.arduino_hall_read =
  () => [
    'hallRead()',
    ORDER_ATOMIC
  ];

generator.forBlock.arduino_esp32cam_note =
  () => {
    return (
      `// ESP32-CAM projects need stable 5V power and the correct AI Thinker board profile.\n` +
      `// Use WiFi plus the camera blocks to build streaming and AI-vision lessons.\n`
    );
  };

generator.forBlock.arduino_deep_sleep =
  block => {
    ensureInclude('#include <esp_sleep.h>');

    const ms =
      Number(
        block.getFieldValue('MS')
      );

    return (
      `esp_sleep_enable_timer_wakeup(${ms}ULL * 1000ULL);\n` +
      `esp_deep_sleep_start();\n`
    );
  };

generator.forBlock.arduino_if_else = (
  block,
  codeGenerator
) => {
  const condition =
    codeGenerator.valueToCode(
      block,
      'CONDITION',
      ORDER_NONE
    ) || 'false';

  const thenBranch =
    codeGenerator.statementToCode(
      block,
      'DO'
    );

  const elseBranch =
    codeGenerator.statementToCode(
      block,
      'ELSE'
    );

  return (
    `if (${condition}) {\n` +
    `${thenBranch}` +
    `} else {\n` +
    `${elseBranch}` +
    `}\n`
  );
};

generator.forBlock.arduino_repeat = (
  block,
  codeGenerator
) => {
  const count =
    Number(
      block.getFieldValue('COUNT')
    );

  const branch =
    codeGenerator.statementToCode(
      block,
      'DO'
    );

  return (
    `for (int repeatIndex = 0; ` +
    `repeatIndex < ${count}; ` +
    `repeatIndex++) {\n` +
    `${branch}` +
    `}\n`
  );
};

generator.forBlock.controls_for = (
  block,
  codeGenerator
) => {
  const variableName =
    getVariableName(block);

  const start =
    codeGenerator.valueToCode(
      block,
      'FROM',
      ORDER_NONE
    ) || '0';

  const end =
    codeGenerator.valueToCode(
      block,
      'TO',
      ORDER_NONE
    ) || '0';

  const step =
    codeGenerator.valueToCode(
      block,
      'BY',
      ORDER_NONE
    ) || '1';

  const numericStep = Number(step.replace(/[()]/g, ''));
  const isNumericStep = Number.isFinite(numericStep);
  const condition = isNumericStep
    ? `${variableName} ${numericStep < 0 ? '>=' : '<='} ${end}`
    : `((${step}) >= 0 ? ${variableName} <= ${end} : ${variableName} >= ${end})`;
  const increment = isNumericStep
    ? `${variableName} += ${numericStep}`
    : `${variableName} += (${step})`;

  const branch =
    codeGenerator.statementToCode(
      block,
      'DO'
    );

  return (
    `for (int ${variableName} = ${start}; ` +
    `${condition}; ` +
    `${increment}) {\n` +
    `${branch}` +
    `}\n`
  );
};

generator.forBlock.controls_whileUntil = (
  block,
  codeGenerator
) => {
  const mode =
    String(
      block.getFieldValue('MODE')
    );

  const rawCondition =
    codeGenerator.valueToCode(
      block,
      'BOOL',
      ORDER_NONE
    ) || 'false';

  const condition =
    mode === 'UNTIL'
      ? `!(${rawCondition})`
      : rawCondition;

  const branch =
    codeGenerator.statementToCode(
      block,
      'DO'
    );

  return (
    `while (${condition}) {\n` +
    `${branch}` +
    `}\n`
  );
};

generator.forBlock.arduino_delay = (
  block
) => {
  const milliseconds =
    Number(
      block.getFieldValue('MS')
    );

  return `delay(${milliseconds});\n`;
};

generator.forBlock.arduino_delay_seconds =
  block => {
    const seconds =
      Number(
        block.getFieldValue('SECONDS')
      );

    return `delay(${Math.round(seconds * 1000)});\n`;
  };

generator.forBlock.arduino_millis =
  () => {
    return [
      'millis()',
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_micros =
  () => {
    return [
      'micros()',
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_serial_begin =
  block => {
    const baud =
      Number(
        block.getFieldValue('BAUD')
      );

    return `Serial.begin(${baud});\n`;
  };

generator.forBlock.arduino_serial_println =
  block => {
    const text =
      String(
        block.getFieldValue('TEXT')
      )
        .replaceAll('\\', '\\\\')
        .replaceAll('"', '\\"')
        .replaceAll('\n', '\\n');

    return (
      `Serial.println("${text}");\n`
    );
  };

generator.forBlock.arduino_serial_print_inline =
  block => {
    const text =
      String(
        block.getFieldValue('TEXT')
      )
        .replaceAll('\\', '\\\\')
        .replaceAll('"', '\\"')
        .replaceAll('\n', '\\n');

    return `Serial.print("${text}");\n`;
  };

generator.forBlock
  .arduino_serial_print_value = (
  block,
  codeGenerator
) => {
  const value =
    codeGenerator.valueToCode(
      block,
      'VALUE',
      ORDER_NONE
    ) || '0';

  return `Serial.println(${value});\n`;
};

generator.forBlock
  .arduino_serial_print_label_value = (
  block,
  codeGenerator
) => {
  const label =
    String(
      block.getFieldValue('LABEL')
    )
      .replaceAll('\\', '\\\\')
      .replaceAll('"', '\\"')
      .replaceAll('\n', '\\n');

  const value =
    codeGenerator.valueToCode(
      block,
      'VALUE',
      ORDER_NONE
    ) || '0';

  return (
    `Serial.print("${label}: ");\n` +
    `Serial.println(${value});\n`
  );
};

generator.forBlock.arduino_serial_available =
  () => [
    'Serial.available() > 0',
    ORDER_RELATIONAL
  ];

generator.forBlock.arduino_serial_read_string =
  () => [
    "Serial.readStringUntil('\\n')",
    ORDER_ATOMIC
  ];

generator.forBlock.arduino_serial_parse_int =
  () => [
    'Serial.parseInt()',
    ORDER_ATOMIC
  ];

generator.forBlock.arduino_buzzer_note =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );
    const frequency =
      Number(
        block.getFieldValue('NOTE')
      );
    const duration =
      Number(
        block.getFieldValue('DURATION')
      );

    return `tone(${pin}, ${frequency}, ${duration});\n`;
  };

generator.forBlock.arduino_map_value = (
  block,
  codeGenerator
) => {
  const value =
    codeGenerator.valueToCode(
      block,
      'VALUE',
      ORDER_NONE
    ) || '0';
  const fromLow =
    codeGenerator.valueToCode(
      block,
      'FROM_LOW',
      ORDER_NONE
    ) || '0';
  const fromHigh =
    codeGenerator.valueToCode(
      block,
      'FROM_HIGH',
      ORDER_NONE
    ) || '1023';
  const toLow =
    codeGenerator.valueToCode(
      block,
      'TO_LOW',
      ORDER_NONE
    ) || '0';
  const toHigh =
    codeGenerator.valueToCode(
      block,
      'TO_HIGH',
      ORDER_NONE
    ) || '255';

  return [
    `map(${value}, ${fromLow}, ${fromHigh}, ${toLow}, ${toHigh})`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.arduino_constrain_value = (
  block,
  codeGenerator
) => {
  const value =
    codeGenerator.valueToCode(
      block,
      'VALUE',
      ORDER_NONE
    ) || '0';
  const low =
    codeGenerator.valueToCode(
      block,
      'LOW',
      ORDER_NONE
    ) || '0';
  const high =
    codeGenerator.valueToCode(
      block,
      'HIGH',
      ORDER_NONE
    ) || '255';

  return [
    `constrain(${value}, ${low}, ${high})`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.arduino_random_range = (
  block,
  codeGenerator
) => {
  const low =
    codeGenerator.valueToCode(
      block,
      'LOW',
      ORDER_NONE
    ) || '0';
  const high =
    codeGenerator.valueToCode(
      block,
      'HIGH',
      ORDER_NONE
    ) || '10';

  return [
    `random(${low}, ${high})`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.math_number = block => {
  const number =
    Number(
      block.getFieldValue('NUM')
    );

  return [
    Number.isFinite(number)
      ? String(number)
      : '0',
    ORDER_ATOMIC
  ];
};

generator.forBlock.text = block => [
  stringLiteral(
    block.getFieldValue('TEXT')
  ),
  ORDER_ATOMIC
];

generator.forBlock.text_join = (
  block,
  codeGenerator
) => [
  textJoinValue(
    block,
    codeGenerator
  ),
  ORDER_ADDITIVE
];

generator.forBlock.text_length = (
  block,
  codeGenerator
) => {
  const value =
    codeGenerator.valueToCode(
      block,
      'VALUE',
      ORDER_NONE
    ) || '""';

  return [
    `String(${value}).length()`,
    ORDER_ATOMIC
  ];
};

generator.forBlock.variables_get =
  block => {
    return [
      getVariableName(block),
      ORDER_ATOMIC
    ];
  };

generator.forBlock.variables_set = (
  block,
  codeGenerator
) => {
  const name =
    getVariableName(block);

  const value =
    codeGenerator.valueToCode(
      block,
      'VALUE',
      ORDER_NONE
    ) || '0';

  return `${name} = ${value};\n`;
};

generator.forBlock.arduino_function_call_value =
  block => {
    const name =
      String(
        block.getFieldValue('NAME')
      ).trim() || 'helperFunction';
    const args =
      String(
        block.getFieldValue('ARGS')
      ).trim();

    return [
      `${name}(${args})`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_function_call_statement =
  block => {
    const name =
      String(
        block.getFieldValue('NAME')
      ).trim() || 'helperFunction';
    const args =
      String(
        block.getFieldValue('ARGS')
      ).trim();

    return `${name}(${args});\n`;
  };

generator.forBlock.arduino_function_definition_void =
  (
    block,
    codeGenerator
  ) => {
    const name =
      String(
        block.getFieldValue('NAME')
      ).trim() || 'helperFunction';
    const args = String(block.getFieldValue('ARGS')).trim();
    const body =
      codeGenerator.statementToCode(
        block,
        'DO'
      ) || '';

    return `void ${name}(${args}) {\n${body}}\n`;
  };

generator.forBlock.arduino_blynk_write =
  (block, codeGenerator) => {
    activeIncludes.add('#include <BlynkSimpleEsp32.h>');
    const pin = String(block.getFieldValue('PIN') ?? 'V1');
    const body = codeGenerator.statementToCode(block, 'DO') || '';
    return `BLYNK_WRITE(${pin}) {\n${body}}\n`;
  };

generator.forBlock.arduino_function_definition_value =
  (
    block,
    codeGenerator
  ) => {
    const name =
      String(
        block.getFieldValue('NAME')
      ).trim() || 'sensorHelper';
    const args = String(block.getFieldValue('ARGS')).trim();
    const body =
      codeGenerator.statementToCode(
        block,
        'DO'
      ) || '';
    const returnValue =
      codeGenerator.valueToCode(
        block,
        'RETURN',
        ORDER_NONE
      ) || '0';

    return `int ${name}(${args}) {\n${body}${generator.INDENT}return ${returnValue};\n}\n`;
  };

generator.forBlock.math_change = (
  block,
  codeGenerator
) => {
  const name =
    getVariableName(block);

  const amount =
    codeGenerator.valueToCode(
      block,
      'DELTA',
      ORDER_ADDITIVE
    ) || '0';

  return `${name} += ${amount};\n`;
};

generator.forBlock.math_arithmetic = (
  block,
  codeGenerator
) => {
  const operator =
    String(
      block.getFieldValue('OP')
    );

  const orderMap:
    Record<string, number> = {
      ADD: ORDER_ADDITIVE,
      MINUS: ORDER_ADDITIVE,
      MULTIPLY:
        ORDER_MULTIPLICATIVE,
      DIVIDE:
        ORDER_MULTIPLICATIVE,
      POWER: ORDER_ATOMIC
    };

  const symbolMap:
    Record<string, string> = {
      ADD: '+',
      MINUS: '-',
      MULTIPLY: '*',
      DIVIDE: '/'
    };

  const order =
    orderMap[operator] ??
    ORDER_NONE;

  const left =
    codeGenerator.valueToCode(
      block,
      'A',
      order
    ) || '0';

  const right =
    codeGenerator.valueToCode(
      block,
      'B',
      order
    ) || '0';

  if (operator === 'POWER') {
    return [
      `pow(${left}, ${right})`,
      ORDER_ATOMIC
    ];
  }

  const symbol =
    symbolMap[operator] ?? '+';

  return [
    `${left} ${symbol} ${right}`,
    order
  ];
};

generator.forBlock.math_modulo = (
  block,
  codeGenerator
) => {
  const dividend =
    codeGenerator.valueToCode(
      block,
      'DIVIDEND',
      ORDER_MULTIPLICATIVE
    ) || '0';

  const divisor =
    codeGenerator.valueToCode(
      block,
      'DIVISOR',
      ORDER_MULTIPLICATIVE
    ) || '1';

  return [
    `${dividend} % ${divisor}`,
    ORDER_MULTIPLICATIVE
  ];
};

generator.forBlock.logic_compare = (
  block,
  codeGenerator
) => {
  const operator =
    String(
      block.getFieldValue('OP')
    );

  const symbolMap:
    Record<string, string> = {
      EQ: '==',
      NEQ: '!=',
      LT: '<',
      LTE: '<=',
      GT: '>',
      GTE: '>='
    };

  const order =
    operator === 'EQ' ||
    operator === 'NEQ'
      ? ORDER_EQUALITY
      : ORDER_RELATIONAL;

  const left =
    codeGenerator.valueToCode(
      block,
      'A',
      order
    ) || '0';

  const right =
    codeGenerator.valueToCode(
      block,
      'B',
      order
    ) || '0';

  const symbol =
    symbolMap[operator] ?? '==';

  return [
    `${left} ${symbol} ${right}`,
    order
  ];
};

generator.forBlock.logic_operation = (
  block,
  codeGenerator
) => {
  const operator =
    String(
      block.getFieldValue('OP')
    );

  const isAnd =
    operator === 'AND';

  const order =
    isAnd
      ? ORDER_LOGICAL_AND
      : ORDER_LOGICAL_OR;

  const left =
    codeGenerator.valueToCode(
      block,
      'A',
      order
    ) || 'false';

  const right =
    codeGenerator.valueToCode(
      block,
      'B',
      order
    ) || 'false';

  return [
    `${left} ${
      isAnd ? '&&' : '||'
    } ${right}`,
    order
  ];
};

generator.forBlock.logic_negate = (
  block,
  codeGenerator
) => {
  const value =
    codeGenerator.valueToCode(
      block,
      'BOOL',
      ORDER_UNARY
    ) || 'false';

  return [
    `!(${value})`,
    ORDER_UNARY
  ];
};

generator.forBlock.logic_boolean =
  block => {
    const value =
      String(
        block.getFieldValue('BOOL')
      );

    return [
      value === 'TRUE'
        ? 'true'
        : 'false',
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_eeprom_write = (
  block,
  codeGenerator
) => {
  ensureInclude('#include <EEPROM.h>');
  ensureSetupLine('EEPROM.begin(512);');

  const address =
    Number(
      block.getFieldValue('ADDRESS')
    ) || 0;
  const value =
    codeGenerator.valueToCode(
      block,
      'VALUE',
      ORDER_NONE
    ) || '0';

  return `EEPROM.write(${address}, ${value});\n`;
};

generator.forBlock.arduino_eeprom_read =
  block => {
    ensureInclude('#include <EEPROM.h>');
    ensureSetupLine('EEPROM.begin(512);');

    const address =
      Number(
        block.getFieldValue('ADDRESS')
      ) || 0;

    return [
      `EEPROM.read(${address})`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_i2c_write_byte = (
  block,
  codeGenerator
) => {
  ensureInclude('#include <Wire.h>');
  ensureSetupLine('Wire.begin();');
  ensureHelper(
    `void superblocksI2CWrite(int address, byte value) {\n` +
      `  Wire.beginTransmission(address);\n` +
      `  Wire.write(value);\n` +
      `  Wire.endTransmission();\n` +
      `}\n`
  );

  const address =
    normaliseAddress(
      block.getFieldValue('ADDRESS')
    );
  const value =
    codeGenerator.valueToCode(
      block,
      'VALUE',
      ORDER_NONE
    ) || '0';

  return `superblocksI2CWrite(${address}, ${value});\n`;
};

generator.forBlock.arduino_i2c_read_byte =
  block => {
    ensureInclude('#include <Wire.h>');
    ensureSetupLine('Wire.begin();');
    ensureHelper(
      `int superblocksReadI2CByte(int address) {\n` +
        `  Wire.requestFrom(address, (uint8_t)1);\n` +
        `  return Wire.available() ? Wire.read() : -1;\n` +
        `}\n`
    );

    const address =
      normaliseAddress(
        block.getFieldValue('ADDRESS')
      );

    return [
      `superblocksReadI2CByte(${address})`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_interrupt_set = (
  block,
  codeGenerator
) => {
  const pin =
    Number(
      block.getFieldValue('PIN')
    );
  const mode =
    String(
      block.getFieldValue('MODE')
    );
  const handler =
    `superblocksInterruptHandler${pin}`;

  const body =
    codeGenerator.statementToCode(
      block,
      'DO'
    ).trimEnd();

  ensureGlobal(
    `void ${handler}() {\n` +
      `${body}\n` +
      `}\n`
  );
  ensureSetupLine(
    `attachInterrupt(digitalPinToInterrupt(${pin}), ${handler}, ${mode});`
  );

  return '';
};

generator.forBlock.arduino_keypad_setup =
  block => {
    ensureInclude('#include <Keypad.h>');

    const name =
      String(
        block.getFieldValue('NAME')
      ).trim() || 'keypad';
    const rows = [
      Number(block.getFieldValue('ROW1')),
      Number(block.getFieldValue('ROW2')),
      Number(block.getFieldValue('ROW3')),
      Number(block.getFieldValue('ROW4'))
    ];
    const cols = [
      Number(block.getFieldValue('COL1')),
      Number(block.getFieldValue('COL2')),
      Number(block.getFieldValue('COL3')),
      Number(block.getFieldValue('COL4'))
    ];
    const safeName =
      sanitiseIdentifier(name);

    ensureGlobal(
      `const byte superblocksKeypadRows${safeName}[] = {${rows.join(', ')}};`
    );
    ensureGlobal(
      `const byte superblocksKeypadCols${safeName}[] = {${cols.join(', ')}};`
    );
    ensureGlobal(
      `char superblocksKeypadKeys${safeName}[4][4] = {{'1','2','3','A'},{'4','5','6','B'},{'7','8','9','C'},{'*','0','#','D'}};`
    );
    ensureGlobal(
      `Keypad ${safeName} = Keypad(makeKeymap(superblocksKeypadKeys${safeName}), superblocksKeypadRows${safeName}, superblocksKeypadCols${safeName}, 4, 4);`
    );

    return '';
  };

generator.forBlock.arduino_keypad_key =
  block => {
    ensureInclude('#include <Keypad.h>');

    const name =
      String(
        block.getFieldValue('NAME')
      ).trim() || 'keypad';

    return [
      `String(${name}.getKey())`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_keypad_pressed =
  block => {
    ensureInclude('#include <Keypad.h>');
    ensureHelper(
      `bool superblocksKeypadPressed(Keypad &keypad, char key) {\n` +
        `  if (keypad.getKeys()) {\n` +
        `    for (int index = 0; index < LIST_MAX; index++) {\n` +
        `      if (keypad.key[index].kchar == key && keypad.key[index].kstate == PRESSED) {\n` +
        `        return true;\n` +
        `      }\n` +
        `    }\n` +
        `  }\n` +
        `  return false;\n` +
        `}\n`
    );

    const name =
      String(
        block.getFieldValue('NAME')
      ).trim() || 'keypad';
    const key =
      String(
        block.getFieldValue('KEY')
      );

    return [
      `superblocksKeypadPressed(${name}, '${key}')`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_ir_begin =
  block => {
    ensureInclude('#include <IRremote.h>');

    const name =
      String(
        block.getFieldValue('NAME')
      ).trim() || 'ir';
    const pin =
      Number(
        block.getFieldValue('PIN')
      );
    const safeName =
      sanitiseIdentifier(name);

    ensureGlobal(`IRrecv ${safeName}(${pin});`);
    ensureGlobal(`decode_results ${safeName}Results;`);

    return '';
  };

generator.forBlock.arduino_ir_read_value =
  block => {
    ensureInclude('#include <IRremote.h>');
    ensureHelper(
      `unsigned long superblocksReadIr(IRrecv &receiver, decode_results &results) {\n` +
        `  if (receiver.decode(&results)) {\n` +
        `    receiver.resume();\n` +
        `    return results.value;\n` +
        `  }\n` +
        `  return 0;\n` +
        `}\n`
    );

    const name =
      String(
        block.getFieldValue('NAME')
      ).trim() || 'ir';
    const safeName =
      sanitiseIdentifier(name);

    return [
      `superblocksReadIr(${safeName}, ${safeName}Results)`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_rtc_begin =
  () => {
    ensureInclude('#include <RTClib.h>');
    ensureGlobal('RTC_DS3231 superblocksRtc;');
    ensureSetupLine('superblocksRtc.begin();');

    return '';
  };

generator.forBlock.arduino_rtc_now =
  block => {
    ensureInclude('#include <RTClib.h>');
    ensureGlobal('RTC_DS3231 superblocksRtc;');
    ensureSetupLine('superblocksRtc.begin();');

    const part =
      String(
        block.getFieldValue('PART')
      );
    const accessor =
      part === 'HOUR'
        ? 'hour()'
        : part === 'MINUTE'
          ? 'minute()'
          : part === 'SECOND'
            ? 'second()'
            : part === 'DAY'
              ? 'day()'
              : part === 'MONTH'
                ? 'month()'
                : 'year()';

    return [
      `superblocksRtc.now().${accessor}`,
      ORDER_ATOMIC
    ];
  };

generator.forBlock.arduino_rtc_set =
  block => {
    ensureInclude('#include <RTClib.h>');
    ensureGlobal('RTC_DS3231 superblocksRtc;');
    ensureSetupLine('superblocksRtc.begin();');

    const day =
      Number(block.getFieldValue('DAY'));
    const month =
      Number(block.getFieldValue('MONTH'));
    const year =
      Number(block.getFieldValue('YEAR'));
    const hour =
      Number(block.getFieldValue('HOUR'));
    const minute =
      Number(block.getFieldValue('MINUTE'));
    const second =
      Number(block.getFieldValue('SECOND'));

    return (
      `superblocksRtc.adjust(DateTime(${year}, ${month}, ${day}, ${hour}, ${minute}, ${second}));\n`
    );
  };

function ensureOledGraphicsCommon(): void {
  ensureInclude('#include <Wire.h>');
  ensureInclude('#include <Adafruit_GFX.h>');
  ensureInclude('#include <Adafruit_SSD1306.h>');
  ensureGlobal(
    'Adafruit_SSD1306 superblocksOled(128, 64, &Wire, -1);'
  );
  ensureSetupLine('superblocksOled.begin(SSD1306_SWITCHCAPVCC, 0x3C);');
  ensureSetupLine('superblocksOled.clearDisplay();');
}

function oledDrawCall(
  method: string,
  args: string[],
  color: string
): string {
  return (
    `superblocksOled.${method}(${args.join(', ')}, ${color});\n` +
    `superblocksOled.display();\n`
  );
}

generator.forBlock.arduino_oled_circle = (
  block,
  codeGenerator
) => {
  ensureOledGraphicsCommon();

  const x =
    codeGenerator.valueToCode(block, 'X', ORDER_NONE) || '64';
  const y =
    codeGenerator.valueToCode(block, 'Y', ORDER_NONE) || '32';
  const radius =
    codeGenerator.valueToCode(block, 'RADIUS', ORDER_NONE) || '10';
  const color =
    String(block.getFieldValue('COLOR') ?? 'SSD1306_WHITE');

  return oledDrawCall('drawCircle', [x, y, radius], color);
};

generator.forBlock.arduino_oled_fill_circle = (
  block,
  codeGenerator
) => {
  ensureOledGraphicsCommon();

  const x =
    codeGenerator.valueToCode(block, 'X', ORDER_NONE) || '64';
  const y =
    codeGenerator.valueToCode(block, 'Y', ORDER_NONE) || '32';
  const radius =
    codeGenerator.valueToCode(block, 'RADIUS', ORDER_NONE) || '10';
  const color =
    String(block.getFieldValue('COLOR') ?? 'SSD1306_WHITE');

  return oledDrawCall('fillCircle', [x, y, radius], color);
};

generator.forBlock.arduino_oled_pixel = (
  block,
  codeGenerator
) => {
  ensureOledGraphicsCommon();

  const x =
    codeGenerator.valueToCode(block, 'X', ORDER_NONE) || '64';
  const y =
    codeGenerator.valueToCode(block, 'Y', ORDER_NONE) || '32';
  const color =
    String(block.getFieldValue('COLOR') ?? 'SSD1306_WHITE');

  return oledDrawCall('drawPixel', [x, y], color);
};

generator.forBlock.arduino_esp32_adc_attenuation =
  block => {
    const pin =
      Number(
        block.getFieldValue('PIN')
      );
    const attenu =
      String(
        block.getFieldValue('ATTEN')
      );

    return `analogSetPinAttenuation(${pin}, ${attenu});\n`;
  };

function ensureArduinoShape(
  code: string
): string {
  const hasSetup =
    /\bvoid\s+setup\s*\(/.test(code);

  const hasLoop =
    /\bvoid\s+loop\s*\(/.test(code);

  let result = code.trim();

  if (hasSetup) {
    // Merge library setup lines only if they are not already present in setup
    const missingLines = Array.from(activeSetupLines).filter(line => {
      const trimmed = line.trim();
      return !result.includes(trimmed);
    });

    if (missingLines.length > 0) {
      const autoSetupLines = missingLines
        .map(line => `${generator.INDENT}${line}\n`)
        .join('');
      result = result.replace(
        /void\s+setup\s*\([^)]*\)\s*\{/,
        match => `${match}\n${autoSetupLines}`
      );
    }
  } else {
    const autoSetupLines =
      Array.from(activeSetupLines)
        .map(line => `${generator.INDENT}${line}\n`)
        .join('');
    result =
      `void setup() {\n${autoSetupLines}}\n\n` +
      result;
  }

  if (!hasLoop) {
    result =
      `${result}\n\n` +
      `void loop() {\n}\n`;
  }

  return `${result.trim()}\n`;
}

export function workspaceToArduino(
  workspace: Blockly.Workspace
): string {
  activeVariableNames =
    buildVariableNameMap(workspace);

  activeIncludes = new Set<string>();
  activeGlobals = new Set<string>();
  activeHelpers = new Set<string>();
  activeSetupLines = new Set<string>();

  const declarations = Array.from(
    activeVariableNames.values()
  )
    .map(
      name => `int ${name} = 0;`
    )
    .join('\n');

  const generatedCode =
    ensureArduinoShape(
      generator.workspaceToCode(
        workspace
      )
    );

  const includes =
    Array.from(activeIncludes)
      .join('\n');

  const rawGlobals = [
    declarations,
    ...Array.from(activeGlobals)
  ]
    .filter(Boolean)
    .join('\n')
    .split('\n');

  const seenGlobals = new Set<string>();
  const globals = rawGlobals.filter(line => {
    const trimmed = line.trim();
    if (!trimmed) return false;
    if (seenGlobals.has(trimmed)) return false;
    seenGlobals.add(trimmed);
    return true;
  }).join('\n');

  const helpers =
    Array.from(activeHelpers)
      .join('\n');

  return [
    includes,
    globals,
    helpers,
    generatedCode
  ]
    .filter(Boolean)
    .join('\n\n');
}
