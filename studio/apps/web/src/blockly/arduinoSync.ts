import * as Blockly from 'blockly';
import { cleanupUnusedVariables } from './cleanupUnusedVariables';
import { parseArduinoDocument } from './arduinoModel';
import type { ArduinoSyntaxNode } from './arduinoSyntaxTree';

type ParseContext = {
  diagnostics: string[];
  servoPins: Map<string, string>;
  constants: Map<string, string>;
  robotConfig: RobotConfig | null;
  keypads: Map<string, { rows: string[]; cols: string[] }>;
  irReceivers: Map<string, string>;
  rtcName: string | null;
};

type KeypadConfig = {
  name: string;
  rows: string[];
  cols: string[];
};

type InterruptConfig = {
  pin: string;
  handler: string;
  mode: string;
};

type RobotConfig = {
  servoPin: string;
  trigPin: string;
  echoPin: string;
  speed: string;
};

type GlobalStatement = {
  kind: 'helper' | 'line';
  text: string;
};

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

function newBlock(
  workspace: Blockly.WorkspaceSvg,
  type: string
): Blockly.BlockSvg {
  return initialise(workspace.newBlock(type));
}

function stripQuotes(value: string): string {
  return value.trim().replace(/^["']|["']$/g, '');
}

function resolveConstant(
  value: string,
  ctx: ParseContext
): string {
  const trimmed = value.trim();
  return ctx.constants.get(trimmed) ?? trimmed;
}

function resolvePinToken(
  value: string,
  ctx: ParseContext
): string {
  return resolveConstant(value, ctx);
}

function collectHardwareAliases(
  source: string
): Map<string, string> {
  const aliases = new Map<string, string>();
  const declaration = /^(?:static\s+)?(?:const\s+)?(?:byte|char|int|long|uint8_t|uint16_t)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(A\d+|\d+)\s*;/gmi;
  const hardwareName = /(?:pin|led|trig|echo|relay|buzzer|servo|button|sensor|sda|scl)$/i;

  for (const match of source.matchAll(declaration)) {
    const name = match[1]?.trim();
    const value = match[2]?.trim();
    if (name && value && hardwareName.test(name)) {
      aliases.set(name, value);
    }
  }

  return aliases;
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
  const normalised =
    value
      .trim()
      .replace(/\s+/g, '')
      .replace(/^\((.*)\)$/s, '$1');

  return [
    'false',
    'true',
    '!false',
    '!true',
    '!(false)',
    '!(true)'
  ].includes(normalised);
}

function numberBlock(
  workspace: Blockly.WorkspaceSvg,
  value: string
): Blockly.BlockSvg {
  const block = newBlock(workspace, 'math_number');
  block.setFieldValue(value.trim(), 'NUM');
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

function rawFunctionBlock(
  workspace: Blockly.WorkspaceSvg,
  name: string,
  source: string,
  sourceLine: number
): Blockly.BlockSvg {
  const block = newBlock(workspace, 'arduino_raw_function');
  block.setFieldValue(name, 'NAME');
  block.setFieldValue(String(sourceLine), 'LINE');
  block.setFieldValue(source.trim(), 'CODE');
  return block;
}

function rawGlobalBlock(
  workspace: Blockly.WorkspaceSvg,
  kind: 'class' | 'struct' | 'source',
  name: string,
  source: string,
  sourceLine: number
): Blockly.BlockSvg {
  const block = newBlock(workspace, 'arduino_raw_global');
  block.setFieldValue(kind, 'KIND');
  block.setFieldValue(name, 'NAME');
  block.setFieldValue(String(sourceLine), 'LINE');
  block.setFieldValue(source.trim(), 'CODE');
  return block;
}

function commentStatementBlock(
  workspace: Blockly.WorkspaceSvg,
  value: string
): Blockly.BlockSvg {
  const block = newBlock(workspace, 'arduino_comment_line');
  block.setFieldValue(value.trim(), 'TEXT');
  return block;
}

function robotConfigBlock(
  workspace: Blockly.WorkspaceSvg,
  config: RobotConfig,
  ctx: ParseContext
): Blockly.BlockSvg {
  const block = newBlock(
    workspace,
    'arduino_robot_car_config'
  );
  block.setFieldValue(
    resolvePinToken(
      config.servoPin,
      ctx
    ),
    'SERVO_PIN'
  );
  block.setFieldValue(
    resolvePinToken(
      config.trigPin,
      ctx
    ),
    'TRIG_PIN'
  );
  block.setFieldValue(
    resolvePinToken(
      config.echoPin,
      ctx
    ),
    'ECHO_PIN'
  );
  block
    .getInput('SPEED')
    ?.connection?.connect(
      parseValueExpression(
        workspace,
        config.speed,
        ctx
      ).outputConnection!
    );
  return block;
}

function variableBlock(
  workspace: Blockly.WorkspaceSvg,
  name: string
): Blockly.BlockSvg {
  const variable =
    workspace.getVariableMap().getVariable(name, '') ??
    workspace.createVariable(name, '');
  const block = newBlock(workspace, 'variables_get');
  block.getField('VAR')?.setValue(variable.getId());
  return block;
}

function setVariableBlock(
  workspace: Blockly.WorkspaceSvg,
  name: string,
  value: Blockly.BlockSvg
): Blockly.BlockSvg {
  const variable =
    workspace.getVariableMap().getVariable(name, '') ??
    workspace.createVariable(name, '');
  const block = newBlock(workspace, 'variables_set');
  block.getField('VAR')?.setValue(variable.getId());
  block.getInput('VALUE')?.connection?.connect(value.outputConnection!);
  return block;
}

function changeVariableBlock(
  workspace: Blockly.WorkspaceSvg,
  name: string,
  delta: Blockly.BlockSvg
): Blockly.BlockSvg {
  const variable =
    workspace.getVariableMap().getVariable(name, '') ??
    workspace.createVariable(name, '');
  const block = newBlock(workspace, 'math_change');
  block.getField('VAR')?.setValue(variable.getId());
  block
    .getInput('DELTA')
    ?.connection?.connect(delta.outputConnection!);
  return block;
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

function splitTopLevel(
  value: string,
  separator: string
): string[] | null {
  let depth = 0;

  for (let index = 0; index <= value.length - separator.length; index += 1) {
    const character = value[index];
    if (character === '(') depth += 1;
    if (character === ')') depth -= 1;

    if (depth === 0 && value.slice(index, index + separator.length) === separator) {
      return [
        value.slice(0, index).trim(),
        value.slice(index + separator.length).trim()
      ];
    }
  }

  return null;
}

function splitArgs(
  value: string
): string[] {
  const args: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let current = '';

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];

    if (quote) {
      current += character;
      if (
        character === quote &&
        value[index - 1] !== '\\'
      ) {
        quote = null;
      }
      continue;
    }

    if (
      character === '"' ||
      character === '\''
    ) {
      quote = character;
      current += character;
      continue;
    }

    if (character === '(') depth += 1;
    if (character === ')') depth -= 1;

    if (character === ',' && depth === 0) {
      args.push(current.trim());
      current = '';
      continue;
    }

    current += character;
  }

  if (current.trim()) {
    args.push(current.trim());
  }

  return args;
}

function splitTopLevelTernary(
  value: string
):
  | {
      condition: string;
      whenTrue: string;
      whenFalse: string;
    }
  | null {
  let depth = 0;
  let quote: string | null = null;
  let ternaryIndex = -1;
  let colonIndex = -1;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];

    if (quote) {
      if (
        character === quote &&
        value[index - 1] !== '\\'
      ) {
        quote = null;
      }
      continue;
    }

    if (
      character === '"' ||
      character === '\''
    ) {
      quote = character;
      continue;
    }

    if (character === '(') depth += 1;
    if (character === ')') depth -= 1;

    if (
      depth === 0 &&
      character === '?' &&
      ternaryIndex < 0
    ) {
      ternaryIndex = index;
      continue;
    }

    if (
      depth === 0 &&
      character === ':' &&
      ternaryIndex >= 0
    ) {
      colonIndex = index;
      break;
    }
  }

  if (ternaryIndex < 0 || colonIndex < 0) {
    return null;
  }

  return {
    condition: value.slice(0, ternaryIndex).trim(),
    whenTrue: value
      .slice(ternaryIndex + 1, colonIndex)
      .trim(),
    whenFalse: value.slice(colonIndex + 1).trim()
  };
}

function parseKnownExpression(
  workspace: Blockly.WorkspaceSvg,
  expression: string,
  ctx: ParseContext
): Blockly.BlockSvg | null {
  const trimmed = expression.trim();

  if (
    trimmed === 'getDistance()' &&
    ctx.robotConfig
  ) {
    return newBlock(
      workspace,
      'arduino_robot_distance'
    );
  }

  const ultrasonic = trimmed.match(
    /^superblocksReadUltrasonicCm\((.+)\)$/
  );
  if (ultrasonic) {
    const args = splitArgs(
      ultrasonic[1]
    );
    if (args.length >= 2) {
      const block = newBlock(
        workspace,
        'arduino_ultrasonic_cm'
      );
      block.setFieldValue(
        resolvePinToken(
          args[0],
          ctx
        ),
        'TRIG'
      );
      block.setFieldValue(
        resolvePinToken(
          args[1],
          ctx
        ),
        'ECHO'
      );
      return block;
    }
  }

  if (
    trimmed ===
    'Serial.available() > 0'
  ) {
    return newBlock(
      workspace,
      'arduino_serial_available'
    );
  }

  if (
    trimmed ===
    "Serial.readStringUntil('\\n')"
  ) {
    return newBlock(
      workspace,
      'arduino_serial_read_string'
    );
  }

  if (
    trimmed === 'Serial.parseInt()'
  ) {
    return newBlock(
      workspace,
      'arduino_serial_parse_int'
    );
  }

  if (
    trimmed ===
    'WiFi.status() == WL_CONNECTED'
  ) {
    return newBlock(
      workspace,
      'arduino_wifi_connected'
    );
  }

  if (
    trimmed ===
    'WiFi.localIP().toString()'
  ) {
    return newBlock(
      workspace,
      'arduino_wifi_local_ip'
    );
  }

  if (
    trimmed === 'WiFi.RSSI()'
  ) {
    return newBlock(
      workspace,
      'arduino_wifi_rssi'
    );
  }

  if (trimmed === 'millis()') {
    return newBlock(
      workspace,
      'arduino_millis'
    );
  }

  if (trimmed === 'micros()') {
    return newBlock(
      workspace,
      'arduino_micros'
    );
  }

  const httpGet = trimmed.match(
    /^superblocksHttpGet\((.+)\)$/
  );
  if (httpGet) {
    const block = newBlock(
      workspace,
      'arduino_http_get'
    );
    block.setFieldValue(
      stripQuotes(httpGet[1]),
      'URL'
    );
    return block;
  }

  const httpPost = trimmed.match(
    /^superblocksHttpPostJson\((.+)\)$/
  );
  if (httpPost) {
    const args = splitArgs(
      httpPost[1]
    );
    if (args.length >= 2) {
      const promptPayload =
        args[1].match(
          /^String\("\{\\?"prompt\\?":\\?"\\"\)\s*\+\s*(.+)\s*\+\s*String\("\\?"\}"\)$/
        );

      if (promptPayload) {
        const block = newBlock(
          workspace,
          'arduino_ai_ask'
        );
        block.setFieldValue(
          stripQuotes(args[0]),
          'URL'
        );
        block
          .getInput('PROMPT')
          ?.connection?.connect(
            parseValueExpression(
              workspace,
              promptPayload[1],
              ctx
            ).outputConnection!
          );
        return block;
      }

      const block = newBlock(
        workspace,
        'arduino_http_post_json'
      );
      block.setFieldValue(
        stripQuotes(args[0]),
        'URL'
      );
      block
        .getInput('JSON')
        ?.connection?.connect(
          parseValueExpression(
            workspace,
            args[1],
            ctx
          ).outputConnection!
        );
      return block;
    }
  }

  const eepromRead = trimmed.match(
    /^EEPROM\.read\((\d+)\)$/
  );
  if (eepromRead) {
    const block = newBlock(
      workspace,
      'arduino_eeprom_read'
    );
    block.setFieldValue(
      eepromRead[1],
      'ADDRESS'
    );
    return block;
  }

  const i2cRead = trimmed.match(
    /^superblocksReadI2CByte\((.+)\)$/
  );
  if (i2cRead) {
    const block = newBlock(
      workspace,
      'arduino_i2c_read_byte'
    );
    block.setFieldValue(
      i2cRead[1].trim(),
      'ADDRESS'
    );
    return block;
  }

  const keypadKey = trimmed.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\.getKey\(\)$/
  );
  if (keypadKey && ctx.keypads.has(keypadKey[1])) {
    const block = newBlock(
      workspace,
      'arduino_keypad_key'
    );
    block.setFieldValue(
      keypadKey[1],
      'NAME'
    );
    return block;
  }

  const keypadPressed = trimmed.match(
    /^superblocksKeypadPressed\((.+)\)$/
  );
  if (keypadPressed) {
    const args = splitArgs(
      keypadPressed[1]
    );
    if (args.length >= 2) {
      const block = newBlock(
        workspace,
        'arduino_keypad_pressed'
      );
      block.setFieldValue(
        args[0].trim(),
        'NAME'
      );
      block.setFieldValue(
        stripQuotes(args[1]),
        'KEY'
      );
      return block;
    }
  }

  const irRead = trimmed.match(
    /^superblocksReadIr\((.+)\)$/
  );
  if (irRead) {
    const args = splitArgs(
      irRead[1]
    );
    if (args.length >= 1) {
      const name = args[0].trim();
      if (ctx.irReceivers.has(name)) {
        const block = newBlock(
          workspace,
          'arduino_ir_read_value'
        );
        block.setFieldValue(
          name,
          'NAME'
        );
        return block;
      }
    }
  }

  const rtcNow = trimmed.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\.now\(\)\.(hour|minute|second|day|month|year)\(\)$/
  );
  if (rtcNow && (ctx.rtcName === null || ctx.rtcName === rtcNow[1])) {
    ctx.rtcName = rtcNow[1];
    const partMap: Record<string, string> = {
      hour: 'HOUR',
      minute: 'MINUTE',
      second: 'SECOND',
      day: 'DAY',
      month: 'MONTH',
      year: 'YEAR'
    };
    const block = newBlock(
      workspace,
      'arduino_rtc_now'
    );
    block.setFieldValue(
      partMap[rtcNow[2]] ?? 'YEAR',
      'PART'
    );
    return block;
  }

  return null;
}

function parseValueExpression(
  workspace: Blockly.WorkspaceSvg,
  expression: string,
  ctx: ParseContext
): Blockly.BlockSvg {
  const trimmed = expression.trim().replace(/^\((.*)\)$/s, '$1').trim();

  const stringWrap =
    trimmed.match(/^String\((.*)\)$/);
  if (stringWrap) {
    return parseValueExpression(
      workspace,
      stringWrap[1],
      ctx
    );
  }

  const ternary =
    splitTopLevelTernary(trimmed);
  if (ternary) {
    const block = newBlock(
      workspace,
      'arduino_ternary_value'
    );
    block
      .getInput('CONDITION')
      ?.connection?.connect(
        parseValueExpression(
          workspace,
          ternary.condition,
          ctx
        ).outputConnection!
      );
    block
      .getInput('WHEN_TRUE')
      ?.connection?.connect(
        parseValueExpression(
          workspace,
          ternary.whenTrue,
          ctx
        ).outputConnection!
      );
    block
      .getInput('WHEN_FALSE')
      ?.connection?.connect(
        parseValueExpression(
          workspace,
          ternary.whenFalse,
          ctx
        ).outputConnection!
      );
    return block;
  }

  const knownExpression =
    parseKnownExpression(
      workspace,
      trimmed,
      ctx
    );
  if (knownExpression) {
    return knownExpression;
  }

  if (trimmed === 'HIGH' || trimmed === 'LOW') {
    const block = newBlock(workspace, 'arduino_state_constant');
    block.setFieldValue(trimmed, 'STATE');
    return block;
  }

  const orParts = splitTopLevel(trimmed, '||');
  if (orParts) {
    const block = newBlock(workspace, 'logic_operation');
    block.setFieldValue('OR', 'OP');
    block.getInput('A')?.connection?.connect(parseValueExpression(workspace, orParts[0], ctx).outputConnection!);
    block.getInput('B')?.connection?.connect(parseValueExpression(workspace, orParts[1], ctx).outputConnection!);
    return block;
  }

  const andParts = splitTopLevel(trimmed, '&&');
  if (andParts) {
    const block = newBlock(workspace, 'logic_operation');
    block.setFieldValue('AND', 'OP');
    block.getInput('A')?.connection?.connect(parseValueExpression(workspace, andParts[0], ctx).outputConnection!);
    block.getInput('B')?.connection?.connect(parseValueExpression(workspace, andParts[1], ctx).outputConnection!);
    return block;
  }

  if (trimmed.startsWith('!')) {
    const block = newBlock(workspace, 'logic_negate');
    block.getInput('BOOL')?.connection?.connect(parseValueExpression(workspace, trimmed.slice(1), ctx).outputConnection!);
    return block;
  }

  const compareMatch = trimmed.match(/^(.+?)\s*(==|!=|<=|>=|<|>)\s*(.+)$/);
  if (compareMatch) {
    const map: Record<string, string> = {
      '==': 'EQ',
      '!=': 'NEQ',
      '<': 'LT',
      '<=': 'LTE',
      '>': 'GT',
      '>=': 'GTE'
    };
    const block = newBlock(workspace, 'logic_compare');
    block.setFieldValue(map[compareMatch[2]] ?? 'EQ', 'OP');
    block.getInput('A')?.connection?.connect(parseValueExpression(workspace, compareMatch[1], ctx).outputConnection!);
    block.getInput('B')?.connection?.connect(parseValueExpression(workspace, compareMatch[3], ctx).outputConnection!);
    return block;
  }

  for (const [separator, op] of [
    ['+', 'ADD'],
    ['-', 'MINUS'],
    ['*', 'MULTIPLY'],
    ['/', 'DIVIDE']
  ] as const) {
    const parts = splitTopLevel(trimmed, separator);
    if (parts) {
      const block = newBlock(workspace, 'math_arithmetic');
      block.setFieldValue(op, 'OP');
      block.getInput('A')?.connection?.connect(parseValueExpression(workspace, parts[0], ctx).outputConnection!);
      block.getInput('B')?.connection?.connect(parseValueExpression(workspace, parts[1], ctx).outputConnection!);
      return block;
    }
  }

  const moduloParts = splitTopLevel(trimmed, '%');
  if (moduloParts) {
    const block = newBlock(workspace, 'math_modulo');
    block.getInput('DIVIDEND')?.connection?.connect(parseValueExpression(workspace, moduloParts[0], ctx).outputConnection!);
    block.getInput('DIVISOR')?.connection?.connect(parseValueExpression(workspace, moduloParts[1], ctx).outputConnection!);
    return block;
  }

  const analogRead = trimmed.match(/^analogRead\(([^)]+)\)$/);
  if (analogRead) {
    const block = newBlock(workspace, 'arduino_analog_read');
    block.setFieldValue(resolvePinToken(analogRead[1], ctx), 'PIN');
    return block;
  }

  if (
    trimmed === 'getDistance()' &&
    ctx.robotConfig
  ) {
    return newBlock(
      workspace,
      'arduino_robot_distance'
    );
  }

  const constrain = trimmed.match(/^constrain\((.+)\)$/);
  if (constrain) {
    const args = splitArgs(constrain[1]);
    if (args[0]) {
      return parseValueExpression(
        workspace,
        args[0],
        ctx
      );
    }
  }

  const digitalRead = trimmed.match(/^digitalRead\(([^)]+)\)$/);
  if (digitalRead) {
    const block = newBlock(workspace, 'arduino_digital_read');
    block.setFieldValue(resolvePinToken(digitalRead[1], ctx), 'PIN');
    return block;
  }

  if (/^(true|false)$/i.test(trimmed)) {
    const block = newBlock(workspace, 'logic_boolean');
    block.setFieldValue(trimmed.toLowerCase() === 'true' ? 'TRUE' : 'FALSE', 'BOOL');
    return block;
  }

  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return numberBlock(workspace, trimmed);
  }

  if (/^".*"$|^'.*'$/.test(trimmed)) {
    const unwrapped = stripQuotes(trimmed);

    const recoveredKnownExpression =
      parseKnownExpression(
        workspace,
        unwrapped,
        ctx
      );

    if (recoveredKnownExpression) {
      ctx.diagnostics.push(
        `Recovered quoted expression as block: ${unwrapped}`
      );
      return recoveredKnownExpression;
    }

    if (
      isFunctionLikeExpression(
        unwrapped
      )
    ) {
      ctx.diagnostics.push(
        `Recovered quoted expression as code: ${unwrapped}`
      );
      return rawExpressionBlock(
        workspace,
        unwrapped
      );
    }

    return textBlock(workspace, trimmed);
  }

  if (
    isFunctionLikeExpression(
      trimmed
    )
  ) {
    const helperMatch = trimmed.match(
      /^([A-Za-z_][A-Za-z0-9_\.]*)\((.*)\)$/
    );

    if (helperMatch) {
      const block = newBlock(
        workspace,
        'arduino_function_call_value'
      );
      block.setFieldValue(
        helperMatch[1],
        'NAME'
      );
      block.setFieldValue(
        helperMatch[2].trim(),
        'ARGS'
      );
      return block;
    }

    return rawExpressionBlock(workspace, trimmed);
  }

  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)) {
    return variableBlock(workspace, trimmed);
  }

  ctx.diagnostics.push(`Unsupported Arduino expression: ${trimmed}`);
  return rawExpressionBlock(workspace, trimmed);
}

function parseSimpleStatement(
  workspace: Blockly.WorkspaceSvg,
  statement: string,
  ctx: ParseContext
): Blockly.BlockSvg | null {
  const line = statement.trim().replace(/;$/, '');
  if (!line) return null;

  const returnValue = line.match(/^return\s+(.+?);?$/);
  if (returnValue) {
    const block = newBlock(workspace, 'arduino_return_value');
    block.getInput('VALUE')?.connection?.connect(
      parseValueExpression(workspace, returnValue[1].trim().replace(/;$/, ''), ctx).outputConnection!
    );
    return block;
  }

  if (line === 'return') {
    return newBlock(
      workspace,
      'arduino_return_statement'
    );
  }

  if (line === 'break') {
    return newBlock(
      workspace,
      'arduino_break_statement'
    );
  }

  if (line === 'continue') {
    return newBlock(
      workspace,
      'arduino_continue_statement'
    );
  }

  const staticConst = line.match(
    /^(?:static\s+)?const\s+(?:unsigned\s+long|long|int|float|double|bool|String)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/
  );
  if (staticConst) {
    ctx.constants.set(
      staticConst[1].trim(),
      staticConst[2].trim()
    );
    const block = newBlock(
      workspace,
      'arduino_define_alias'
    );
    block.setFieldValue(
      staticConst[1].trim(),
      'NAME'
    );
    block.setFieldValue(
      staticConst[2].trim(),
      'VALUE'
    );
    return block;
  }

  const hardwareAlias = line.match(
    /^(?:static\s+)?(?:const\s+)?(?:byte|char|int|long|uint8_t|uint16_t)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(A\d+|\d+)$/i
  );
  if (
    hardwareAlias &&
    /(?:pin|led|trig|echo|relay|buzzer|servo|button|sensor|sda|scl)$/i.test(
      hardwareAlias[1]
    )
  ) {
    ctx.constants.set(
      hardwareAlias[1].trim(),
      hardwareAlias[2].trim()
    );
    const block = newBlock(
      workspace,
      'arduino_define_alias'
    );
    block.setFieldValue(
      hardwareAlias[1].trim(),
      'NAME'
    );
    block.setFieldValue(
      hardwareAlias[2].trim(),
      'VALUE'
    );
    return block;
  }

  const enumValue = line.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(-?\d+)\s*,?$/
  );
  if (enumValue) {
    const block = newBlock(
      workspace,
      'arduino_define_alias'
    );
    block.setFieldValue(
      enumValue[1].trim(),
      'NAME'
    );
    block.setFieldValue(
      enumValue[2].trim(),
      'VALUE'
    );
    return block;
  }

  if (/^enum\s+[A-Za-z_][A-Za-z0-9_]*\s*\{/.test(line)) {
    return commentStatementBlock(
      workspace,
      line
    );
  }

  if (
    /^pinMode\(LED_BUILTIN,\s*OUTPUT\)$/.test(
      line
    )
  ) {
    return null;
  }

  const pinMode = line.match(/^pinMode\(([^,]+),\s*([A-Z_]+)\)$/);
  if (pinMode) {
    const block = newBlock(workspace, 'arduino_pin_mode');
    block.setFieldValue(resolvePinToken(pinMode[1], ctx), 'PIN');
    block.setFieldValue(pinMode[2].trim(), 'MODE');
    return block;
  }

  const digitalWrite = line.match(/^digitalWrite\(([^,]+),\s*([A-Z_]+)\)$/);
  if (digitalWrite) {
    if (
      digitalWrite[1].trim() ===
      'LED_BUILTIN'
    ) {
      const block = newBlock(
        workspace,
        'arduino_led_builtin'
      );
      block.setFieldValue(
        digitalWrite[2].trim(),
        'STATE'
      );
      return block;
    }

    const block = newBlock(workspace, 'arduino_digital_write');
    block.setFieldValue(resolvePinToken(digitalWrite[1], ctx), 'PIN');
    block.setFieldValue(digitalWrite[2].trim(), 'STATE');
    return block;
  }

  const analogWrite = line.match(/^analogWrite\(([^,]+),\s*(.+)\)$/);
  if (analogWrite) {
    const block = newBlock(workspace, 'arduino_pwm_write');
    block.setFieldValue(resolvePinToken(analogWrite[1], ctx), 'PIN');
    block.getInput('VALUE')?.connection?.connect(parseValueExpression(workspace, analogWrite[2], ctx).outputConnection!);
    return block;
  }

  const delay = line.match(/^delay\(([^)]+)\)$/);
  if (delay) {
    const block = newBlock(workspace, 'arduino_delay');
    block.setFieldValue(delay[1].trim(), 'MS');
    return block;
  }

  const serialBegin = line.match(/^Serial\.begin\(([^)]+)\)$/);
  if (serialBegin) {
    const block = newBlock(workspace, 'arduino_serial_begin');
    block.setFieldValue(serialBegin[1].trim(), 'BAUD');
    return block;
  }

  const serialPrint = line.match(/^Serial\.(print|println)\((.+)\)$/);
  if (serialPrint) {
    if (/^".*"$|^'.*'$/.test(serialPrint[2].trim())) {
      const block = newBlock(workspace, serialPrint[1] === 'print' ? 'arduino_serial_print_inline' : 'arduino_serial_println');
      block.setFieldValue(stripQuotes(serialPrint[2]), 'TEXT');
      return block;
    }
    const block = newBlock(workspace, 'arduino_serial_print_value');
    block.getInput('VALUE')?.connection?.connect(parseValueExpression(workspace, serialPrint[2], ctx).outputConnection!);
    return block;
  }

  const tone = line.match(/^tone\(([^,]+),\s*([^,]+)(?:,\s*([^)]+))?\)$/);
  if (tone) {
    const block = newBlock(workspace, 'arduino_buzzer_tone');
    block.setFieldValue(resolvePinToken(tone[1], ctx), 'PIN');
    block.setFieldValue((tone[3] ?? '200').trim(), 'DURATION');
    block.getInput('FREQUENCY')?.connection?.connect(parseValueExpression(workspace, tone[2], ctx).outputConnection!);
    return block;
  }

  const noTone = line.match(/^noTone\(([^)]+)\)$/);
  if (noTone) {
    const block = newBlock(workspace, 'arduino_buzzer_stop');
    block.setFieldValue(resolvePinToken(noTone[1], ctx), 'PIN');
    return block;
  }

  const attach = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\.attach\(([^)]+)\)$/);
  if (attach) {
    ctx.servoPins.set(
      attach[1],
      resolvePinToken(
        attach[2],
        ctx
      )
    );
    const block = newBlock(
      workspace,
      'arduino_servo_attach_pin'
    );
    block.setFieldValue(
      attach[1].trim(),
      'NAME'
    );
    block.setFieldValue(
      resolvePinToken(
        attach[2],
        ctx
      ),
      'PIN'
    );
    return block;
  }

  const servoWrite = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\.write\((.+)\)$/);
  if (servoWrite && !['EEPROM', 'Serial', 'display', 'superblocksOled'].includes(servoWrite[1])) {
    const pin = ctx.servoPins.get(servoWrite[1]);
    if (!pin) {
      ctx.diagnostics.push(`Servo ${servoWrite[1]} is used before attach().`);
      return null;
    }
    const block = newBlock(workspace, 'arduino_servo_write_named');
    block.setFieldValue(servoWrite[1], 'NAME');
    block.setFieldValue(pin, 'PIN');
    block.getInput('ANGLE')?.connection?.connect(parseValueExpression(workspace, servoWrite[2], ctx).outputConnection!);
    return block;
  }

  const robotAction = line.match(
    /^(moveForward|stopMoving|turnLeft|turnRight)\(\)$/
  );
  if (robotAction && ctx.robotConfig) {
    const block = newBlock(
      workspace,
      'arduino_robot_action'
    );
    const actionMap: Record<string, string> = {
      moveForward: 'FORWARD',
      stopMoving: 'STOP',
      turnLeft: 'LEFT',
      turnRight: 'RIGHT'
    };
    block.setFieldValue(
      actionMap[robotAction[1]] ?? 'FORWARD',
      'ACTION'
    );
    return block;
  }

  const afMotor = line.match(
    /^AF_DCMotor\s+([A-Za-z_][A-Za-z0-9_]*)\(([^)]+)\)$/
  );
  if (afMotor) {
    const block = newBlock(
      workspace,
      'arduino_afmotor_declare'
    );
    block.setFieldValue(
      afMotor[1].trim(),
      'NAME'
    );
    block.setFieldValue(
      afMotor[2].trim(),
      'PORT'
    );
    return block;
  }

  const defineNumber = line.match(
    /^#define\s+([A-Za-z_][A-Za-z0-9_]*)\s+(.+)$/
  );
  if (defineNumber) {
    ctx.constants.set(
      defineNumber[1].trim(),
      defineNumber[2].trim()
    );
    const block = newBlock(
      workspace,
      'arduino_define_alias'
    );
    block.setFieldValue(
      defineNumber[1].trim(),
      'NAME'
    );
    block.setFieldValue(
      defineNumber[2].trim(),
      'VALUE'
    );
    return block;
  }

  const wifiBegin = line.match(
    /^WiFi\.begin\((.+)\)$/
  );
  if (wifiBegin) {
    const args = splitArgs(
      wifiBegin[1]
    );
    if (args.length >= 2) {
      const block = newBlock(
        workspace,
        'arduino_wifi_connect'
      );
      block.setFieldValue(
        stripQuotes(resolveConstant(args[0], ctx)),
        'SSID'
      );
      block.setFieldValue(
        stripQuotes(resolveConstant(args[1], ctx)),
        'PASSWORD'
      );
      return block;
    }
  }

  if (/^display\.clearDisplay\(\)$/.test(line)) {
    return newBlock(workspace, 'arduino_oled_clear');
  }

  const displayPrint = line.match(/^display\.println\((.+)\)$/);
  if (displayPrint) {
    const block = newBlock(workspace, 'arduino_oled_print');
    block.setFieldValue('0', 'X');
    block.setFieldValue('0', 'Y');
    block.setFieldValue('1', 'SIZE');
    block.getInput('TEXT')?.connection?.connect(
      parseValueExpression(workspace, displayPrint[1], ctx).outputConnection!
    );
    return block;
  }

  if (
    /^WiFi\.disconnect\(true\)$/.test(line)
  ) {
    return newBlock(
      workspace,
      'arduino_wifi_disconnect'
    );
  }

  if (
    /^superblocksInitEsp32Cam\(\)$/.test(
      line
    )
  ) {
    return newBlock(
      workspace,
      'arduino_esp32cam_begin'
    );
  }

  if (
    /^superblocksStartCamServer\(\)$/.test(
      line
    )
  ) {
    return newBlock(
      workspace,
      'arduino_esp32cam_stream_server'
    );
  }

  const sendCameraFrame = line.match(
    /^Serial\.println\(superblocksSendCameraFrame\((.+)\)\)$/
  );
  if (sendCameraFrame) {
    const args = splitArgs(
      sendCameraFrame[1]
    );
    if (args.length >= 1) {
      const block = newBlock(
        workspace,
        'arduino_esp32cam_capture_post'
      );
      block.setFieldValue(
        stripQuotes(args[0]),
        'URL'
      );
      block
        .getInput('PROMPT')
        ?.connection?.connect(
          parseValueExpression(
            workspace,
            args[1] ?? '""',
            ctx
          ).outputConnection!
        );
      return block;
    }
  }

  const variableAssign = line.match(/^(?:(?:unsigned\s+long)|uint8_t|int|bool|float|long|double|String)?\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
  if (variableAssign) {
    return setVariableBlock(
      workspace,
      variableAssign[1],
      parseValueExpression(workspace, variableAssign[2], ctx)
    );
  }

  const increment = line.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\s*(\+\+|--)$/
  );
  if (increment) {
    return changeVariableBlock(
      workspace,
      increment[1],
      parseValueExpression(
        workspace,
        increment[2] === '++'
          ? '1'
          : '-1',
        ctx
      )
    );
  }

  const compoundAssign = line.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\s*(\+=|-=)\s*(.+)$/
  );
  if (compoundAssign) {
    if (
      compoundAssign[2] === '+=' &&
      !/^".*"$|^'.*'$/.test(
        compoundAssign[3].trim()
      )
    ) {
      return changeVariableBlock(
        workspace,
        compoundAssign[1],
        parseValueExpression(
          workspace,
          compoundAssign[3],
          ctx
        )
      );
    }

    const expression =
      compoundAssign[2] === '-='
        ? `${compoundAssign[1]} - (${compoundAssign[3]})`
        : `${compoundAssign[1]} + (${compoundAssign[3]})`;

    return setVariableBlock(
      workspace,
      compoundAssign[1],
      parseValueExpression(
        workspace,
        expression,
        ctx
      )
    );
  }

  const variableDeclare = line.match(/^((?:unsigned\s+long)|uint8_t|int|bool|float|long|double|String)\s+([A-Za-z_][A-Za-z0-9_]*)$/);
  if (variableDeclare) {
    const fallback =
      variableDeclare[1] === 'bool'
        ? 'false'
        : variableDeclare[1] === 'String'
          ? '""'
          : '0';
    return setVariableBlock(
      workspace,
      variableDeclare[2],
      parseValueExpression(workspace, fallback, ctx)
    );
  }

  const variableDeclareList = line.match(
    /^((?:unsigned\s+long)|uint8_t|int|bool|float|long|double|String)\s+(.+)$/
  );
  if (
    variableDeclareList &&
    variableDeclareList[2].includes(',')
  ) {
    const names = variableDeclareList[2]
      .split(',')
      .map(name => name.trim())
      .filter(Boolean);

    const fallback =
      variableDeclareList[1] ===
      'bool'
        ? 'false'
        : variableDeclareList[1] ===
            'String'
          ? '""'
          : '0';

    const [firstName, ...rest] = names;
    if (!firstName) {
      return null;
    }

    const firstBlock =
      setVariableBlock(
        workspace,
        firstName,
        parseValueExpression(
          workspace,
          fallback,
          ctx
        )
      );
    let current = firstBlock;

    for (const name of rest) {
      const nextBlock =
        setVariableBlock(
          workspace,
          name,
          parseValueExpression(
            workspace,
            fallback,
            ctx
          )
        );
      current.nextConnection?.connect(
        nextBlock.previousConnection!
      );
      current = nextBlock;
    }

    return firstBlock;
  }

  const inlineIfAction = line.match(
    /^if\s*\((.*?)\)\s*(.+)$/
  );
  if (inlineIfAction) {
    const block = newBlock(
      workspace,
      'arduino_if_else'
    );
    block
      .getInput('CONDITION')
      ?.connection?.connect(
        parseValueExpression(
          workspace,
          inlineIfAction[1],
          ctx
        ).outputConnection!
      );
    const child = parseSimpleStatement(
      workspace,
      inlineIfAction[2],
      ctx
    );
    if (child) {
      block
        .getInput('DO')
        ?.connection?.connect(
          child.previousConnection!
        );
    }
    return block;
  }

  const eepromWrite = line.match(
    /^EEPROM\.write\((\d+),\s*(.+)\)$/
  );
  if (eepromWrite) {
    const block = newBlock(
      workspace,
      'arduino_eeprom_write'
    );
    block.setFieldValue(
      eepromWrite[1],
      'ADDRESS'
    );
    block
      .getInput('VALUE')
      ?.connection?.connect(
        parseValueExpression(
          workspace,
          eepromWrite[2],
          ctx
        ).outputConnection!
      );
    return block;
  }

  const i2cWrite = line.match(
    /^superblocksI2CWrite\((.+)\)$/
  );
  if (i2cWrite) {
    const args = splitArgs(
      i2cWrite[1]
    );
    if (args.length >= 2) {
      const block = newBlock(
        workspace,
        'arduino_i2c_write_byte'
      );
      block.setFieldValue(
        args[0].trim(),
        'ADDRESS'
      );
      block
        .getInput('VALUE')
        ?.connection?.connect(
          parseValueExpression(
            workspace,
            args[1],
            ctx
          ).outputConnection!
        );
      return block;
    }
  }

  const rtcAdjust = line.match(
    /^([A-Za-z_][A-Za-z0-9_]*)\.adjust\(DateTime\((\d+),\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\)\)$/
  );
  if (rtcAdjust) {
    if (ctx.rtcName === null) {
      ctx.rtcName = rtcAdjust[1];
    }
    const block = newBlock(
      workspace,
      'arduino_rtc_set'
    );
    // Groups: [1]=name, [2]=year, [3]=month, [4]=day, [5]=hour, [6]=minute, [7]=second
    block.setFieldValue(rtcAdjust[4], 'DAY');
    block.setFieldValue(rtcAdjust[3], 'MONTH');
    block.setFieldValue(rtcAdjust[2], 'YEAR');
    block.setFieldValue(rtcAdjust[5], 'HOUR');
    block.setFieldValue(rtcAdjust[6], 'MINUTE');
    block.setFieldValue(rtcAdjust[7], 'SECOND');
    return block;
  }

  if (
    /^analogSetPinAttenuation\((\d+),\s*(ADC_[A-Za-z0-9_]+)\)$/.test(
      line
    )
  ) {
    const match = line.match(
      /^analogSetPinAttenuation\((\d+),\s*(ADC_[A-Za-z0-9_]+)\)$/
    );
    if (match) {
      const block = newBlock(
        workspace,
        'arduino_esp32_adc_attenuation'
      );
      block.setFieldValue(match[1], 'PIN');
      block.setFieldValue(match[2], 'ATTEN');
      return block;
    }
  }

  if (line === 'superblocksOled.display()') {
    return null;
  }

  if (line === 'superblocksOled.clearDisplay()') {
    return newBlock(workspace, 'arduino_oled_clear');
  }

  if (line === 'superblocksRtc.begin()') {
    return null;
  }

  const oledPrintAt = line.match(
    /^superblocksOledPrintAt\((\d+),\s*(\d+),\s*(\d+),\s*(.+)\)$/
  );
  if (oledPrintAt) {
    const block = newBlock(
      workspace,
      'arduino_oled_print'
    );
    block.setFieldValue(oledPrintAt[1], 'X');
    block.setFieldValue(oledPrintAt[2], 'Y');
    block.setFieldValue(oledPrintAt[3], 'SIZE');
    block.getInput('TEXT')?.connection?.connect(
      parseValueExpression(workspace, oledPrintAt[4], ctx).outputConnection!
    );
    return block;
  }

  const oledLine = line.match(
    /^superblocksOled\.drawLine\((.+)\)$/
  );
  if (oledLine) {
    const args = splitArgs(oledLine[1]);
    if (args.length >= 4) {
      const block = newBlock(workspace, 'arduino_oled_line');
      block.getInput('X1')?.connection?.connect(parseValueExpression(workspace, args[0], ctx).outputConnection!);
      block.getInput('Y1')?.connection?.connect(parseValueExpression(workspace, args[1], ctx).outputConnection!);
      block.getInput('X2')?.connection?.connect(parseValueExpression(workspace, args[2], ctx).outputConnection!);
      block.getInput('Y2')?.connection?.connect(parseValueExpression(workspace, args[3], ctx).outputConnection!);
      return block;
    }
  }

  const oledRect = line.match(
    /^superblocksOled\.(drawRect|fillRect)\((.+)\)$/
  );
  if (oledRect) {
    const args = splitArgs(oledRect[2]);
    if (args.length >= 4) {
      const block = newBlock(workspace, 'arduino_oled_rect');
      block.setFieldValue(
        oledRect[1] === 'fillRect' ? 'FILLED' : 'OUTLINE',
        'MODE'
      );
      block.getInput('X')?.connection?.connect(parseValueExpression(workspace, args[0], ctx).outputConnection!);
      block.getInput('Y')?.connection?.connect(parseValueExpression(workspace, args[1], ctx).outputConnection!);
      block.getInput('W')?.connection?.connect(parseValueExpression(workspace, args[2], ctx).outputConnection!);
      block.getInput('H')?.connection?.connect(parseValueExpression(workspace, args[3], ctx).outputConnection!);
      return block;
    }
  }

  const oledCircle = line.match(
    /^superblocksOled\.(drawCircle|fillCircle)\((.+)\)$/
  );
  if (oledCircle) {
    const args = splitArgs(oledCircle[2]);
    if (args.length >= 3) {
      const block = newBlock(
        workspace,
        oledCircle[1] === 'fillCircle'
          ? 'arduino_oled_fill_circle'
          : 'arduino_oled_circle'
      );
      block.getInput('X')?.connection?.connect(parseValueExpression(workspace, args[0], ctx).outputConnection!);
      block.getInput('Y')?.connection?.connect(parseValueExpression(workspace, args[1], ctx).outputConnection!);
      block.getInput('RADIUS')?.connection?.connect(parseValueExpression(workspace, args[2], ctx).outputConnection!);
      return block;
    }
  }

  const oledPixel = line.match(
    /^superblocksOled\.drawPixel\((.+)\)$/
  );
  if (oledPixel) {
    const args = splitArgs(oledPixel[1]);
    if (args.length >= 2) {
      const block = newBlock(workspace, 'arduino_oled_pixel');
      block.getInput('X')?.connection?.connect(parseValueExpression(workspace, args[0], ctx).outputConnection!);
      block.getInput('Y')?.connection?.connect(parseValueExpression(workspace, args[1], ctx).outputConnection!);
      return block;
    }
  }

  const helperCall = line.match(
    /^([A-Za-z_][A-Za-z0-9_\.]*)\((.*)\)$/
  );
  if (helperCall) {
    const block = newBlock(
      workspace,
      'arduino_function_call_statement'
    );
    block.setFieldValue(
      helperCall[1],
      'NAME'
    );
    block.setFieldValue(
      helperCall[2].trim(),
      'ARGS'
    );
    return block;
  }

  ctx.diagnostics.push(`Unsupported Arduino statement: ${line}`);
  return rawStatementBlock(workspace, line);
}

function parseStatements(
  workspace: Blockly.WorkspaceSvg,
  lines: string[],
  startIndex: number,
  ctx: ParseContext
): {
  blocks: Blockly.BlockSvg[];
  index: number;
} {
  const blocks: Blockly.BlockSvg[] = [];
  let index = startIndex;

  while (index < lines.length) {
    const line = lines[index].trim();

    if (!line) {
      index += 1;
      continue;
    }

    if (line === '}') {
      return { blocks, index: index + 1 };
    }

    const whileMatch =
      line.match(
        /^while\s*\((.+)\)\s*\{$/
      );
    if (whileMatch) {
      const conditionText =
        whileMatch[1].trim();
      const whileBranch =
        parseStatements(
          workspace,
          lines,
          index + 1,
          ctx
        );
      index = whileBranch.index;

      const isWifiWaitLoop =
        conditionText ===
          'WiFi.status() != WL_CONNECTED';

      if (isWifiWaitLoop) {
        ctx.diagnostics.push(
          'Collapsed Arduino WiFi connection wait loop into the WiFi connect block.'
        );
        const block = newBlock(
          workspace,
          'arduino_wifi_wait_connected'
        );
        block.setFieldValue('15000', 'TIMEOUT');
        blocks.push(block);
        continue;
      }

      const block = newBlock(
        workspace,
        'controls_whileUntil'
      );
      block.setFieldValue(
        'WHILE',
        'MODE'
      );
      block
        .getInput('BOOL')
        ?.connection?.connect(
          parseValueExpression(
            workspace,
            conditionText,
            ctx
          ).outputConnection!
        );
      connectStatements(
        block,
        'DO',
        whileBranch.blocks
      );
      blocks.push(block);
      continue;
    }

    const ifMatch = line.match(/^if\s*\((.+)\)\s*\{$/);
    if (ifMatch) {
      const conditionText =
        ifMatch[1].trim();

      const attachedGuard =
        conditionText.match(
          /^!\s*([A-Za-z_][A-Za-z0-9_]*)\.attached\(\)$/
        );

      if (attachedGuard) {
        const guardBranch = parseStatements(
          workspace,
          lines,
          index + 1,
          ctx
        );
        index = guardBranch.index;

        if (
          index < lines.length &&
          lines[index].trim() ===
            'else {'
        ) {
          const elseBranch = parseStatements(
            workspace,
            lines,
            index + 1,
            ctx
          );
          index = elseBranch.index;
        }

        ctx.diagnostics.push(
          `Collapsed generated servo attach guard for ${attachedGuard[1]}.`
        );
        continue;
      }

      const block = newBlock(workspace, 'arduino_if_else');
      block.getInput('CONDITION')?.connection?.connect(parseValueExpression(workspace, conditionText, ctx).outputConnection!);
      const thenBranch = parseStatements(workspace, lines, index + 1, ctx);
      if (!thenBranch.blocks.length) {
        thenBranch.blocks.push(
          commentStatementBlock(
            workspace,
            'then branch is empty in source code'
          )
        );
        ctx.diagnostics.push(
          `Recovered an empty then branch from Arduino condition: ${conditionText}`
        );
      }
      index = thenBranch.index;
      let elseBlocks: Blockly.BlockSvg[] = [];

      if (index < lines.length && /^else if\s*\((.+)\)\s*\{$/.test(lines[index].trim())) {
        const nested = parseStatements(workspace, [`${lines[index].trim().replace(/^else\s+/, '')}`, ...lines.slice(index + 1)], 0, ctx);
        if (!nested.blocks.length) {
          nested.blocks.push(
            commentStatementBlock(
              workspace,
              'else-if branch is empty in source code'
            )
          );
          ctx.diagnostics.push(
            `Recovered an empty else-if branch from Arduino condition: ${lines[index].trim()}`
          );
        }
        elseBlocks = nested.blocks;
        index += nested.index;
      } else if (index < lines.length && lines[index].trim() === 'else {') {
        const elseBranch = parseStatements(workspace, lines, index + 1, ctx);
        if (!elseBranch.blocks.length) {
          elseBranch.blocks.push(
            commentStatementBlock(
              workspace,
              'else branch is empty in source code'
            )
          );
          ctx.diagnostics.push(
            'Recovered an empty else branch from Arduino code.'
          );
        }
        elseBlocks = elseBranch.blocks;
        index = elseBranch.index;
      }

      if (
        !thenBranch.blocks.length &&
        !elseBlocks.length &&
        isDegeneratePlaceholderCondition(
          conditionText
        )
      ) {
        ctx.diagnostics.push(
          `Dropped placeholder conditional during Arduino sync: if (${conditionText})`
        );
        continue;
      }

      connectStatements(
        block,
        'DO',
        thenBranch.blocks
      );

      if (elseBlocks.length) {
        connectStatements(
          block,
          'ELSE',
          elseBlocks
        );
      }

      blocks.push(block);
      continue;
    }

    const forMatch = line.match(/^for\s*\(\s*(?:int\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^;]+);\s*\1\s*(<=|<|>=|>)\s*([^;]+);\s*\1\s*(\+\+|--|\+=\s*[^)]+|-= \s*[^)]+|-=\\s*[^)]+)\s*\)\s*\{$/);
    if (forMatch) {
      const block = newBlock(workspace, 'controls_for');
      const variable =
        workspace.getVariableMap().getVariable(forMatch[1], '') ??
        workspace.createVariable(forMatch[1], '');
      block.getField('VAR')?.setValue(variable.getId());
      block.getInput('FROM')?.connection?.connect(parseValueExpression(workspace, forMatch[2], ctx).outputConnection!);

      const comparator = forMatch[3];
      const rawEnd = forMatch[4].trim();
      const stepToken = forMatch[5].replace(/\s+/g, '');
      let stepValue = '1';

      if (stepToken === '++') stepValue = '1';
      else if (stepToken === '--') stepValue = '-1';
      else if (stepToken.startsWith('+=')) stepValue = stepToken.slice(2);
      else if (stepToken.startsWith('-=')) stepValue = `-${stepToken.slice(2)}`;

      let toExpression = rawEnd;
      const numericEnd = Number(rawEnd);
      const numericStep = Number(stepValue);
      if (!Number.isNaN(numericEnd) && !Number.isNaN(numericStep)) {
        if (comparator === '<') {
          toExpression = String(numericEnd - 1);
        } else if (comparator === '>') {
          toExpression = String(numericEnd + 1);
        }
      } else {
        if (comparator === '<') toExpression = `(${rawEnd}) - 1`;
        if (comparator === '>') toExpression = `(${rawEnd}) + 1`;
      }

      block.getInput('TO')?.connection?.connect(parseValueExpression(workspace, toExpression, ctx).outputConnection!);
      block.getInput('BY')?.connection?.connect(parseValueExpression(workspace, stepValue, ctx).outputConnection!);
      const branch = parseStatements(workspace, lines, index + 1, ctx);
      if (!branch.blocks.length) {
        branch.blocks.push(
          commentStatementBlock(
            workspace,
            'loop body is empty in source code'
          )
        );
        ctx.diagnostics.push(
          `Recovered an empty loop body for Arduino for-loop: ${line}`
        );
      }
      connectStatements(
        block,
        'DO',
        branch.blocks
      );
      blocks.push(block);
      index = branch.index;
      continue;
    }

    const simple = parseSimpleStatement(workspace, line, ctx);
    if (simple) {
      blocks.push(simple);
    }
    index += 1;
  }

  return { blocks, index };
}

function collapseMultilineCodeLines(
  lines: string[]
): string[] {
  const collapsed: string[] = [];
  let buffer = '';
  let parenDepth = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }

    if (!buffer) {
      buffer = trimmed;
    } else {
      buffer += ` ${trimmed}`;
    }

    parenDepth +=
      (trimmed.match(/\(/g) ?? []).length -
      (trimmed.match(/\)/g) ?? []).length;

    const endsStatement =
      /[;{}]$/.test(trimmed);

    if (parenDepth <= 0 && endsStatement) {
      collapsed.push(buffer);
      buffer = '';
      parenDepth = 0;
    }
  }

  if (buffer) {
    collapsed.push(buffer);
  }

  return collapsed;
}

function extractFunctionBody(
  source: string,
  name: 'setup' | 'loop'
): string[] {
  const matcher = new RegExp(`void\\s+${name}\\s*\\([^)]*\\)\\s*\\{`, 'm');
  const match = matcher.exec(source);
  if (!match) {
    return [];
  }

  let index = match.index + match[0].length;
  let depth = 1;
  let body = '';
  let quote = '';
  let lineComment = false;
  let blockComment = false;

  while (index < source.length && depth > 0) {
    const character = source[index];
    const next = source[index + 1];
    const previous = source[index - 1];

    if (lineComment) {
      if (character === '\n') {
        lineComment = false;
      }
    } else if (blockComment) {
      if (character === '*' && next === '/') {
        blockComment = false;
        if (depth > 0) body += `${character}${next}`;
        index += 2;
        continue;
      }
    } else if (quote) {
      if (character === quote && previous !== '\\') {
        quote = '';
      }
    } else if (character === '/' && next === '/') {
      lineComment = true;
    } else if (character === '/' && next === '*') {
      blockComment = true;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === '{') {
      depth += 1;
    } else if (character === '}') {
      depth -= 1;
    }

    if (depth > 0) body += character;
    index += 1;
  }

  const lines = body
    .replace(/\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\}\s*else if/g, '}\nelse if')
    .replace(/\}\s*else\s*\{/g, '}\nelse {')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);

  return collapseMultilineCodeLines(lines);
}

function collectServoPins(
  source: string
): Map<string, string> {
  const servoPins = new Map<string, string>();
  const attachRegex = /([A-Za-z_][A-Za-z0-9_]*)\.attach\(([^)]+)\)\s*;/g;
  let match: RegExpExecArray | null = null;

  while ((match = attachRegex.exec(source))) {
    servoPins.set(match[1], match[2].trim());
  }

  return servoPins;
}

function collectConstants(
  source: string
): Map<string, string> {
  const constants = new Map<string, string>();
  const defineRegex =
    /^#define\s+([A-Za-z_][A-Za-z0-9_]*)\s+(.+)$/gm;
  let match: RegExpExecArray | null = null;

  while (
    (match = defineRegex.exec(source))
  ) {
    constants.set(
      match[1].trim(),
      match[2].trim()
    );
  }

  const stringConstantRegex =
    /\b(?:const\s+)?(?:char\s*\*|String)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\[\])?\s*=\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*;/g;
  while ((match = stringConstantRegex.exec(source))) {
    constants.set(match[1].trim(), match[2].trim());
  }

  return constants;
}

function detectRobotConfig(
  source: string,
  servoPins: Map<string, string>,
  constants: Map<string, string>
): RobotConfig | null {
  const hasDriveMotors =
    /AF_DCMotor\s+motor1\s*\(\s*1\s*\)\s*;/.test(
      source
    ) &&
    /AF_DCMotor\s+motor2\s*\(\s*2\s*\)\s*;/.test(
      source
    ) &&
    /AF_DCMotor\s+motor3\s*\(\s*3\s*\)\s*;/.test(
      source
    ) &&
    /AF_DCMotor\s+motor4\s*\(\s*4\s*\)\s*;/.test(
      source
    );

  if (!hasDriveMotors) {
    return null;
  }

  const trigPin =
    constants.get('trigPin') ??
    constants.get('TRIG_PIN');
  const echoPin =
    constants.get('echoPin') ??
    constants.get('ECHO_PIN');
  const servoPin =
    constants.get(
      Array.from(servoPins.values())[0] ?? ''
    ) ??
    Array.from(servoPins.values())[0];

  if (
    !trigPin ||
    !echoPin ||
    !servoPin
  ) {
    return null;
  }

  const speedMatch =
    source.match(
      /moveForward\s*\(\)\s*\{[\s\S]*?motor1\.setSpeed\(([^)]+)\)/
    );

  return {
    servoPin,
    trigPin,
    echoPin,
    speed:
      speedMatch?.[1].trim() ??
      '200'
  };
}

function isRobotConfigLine(
  text: string,
  ctx: ParseContext
): boolean {
  if (!ctx.robotConfig) {
    return false;
  }

  const trimmed = text.trim();

  return (
    /^AF_DCMotor\s+motor[1-4]\s*\([1-4]\)$/.test(
      trimmed
    ) ||
    /^#define\s+(trigPin|echoPin|TRIG_PIN|ECHO_PIN)\s+/.test(
      trimmed
    ) ||
    /^(long|int)\s+duration$/.test(
      trimmed
    ) ||
    /^(long|int)\s+distance$/.test(
      trimmed
    ) ||
    /^int\s+leftDistance\s*,\s*rightDistance\s*,\s*centerDistance$/.test(
      trimmed
    )
  );
}

function extractTopLevelStatements(
  source: string
): GlobalStatement[] {
  const cleaned = source
    .replace(/\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const lines = cleaned.split('\n');
  const statements: GlobalStatement[] = [];
  let depth = 0;
  let helperBuffer: string[] = [];
  let helperDepth = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (helperBuffer.length > 0) {
      if (trimmed) {
        helperBuffer.push(trimmed);
      }

      for (const character of rawLine) {
        if (character === '{') {
          helperDepth += 1;
        } else if (character === '}') {
          helperDepth -= 1;
        }
      }

      if (helperDepth <= 0) {
        statements.push({
          kind: 'helper',
          text: helperBuffer.join('\n')
        });
        helperBuffer = [];
        helperDepth = 0;
      }

      continue;
    }

    if (depth === 0) {
      if (
        /^#include\b/.test(trimmed) ||
        /^BLYNK_WRITE\s*\(/.test(trimmed) ||
        /^Servo\s+[A-Za-z_][A-Za-z0-9_]*\s*;?$/.test(trimmed)
      ) {
        // Ignore library includes and object declarations already inferred elsewhere.
      } else if (
        /^(?:void|int|long|float|double|bool|String)\s+[A-Za-z_][A-Za-z0-9_]*\s*\([^;]*\)\s*\{?$/.test(trimmed) &&
        !/^void\s+(setup|loop)\s*\(/.test(trimmed)
      ) {
        helperBuffer = trimmed ? [trimmed] : [];
        helperDepth = (rawLine.match(/\{/g) ?? []).length - (rawLine.match(/\}/g) ?? []).length;
        if (helperDepth <= 0) {
          statements.push({
            kind: 'helper',
            text: helperBuffer.join('\n')
          });
          helperBuffer = [];
          helperDepth = 0;
        }
      } else if (
        trimmed &&
        !/^void\s+(setup|loop)\s*\(/.test(trimmed) &&
        trimmed !== '{' &&
        trimmed !== '}'
      ) {
        statements.push({
          kind: 'line',
          text: trimmed.replace(/;$/, '')
        });
      }
    }

    for (const character of rawLine) {
      if (character === '{') depth += 1;
      if (character === '}') depth -= 1;
    }
  }

  return statements;
}

function extractHelperSources(source: string): string[] {
  const helpers: string[] = [];
  const header = /\b(?:void|int|long|float|double|bool|String)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^)]*\)\s*\{/g;
  let match: RegExpExecArray | null = null;

  while ((match = header.exec(source))) {
    const name = match[1];
    if (name === 'setup' || name === 'loop') {
      continue;
    }

    let depth = 1;
    let index = header.lastIndex;
    let quote = '';

    while (index < source.length && depth > 0) {
      const character = source[index];
      const previous = source[index - 1];

      if (quote) {
        if (character === quote && previous !== '\\') {
          quote = '';
        }
      } else if (character === '"' || character === "'") {
        quote = character;
      } else if (character === '{') {
        depth += 1;
      } else if (character === '}') {
        depth -= 1;
      }

      index += 1;
    }

    if (depth === 0) {
      helpers.push(source.slice(match.index, index).trim());
      header.lastIndex = index;
    }
  }

  return helpers;
}

function helperBodyLines(
  helperSource: string
): string[] {
  const lines = helperSource
    .replace(/\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\}\s*else if/g, '}\nelse if')
    .replace(/\}\s*else\s*\{/g, '}\nelse {')
    .replace(/\bif\s*\(([^)]*)\)\s*return\s+([^;]+);/g, 'if ($1) {\nreturn $2;\n}')
    .replace(/\belse if\s*\(([^)]*)\)\s*return\s+([^;]+);/g, 'else if ($1) {\nreturn $2;\n}')
    .replace(/\belse\s+return\s+([^;]+);/g, 'else {\nreturn $1;\n}')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);

  return collapseMultilineCodeLines(lines);
}

function requiresRawHelperPreservation(
  helperSource: string
): boolean {
  return /\b(?:switch|case|default|WebServer|server\.|WiFi\.|ledcWrite|ledcSetup|ledcAttachPin|send_P)\b/.test(
    helperSource
  );
}

function parseHelperDefinition(
  workspace: Blockly.WorkspaceSvg,
  helperSource: string,
  ctx: ParseContext,
  sourceLine: number
): Blockly.BlockSvg {
  if (requiresRawHelperPreservation(helperSource)) {
    const name = helperSource.match(/[A-Za-z_][A-Za-z0-9_]*\s*\(/)?.[0] ?? 'unsupportedHelper';
    ctx.diagnostics.push(
      `Preserved advanced helper ${name} from source line ${sourceLine} as raw Arduino source; Python support is not available yet.`
    );
    return rawFunctionBlock(workspace, name.replace(/\s*\($/, ''), helperSource, sourceLine);
  }

  const helperMatch =
    helperSource.match(
      /^(void|int|long|float|double|bool|String)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*\{([\s\S]*)\}$/
    );

  if (!helperMatch) {
    const name = helperSource.match(/[A-Za-z_][A-Za-z0-9_]*\s*\(/)?.[0] ?? 'unsupportedHelper';
    ctx.diagnostics.push(
      `Preserved unsupported helper ${name} from source line ${sourceLine} as a raw Arduino block.`
    );
    return rawFunctionBlock(workspace, name.replace(/\s*\($/, ''), helperSource, sourceLine);
  }

  const returnType =
    helperMatch[1];
  const name = helperMatch[2];
  const args = helperMatch[3].trim();
  const bodySource =
    helperMatch[4].trim();
  const lines =
    helperBodyLines(bodySource);

  let returnExpression =
    '0';
  let statementLines = lines;

  if (returnType !== 'void') {
    let returnIndex = -1;
    for (
      let index = lines.length - 1;
      index >= 0;
      index -= 1
    ) {
      if (
        /^return\s+/.test(
          lines[index]
        )
      ) {
        returnIndex = index;
        break;
      }
    }

    if (returnIndex >= 0) {
      returnExpression =
        lines[returnIndex]
          .replace(/^return\s+/, '')
          .replace(/;$/, '')
          .trim() || '0';
      statementLines =
        lines.filter(
          (_, index) =>
            index !== returnIndex
        );
    }
  }

  const block = newBlock(
    workspace,
    returnType === 'void'
      ? 'arduino_function_definition_void'
      : 'arduino_function_definition_value'
  );
  block.setFieldValue(name, 'NAME');
  block.setFieldValue(args, 'ARGS');

  const branch =
    parseStatements(
      workspace,
      statementLines,
      0,
      ctx
    );
  connectStatements(
    block,
    'DO',
    branch.blocks
  );

  if (returnType !== 'void') {
    block
      .getInput('RETURN')
      ?.connection?.connect(
        parseValueExpression(
          workspace,
          returnExpression,
          ctx
        ).outputConnection!
      );
  }

  return block;
}

const INTERNAL_GLOBAL_PATTERNS = [
  /^decode_results\s+\w+Results$/,
  /^RTC_DS3231\s+\w+$/,
  /^Adafruit_SSD1306\s+superblocksOled\([^)]*\)$/,
  /^WebServer\s+superblocksCamServer\(80\)$/,
  /^bool\s+superblocksCamServerStarted\s*=\s*false$/,
  /^const\s+byte\s+superblocksKeypadRows\w+\[\]\s*=\s*\{.*\}$/,
  /^const\s+byte\s+superblocksKeypadCols\w+\[\]\s*=\s*\{.*\}$/,
  /^char\s+superblocksKeypadKeys\w+\[4\]\[4\]\s*=\s*\{.*\}$/,
  /^Keypad\s+\w+\s*=\s*Keypad\(makeKeymap\([^)]*\),\s*\w+,\s*\w+,\s*4,\s*4\)$/,
  /^IRrecv\s+\w+\(\d+\)$/
];

function isInternalGlobalLine(
  text: string
): boolean {
  return INTERNAL_GLOBAL_PATTERNS.some(
    pattern => pattern.test(text)
  );
}

function collectKeypadConfigs(
  statements: GlobalStatement[],
  ctx: ParseContext
): KeypadConfig[] {
  const configs: KeypadConfig[] = [];
  const pending: Array<{
    name: string;
    rows: string;
    cols: string;
  }> = [];

  for (const statement of statements) {
    if (statement.kind !== 'line') {
      continue;
    }

    const declaration = statement.text.match(
      /^Keypad\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*Keypad\(makeKeymap\([^)]*\),\s*([A-Za-z_][A-Za-z0-9_]*),\s*([A-Za-z_][A-Za-z0-9_]*),\s*4,\s*4\)$/
    );
    if (declaration) {
      pending.push({
        name: declaration[1],
        rows: declaration[2],
        cols: declaration[3]
      });
    }
  }

  const rowArrays = new Map<string, string[]>();
  const colArrays = new Map<string, string[]>();

  for (const statement of statements) {
    if (statement.kind !== 'line') {
      continue;
    }
    const rows = statement.text.match(
      /^const\s+byte\s+superblocksKeypadRows(\w+)\[\]\s*=\s*\{([^}]*)\}$/
    );
    if (rows) {
      rowArrays.set(
        rows[1],
        rows[2].split(',').map(value => value.trim())
      );
    }
    const cols = statement.text.match(
      /^const\s+byte\s+superblocksKeypadCols(\w+)\[\]\s*=\s*\{([^}]*)\}$/
    );
    if (cols) {
      colArrays.set(
        cols[1],
        cols[2].split(',').map(value => value.trim())
      );
    }
  }

  for (const item of pending) {
    const rows =
      rowArrays.get(item.rows) ??
      rowArrays.get(item.name) ??
      [];
    const cols =
      colArrays.get(item.cols) ??
      colArrays.get(item.name) ??
      [];
    if (rows.length === 4 && cols.length === 4) {
      configs.push({
        name: item.name,
        rows,
        cols
      });
      ctx.keypads.set(item.name, { rows, cols });
    }
  }

  return configs;
}

function collectIrReceivers(
  statements: GlobalStatement[],
  ctx: ParseContext
): Array<{ name: string; pin: string }> {
  const receivers: Array<{ name: string; pin: string }> = [];

  for (const statement of statements) {
    if (statement.kind !== 'line') {
      continue;
    }
    const receiver = statement.text.match(
      /^IRrecv\s+([A-Za-z_][A-Za-z0-9_]*)\((\d+)\)$/
    );
    if (receiver) {
      receivers.push({
        name: receiver[1],
        pin: receiver[2]
      });
      ctx.irReceivers.set(receiver[1], receiver[2]);
    }
  }

  return receivers;
}

function collectRtcName(
  statements: GlobalStatement[],
  ctx: ParseContext
): string | null {
  for (const statement of statements) {
    if (statement.kind !== 'line') {
      continue;
    }
    const rtc = statement.text.match(
      /^RTC_DS3231\s+([A-Za-z_][A-Za-z0-9_]*)$/
    );
    if (rtc) {
      ctx.rtcName = rtc[1];
      return rtc[1];
    }
  }
  return null;
}

function collectInterruptConfigs(
  setupLines: string[]
): InterruptConfig[] {
  const configs: InterruptConfig[] = [];

  for (const line of setupLines) {
    const match = line.match(
      /^attachInterrupt\(digitalPinToInterrupt\((\d+)\),\s*([A-Za-z_][A-Za-z0-9_]*),\s*([A-Z]+)\)\s*;?$/
    );
    if (match) {
      configs.push({
        pin: match[1],
        handler: match[2],
        mode: match[3]
      });
    }
  }

  return configs;
}

function keypadSetupBlock(
  workspace: Blockly.WorkspaceSvg,
  config: KeypadConfig
): Blockly.BlockSvg {
  const block = newBlock(
    workspace,
    'arduino_keypad_setup'
  );
  block.setFieldValue(config.name, 'NAME');
  const rowFields = ['ROW1', 'ROW2', 'ROW3', 'ROW4'] as const;
  const colFields = ['COL1', 'COL2', 'COL3', 'COL4'] as const;
  rowFields.forEach((field, index) => {
    block.setFieldValue(config.rows[index] ?? '0', field);
  });
  colFields.forEach((field, index) => {
    block.setFieldValue(config.cols[index] ?? '0', field);
  });
  return block;
}

export function loadArduinoIntoWorkspace(
  workspace: Blockly.WorkspaceSvg,
  source: string,
  syntaxNodes: ArduinoSyntaxNode[] = []
): string[] {
  const previousWorkspace = Blockly.serialization.workspaces.save(workspace);
  try {
  const diagnostics: string[] = [];
  const servoPins = collectServoPins(
    source
  );
  const constants = collectConstants(
    source
  );
  for (const [name, value] of collectHardwareAliases(source)) {
    if (!constants.has(name)) {
      constants.set(name, value);
    }
  }
  const ctx: ParseContext = {
    diagnostics,
    servoPins,
    constants,
    robotConfig: detectRobotConfig(
      source,
      servoPins,
      constants
    ),
    keypads: new Map<string, { rows: string[]; cols: string[] }>(),
    irReceivers: new Map<string, string>(),
    rtcName: null
  };

  const setupLines = extractFunctionBody(source, 'setup');
  const loopLines = extractFunctionBody(source, 'loop');
  const topLevelStatements =
    extractTopLevelStatements(source);

  const keypadConfigs =
    collectKeypadConfigs(
      topLevelStatements,
      ctx
    );
  const irReceivers =
    collectIrReceivers(
      topLevelStatements,
      ctx
    );
  const rtcName =
    collectRtcName(
      topLevelStatements,
      ctx
    );

  Blockly.Events.disable();
  workspace.clear();
  Blockly.Events.enable();

  const topLevelBlocks =
    topLevelStatements
      .filter(
        statement =>
          statement.kind === 'line' &&
          !isRobotConfigLine(
            statement.text,
            ctx
          ) &&
          !isInternalGlobalLine(
            statement.text
          )
      )
      .map(statement =>
        parseSimpleStatement(
          workspace,
          statement.text,
          ctx
        )
      )
      .filter(
        (
          block
        ): block is Blockly.BlockSvg =>
          Boolean(block)
      );

  const document = parseArduinoDocument(source);
  const treeFunctions = syntaxNodes
    .filter(node => node.type === 'function_definition')
    .map(node => {
      const sourceText = source.slice(node.startIndex, node.endIndex);
      const known = document.functions.find(item => item.start === node.startIndex);
      const header = sourceText.match(/(?:^|\n)\s*([^\s(]+(?:\s+[^\s(]+)*)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
      return known ?? {
        name: header?.[2] ?? 'unsupportedHelper',
        returnType: header?.[1]?.trim() ?? 'unknown',
        parameters: '',
        source: sourceText,
        start: node.startIndex,
        end: node.endIndex,
        line: node.startLine
      };
    });
  const helperFunctions = (treeFunctions.length ? treeFunctions : document.functions)
    .filter(functionModel => functionModel.name !== 'setup' && functionModel.name !== 'loop')
    .filter(
      functionModel =>
        !(
          ctx.robotConfig &&
          /^(?:int|long)\s+getDistance\s*\(/.test(functionModel.source)
          )
        )
    .filter(
      functionModel =>
        !/^superblocks/.test(
          functionModel.name
        )
    );

  const helperBlocks =
    helperFunctions
      .filter(
        functionModel => Boolean(functionModel.source.trim())
      )
      .map(functionModel =>
        parseHelperDefinition(
          workspace,
          functionModel.source,
          ctx,
          functionModel.line
        )
      );

  const treeSections = syntaxNodes
    .filter(node => node.type === 'struct_specifier' || node.type === 'class_specifier')
    .map(node => {
      const sourceText = source.slice(node.startIndex, node.endIndex);
      const match = sourceText.match(/\b(class|struct)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      return {
        kind: (match?.[1] === 'class' ? 'class' : 'struct') as 'class' | 'struct',
        name: match?.[2] ?? 'CustomType',
        source: sourceText,
        line: node.startLine
      };
    });
  const preservedGlobalBlocks = (treeSections.length ? treeSections : document.preservedSections).map(section => {
    diagnostics.push(
      `Preserved ${section.kind} ${section.name} from source line ${section.line} as a raw Arduino block.`
    );
    return rawGlobalBlock(
      workspace,
      section.kind,
      section.name,
      section.source,
      section.line
    );
  });
  const macroBlocks = document.functionMacros.map(macro => {
    diagnostics.push(
      `Preserved function-style macro ${macro.name} from source line ${macro.line} as a raw Arduino block.`
    );
    return rawGlobalBlock(
      workspace,
      'source',
      macro.name,
      macro.source,
      macro.line
    );
  });
  const callbackBlocks = document.callbacks.map(callback => {
    const bodyMatch = callback.source.match(/\{([\s\S]*)\}$/);
    if (callback.macro === 'BLYNK_WRITE' && /^V\d+$/i.test(callback.channel) && bodyMatch) {
      const block = newBlock(workspace, 'arduino_blynk_write');
      block.setFieldValue(callback.channel.toUpperCase(), 'PIN');
      const branch = parseStatements(workspace, helperBodyLines(bodyMatch[1]), 0, ctx);
      connectStatements(block, 'DO', branch.blocks);
      diagnostics.push(`Recovered BLYNK_WRITE(${callback.channel}) callback from source line ${callback.line}.`);
      return block;
    }
    const name = `${callback.macro}_${callback.channel}`.replace(/[^A-Za-z0-9_]/g, '_');
    diagnostics.push(`Preserved ${callback.macro}(${callback.channel}) callback from source line ${callback.line} as raw Arduino source.`);
    return rawGlobalBlock(workspace, 'source', name, callback.source, callback.line);
  });

  const interruptConfigs =
    collectInterruptConfigs(
      setupLines
    );

  const librarySetupBlocks: Blockly.BlockSvg[] = [];

  for (const config of keypadConfigs) {
    librarySetupBlocks.push(
      keypadSetupBlock(
        workspace,
        config
      )
    );
    diagnostics.push(
      `Recovered ${config.name} keypad block with 4x4 layout.`
    );
  }

  for (const receiver of irReceivers) {
    const block = newBlock(
      workspace,
      'arduino_ir_begin'
    );
    block.setFieldValue(
      receiver.name,
      'NAME'
    );
    block.setFieldValue(
      receiver.pin,
      'PIN'
    );
    librarySetupBlocks.push(block);
    diagnostics.push(
      `Recovered ${receiver.name} IR receiver block on pin ${receiver.pin}.`
    );
  }

  if (rtcName) {
    librarySetupBlocks.push(
      newBlock(
        workspace,
        'arduino_rtc_begin'
      )
    );
    diagnostics.push(
      'Recovered DS3231 real-time clock block.'
    );
  }

  const interruptBlocks: Blockly.BlockSvg[] = [];
  for (const config of interruptConfigs) {
    const handler = document.functions.find(
      functionModel =>
        functionModel.name === config.handler
    );
    if (!handler) {
      continue;
    }
    const bodyMatch =
      handler.source.match(
        /\{([\s\S]*)\}$/
      );
    const bodyLines =
      bodyMatch
        ? helperBodyLines(bodyMatch[1])
        : [];
    const block = newBlock(
      workspace,
      'arduino_interrupt_set'
    );
    block.setFieldValue(
      config.pin,
      'PIN'
    );
    block.setFieldValue(
      config.mode,
      'MODE'
    );
    const branch = parseStatements(
      workspace,
      bodyLines,
      0,
      ctx
    );
    connectStatements(
      block,
      'DO',
      branch.blocks
    );
    interruptBlocks.push(block);
    diagnostics.push(
      `Recovered interrupt handler for pin ${config.pin} (${config.mode}).`
    );
  }

  const filteredSetupLines: string[] = [];
  const seenSetupLines = new Set<string>();
  let previousWasOledInit = false;
  for (const line of setupLines) {
    const trimmed = line.trim();
    if (
      /^attachInterrupt\(digitalPinToInterrupt/.test(trimmed) ||
      /^EEPROM\.begin\(512\)\s*;?$/.test(trimmed) ||
      /^superblocksOled\.begin\(SSD1306_SWITCHCAPVCC,\s*0x3C\)\s*;?$/.test(trimmed) ||
      (
        /^Wire\.begin\(\)\s*;?$/.test(trimmed) &&
        (/superblocksI2C(Write|ReadI2CByte)/.test(source) || /superblocksOled/.test(source) || /superblocksRtc/.test(source))
      )
    ) {
      previousWasOledInit =
        /^superblocksOled\.begin/.test(trimmed);
      continue;
    }
    if (
      /^superblocksOled\.clearDisplay\(\)\s*;?$/.test(
        trimmed
      ) &&
      previousWasOledInit
    ) {
      previousWasOledInit = false;
      continue;
    }
    previousWasOledInit =
      /^superblocksOled\.begin/.test(trimmed);
    if (seenSetupLines.has(trimmed)) {
      continue;
    }
    seenSetupLines.add(trimmed);
    filteredSetupLines.push(line);
  }

  const setupBranch = parseStatements(workspace, filteredSetupLines, 0, ctx);
  const loopBranch = parseStatements(workspace, loopLines, 0, ctx);

  Blockly.Events.disable();
  try {
    const setup = initialise(workspace.newBlock('arduino_setup'), 60, 60);
    const loop = initialise(workspace.newBlock('arduino_loop'), 620, 60);
    const configBlocks = ctx.robotConfig
      ? [
          robotConfigBlock(
            workspace,
            ctx.robotConfig,
            ctx
          )
        ]
      : [];
    connectStatements(setup, 'DO', [...configBlocks, ...librarySetupBlocks, ...interruptBlocks, ...topLevelBlocks, ...setupBranch.blocks]);
    connectStatements(loop, 'DO', loopBranch.blocks);

    const moveTo = (
      block: Blockly.BlockSvg,
      x: number,
      y: number
    ) => {
      const position = block.getRelativeToSurfaceXY();
      block.moveBy(x - position.x, y - position.y);
    };
    const stackBounds = (root: Blockly.BlockSvg) => {
      const blocks = root.getDescendants(false) as Blockly.BlockSvg[];
      return blocks.reduce(
        (bounds, block) => {
          const position = block.getRelativeToSurfaceXY();
          const size = block.getHeightWidth();
          return {
            left: Math.min(bounds.left, position.x),
            top: Math.min(bounds.top, position.y),
            right: Math.max(bounds.right, position.x + size.width),
            bottom: Math.max(bounds.bottom, position.y + size.height)
          };
        },
        {
          left: Number.POSITIVE_INFINITY,
          top: Number.POSITIVE_INFINITY,
          right: Number.NEGATIVE_INFINITY,
          bottom: Number.NEGATIVE_INFINITY
        }
      );
    };
    const setupBounds = stackBounds(setup);
    const loopX = Math.max(620, setupBounds.right + 180);
    moveTo(loop, loopX, 60);

    const helperX = 60;
    let helperY = setupBounds.bottom + 120;
    for (const helperBlock of [...helperBlocks, ...preservedGlobalBlocks, ...macroBlocks, ...callbackBlocks]) {
      moveTo(helperBlock, helperX, helperY);
      helperY = stackBounds(helperBlock).bottom + 80;
    }
  } finally {
    Blockly.Events.enable();
  }

  if (!setupLines.length && !loopLines.length) {
    diagnostics.push('Could not find Arduino setup()/loop() blocks to sync.');
  }

  if (helperBlocks.length) {
    diagnostics.push(
      `Recovered ${helperBlocks.length} helper function block${helperBlocks.length === 1 ? '' : 's'} from Arduino code.`
    );
  }

  cleanupUnusedVariables(workspace);

  return diagnostics;
  } catch (error) {
    Blockly.Events.disable();
    try {
      workspace.clear();
      Blockly.serialization.workspaces.load(previousWorkspace, workspace);
    } finally {
      Blockly.Events.enable();
    }

    return [
      `Import failed safely: ${error instanceof Error ? error.message : 'Unknown conversion error'}`
    ];
  }
}
