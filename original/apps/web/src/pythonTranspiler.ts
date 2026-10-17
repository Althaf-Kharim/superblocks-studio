export type PythonTranspileResult = {
  code: string;
  diagnostics: string[];
};

type EmitState = {
  includes: Set<string>;
  globals: Set<string>;
  helpers: Set<string>;
  setup: string[];
  loop: string[];
  diagnostics: string[];
};

const EMPTY_SKETCH =
  'void setup() {\n}\n\nvoid loop() {\n}\n';

function indent(code: string): string {
  return code
    .split('\n')
    .filter(line => line.length > 0)
    .map(line => `  ${line}`)
    .join('\n');
}

function cleanPin(value: string): string {
  const pin = value.trim();

  if (/^A\d+$/i.test(pin)) {
    return pin.toUpperCase();
  }

  if (/^\d+$/.test(pin)) {
    return pin;
  }

  return '0';
}

function expression(value: string): string {
  return value
    .trim()
    .replace(/\bTrue\b/g, 'true')
    .replace(/\bFalse\b/g, 'false')
    .replace(/\band\b/g, '&&')
    .replace(/\bor\b/g, '||')
    .replace(/\bnot\b/g, '!')
    .replace(/\bdigital_read\s*\(/g, 'digitalRead(')
    .replace(/\bread_digital\s*\(/g, 'digitalRead(')
    .replace(/\banalog_read\s*\(/g, 'analogRead(')
    .replace(/\bread_analog\s*\(/g, 'analogRead(')
    .replace(/\bdistance_cm\s*\(/g, 'superblocksReadUltrasonicCm(')
    .replace(/\bread_distance_cm\s*\(/g, 'superblocksReadUltrasonicCm(')
    .replace(/\bwifi_connected\s*\(\s*\)/g, 'WiFi.status() == WL_CONNECTED')
    .replace(/\bis_wifi_connected\s*\(\s*\)/g, 'WiFi.status() == WL_CONNECTED')
    .replace(/\blocal_ip\s*\(\s*\)/g, 'WiFi.localIP().toString()')
    .replace(/\bwifi_local_ip\s*\(\s*\)/g, 'WiFi.localIP().toString()')
    .replace(/\bhttp_get\s*\(/g, 'superblocksHttpGet(')
    .replace(/\bhttp_post_json\s*\(/g, 'superblocksHttpPostJson(')
    .replace(/\bai_ask\s*\(/g, 'superblocksHttpPostJson(')
    .replace(/\bask_ai\s*\(/g, 'superblocksHttpPostJson(');
}

function splitArgs(value: string): string[] {
  const result: string[] = [];
  let current = '';
  let depth = 0;
  let quote: string | null = null;

  for (const char of value) {
    if (quote) {
      current += char;
      if (char === quote) {
        quote = null;
      }
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }

    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;

    if (char === ',' && depth === 0) {
      result.push(current.trim());
      current = '';
      continue;
    }

    current += char;
  }

  if (current.trim()) {
    result.push(current.trim());
  }

  return result;
}

function callArgs(
  line: string,
  name: string
): string[] | null {
  const match = line.match(
    new RegExp(`^${name}\\s*\\((.*)\\)$`)
  );

  if (!match) {
    return null;
  }

  return splitArgs(match[1] ?? '');
}

function callArgsAny(
  line: string,
  names: string[]
): string[] | null {
  for (const name of names) {
    const args = callArgs(line, name);
    if (args) {
      return args;
    }
  }

  return null;
}

function addUltrasonicHelper(state: EmitState): void {
  state.helpers.add(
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
}

function escapeText(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n');
}

function addHttpHelpers(state: EmitState): void {
  state.includes.add('#include <HTTPClient.h>');

  state.helpers.add(
    `String superblocksHttpGet(String url) {\n` +
      `  HTTPClient http;\n` +
      `  http.begin(url);\n` +
      `  int statusCode = http.GET();\n` +
      `  String response = statusCode > 0 ? http.getString() : String("");\n` +
      `  http.end();\n` +
      `  return response;\n` +
      `}\n`
  );

  state.helpers.add(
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

function addEsp32CamHelpers(state: EmitState): void {
  state.includes.add('#include <WiFi.h>');
  state.includes.add('#include <HTTPClient.h>');
  state.includes.add('#include "esp_camera.h"');
  state.includes.add('#include <WebServer.h>');

  state.globals.add('WebServer superblocksCamServer(80);');
  state.globals.add('bool superblocksCamServerStarted = false;');

  state.helpers.add(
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
      `  config.frame_size = psramFound() ? FRAMESIZE_VGA : FRAMESIZE_QVGA;\n` +
      `  config.jpeg_quality = psramFound() ? 10 : 12;\n` +
      `  config.fb_count = psramFound() ? 2 : 1;\n` +
      `  esp_err_t error = esp_camera_init(&config);\n` +
      `  if (error != ESP_OK) {\n` +
      `    Serial.printf("Camera init failed: 0x%x\\n", error);\n` +
      `    return;\n` +
      `  }\n` +
      `  started = true;\n` +
      `}\n`
  );

  state.helpers.add(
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

  state.helpers.add(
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

function statementToArduino(
  line: string,
  state: EmitState
): string | null {
  const pinModeArgs = callArgsAny(line, ['pin_mode', 'set_pin_mode']);
  if (pinModeArgs?.length === 2) {
    return `pinMode(${cleanPin(pinModeArgs[0])}, ${expression(pinModeArgs[1])});`;
  }

  const digitalWriteArgs = callArgsAny(line, ['digital_write', 'write_digital']);
  if (digitalWriteArgs?.length === 2) {
    return `digitalWrite(${cleanPin(digitalWriteArgs[0])}, ${expression(digitalWriteArgs[1])});`;
  }

  const analogWriteArgs = callArgsAny(line, ['analog_write', 'write_analog']);
  if (analogWriteArgs?.length === 2) {
    return `analogWrite(${cleanPin(analogWriteArgs[0])}, constrain(${expression(analogWriteArgs[1])}, 0, 255));`;
  }

  const delayArgs = callArgsAny(line, ['delay', 'sleep_ms']);
  if (delayArgs?.length === 1) {
    return `delay(${expression(delayArgs[0])});`;
  }

  const printArgs =
    callArgs(line, 'serial_println') ??
    callArgs(line, 'print');
  if (printArgs?.length === 1) {
    return `Serial.println(${expression(printArgs[0])});`;
  }

  const serialBeginArgs = callArgsAny(line, ['serial_begin', 'start_serial']);
  if (serialBeginArgs?.length === 1) {
    return `Serial.begin(${expression(serialBeginArgs[0])});`;
  }

  const toneArgs = callArgsAny(line, ['tone', 'play_tone']);
  if (toneArgs && toneArgs.length >= 2) {
    const duration = toneArgs[2]
      ? `, ${expression(toneArgs[2])}`
      : '';

    return `tone(${cleanPin(toneArgs[0])}, ${expression(toneArgs[1])}${duration});`;
  }

  const noToneArgs = callArgsAny(line, ['no_tone', 'stop_tone']);
  if (noToneArgs?.length === 1) {
    return `noTone(${cleanPin(noToneArgs[0])});`;
  }

  const wifiArgs = callArgsAny(line, ['wifi_connect', 'connect_wifi']);
  if (wifiArgs?.length === 2) {
    state.includes.add('#include <WiFi.h>');

    return (
      `WiFi.begin(${expression(wifiArgs[0])}, ${expression(wifiArgs[1])});\n` +
      `while (WiFi.status() != WL_CONNECTED) {\n` +
      `  delay(500);\n` +
      `}`
    );
  }

  const iotArgs = callArgsAny(line, ['iot_send_value', 'send_value']);
  if (iotArgs?.length === 3) {
    addHttpHelpers(state);

    const name = iotArgs[1]
      .replace(/^["']|["']$/g, '');

    return (
      `superblocksHttpPostJson(${expression(iotArgs[2])}, ` +
      `String("{\\"${escapeText(name)}\\":") + String(${expression(iotArgs[0])}) + String("}"));`
    );
  }

  const servoArgs = callArgsAny(line, ['servo_write', 'set_servo_angle']);
  if (servoArgs?.length === 2) {
    const pin = cleanPin(servoArgs[0]);
    const servoName = `superblocksServo${pin}`;

    state.includes.add('#include <Servo.h>');
    state.globals.add(`Servo ${servoName};`);

    return (
      `if (!${servoName}.attached()) {\n` +
      `  ${servoName}.attach(${pin});\n` +
      `}\n` +
      `${servoName}.write(constrain(${expression(servoArgs[1])}, 0, 180));`
    );
  }

  const startCameraArgs = callArgsAny(line, ['start_camera']);
  if (startCameraArgs?.length === 0) {
    addEsp32CamHelpers(state);
    return `superblocksInitEsp32Cam();`;
  }

  const streamArgs = callArgsAny(line, ['start_camera_stream']);
  if (streamArgs?.length === 0) {
    addEsp32CamHelpers(state);
    return `superblocksStartCamServer();`;
  }

  const sendFrameArgs = callArgsAny(line, ['send_camera_frame']);
  if (sendFrameArgs && sendFrameArgs.length >= 1) {
    addEsp32CamHelpers(state);
    const prompt = sendFrameArgs[1]
      ? expression(sendFrameArgs[1])
      : 'String("")';
    return `Serial.println(superblocksSendCameraFrame(${expression(sendFrameArgs[0])}, ${prompt}));`;
  }

  if (/^(?:distance_cm|read_distance_cm)\s*\(/.test(line)) {
    addUltrasonicHelper(state);
  }

  if (
    /^http_get\s*\(/.test(line) ||
    /^http_post_json\s*\(/.test(line) ||
    /^(?:ai_ask|ask_ai)\s*\(/.test(line)
  ) {
    addHttpHelpers(state);
  }

  if (
    /^(?:start_camera|start_camera_stream|send_camera_frame)\s*\(/.test(line)
  ) {
    addEsp32CamHelpers(state);
  }

  const assignment = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
  if (assignment) {
    return `int ${assignment[1]} = ${expression(assignment[2])};`;
  }

  return null;
}

export function transpilePythonToArduino(
  source: string
): PythonTranspileResult {
  const state: EmitState = {
    includes: new Set<string>(),
    globals: new Set<string>(),
    helpers: new Set<string>(),
    setup: [],
    loop: [],
    diagnostics: []
  };

  const lines = source
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(line => line.replace(/#.*$/, ''));

  let section: 'setup' | 'loop' = 'setup';
  let inLoopBlock = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (!trimmed) {
      continue;
    }

    if (/^(?:def\s+)?setup\s*\(\s*\)\s*:$/i.test(trimmed)) {
      section = 'setup';
      inLoopBlock = false;
      continue;
    }

    if (/^(?:def\s+)?loop\s*\(\s*\)\s*:$/i.test(trimmed)) {
      section = 'loop';
      inLoopBlock = true;
      continue;
    }

    if (/^while\s+True\s*:$/i.test(trimmed)) {
      section = 'loop';
      inLoopBlock = true;
      continue;
    }

    const target =
      section === 'setup' && !inLoopBlock
        ? state.setup
        : state.loop;

    if (trimmed.startsWith('if ') && trimmed.endsWith(':')) {
      target.push(`if (${expression(trimmed.slice(3, -1))}) {`);
      continue;
    }

    if (trimmed === 'else:') {
      target.push('} else {');
      continue;
    }

    if (trimmed === 'end') {
      target.push('}');
      continue;
    }

    const statement = statementToArduino(trimmed, state);

    if (statement) {
      target.push(statement);
    } else {
      state.diagnostics.push(`Skipped unsupported Python line: ${trimmed}`);
    }
  }

  if (
    !state.setup.length &&
    !state.loop.length &&
    !state.includes.size &&
    !state.globals.size
  ) {
    return {
      code: EMPTY_SKETCH,
      diagnostics: [
        'No supported Python-style commands were found.'
      ]
    };
  }

  const code = [
    Array.from(state.includes).join('\n'),
    Array.from(state.globals).join('\n'),
    Array.from(state.helpers).join('\n'),
    `void setup() {\n${indent(state.setup.join('\n'))}\n}`,
    `void loop() {\n${indent(state.loop.join('\n'))}\n}`
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    code: `${code.trim()}\n`,
    diagnostics: state.diagnostics
  };
}
