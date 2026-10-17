import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const corpusPath = process.env.ACTIVITY_CORPUS;

if (!corpusPath) {
  throw new Error('Set ACTIVITY_CORPUS to the folder containing the Deens Academy .ino sketches.');
}

const expectedHeaders = [
  'Servo.h',
  'ESP32Servo.h',
  'DHT.h',
  'LiquidCrystal_I2C.h',
  'Adafruit_SSD1306.h',
  'Adafruit_GFX.h',
  'AFMotor.h',
  'BlynkSimpleEsp32.h',
  'Keypad.h',
  'ArduinoJson.h',
  'Adafruit_BMP280.h',
  'WiFi.h',
  'WiFiClientSecure.h',
  'HTTPClient.h',
  'WebServer.h',
  'esp_camera.h',
  'esp_sleep.h',
  'Wire.h'
];

const files = (await readdir(corpusPath, { withFileTypes: true }))
  .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.ino'))
  .map(entry => resolve(corpusPath, entry.name));

if (files.length < 14) {
  throw new Error(`Expected the 14 Deens Academy sketches, found ${files.length}.`);
}

const source = await readFile(resolve('apps/web/src/libraryRequirements.ts'), 'utf8');
const importerSource = await readFile(resolve('apps/web/src/blockly/arduinoSync.ts'), 'utf8');
const documentParserSource = await readFile(resolve('apps/web/src/blockly/arduinoModel.ts'), 'utf8');
const blockSource = await readFile(resolve('apps/web/src/blockly/arduinoBlocks.ts'), 'utf8');
const pythonGeneratorSource = await readFile(resolve('apps/web/src/blockly/pythonSync.ts'), 'utf8');
const sketchText = await Promise.all(files.map(file => readFile(file, 'utf8')));

function closingBrace(text, openingOffset) {
  let depth = 1;
  let quote = '';
  let lineComment = false;
  let blockComment = false;
  for (let index = openingOffset + 1; index < text.length; index += 1) {
    const character = text[index];
    const next = text[index + 1];
    const previous = text[index - 1];
    if (lineComment) {
      if (character === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (character === '*' && next === '/') {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (quote) {
      if (character === quote && previous !== '\\') quote = '';
      continue;
    }
    if (character === '/' && next === '/') { lineComment = true; index += 1; continue; }
    if (character === '/' && next === '*') { blockComment = true; index += 1; continue; }
    if (character === '"' || character === "'") { quote = character; continue; }
    if (character === '{') depth += 1;
    if (character === '}') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function functionsInSketch(text) {
  const header = /\b(?:(?:const|static|unsigned|signed|volatile)\s+)*(?:void|bool|char|short|int|long|float|double|String|size_t|u?int(?:8|16|32|64)_t|[A-Z][A-Za-z0-9_]*)\s*[*&]?\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^)]*\)\s*\{/g;
  return Array.from(text.matchAll(header), match => ({
    name: match[1],
    line: text.slice(0, match.index).split('\n').length,
    closingBrace: closingBrace(text, (match.index ?? 0) + match[0].lastIndexOf('{'))
  }));
}

const helperCounts = sketchText.map(text => ({
  definitions: functionsInSketch(text).filter(item => item.name !== 'setup' && item.name !== 'loop'),
  text
}));
const usedHeaders = new Set(
  Array.from(
    sketchText.join('\n').matchAll(/^\s*#include\s*[<\"]([^>\"]+)[>\"]/gm),
    match => match[1].trim()
  ).filter(Boolean)
);

const missingCatalogEntries = [...usedHeaders]
  .filter(header => expectedHeaders.includes(header))
  .filter(header => !source.includes(`'${header}'`));

if (missingCatalogEntries.length) {
  throw new Error(`Library catalog is missing: ${missingCatalogEntries.join(', ')}`);
}

const missingHelperDefinitions = helperCounts
  .flatMap(({ definitions }, index) => definitions
    .filter(item => item.closingBrace < 0)
    .map(item => `${files[index]}:${item.line}: ${item.name}`));

if (missingHelperDefinitions.length) {
  throw new Error(`Malformed helper definitions: ${missingHelperDefinitions.join(', ')}`);
}

const projectLocalHeaders = new Set(['secrets.h']);
const unknownHeaders = [...usedHeaders]
  .filter(header => !projectLocalHeaders.has(header))
  .filter(header => !source.includes(`'${header}'`));
if (unknownHeaders.length) {
  throw new Error(`Library catalog has no known mapping for: ${unknownHeaders.join(', ')}`);
}

if (!importerSource.includes("'arduino_raw_function'") || !documentParserSource.includes('parseArduinoDocument')) {
  throw new Error('Lossless helper preservation is not wired into the Arduino importer.');
}

const blockTypes = new Set(Array.from(blockSource.matchAll(/type: '(arduino_[^']+)'/g), match => match[1]));
const pythonTypes = new Set(Array.from(pythonGeneratorSource.matchAll(/case '(arduino_[^']+)'/g), match => match[1]));
const rootTypes = new Set(['arduino_setup', 'arduino_loop']);
const missingPythonCoverage = [...blockTypes]
  .filter(type => !rootTypes.has(type))
  .filter(type => !pythonTypes.has(type));

if (missingPythonCoverage.length) {
  throw new Error(`Python generator is missing block coverage for: ${missingPythonCoverage.join(', ')}`);
}

console.log(`Verified ${files.length} sketches, ${usedHeaders.size} imported headers, ${helperCounts.reduce((total, item) => total + item.definitions.length, 0)} helper definitions with balanced source bodies, and Python coverage for ${blockTypes.size - rootTypes.size} Arduino block types.`);
