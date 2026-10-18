import * as Blockly from 'blockly';
import { cleanupUnusedVariables } from './cleanupUnusedVariables';

type Section = 'setup' | 'loop';

type Context = {
  imports: Set<string>;
  globals: string[];
  helpers: string[];
};

let activeMicroPythonAliasByValue =
  new Map<string, string>();

type PinAlias = {
  kind: 'pin' | 'adc';
  pin: string;
  mode?: 'INPUT' | 'OUTPUT';
};

type ParsedLine = {
  indent: number;
  text: string;
};

function q(value: string): string {
  return JSON.stringify(value);
}

function n(value: unknown): string {
  return String(value ?? '0');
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
  const numericStep = Number(step);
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

function normaliseMicroPythonAnalogPin(
  value: unknown
): string {
  const raw = String(value ?? '')
    .trim()
    .toUpperCase();

  const analogMap: Record<string, string> = {
    A0: '34',
    A1: '35',
    A2: '32',
    A3: '33',
    A4: '25',
    A5: '26'
  };

  return analogMap[raw] ?? String(value ?? '34').trim();
}

function formatMicroPythonConstantValue(
  value: string
): string {
  const trimmed = value.trim();

  if (/^A\d+$/i.test(trimmed)) {
    return normaliseMicroPythonAnalogPin(
      trimmed
    );
  }

  return trimmed || '0';
}

function microPythonAliasRef(
  value: unknown,
  normaliseAnalog = false
): string {
  const raw = String(value ?? '').trim();
  const alias =
    activeMicroPythonAliasByValue.get(raw);
  if (alias) {
    return alias;
  }
  return normaliseAnalog
    ? normaliseMicroPythonAnalogPin(raw)
    : raw || '0';
}

function emitMicroPythonIfElseChain(
  block: Blockly.Block,
  depth: number,
  ctx: Context,
  keyword = 'if'
): string {
  const condition = valueCode(
    block.getInputTargetBlock('CONDITION'),
    ctx
  );
  const thenBranch =
    statementCode(
      block.getInputTargetBlock('DO'),
      depth + 1,
      ctx
    ) || line(depth + 1, 'pass');
  const elseBlock =
    block.getInputTargetBlock('ELSE');
  let result =
    line(depth, `${keyword} ${condition}:`) +
    thenBranch;

  if (
    elseBlock &&
    elseBlock.type === 'arduino_if_else'
  ) {
    result += emitMicroPythonIfElseChain(
      elseBlock,
      depth,
      ctx,
      'elif'
    );
    const trailingElseSiblings =
      elseBlock.nextConnection?.targetBlock() ??
      null;
    if (trailingElseSiblings) {
      result += statementCode(
        trailingElseSiblings,
        depth,
        ctx
      );
    }
    return result;
  }

  result += line(depth, 'else:');
  result +=
    statementCode(
      elseBlock,
      depth + 1,
      ctx
    ) || line(depth + 1, 'pass');
  return result;
}

function resetMicroPythonAliasMap(
  defineAliases: Map<string, string>,
  assignedVariables: Set<string>
): string {
  activeMicroPythonAliasByValue =
    new Map<string, string>();

  return Array.from(defineAliases.entries())
    .filter(([name]) => !assignedVariables.has(name))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => {
      const trimmedValue = value.trim();
      activeMicroPythonAliasByValue.set(
        trimmedValue,
        name
      );
      return `${name} = ${formatMicroPythonConstantValue(
        trimmedValue
      )}`;
    })
    .join('\n');
}

function sanitizeArduinoRawExpressionForMicroPython(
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
      return `(${sanitizeArduinoRawExpressionForMicroPython(whenTrue)} if ${sanitizeArduinoRawExpressionForMicroPython(condition)} else ${sanitizeArduinoRawExpressionForMicroPython(whenFalse)})`;
    }
  }

  result = result
    .replace(/\b([A-Za-z_][A-Za-z0-9_]*)\.tm_hour\b/g, '$1[3]')
    .replace(/\b([A-Za-z_][A-Za-z0-9_]*)\.tm_mday\b/g, '$1[2]')
    .replace(/\b([A-Za-z_][A-Za-z0-9_]*)\.tm_mon\b/g, '($1[1] - 1)')
    .replace(/\b([A-Za-z_][A-Za-z0-9_]*)\.tm_year\b/g, '($1[0] - 1900)')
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
    .replace(/\bdigitalRead\(([^)]+)\)/g, 'read_digital($1)')
    .replace(/\banalogRead\(([^)]+)\)/g, 'read_analog($1)')
    .replace(/\b0\s*\+\s*str\(([^)]+)\)/g, 'str($1)');

  return result;
}

function translateArduinoRawStatementToMicroPython(
  raw: string,
  depth: number,
  ctx: Context
): string {
  const lineText = raw.trim().replace(/;$/, '');
  if (!lineText) {
    return '';
  }

  if (/^(return|break|continue)$/.test(lineText)) {
    return line(depth, lineText);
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
    const condition = sanitizeArduinoRawExpressionForMicroPython(
      inlineIf[1]
    );
    const action = inlineIf[2].trim().replace(/;$/, '');
    return (
      line(depth, `if ${condition}:`) +
      translateArduinoRawStatementToMicroPython(
        action,
        depth + 1,
        ctx
      )
    );
  }

  const typedAssign = lineText.match(
    /^(?:static\s+)?(?:const\s+)?(?:unsigned\s+long|long|int|float|double|bool|String|char|Ans)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/
  );
  if (typedAssign) {
    return line(
      depth,
      `${typedAssign[1]} = ${sanitizeArduinoRawExpressionForMicroPython(typedAssign[2])}`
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
        ? `print(${sanitizeArduinoRawExpressionForMicroPython(serialPrint[2])}, end="")`
        : `print(${sanitizeArduinoRawExpressionForMicroPython(serialPrint[2])})`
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
      `lcd_init(${sanitizeArduinoRawExpressionForMicroPython(lcdDeclaration[2])}, ${sanitizeArduinoRawExpressionForMicroPython(lcdDeclaration[3])}, ${sanitizeArduinoRawExpressionForMicroPython(lcdDeclaration[4])})`
    );
  }

  const wireBegin = lineText.match(
    /^Wire\.begin\(\s*([^,]+)\s*,\s*([^)]+)\)$/
  );
  if (wireBegin) {
    ensureOledHelpers(ctx);
    return line(
      depth,
      `oled_init(${sanitizeArduinoRawExpressionForMicroPython(wireBegin[1])}, ${sanitizeArduinoRawExpressionForMicroPython(wireBegin[2])})`
    );
  }

  if (/^display\.begin\(/.test(lineText)) {
    ensureOledHelpers(ctx);
    return line(depth, '# SSD1306 display initialized by oled_init().');
  }

  if (lineText === 'display.clearDisplay()') {
    ensureOledHelpers(ctx);
    return line(depth, 'oled_clear_buffer()');
  }

  const displayCursor = lineText.match(
    /^display\.setCursor\(\s*([^,]+)\s*,\s*([^)]+)\)$/
  );
  if (displayCursor) {
    ensureOledHelpers(ctx);
    return line(
      depth,
      `oled_set_cursor(${sanitizeArduinoRawExpressionForMicroPython(displayCursor[1])}, ${sanitizeArduinoRawExpressionForMicroPython(displayCursor[2])})`
    );
  }

  const displayTextSize = lineText.match(
    /^display\.setTextSize\(\s*([^)]+)\)$/
  );
  if (displayTextSize) {
    ensureOledHelpers(ctx);
    return line(
      depth,
      `oled_set_text_size(${sanitizeArduinoRawExpressionForMicroPython(displayTextSize[1])})`
    );
  }

  if (/^display\.setTextColor\(/.test(lineText)) {
    ensureOledHelpers(ctx);
    return line(depth, '# OLED text is rendered in the active monochrome colour.');
  }

  const displayPrintln = lineText.match(/^display\.println\((.+)\)$/);
  if (displayPrintln) {
    ensureOledHelpers(ctx);
    return line(
      depth,
      `oled_println(${sanitizeArduinoRawExpressionForMicroPython(displayPrintln[1])})`
    );
  }

  const displayPrintf = lineText.match(/^display\.printf\((.+)\)$/);
  if (displayPrintf) {
    ensureOledHelpers(ctx);
    const args = splitArgs(displayPrintf[1]);
    const format = sanitizeArduinoRawExpressionForMicroPython(args.shift() ?? '""');
    const values = args.map(argument => sanitizeArduinoRawExpressionForMicroPython(argument));
    const formatted = values.length === 0
      ? format
      : `(${format} % (${values.join(', ')}${values.length === 1 ? ',' : ''}))`;
    return line(depth, `oled_println(${formatted})`);
  }

  if (lineText === 'display.display()') {
    ensureOledHelpers(ctx);
    return line(depth, 'oled_show()');
  }

  const localTime = lineText.match(/^if\s*\(!getLocalTime\(\s*&([A-Za-z_][A-Za-z0-9_]*)\s*\)\)\s*return$/);
  if (localTime) {
    ensureTimeHelpers(ctx);
    return (
      line(depth, `${localTime[1]} = local_time()`) +
      line(depth, `if ${localTime[1]} is None:`) +
      line(depth + 1, 'return')
    );
  }

  if (/^configTime\(/.test(lineText)) {
    ensureTimeHelpers(ctx);
    return line(depth, 'sync_time()');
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
      `lcd_set_cursor("0x27", ${sanitizeArduinoRawExpressionForMicroPython(lcdSetCursor[2])}, ${sanitizeArduinoRawExpressionForMicroPython(lcdSetCursor[1])})`
    );
  }

  const lcdPrint = lineText.match(
    /^lcd\.print\((.+)\)$/
  );
  if (lcdPrint) {
    return line(
      depth,
      `lcd_write(${sanitizeArduinoRawExpressionForMicroPython(lcdPrint[1])})`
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
    return line(
      depth,
      sanitizeArduinoRawExpressionForMicroPython(
        lineText
      )
    );
  }

  if (/^[A-Za-z_][A-Za-z0-9_]*\s*=/.test(lineText)) {
    const [left, right] = lineText.split(/=(.+)/);
    return line(
      depth,
      `${left.trim()} = ${sanitizeArduinoRawExpressionForMicroPython(right.trim())}`
    );
  }

  return line(
    depth,
    `# Review Arduino line: ${lineText}`
  );
}

function inferMicroPythonDefaultValue(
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
        sanitizeArduinoRawExpressionForMicroPython(
          String(block.getFieldValue('CODE') ?? '')
        );
      if (
        sanitized.startsWith("'") ||
        sanitized.startsWith('"')
      ) {
        return sanitized;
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
          inferMicroPythonDefaultValue(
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
          sanitizeArduinoRawExpressionForMicroPython(
            value
          );
        initialisers.set(
          name.trim(),
          sanitized.startsWith("'") ||
            sanitized.startsWith('"') ||
            sanitized === 'True' ||
            sanitized === 'False' ||
            /^-?\d+(\.\d+)?$/.test(sanitized)
            ? sanitized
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

function line(depth: number, value: string): string {
  return `${'  '.repeat(depth)}${value}\n`;
}

function uniquePush(
  list: string[],
  value: string
): void {
  if (!list.includes(value)) {
    list.push(value);
  }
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

function pinVar(pin: string): string {
  return `pin_${String(pin).replace(/[^A-Za-z0-9_]/g, '_')}`;
}

function adcVar(pin: string): string {
  return `adc_${String(pin).replace(/[^A-Za-z0-9_]/g, '_')}`;
}

function ensurePinGlobal(
  ctx: Context,
  pin: string,
  mode: 'INPUT' | 'OUTPUT'
): string {
  ctx.imports.add('from machine import Pin');
  const variable = pinVar(pin);
  const pinMode =
    mode === 'INPUT' ? 'Pin.IN' : 'Pin.OUT';

  uniquePush(
    ctx.globals,
    `${variable} = Pin(${microPythonAliasRef(pin)}, ${pinMode})`
  );

  return variable;
}

function ensureAdcGlobal(
  ctx: Context,
  pin: string
): string {
  ctx.imports.add('from machine import Pin, ADC');
  const variable = adcVar(pin);
  const resolvedPin =
    microPythonAliasRef(pin, true);

  uniquePush(
    ctx.globals,
    `${variable} = ADC(Pin(${resolvedPin}))`
  );

  return variable;
}

function ensureWifiSupport(
  ctx: Context
): void {
  ctx.imports.add('import network');
  uniquePush(
    ctx.globals,
    'wlan = network.WLAN(network.STA_IF)'
  );
}

function ensureHttpHelpers(
  ctx: Context
): void {
  ensureWifiSupport(ctx);
  ctx.imports.add('import ujson');
  ctx.imports.add('import urequests');

  uniquePush(
    ctx.helpers,
    [
      'def http_get(url):',
      '  response = urequests.get(url)',
      '  try:',
      '    return response.text',
      '  finally:',
      '    response.close()',
      ''
    ].join('\n')
  );

  uniquePush(
    ctx.helpers,
    [
      'def http_post_json(url, payload):',
      '  response = urequests.post(url, json=payload)',
      '  try:',
      '    return response.text',
      '  finally:',
      '    response.close()',
      ''
    ].join('\n')
  );

  uniquePush(
    ctx.helpers,
    [
      'def send_value(value, name, url):',
      '  return http_post_json(url, {name: value})',
      ''
    ].join('\n')
  );

  uniquePush(
    ctx.helpers,
    [
      'def ask_ai(url, prompt):',
      '  return http_post_json(url, {"prompt": prompt})',
      ''
    ].join('\n')
  );
}

function ensureWifiHelpers(
  ctx: Context
): void {
  ensureWifiSupport(ctx);
  ctx.imports.add('from time import sleep_ms');

  uniquePush(
    ctx.helpers,
    [
      'def connect_wifi(ssid, password):',
      '  wlan.active(True)',
      '  if not wlan.isconnected():',
      '    wlan.connect(ssid, password)',
      '    while not wlan.isconnected():',
      '      sleep_ms(500)',
      '  return wlan.ifconfig()[0]',
      ''
    ].join('\n')
  );
}

function ensureOledHelpers(
  ctx: Context
): void {
  ctx.imports.add('from machine import Pin, I2C');
  ctx.imports.add('import ssd1306');

  uniquePush(
    ctx.globals,
    'oled_i2c = I2C(0, scl=Pin(22), sda=Pin(21))'
  );
  uniquePush(
    ctx.globals,
    'oled = ssd1306.SSD1306_I2C(128, 64, oled_i2c)'
  );
  uniquePush(
    ctx.globals,
    'oled_cursor_x = 0'
  );
  uniquePush(
    ctx.globals,
    'oled_cursor_y = 0'
  );
  uniquePush(
    ctx.globals,
    'oled_text_size = 1'
  );

  uniquePush(
    ctx.helpers,
    [
      'def oled_init(sda=21, scl=22):',
      '  global oled_i2c, oled',
      '  oled_i2c = I2C(0, scl=Pin(int(scl)), sda=Pin(int(sda)))',
      '  oled = ssd1306.SSD1306_I2C(128, 64, oled_i2c)',
      '  oled.fill(0)',
      '  oled.show()',
      '',
      'def oled_clear_buffer():',
      '  if oled is not None:',
      '    oled.fill(0)',
      '',
      'def oled_clear():',
      '  oled_clear_buffer()',
      '  oled_show()',
      '',
      'def oled_set_cursor(x=0, y=0):',
      '  global oled_cursor_x, oled_cursor_y',
      '  oled_cursor_x = int(x)',
      '  oled_cursor_y = int(y)',
      '',
      'def oled_set_text_size(size=1):',
      '  global oled_text_size',
      '  oled_text_size = max(1, int(size))',
      '',
      'def oled_print(value, x=None, y=None):',
      '  global oled_cursor_x, oled_cursor_y',
      '  if oled is None:',
      '    return',
      '  if x is not None:',
      '    oled_cursor_x = int(x)',
      '  if y is not None:',
      '    oled_cursor_y = int(y)',
      '  oled.text(str(value), oled_cursor_x, oled_cursor_y)',
      '',
      'def oled_println(value):',
      '  global oled_cursor_y',
      '  oled_print(value)',
      '  oled_cursor_y += 8 * oled_text_size',
      '',
      'def oled_show():',
      '  if oled is not None:',
      '    oled.show()',
      ''
    ].join('\n')
  );
}

function ensureTimeHelpers(
  ctx: Context
): void {
  ctx.imports.add('import time');
  ctx.imports.add('import ntptime');

  uniquePush(
    ctx.helpers,
    [
      'def sync_time():',
      '  try:',
      '    ntptime.settime()',
      '    return True',
      '  except Exception as error:',
      '    print("NTP sync failed:", error)',
      '    return False',
      '',
      'def local_time():',
      '  return time.localtime()',
      ''
    ].join('\n')
  );
}

function ensureToneHelpers(
  ctx: Context
): void {
  ctx.imports.add('from machine import Pin, PWM');
  ctx.imports.add('from time import sleep_ms');

  uniquePush(
    ctx.helpers,
    [
      'def play_tone(pin, frequency, duration_ms=200):',
      '  buzzer = PWM(Pin(pin), freq=int(frequency), duty=512)',
      '  sleep_ms(int(duration_ms))',
      '  buzzer.deinit()',
      ''
    ].join('\n')
  );

  uniquePush(
    ctx.helpers,
    [
      'def stop_tone(pin):',
      '  buzzer = PWM(Pin(pin), freq=1, duty=0)',
      '  buzzer.deinit()',
      ''
    ].join('\n')
  );
}

function ensureServoHelper(
  ctx: Context
): void {
  ctx.imports.add('from machine import Pin, PWM');
  uniquePush(
    ctx.globals,
    'servo_pwms = {}'
  );

  uniquePush(
    ctx.helpers,
    [
      'def get_servo_pwm(pin):',
      '  pin = int(pin)',
      '  if pin not in servo_pwms:',
      '    servo_pwms[pin] = PWM(Pin(pin), freq=50)',
      '  return servo_pwms[pin]',
      '',
      'def set_servo_angle(pin, angle):',
      '  pwm = get_servo_pwm(pin)',
      '  bounded = max(0, min(180, int(angle)))',
      '  duty = int(26 + (bounded / 180) * 102)',
      '  pwm.duty(duty)',
      ''
    ].join('\n')
  );
}

function ensureAnalogWriteHelper(
  ctx: Context
): void {
  ctx.imports.add('from machine import Pin, PWM');

  uniquePush(
    ctx.helpers,
    [
      'def write_analog(pin, value):',
      '  pwm = PWM(Pin(pin), freq=5000)',
      '  bounded = max(0, min(255, int(value)))',
      '  pwm.duty(int((bounded / 255) * 1023))',
      ''
    ].join('\n')
  );
}

function ensureRgbHelper(
  ctx: Context
): void {
  ctx.imports.add('from machine import Pin, PWM');

  uniquePush(
    ctx.helpers,
    [
      'def set_rgb_led(red_pin, green_pin, blue_pin, red, green, blue):',
      '  for pin, value in ((red_pin, red), (green_pin, green), (blue_pin, blue)):',
      '    pwm = PWM(Pin(pin), freq=5000)',
      '    bounded = max(0, min(255, int(value)))',
      '    pwm.duty(int((bounded / 255) * 1023))',
      ''
    ].join('\n')
  );
}

function ensurePowerHelpers(
  ctx: Context
): void {
  ctx.imports.add('import machine');

  uniquePush(
    ctx.helpers,
    [
      'def deep_sleep_ms(duration_ms):',
      '  machine.deepsleep(int(duration_ms))',
      ''
    ].join('\n')
  );
}

function ensureMathHelpers(
  ctx: Context
): void {
  uniquePush(
    ctx.helpers,
    [
      'def map_value(value, from_low, from_high, to_low, to_high):',
      '  value = float(value)',
      '  from_low = float(from_low)',
      '  from_high = float(from_high)',
      '  to_low = float(to_low)',
      '  to_high = float(to_high)',
      '  if from_high == from_low:',
      '    return to_low',
      '  return ((value - from_low) * (to_high - to_low) / (from_high - from_low)) + to_low',
      '',
      'def constrain_value(value, low, high):',
      '  return max(low, min(high, value))',
      ''
    ].join('\n')
  );
}

function ensureTouchHelpers(
  ctx: Context
): void {
  ctx.imports.add('import esp32');
  ctx.imports.add('from machine import Pin');

  uniquePush(
    ctx.helpers,
    [
      'def touch_read(pin):',
      '  return esp32.TouchPad(Pin(int(pin))).read()',
      ''
    ].join('\n')
  );
}

function ensurePulseHelper(
  ctx: Context
): void {
  ctx.imports.add('import machine');
  ctx.imports.add('from machine import Pin');

  uniquePush(
    ctx.helpers,
    [
      'def pulse_in(pin, state, timeout_us):',
      '  level = 1 if state == "HIGH" else 0',
      '  return machine.time_pulse_us(Pin(pin, Pin.IN), level, int(timeout_us))',
      ''
    ].join('\n')
  );
}

function ensureUltrasonicHelper(
  ctx: Context
): void {
  ctx.imports.add('from machine import Pin, time_pulse_us');
  ctx.imports.add('from time import sleep_us');

  uniquePush(
    ctx.helpers,
    [
      'def read_distance_cm(trig_pin, echo_pin):',
      '  trig = Pin(trig_pin, Pin.OUT)',
      '  echo = Pin(echo_pin, Pin.IN)',
      '  trig.off()',
      '  sleep_us(2)',
      '  trig.on()',
      '  sleep_us(10)',
      '  trig.off()',
      '  duration = time_pulse_us(echo, 1, 30000)',
      '  if duration < 0:',
      '    return -1',
      '  return duration / 58.0',
      ''
    ].join('\n')
  );
}

function ensureDhtHelper(
  ctx: Context
): void {
  ctx.imports.add('import dht');
  ctx.imports.add('from machine import Pin');

  uniquePush(
    ctx.helpers,
    [
      'def read_dht(pin, sensor_type="DHT11", reading="TEMPERATURE"):',
      '  sensor = dht.DHT22(Pin(pin)) if sensor_type == "DHT22" else dht.DHT11(Pin(pin))',
      '  sensor.measure()',
      '  if reading == "HUMIDITY":',
      '    return sensor.humidity()',
      '  return sensor.temperature()',
      ''
    ].join('\n')
  );
}

function ensureMotorHelper(
  ctx: Context
): void {
  ctx.imports.add('from machine import Pin, PWM');

  uniquePush(
    ctx.helpers,
    [
      'def run_l298n(in1, in2, ena, direction, speed):',
      '  motor_in1 = Pin(in1, Pin.OUT)',
      '  motor_in2 = Pin(in2, Pin.OUT)',
      '  motor_pwm = PWM(Pin(ena), freq=1000)',
      '  bounded = max(0, min(255, int(speed)))',
      '  motor_pwm.duty(int((bounded / 255) * 1023))',
      '  if direction == "BACKWARD":',
      '    motor_in1.off()',
      '    motor_in2.on()',
      '  elif direction == "STOP":',
      '    motor_in1.off()',
      '    motor_in2.off()',
      '  else:',
      '    motor_in1.on()',
      '    motor_in2.off()',
      ''
    ].join('\n')
  );
}

function ensureRobotCarHelpers(
  ctx: Context,
  servoPin: string,
  trigPin: string,
  echoPin: string,
  speed: string
): void {
  ensureServoHelper(ctx);
  ensureUltrasonicHelper(ctx);

  uniquePush(
    ctx.globals,
    `ROBOT_SERVO_PIN = ${servoPin}`
  );
  uniquePush(
    ctx.globals,
    `ROBOT_TRIG_PIN = ${trigPin}`
  );
  uniquePush(
    ctx.globals,
    `ROBOT_ECHO_PIN = ${echoPin}`
  );
  uniquePush(
    ctx.globals,
    `ROBOT_SPEED = ${speed}`
  );

  uniquePush(
    ctx.helpers,
    [
      'def robot_config(servo_pin=ROBOT_SERVO_PIN, trig_pin=ROBOT_TRIG_PIN, echo_pin=ROBOT_ECHO_PIN, speed=ROBOT_SPEED):',
      '  global ROBOT_SERVO_PIN, ROBOT_TRIG_PIN, ROBOT_ECHO_PIN, ROBOT_SPEED',
      '  ROBOT_SERVO_PIN = int(servo_pin)',
      '  ROBOT_TRIG_PIN = int(trig_pin)',
      '  ROBOT_ECHO_PIN = int(echo_pin)',
      '  ROBOT_SPEED = int(speed)',
      '  set_servo_angle(ROBOT_SERVO_PIN, 90)',
      '',
      'def robot_distance_cm():',
      '  return read_distance_cm(ROBOT_TRIG_PIN, ROBOT_ECHO_PIN)',
      '',
      'def robot_move_forward():',
      '  # Map this helper to your MicroPython motor driver pins when deploying on ESP32.',
      '  return None',
      '',
      'def robot_stop():',
      '  return None',
      '',
      'def robot_turn_left():',
      '  return None',
      '',
      'def robot_turn_right():',
      '  return None',
      ''
    ].join('\n')
  );
}

function textJoinValue(
  block: Blockly.Block,
  ctx: Context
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
        ),
        ctx
      ) || "''";
    parts.push(`str(${part})`);
  }

  return parts.length
    ? parts.join(' + ')
    : "''";
}

function valueCode(
  block: Blockly.Block | null,
  ctx: Context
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
      return textJoinValue(
        block,
        ctx
      );
    case 'text_length':
      return `len(${valueCode(
        block.getInputTargetBlock('VALUE'),
        ctx
      )})`;
    case 'variables_get':
      return String(block.getField('VAR')?.getText() ?? 'value');
    case 'arduino_text':
      return q(String(block.getFieldValue('TEXT') ?? ''));
    case 'arduino_raw_expression':
      return (
        sanitizeArduinoRawExpressionForMicroPython(
          String(block.getFieldValue('CODE') ?? '0')
        ) || '0'
      );
    case 'arduino_digital_read': {
      const pin = String(
        block.getFieldValue('PIN') ?? '0'
      );
      const variable = ensurePinGlobal(
        ctx,
        pin,
        'INPUT'
      );
      return `${variable}.value()`;
    }
    case 'arduino_analog_read': {
      const pin = String(
        block.getFieldValue('PIN') ?? '34'
      );
      const variable = ensureAdcGlobal(
        ctx,
        pin
      );
      return `${variable}.read()`;
    }
    case 'arduino_flame_read':
    case 'arduino_sound_sensor_read':
    case 'arduino_water_level_read': {
      const pin = String(
        block.getFieldValue('PIN') ?? '34'
      );
      const variable = ensureAdcGlobal(
        ctx,
        pin
      );
      return `${variable}.read()`;
    }
    case 'arduino_temperature_sensor_read': {
      const pin = String(
        block.getFieldValue('PIN') ?? '34'
      );
      const variable = ensureAdcGlobal(
        ctx,
        pin
      );
      return `${variable}.read()`;
    }
    case 'arduino_pulse_in':
      ensurePulseHelper(ctx);
      return `pulse_in(${n(block.getFieldValue('PIN'))}, ${q(String(block.getFieldValue('STATE') ?? 'HIGH'))}, ${n(block.getFieldValue('TIMEOUT'))})`;
    case 'arduino_ultrasonic_cm':
      ensureUltrasonicHelper(ctx);
      return `read_distance_cm(${n(block.getFieldValue('TRIG'))}, ${n(block.getFieldValue('ECHO'))})`;
    case 'arduino_robot_distance':
      ensureRobotCarHelpers(ctx, '11', '9', '10', '200');
      return 'robot_distance_cm()';
    case 'arduino_touch_read':
      ensureTouchHelpers(ctx);
      return `touch_read(${n(block.getFieldValue('PIN'))})`;
    case 'arduino_ldr_read':
    case 'arduino_soil_moisture_read':
    case 'arduino_rain_sensor_read':
    case 'arduino_gas_sensor_read': {
      const pin = String(
        block.getFieldValue('PIN') ?? '34'
      );
      const variable = ensureAdcGlobal(
        ctx,
        pin
      );
      return `${variable}.read()`;
    }
    case 'arduino_wifi_local_ip':
      ensureWifiSupport(ctx);
      return 'wlan.ifconfig()[0]';
    case 'arduino_wifi_connected':
      ensureWifiSupport(ctx);
      return 'wlan.isconnected()';
    case 'arduino_wifi_rssi':
      ensureWifiSupport(ctx);
      return 'wlan.status("rssi")';
    case 'arduino_http_get':
      ensureHttpHelpers(ctx);
      return `http_get(${q(String(block.getFieldValue('URL') ?? ''))})`;
    case 'arduino_http_post_json':
      ensureHttpHelpers(ctx);
      return `http_post_json(${q(String(block.getFieldValue('URL') ?? ''))}, ${valueCode(block.getInputTargetBlock('JSON'), ctx)})`;
    case 'arduino_ai_ask':
      ensureHttpHelpers(ctx);
      return `ask_ai(${q(String(block.getFieldValue('URL') ?? ''))}, ${valueCode(block.getInputTargetBlock('PROMPT'), ctx)})`;
    case 'arduino_button_pressed': {
      const pin = String(
        block.getFieldValue('PIN') ?? '0'
      );
      const variable = ensurePinGlobal(
        ctx,
        pin,
        'INPUT'
      );
      return `${variable}.value() == 0`;
    }
    case 'arduino_pin_state': {
      const pin = String(
        block.getFieldValue('PIN') ?? '0'
      );
      const variable = ensurePinGlobal(
        ctx,
        pin,
        'INPUT'
      );
      const state =
        String(
          block.getFieldValue('STATE') ?? 'LOW'
        ) === 'HIGH'
          ? '1'
          : '0';
      return `${variable}.value() == ${state}`;
    }
    case 'arduino_analog_threshold': {
      const pin = String(
        block.getFieldValue('PIN') ?? '34'
      );
      const variable = ensureAdcGlobal(
        ctx,
        pin
      );
      return `${variable}.read() > ${valueCode(block.getInputTargetBlock('VALUE'), ctx)}`;
    }
    case 'arduino_dht_read':
      ensureDhtHelper(ctx);
      return `read_dht(${n(block.getFieldValue('PIN'))}, ${q(String(block.getFieldValue('TYPE') ?? 'DHT11'))}, ${q(String(block.getFieldValue('READING') ?? 'TEMPERATURE'))})`;
    case 'arduino_pir_motion': {
      const pin = String(
        block.getFieldValue('PIN') ?? '0'
      );
      const variable = ensurePinGlobal(
        ctx,
        pin,
        'INPUT'
      );
      return `${variable}.value() == 1`;
    }
    case 'arduino_ir_sensor_detected': {
      const pin = String(
        block.getFieldValue('PIN') ?? '0'
      );
      const variable = ensurePinGlobal(
        ctx,
        pin,
        'INPUT'
      );
      return `${variable}.value() == 0`;
    }
    case 'arduino_line_follower_detected': {
      const pin = String(
        block.getFieldValue('PIN') ?? '0'
      );
      const variable = ensurePinGlobal(
        ctx,
        pin,
        'INPUT'
      );
      const state =
        String(
          block.getFieldValue('STATE') ?? 'LOW'
        ) === 'HIGH'
          ? '1'
          : '0';
      return `${variable}.value() == ${state}`;
    }
    case 'arduino_millis':
      ctx.imports.add('from time import ticks_ms');
      return 'ticks_ms()';
    case 'arduino_micros':
      ctx.imports.add('from time import ticks_us');
      return 'ticks_us()';
    case 'arduino_map_value':
      ensureMathHelpers(ctx);
      return `map_value(${valueCode(block.getInputTargetBlock('VALUE'), ctx)}, ${valueCode(block.getInputTargetBlock('FROM_LOW'), ctx)}, ${valueCode(block.getInputTargetBlock('FROM_HIGH'), ctx)}, ${valueCode(block.getInputTargetBlock('TO_LOW'), ctx)}, ${valueCode(block.getInputTargetBlock('TO_HIGH'), ctx)})`;
    case 'arduino_constrain_value':
      ensureMathHelpers(ctx);
      return `constrain_value(${valueCode(block.getInputTargetBlock('VALUE'), ctx)}, ${valueCode(block.getInputTargetBlock('LOW'), ctx)}, ${valueCode(block.getInputTargetBlock('HIGH'), ctx)})`;
    case 'arduino_random_range':
      ctx.imports.add('import random');
      return `random.randint(int(${valueCode(block.getInputTargetBlock('LOW'), ctx)}), int(${valueCode(block.getInputTargetBlock('HIGH'), ctx)}))`;
    case 'arduino_serial_available':
      return 'True';
    case 'arduino_serial_read_string':
      return 'input()';
    case 'arduino_serial_parse_int':
      return 'int(input())';
    case 'arduino_function_call_value':
      return `${
        String(
          block.getFieldValue('NAME') ??
            'helperFunction'
        ).trim() || 'helperFunction'
      }(${String(
        block.getFieldValue('ARGS') ?? ''
      ).trim()})`;
    case 'arduino_ternary_value':
      return `(${valueCode(block.getInputTargetBlock('WHEN_TRUE'), ctx)} if ${valueCode(block.getInputTargetBlock('CONDITION'), ctx)} else ${valueCode(block.getInputTargetBlock('WHEN_FALSE'), ctx)})`;
    case 'logic_boolean':
      return block.getFieldValue('BOOL') === 'TRUE'
        ? 'True'
        : 'False';
    case 'arduino_state_constant':
      return String(block.getFieldValue('STATE') ?? 'HIGH') === 'HIGH'
        ? '1'
        : '0';
    case 'logic_compare':
      return `${valueCode(block.getInputTargetBlock('A'), ctx)} ${compareOp(String(block.getFieldValue('OP')))} ${valueCode(block.getInputTargetBlock('B'), ctx)}`;
    case 'logic_operation':
      return `${valueCode(block.getInputTargetBlock('A'), ctx)} ${String(block.getFieldValue('OP')) === 'AND' ? 'and' : 'or'} ${valueCode(block.getInputTargetBlock('B'), ctx)}`;
    case 'logic_negate':
      return `not ${valueCode(block.getInputTargetBlock('BOOL'), ctx)}`;
    case 'math_arithmetic': {
      const operator = String(block.getFieldValue('OP'));
      const symbolMap: Record<string, string> = {
        ADD: '+',
        MINUS: '-',
        MULTIPLY: '*',
        DIVIDE: '/',
        POWER: '**'
      };
      return `${valueCode(block.getInputTargetBlock('A'), ctx)} ${symbolMap[operator] ?? '+'} ${valueCode(block.getInputTargetBlock('B'), ctx)}`;
    }
    case 'math_modulo':
      return `${valueCode(block.getInputTargetBlock('DIVIDEND'), ctx)} % ${valueCode(block.getInputTargetBlock('DIVISOR'), ctx)}`;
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

function statementCode(
  block: Blockly.Block | null,
  depth: number,
  ctx: Context
): string {
  let current = block;
  let result = '';

  while (current) {
    result += blockCode(current, depth, ctx);
    current = current.nextConnection?.targetBlock() ?? null;
  }

  return result;
}

function blockCode(
  block: Blockly.Block,
  depth: number,
  ctx: Context
): string {
  switch (block.type) {
    case 'arduino_function_call_statement':
      return line(
        depth,
        `${
          String(
            block.getFieldValue('NAME') ??
              'helperFunction'
          ).trim() || 'helperFunction'
        }(${String(
          block.getFieldValue('ARGS') ?? ''
        ).trim()})`
      );
    case 'arduino_function_definition_void': {
      const name =
        String(
          block.getFieldValue('NAME') ??
            'helperFunction'
        ).trim() || 'helperFunction';
      return (
        line(depth, `def ${name}(${String(block.getFieldValue('ARGS') ?? '').trim()}):`) +
        (statementCode(
          block.getInputTargetBlock('DO'),
          depth + 1,
          ctx
        ) || line(depth + 1, 'pass'))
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
          depth + 1,
          ctx
        ) || '';
      const returnValue =
        valueCode(
          block.getInputTargetBlock('RETURN'),
          ctx
        ) || '0';
      return (
        line(depth, `def ${name}(${String(block.getFieldValue('ARGS') ?? '').trim()}):`) +
        body +
        line(depth + 1, `return ${returnValue}`)
      );
    }
    case 'arduino_led_builtin': {
      const variable = ensurePinGlobal(
        ctx,
        '13',
        'OUTPUT'
      );
      const state = String(
        block.getFieldValue('STATE') ?? 'LOW'
      );
      return line(
        depth,
        isHighLikeState(state)
          ? `${variable}.on()`
          : `${variable}.off()`
      );
    }
    case 'arduino_define_alias':
      return '';
    case 'arduino_servo_attach_pin':
      return line(
        depth,
        `# attach servo ${String(block.getFieldValue('NAME') ?? 'myServo').trim() || 'myServo'} to pin ${microPythonAliasRef(block.getFieldValue('PIN'))}`
      );
    case 'arduino_pin_mode': {
      const pin = String(
        block.getFieldValue('PIN') ?? '0'
      );
      const mode = String(
        block.getFieldValue('MODE') ?? 'OUTPUT'
      );
      if (
        /^A\d+$/i.test(pin) &&
        mode !== 'OUTPUT'
      ) {
        return '';
      }
      ensurePinGlobal(
        ctx,
        pin,
        mode === 'INPUT'
          ? 'INPUT'
          : 'OUTPUT'
      );
      return '';
    }
    case 'arduino_digital_write': {
      const pin = String(
        block.getFieldValue('PIN') ?? '0'
      );
      const state = String(
        block.getFieldValue('STATE') ?? 'LOW'
      );
      const variable = ensurePinGlobal(
        ctx,
        pin,
        'OUTPUT'
      );

      return line(
        depth,
        state === 'HIGH'
          ? `${variable}.on()`
          : `${variable}.off()`
      );
    }
    case 'arduino_pwm_write':
      ensureAnalogWriteHelper(ctx);
      return line(
        depth,
        `write_analog(${n(block.getFieldValue('PIN'))}, ${valueCode(block.getInputTargetBlock('VALUE'), ctx)})`
      );
    case 'arduino_delay':
      ctx.imports.add('from time import sleep_ms');
      return line(
        depth,
        `sleep_ms(${n(block.getFieldValue('MS'))})`
      );
    case 'arduino_serial_begin':
      return line(
        depth,
        `# Serial at ${n(block.getFieldValue('BAUD'))} baud uses print() in MicroPython`
      );
    case 'arduino_serial_println':
      return line(
        depth,
        `print(${q(String(block.getFieldValue('TEXT') ?? ''))})`
      );
    case 'arduino_serial_print_inline':
      return line(
        depth,
        `print(${q(String(block.getFieldValue('TEXT') ?? ''))}, end="")`
      );
    case 'arduino_serial_print_value':
      return line(
        depth,
        `print(${valueCode(block.getInputTargetBlock('VALUE'), ctx)})`
      );
    case 'arduino_blink_pin':
      return (
        blockCode(
          blocklyDigitalWrite(
            String(
              block.getFieldValue('PIN') ?? '0'
            ),
            'HIGH'
          ),
          depth,
          ctx
        ) +
        line(
          depth,
          `sleep_ms(${n(block.getFieldValue('ON_MS'))})`
        ) +
        blockCode(
          blocklyDigitalWrite(
            String(
              block.getFieldValue('PIN') ?? '0'
            ),
            'LOW'
          ),
          depth,
          ctx
        ) +
        line(
          depth,
          `sleep_ms(${n(block.getFieldValue('OFF_MS'))})`
        )
      );
    case 'arduino_buzzer_tone':
      ensureToneHelpers(ctx);
      return line(
        depth,
        `play_tone(${microPythonAliasRef(block.getFieldValue('PIN'))}, ${valueCode(block.getInputTargetBlock('FREQUENCY'), ctx)}, ${n(block.getFieldValue('DURATION'))})`
      );
    case 'arduino_buzzer_stop':
      ensureToneHelpers(ctx);
      return line(
        depth,
        `stop_tone(${microPythonAliasRef(block.getFieldValue('PIN'))})`
      );
    case 'arduino_buzzer_note':
      ensureToneHelpers(ctx);
      return line(
        depth,
        `play_tone(${microPythonAliasRef(block.getFieldValue('PIN'))}, ${n(block.getFieldValue('NOTE'))}, ${n(block.getFieldValue('DURATION'))})`
      );
    case 'arduino_servo_write_pin':
      ensureServoHelper(ctx);
      return line(
        depth,
        `set_servo_angle(${microPythonAliasRef(block.getFieldValue('PIN'))}, ${valueCode(block.getInputTargetBlock('ANGLE'), ctx)})`
      );
    case 'arduino_servo_write_named':
      ensureServoHelper(ctx);
      return line(
        depth,
        `set_servo_angle(${microPythonAliasRef(block.getFieldValue('PIN'))}, ${valueCode(block.getInputTargetBlock('ANGLE'), ctx)})`
      );
    case 'arduino_servo_sweep': {
      ensureServoHelper(ctx);
      const pin = microPythonAliasRef(block.getFieldValue('PIN'));
      const from = n(block.getFieldValue('FROM'));
      const to = n(block.getFieldValue('TO'));
      const step = Math.max(1, Number(block.getFieldValue('STEP') ?? '1'));
      const delayMs = n(block.getFieldValue('DELAY'));
      const start = Number(block.getFieldValue('FROM') ?? '0');
      const end = Number(block.getFieldValue('TO') ?? '0');
      const signedStep = start <= end ? step : -step;
      return (
        line(
          depth,
          `for angle in range(${from}, ${inclusiveRangeEnd(to, String(signedStep))}, ${signedStep}):`
        ) +
        line(depth + 1, `set_servo_angle(${pin}, angle)`) +
        line(depth + 1, `sleep_ms(${delayMs})`)
      );
    }
    case 'arduino_afmotor_declare':
      return line(
        depth,
        `# Motor shield ${String(block.getFieldValue('NAME') ?? 'motor')} on port ${String(block.getFieldValue('PORT') ?? '1')}`
      );
    case 'arduino_robot_car_config': {
      const servoPin = n(block.getFieldValue('SERVO_PIN'));
      const trigPin = n(block.getFieldValue('TRIG_PIN'));
      const echoPin = n(block.getFieldValue('ECHO_PIN'));
      const speed = valueCode(block.getInputTargetBlock('SPEED'), ctx);
      ensureRobotCarHelpers(ctx, servoPin, trigPin, echoPin, speed);
      return line(
        depth,
        `robot_config(${servoPin}, ${trigPin}, ${echoPin}, ${speed})`
      );
    }
    case 'arduino_robot_action': {
      const action = String(block.getFieldValue('ACTION') ?? 'FORWARD');
      const actionMap: Record<string, string> = {
        FORWARD: 'robot_move_forward',
        STOP: 'robot_stop',
        LEFT: 'robot_turn_left',
        RIGHT: 'robot_turn_right'
      };
      return line(
        depth,
        `${actionMap[action] ?? 'robot_move_forward'}()`
      );
    }
    case 'arduino_rgb_led':
      ensureRgbHelper(ctx);
      return line(
        depth,
        `set_rgb_led(${n(block.getFieldValue('RED_PIN'))}, ${n(block.getFieldValue('GREEN_PIN'))}, ${n(block.getFieldValue('BLUE_PIN'))}, ${valueCode(block.getInputTargetBlock('RED'), ctx)}, ${valueCode(block.getInputTargetBlock('GREEN'), ctx)}, ${valueCode(block.getInputTargetBlock('BLUE'), ctx)})`
      );
    case 'arduino_relay_set':
      return blockCode(
        blocklyDigitalWrite(
          String(
            block.getFieldValue('PIN') ?? '0'
          ),
          String(
            block.getFieldValue('STATE') ?? 'LOW'
          )
        ),
        depth,
        ctx
      );
    case 'arduino_led_set_pin':
      return blockCode(
        blocklyDigitalWrite(
          String(
            block.getFieldValue('PIN') ?? '0'
          ),
          String(
            block.getFieldValue('STATE') ?? 'LOW'
          )
        ),
        depth,
        ctx
      );
    case 'arduino_wifi_connect':
      ensureWifiHelpers(ctx);
      return line(
        depth,
        `connect_wifi(${q(String(block.getFieldValue('SSID') ?? ''))}, ${q(String(block.getFieldValue('PASSWORD') ?? ''))})`
      );
    case 'arduino_wifi_disconnect':
      ensureWifiSupport(ctx);
      return line(depth, 'wlan.disconnect()');
    case 'arduino_iot_send_value':
      ensureHttpHelpers(ctx);
      return line(
        depth,
        `send_value(${valueCode(block.getInputTargetBlock('VALUE'), ctx)}, ${q(String(block.getFieldValue('NAME') ?? 'sensor'))}, ${q(String(block.getFieldValue('URL') ?? ''))})`
      );
    case 'arduino_ai_ask':
      ensureHttpHelpers(ctx);
      return line(
        depth,
        `print(ask_ai(${q(String(block.getFieldValue('URL') ?? ''))}, ${valueCode(block.getInputTargetBlock('PROMPT'), ctx)}))`
      );
    case 'arduino_esp32cam_begin':
      return line(
        depth,
        '# ESP32-CAM MicroPython camera init depends on the firmware image and camera driver.'
      );
    case 'arduino_esp32cam_stream_server':
      return line(
        depth,
        '# Start a local camera stream here when using ESP32-CAM MicroPython firmware.'
      );
    case 'arduino_esp32cam_capture_post':
      return line(
        depth,
        `# send_camera_frame(${q(String(block.getFieldValue('URL') ?? ''))}, ${valueCode(block.getInputTargetBlock('PROMPT'), ctx)})`
      );
    case 'arduino_deep_sleep':
      ensurePowerHelpers(ctx);
      return line(
        depth,
        `deep_sleep_ms(${n(block.getFieldValue('MS'))})`
      );
    case 'arduino_motor_l298n':
      ensureMotorHelper(ctx);
      return line(
        depth,
        `run_l298n(${n(block.getFieldValue('IN1'))}, ${n(block.getFieldValue('IN2'))}, ${n(block.getFieldValue('ENA'))}, ${q(String(block.getFieldValue('DIR') ?? 'FORWARD'))}, ${valueCode(block.getInputTargetBlock('SPEED'), ctx)})`
      );
    case 'arduino_if_else':
      return emitMicroPythonIfElseChain(
        block,
        depth,
        ctx
      );
    case 'arduino_repeat':
      return (
        line(
          depth,
          `for _ in range(${n(block.getFieldValue('COUNT'))}):`
        ) +
        (statementCode(
          block.getInputTargetBlock('DO'),
          depth + 1,
          ctx
        ) || line(depth + 1, 'pass'))
      );
    case 'controls_for': {
      const variable = String(block.getField('VAR')?.getText() ?? 'index');
      const start = valueCode(block.getInputTargetBlock('FROM'), ctx);
      const end = valueCode(block.getInputTargetBlock('TO'), ctx);
      const step = valueCode(block.getInputTargetBlock('BY'), ctx) || '1';
      return (
        line(
          depth,
          `for ${variable} in range(${start}, ${inclusiveRangeEnd(end, step)}, ${step}):`
        ) +
        (statementCode(
          block.getInputTargetBlock('DO'),
          depth + 1,
          ctx
        ) || line(depth + 1, 'pass'))
      );
    }
    case 'controls_whileUntil': {
      const mode = String(block.getFieldValue('MODE') ?? 'WHILE');
      const condition = valueCode(block.getInputTargetBlock('BOOL'), ctx);
      return (
        line(
          depth,
          `while ${mode === 'UNTIL' ? `not (${condition})` : condition}:`
        ) +
        (statementCode(
          block.getInputTargetBlock('DO'),
          depth + 1,
          ctx
        ) || line(depth + 1, 'pass'))
      );
    }
    case 'variables_set':
      return line(
        depth,
        `${String(block.getField('VAR')?.getText() ?? 'value')} = ${valueCode(block.getInputTargetBlock('VALUE'), ctx)}`
      );
    case 'math_change': {
      const variable = String(block.getField('VAR')?.getText() ?? 'value');
      return line(
        depth,
        `${variable} = ${variable} + ${valueCode(block.getInputTargetBlock('DELTA'), ctx)}`
      );
    }
    case 'arduino_raw_statement':
      return translateArduinoRawStatementToMicroPython(
        String(block.getFieldValue('CODE') ?? ''),
        depth,
        ctx
      );
    case 'arduino_raw_function': {
      const name = String(block.getFieldValue('NAME') ?? 'customHelper').trim();
      const sourceLine = String(block.getFieldValue('LINE') ?? '?');
      const source = String(block.getFieldValue('CODE') ?? '').trim();
      const preserved = source
        .split('\n')
        .map(sourceLineText =>
          line(depth, `# Arduino-only: ${sourceLineText}`)
        )
        .join('');
      return (
        line(
          depth,
          `# Arduino-only helper ${name} preserved from source line ${sourceLine}; no safe MicroPython equivalent exists yet.`
        ) +
        preserved
      );
    }
    case 'arduino_blynk_write':
      return line(depth, `# Arduino-only BLYNK_WRITE(${String(block.getFieldValue('PIN') ?? 'V1')}) callback; no official MicroPython Blynk runtime is bundled.`);
    case 'arduino_raw_global': {
      const name = String(block.getFieldValue('NAME') ?? 'CustomType').trim();
      const sourceLine = String(block.getFieldValue('LINE') ?? '?');
      const source = String(block.getFieldValue('CODE') ?? '').trim();
      if (/^Adafruit_SSD1306\s+/.test(source)) {
        ensureOledHelpers(ctx);
        return line(depth, '# SSD1306 display object is provided by oled_init().');
      }
      return line(depth, `# Arduino-only global ${name} preserved from source line ${sourceLine}; review before MicroPython use.`);
    }
    case 'arduino_return_statement':
      return line(depth, 'return');
    case 'arduino_break_statement':
      return line(depth, 'break');
    case 'arduino_continue_statement':
      return line(depth, 'continue');
    case 'arduino_comment_title':
      return line(
        depth,
        `# ${String(block.getFieldValue('TEXT') ?? '').trim()}`
      );
    case 'arduino_comment_line':
      return line(
        depth,
        `# ${String(block.getFieldValue('TEXT') ?? '').trim()}`
      );
    case 'arduino_lcd_print':
      return line(
        depth,
        `lcd_print("0x27", ${valueCode(block.getInputTargetBlock('TEXT'), ctx)}, ${n(block.getFieldValue('ROW'))}, ${n(block.getFieldValue('COL'))})`
      );
    case 'arduino_lcd_init': {
      const address = q(String(block.getFieldValue('ADDRESS') ?? '0x27'));
      const cols = n(block.getFieldValue('COLS'));
      const rows = n(block.getFieldValue('ROWS'));
      const state = String(block.getFieldValue('STATE') ?? 'ON');
      return (
        line(depth, `lcd_init(${address}, ${cols}, ${rows})`) +
        line(depth, 'lcd_begin()') +
        line(depth, state === 'OFF' ? `lcd_no_backlight(${address})` : `lcd_backlight(${address})`)
      );
    }
    case 'arduino_lcd_clear':
      return line(depth, 'lcd_clear("0x27")');
    case 'arduino_lcd_backlight':
      return line(
        depth,
        String(block.getFieldValue('STATE') ?? 'ON') === 'OFF'
          ? 'lcd_no_backlight("0x27")'
          : 'lcd_backlight("0x27")'
      );
    case 'arduino_oled_print':
      ensureOledHelpers(ctx);
      return line(
        depth,
        `oled_print(${valueCode(block.getInputTargetBlock('TEXT'), ctx)}, ${n(block.getFieldValue('X'))}, ${n(block.getFieldValue('Y'))})`
      );
    case 'arduino_oled_clear':
      ensureOledHelpers(ctx);
      return line(depth, 'oled_clear()');
    case 'arduino_serial_print_label_value':
      return line(
        depth,
        `print(${q(String(block.getFieldValue('LABEL') ?? 'Value'))}, ${valueCode(block.getInputTargetBlock('VALUE'), ctx)})`
      );
    case 'arduino_delay_seconds':
      ctx.imports.add('from time import sleep');
      return line(
        depth,
        `sleep(${n(block.getFieldValue('SECONDS'))})`
      );
    case 'arduino_esp32cam_note':
      return line(
        depth,
        '# ESP32-CAM image capture needs a board template or camera helper.'
      );
    default:
      return line(
        depth,
        `# Review block in MicroPython: ${block.type}`
      );
  }
}

function blocklyDigitalWrite(
  pin: string,
  state: string
): Blockly.Block {
  return {
    type: 'arduino_digital_write',
    getFieldValue(name: string) {
      if (name === 'PIN') return pin;
      if (name === 'STATE') return state;
      return '';
    }
  } as unknown as Blockly.Block;
}

export function workspaceToMicroPython(
  workspace: Blockly.Workspace
): string {
  activeMicroPythonAliasByValue =
    new Map<string, string>();
  const ctx: Context = {
    imports: new Set<string>(),
    globals: [],
    helpers: []
  };

  const topBlocks = workspace.getTopBlocks(false);
  const setup = topBlocks.find(
    block => block.type === 'arduino_setup'
  );
  const loop = topBlocks.find(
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
  const initialisers = new Map<string, string>([
    ...setupInitialisers.entries(),
    ...loopInitialisers.entries()
  ]);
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
    resetMicroPythonAliasMap(
      defineAliases,
      allAssigned
    );

  const setupCode = statementCode(
    setupStatements,
    1,
    ctx
  );
  const loopCode = statementCode(
    loopStatements,
    1,
    ctx
  );
  const helperCode = helperBlocks
    .map(block => blockCode(block, 0, ctx))
    .filter(Boolean)
    .join('\n');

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

  return (
    '# SuperBlocks MicroPython mode\n' +
    '# Generated from Blocks for ESP32-class boards.\n\n' +
    `${Array.from(ctx.imports).join('\n')}` +
    `${ctx.imports.size ? '\n\n' : ''}` +
    `${topLevelConstants}` +
    `${topLevelConstants ? '\n\n' : ''}` +
    `${ctx.globals.join('\n')}` +
    `${ctx.globals.length ? '\n\n' : ''}` +
    `${topLevelInitialisers}` +
    `${topLevelInitialisers ? '\n\n' : ''}` +
    `${ctx.helpers.join('\n')}` +
    `${ctx.helpers.length ? '\n' : ''}` +
    `${helperCode}${helperCode ? '\n' : ''}` +
    'def setup():\n' +
    (setupGlobals + setupCode || '  pass\n') +
    '\n' +
    'def loop():\n' +
    (loopGlobals + loopCode || '  pass\n') +
    '\n' +
    'setup()\n' +
    'while True:\n' +
    '  loop()\n'
  );
}

function splitArgs(value: string): string[] {
  const args: string[] = [];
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
      args.push(current.trim());
      current = '';
      continue;
    }

    current += char;
  }

  if (current.trim()) {
    args.push(current.trim());
  }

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

function booleanBlock(
  workspace: Blockly.WorkspaceSvg,
  value: boolean
): Blockly.BlockSvg {
  const block = newBlock(workspace, 'logic_boolean');
  block.setFieldValue(value ? 'TRUE' : 'FALSE', 'BOOL');
  return block;
}

function logicCompareBlock(
  workspace: Blockly.WorkspaceSvg,
  left: Blockly.BlockSvg,
  op: string,
  right: Blockly.BlockSvg
): Blockly.BlockSvg {
  const block = newBlock(workspace, 'logic_compare');
  block.setFieldValue(op, 'OP');
  block.getInput('A')?.connection?.connect(
    left.outputConnection!
  );
  block.getInput('B')?.connection?.connect(
    right.outputConnection!
  );
  return block;
}

function valueBlockFromExpression(
  workspace: Blockly.WorkspaceSvg,
  value: string,
  pinAliases: Map<string, PinAlias>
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
    block.getInput('CONDITION')?.connection?.connect(valueBlockFromExpression(workspace, ternary.condition, pinAliases).outputConnection!);
    block.getInput('WHEN_TRUE')?.connection?.connect(valueBlockFromExpression(workspace, ternary.whenTrue, pinAliases).outputConnection!);
    block.getInput('WHEN_FALSE')?.connection?.connect(valueBlockFromExpression(workspace, ternary.whenFalse, pinAliases).outputConnection!);
    return block;
  }

  const orMatch = findTopLevelOperator(trimmed, [' or ']);
  if (orMatch) {
    const block = newBlock(workspace, 'logic_operation');
    block.setFieldValue('OR', 'OP');
    block.getInput('A')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(0, orMatch.index), pinAliases).outputConnection!);
    block.getInput('B')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(orMatch.index + orMatch.operator.length), pinAliases).outputConnection!);
    return block;
  }

  const andMatch = findTopLevelOperator(trimmed, [' and ']);
  if (andMatch) {
    const block = newBlock(workspace, 'logic_operation');
    block.setFieldValue('AND', 'OP');
    block.getInput('A')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(0, andMatch.index), pinAliases).outputConnection!);
    block.getInput('B')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(andMatch.index + andMatch.operator.length), pinAliases).outputConnection!);
    return block;
  }

  if (trimmed.startsWith('not ')) {
    const block = newBlock(workspace, 'logic_negate');
    block.getInput('BOOL')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(4), pinAliases).outputConnection!);
    return block;
  }

  const compare = trimmed.match(/^(.+?)\s*(==|!=|<=|>=|<|>)\s*(.+)$/);
  if (compare) {
    const opMap: Record<string, string> = {
      '==': 'EQ',
      '!=': 'NEQ',
      '<': 'LT',
      '<=': 'LTE',
      '>': 'GT',
      '>=': 'GTE'
    };
    return logicCompareBlock(
      workspace,
      valueBlockFromExpression(workspace, compare[1], pinAliases),
      opMap[compare[2]] ?? 'EQ',
      valueBlockFromExpression(workspace, compare[3], pinAliases)
    );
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
    block.getInput('A')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(0, match.index), pinAliases).outputConnection!);
    block.getInput('B')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(match.index + match.operator.length), pinAliases).outputConnection!);
    return block;
  }

  const moduloMatch = findTopLevelOperator(trimmed, [' % ']);
  if (moduloMatch) {
    const block = newBlock(workspace, 'math_modulo');
    block.getInput('DIVIDEND')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(0, moduloMatch.index), pinAliases).outputConnection!);
    block.getInput('DIVISOR')?.connection?.connect(valueBlockFromExpression(workspace, trimmed.slice(moduloMatch.index + moduloMatch.operator.length), pinAliases).outputConnection!);
    return block;
  }

  if (trimmed === 'True') {
    return newBlock(workspace, 'arduino_serial_available');
  }

  if (trimmed === 'input()') {
    return newBlock(workspace, 'arduino_serial_read_string');
  }

  if (trimmed === 'int(input())') {
    return newBlock(workspace, 'arduino_serial_parse_int');
  }

  const helperValueCall = trimmed.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\((.*)\)$/
  );
  if (
    helperValueCall &&
    ![
      'input',
      'http_get',
      'ask_ai',
      'read_distance_cm',
      'read_dht',
      'touch_read',
      'ticks_ms',
      'ticks_us'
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

  if (/^wlan\.ifconfig\(\)\[0\]$/.test(trimmed)) {
    return newBlock(workspace, 'arduino_wifi_local_ip');
  }

  if (/^wlan\.isconnected\(\)$/.test(trimmed)) {
    return newBlock(workspace, 'arduino_wifi_connected');
  }

  const httpGet = trimmed.match(/^http_get\((.*)\)$/);
  if (httpGet) {
    const block = newBlock(workspace, 'arduino_http_get');
    block.setFieldValue(stripQuotes(httpGet[1]), 'URL');
    return block;
  }

  const askAi = trimmed.match(/^ask_ai\((.*)\)$/);
  if (askAi) {
    const args = splitArgs(askAi[1]);
    const block = newBlock(workspace, 'arduino_ai_ask');
    block.setFieldValue(stripQuotes(args[0] ?? ''), 'URL');
    block
      .getInput('PROMPT')
      ?.connection?.connect(
        valueBlockFromExpression(
          workspace,
          args[1] ?? '""',
          pinAliases
        ).outputConnection!
      );
    return block;
  }

  const ultrasonic = trimmed.match(
    /^read_distance_cm\((.*)\)$/
  );
  if (ultrasonic) {
    const args = splitArgs(ultrasonic[1]);
    const block = newBlock(
      workspace,
      'arduino_ultrasonic_cm'
    );
    block.setFieldValue(args[0] ?? '5', 'TRIG');
    block.setFieldValue(args[1] ?? '18', 'ECHO');
    return block;
  }

  const dhtRead = trimmed.match(/^read_dht\((.*)\)$/);
  if (dhtRead) {
    const args = splitArgs(dhtRead[1]);
    const block = newBlock(workspace, 'arduino_dht_read');
    block.setFieldValue(args[0] ?? '4', 'PIN');
    block.setFieldValue(
      stripQuotes(args[1] ?? 'DHT11'),
      'TYPE'
    );
    block.setFieldValue(
      stripQuotes(args[2] ?? 'TEMPERATURE'),
      'READING'
    );
    return block;
  }

  const aliasRead = trimmed.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\.value\(\)$/
  );
  if (aliasRead) {
    const alias = pinAliases.get(aliasRead[1]);
    if (alias?.kind === 'pin') {
      const block = newBlock(
        workspace,
        'arduino_digital_read'
      );
      block.setFieldValue(alias.pin, 'PIN');
      return block;
    }
  }

  const adcRead = trimmed.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\.read\(\)$/
  );
  if (adcRead) {
    const alias = pinAliases.get(adcRead[1]);
    if (alias?.kind === 'adc') {
      const block = newBlock(
        workspace,
        'arduino_analog_read'
      );
      block.setFieldValue(alias.pin, 'PIN');
      return block;
    }
  }

  if (/^(True|False)$/.test(trimmed)) {
    return booleanBlock(
      workspace,
      trimmed === 'True'
    );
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
    const variable =
      workspace.getVariableMap().getVariable(trimmed, '') ??
      workspace.createVariable(trimmed, '');
    const block = newBlock(workspace, 'variables_get');
    block.getField('VAR')?.setValue(variable.getId());
    return block;
  }

  return rawExpressionBlock(workspace, trimmed);
}

function conditionBlockFromExpression(
  workspace: Blockly.WorkspaceSvg,
  expression: string,
  pinAliases: Map<string, PinAlias>
): Blockly.BlockSvg {
  const trimmed = expression.trim();

  const orMatch = findTopLevelOperator(trimmed, [' or ']);
  if (orMatch) {
    const block = newBlock(workspace, 'logic_operation');
    block.setFieldValue('OR', 'OP');
    block.getInput('A')?.connection?.connect(conditionBlockFromExpression(workspace, trimmed.slice(0, orMatch.index), pinAliases).outputConnection!);
    block.getInput('B')?.connection?.connect(conditionBlockFromExpression(workspace, trimmed.slice(orMatch.index + orMatch.operator.length), pinAliases).outputConnection!);
    return block;
  }

  const andMatch = findTopLevelOperator(trimmed, [' and ']);
  if (andMatch) {
    const block = newBlock(workspace, 'logic_operation');
    block.setFieldValue('AND', 'OP');
    block.getInput('A')?.connection?.connect(conditionBlockFromExpression(workspace, trimmed.slice(0, andMatch.index), pinAliases).outputConnection!);
    block.getInput('B')?.connection?.connect(conditionBlockFromExpression(workspace, trimmed.slice(andMatch.index + andMatch.operator.length), pinAliases).outputConnection!);
    return block;
  }

  if (trimmed.startsWith('not ')) {
    const block = newBlock(workspace, 'logic_negate');
    block.getInput('BOOL')?.connection?.connect(conditionBlockFromExpression(workspace, trimmed.slice(4), pinAliases).outputConnection!);
    return block;
  }

  if (/^wlan\.isconnected\(\)$/.test(trimmed)) {
    return newBlock(workspace, 'arduino_wifi_connected');
  }

  const aliasState = trimmed.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\.value\(\)\s*==\s*(0|1)$/
  );
  if (aliasState) {
    const alias = pinAliases.get(aliasState[1]);
    if (alias?.kind === 'pin') {
      const block = newBlock(workspace, 'arduino_pin_state');
      block.setFieldValue(alias.pin, 'PIN');
      block.setFieldValue(
        aliasState[2] === '1' ? 'HIGH' : 'LOW',
        'STATE'
      );
      return block;
    }
  }

  const adcThreshold = trimmed.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\.read\(\)\s*>\s*(.+)$/
  );
  if (adcThreshold) {
    const alias = pinAliases.get(adcThreshold[1]);
    if (alias?.kind === 'adc') {
      const block = newBlock(
        workspace,
        'arduino_analog_threshold'
      );
      block.setFieldValue(alias.pin, 'PIN');
      block
        .getInput('VALUE')
        ?.connection?.connect(
          valueBlockFromExpression(
            workspace,
            adcThreshold[2],
            pinAliases
          ).outputConnection!
        );
      return block;
    }
  }

  const compare = trimmed.match(
    /^(.+?)\s*(==|!=|<=|>=|<|>)\s*(.+)$/
  );
  if (compare) {
    const opMap: Record<string, string> = {
      '==': 'EQ',
      '!=': 'NEQ',
      '<': 'LT',
      '<=': 'LTE',
      '>': 'GT',
      '>=': 'GTE'
    };
    return logicCompareBlock(
      workspace,
      valueBlockFromExpression(
        workspace,
        compare[1],
        pinAliases
      ),
      opMap[compare[2]] ?? 'EQ',
      valueBlockFromExpression(
        workspace,
        compare[3],
        pinAliases
      )
    );
  }

  return rawExpressionBlock(workspace, trimmed);
}

function connectStatements(
  parent: Blockly.BlockSvg,
  inputName: string,
  blocks: Blockly.BlockSvg[]
): void {
  const first = blocks[0];
  if (!first) return;

  parent
    .getInput(inputName)
    ?.connection?.connect(
      first.previousConnection!
    );

  for (
    let index = 0;
    index < blocks.length - 1;
    index += 1
  ) {
    blocks[index].nextConnection?.connect(
      blocks[index + 1].previousConnection!
    );
  }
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

function isRecognizedMicroPythonImport(line: string): boolean {
  return /^(?:import\s+(?:machine|time|network|dht|ssd1306|math|sys)|from\s+(?:machine|time|network|dht|ssd1306|math|sys)\s+import\s+)/.test(line.trim());
}

function parseSimpleStatement(
  workspace: Blockly.WorkspaceSvg,
  lineValue: string,
  pinAliases: Map<string, PinAlias>
): Blockly.BlockSvg | null {
  const line = lineValue.trim();
  if (
    !line ||
    line === 'pass' ||
    line.startsWith('global ')
  ) {
    return null;
  }

  const pinMatch = line.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*Pin\(\s*([^,]+)\s*,\s*Pin\.(OUT|IN)\s*\)$/
  );
  if (pinMatch) {
    pinAliases.set(pinMatch[1], {
      kind: 'pin',
      pin: pinMatch[2].trim(),
      mode:
        pinMatch[3] === 'IN'
          ? 'INPUT'
          : 'OUTPUT'
    });
    const block = newBlock(workspace, 'arduino_pin_mode');
    block.setFieldValue(pinMatch[2].trim(), 'PIN');
    block.setFieldValue(
      pinMatch[3] === 'IN' ? 'INPUT' : 'OUTPUT',
      'MODE'
    );
    return block;
  }

  const adcMatch = line.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*ADC\(Pin\(([^)]+)\)\)$/
  );
  if (adcMatch) {
    pinAliases.set(adcMatch[1], {
      kind: 'adc',
      pin: adcMatch[2].trim()
    });
    return null;
  }

  const aliasAction = line.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\.(on|off|value)\((.*?)\)$/
  );
  if (aliasAction) {
    const alias = pinAliases.get(aliasAction[1]);
    if (alias?.kind === 'pin') {
      if (aliasAction[2] === 'value' && !aliasAction[3].trim()) {
        const block = newBlock(workspace, 'arduino_digital_read');
        block.setFieldValue(alias.pin, 'PIN');
        return block;
      }
      const block = newBlock(
        workspace,
        'arduino_digital_write'
      );
      block.setFieldValue(alias.pin, 'PIN');
      const high =
        aliasAction[2] === 'on' ||
        (aliasAction[2] === 'value' &&
          aliasAction[3].trim() === '1');
      block.setFieldValue(
        high ? 'HIGH' : 'LOW',
        'STATE'
      );
      return block;
    }
  }

  const sleepMatch = line.match(
    /^(?:sleep_ms|time\.sleep_ms)\((.*)\)$/
  );
  if (sleepMatch) {
    const block = newBlock(workspace, 'arduino_delay');
    block.setFieldValue(
      sleepMatch[1].trim(),
      'MS'
    );
    return block;
  }

  const secondsSleepMatch = line.match(/^(?:sleep|time\.sleep)\((.*)\)$/);
  if (secondsSleepMatch) {
    const block = newBlock(workspace, 'arduino_delay');
    block.setFieldValue(`(${secondsSleepMatch[1].trim()}) * 1000`, 'MS');
    return block;
  }

  const printAskAi = line.match(
    /^print\(ask_ai\((.*)\)\)$/
  );
  if (printAskAi) {
    const args = splitArgs(printAskAi[1]);
    const block = newBlock(workspace, 'arduino_serial_print_value');
    const askAi = newBlock(workspace, 'arduino_ai_ask');
    askAi.setFieldValue(
      stripQuotes(args[0] ?? ''),
      'URL'
    );
    askAi
      .getInput('PROMPT')
      ?.connection?.connect(
        valueBlockFromExpression(
          workspace,
          args[1] ?? '""',
          pinAliases
        ).outputConnection!
      );
    block
      .getInput('VALUE')
      ?.connection?.connect(
        askAi.outputConnection!
      );
    return block;
  }

  const printMatch = line.match(/^print\((.*)\)$/);
  if (printMatch) {
    const block = newBlock(
      workspace,
      'arduino_serial_print_value'
    );
    block
      .getInput('VALUE')
      ?.connection?.connect(
        valueBlockFromExpression(
          workspace,
          printMatch[1],
          pinAliases
        ).outputConnection!
      );
    return block;
  }

  const wifiMatch = line.match(
    /^connect_wifi\((.*)\)$/
  );
  if (wifiMatch) {
    const args = splitArgs(wifiMatch[1]);
    const block = newBlock(
      workspace,
      'arduino_wifi_connect'
    );
    block.setFieldValue(
      stripQuotes(args[0] ?? ''),
      'SSID'
    );
    block.setFieldValue(
      stripQuotes(args[1] ?? ''),
      'PASSWORD'
    );
    return block;
  }

  const sendValueMatch = line.match(
    /^send_value\((.*)\)$/
  );
  if (sendValueMatch) {
    const args = splitArgs(sendValueMatch[1]);
    const block = newBlock(
      workspace,
      'arduino_iot_send_value'
    );
    block.setFieldValue(
      stripQuotes(args[1] ?? 'sensor'),
      'NAME'
    );
    block.setFieldValue(
      stripQuotes(args[2] ?? ''),
      'URL'
    );
    block
      .getInput('VALUE')
      ?.connection?.connect(
        valueBlockFromExpression(
          workspace,
          args[0] ?? '0',
          pinAliases
        ).outputConnection!
      );
    return block;
  }

  const toneMatch = line.match(
    /^play_tone\((.*)\)$/
  );
  if (toneMatch) {
    const args = splitArgs(toneMatch[1]);
    const block = newBlock(
      workspace,
      'arduino_buzzer_tone'
    );
    block.setFieldValue(args[0] ?? '8', 'PIN');
    block.setFieldValue(
      args[2] ?? '200',
      'DURATION'
    );
    block
      .getInput('FREQUENCY')
      ?.connection?.connect(
        valueBlockFromExpression(
          workspace,
          args[1] ?? '440',
          pinAliases
        ).outputConnection!
      );
    return block;
  }

  const stopToneMatch = line.match(
    /^stop_tone\((.*)\)$/
  );
  if (stopToneMatch) {
    const args = splitArgs(stopToneMatch[1]);
    const block = newBlock(
      workspace,
      'arduino_buzzer_stop'
    );
    block.setFieldValue(args[0] ?? '8', 'PIN');
    return block;
  }

  const servoMatch = line.match(
    /^set_servo_angle\((.*)\)$/
  );
  if (servoMatch) {
    const args = splitArgs(servoMatch[1]);
    const block = newBlock(
      workspace,
      'arduino_servo_write_pin'
    );
    block.setFieldValue(args[0] ?? '9', 'PIN');
    block
      .getInput('ANGLE')
      ?.connection?.connect(
        valueBlockFromExpression(
          workspace,
          args[1] ?? '90',
          pinAliases
        ).outputConnection!
      );
    return block;
  }

  const analogWriteMatch = line.match(
    /^write_analog\((.*)\)$/
  );
  if (analogWriteMatch) {
    const args = splitArgs(analogWriteMatch[1]);
    const block = newBlock(
      workspace,
      'arduino_pwm_write'
    );
    block.setFieldValue(args[0] ?? '3', 'PIN');
    block
      .getInput('VALUE')
      ?.connection?.connect(
        valueBlockFromExpression(
          workspace,
          args[1] ?? '0',
          pinAliases
        ).outputConnection!
      );
    return block;
  }

  const motorMatch = line.match(
    /^run_l298n\((.*)\)$/
  );
  if (motorMatch) {
    const args = splitArgs(motorMatch[1]);
    const block = newBlock(
      workspace,
      'arduino_motor_l298n'
    );
    block.setFieldValue(args[0] ?? '5', 'IN1');
    block.setFieldValue(args[1] ?? '6', 'IN2');
    block.setFieldValue(args[2] ?? '9', 'ENA');
    block.setFieldValue(
      stripQuotes(args[3] ?? 'FORWARD'),
      'DIR'
    );
    block
      .getInput('SPEED')
      ?.connection?.connect(
        valueBlockFromExpression(
          workspace,
          args[4] ?? '255',
          pinAliases
        ).outputConnection!
      );
    return block;
  }

  const assignmentMatch = line.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/
  );
  if (assignmentMatch) {
    const variable =
      workspace.getVariableMap().getVariable(
        assignmentMatch[1],
        ''
      ) ??
      workspace.createVariable(
        assignmentMatch[1],
        ''
      );
    const block = newBlock(
      workspace,
      'variables_set'
    );
    block
      .getField('VAR')
      ?.setValue(variable.getId());
    block
      .getInput('VALUE')
      ?.connection?.connect(
        valueBlockFromExpression(
          workspace,
          assignmentMatch[2],
          pinAliases
        ).outputConnection!
      );
    return block;
  }

  const helperCallMatch = line.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\((.*)\)$/
  );
  if (
    helperCallMatch &&
    ![
      'print',
      'sleep_ms',
      'connect_wifi',
      'send_value',
      'play_tone',
      'stop_tone',
      'set_servo_angle',
      'write_analog',
      'run_l298n'
    ].includes(helperCallMatch[1])
  ) {
    const block = newBlock(
      workspace,
      'arduino_function_call_statement'
    );
    block.setFieldValue(
      helperCallMatch[1],
      'NAME'
    );
    block.setFieldValue(
      helperCallMatch[2].trim(),
      'ARGS'
    );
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

function parseStatementList(
  workspace: Blockly.WorkspaceSvg,
  lines: ParsedLine[],
  startIndex: number,
  currentIndent: number,
  pinAliases: Map<string, PinAlias>,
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

    if (current.text.trim() === 'pass' || current.text.trim().startsWith('global ')) {
      index += 1;
      continue;
    }

    if (current.indent < currentIndent) {
      break;
    }

    if (current.indent > currentIndent) {
      diagnostics.push(
        `Unexpected indentation near: ${current.text}`
      );
      index += 1;
      continue;
    }

    if (current.text === 'else:') {
      break;
    }

    const ifMatch = current.text.match(/^if\s+(.+):$/);
    if (ifMatch) {
      const conditionText = ifMatch[1].trim();
      const block = newBlock(workspace, 'arduino_if_else');
      block
        .getInput('CONDITION')
        ?.connection?.connect(
          conditionBlockFromExpression(
            workspace,
            conditionText,
            pinAliases
          ).outputConnection!
        );

      const thenBranch = parseStatementList(
        workspace,
        lines,
        index + 1,
        currentIndent + 1,
        pinAliases,
        diagnostics
      );
      connectStatements(
        block,
        'DO',
        thenBranch.blocks
      );

      index = thenBranch.index;

      let elseTarget = block;
      while (
        index < lines.length &&
        lines[index].indent === currentIndent &&
        /^elif\s+(.+):$/.test(lines[index].text)
      ) {
        const elifMatch =
          lines[index].text.match(/^elif\s+(.+):$/);
        const elseIfBlock = newBlock(
          workspace,
          'arduino_if_else'
        );
        elseIfBlock
          .getInput('CONDITION')
          ?.connection?.connect(
            conditionBlockFromExpression(
              workspace,
              elifMatch?.[1]?.trim() ?? 'False',
              pinAliases
            ).outputConnection!
          );

        const elifBranch = parseStatementList(
          workspace,
          lines,
          index + 1,
          currentIndent + 1,
          pinAliases,
          diagnostics
        );
        connectStatements(
          elseIfBlock,
          'DO',
          elifBranch.blocks
        );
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
          pinAliases,
          diagnostics
        );
        connectStatements(
          elseTarget,
          'ELSE',
          elseBranch.blocks
        );
        index = elseBranch.index;
      }

      if (
        !block.getInputTargetBlock('DO') &&
        !block.getInputTargetBlock('ELSE') &&
        isDegeneratePlaceholderCondition(conditionText)
      ) {
        diagnostics.push(
          `Dropped placeholder MicroPython conditional: if ${conditionText}:`
        );
        continue;
      }

      blocks.push(block);
      continue;
    }

    const whileMatch = current.text.match(/^while\s+(.+):$/);
    if (whileMatch) {
      const block = newBlock(workspace, 'controls_whileUntil');
      block.setFieldValue('WHILE', 'MODE');
      block.getInput('BOOL')?.connection?.connect(
        conditionBlockFromExpression(workspace, whileMatch[1], pinAliases).outputConnection!
      );
      const branch = parseStatementList(
        workspace,
        lines,
        index + 1,
        currentIndent + 1,
        pinAliases,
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
          valueBlockFromExpression(workspace, returnMatch[1], pinAliases).outputConnection!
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
        block.getInput('DELTA')?.connection?.connect(valueBlockFromExpression(workspace, plusEqualsMatch[2], pinAliases).outputConnection!);
        blocks.push(block);
      } else {
        const block = newBlock(workspace, 'variables_set');
        block.getField('VAR')?.setValue(variable.getId());
        block.getInput('VALUE')?.connection?.connect(valueBlockFromExpression(workspace, `${plusEqualsMatch[1]} + (${plusEqualsMatch[2]})`, pinAliases).outputConnection!);
        blocks.push(block);
      }
      index += 1;
      continue;
    }

    const forMatch = current.text.match(
      /^for\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\s+range\((.+)\):$/
    );
    if (forMatch) {
      const args = splitArgs(forMatch[2]);
      const block = newBlock(workspace, 'controls_for');
      const variable =
        workspace.getVariableMap().getVariable(
          forMatch[1],
          ''
        ) ??
        workspace.createVariable(
          forMatch[1],
          ''
        );
      block
        .getField('VAR')
        ?.setValue(variable.getId());
      const startValue = args.length === 1 ? '0' : args[0] ?? '0';
      const stopValue = (args.length === 1 ? args[0] : args[1]) ?? '0';
      block
        .getInput('FROM')
        ?.connection?.connect(
          valueBlockFromExpression(
            workspace,
            startValue,
            pinAliases
          ).outputConnection!
        );

      const stepValue = args.length >= 3 ? args[2]?.trim() ?? '1' : '1';
      let toValue = stopValue.trim();
      const numericEnd = Number(toValue);
      const numericStep = Number(stepValue);
      if (!Number.isNaN(numericStep) && numericStep !== 0) {
        const adjustment = numericStep < 0 ? 1 : -1;
        toValue = Number.isNaN(numericEnd)
          ? `(${toValue}) ${adjustment < 0 ? '-' : '+'} 1`
          : String(numericEnd + adjustment);
      }

      block
        .getInput('TO')
        ?.connection?.connect(
          valueBlockFromExpression(
            workspace,
            toValue,
            pinAliases
          ).outputConnection!
        );
      block
        .getInput('BY')
        ?.connection?.connect(
          valueBlockFromExpression(
            workspace,
            stepValue,
            pinAliases
          ).outputConnection!
        );

      const branch = parseStatementList(
        workspace,
        lines,
        index + 1,
        currentIndent + 1,
        pinAliases,
        diagnostics
      );
      connectStatements(
        block,
        'DO',
        branch.blocks
      );
      blocks.push(block);
      index = branch.index;
      continue;
    }

    const repeatMatch = current.text.match(
      /^for\s+_\s+in\s+range\((.+)\):$/
    );
    if (repeatMatch) {
      const block = newBlock(workspace, 'arduino_repeat');
      block.setFieldValue(
        repeatMatch[1].trim(),
        'COUNT'
      );

      const branch = parseStatementList(
        workspace,
        lines,
        index + 1,
        currentIndent + 1,
        pinAliases,
        diagnostics
      );
      connectStatements(
        block,
        'DO',
        branch.blocks
      );
      blocks.push(block);
      index = branch.index;
      continue;
    }

    const simple = parseSimpleStatement(
      workspace,
      current.text,
      pinAliases
    );

    if (simple) {
      blocks.push(simple);
    } else {
      diagnostics.push(
        `Could not fully map line, kept as raw code: ${current.text}`
      );
      blocks.push(
        rawStatementBlock(
          workspace,
          current.text
        )
      );
    }

    index += 1;
  }

  return { blocks, index };
}

export function loadMicroPythonIntoWorkspace(
  workspace: Blockly.WorkspaceSvg,
  source: string
): string[] {
  const diagnostics: string[] = [];
  const pinAliases = new Map<string, PinAlias>();
  const allLines = collapseMultilineCalls(
    source
      .replace(/\r\n/g, '\n')
      .split('\n')
  );

  let setupStart = -1;
  let loopStart = -1;

  for (let index = 0; index < allLines.length; index += 1) {
    const trimmed = allLines[index].trim();

    if (/^def\s+setup\s*\(\s*\)\s*:$/i.test(trimmed)) {
      setupStart = index;
    }

    if (/^def\s+loop\s*\(\s*\)\s*:$/i.test(trimmed)) {
      loopStart = index;
    }

    if (loopStart < 0 && !/^\s/.test(allLines[index]) && /^while\s+True\s*:$/i.test(trimmed)) {
      loopStart = index;
    }

    // Register common Pin/ADC aliases before parsing setup and loop bodies.
    // The declarations usually live at module scope, while their reads and
    // writes live inside setup() or loop().
    parseSimpleStatement(workspace, trimmed, pinAliases)?.dispose(false);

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

  for (const line of allLines) {
    const trimmed = line.trim();
    if (/^(?:import\s|from\s)/.test(trimmed) && !isRecognizedMicroPythonImport(trimmed)) {
      diagnostics.push(`Unsupported import kept as source text: ${trimmed}`);
    }
  }

  const setupLines = (
    setupStart >= 0
      ? allLines.slice(
          setupStart + 1,
          loopStart >= 0
            ? loopStart
            : allLines.length
        )
      : loopStart >= 0 ? allLines.slice(0, loopStart) : allLines
  );

  const loopLines = (
    loopStart >= 0
      ? allLines.slice(loopStart + 1)
      : []
  );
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
      .filter(line => line.trim()));
  }

  Blockly.Events.disable();
  workspace.clear();
  Blockly.Events.enable();

  const setupBranch = parseStatementList(
    workspace,
    parseBodyLines(setupLines),
    0,
    0,
    pinAliases,
    diagnostics
  );
  const loopBranch = parseStatementList(
    workspace,
    parseBodyLines(loopLines),
    0,
    0,
    pinAliases,
    diagnostics
  );

  Blockly.Events.disable();
  try {
    const setup = initialise(
      workspace.newBlock('arduino_setup'),
      60,
      60
    );
    const loop = initialise(
      workspace.newBlock('arduino_loop'),
      420,
      60
    );
    connectStatements(
      setup,
      'DO',
      setupBranch.blocks
    );
    connectStatements(
      loop,
      'DO',
      loopBranch.blocks
    );
    for (const helper of helperDefinitions) {
      const parsed = parseStatementList(
        workspace,
        parseBodyLines(helper.body),
        0,
        0,
        pinAliases,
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
