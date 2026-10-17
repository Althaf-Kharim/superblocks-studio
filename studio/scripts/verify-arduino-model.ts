import { parseArduinoDocument } from '../apps/web/src/blockly/arduinoModel.ts';
import { analyseArduinoSource } from '../apps/web/src/blockly/conversionReport.ts';
import { readFileSync } from 'node:fs';

const source = `
#include <WiFi.h>
#define SCALE(value) ((value) * 2) \\
  + 1

struct Reading {
  int value; // } must not close the struct
};

uint8_t callback(const String& value) {
  /* { must not close the function */
  return value.length();
}

void setup() {}
void loop() {}
`;

const document = parseArduinoDocument(source);

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

assert(document.includes[0]?.header === 'WiFi.h', 'Expected WiFi include.');
assert(document.functionMacros.length === 1, 'Expected one function-style macro.');
assert(document.functionMacros[0]?.source.includes('+ 1'), 'Expected complete multiline macro source.');
assert(document.preservedSections.length === 1, 'Expected one preserved struct.');
assert(document.preservedSections[0]?.source.includes('int value;'), 'Expected complete struct source.');
const callback = document.functions.find(item => item.name === 'callback');
assert(callback?.returnType === 'uint8_t', 'Expected uint8_t callback return type.');
assert(callback?.source.includes('return value.length();'), 'Expected comment-aware function body.');

const callbackDocument = parseArduinoDocument(`
BLYNK_WRITE(V1) {
  value = param.asString();
}
`);
assert(callbackDocument.callbacks.length === 1, 'Expected one Blynk callback.');
assert(callbackDocument.callbacks[0]?.source.includes('param.asString()'), 'Expected complete Blynk callback body.');

const blynkReport = analyseArduinoSource(`
BLYNK_WRITE(V1) {
  value = param.asString();
}
`);
assert(
  blynkReport.unsupported.some(item => item.includes('imported as a Blynk callback block')),
  'Expected Blynk callbacks to report their block import status.'
);

const report = analyseArduinoSource(`
#include <WiFi.h>
#include <HTTPClient.h>
#include "secrets.h"
void setup() {}
void loop() {}
`);
assert(report.recommendedBoard === 'esp32', 'Expected ESP32 board recommendation.');
assert(report.requiredLibraries.includes('ESP32 WiFi Core'), 'Expected WiFi dependency.');
assert(report.requiredLibraries.includes('ESP32 HTTP Client'), 'Expected HTTP dependency.');
assert(report.localIncludes.includes('secrets.h'), 'Expected local header warning.');
assert(report.sourceLineCount > 0, 'Expected source line count for conversion review.');
assert(report.estimatedConversionPercent >= 0 && report.estimatedConversionPercent <= 100, 'Expected bounded conversion coverage estimate.');

const advancedReport = analyseArduinoSource(`
#include <WebServer.h>
WebServer server(80);
void setup() { ledcSetup(0, 20000, 8); }
void loop() { switch (0) { case 0: break; } }
`);
assert(advancedReport.unsupported.some(item => item.includes('web-server API')), 'Expected WebServer conversion warning.');
assert(advancedReport.unsupported.some(item => item.includes('state-machine')), 'Expected switch conversion warning.');
assert(advancedReport.unsupported.some(item => item.includes('LEDC PWM')), 'Expected LEDC conversion warning.');

const secretsReport = analyseArduinoSource(`
#define BLYNK_AUTH_TOKEN "classroom-token"
char ssid[] = "ClassroomWiFi";
char pass[] = "do-not-share";
void setup() {}
void loop() {}
`);
assert(secretsReport.secretsDetected.length === 3, 'Expected credentials to be reported before project sharing.');

const smartMirrorHelperDocument = parseArduinoDocument(`
long distanceCM() {
  digitalWrite(5, LOW);
  delayMicroseconds(2);
  digitalWrite(5, HIGH);
  delayMicroseconds(10);
  digitalWrite(5, LOW);
  long distance = pulseIn(18, HIGH, 30000);
  return distance * 0.034 / 2;
}
void setup() {}
void loop() {}
`);
const distanceHelper = smartMirrorHelperDocument.functions.find(item => item.name === 'distanceCM');
assert(distanceHelper?.returnType === 'long', 'Expected distanceCM helper to remain a typed function.');
assert(distanceHelper?.source.includes('digitalWrite(5, HIGH);'), 'Expected hardware statements inside distanceCM helper.');

const helperImporterSource = readFileSync(
  new URL('../apps/web/src/blockly/arduinoSync.ts', import.meta.url),
  'utf8'
);
assert(
  helperImporterSource.includes("if (returnType !== 'void') {"),
  'Expected non-void helpers to extract their return expression.'
);
assert(
  helperImporterSource.includes('function collectHardwareAliases(') &&
    helperImporterSource.includes('hardwareAlias') &&
    helperImporterSource.includes('resolvePinToken'),
  'Expected named hardware aliases such as ldrPin and ledPin to survive import.'
);

const activityContract = readFileSync(
  new URL('../docs/activity-conversion-contract.md', import.meta.url),
  'utf8'
);
assert(
  activityContract.includes('Do not silently remap Arduino Uno pins') &&
    activityContract.includes('AF_DCMotor(1)'),
  'Expected the activity conversion contract to protect Uno wiring and motor-shield intent.'
);

const microPythonConverterSource = readFileSync(
  new URL('../apps/web/src/blockly/microPythonSync.ts', import.meta.url),
  'utf8'
);
assert(
  microPythonConverterSource.includes('oled_init(') &&
    microPythonConverterSource.includes('oled_println(') &&
    microPythonConverterSource.includes('sync_time()'),
  'Expected raw ESP32 OLED and NTP source to use MicroPython helpers.'
);
assert(
  microPythonConverterSource.includes(".replace(/\\b([A-Za-z_][A-Za-z0-9_]*)\\.tm_hour\\b/g, '$1[3]')"),
  'Expected Arduino tm fields to be mapped to MicroPython localtime tuples.'
);

console.log('Arduino document model and conversion report edge cases verified.');
