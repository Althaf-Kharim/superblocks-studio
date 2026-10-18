import * as Blockly from 'blockly';
import { cleanupUnusedVariables } from './cleanupUnusedVariables';

type Section = 'setup' | 'loop';
type ParsedLine = {
  indent: number;
  text: string;
};

export type PythonRuntimeTarget = {
  /** The selected Arduino board FQBN, when the caller knows it. */
  fqbn?: string;
};

let activePythonAliasByValue = new Map<string, string>();
let activePythonServoPinByName = new Map<string, string>();
let activePythonServoNameByPin = new Map<string, string>();

function q(value: string): string {
  return JSON.stringify(value);
}

function n(value: unknown): string {
  return String(value ?? '0');
}

function namedServoPin(block: Blockly.Block): string {
  const name = String(block.getFieldValue('NAME') ?? '').trim();
  return activePythonServoPinByName.get(name) ?? n(block.getFieldValue('PIN'));
}

function pythonFunctionArgs(value: unknown): string {
  return String(value ?? '')
    .split(',')
    .map(arg => arg.trim().replace(/^(?:const\s+)?(?:unsigned\s+)?(?:long|int|float|double|bool|char|String|uint8_t)[\s&*]+/, '').replace(/[&*]/g, '').trim())
    .filter(Boolean)
    .join(', ');
}

function initialise(
  block: Blockly.Block,
  x?: number,
  y?: number
): Blockly.BlockSvg {
  const svgBlock = block as Blockly.BlockSvg;
  svgBlock.initSvg();
  svgBlock.render();

  if (x !== undefined && y !== undefined) {
    svgBlock.moveBy(x, y);
  }

  return svgBlock;
}

function statementCode(
  block: Blockly.Block | null,
  depth = 1,
  shouldSkip?: (block: Blockly.Block) => boolean
): string {
  let current = block;
  let result = '';

  while (current) {
    if (!shouldSkip?.(current)) {
      result += blockCode(current, depth);
    }
    current = current.nextConnection?.targetBlock() ?? null;
  }

  return result;
}

function line(
  depth: number,
  value: string
): string {
  return `${'  '.repeat(depth)}${value}\n`;
}

function pythonCall(
  name: string,
  ...args: string[]
): string {
  return `${name}(${args.join(', ')})`;
}

function splitTopLevelPythonTernary(
  value: string
): {
  whenTrue: string;
  condition: string;
  whenFalse: string;
} | null {
  let depth = 0;
  let quote: string | null = null;
  let ifIndex = -1;
  let elseIndex = -1;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];

    if (quote) {
      if (character === quote && value[index - 1] !== '\\') {
        quote = null;
      }
      continue;
    }

    if (character === '"' || character === '\'') {
      quote = character;
      continue;
    }

    if (character === '(' || character === '[' || character === '{') {
      depth += 1;
      continue;
    }

    if (character === ')' || character === ']' || character === '}') {
      depth -= 1;
      continue;
    }

    if (depth !== 0) {
      continue;
    }

    if (
      ifIndex < 0 &&
      value.slice(index, index + 4) === ' if ' &&
      index > 0
    ) {
      ifIndex = index;
      index += 3;
      continue;
    }

    if (
      ifIndex >= 0 &&
      value.slice(index, index + 6) === ' else ' &&
      index > ifIndex
    ) {
      elseIndex = index;
      break;
    }
  }

  if (ifIndex < 0 || elseIndex < 0) {
    return null;
  }

  return {
    whenTrue: value.slice(0, ifIndex).trim(),
    condition: value.slice(ifIndex + 4, elseIndex).trim(),
    whenFalse: value.slice(elseIndex + 6).trim()
  };
}

function sanitizeArduinoRawExpressionForPython(
  value: string
): string {
  let result = stripOuterParens(value.trim());

  const ternary = findTopLevelOperator(
    result,
    ['?']
  );
  if (ternary) {
    const condition = result
      .slice(0, ternary.index)
      .trim();
    const remainder = result
      .slice(ternary.index + 1)
      .trim();
    const colon = findTopLevelOperator(
      remainder,
      [':']
    );
    if (colon) {
      const whenTrue = remainder
        .slice(0, colon.index)
        .trim();
      const whenFalse = remainder
        .slice(colon.index + 1)
        .trim();
      return `(${sanitizeArduinoRawExpressionForPython(whenTrue)} if ${sanitizeArduinoRawExpressionForPython(condition)} else ${sanitizeArduinoRawExpressionForPython(whenFalse)})`;
    }
  }

  result = result
    .replace(/\b([A-Za-z_][A-Za-z0-9_]*)\.substring\(\s*\1\.length\(\)\s*-\s*([^)]+)\)/g, '$1[-$2:]')
    .replace(/\bint\s*\(\s*len\s*\)\s*\(\s*([^)]+)\s*\)/g, 'len($1)')
    .replace(/\btrue\b/g, 'True')
    .replace(/\bfalse\b/g, 'False')
    .replace(/\bString\s*\(([^()]+)\)/g, 'str($1)')
    .replace(/\b([A-Za-z_][A-Za-z0-9_]*)\.length\(\)/g, 'len($1)')
    .replace(/\b([A-Za-z_][A-Za-z0-9_]*)\.substring\(\s*len\(\1\)\s*-\s*([^)]+)\)/g, '$1[-$2:]')
    .replace(/\b([A-Za-z_][A-Za-z0-9_]*)\.substring\(\s*([^,]+)\s*,\s*([^)]+)\)/g, '$1[$2:$3]')
    .replace(/\b([A-Za-z_][A-Za-z0-9_]*)\.substring\(\s*([^)]+)\)/g, '$1[$2:]')
    .replace(/\(int\)\s*([A-Za-z_][A-Za-z0-9_]*)/g, 'int($1)')
    .replace(/\bdigitalRead\(([^)]+)\)/g, 'digital_read($1)')
    .replace(/\banalogRead\(([^)]+)\)/g, 'analog_read($1)')
    .replace(/\bpulseIn\(([^)]+)\)/g, 'pulse_in($1)')
    .replace(/\bdelayMicroseconds\(([^)]+)\)/g, 'delay_microseconds($1)')
    .replace(/\bWiFi\.localIP\(\)\.toString\(\)/g, 'wifi_local_ip()')
    .replace(/\bpass\b/g, 'wifi_password')
    .replace(/&([A-Za-z_][A-Za-z0-9_]*)/g, '$1')
    .replace(/\b0\s*\+\s*str\(([^)]+)\)/g, 'str($1)');

  return result;
}

function hasBalancedDelimiters(value: string): boolean {
  const stack: string[] = [];
  const closeToOpen: Record<string, string> = {
    ')': '(',
    ']': '[',
    '}': '{'
  };
  let quote: string | null = null;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (quote) {
      if (character === quote && value[index - 1] !== '\\') quote = null;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
    } else if (character === '(' || character === '[' || character === '{') {
      stack.push(character);
    } else if (closeToOpen[character]) {
      if (stack.pop() !== closeToOpen[character]) return false;
    }
  }

  return !quote && stack.length === 0;
}

function isSafePythonFragment(value: string): boolean {
  return hasBalancedDelimiters(value) &&
    !/(?:\bconst\b|\bstatic\b|\bString\s+[A-Za-z_]|\buint\d+_t\b|\belse\s+if\b|->|::|&&|\|\|)/.test(value) &&
    !/\b(?:int|float|double|char)\)\s*[A-Za-z_]/.test(value);
}

function reviewArduinoLine(depth: number, value: string): string {
  return line(depth, `# Preserved Arduino source for review: ${value}`);
}

function translateArduinoRawStatementToPython(
  raw: string,
  depth: number
): string {
  const lineText = raw.trim().replace(/;$/, '');
  if (!lineText) {
    return '';
  }

  if (!hasBalancedDelimiters(lineText)) {
    return reviewArduinoLine(depth, lineText);
  }

  if (/^(return|break|continue)$/.test(lineText)) {
    return line(depth, lineText);
  }

  const delayMicroseconds = lineText.match(
    /^delayMicroseconds\(([^)]+)\)$/
  );
  if (delayMicroseconds) {
    return line(
      depth,
      `delay_microseconds(${sanitizeArduinoRawExpressionForPython(delayMicroseconds[1])})`
    );
  }

  if (
    lineText.endsWith('(') ||
    ((lineText.match(/\(/g) ?? []).length >
      (lineText.match(/\)/g) ?? []).length)
  ) {
    return line(
      depth,
      `# Review Arduino line: ${lineText}`
    );
  }

  const inlineIf = lineText.match(
    /^if\s*\((.+)\)\s*(return|break|continue|.+)$/
  );
  if (inlineIf) {
    const condition = sanitizeArduinoRawExpressionForPython(
      inlineIf[1]
    );
    const action = inlineIf[2].trim().replace(/;$/, '');
    if (!isSafePythonFragment(condition) || !isSafePythonFragment(action)) {
      return reviewArduinoLine(depth, lineText);
    }
    return (
      line(depth, `if ${condition}:`) +
      translateArduinoRawStatementToPython(
        action,
        depth + 1
      )
    );
  }

  const typedAssign = lineText.match(
    /^(?:static\s+)?(?:const\s+)?(?:unsigned\s+long|long|int|float|double|bool|String|char)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\[\])?\s*=\s*(.+)$/
  );
  if (typedAssign) {
    const expression = sanitizeArduinoRawExpressionForPython(typedAssign[2]);
    if (!isSafePythonFragment(expression)) return reviewArduinoLine(depth, lineText);
    return line(
      depth,
      `${typedAssign[1] === 'pass' ? 'wifi_password' : typedAssign[1]} = ${expression}`
    );
  }

  const enumValue = lineText.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(-?\d+)\s*,?$/
  );
  if (enumValue) {
    return line(
      depth,
      `${enumValue[1]} = ${enumValue[2]}`
    );
  }

  const typedLocal = lineText.match(
    /^(?:const\s+)?(?:unsigned\s+long|long|int|float|double|bool|String|char|Ans)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\[\])?\s*=\s*(.+)$/
  );
  if (typedLocal) {
    const expression = sanitizeArduinoRawExpressionForPython(typedLocal[2]);
    if (!isSafePythonFragment(expression)) return reviewArduinoLine(depth, lineText);
    return line(
      depth,
      `${typedLocal[1] === 'pass' ? 'wifi_password' : typedLocal[1]} = ${expression}`
    );
  }

  const increment = lineText.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\+\+$/
  );
  if (increment) {
    return line(
      depth,
      `${increment[1]} += 1`
    );
  }

  const serialPrint = lineText.match(
    /^Serial\.(print|println)\((.+)\)$/
  );
  if (serialPrint) {
    return line(
      depth,
      serialPrint[1] === 'print'
        ? `print_inline(${sanitizeArduinoRawExpressionForPython(serialPrint[2])})`
        : `print(${sanitizeArduinoRawExpressionForPython(serialPrint[2])})`
    );
  }

  if (
    /^#include/.test(lineText)
  ) {
    return line(
      depth,
      `# Arduino-only: ${lineText}`
    );
  }

  const lcdDeclaration = lineText.match(
    /^LiquidCrystal_I2C\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^)]+)\)$/
  );
  if (lcdDeclaration) {
    return line(
      depth,
      `lcd_init(${sanitizeArduinoRawExpressionForPython(lcdDeclaration[2])}, ${sanitizeArduinoRawExpressionForPython(lcdDeclaration[3])}, ${sanitizeArduinoRawExpressionForPython(lcdDeclaration[4])})`
    );
  }

  const oledDeclaration = lineText.match(
    /^Adafruit_SSD1306\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*([^,]+)\s*,\s*([^,]+)\s*,\s*&?([^,]+)\s*,\s*([^)]+)\)$/
  );
  if (oledDeclaration) {
    return line(
      depth,
      `${oledDeclaration[1]} = Adafruit_SSD1306(${sanitizeArduinoRawExpressionForPython(oledDeclaration[2])}, ${sanitizeArduinoRawExpressionForPython(oledDeclaration[3])}, ${sanitizeArduinoRawExpressionForPython(oledDeclaration[4])}, ${sanitizeArduinoRawExpressionForPython(oledDeclaration[5])})`
    );
  }

  const dhtDeclaration = lineText.match(
    /^DHT\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*([^,]+)\s*,\s*([^)]+)\)$/
  );
  if (dhtDeclaration) {
    return line(
      depth,
      `${dhtDeclaration[1]} = DHT(${sanitizeArduinoRawExpressionForPython(dhtDeclaration[2])}, ${sanitizeArduinoRawExpressionForPython(dhtDeclaration[3])})`
    );
  }

  const wireBegin = lineText.match(
    /^Wire\.begin\(\s*([^,]+)\s*,\s*([^)]+)\)$/
  );
  if (wireBegin) {
    return line(
      depth,
      `i2c_begin(${sanitizeArduinoRawExpressionForPython(wireBegin[1])}, ${sanitizeArduinoRawExpressionForPython(wireBegin[2])})`
    );
  }

  if (/^display\.[A-Za-z_][A-Za-z0-9_]*\(/.test(lineText)) {
    return line(
      depth,
      sanitizeArduinoRawExpressionForPython(lineText)
    );
  }

  const blynkBegin = lineText.match(/^Blynk\.begin\((.+)\)$/);
  if (blynkBegin) {
    return line(depth, `blynk_connect(${blynkBegin[1]})`);
  }

  if (lineText === 'Blynk.run()') {
    return line(depth, 'blynk_run()');
  }

  if (lineText === 'Blynk.syncAll()') {
    return line(depth, 'blynk_sync_all()');
  }

  const ntpConfig = lineText.match(/^configTime\((.+)\)$/);
  if (ntpConfig) {
    return line(depth, `ntp_configure(${ntpConfig[1]})`);
  }

  const timeStruct = lineText.match(/^struct\s+tm\s+([A-Za-z_][A-Za-z0-9_]*)$/);
  if (timeStruct) {
    return line(depth, `${timeStruct[1]} = local_time()`);
  }

  const localTime = lineText.match(/^getLocalTime\(\s*&?([A-Za-z_][A-Za-z0-9_]*)\s*\)$/);
  if (localTime) {
    return line(depth, `update_local_time(${localTime[1]})`);
  }

  if (lineText === 'lcd.begin()') {
    return line(depth, 'lcd_begin()');
  }

  if (lineText === 'lcd.backlight()') {
    return line(depth, 'lcd_backlight("0x27")');
  }

  if (lineText === 'lcd.clear()') {
    return line(depth, 'lcd_clear("0x27")');
  }

  const lcdSetCursor = lineText.match(
    /^lcd\.setCursor\(\s*([^,]+)\s*,\s*([^)]+)\)$/
  );
  if (lcdSetCursor) {
    return line(
      depth,
      `lcd_set_cursor("0x27", ${sanitizeArduinoRawExpressionForPython(lcdSetCursor[2])}, ${sanitizeArduinoRawExpressionForPython(lcdSetCursor[1])})`
    );
  }

  const lcdPrint = lineText.match(
    /^lcd\.print\((.+)\)$/
  );
  if (lcdPrint) {
    return line(
      depth,
      `lcd_write(${sanitizeArduinoRawExpressionForPython(lcdPrint[1])})`
    );
  }

  if (
    /^(#define|enum\s+|static\s+unsigned\s+long\s+)/.test(
      lineText
    )
  ) {
    return line(
      depth,
      `# Arduino-only: ${lineText}`
    );
  }

  if (/^[A-Za-z_][A-Za-z0-9_]*\(.*\)$/.test(lineText)) {
    const expression = sanitizeArduinoRawExpressionForPython(lineText);
    if (!isSafePythonFragment(expression)) return reviewArduinoLine(depth, lineText);
    return line(
      depth,
      expression
    );
  }

  if (/^[A-Za-z_][A-Za-z0-9_]*\s*=/.test(lineText)) {
    const [left, right] = lineText.split(/=(.+)/);
    const expression = sanitizeArduinoRawExpressionForPython(right.trim());
    if (!isSafePythonFragment(expression)) return reviewArduinoLine(depth, lineText);
    return line(
      depth,
      `${left.trim() === 'pass' ? 'wifi_password' : left.trim()} = ${expression}`
    );
  }

  return reviewArduinoLine(depth, lineText);
}

function pythonFunctionCall(
  name: string,
  rawArgs: string
): string {
  const args = sanitizeArduinoRawExpressionForPython(rawArgs);

  if (name === 'Wire.begin') return `i2c_begin(${args})`;
  if (name === 'delayMicroseconds') return `delay_microseconds(${args})`;
  if (name === 'pulseIn') return `pulse_in(${args})`;
  if (name.startsWith('display.')) return `${name}(${args})`;
  if (name === 'Blynk.begin') return `blynk_connect(${args})`;
  if (name === 'Blynk.run') return 'blynk_run()';
  if (name === 'Blynk.syncAll') return 'blynk_sync_all()';
  if (name === 'configTime') return `ntp_configure(${args})`;
  if (name === 'getLocalTime') return `update_local_time(${args})`;
  if (name === 'display.printf') return `oled_print_format(${args})`;
  return `${name}(${args})`;
}

function translateArduinoRawFunctionToPython(
  name: string,
  source: string,
  depth: number
): string | null {
  const header = source.match(
    /^(?:[A-Za-z_][A-Za-z0-9_:<>\s*&]*?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*\{([\s\S]*)\}\s*$/
  );
  if (!header || header[1] !== name) {
    return null;
  }

  const body = header[3]
    .split(/\r?\n/)
    .map(value => value.replace(/\/\/.*$/, '').trim())
    .filter(Boolean);
  const translated = body
    .map(value => translateArduinoRawStatementToPython(value, depth + 1))
    .join('');

  if (!translated || translated.includes('# Preserved Arduino source for review:')) {
    return null;
  }

  return (
    line(depth, `def ${name}(${pythonFunctionArgs(header[2])}):`) +
    translated
  );
}

function isHighLikeState(
  value: string
): boolean {
  return (
    value === 'HIGH' ||
    value === 'ON' ||
    value === 'TRUE'
  );
}

function stripOuterParens(
  value: string
): string {
  let result = value.trim();

  while (
    result.startsWith('(') &&
    result.endsWith(')')
  ) {
    let depth = 0;
    let balanced = true;

    for (let index = 0; index < result.length; index += 1) {
      const character = result[index];

      if (character === '(') depth += 1;
      if (character === ')') depth -= 1;

      if (depth === 0 && index < result.length - 1) {
        balanced = false;
        break;
      }
    }

    if (!balanced) {
      break;
    }

    result = result.slice(1, -1).trim();
  }

  return result;
}

function findTopLevelOperator(
  value: string,
  operators: string[]
): {
  index: number;
  operator: string;
} | null {
  let depth = 0;
  let quote: string | null = null;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];

    if (quote) {
      if (character === quote && value[index - 1] !== '\\') {
        quote = null;
      }
      continue;
    }

    if (character === '"' || character === '\'') {
      quote = character;
      continue;
    }

    if (character === '(') {
      depth += 1;
      continue;
    }

    if (character === ')') {
      depth -= 1;
      continue;
    }

    if (depth !== 0) {
      continue;
    }

    for (const operator of operators) {
      if (value.slice(index, index + operator.length) !== operator) {
        continue;
      }

      const before = index === 0 ? ' ' : value[index - 1];
      const after =
        index + operator.length >= value.length
          ? ' '
          : value[index + operator.length];

      if (
        /[A-Za-z0-9_]/.test(before) &&
        /[A-Za-z]/.test(operator[operator.length - 1] ?? '')
      ) {
        continue;
      }

      if (
        /[A-Za-z0-9_]/.test(after) &&
        /[A-Za-z]/.test(operator[0] ?? '')
      ) {
        continue;
      }

      return { index, operator };
    }
  }

  return null;
}

function inclusiveRangeEnd(
  end: string,
  step: string
): string {
  const numericStep = Number(
    step.trim().replace(/^\(?\s*0\s*-\s*(\d+(?:\.\d+)?)\s*\)?$/, '-$1')
  );
  const numericEnd = Number(end);

  if (!Number.isNaN(numericEnd)) {
    if (!Number.isNaN(numericStep)) {
      return String(
        numericEnd +
          (numericStep < 0 ? -1 : 1)
      );
    }

    return String(numericEnd + 1);
  }

  if (!Number.isNaN(numericStep)) {
    return numericStep < 0
      ? `(${end} - 1)`
      : `(${end} + 1)`;
  }

  return `(${end} + 1)`;
}

function pythonPinArg(
  value: unknown
): string {
  const raw = String(value ?? '').trim();

  if (/^[A-Za-z]\w*$/.test(raw)) {
    return q(raw);
  }

  return raw || '0';
}

function pythonAliasRef(
  value: unknown,
  quotedFallback = false
): string {
  const raw = String(value ?? '').trim();
  const alias = activePythonAliasByValue.get(raw);
  if (alias) {
    return alias;
  }
  return quotedFallback ? pythonPinArg(raw) : raw || '0';
}

function formatPythonConstantValue(
  value: string
): string {
  const trimmed = value.trim();

  if (/^A\d+$/i.test(trimmed)) {
    return pythonPinArg(trimmed);
  }

  if (/^DHT(?:11|12|21|22)$/i.test(trimmed)) {
    return q(trimmed);
  }

  if (trimmed === 'WHITE') {
    return '1';
  }

  return trimmed || '0';
}

function emitPythonIfElseChain(
  block: Blockly.Block,
  depth: number,
  keyword = 'if'
): string {
  const condition = valueCode(block.getInputTargetBlock('CONDITION'));
  const thenBranch =
    statementCode(block.getInputTargetBlock('DO'), depth + 1) ||
    line(depth + 1, 'pass');
  const elseBlock = block.getInputTargetBlock('ELSE');
  let result = condition === 'None'
    ? line(depth, `# Preserved Arduino condition for review; it could not be translated safely.`) + line(depth, `${keyword} False:`) + thenBranch
    : line(depth, `${keyword} ${condition}:`) + thenBranch;

  if (
    elseBlock &&
    elseBlock.type === 'arduino_if_else' &&
    !elseBlock.nextConnection?.targetBlock()
  ) {
    result += emitPythonIfElseChain(elseBlock, depth, 'elif');
    return result;
  }

  result += line(depth, 'else:');
  result += statementCode(elseBlock, depth + 1) || line(depth + 1, 'pass');
  return result;
}

function resetPythonAliasMap(
  defineAliases: Map<string, string>,
  assignedVariables: Set<string>
): string {
  activePythonAliasByValue = new Map<string, string>();

  return Array.from(defineAliases.entries())
    .filter(([name]) => !assignedVariables.has(name))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => {
      const trimmedValue = value.trim();
      activePythonAliasByValue.set(trimmedValue, name);
      return `${name} = ${formatPythonConstantValue(trimmedValue)}`;
    })
    .join('\n');
}

function inferPythonDefaultValue(
  block: Blockly.Block | null
): string {
  if (!block) {
    return '0';
  }

  switch (block.type) {
    case 'logic_boolean':
      return block.getFieldValue('BOOL') === 'TRUE'
        ? 'True'
        : 'False';
    case 'math_number':
      return n(block.getFieldValue('NUM'));
    case 'arduino_text':
      return q(String(block.getFieldValue('TEXT') ?? ''));
    case 'arduino_raw_expression': {
      const sanitized =
        sanitizeArduinoRawExpressionForPython(
          String(block.getFieldValue('CODE') ?? '')
        );
      if (
        sanitized.startsWith("'") ||
        sanitized.startsWith('"')
      ) {
        return sanitized;
      }
      if (/^A\d+$/i.test(sanitized)) {
        return pythonPinArg(sanitized);
      }
      if (
        sanitized === 'True' ||
        sanitized === 'False'
      ) {
        return sanitized;
      }
      if (/^-?\d+(\.\d+)?$/.test(sanitized)) {
        return sanitized;
      }
      return '0';
    }
    default:
      return '0';
  }
}

function collectAssignedVariables(
  block: Blockly.Block | null,
  assigned = new Set<string>()
): Set<string> {
  let current = block;

  while (current) {
    if (
      current.type === 'variables_set' ||
      current.type === 'math_change'
    ) {
      const name = String(
        current.getField('VAR')?.getText() ?? ''
      ).trim();

      if (name) {
        assigned.add(name);
      }
    }

    if (current.type === 'arduino_raw_statement') {
      const raw = String(
        current.getFieldValue('CODE') ?? ''
      ).trim();
      const typedAssign = raw.match(
        /^(?:static\s+)?(?:const\s+)?(?:unsigned\s+long|long|int|float|double|bool|String|char|Ans)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?);?$/
      );
      const assign = raw.match(
        /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?);?$/
      );
      const increment = raw.match(
        /^([A-Za-z_][A-Za-z0-9_]*)\+\+$/
      );
      const target =
        typedAssign?.[1] ??
        assign?.[1] ??
        increment?.[1];
      if (target) {
        assigned.add(target.trim());
      }
    }

    for (const input of current.inputList) {
      const child =
        current.getInputTargetBlock(input.name);

      if (
        child &&
        input.connection?.type ===
          Blockly.ConnectionType.INPUT_VALUE
      ) {
        collectAssignedVariables(child, assigned);
      }

      if (
        child &&
        input.connection?.type ===
          Blockly.ConnectionType.NEXT_STATEMENT
      ) {
        collectAssignedVariables(child, assigned);
      }
    }

    current =
      current.nextConnection?.targetBlock() ??
      null;
  }

  return assigned;
}

function collectSetupInitialisers(
  block: Blockly.Block | null,
  initialisers = new Map<string, string>()
): Map<string, string> {
  let current = block;

  while (current) {
    if (current.type === 'variables_set') {
      const name = String(
        current.getField('VAR')?.getText() ?? ''
      ).trim();

      if (name && !initialisers.has(name)) {
        initialisers.set(
          name,
          inferPythonDefaultValue(
            current.getInputTargetBlock('VALUE')
          )
        );
      }
    }

    if (current.type === 'arduino_raw_statement') {
      const raw = String(
        current.getFieldValue('CODE') ?? ''
      ).trim();
      const typedAssign = raw.match(
        /^(?:static\s+)?(?:const\s+)?(?:unsigned\s+long|long|int|float|double|bool|String|char|Ans)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?);?$/
      );
      const assign = raw.match(
        /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?);?$/
      );
      const name =
        typedAssign?.[1] ?? assign?.[1];
      const value =
        typedAssign?.[2] ?? assign?.[2];
      if (
        name &&
        value &&
        !initialisers.has(name.trim())
      ) {
        const sanitized =
          sanitizeArduinoRawExpressionForPython(
            value
          );
        initialisers.set(
          name.trim(),
          sanitized.startsWith("'") ||
            sanitized.startsWith('"') ||
            /^A\d+$/i.test(sanitized) ||
            sanitized === 'True' ||
            sanitized === 'False' ||
            /^-?\d+(\.\d+)?$/.test(sanitized)
            ? /^A\d+$/i.test(sanitized)
              ? pythonPinArg(sanitized)
              : sanitized
            : '0'
        );
      }
    }

    for (const input of current.inputList) {
      if (
        input.connection?.type ===
        Blockly.ConnectionType.NEXT_STATEMENT
      ) {
        collectSetupInitialisers(
          current.getInputTargetBlock(input.name),
          initialisers
        );
      }
    }

    current =
      current.nextConnection?.targetBlock() ??
      null;
  }

  return initialisers;
}

function isGlobalLibraryObjectDeclaration(
  block: Blockly.Block
): boolean {
  if (block.type !== 'arduino_raw_statement') {
    return false;
  }

  const source = String(block.getFieldValue('CODE') ?? '').trim();
  return /^(?:Adafruit_[A-Za-z0-9_]+|DHT|LiquidCrystal_I2C|Keypad)\s+[A-Za-z_][A-Za-z0-9_]*\s*\(/.test(source);
}

function globalLibraryObjectDeclarations(
  block: Blockly.Block | null
): string {
  let current = block;
  let output = '';

  while (current) {
    if (isGlobalLibraryObjectDeclaration(current)) {
      output += translateArduinoRawStatementToPython(
        String(current.getFieldValue('CODE') ?? ''),
        0
      );
    }
    current = current.nextConnection?.targetBlock() ?? null;
  }

  return output;
}

function collectDefineAliases(
  block: Blockly.Block | null,
  aliases = new Map<string, string>()
): Map<string, string> {
  let current = block;

  while (current) {
    if (current.type === 'arduino_define_alias') {
      const name = String(
        current.getFieldValue('NAME') ?? ''
      ).trim();
      const value = String(
        current.getFieldValue('VALUE') ?? '0'
      ).trim();

      if (name && !aliases.has(name)) {
        aliases.set(name, value || '0');
      }
    }

    for (const input of current.inputList) {
      const child =
        current.getInputTargetBlock(input.name);

      if (child) {
        collectDefineAliases(child, aliases);
      }
    }

    current =
      current.nextConnection?.targetBlock() ??
      null;
  }

  return aliases;
}

function textJoinValue(
  block: Blockly.Block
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
    const part =
      valueCode(
        block.getInputTargetBlock(
          `ADD${index}`
        )
      ) || "''";
    parts.push(`str(${part})`);
  }

  return parts.length
    ? parts.join(' + ')
    : "''";
}

function valueCode(
  block: Blockly.Block | null
): string {
  if (!block) {
    return '0';
  }

  switch (block.type) {
    case 'math_number':
      return n(block.getFieldValue('NUM'));
    case 'text':
      return q(
        String(
          block.getFieldValue('TEXT') ??
            ''
        )
      );
    case 'text_join':
      return textJoinValue(block);
    case 'text_length':
      return `len(${valueCode(
        block.getInputTargetBlock('VALUE')
      )})`;
    case 'variables_get':
      return String(block.getField('VAR')?.getText() ?? 'value');
    case 'arduino_text':
      return q(String(block.getFieldValue('TEXT') ?? ''));
    case 'arduino_raw_expression':
      {
        const expression = sanitizeArduinoRawExpressionForPython(
          String(block.getFieldValue('CODE') ?? '0')
        );
        return isSafePythonFragment(expression) ? expression || '0' : 'None';
      }
    case 'arduino_digital_read':
      return pythonCall('read_digital', pythonAliasRef(block.getFieldValue('PIN')));
    case 'arduino_analog_read':
      return pythonCall('analog_read', pythonAliasRef(block.getFieldValue('PIN') ?? 'A0', true));
    case 'arduino_flame_read':
    case 'arduino_sound_sensor_read':
    case 'arduino_water_level_read':
      return pythonCall('analog_read', pythonAliasRef(block.getFieldValue('PIN') ?? 'A0', true));
    case 'arduino_temperature_sensor_read':
      return pythonCall('analog_read', pythonPinArg(block.getFieldValue('PIN') ?? 'A0'));
    case 'arduino_dht_read':
      return pythonCall(
        'read_dht',
        pythonAliasRef(block.getFieldValue('PIN')),
        q(String(block.getFieldValue('TYPE') ?? 'DHT11')),
        q(String(block.getFieldValue('READING') ?? 'TEMP_C'))
      );
    case 'arduino_hall_read':
      return pythonCall('read_hall_sensor');
    case 'arduino_json_get_text':
      return pythonCall('json_get_text', valueCode(block.getInputTargetBlock('JSON')), q(String(block.getFieldValue('KEY') ?? '')));
    case 'arduino_json_get_number':
      return pythonCall('json_get_number', valueCode(block.getInputTargetBlock('JSON')), q(String(block.getFieldValue('KEY') ?? '')));
    case 'arduino_storage_get':
      return pythonCall('storage_get', q(String(block.getFieldValue('KEY') ?? '')), valueCode(block.getInputTargetBlock('DEFAULT')));
    case 'arduino_sd_read_text':
      return pythonCall('sd_read_text', q(String(block.getFieldValue('PATH') ?? '/log.txt')));
    case 'arduino_mqtt_connected':
      return pythonCall('mqtt_connected');
    case 'arduino_wifi_status_text':
      return pythonCall('wifi_status_text');
    case 'arduino_text_to_number':
      return `int(${valueCode(block.getInputTargetBlock('TEXT'))})`;
    case 'arduino_number_to_text':
      return `str(${valueCode(block.getInputTargetBlock('VALUE'))})`;
    case 'arduino_text_char_at':
      return `${valueCode(block.getInputTargetBlock('TEXT'))}[${valueCode(block.getInputTargetBlock('INDEX'))}]`;
    case 'arduino_text_index_of':
      return `${valueCode(block.getInputTargetBlock('TEXT'))}.find(${valueCode(block.getInputTargetBlock('PART'))})`;
    case 'arduino_text_contains':
      return `${valueCode(block.getInputTargetBlock('PART'))} in ${valueCode(block.getInputTargetBlock('TEXT'))}`;
    case 'arduino_text_startswith':
      return `${valueCode(block.getInputTargetBlock('TEXT'))}.startswith(${valueCode(block.getInputTargetBlock('PART'))})`;
    case 'arduino_text_endswith':
      return `${valueCode(block.getInputTargetBlock('TEXT'))}.endswith(${valueCode(block.getInputTargetBlock('PART'))})`;
    case 'arduino_text_replace':
      return `${valueCode(block.getInputTargetBlock('TEXT'))}.replace(${valueCode(block.getInputTargetBlock('FROM'))}, ${valueCode(block.getInputTargetBlock('TO'))})`;
    case 'arduino_text_change_case': {
      const text = valueCode(block.getInputTargetBlock('TEXT'));
      return `${text}.${String(block.getFieldValue('MODE') ?? 'UPPER') === 'LOWER' ? 'lower' : 'upper'}()`;
    }
    case 'arduino_text_trim': {
      const text = valueCode(block.getInputTargetBlock('TEXT'));
      const mode = String(block.getFieldValue('MODE') ?? 'BOTH');
      return `${text}.${mode === 'LEFT' ? 'lstrip' : mode === 'RIGHT' ? 'rstrip' : 'strip'}()`;
    }
    case 'arduino_pir_motion':
      return `${pythonCall('read_digital', pythonAliasRef(block.getFieldValue('PIN')))} == 1`;
    case 'arduino_analog_threshold':
      return `${pythonCall('read_analog', pythonAliasRef(block.getFieldValue('PIN'), true))} > ${valueCode(block.getInputTargetBlock('VALUE'))}`;
    case 'arduino_pulse_in':
      return pythonCall('pulse_in', n(block.getFieldValue('PIN')), String(block.getFieldValue('STATE') ?? 'HIGH'), n(block.getFieldValue('TIMEOUT')));
    case 'arduino_ultrasonic_cm':
      return pythonCall('read_distance_cm', n(block.getFieldValue('TRIG')), n(block.getFieldValue('ECHO')));
    case 'arduino_robot_distance':
      return pythonCall('getDistance');
    case 'arduino_touch_read':
      return pythonCall('touch_read', pythonAliasRef(block.getFieldValue('PIN')));
    case 'arduino_ldr_read':
      return pythonCall('read_ldr', pythonPinArg(block.getFieldValue('PIN') ?? 'A0'));
    case 'arduino_soil_moisture_read':
      return pythonCall('read_soil_moisture', pythonPinArg(block.getFieldValue('PIN') ?? 'A0'));
    case 'arduino_rain_sensor_read':
      return pythonCall('read_rain_sensor', pythonPinArg(block.getFieldValue('PIN') ?? 'A0'));
    case 'arduino_gas_sensor_read':
      return pythonCall('read_gas_sensor', pythonPinArg(block.getFieldValue('PIN') ?? 'A0'));
    case 'arduino_wifi_local_ip':
      return pythonCall('wifi_local_ip');
    case 'arduino_wifi_connected':
      return pythonCall('is_wifi_connected');
    case 'arduino_wifi_rssi':
      return pythonCall('wifi_signal_strength');
    case 'arduino_http_get':
      return pythonCall('http_get', q(String(block.getFieldValue('URL') ?? '')));
    case 'arduino_http_post_json':
      return pythonCall('http_post_json', q(String(block.getFieldValue('URL') ?? '')), valueCode(block.getInputTargetBlock('JSON')));
    case 'arduino_ai_ask':
      return pythonCall('ask_ai', q(String(block.getFieldValue('URL') ?? '')), valueCode(block.getInputTargetBlock('PROMPT')));
    case 'arduino_esp32cam_begin':
      return pythonCall('start_camera');
    case 'arduino_esp32cam_stream_server':
      return pythonCall('start_camera_stream');
    case 'logic_boolean':
      return block.getFieldValue('BOOL') === 'TRUE' ? 'True' : 'False';
    case 'arduino_state_constant':
      return String(block.getFieldValue('STATE') ?? 'HIGH') === 'HIGH' ? '1' : '0';
    case 'logic_compare':
      return `${valueCode(block.getInputTargetBlock('A'))} ${compareOp(String(block.getFieldValue('OP')))} ${valueCode(block.getInputTargetBlock('B'))}`;
    case 'logic_operation':
      return `${valueCode(block.getInputTargetBlock('A'))} ${String(block.getFieldValue('OP')) === 'AND' ? 'and' : 'or'} ${valueCode(block.getInputTargetBlock('B'))}`;
    case 'logic_negate':
      return `not ${valueCode(block.getInputTargetBlock('BOOL'))}`;
    case 'math_arithmetic': {
      const operator = String(block.getFieldValue('OP'));
      const symbolMap: Record<string, string> = {
        ADD: '+',
        MINUS: '-',
        MULTIPLY: '*',
        DIVIDE: '/',
        POWER: '**'
      };
      return `${valueCode(block.getInputTargetBlock('A'))} ${symbolMap[operator] ?? '+'} ${valueCode(block.getInputTargetBlock('B'))}`;
    }
    case 'math_modulo':
      return `${valueCode(block.getInputTargetBlock('DIVIDEND'))} % ${valueCode(block.getInputTargetBlock('DIVISOR'))}`;
    case 'arduino_button_pressed':
      return `read_digital(${pythonAliasRef(block.getFieldValue('PIN'))}) == 0`;
    case 'arduino_pir_motion':
      return `read_digital(${pythonAliasRef(block.getFieldValue('PIN'))}) == 1`;
    case 'arduino_ir_sensor_detected':
      return `read_digital(${n(block.getFieldValue('PIN'))}) == 0`;
    case 'arduino_line_follower_detected':
      return `read_digital(${pythonAliasRef(block.getFieldValue('PIN'))}) == ${String(block.getFieldValue('STATE') ?? 'LOW') === 'HIGH' ? '1' : '0'}`;
    case 'arduino_pin_state':
      return `read_digital(${n(block.getFieldValue('PIN'))}) == ${String(block.getFieldValue('STATE') ?? 'LOW') === 'HIGH' ? '1' : '0'}`;
    case 'arduino_analog_threshold':
      return `read_analog(${pythonPinArg(block.getFieldValue('PIN') ?? 'A0')}) > ${valueCode(block.getInputTargetBlock('VALUE'))}`;
    case 'arduino_millis':
      return pythonCall('millis');
    case 'arduino_micros':
      return pythonCall('micros');
    case 'arduino_map_value':
      return pythonCall('map_value', valueCode(block.getInputTargetBlock('VALUE')), valueCode(block.getInputTargetBlock('FROM_LOW')), valueCode(block.getInputTargetBlock('FROM_HIGH')), valueCode(block.getInputTargetBlock('TO_LOW')), valueCode(block.getInputTargetBlock('TO_HIGH')));
    case 'arduino_constrain_value':
      return pythonCall('constrain_value', valueCode(block.getInputTargetBlock('VALUE')), valueCode(block.getInputTargetBlock('LOW')), valueCode(block.getInputTargetBlock('HIGH')));
    case 'arduino_random_range':
      return pythonCall('random_between', valueCode(block.getInputTargetBlock('LOW')), valueCode(block.getInputTargetBlock('HIGH')));
    case 'arduino_serial_available':
      return pythonCall('serial_available');
    case 'arduino_serial_read_string':
      return pythonCall('serial_read_line');
    case 'arduino_serial_parse_int':
      return pythonCall('serial_read_number');
    case 'arduino_function_call_value':
      return pythonFunctionCall(
        String(block.getFieldValue('NAME') ?? 'helperFunction').trim() || 'helperFunction',
        String(block.getFieldValue('ARGS') ?? '').trim()
      );
    case 'arduino_ternary_value':
      return `(${valueCode(block.getInputTargetBlock('WHEN_TRUE'))} if ${valueCode(block.getInputTargetBlock('CONDITION'))} else ${valueCode(block.getInputTargetBlock('WHEN_FALSE'))})`;
    default:
      return '0';
  }
}

function compareOp(op: string): string {
  const map: Record<string, string> = {
    EQ: '==',
    NEQ: '!=',
    LT: '<',
    LTE: '<=',
    GT: '>',
    GTE: '>='
  };

  return map[op] ?? '==';
}

function blockCode(
  block: Blockly.Block,
  depth: number
): string {
  switch (block.type) {
    case 'arduino_pin_mode':
      return line(depth, pythonCall('pin_mode', pythonAliasRef(block.getFieldValue('PIN')), String(block.getFieldValue('MODE') ?? 'OUTPUT')));
    case 'arduino_led_builtin':
      return line(depth, pythonCall('write_digital', '13', q(isHighLikeState(String(block.getFieldValue('STATE') ?? 'LOW')) ? 'HIGH' : 'LOW')));
    case 'arduino_define_alias':
      return '';
    case 'arduino_servo_attach_pin':
      return line(depth, `# ${String(block.getFieldValue('NAME') ?? 'myServo').trim() || 'myServo'} is attached to pin ${n(block.getFieldValue('PIN'))}`);
    case 'arduino_function_call_statement':
      return line(
        depth,
        pythonFunctionCall(
          String(block.getFieldValue('NAME') ?? 'helperFunction').trim() || 'helperFunction',
          String(block.getFieldValue('ARGS') ?? '').trim()
        )
      );
    case 'arduino_function_definition_void': {
      const name =
        String(
          block.getFieldValue('NAME') ??
            'helperFunction'
        ).trim() || 'helperFunction';
      return (
        line(depth, `def ${name}(${pythonFunctionArgs(block.getFieldValue('ARGS'))}):`) +
        (statementCode(block.getInputTargetBlock('DO'), depth + 1) ||
          line(depth + 1, 'pass'))
      );
    }
    case 'arduino_function_definition_value': {
      const name =
        String(
          block.getFieldValue('NAME') ??
            'sensorHelper'
        ).trim() || 'sensorHelper';
      const body =
        statementCode(
          block.getInputTargetBlock('DO'),
          depth + 1
        ) || '';
      const returnValue =
        valueCode(
          block.getInputTargetBlock('RETURN')
        ) || '0';
      return (
        line(depth, `def ${name}(${pythonFunctionArgs(block.getFieldValue('ARGS'))}):`) +
        body +
        line(depth + 1, `return ${returnValue}`)
      );
    }
    case 'arduino_digital_write':
      return line(depth, pythonCall('digital_write', pythonAliasRef(block.getFieldValue('PIN')), String(block.getFieldValue('STATE') ?? 'LOW')));
    case 'arduino_pwm_write':
      return line(depth, pythonCall('analog_write', n(block.getFieldValue('PIN')), valueCode(block.getInputTargetBlock('VALUE'))));
    case 'arduino_delay':
      return line(depth, pythonCall('delay', n(block.getFieldValue('MS'))));
    case 'arduino_serial_begin':
      return line(depth, pythonCall('serial_begin', n(block.getFieldValue('BAUD'))));
    case 'arduino_serial_println':
      return line(depth, pythonCall('serial_println', q(String(block.getFieldValue('TEXT') ?? ''))));
    case 'arduino_serial_print_inline':
      return line(depth, pythonCall('serial_print', q(String(block.getFieldValue('TEXT') ?? ''))));
    case 'arduino_serial_print_value':
      return line(depth, pythonCall('serial_println', valueCode(block.getInputTargetBlock('VALUE'))));
    case 'arduino_blink_pin':
      return (
        line(depth, pythonCall('digital_write', pythonAliasRef(block.getFieldValue('PIN')), 'HIGH')) +
        line(depth, pythonCall('delay', n(block.getFieldValue('ON_MS')))) +
        line(depth, pythonCall('digital_write', pythonAliasRef(block.getFieldValue('PIN')), 'LOW')) +
        line(depth, pythonCall('delay', n(block.getFieldValue('OFF_MS'))))
      );
    case 'arduino_buzzer_tone':
      return line(depth, pythonCall('play_tone', pythonAliasRef(block.getFieldValue('PIN')), valueCode(block.getInputTargetBlock('FREQUENCY')), n(block.getFieldValue('DURATION'))));
    case 'arduino_buzzer_stop':
      return line(depth, pythonCall('stop_tone', pythonAliasRef(block.getFieldValue('PIN'))));
    case 'arduino_buzzer_note':
      return line(depth, pythonCall('play_tone', pythonAliasRef(block.getFieldValue('PIN')), n(block.getFieldValue('NOTE')), n(block.getFieldValue('DURATION'))));
    case 'arduino_servo_write_pin':
      return line(depth, pythonCall('servo_write', pythonAliasRef(block.getFieldValue('PIN')), valueCode(block.getInputTargetBlock('ANGLE'))));
    case 'arduino_servo_write_named':
      return line(depth, `${String(block.getFieldValue('NAME') ?? 'myServo').trim() || 'myServo'}.write(${valueCode(block.getInputTargetBlock('ANGLE'))})`);
    case 'arduino_servo_sweep': {
      const pin = pythonAliasRef(block.getFieldValue('PIN'));
      const from = n(block.getFieldValue('FROM'));
      const to = n(block.getFieldValue('TO'));
      const step = Math.max(1, Number(block.getFieldValue('STEP') ?? '1'));
      const delayMs = n(block.getFieldValue('DELAY'));
      const start = Number(block.getFieldValue('FROM') ?? '0');
      const end = Number(block.getFieldValue('TO') ?? '0');
      const signedStep = start <= end ? step : -step;
      return (
        line(depth, `for angle in range(${from}, ${inclusiveRangeEnd(to, String(signedStep))}, ${signedStep}):`) +
        line(depth + 1, pythonCall('servo_write', pin, 'angle')) +
        line(depth + 1, pythonCall('delay', delayMs))
      );
    }
    case 'arduino_afmotor_declare':
      return line(depth, `${String(block.getFieldValue('NAME') ?? 'motor')} = AF_DCMotor(${String(block.getFieldValue('PORT') ?? '1')})`);
    case 'arduino_robot_car_config':
      return (
        line(depth, `# Robot wiring: servo ${n(block.getFieldValue('SERVO_PIN'))}, trigger ${n(block.getFieldValue('TRIG_PIN'))}, echo ${n(block.getFieldValue('ECHO_PIN'))}, speed ${valueCode(block.getInputTargetBlock('SPEED'))}`)
      );
    case 'arduino_robot_action': {
      const action = String(block.getFieldValue('ACTION') ?? 'FORWARD');
      const actionMap: Record<string, string> = {
        FORWARD: 'moveForward',
        STOP: 'stopMoving',
        LEFT: 'turnLeft',
        RIGHT: 'turnRight'
      };
      return line(depth, `${actionMap[action] ?? 'robot_move_forward'}()`);
    }
    case 'arduino_rgb_led':
      return line(depth, pythonCall('set_rgb_led', n(block.getFieldValue('RED_PIN')), n(block.getFieldValue('GREEN_PIN')), n(block.getFieldValue('BLUE_PIN')), valueCode(block.getInputTargetBlock('RED')), valueCode(block.getInputTargetBlock('GREEN')), valueCode(block.getInputTargetBlock('BLUE'))));
    case 'arduino_led_set_pin':
      return line(depth, pythonCall('write_digital', pythonAliasRef(block.getFieldValue('PIN')), String(block.getFieldValue('STATE') ?? 'LOW')));
    case 'arduino_relay_set':
      return line(depth, pythonCall('write_digital', pythonAliasRef(block.getFieldValue('PIN')), String(block.getFieldValue('STATE') ?? 'LOW')));
    case 'arduino_wifi_connect':
      return line(depth, pythonCall('connect_wifi', q(String(block.getFieldValue('SSID') ?? '')), q(String(block.getFieldValue('PASSWORD') ?? ''))));
    case 'arduino_wifi_disconnect':
      return line(depth, pythonCall('disconnect_wifi'));
    case 'arduino_wifi_wait_connected':
      return line(depth, pythonCall('wait_for_wifi', n(block.getFieldValue('TIMEOUT'))));
    case 'arduino_dac_write':
      return line(depth, pythonCall('write_dac', n(block.getFieldValue('PIN')), valueCode(block.getInputTargetBlock('VALUE'))));
    case 'arduino_esp32cam_flash':
      return line(depth, pythonCall('set_camera_flash', q(String(block.getFieldValue('STATE') ?? 'OFF'))));
    case 'arduino_sd_write_text':
      return line(depth, pythonCall('sd_write_text', q(String(block.getFieldValue('PATH') ?? '/log.txt')), valueCode(block.getInputTargetBlock('TEXT'))));
    case 'arduino_storage_set':
      return line(depth, pythonCall('storage_set', q(String(block.getFieldValue('KEY') ?? '')), valueCode(block.getInputTargetBlock('VALUE'))));
    case 'arduino_mqtt_publish':
      return line(depth, pythonCall('mqtt_publish', q(String(block.getFieldValue('HOST') ?? '')), n(block.getFieldValue('PORT')), q(String(block.getFieldValue('TOPIC') ?? '')), valueCode(block.getInputTargetBlock('PAYLOAD'))));
    case 'arduino_lcd_set_cursor':
      return line(depth, pythonCall('lcd_set_cursor', q(String(block.getFieldValue('ADDRESS') ?? '0x27')), n(block.getFieldValue('ROW')), n(block.getFieldValue('COL'))));
    case 'arduino_lcd_clear_row':
      return line(depth, pythonCall('lcd_clear_row', q(String(block.getFieldValue('ADDRESS') ?? '0x27')), n(block.getFieldValue('ROW')), n(block.getFieldValue('WIDTH'))));
    case 'arduino_lcd_scroll':
      return line(depth, pythonCall('lcd_scroll', q(String(block.getFieldValue('ADDRESS') ?? '0x27')), q(String(block.getFieldValue('DIR') ?? 'LEFT')), n(block.getFieldValue('COUNT'))));
    case 'arduino_oled_line':
      return line(depth, pythonCall('oled_line', valueCode(block.getInputTargetBlock('X1')), valueCode(block.getInputTargetBlock('Y1')), valueCode(block.getInputTargetBlock('X2')), valueCode(block.getInputTargetBlock('Y2'))));
    case 'arduino_oled_rect':
      return line(depth, pythonCall('oled_rect', valueCode(block.getInputTargetBlock('X')), valueCode(block.getInputTargetBlock('Y')), valueCode(block.getInputTargetBlock('W')), valueCode(block.getInputTargetBlock('H')), q(String(block.getFieldValue('MODE') ?? 'OUTLINE'))));
    case 'arduino_motor_l298n':
      return line(depth, pythonCall('drive_l298n', n(block.getFieldValue('IN1')), n(block.getFieldValue('IN2')), n(block.getFieldValue('ENA')), q(String(block.getFieldValue('DIR') ?? 'FORWARD')), valueCode(block.getInputTargetBlock('SPEED'))));
    case 'arduino_motor_bts7960':
      return line(depth, pythonCall('drive_bts7960', n(block.getFieldValue('LPWM')), n(block.getFieldValue('RPWM')), q(String(block.getFieldValue('DIRECTION') ?? 'FORWARD')), valueCode(block.getInputTargetBlock('SPEED'))));
    case 'arduino_stepper_move':
      return line(depth, pythonCall('move_stepper', n(block.getFieldValue('PIN1')), n(block.getFieldValue('PIN2')), n(block.getFieldValue('PIN3')), n(block.getFieldValue('PIN4')), valueCode(block.getInputTargetBlock('STEPS')), valueCode(block.getInputTargetBlock('RPM'))));
    case 'arduino_pan_tilt_servo':
      return (
        line(depth, pythonCall('set_servo_angle', n(block.getFieldValue('PAN_PIN')), valueCode(block.getInputTargetBlock('PAN_ANGLE')))) +
        line(depth, pythonCall('set_servo_angle', n(block.getFieldValue('TILT_PIN')), valueCode(block.getInputTargetBlock('TILT_ANGLE'))))
      );
    case 'arduino_robot_action_timed': {
      const action = String(block.getFieldValue('ACTION') ?? 'FORWARD');
      const actionMap: Record<string, string> = { FORWARD: 'moveForward', STOP: 'stopMoving', LEFT: 'turnLeft', RIGHT: 'turnRight' };
      const code = line(depth, `${actionMap[action] ?? 'moveForward'}()`) + line(depth, pythonCall('delay', valueCode(block.getInputTargetBlock('DURATION'))));
      return String(block.getFieldValue('BRAKE') ?? 'YES') === 'YES' ? code + line(depth, 'stopMoving()') : code;
    }
    case 'arduino_iot_send_value':
      return line(depth, pythonCall('send_value', valueCode(block.getInputTargetBlock('VALUE')), q(String(block.getFieldValue('NAME') ?? 'sensor')), q(String(block.getFieldValue('URL') ?? ''))));
    case 'arduino_esp32cam_begin':
      return line(depth, pythonCall('start_camera'));
    case 'arduino_esp32cam_stream_server':
      return line(depth, pythonCall('start_camera_stream'));
    case 'arduino_esp32cam_capture_post':
      return line(depth, pythonCall('send_camera_frame', q(String(block.getFieldValue('URL') ?? '')), valueCode(block.getInputTargetBlock('PROMPT'))));
    case 'arduino_esp32cam_note':
      return line(depth, '# ESP32-CAM needs stable 5V power and the AI Thinker camera board profile');
    case 'arduino_deep_sleep':
      return line(depth, pythonCall('deep_sleep_ms', n(block.getFieldValue('MS'))));
    case 'arduino_repeat':
      return (
        line(depth, `for _ in range(${n(block.getFieldValue('COUNT'))}):`) +
        (statementCode(block.getInputTargetBlock('DO'), depth + 1) || line(depth + 1, 'pass'))
      );
    case 'controls_for': {
      const variable = String(block.getField('VAR')?.getText() ?? 'index');
      const start = valueCode(block.getInputTargetBlock('FROM'));
      const end = valueCode(block.getInputTargetBlock('TO'));
      const step = valueCode(block.getInputTargetBlock('BY')) || '1';
      return (
        line(depth, `for ${variable} in range(${start}, ${inclusiveRangeEnd(end, step)}, ${step}):`) +
        (statementCode(block.getInputTargetBlock('DO'), depth + 1) || line(depth + 1, 'pass'))
      );
    }
    case 'controls_whileUntil': {
      const mode = String(block.getFieldValue('MODE') ?? 'WHILE');
      const condition = valueCode(block.getInputTargetBlock('BOOL'));
      return (
        line(depth, `while ${mode === 'UNTIL' ? `not (${condition})` : condition}:`) +
        (statementCode(block.getInputTargetBlock('DO'), depth + 1) || line(depth + 1, 'pass'))
      );
    }
    case 'variables_set':
      return line(depth, `${String(block.getField('VAR')?.getText() ?? 'value')} = ${valueCode(block.getInputTargetBlock('VALUE'))}`);
    case 'math_change':
      return line(depth, `${String(block.getField('VAR')?.getText() ?? 'value')} = ${String(block.getField('VAR')?.getText() ?? 'value')} + ${valueCode(block.getInputTargetBlock('DELTA'))}`);
    case 'arduino_raw_statement':
      return translateArduinoRawStatementToPython(
        String(block.getFieldValue('CODE') ?? ''),
        depth
      );
    case 'arduino_raw_function': {
      const name = String(block.getFieldValue('NAME') ?? 'customHelper').trim();
      const sourceLine = String(block.getFieldValue('LINE') ?? '?');
      const source = String(block.getFieldValue('CODE') ?? '').trim();
      const translated = translateArduinoRawFunctionToPython(name, source, depth);
      if (translated) {
        return translated;
      }
      const preserved = source.split('\n').map(sourceLineText =>
        line(depth, `# Arduino-only: ${sourceLineText}`)
      ).join('');
      return line(depth, `# Arduino-only helper ${name} preserved from source line ${sourceLine}; no equivalent Python helper exists yet.`) + preserved;
    }
    case 'arduino_blynk_write':
      return line(depth, `# Arduino-only BLYNK_WRITE(${String(block.getFieldValue('PIN') ?? 'V1')}) callback: use the Blynk Python SDK or keep the Arduino target.`);
    case 'arduino_raw_global': {
      const name = String(block.getFieldValue('NAME') ?? 'CustomType').trim();
      const sourceLine = String(block.getFieldValue('LINE') ?? '?');
      const source = String(block.getFieldValue('CODE') ?? '').trim();
      const preserved = source.split('\n').map(sourceLineText =>
        line(depth, `# Arduino-only: ${sourceLineText}`)
      ).join('');
      return line(depth, `# Arduino-only global ${name} preserved from source line ${sourceLine}; no equivalent Python value exists yet.`) + preserved;
    }
    case 'arduino_return_statement':
      return line(depth, 'return');
    case 'arduino_return_value':
      return line(depth, `return ${valueCode(block.getInputTargetBlock('VALUE'))}`);
    case 'arduino_break_statement':
      return line(depth, 'break');
    case 'arduino_continue_statement':
      return line(depth, 'continue');
    case 'arduino_comment_title':
      return line(depth, `# ${String(block.getFieldValue('TEXT') ?? '').trim()}`);
    case 'arduino_comment_line':
      return line(depth, `# ${String(block.getFieldValue('TEXT') ?? '').trim()}`);
    case 'arduino_if_else':
      return emitPythonIfElseChain(block, depth);
    case 'arduino_lcd_print':
      return line(depth, pythonCall('lcd_print', q(String(block.getFieldValue('ADDRESS') ?? '0x27')), valueCode(block.getInputTargetBlock('TEXT')), n(block.getFieldValue('ROW')), n(block.getFieldValue('COL'))));
    case 'arduino_lcd_init': {
      const address = q(String(block.getFieldValue('ADDRESS') ?? '0x27'));
      const cols = n(block.getFieldValue('COLS'));
      const rows = n(block.getFieldValue('ROWS'));
      const state = String(block.getFieldValue('STATE') ?? 'ON');
      return (
        line(depth, pythonCall('lcd_init', address, cols, rows)) +
        line(depth, pythonCall('lcd_begin')) +
        line(depth, pythonCall(state === 'OFF' ? 'lcd_no_backlight' : 'lcd_backlight', address))
      );
    }
    case 'arduino_lcd_clear':
      return line(depth, pythonCall('lcd_clear', q(String(block.getFieldValue('ADDRESS') ?? '0x27'))));
    case 'arduino_lcd_backlight':
      return line(depth, pythonCall(String(block.getFieldValue('STATE') ?? 'ON') === 'OFF' ? 'lcd_no_backlight' : 'lcd_backlight', q(String(block.getFieldValue('ADDRESS') ?? '0x27'))));
    case 'arduino_oled_print':
      return line(depth, pythonCall('oled_print', valueCode(block.getInputTargetBlock('TEXT')), n(block.getFieldValue('X')), n(block.getFieldValue('Y')), n(block.getFieldValue('SIZE'))));
    case 'arduino_oled_clear':
      return line(depth, pythonCall('oled_clear'));
    case 'arduino_serial_print_label_value':
      return line(depth, pythonCall('print_label', q(String(block.getFieldValue('LABEL') ?? 'Value')), valueCode(block.getInputTargetBlock('VALUE'))));
    case 'arduino_delay_seconds':
      return line(depth, pythonCall('sleep_ms', `${Number(block.getFieldValue('SECONDS') ?? 1) * 1000}`));
    default:
      return line(depth, `# Review block: ${block.type}`);
  }
}

function sourceToSourcePythonHeader(program: string): string {
  const uses = (name: string) => new RegExp(`\\b${name}\\b`).test(program);
  const lines = [
    '# SuperBlocks Python for Robotics',
    '# Direct Python translation of the Arduino program for learning and review.',
    '# Upload uses Arduino Code; hardware calls need a matching robotics runtime.',
    ''
  ];

  if (uses('delay') || uses('delay_microseconds')) lines.splice(3, 0, 'import time', '');
  if (uses('HIGH')) lines.push('HIGH = 1');
  if (uses('LOW')) lines.push('LOW = 0');
  if (uses('INPUT')) lines.push('INPUT = 1');
  if (uses('OUTPUT')) lines.push('OUTPUT = 0');
  if (uses('INPUT_PULLUP')) lines.push('INPUT_PULLUP = 2');
  if (uses('FORWARD')) lines.push('FORWARD = 1');
  if (uses('BACKWARD')) lines.push('BACKWARD = 2');
  if (uses('RELEASE')) lines.push('RELEASE = 3');
  if (lines.at(-1) !== '') lines.push('');
  if (uses('constrain')) lines.push('def constrain(value, lower, upper):', '  return max(lower, min(upper, value))', '');
  if (uses('delay')) lines.push('def delay(milliseconds):', '  time.sleep(max(0, float(milliseconds)) / 1000)', '');
  if (uses('delay_microseconds')) lines.push('def delay_microseconds(microseconds):', '  time.sleep(max(0, float(microseconds)) / 1_000_000)', '');
  return lines.join('\n');
}

function wrapSourceToSourceProgram(program: string): string {
  const body = program.replace(
      '# SuperBlocks Python mode\n# Generated from Blocks with SuperBlocks helper functions.\n# This is real Python-style output using SuperBlocks helper names.\n\n',
      ''
    );
  return [
    sourceToSourcePythonHeader(body),
    body,
    '',
    'setup()',
    'while True:',
    '  loop()',
    ''
  ].join('\n');
}

export function workspaceToPython(
  workspace: Blockly.Workspace,
  _target: PythonRuntimeTarget = {}
): string {
  const topBlocks =
    workspace.getTopBlocks(false);
  const setup =
    topBlocks.find(
      block => block.type === 'arduino_setup'
    );

  const loop =
    topBlocks.find(
      block => block.type === 'arduino_loop'
    );
  const helperBlocks = topBlocks.filter(
    block =>
      block.type ===
        'arduino_function_definition_void' ||
      block.type ===
        'arduino_function_definition_value'
        || block.type === 'arduino_blynk_write'
  );

  activePythonServoPinByName = new Map<string, string>();
  activePythonServoNameByPin = new Map<string, string>();
  const allBlocks = topBlocks.flatMap(item => [item, ...item.getDescendants(false)]);
  for (const block of allBlocks) {
    if (block.type !== 'arduino_servo_attach_pin') {
      continue;
    }

    const name = String(block.getFieldValue('NAME') ?? '').trim();
    if (name) {
      const pin = n(block.getFieldValue('PIN'));
      activePythonServoPinByName.set(name, pin);
      activePythonServoNameByPin.set(pin, name);
    }
  }

  const motorDeclarations = allBlocks
    .filter(block => block.type === 'arduino_afmotor_declare')
    .map(block => `${String(block.getFieldValue('NAME') ?? 'motor').trim() || 'motor'} = AF_DCMotor(${String(block.getFieldValue('PORT') ?? '1')})`);
  const servoDeclarations = Array.from(activePythonServoPinByName.entries())
    .map(([name, pin]) => `${name} = Servo(${pin})`);
  const robotConfigBlock = allBlocks.find(block => block.type === 'arduino_robot_car_config');
  if (robotConfigBlock && motorDeclarations.length === 0) {
    motorDeclarations.push(
      'motor1 = AF_DCMotor(1)',
      'motor2 = AF_DCMotor(2)',
      'motor3 = AF_DCMotor(3)',
      'motor4 = AF_DCMotor(4)'
    );
  }
  const helperNames = new Set(helperBlocks.map(block => String(block.getFieldValue('NAME') ?? '').trim()));
  const generatedRobotDistance = robotConfigBlock && !helperNames.has('getDistance')
    ? [
      'def getDistance():',
      `  digital_write(${n(robotConfigBlock.getFieldValue('TRIG_PIN'))}, LOW)`,
      '  delay_microseconds(2)',
      `  digital_write(${n(robotConfigBlock.getFieldValue('TRIG_PIN'))}, HIGH)`,
      '  delay_microseconds(10)',
      `  digital_write(${n(robotConfigBlock.getFieldValue('TRIG_PIN'))}, LOW)`,
      `  duration = pulse_in(${n(robotConfigBlock.getFieldValue('ECHO_PIN'))}, HIGH, 30000)`,
      '  if duration == 0:',
      '    return -1',
      '  return int(duration * 0.034 / 2)'
    ].join('\n')
    : '';

  const setupStatements =
    setup?.getInputTargetBlock('DO') ?? null;
  const loopStatements =
    loop?.getInputTargetBlock('DO') ?? null;

  const setupAssigned =
    collectAssignedVariables(setupStatements);
  const loopAssigned =
    collectAssignedVariables(loopStatements);
  const setupInitialisers =
    collectSetupInitialisers(setupStatements);
  const loopInitialisers =
    collectSetupInitialisers(loopStatements);
  const initialisers = new Map<string, string>(
    setupInitialisers
  );
  for (const [name, value] of loopInitialisers) {
    if (!initialisers.has(name)) {
      initialisers.set(name, value);
    }
  }
  const defineAliases = new Map<string, string>();
  collectDefineAliases(
    setupStatements,
    defineAliases
  );
  collectDefineAliases(
    loopStatements,
    defineAliases
  );
  for (const helperBlock of helperBlocks) {
    collectDefineAliases(
      helperBlock,
      defineAliases
    );
  }
  const allAssigned = new Set<string>([
    ...setupAssigned,
    ...loopAssigned
  ]);

  const topLevelConstants =
    resetPythonAliasMap(
      defineAliases,
      allAssigned
    );

  for (const [name, value] of initialisers.entries()) {
    if (!/pin$/i.test(name)) continue;
    const normalized = value.replace(/^['"]|['"]$/g, '');
    if (!normalized) continue;
    activePythonAliasByValue.set(normalized, name);
    if (/^A\d+$/i.test(normalized)) {
      activePythonAliasByValue.set(normalized.slice(1), name);
    }
  }

  const topLevelInitialisers =
    Array.from(allAssigned)
      .sort((a, b) => a.localeCompare(b))
      .map(
        name =>
          `${name} = ${
            initialisers.get(name) ?? '0'
          }`
      )
      .join('\n');

  const setupGlobals =
    allAssigned.size > 0
      ? `  global ${Array.from(allAssigned).sort((a, b) => a.localeCompare(b)).join(', ')}\n`
      : '';

  const loopGlobals =
    loopAssigned.size > 0
      ? `  global ${Array.from(loopAssigned).sort((a, b) => a.localeCompare(b)).join(', ')}\n`
      : '';
  const helperCode = helperBlocks
    .map(block => blockCode(block, 0))
    .filter(Boolean)
    .join('\n');
  const globalLibraryObjects =
    globalLibraryObjectDeclarations(setupStatements);

  const program = (
    '# SuperBlocks Python mode\n' +
    '# Generated from Blocks with SuperBlocks helper functions.\n' +
    '# This is real Python-style output using SuperBlocks helper names.\n\n' +
    `${topLevelConstants}${topLevelConstants ? '\n\n' : ''}` +
    `${motorDeclarations.join('\n')}${motorDeclarations.length ? '\n' : ''}` +
    `${servoDeclarations.join('\n')}${servoDeclarations.length ? '\n\n' : ''}` +
    `${globalLibraryObjects}${globalLibraryObjects ? '\n' : ''}` +
    `${topLevelInitialisers}${topLevelInitialisers ? '\n\n' : ''}` +
    `${generatedRobotDistance}${generatedRobotDistance ? '\n\n' : ''}` +
    `${helperCode}${helperCode ? '\n' : ''}` +
    'def setup():\n' +
    (setupGlobals + statementCode(setupStatements, 1, isGlobalLibraryObjectDeclaration) || '  pass\n') +
    '\n' +
    'def loop():\n' +
    (loopGlobals + statementCode(loopStatements) || '  pass\n')
  );

  return wrapSourceToSourceProgram(program);
}

function splitArgs(value: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: string | null = null;

  for (const char of value) {
    if (quote) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }

    if (char === ',') {
      args.push(current.trim());
      current = '';
      continue;
    }

    current += char;
  }

  if (current.trim()) args.push(current.trim());
  return args;
}

function stripQuotes(value: string): string {
  return value.trim().replace(/^["']|["']$/g, '');
}

function isFunctionLikeExpression(
  value: string
): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*\([^)]*\)$/.test(
    value.trim()
  );
}

function isDegeneratePlaceholderCondition(
  value: string
): boolean {
  const normalised = stripOuterParens(
    value.trim()
  ).replace(/\s+/g, '');

  return [
    'False',
    'True',
    'notFalse',
    'notTrue'
  ].includes(normalised);
}

function newBlock(
  workspace: Blockly.WorkspaceSvg,
  type: string
): Blockly.BlockSvg {
  return initialise(workspace.newBlock(type));
}

function numberBlock(
  workspace: Blockly.WorkspaceSvg,
  value: string
): Blockly.BlockSvg {
  const block = newBlock(workspace, 'math_number');
  block.setFieldValue(value, 'NUM');
  return block;
}

function textBlock(
  workspace: Blockly.WorkspaceSvg,
  value: string
): Blockly.BlockSvg {
  const block = newBlock(workspace, 'arduino_text');
  block.setFieldValue(stripQuotes(value), 'TEXT');
  return block;
}

function rawExpressionBlock(
  workspace: Blockly.WorkspaceSvg,
  value: string
): Blockly.BlockSvg {
  const block = newBlock(workspace, 'arduino_raw_expression');
  block.setFieldValue(value.trim(), 'CODE');
  return block;
}

function rawStatementBlock(
  workspace: Blockly.WorkspaceSvg,
  value: string
): Blockly.BlockSvg {
  const block = newBlock(workspace, 'arduino_raw_statement');
  block.setFieldValue(value.trim(), 'CODE');
  return block;
}

function valueBlockFromExpression(
  workspace: Blockly.WorkspaceSvg,
  value: string
): Blockly.BlockSvg {
  const trimmed = stripOuterParens(value.trim());

  if (trimmed === 'HIGH' || trimmed === 'LOW') {
    const block = newBlock(workspace, 'arduino_state_constant');
    block.setFieldValue(trimmed, 'STATE');
    return block;
  }

  const ternary = splitTopLevelPythonTernary(trimmed);
  if (ternary) {
    const block = newBlock(workspace, 'arduino_ternary_value');
    block.getInput('CONDITION')?.connection?.connect(valueBlockFromExpression(workspace, ternary.condition).outputConnection!);
    block.getInput('WHEN_TRUE')?.connection?.connect(valueBlockFromExpression(workspace, ternary.whenTrue).outputConnection!);
    block.getInput('WHEN_FALSE')?.connection?.connect(valueBlockFromExpression(workspace, ternary.whenFalse).outputConnection!);
    return block;
  }

  const orMatch = findTopLevelOperator(trimmed, [' or ']);
  if (orMatch) {
    const block = newBlock(workspace, 'logic_operation');
    block.setFieldValue('OR', 'OP');
    block.getInput('A')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(0, orMatch.index)).outputConnection!);
    block.getInput('B')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(orMatch.index + orMatch.operator.length)).outputConnection!);
    return block;
  }

  const andMatch = findTopLevelOperator(trimmed, [' and ']);
  if (andMatch) {
    const block = newBlock(workspace, 'logic_operation');
    block.setFieldValue('AND', 'OP');
    block.getInput('A')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(0, andMatch.index)).outputConnection!);
    block.getInput('B')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(andMatch.index + andMatch.operator.length)).outputConnection!);
    return block;
  }

  if (trimmed.startsWith('not ')) {
    const block = newBlock(workspace, 'logic_negate');
    block.getInput('BOOL')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(4)).outputConnection!);
    return block;
  }

  const compare = trimmed.match(/^(.+?)\s*(==|!=|<=|>=|<|>)\s*(.+)$/);
  if (compare) {
    const map: Record<string, string> = {
      '==': 'EQ',
      '!=': 'NEQ',
      '<': 'LT',
      '<=': 'LTE',
      '>': 'GT',
      '>=': 'GTE'
    };
    const block = newBlock(workspace, 'logic_compare');
    block.setFieldValue(map[compare[2]] ?? 'EQ', 'OP');
    block.getInput('A')?.connection?.connect(valueBlockFromExpression(workspace, compare[1]).outputConnection!);
    block.getInput('B')?.connection?.connect(valueBlockFromExpression(workspace, compare[3]).outputConnection!);
    return block;
  }

  for (const [operator, opCode] of [
    [' + ', 'ADD'],
    [' - ', 'MINUS'],
    [' * ', 'MULTIPLY'],
    [' / ', 'DIVIDE'],
    [' ** ', 'POWER']
  ] as const) {
    const match = findTopLevelOperator(trimmed, [operator]);
    if (!match) continue;
    const block = newBlock(workspace, 'math_arithmetic');
    block.setFieldValue(opCode, 'OP');
    block.getInput('A')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(0, match.index)).outputConnection!);
    block.getInput('B')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(match.index + match.operator.length)).outputConnection!);
    return block;
  }

  const moduloMatch = findTopLevelOperator(trimmed, [' % ']);
  if (moduloMatch) {
    const block = newBlock(workspace, 'math_modulo');
    block.getInput('DIVIDEND')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(0, moduloMatch.index)).outputConnection!);
    block.getInput('DIVISOR')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(moduloMatch.index + moduloMatch.operator.length)).outputConnection!);
    return block;
  }

  if (/^(?:local_ip|wifi_local_ip)\(\)$/.test(trimmed)) {
    return newBlock(workspace, 'arduino_wifi_local_ip');
  }

  if (/^serial_available\(\)$/.test(trimmed)) {
    return newBlock(workspace, 'arduino_serial_available');
  }

  if (/^(?:read_from_serial|serial_read_string)\(\)$/.test(trimmed)) {
    return newBlock(workspace, 'arduino_serial_read_string');
  }

  if (/^serial_parse_int\(\)$/.test(trimmed)) {
    return newBlock(workspace, 'arduino_serial_parse_int');
  }

  const helperValueCall = trimmed.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\((.*)\)$/
  );
  if (
    helperValueCall &&
    ![
      'millis',
      'micros',
      'serial_available',
      'serial_parse_int',
      'serial_read_line',
      'read_from_serial',
      'serial_read_string',
      'wifi_connected',
      'is_wifi_connected',
      'local_ip',
      'wifi_local_ip',
      'wifi_signal_strength',
      'wifi_rssi'
    ].includes(helperValueCall[1])
  ) {
    const block = newBlock(
      workspace,
      'arduino_function_call_value'
    );
    block.setFieldValue(
      helperValueCall[1],
      'NAME'
    );
    block.setFieldValue(
      helperValueCall[2].trim(),
      'ARGS'
    );
    return block;
  }

  if (/^millis\(\)$/.test(trimmed)) {
    return newBlock(workspace, 'arduino_millis');
  }

  if (/^(?:wifi_signal_strength|wifi_rssi)\(\)$/.test(trimmed)) {
    return newBlock(workspace, 'arduino_wifi_rssi');
  }

  const touch = trimmed.match(/^touch_read\(([^)]+)\)$/);
  if (touch) {
    const block = newBlock(workspace, 'arduino_touch_read');
    block.setFieldValue(touch[1].trim(), 'PIN');
    return block;
  }

  const analog = trimmed.match(/^(?:analog_read|read_analog)\(([^)]+)\)$/);
  if (analog) {
    const block = newBlock(workspace, 'arduino_analog_read');
    block.setFieldValue(stripQuotes(analog[1].trim()), 'PIN');
    return block;
  }

  const digital = trimmed.match(/^(?:digital_read|read_digital)\(([^)]+)\)$/);
  if (digital) {
    const block = newBlock(workspace, 'arduino_digital_read');
    block.setFieldValue(stripQuotes(digital[1].trim()), 'PIN');
    return block;
  }

  const httpGet = trimmed.match(/^http_get\((.*)\)$/);
  if (httpGet) {
    const block = newBlock(workspace, 'arduino_http_get');
    block.setFieldValue(stripQuotes(httpGet[1]), 'URL');
    return block;
  }

  const aiAsk = trimmed.match(/^(?:ai_ask|ask_ai)\((.*)\)$/);
  if (aiAsk) {
    const args = splitArgs(aiAsk[1]);
    const block = newBlock(workspace, 'arduino_ai_ask');
    block.setFieldValue(stripQuotes(args[0] ?? ''), 'URL');
    block.getInput('PROMPT')?.connection?.connect(textBlock(workspace, args[1] ?? '').outputConnection!);
    return block;
  }

  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return numberBlock(workspace, trimmed);
  }

  if (/^".*"$|^'.*'$/.test(trimmed)) {
    const unwrapped = stripQuotes(trimmed);

    if (isFunctionLikeExpression(unwrapped)) {
      return rawExpressionBlock(workspace, unwrapped);
    }

    return textBlock(workspace, trimmed);
  }

  if (isFunctionLikeExpression(trimmed)) {
    return rawExpressionBlock(workspace, trimmed);
  }

  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)) {
    const variable = workspace.getVariableMap().getVariable(trimmed, '') ?? workspace.createVariable(trimmed, '');
    const block = newBlock(workspace, 'variables_get');
    block.getField('VAR')?.setValue(variable.getId());
    return block;
  }

  return rawExpressionBlock(workspace, trimmed);
}

function blockFromLine(
  workspace: Blockly.WorkspaceSvg,
  lineValue: string
): Blockly.BlockSvg | null {
  const line = lineValue.trim();
  const call = line.match(/^([a-zA-Z_][a-zA-Z0-9_.]*)\((.*)\)$/);

  if (!call) {
    return null;
  }

  const [, name, rawArgs] = call;
  const args = splitArgs(rawArgs);

  if ((name === 'pin_mode' || name === 'set_pin_mode') && args.length >= 2) {
    const block = newBlock(workspace, 'arduino_pin_mode');
    block.setFieldValue(args[0], 'PIN');
    block.setFieldValue(stripQuotes(args[1]), 'MODE');
    return block;
  }

  if ((name === 'digital_write' || name === 'write_digital') && args.length >= 2) {
    const pin = stripQuotes(args[0]);
    const state = stripQuotes(args[1]);
    if (pin === 'LED_BUILTIN') {
      const block = newBlock(workspace, 'arduino_led_builtin');
      block.setFieldValue(
        isHighLikeState(state) ? 'HIGH' : 'LOW',
        'STATE'
      );
      return block;
    }

    const block = newBlock(workspace, 'arduino_digital_write');
    block.setFieldValue(pin, 'PIN');
    block.setFieldValue(state, 'STATE');
    return block;
  }

  if ((name === 'delay' || name === 'sleep_ms') && args[0]) {
    const block = newBlock(workspace, 'arduino_delay');
    block.setFieldValue(args[0], 'MS');
    return block;
  }

  if ((name === 'sleep' || name === 'time.sleep') && args[0]) {
    const block = newBlock(workspace, 'arduino_delay');
    block.setFieldValue(`(${args[0]}) * 1000`, 'MS');
    return block;
  }

  if ((name === 'serial_begin' || name === 'start_serial') && args[0]) {
    const block = newBlock(workspace, 'arduino_serial_begin');
    block.setFieldValue(args[0], 'BAUD');
    return block;
  }

  if ((name === 'lcd_backlight' || name === 'lcd_no_backlight') && args[0]) {
    const block = newBlock(workspace, 'arduino_lcd_backlight');
    block.setFieldValue(stripQuotes(args[0]), 'ADDRESS');
    block.setFieldValue(
      name === 'lcd_no_backlight' ? 'OFF' : 'ON',
      'STATE'
    );
    return block;
  }

  if ((name === 'print' || name === 'serial_println') && args[0]) {
    const block = newBlock(workspace, 'arduino_serial_print_value');
    block.getInput('VALUE')?.connection?.connect(valueBlockFromExpression(workspace, args[0]).outputConnection!);
    return block;
  }

  if (name === 'print_label' && args.length >= 2) {
    const block = newBlock(workspace, 'arduino_serial_print_label_value');
    block.setFieldValue(stripQuotes(args[0]), 'LABEL');
    block.getInput('VALUE')?.connection?.connect(valueBlockFromExpression(workspace, args[1]).outputConnection!);
    return block;
  }

  if ((name === 'wifi_connect' || name === 'connect_wifi') && args.length >= 2) {
    const block = newBlock(workspace, 'arduino_wifi_connect');
    block.setFieldValue(stripQuotes(args[0]), 'SSID');
    block.setFieldValue(stripQuotes(args[1]), 'PASSWORD');
    return block;
  }

  if ((name === 'iot_send_value' || name === 'send_value') && args.length >= 3) {
    const block = newBlock(workspace, 'arduino_iot_send_value');
    block.setFieldValue(stripQuotes(args[1]), 'NAME');
    block.setFieldValue(stripQuotes(args[2]), 'URL');
    block.getInput('VALUE')?.connection?.connect(valueBlockFromExpression(workspace, args[0]).outputConnection!);
    return block;
  }

  if ((name === 'tone' || name === 'play_tone') && args.length >= 2) {
    const block = newBlock(workspace, 'arduino_buzzer_tone');
    block.setFieldValue(args[0], 'PIN');
    block.setFieldValue(args[2] ?? '200', 'DURATION');
    block.getInput('FREQUENCY')?.connection?.connect(valueBlockFromExpression(workspace, args[1]).outputConnection!);
    return block;
  }

  if ((name === 'no_tone' || name === 'stop_tone') && args[0]) {
    const block = newBlock(workspace, 'arduino_buzzer_stop');
    block.setFieldValue(args[0], 'PIN');
    return block;
  }

  if ((name === 'servo_write' || name === 'set_servo_angle') && args.length >= 2) {
    const block = newBlock(workspace, 'arduino_servo_write_pin');
    block.setFieldValue(args[0], 'PIN');
    block.getInput('ANGLE')?.connection?.connect(valueBlockFromExpression(workspace, args[1]).outputConnection!);
    return block;
  }

  if (name === 'set_rgb_led' && args.length >= 6) {
    const block = newBlock(workspace, 'arduino_rgb_led');
    block.setFieldValue(args[0], 'RED_PIN');
    block.setFieldValue(args[1], 'GREEN_PIN');
    block.setFieldValue(args[2], 'BLUE_PIN');
    block.getInput('RED')?.connection?.connect(valueBlockFromExpression(workspace, args[3]).outputConnection!);
    block.getInput('GREEN')?.connection?.connect(valueBlockFromExpression(workspace, args[4]).outputConnection!);
    block.getInput('BLUE')?.connection?.connect(valueBlockFromExpression(workspace, args[5]).outputConnection!);
    return block;
  }

  if (name === 'deep_sleep_ms' && args[0]) {
    const block = newBlock(workspace, 'arduino_deep_sleep');
    block.setFieldValue(args[0], 'MS');
    return block;
  }

  if (name === 'lcd_clear' && args[0]) {
    const block = newBlock(workspace, 'arduino_lcd_clear');
    block.setFieldValue(stripQuotes(args[0]), 'ADDRESS');
    return block;
  }

  if (name === 'oled_clear') {
    return newBlock(workspace, 'arduino_oled_clear');
  }

  if ((name === 'start_camera') && args.length === 0) {
    return newBlock(workspace, 'arduino_esp32cam_begin');
  }

  if ((name === 'start_camera_stream') && args.length === 0) {
    return newBlock(workspace, 'arduino_esp32cam_stream_server');
  }

  if ((name === 'send_camera_frame') && args.length >= 1) {
    const block = newBlock(workspace, 'arduino_esp32cam_capture_post');
    block.setFieldValue(stripQuotes(args[0]), 'URL');
    block.getInput('PROMPT')?.connection?.connect(valueBlockFromExpression(workspace, args[1] ?? '""').outputConnection!);
    return block;
  }

  if (
    ![
      'pin_mode',
      'set_pin_mode',
      'digital_write',
      'write_digital',
      'delay',
      'sleep_ms',
      'sleep',
      'time.sleep',
      'serial_begin',
      'start_serial',
      'lcd_backlight',
      'lcd_no_backlight',
      'print',
      'serial_println',
      'print_label',
      'wifi_connect',
      'connect_wifi',
      'iot_send_value',
      'send_value',
      'tone',
      'play_tone',
      'no_tone',
      'stop_tone',
      'servo_write',
      'set_servo_angle',
      'set_rgb_led',
      'deep_sleep_ms',
      'lcd_clear',
      'oled_clear',
      'start_camera',
      'start_camera_stream',
      'send_camera_frame'
    ].includes(name) &&
    true
  ) {
    const block = newBlock(
      workspace,
      'arduino_function_call_statement'
    );
    block.setFieldValue(name, 'NAME');
    block.setFieldValue(rawArgs.trim(), 'ARGS');
    return block;
  }

  return null;
}

function collapseMultilineCalls(
  lines: string[]
): string[] {
  const collapsed: string[] = [];
  let buffer = '';
  let depth = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (!buffer) {
      buffer = rawLine;
    } else {
      buffer += ` ${trimmed}`;
    }

    const opens = (rawLine.match(/\(/g) ?? []).length;
    const closes = (rawLine.match(/\)/g) ?? []).length;
    depth += opens - closes;

    if (depth <= 0) {
      collapsed.push(buffer);
      buffer = '';
      depth = 0;
    }
  }

  if (buffer.trim()) {
    collapsed.push(buffer);
  }

  return collapsed;
}

function parseIndent(
  rawLine: string,
  baseSpaces = 0
): ParsedLine {
  const match = rawLine.match(/^(\s*)/);
  const spaces =
    match?.[1]
      ?.replace(/\t/g, '  ')
      .length ?? 0;

  return {
    indent: Math.max(0, Math.floor((spaces - baseSpaces) / 2)),
    text: rawLine.trim()
  };
}

function parseBodyLines(rawLines: string[]): ParsedLine[] {
  const baseSpaces = rawLines
    .filter(line => line.trim())
    .map(line => line.match(/^(\s*)/)?.[1]?.replace(/\t/g, '  ').length ?? 0)
    .sort((a, b) => a - b)[0] ?? 0;
  const indentUnit = rawLines
    .filter(line => line.trim())
    .map(line => line.match(/^(\s*)/)?.[1]?.replace(/\t/g, '  ').length ?? 0)
    .map(spaces => spaces - baseSpaces)
    .filter(spaces => spaces > 0)
    .sort((a, b) => a - b)[0] ?? 2;
  return rawLines.map(line => {
    const parsed = parseIndent(line, baseSpaces);
    const spaces = line.match(/^(\s*)/)?.[1]?.replace(/\t/g, '  ').length ?? 0;
    return { ...parsed, indent: Math.max(0, Math.floor((spaces - baseSpaces) / indentUnit)) };
  });
}

function isRecognizedPythonImport(line: string): boolean {
  return /^(?:import\s+(?:time|machine|board|sys|math|random)|from\s+(?:time|machine|board|sys|math|random)\s+import\s+)/.test(line.trim());
}

function conditionBlockFromExpression(
  workspace: Blockly.WorkspaceSvg,
  expression: string
): Blockly.BlockSvg {
  const trimmed = expression.trim();

  const orMatch = findTopLevelOperator(trimmed, [' or ']);
  if (orMatch) {
    const block = newBlock(workspace, 'logic_operation');
    block.setFieldValue('OR', 'OP');
    block.getInput('A')?.connection?.connect(conditionBlockFromExpression(workspace, trimmed.slice(0, orMatch.index)).outputConnection!);
    block.getInput('B')?.connection?.connect(conditionBlockFromExpression(workspace, trimmed.slice(orMatch.index + orMatch.operator.length)).outputConnection!);
    return block;
  }

  const andMatch = findTopLevelOperator(trimmed, [' and ']);
  if (andMatch) {
    const block = newBlock(workspace, 'logic_operation');
    block.setFieldValue('AND', 'OP');
    block.getInput('A')?.connection?.connect(conditionBlockFromExpression(workspace, trimmed.slice(0, andMatch.index)).outputConnection!);
    block.getInput('B')?.connection?.connect(conditionBlockFromExpression(workspace, trimmed.slice(andMatch.index + andMatch.operator.length)).outputConnection!);
    return block;
  }

  if (trimmed.startsWith('not ')) {
    const block = newBlock(workspace, 'logic_negate');
    block.getInput('BOOL')?.connection?.connect(conditionBlockFromExpression(workspace, trimmed.slice(4)).outputConnection!);
    return block;
  }

  if (/^(?:wifi_connected|is_wifi_connected)\(\)$/.test(trimmed)) {
    return newBlock(workspace, 'arduino_wifi_connected');
  }

  const digitalState = trimmed.match(
    /^(?:digital_read|read_digital)\(([^)]+)\)\s*==\s*(?:"|')?(HIGH|LOW)(?:"|')?$/
  );
  if (digitalState) {
    const block = newBlock(workspace, 'arduino_pin_state');
    block.setFieldValue(digitalState[1].trim(), 'PIN');
    block.setFieldValue(digitalState[2], 'STATE');
    return block;
  }

  const analogThreshold = trimmed.match(
    /^(?:analog_read|read_analog)\(([^)]+)\)\s*>\s*(.+)$/
  );
  if (analogThreshold) {
    const block = newBlock(workspace, 'arduino_analog_threshold');
    block.setFieldValue(stripQuotes(analogThreshold[1].trim()), 'PIN');
    block
      .getInput('VALUE')
      ?.connection?.connect(
        valueBlockFromExpression(
          workspace,
          analogThreshold[2]
        ).outputConnection!
      );
    return block;
  }

    const compare = trimmed.match(
      /^(.+?)\s*(==|!=|<=|>=|<|>)\s*(.+)$/
    );
  if (compare) {
    const map: Record<string, string> = {
      '==': 'EQ',
      '!=': 'NEQ',
      '<': 'LT',
      '<=': 'LTE',
      '>': 'GT',
      '>=': 'GTE'
    };

    const block = newBlock(workspace, 'logic_compare');
    block.setFieldValue(map[compare[2]] ?? 'EQ', 'OP');
    block
      .getInput('A')
      ?.connection?.connect(
        valueBlockFromExpression(
          workspace,
          compare[1]
        ).outputConnection!
      );
    block
      .getInput('B')
      ?.connection?.connect(
        valueBlockFromExpression(
          workspace,
          compare[3]
        ).outputConnection!
      );
    return block;
  }

  return rawExpressionBlock(workspace, trimmed);
}

function parseStatementList(
  workspace: Blockly.WorkspaceSvg,
  lines: ParsedLine[],
  startIndex: number,
  currentIndent: number,
  diagnostics: string[]
): {
  blocks: Blockly.BlockSvg[];
  index: number;
} {
  const blocks: Blockly.BlockSvg[] = [];
  let index = startIndex;

  while (index < lines.length) {
    const current = lines[index];

    if (!current.text) {
      index += 1;
      continue;
    }

    if (
      current.text === 'pass' ||
      current.text.startsWith('global ')
    ) {
      index += 1;
      continue;
    }

    if (current.text === 'end' || current.text === 'else:') {
      break;
    }

    if (current.indent < currentIndent) {
      break;
    }

    if (current.indent > currentIndent) {
      diagnostics.push(`Unexpected indentation near: ${current.text}`);
      index += 1;
      continue;
    }

    const ifMatch = current.text.match(/^if\s+(.+):$/);
    if (ifMatch) {
      const conditionText = ifMatch[1].trim();
      const block = newBlock(workspace, 'arduino_if_else');
      block
        .getInput('CONDITION')
        ?.connection?.connect(
          conditionBlockFromExpression(workspace, conditionText).outputConnection!
        );

      const thenBranch = parseStatementList(
        workspace,
        lines,
        index + 1,
        currentIndent + 1,
        diagnostics
      );
      connectStatements(block, 'DO', thenBranch.blocks);
      index = thenBranch.index;

      let elseTarget = block;
      while (
        index < lines.length &&
        lines[index].indent === currentIndent &&
        /^elif\s+(.+):$/.test(lines[index].text)
      ) {
        const elifMatch = lines[index].text.match(/^elif\s+(.+):$/);
        const elseIfBlock = newBlock(workspace, 'arduino_if_else');
        elseIfBlock
          .getInput('CONDITION')
          ?.connection?.connect(
            conditionBlockFromExpression(
              workspace,
              elifMatch?.[1]?.trim() ?? 'False'
            ).outputConnection!
          );

        const elifBranch = parseStatementList(
          workspace,
          lines,
          index + 1,
          currentIndent + 1,
          diagnostics
        );
        connectStatements(elseIfBlock, 'DO', elifBranch.blocks);
        elseTarget
          .getInput('ELSE')
          ?.connection?.connect(
            elseIfBlock.previousConnection!
          );
        elseTarget = elseIfBlock;
        index = elifBranch.index;
      }

      if (
        index < lines.length &&
        lines[index].indent === currentIndent &&
        lines[index].text === 'else:'
      ) {
        const elseBranch = parseStatementList(
          workspace,
          lines,
          index + 1,
          currentIndent + 1,
          diagnostics
        );
        connectStatements(elseTarget, 'ELSE', elseBranch.blocks);
        index = elseBranch.index;
      }

      const hasElse =
        !!block.getInputTargetBlock('ELSE');

      if (
        !block.getInputTargetBlock('DO') &&
        !hasElse &&
        isDegeneratePlaceholderCondition(conditionText)
      ) {
        diagnostics.push(
          `Dropped placeholder Python conditional: if ${conditionText}:`
        );
        continue;
      }

      if (
        index < lines.length &&
        lines[index].indent === currentIndent &&
        lines[index].text === 'end'
      ) {
        index += 1;
      }

      blocks.push(block);
      continue;
    }

    const whileMatch = current.text.match(/^while\s+(.+):$/);
    if (whileMatch) {
      const block = newBlock(workspace, 'controls_whileUntil');
      block.setFieldValue('WHILE', 'MODE');
      block.getInput('BOOL')?.connection?.connect(
        conditionBlockFromExpression(workspace, whileMatch[1]).outputConnection!
      );
      const branch = parseStatementList(
        workspace,
        lines,
        index + 1,
        currentIndent + 1,
        diagnostics
      );
      connectStatements(block, 'DO', branch.blocks);
      blocks.push(block);
      index = branch.index;
      continue;
    }

    const returnMatch = current.text.match(/^return(?:\s+(.+))?$/);
    if (returnMatch) {
      if (returnMatch[1]) {
        const block = newBlock(workspace, 'arduino_return_value');
        block.getInput('VALUE')?.connection?.connect(
          valueBlockFromExpression(workspace, returnMatch[1]).outputConnection!
        );
        blocks.push(block);
      } else {
        blocks.push(newBlock(workspace, 'arduino_return_statement'));
      }
      index += 1;
      continue;
    }

    const plusEqualsMatch = current.text.match(
      /^([A-Za-z_][A-Za-z0-9_]*)\s*\+=\s*(.+)$/
    );
    if (plusEqualsMatch) {
      const variable =
        workspace.getVariableMap().getVariable(
          plusEqualsMatch[1],
          ''
        ) ??
        workspace.createVariable(
          plusEqualsMatch[1],
          ''
        );

      if (/^-?\d+(\.\d+)?$/.test(plusEqualsMatch[2].trim())) {
        const block = newBlock(workspace, 'math_change');
        block.getField('VAR')?.setValue(variable.getId());
        block.getInput('DELTA')?.connection?.connect(valueBlockFromExpression(workspace, plusEqualsMatch[2]).outputConnection!);
        blocks.push(block);
      } else {
        const block = newBlock(workspace, 'variables_set');
        block.getField('VAR')?.setValue(variable.getId());
        block.getInput('VALUE')?.connection?.connect(valueBlockFromExpression(workspace, `${plusEqualsMatch[1]} + (${plusEqualsMatch[2]})`).outputConnection!);
        blocks.push(block);
      }
      index += 1;
      continue;
    }

    const forMatch = current.text.match(/^for\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\s+range\((.+)\):$/);
    if (forMatch) {
      const args = splitArgs(forMatch[2]);
      const block = newBlock(workspace, 'controls_for');
      const variable =
        workspace.getVariableMap().getVariable(forMatch[1], '') ??
        workspace.createVariable(forMatch[1], '');
      block.getField('VAR')?.setValue(variable.getId());
      const startValue = args.length === 1 ? '0' : args[0] ?? '0';
      const stopValue = (args.length === 1 ? args[0] : args[1]) ?? '0';
      const stepValue = args.length >= 3 ? args[2]?.trim() ?? '1' : '1';
      block.getInput('FROM')?.connection?.connect(valueBlockFromExpression(workspace, startValue).outputConnection!);

      let toValue = stopValue.trim();
      const numericEnd = Number(toValue);
      const numericStep = Number(stepValue);
      if (!Number.isNaN(numericStep) && numericStep !== 0) {
        const adjustment = numericStep < 0 ? 1 : -1;
        toValue = Number.isNaN(numericEnd)
          ? `(${toValue}) ${adjustment < 0 ? '-' : '+'} 1`
          : String(numericEnd + adjustment);
      }

      block.getInput('TO')?.connection?.connect(valueBlockFromExpression(workspace, toValue).outputConnection!);
      block.getInput('BY')?.connection?.connect(valueBlockFromExpression(workspace, stepValue).outputConnection!);
      const branch = parseStatementList(
        workspace,
        lines,
        index + 1,
        currentIndent + 1,
        diagnostics
      );
      connectStatements(block, 'DO', branch.blocks);
      index = branch.index;
      if (
        index < lines.length &&
        lines[index].indent === currentIndent &&
        lines[index].text === 'end'
      ) {
        index += 1;
      }
      blocks.push(block);
      continue;
    }

    const repeatMatch = current.text.match(/^for\s+_\s+in\s+range\((.+)\):$/);
    if (repeatMatch) {
      const block = newBlock(workspace, 'arduino_repeat');
      block.setFieldValue(repeatMatch[1].trim(), 'COUNT');
      const branch = parseStatementList(
        workspace,
        lines,
        index + 1,
        currentIndent + 1,
        diagnostics
      );
      connectStatements(block, 'DO', branch.blocks);
      index = branch.index;
      if (
        index < lines.length &&
        lines[index].indent === currentIndent &&
        lines[index].text === 'end'
      ) {
        index += 1;
      }
      blocks.push(block);
      continue;
    }

    const assignmentMatch = current.text.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
    if (assignmentMatch) {
      const variable =
        workspace.getVariableMap().getVariable(assignmentMatch[1], '') ??
        workspace.createVariable(assignmentMatch[1], '');
      const block = newBlock(workspace, 'variables_set');
      block.getField('VAR')?.setValue(variable.getId());
      block.getInput('VALUE')?.connection?.connect(valueBlockFromExpression(workspace, assignmentMatch[2]).outputConnection!);
      blocks.push(block);
      index += 1;
      continue;
    }

    const simple = blockFromLine(workspace, current.text);
    if (simple) {
      blocks.push(simple);
    } else {
      diagnostics.push(`Could not fully map line, kept as raw code: ${current.text}`);
      blocks.push(rawStatementBlock(workspace, current.text));
    }

    index += 1;
  }

  return { blocks, index };
}

function connectStatements(
  parent: Blockly.BlockSvg,
  inputName: string,
  blocks: Blockly.BlockSvg[]
): void {
  const first = blocks[0];
  if (!first) return;

  parent.getInput(inputName)?.connection?.connect(first.previousConnection!);

  for (let index = 0; index < blocks.length - 1; index += 1) {
    blocks[index].nextConnection?.connect(blocks[index + 1].previousConnection!);
  }
}

export function loadPythonIntoWorkspace(
  workspace: Blockly.WorkspaceSvg,
  source: string
): string[] {
  const diagnostics: string[] = [];
  const allLines = collapseMultilineCalls(
    source.replace(/\r\n/g, '\n').split('\n')
  );
  let setupStart = -1;
  let loopStart = -1;

  for (let index = 0; index < allLines.length; index += 1) {
    const trimmed = allLines[index].trim();
    if (/^(?:def\s+)?setup\s*\(\s*\)\s*:$/i.test(trimmed)) {
      setupStart = index;
    }
    if (/^(?:def\s+)?loop\s*\(\s*\)\s*:$/i.test(trimmed)) {
      loopStart = index;
    } else if (loopStart < 0 && !/^\s/.test(allLines[index]) && /^while\s+True\s*:$/i.test(trimmed)) {
      loopStart = index;
    }
  }

  const setupLines = (
    setupStart >= 0
      ? allLines.slice(
          setupStart + 1,
          loopStart >= 0 ? loopStart : allLines.length
        )
      : loopStart >= 0 ? allLines.slice(0, loopStart) : allLines
  )
    .filter(line => line.trim() && !line.trim().startsWith('#'));

  const loopLines = (
    loopStart >= 0
      ? allLines.slice(loopStart + 1)
      : []
  )
    .filter(line => line.trim() && !line.trim().startsWith('#'));
  const loopDefinition =
    loopStart >= 0 &&
    /^def\s+loop\s*\(\s*\)\s*:$/i.test(allLines[loopStart].trim());
  if (loopDefinition) {
    let loopEnd = loopStart + 1;
    while (
      loopEnd < allLines.length &&
      (!allLines[loopEnd].trim() || /^\s+/.test(allLines[loopEnd]))
    ) {
      loopEnd += 1;
    }
    loopLines.splice(0, loopLines.length, ...allLines
      .slice(loopStart + 1, loopEnd)
      .filter(line => line.trim() && !line.trim().startsWith('#')));
  }

  const helperDefinitions: Array<{
    name: string;
    args: string;
    body: string[];
  }> = [];
  for (let index = 0; index < allLines.length; index += 1) {
    const definition = allLines[index].match(/^def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*:$/);
    if (!definition || /^(setup|loop)$/i.test(definition[1])) continue;
    const body: string[] = [];
    let end = index + 1;
    while (end < allLines.length && (!allLines[end].trim() || /^\s+/.test(allLines[end]))) {
      body.push(allLines[end]);
      end += 1;
    }
    helperDefinitions.push({ name: definition[1], args: definition[2].trim(), body });
    index = end - 1;
  }

  const topLevelUnsupported = allLines.filter(line => {
    const trimmed = line.trim();
    return /^import\s|^from\s/.test(trimmed) && !isRecognizedPythonImport(trimmed);
  });
  for (const line of topLevelUnsupported) {
    diagnostics.push(`Unsupported import kept as source text: ${line.trim()}`);
  }

  Blockly.Events.disable();
  workspace.clear();
  Blockly.Events.enable();

  const setupBranch = parseStatementList(
    workspace,
    parseBodyLines(setupLines),
    0,
    0,
    diagnostics
  );
  const loopBranch = parseStatementList(
    workspace,
    parseBodyLines(loopLines),
    0,
    0,
    diagnostics
  );

  Blockly.Events.disable();
  try {
    const setup = initialise(workspace.newBlock('arduino_setup'), 60, 60);
    const loop = initialise(workspace.newBlock('arduino_loop'), 420, 60);
    connectStatements(setup, 'DO', setupBranch.blocks);
    connectStatements(loop, 'DO', loopBranch.blocks);
    for (const helper of helperDefinitions) {
      const parsed = parseStatementList(
        workspace,
        parseBodyLines(helper.body),
        0,
        0,
        diagnostics
      );
      const last = parsed.blocks.at(-1);
      const returnValue = last?.type === 'arduino_return_value'
        ? last.getInputTargetBlock('VALUE')
        : null;
      if (last?.type === 'arduino_return_value') parsed.blocks.pop();
      const definitionBlock = newBlock(
        workspace,
        returnValue ? 'arduino_function_definition_value' : 'arduino_function_definition_void'
      );
      definitionBlock.setFieldValue(helper.name, 'NAME');
      definitionBlock.setFieldValue(helper.args, 'ARGS');
      connectStatements(definitionBlock, 'DO', parsed.blocks);
      if (returnValue) {
        definitionBlock.getInput('RETURN')?.connection?.connect(returnValue.outputConnection!);
      }
      definitionBlock.moveBy(60, 260 + helperDefinitions.indexOf(helper) * 120);
    }
    workspace.cleanUp();
  } finally {
    Blockly.Events.enable();
  }

  cleanupUnusedVariables(workspace);
  return diagnostics;
}
