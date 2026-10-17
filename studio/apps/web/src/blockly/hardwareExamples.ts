import * as Blockly from 'blockly';

export type HardwareExample = {
  id: string;
  name: string;
  description: string;
  category: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
  boards: string[];
  hardware: string[];
  concepts: string[];
  wiring: string[];
  requiredLibraries: string[];
  verificationStatus: string;
  expectedOutput: string;
  load: (workspace: Blockly.WorkspaceSvg) => void;
};

function exampleMetadata(id: string): Pick<HardwareExample, 'wiring' | 'requiredLibraries' | 'verificationStatus'> {
  const base: Pick<HardwareExample, 'wiring' | 'requiredLibraries' | 'verificationStatus'> = {
    wiring: ['Use the pin labels shown in the loaded Blocks workspace.', 'Connect all module and board grounds together.'],
    requiredLibraries: [],
    verificationStatus: 'Block model checked. Verify wiring and compile on the selected board before classroom use.'
  };

  const byId: Record<string, Partial<Pick<HardwareExample, 'wiring' | 'requiredLibraries' | 'verificationStatus'>>> = {
    'button-led': { wiring: ['Button: pin 2 to GND using INPUT_PULLUP.', 'LED: pin 13 through a resistor to GND.'] },
    'water-bridge': { wiring: ['Water sensor signal: A0.', 'Servos and LED use the pins configured in Blocks; power servos from a suitable external supply.'], requiredLibraries: ['Servo'] },
    'buzzer-beep': { wiring: ['Buzzer signal: pin 8.', 'Connect buzzer GND to board GND.'] },
    'servo-sweep': { wiring: ['Servo signal: pin 9.', 'Use a suitable external 5V supply for the servo and share GND.'], requiredLibraries: ['Servo'] },
    'ultrasonic-serial': { wiring: ['HC-SR04 TRIG: pin 7.', 'HC-SR04 ECHO: pin 6.'] },
    'analog-led': { wiring: ['Analog sensor signal: A0.', 'LED: pin 13 through a resistor to GND.'] },
    'dht-serial': { wiring: ['DHT data: pin 2.', 'Use the DHT module power and ground pins for the selected board.'], requiredLibraries: ['DHT sensor library', 'Adafruit Unified Sensor'] },
    'lcd-hello': { wiring: ['I2C LCD: SDA and SCL pins for the selected board.', 'Use address 0x27 unless your module reports a different address.'], requiredLibraries: ['LiquidCrystal I2C'] },
    'oled-hello': { wiring: ['I2C OLED: SDA and SCL pins for the selected board.', 'Use address 0x3C unless your module reports a different address.'], requiredLibraries: ['Adafruit GFX Library', 'Adafruit SSD1306'] },
    'motor-forward': { wiring: ['Connect the L298N input pins and motor supply exactly as shown in Blocks.', 'Use a separate motor supply and share ground with the board.'] },
    'soil-relay-alert': { wiring: ['Soil sensor signal: A0.', 'Relay signal uses the pin configured in Blocks; use a relay module for loads.'] },
    'wifi-ip-serial': { wiring: ['ESP32 Wi-Fi uses its built-in radio.', 'Enter network credentials locally; do not share them in project files.'], requiredLibraries: ['WiFi'] },
    'http-get-serial': { wiring: ['ESP32 Wi-Fi uses its built-in radio.', 'Enter network credentials locally; do not share them in project files.'], requiredLibraries: ['WiFi', 'HTTPClient'] },
    'iot-send-analog': { wiring: ['Analog sensor: use an ESP32 ADC-capable pin configured in Blocks.', 'Enter endpoint and credentials locally.'], requiredLibraries: ['WiFi', 'HTTPClient'] },
    'ai-gateway-serial': { wiring: ['ESP32 Wi-Fi uses its built-in radio.', 'Enter gateway address and credentials locally.'], requiredLibraries: ['WiFi', 'HTTPClient'] },
    'esp32cam-ai-note': { wiring: ['Use the ESP32-CAM AI Thinker camera pin profile.', 'Supply stable 5V power and use an FTDI adapter only for flashing.'], requiredLibraries: ['esp32 camera core', 'WiFi'] },
    'esp32cam-vision-upload': { wiring: ['Use the ESP32-CAM AI Thinker camera pin profile.', 'Supply stable 5V power and configure the vision endpoint locally.'], requiredLibraries: ['esp32 camera core', 'WiFi', 'HTTPClient'] }
  };

  return { ...base, ...byId[id] };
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

function block(
  workspace: Blockly.WorkspaceSvg,
  type: string
): Blockly.BlockSvg {
  return initialise(
    workspace.newBlock(type)
  );
}

function numberValue(
  workspace: Blockly.WorkspaceSvg,
  value: number
): Blockly.BlockSvg {
  const valueBlock = block(
    workspace,
    'math_number'
  );

  valueBlock.setFieldValue(
    String(value),
    'NUM'
  );

  return valueBlock;
}

function variableValue(
  workspace: Blockly.WorkspaceSvg,
  name: string
): Blockly.BlockSvg {
  const variable =
    workspace.getVariableMap().getVariable(name, '') ??
    workspace.createVariable(name, '');

  const valueBlock = block(
    workspace,
    'variables_get'
  );

  valueBlock
    .getField('VAR')
    ?.setValue(variable.getId());

  return valueBlock;
}

function variableSet(
  workspace: Blockly.WorkspaceSvg,
  name: string,
  valueBlock: Blockly.BlockSvg
): Blockly.BlockSvg {
  const variable =
    workspace.getVariableMap().getVariable(name, '') ??
    workspace.createVariable(name, '');

  const setBlock = block(
    workspace,
    'variables_set'
  );

  setBlock
    .getField('VAR')
    ?.setValue(variable.getId());

  setBlock
    .getInput('VALUE')
    ?.connection?.connect(
      valueBlock.outputConnection!
    );

  return setBlock;
}

function connectStatements(
  parent: Blockly.BlockSvg,
  inputName: string,
  statements: Blockly.BlockSvg[]
): void {
  const first = statements[0];

  if (!first) {
    return;
  }

  parent
    .getInput(inputName)
    ?.connection
    ?.connect(first.previousConnection!);

  for (let index = 0; index < statements.length - 1; index += 1) {
    statements[index].nextConnection?.connect(
      statements[index + 1].previousConnection!
    );
  }
}

function loadExample(
  workspace: Blockly.WorkspaceSvg,
  build: (
    workspace: Blockly.WorkspaceSvg,
    setup: Blockly.BlockSvg,
    loop: Blockly.BlockSvg
  ) => void
): void {
  workspace.clear();

  Blockly.Events.setGroup(true);

  try {
    const setup = initialise(
      workspace.newBlock('arduino_setup'),
      40,
      40
    );

    const loop = initialise(
      workspace.newBlock('arduino_loop'),
      420,
      40
    );

    build(workspace, setup, loop);

    workspace.cleanUp();
  } finally {
    Blockly.Events.setGroup(false);
  }
}

function loadBlink(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, setup, loop) => {
      const pinMode = block(
        exampleWorkspace,
        'arduino_pin_mode'
      );
      pinMode.setFieldValue('13', 'PIN');
      pinMode.setFieldValue('OUTPUT', 'MODE');

      const blink = block(
        exampleWorkspace,
        'arduino_blink_pin'
      );
      blink.setFieldValue('13', 'PIN');
      blink.setFieldValue('1000', 'ON_MS');
      blink.setFieldValue('1000', 'OFF_MS');

      connectStatements(setup, 'DO', [pinMode]);
      connectStatements(loop, 'DO', [blink]);
    }
  );
}

function loadButtonLed(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, setup, loop) => {
      const ledPinMode = block(
        exampleWorkspace,
        'arduino_pin_mode'
      );
      ledPinMode.setFieldValue('13', 'PIN');
      ledPinMode.setFieldValue('OUTPUT', 'MODE');

      const buttonPinMode = block(
        exampleWorkspace,
        'arduino_pin_mode'
      );
      buttonPinMode.setFieldValue('2', 'PIN');
      buttonPinMode.setFieldValue('INPUT_PULLUP', 'MODE');

      const condition = block(
        exampleWorkspace,
        'arduino_button_pressed'
      );
      condition.setFieldValue('2', 'PIN');

      const ifElse = block(
        exampleWorkspace,
        'arduino_if_else'
      );

      const ledOn = block(
        exampleWorkspace,
        'arduino_digital_write'
      );
      ledOn.setFieldValue('13', 'PIN');
      ledOn.setFieldValue('HIGH', 'STATE');

      const ledOff = block(
        exampleWorkspace,
        'arduino_digital_write'
      );
      ledOff.setFieldValue('13', 'PIN');
      ledOff.setFieldValue('LOW', 'STATE');

      ifElse
        .getInput('CONDITION')
        ?.connection
        ?.connect(condition.outputConnection!);

      connectStatements(setup, 'DO', [
        ledPinMode,
        buttonPinMode
      ]);
      connectStatements(loop, 'DO', [ifElse]);
      connectStatements(ifElse, 'DO', [ledOn]);
      connectStatements(ifElse, 'ELSE', [ledOff]);
    }
  );
}

function loadBuzzerBeep(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, setup, loop) => {
      const pinMode = block(
        exampleWorkspace,
        'arduino_pin_mode'
      );
      pinMode.setFieldValue('8', 'PIN');
      pinMode.setFieldValue('OUTPUT', 'MODE');

      const tone = block(
        exampleWorkspace,
        'arduino_buzzer_tone'
      );
      tone.setFieldValue('8', 'PIN');
      tone.setFieldValue('200', 'DURATION');
      tone
        .getInput('FREQUENCY')
        ?.connection
        ?.connect(
          numberValue(exampleWorkspace, 440).outputConnection!
        );

      const wait = block(
        exampleWorkspace,
        'arduino_delay'
      );
      wait.setFieldValue('500', 'MS');

      const stop = block(
        exampleWorkspace,
        'arduino_buzzer_stop'
      );
      stop.setFieldValue('8', 'PIN');

      const quiet = block(
        exampleWorkspace,
        'arduino_delay'
      );
      quiet.setFieldValue('500', 'MS');

      connectStatements(setup, 'DO', [pinMode]);
      connectStatements(loop, 'DO', [
        tone,
        wait,
        stop,
        quiet
      ]);
    }
  );
}

function loadServoSweep(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, _setup, loop) => {
      const left = block(
        exampleWorkspace,
        'arduino_servo_write_pin'
      );
      left.setFieldValue('9', 'PIN');
      left
        .getInput('ANGLE')
        ?.connection
        ?.connect(
          numberValue(exampleWorkspace, 0).outputConnection!
        );

      const waitLeft = block(
        exampleWorkspace,
        'arduino_delay'
      );
      waitLeft.setFieldValue('700', 'MS');

      const middle = block(
        exampleWorkspace,
        'arduino_servo_write_pin'
      );
      middle.setFieldValue('9', 'PIN');
      middle
        .getInput('ANGLE')
        ?.connection
        ?.connect(
          numberValue(exampleWorkspace, 90).outputConnection!
        );

      const waitMiddle = block(
        exampleWorkspace,
        'arduino_delay'
      );
      waitMiddle.setFieldValue('700', 'MS');

      const right = block(
        exampleWorkspace,
        'arduino_servo_write_pin'
      );
      right.setFieldValue('9', 'PIN');
      right
        .getInput('ANGLE')
        ?.connection
        ?.connect(
          numberValue(exampleWorkspace, 180).outputConnection!
        );

      const waitRight = block(
        exampleWorkspace,
        'arduino_delay'
      );
      waitRight.setFieldValue('700', 'MS');

      connectStatements(loop, 'DO', [
        left,
        waitLeft,
        middle,
        waitMiddle,
        right,
        waitRight
      ]);
    }
  );
}

function loadUltrasonicSerial(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, setup, loop) => {
      const serial = block(
        exampleWorkspace,
        'arduino_serial_begin'
      );
      serial.setFieldValue('9600', 'BAUD');

      const printLabel = block(
        exampleWorkspace,
        'arduino_serial_println'
      );
      printLabel.setFieldValue('Distance cm:', 'TEXT');

      const printDistance = block(
        exampleWorkspace,
        'arduino_serial_print_value'
      );

      const distance = block(
        exampleWorkspace,
        'arduino_ultrasonic_cm'
      );
      distance.setFieldValue('7', 'TRIG');
      distance.setFieldValue('6', 'ECHO');

      printDistance
        .getInput('VALUE')
        ?.connection
        ?.connect(distance.outputConnection!);

      const wait = block(
        exampleWorkspace,
        'arduino_delay'
      );
      wait.setFieldValue('500', 'MS');

      connectStatements(setup, 'DO', [serial]);
      connectStatements(loop, 'DO', [
        printLabel,
        printDistance,
        wait
      ]);
    }
  );
}

function loadAnalogThresholdLed(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, setup, loop) => {
      const ledPinMode = block(
        exampleWorkspace,
        'arduino_pin_mode'
      );
      ledPinMode.setFieldValue('13', 'PIN');
      ledPinMode.setFieldValue('OUTPUT', 'MODE');

      const condition = block(
        exampleWorkspace,
        'arduino_analog_threshold'
      );
      condition.setFieldValue('A0', 'PIN');
      condition
        .getInput('VALUE')
        ?.connection
        ?.connect(
          numberValue(exampleWorkspace, 500).outputConnection!
        );

      const ifElse = block(
        exampleWorkspace,
        'arduino_if_else'
      );

      const ledOn = block(
        exampleWorkspace,
        'arduino_digital_write'
      );
      ledOn.setFieldValue('13', 'PIN');
      ledOn.setFieldValue('HIGH', 'STATE');

      const ledOff = block(
        exampleWorkspace,
        'arduino_digital_write'
      );
      ledOff.setFieldValue('13', 'PIN');
      ledOff.setFieldValue('LOW', 'STATE');

      ifElse
        .getInput('CONDITION')
        ?.connection
        ?.connect(condition.outputConnection!);

      connectStatements(setup, 'DO', [ledPinMode]);
      connectStatements(loop, 'DO', [ifElse]);
      connectStatements(ifElse, 'DO', [ledOn]);
      connectStatements(ifElse, 'ELSE', [ledOff]);
    }
  );
}

function loadDhtSerial(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, setup, loop) => {
      const serial = block(exampleWorkspace, 'arduino_serial_begin');
      serial.setFieldValue('9600', 'BAUD');

      const printTemp = block(exampleWorkspace, 'arduino_serial_print_value');
      const dhtTemp = block(exampleWorkspace, 'arduino_dht_read');
      dhtTemp.setFieldValue('2', 'PIN');
      dhtTemp.setFieldValue('DHT11', 'TYPE');
      dhtTemp.setFieldValue('TEMP_C', 'READING');
      printTemp.getInput('VALUE')?.connection?.connect(dhtTemp.outputConnection!);

      const wait = block(exampleWorkspace, 'arduino_delay');
      wait.setFieldValue('2000', 'MS');

      connectStatements(setup, 'DO', [serial]);
      connectStatements(loop, 'DO', [printTemp, wait]);
    }
  );
}

function loadLcdHello(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, _setup, loop) => {
      const lcd = block(exampleWorkspace, 'arduino_lcd_print');
      const text = block(exampleWorkspace, 'arduino_text');
      text.setFieldValue('Hello LCD', 'TEXT');
      lcd.getInput('TEXT')?.connection?.connect(text.outputConnection!);

      const wait = block(exampleWorkspace, 'arduino_delay');
      wait.setFieldValue('1000', 'MS');

      connectStatements(loop, 'DO', [lcd, wait]);
    }
  );
}

function loadOledHello(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, _setup, loop) => {
      const oled = block(exampleWorkspace, 'arduino_oled_print');
      const text = block(exampleWorkspace, 'arduino_text');
      text.setFieldValue('Hello OLED', 'TEXT');
      oled.getInput('TEXT')?.connection?.connect(text.outputConnection!);

      const wait = block(exampleWorkspace, 'arduino_delay');
      wait.setFieldValue('1000', 'MS');

      connectStatements(loop, 'DO', [oled, wait]);
    }
  );
}

function loadMotorForward(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, _setup, loop) => {
      const motor = block(exampleWorkspace, 'arduino_motor_l298n');
      motor.setFieldValue('7', 'IN1');
      motor.setFieldValue('8', 'IN2');
      motor.setFieldValue('9', 'ENA');
      motor.setFieldValue('FORWARD', 'DIR');
      motor.getInput('SPEED')?.connection?.connect(
        numberValue(exampleWorkspace, 180).outputConnection!
      );

      const wait = block(exampleWorkspace, 'arduino_delay');
      wait.setFieldValue('2000', 'MS');

      connectStatements(loop, 'DO', [motor, wait]);
    }
  );
}

function loadSoilRelayAlert(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, setup, loop) => {
      const relayMode = block(exampleWorkspace, 'arduino_pin_mode');
      relayMode.setFieldValue('8', 'PIN');
      relayMode.setFieldValue('OUTPUT', 'MODE');

      const condition = block(exampleWorkspace, 'arduino_analog_threshold');
      condition.setFieldValue('A0', 'PIN');
      condition.getInput('VALUE')?.connection?.connect(
        numberValue(exampleWorkspace, 500).outputConnection!
      );

      const ifElse = block(exampleWorkspace, 'arduino_if_else');
      ifElse.getInput('CONDITION')?.connection?.connect(condition.outputConnection!);

      const relayOn = block(exampleWorkspace, 'arduino_relay_set');
      relayOn.setFieldValue('8', 'PIN');
      relayOn.setFieldValue('HIGH', 'STATE');

      const relayOff = block(exampleWorkspace, 'arduino_relay_set');
      relayOff.setFieldValue('8', 'PIN');
      relayOff.setFieldValue('LOW', 'STATE');

      connectStatements(setup, 'DO', [relayMode]);
      connectStatements(loop, 'DO', [ifElse]);
      connectStatements(ifElse, 'DO', [relayOn]);
      connectStatements(ifElse, 'ELSE', [relayOff]);
    }
  );
}

function loadWifiIpSerial(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, setup, loop) => {
      const serial = block(exampleWorkspace, 'arduino_serial_begin');
      serial.setFieldValue('115200', 'BAUD');

      const wifi = block(exampleWorkspace, 'arduino_wifi_connect');

      const printIp = block(exampleWorkspace, 'arduino_serial_print_value');
      const ip = block(exampleWorkspace, 'arduino_wifi_local_ip');
      printIp.getInput('VALUE')?.connection?.connect(ip.outputConnection!);

      const wait = block(exampleWorkspace, 'arduino_delay');
      wait.setFieldValue('5000', 'MS');

      connectStatements(setup, 'DO', [serial, wifi]);
      connectStatements(loop, 'DO', [printIp, wait]);
    }
  );
}

function loadHttpGetSerial(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, setup, loop) => {
      const serial = block(exampleWorkspace, 'arduino_serial_begin');
      serial.setFieldValue('115200', 'BAUD');

      const wifi = block(exampleWorkspace, 'arduino_wifi_connect');

      const printResponse = block(exampleWorkspace, 'arduino_serial_print_value');
      const get = block(exampleWorkspace, 'arduino_http_get');
      get.setFieldValue('http://example.com', 'URL');
      printResponse.getInput('VALUE')?.connection?.connect(get.outputConnection!);

      const wait = block(exampleWorkspace, 'arduino_delay');
      wait.setFieldValue('10000', 'MS');

      connectStatements(setup, 'DO', [serial, wifi]);
      connectStatements(loop, 'DO', [printResponse, wait]);
    }
  );
}

function loadIotSendAnalog(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, setup, loop) => {
      const wifi = block(exampleWorkspace, 'arduino_wifi_connect');

      const send = block(exampleWorkspace, 'arduino_iot_send_value');
      send.setFieldValue('light', 'NAME');
      send.setFieldValue('http://example.com/data', 'URL');

      const sensor = block(exampleWorkspace, 'arduino_analog_read');
      sensor.setFieldValue('A0', 'PIN');
      send.getInput('VALUE')?.connection?.connect(sensor.outputConnection!);

      const wait = block(exampleWorkspace, 'arduino_delay');
      wait.setFieldValue('10000', 'MS');

      connectStatements(setup, 'DO', [wifi]);
      connectStatements(loop, 'DO', [send, wait]);
    }
  );
}

function loadAiGatewaySerial(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, setup, loop) => {
      const serial = block(exampleWorkspace, 'arduino_serial_begin');
      serial.setFieldValue('115200', 'BAUD');

      const wifi = block(exampleWorkspace, 'arduino_wifi_connect');

      const printResponse = block(exampleWorkspace, 'arduino_serial_print_value');
      const ask = block(exampleWorkspace, 'arduino_ai_ask');
      ask.setFieldValue('http://192.168.1.10:8788/ai', 'URL');

      const prompt = block(exampleWorkspace, 'arduino_text');
      prompt.setFieldValue('Summarize sensor status: normal', 'TEXT');
      ask.getInput('PROMPT')?.connection?.connect(prompt.outputConnection!);
      printResponse.getInput('VALUE')?.connection?.connect(ask.outputConnection!);

      const wait = block(exampleWorkspace, 'arduino_delay');
      wait.setFieldValue('15000', 'MS');

      connectStatements(setup, 'DO', [serial, wifi]);
      connectStatements(loop, 'DO', [printResponse, wait]);
    }
  );
}

function loadEsp32CamAiNote(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, setup, loop) => {
      const serial = block(exampleWorkspace, 'arduino_serial_begin');
      serial.setFieldValue('115200', 'BAUD');

      const wifi = block(exampleWorkspace, 'arduino_wifi_connect');

      const camera = block(exampleWorkspace, 'arduino_esp32cam_begin');

      const stream = block(exampleWorkspace, 'arduino_esp32cam_stream_server');

      const printIp = block(exampleWorkspace, 'arduino_serial_print_value');
      const ip = block(exampleWorkspace, 'arduino_wifi_local_ip');
      printIp.getInput('VALUE')?.connection?.connect(ip.outputConnection!);

      const note = block(exampleWorkspace, 'arduino_esp32cam_note');

      connectStatements(setup, 'DO', [serial, wifi, camera, stream]);
      connectStatements(loop, 'DO', [printIp, note]);
    }
  );
}

function loadEsp32CamVisionUpload(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, setup, loop) => {
      const serial = block(exampleWorkspace, 'arduino_serial_begin');
      serial.setFieldValue('115200', 'BAUD');

      const wifi = block(exampleWorkspace, 'arduino_wifi_connect');
      const camera = block(exampleWorkspace, 'arduino_esp32cam_begin');

      const upload = block(exampleWorkspace, 'arduino_esp32cam_capture_post');
      upload.setFieldValue('http://192.168.1.10:8788/vision', 'URL');

      const prompt = block(exampleWorkspace, 'arduino_text');
      prompt.setFieldValue('What objects are visible in this frame?', 'TEXT');
      upload.getInput('PROMPT')?.connection?.connect(prompt.outputConnection!);

      const wait = block(exampleWorkspace, 'arduino_delay');
      wait.setFieldValue('12000', 'MS');

      connectStatements(setup, 'DO', [serial, wifi, camera]);
      connectStatements(loop, 'DO', [upload, wait]);
    }
  );
}

function loadWaterBridge(
  workspace: Blockly.WorkspaceSvg
): void {
  loadExample(
    workspace,
    (exampleWorkspace, setup, loop) => {
      const ledMode = block(
        exampleWorkspace,
        'arduino_pin_mode'
      );
      ledMode.setFieldValue('7', 'PIN');
      ledMode.setFieldValue('OUTPUT', 'MODE');

      const threshold = variableSet(
        exampleWorkspace,
        'threshold',
        numberValue(exampleWorkspace, 400)
      );

      const bridgeRaised = variableSet(
        exampleWorkspace,
        'bridgeRaised',
        (() => {
          const boolBlock = block(
            exampleWorkspace,
            'logic_boolean'
          );
          boolBlock.setFieldValue(
            'FALSE',
            'BOOL'
          );
          return boolBlock;
        })()
      );

      const waterValue = variableSet(
        exampleWorkspace,
        'waterValue',
        (() => {
          const analog = block(
            exampleWorkspace,
            'arduino_analog_read'
          );
          analog.setFieldValue('A0', 'PIN');
          return analog;
        })()
      );

      const raiseCondition = block(
        exampleWorkspace,
        'logic_operation'
      );
      raiseCondition.setFieldValue(
        'AND',
        'OP'
      );

      const waterAbove = block(
        exampleWorkspace,
        'logic_compare'
      );
      waterAbove.setFieldValue('GT', 'OP');
      waterAbove
        .getInput('A')
        ?.connection?.connect(
          variableValue(
            exampleWorkspace,
            'waterValue'
          ).outputConnection!
        );
      waterAbove
        .getInput('B')
        ?.connection?.connect(
          variableValue(
            exampleWorkspace,
            'threshold'
          ).outputConnection!
        );

      const notRaised = block(
        exampleWorkspace,
        'logic_negate'
      );
      notRaised
        .getInput('BOOL')
        ?.connection?.connect(
          variableValue(
            exampleWorkspace,
            'bridgeRaised'
          ).outputConnection!
        );

      raiseCondition
        .getInput('A')
        ?.connection?.connect(
          waterAbove.outputConnection!
        );
      raiseCondition
        .getInput('B')
        ?.connection?.connect(
          notRaised.outputConnection!
        );

      const raiseIf = block(
        exampleWorkspace,
        'arduino_if_else'
      );
      raiseIf
        .getInput('CONDITION')
        ?.connection?.connect(
          raiseCondition.outputConnection!
        );

      const raiseLoop = block(
        exampleWorkspace,
        'controls_for'
      );
      const raisePos =
        exampleWorkspace
          .getVariableMap()
          .getVariable('pos', '') ??
        exampleWorkspace.createVariable(
          'pos',
          ''
        );
      raiseLoop
        .getField('VAR')
        ?.setValue(raisePos.getId());
      raiseLoop
        .getInput('FROM')
        ?.connection?.connect(
          numberValue(
            exampleWorkspace,
            20
          ).outputConnection!
        );
      raiseLoop
        .getInput('TO')
        ?.connection?.connect(
          numberValue(
            exampleWorkspace,
            100
          ).outputConnection!
        );
      raiseLoop
        .getInput('BY')
        ?.connection?.connect(
          numberValue(
            exampleWorkspace,
            1
          ).outputConnection!
        );

      const servoOne = block(
        exampleWorkspace,
        'arduino_servo_write_pin'
      );
      servoOne.setFieldValue('11', 'PIN');
      servoOne
        .getInput('ANGLE')
        ?.connection?.connect(
          variableValue(
            exampleWorkspace,
            'pos'
          ).outputConnection!
        );

      const servoTwo = block(
        exampleWorkspace,
        'arduino_servo_write_pin'
      );
      servoTwo.setFieldValue('10', 'PIN');
      servoTwo
        .getInput('ANGLE')
        ?.connection?.connect(
          variableValue(
            exampleWorkspace,
            'pos'
          ).outputConnection!
        );

      const servoDelay = block(
        exampleWorkspace,
        'arduino_delay'
      );
      servoDelay.setFieldValue(
        '25',
        'MS'
      );

      const redOn = block(
        exampleWorkspace,
        'arduino_digital_write'
      );
      redOn.setFieldValue('7', 'PIN');
      redOn.setFieldValue('HIGH', 'STATE');

      const raisedTrue = variableSet(
        exampleWorkspace,
        'bridgeRaised',
        (() => {
          const boolBlock = block(
            exampleWorkspace,
            'logic_boolean'
          );
          boolBlock.setFieldValue(
            'TRUE',
            'BOOL'
          );
          return boolBlock;
        })()
      );

      connectStatements(
        raiseLoop,
        'DO',
        [servoOne, servoTwo, servoDelay]
      );

      const lowerCondition = block(
        exampleWorkspace,
        'logic_operation'
      );
      lowerCondition.setFieldValue(
        'AND',
        'OP'
      );

      const waterLow = block(
        exampleWorkspace,
        'logic_compare'
      );
      waterLow.setFieldValue('LTE', 'OP');
      waterLow
        .getInput('A')
        ?.connection?.connect(
          variableValue(
            exampleWorkspace,
            'waterValue'
          ).outputConnection!
        );
      waterLow
        .getInput('B')
        ?.connection?.connect(
          variableValue(
            exampleWorkspace,
            'threshold'
          ).outputConnection!
        );

      lowerCondition
        .getInput('A')
        ?.connection?.connect(
          waterLow.outputConnection!
        );
      lowerCondition
        .getInput('B')
        ?.connection?.connect(
          variableValue(
            exampleWorkspace,
            'bridgeRaised'
          ).outputConnection!
        );

      const lowerIf = block(
        exampleWorkspace,
        'arduino_if_else'
      );
      lowerIf
        .getInput('CONDITION')
        ?.connection?.connect(
          lowerCondition.outputConnection!
        );

      const lowerLoop = block(
        exampleWorkspace,
        'controls_for'
      );
      lowerLoop
        .getField('VAR')
        ?.setValue(raisePos.getId());
      lowerLoop
        .getInput('FROM')
        ?.connection?.connect(
          numberValue(
            exampleWorkspace,
            100
          ).outputConnection!
        );
      lowerLoop
        .getInput('TO')
        ?.connection?.connect(
          numberValue(
            exampleWorkspace,
            20
          ).outputConnection!
        );
      lowerLoop
        .getInput('BY')
        ?.connection?.connect(
          numberValue(
            exampleWorkspace,
            -1
          ).outputConnection!
        );

      const lowerServoOne = block(
        exampleWorkspace,
        'arduino_servo_write_pin'
      );
      lowerServoOne.setFieldValue(
        '11',
        'PIN'
      );
      lowerServoOne
        .getInput('ANGLE')
        ?.connection?.connect(
          variableValue(
            exampleWorkspace,
            'pos'
          ).outputConnection!
        );

      const lowerServoTwo = block(
        exampleWorkspace,
        'arduino_servo_write_pin'
      );
      lowerServoTwo.setFieldValue(
        '10',
        'PIN'
      );
      lowerServoTwo
        .getInput('ANGLE')
        ?.connection?.connect(
          variableValue(
            exampleWorkspace,
            'pos'
          ).outputConnection!
        );

      const lowerDelay = block(
        exampleWorkspace,
        'arduino_delay'
      );
      lowerDelay.setFieldValue(
        '25',
        'MS'
      );

      const redOff = block(
        exampleWorkspace,
        'arduino_digital_write'
      );
      redOff.setFieldValue('7', 'PIN');
      redOff.setFieldValue('LOW', 'STATE');

      const raisedFalse = variableSet(
        exampleWorkspace,
        'bridgeRaised',
        (() => {
          const boolBlock = block(
            exampleWorkspace,
            'logic_boolean'
          );
          boolBlock.setFieldValue(
            'FALSE',
            'BOOL'
          );
          return boolBlock;
        })()
      );

      connectStatements(
        lowerLoop,
        'DO',
        [lowerServoOne, lowerServoTwo, lowerDelay]
      );

      connectStatements(
        setup,
        'DO',
        [ledMode, threshold, bridgeRaised]
      );
      connectStatements(
        loop,
        'DO',
        [waterValue, raiseIf, lowerIf]
      );
      connectStatements(
        raiseIf,
        'DO',
        [raiseLoop, redOn, raisedTrue]
      );
      connectStatements(
        raiseIf,
        'ELSE',
        []
      );
      connectStatements(
        lowerIf,
        'DO',
        [lowerLoop, redOff, raisedFalse]
      );
      connectStatements(
        lowerIf,
        'ELSE',
        []
      );
    }
  );
}

export const hardwareExamples: HardwareExample[] = ([
  {
    id: 'blink-led',
    name: 'Blink LED',
    description: 'Blink pin 13 once per second.',
    category: 'Basics',
    difficulty: 'Beginner',
    boards: ['uno', 'esp32'],
    hardware: ['LED on pin 13 or built-in LED'],
    concepts: ['digital output', 'delay', 'loop'],
    expectedOutput: 'The LED repeatedly turns on for one second and off for one second.',
    load: loadBlink
  },
  {
    id: 'button-led',
    name: 'Button controls LED',
    description: 'Use a pull-up button on pin 2 to control pin 13.',
    category: 'Basics',
    difficulty: 'Beginner',
    boards: ['uno', 'esp32'],
    hardware: ['push button', 'LED on pin 13'],
    concepts: ['input pull-up', 'if/else', 'digital output'],
    expectedOutput: 'Pressing the button turns the LED on. Releasing it turns the LED off.',
    load: loadButtonLed
  },
  {
    id: 'water-bridge',
    name: 'Water bridge alert',
    description: 'Raise two servos when the water sensor crosses the threshold and turn on a red warning LED.',
    category: 'Grade 6 Projects',
    difficulty: 'Advanced',
    boards: ['uno', 'esp32'],
    hardware: ['2 servo motors', 'water sensor on A0', 'red LED', 'bridge model'],
    concepts: ['variables', 'analog sensing', 'boolean state', 'servo sweep', 'if/else'],
    expectedOutput: 'The bridge raises when the water level gets high and lowers when the water level goes back down.',
    load: loadWaterBridge
  },
  {
    id: 'buzzer-beep',
    name: 'Buzzer beep',
    description: 'Play a repeating tone on pin 8.',
    category: 'Basics',
    difficulty: 'Beginner',
    boards: ['uno', 'esp32'],
    hardware: ['active or passive buzzer'],
    concepts: ['tone', 'timing', 'loop'],
    expectedOutput: 'The buzzer beeps every half second in a repeating pattern.',
    load: loadBuzzerBeep
  },
  {
    id: 'servo-sweep',
    name: 'Servo sweep',
    description: 'Move a servo on pin 9 between 0, 90, and 180 degrees.',
    category: 'Motion',
    difficulty: 'Intermediate',
    boards: ['uno', 'esp32'],
    hardware: ['servo motor'],
    concepts: ['PWM/servo control', 'position', 'timing'],
    expectedOutput: 'The servo sweeps left, middle, and right in sequence.',
    load: loadServoSweep
  },
  {
    id: 'ultrasonic-serial',
    name: 'Ultrasonic serial',
    description: 'Print HC-SR04 distance from trig 7 and echo 6.',
    category: 'Sensors',
    difficulty: 'Intermediate',
    boards: ['uno', 'esp32'],
    hardware: ['HC-SR04 ultrasonic sensor'],
    concepts: ['distance sensing', 'serial print', 'timing'],
    expectedOutput: 'Serial Monitor prints the measured distance in centimeters.',
    load: loadUltrasonicSerial
  },
  {
    id: 'analog-led',
    name: 'Analog sensor LED',
    description: 'Turn pin 13 on when A0 is above 500.',
    category: 'Sensors',
    difficulty: 'Beginner',
    boards: ['uno', 'esp32'],
    hardware: ['LDR or analog sensor', 'LED'],
    concepts: ['analog threshold', 'condition', 'digital output'],
    expectedOutput: 'The LED turns on only when the analog sensor reading crosses the threshold.',
    load: loadAnalogThresholdLed
  },
  {
    id: 'dht-serial',
    name: 'DHT serial',
    description: 'Print DHT11 temperature from pin 2 every two seconds.',
    category: 'Sensors',
    difficulty: 'Intermediate',
    boards: ['uno', 'esp32'],
    hardware: ['DHT11 or DHT22 sensor'],
    concepts: ['temperature', 'humidity', 'serial logging'],
    expectedOutput: 'Serial Monitor prints a fresh DHT reading every two seconds.',
    load: loadDhtSerial
  },
  {
    id: 'lcd-hello',
    name: 'LCD hello',
    description: 'Show text on a 16x2 I2C LCD at address 0x27.',
    category: 'Displays',
    difficulty: 'Intermediate',
    boards: ['uno', 'esp32'],
    hardware: ['16x2 I2C LCD'],
    concepts: ['I2C display', 'text output'],
    expectedOutput: 'The LCD shows the message "Hello LCD".',
    load: loadLcdHello
  },
  {
    id: 'oled-hello',
    name: 'OLED hello',
    description: 'Show text on a 128x64 I2C OLED at address 0x3C.',
    category: 'Displays',
    difficulty: 'Intermediate',
    boards: ['uno', 'esp32'],
    hardware: ['128x64 I2C OLED'],
    concepts: ['OLED display', 'text positioning'],
    expectedOutput: 'The OLED renders the message "Hello OLED".',
    load: loadOledHello
  },
  {
    id: 'motor-forward',
    name: 'Motor forward',
    description: 'Run one L298N motor channel forward.',
    category: 'Motion',
    difficulty: 'Intermediate',
    boards: ['uno', 'esp32'],
    hardware: ['L298N driver', 'DC motor'],
    concepts: ['motor driver', 'speed', 'direction'],
    expectedOutput: 'The motor spins forward at the chosen speed.',
    load: loadMotorForward
  },
  {
    id: 'soil-relay-alert',
    name: 'Soil relay alert',
    description: 'Switch a relay when analog sensor A0 crosses 500.',
    category: 'Automation',
    difficulty: 'Intermediate',
    boards: ['uno', 'esp32'],
    hardware: ['soil or moisture sensor', 'relay module'],
    concepts: ['automation', 'threshold', 'relay output'],
    expectedOutput: 'The relay turns on only when the analog sensor crosses the threshold.',
    load: loadSoilRelayAlert
  },
  {
    id: 'wifi-ip-serial',
    name: 'WiFi IP serial',
    description: 'Connect ESP32 to WiFi and print local IP.',
    category: 'IoT',
    difficulty: 'Intermediate',
    boards: ['esp32', 'esp32cam'],
    hardware: ['ESP32 or ESP32-CAM with WiFi'],
    concepts: ['WiFi', 'network status', 'serial monitor'],
    expectedOutput: 'Serial Monitor prints the board local IP address after WiFi connects.',
    load: loadWifiIpSerial
  },
  {
    id: 'http-get-serial',
    name: 'HTTP GET serial',
    description: 'Connect ESP32 to WiFi and print an HTTP response.',
    category: 'IoT',
    difficulty: 'Intermediate',
    boards: ['esp32', 'esp32cam'],
    hardware: ['ESP32 or ESP32-CAM with WiFi'],
    concepts: ['HTTP GET', 'WiFi', 'API testing'],
    expectedOutput: 'Serial Monitor prints the response from the local or remote API.',
    load: loadHttpGetSerial
  },
  {
    id: 'iot-send-analog',
    name: 'IoT send analog',
    description: 'Send an analog sensor value to an HTTP endpoint.',
    category: 'IoT',
    difficulty: 'Intermediate',
    boards: ['esp32', 'esp32cam'],
    hardware: ['ESP32 or ESP32-CAM', 'analog sensor'],
    concepts: ['cloud upload', 'JSON', 'sensor telemetry'],
    expectedOutput: 'The local gateway receives and stores the sensor payload.',
    load: loadIotSendAnalog
  },
  {
    id: 'ai-gateway-serial',
    name: 'AI gateway serial',
    description: 'Send a prompt to your AI gateway and print the response.',
    category: 'AI + IoT',
    difficulty: 'Advanced',
    boards: ['esp32', 'esp32cam'],
    hardware: ['ESP32 or ESP32-CAM with WiFi'],
    concepts: ['AI prompt', 'HTTP POST', 'serial response'],
    expectedOutput: 'Serial Monitor prints a text response from the local AI gateway.',
    load: loadAiGatewaySerial
  },
  {
    id: 'esp32cam-ai-note',
    name: 'ESP32-CAM stream server',
    description: 'Start the camera, connect WiFi, and expose a live JPEG endpoint.',
    category: 'ESP32-CAM',
    difficulty: 'Advanced',
    boards: ['esp32cam'],
    hardware: ['ESP32-CAM AI Thinker', '5V supply', 'WiFi'],
    concepts: ['camera init', 'local streaming', 'board-specific setup'],
    expectedOutput: 'The board hosts a local camera endpoint and prints its network address.',
    load: loadEsp32CamAiNote
  },
  {
    id: 'esp32cam-vision-upload',
    name: 'ESP32-CAM vision upload',
    description: 'Capture one frame and send it to a local AI or cloud vision endpoint.',
    category: 'ESP32-CAM',
    difficulty: 'Advanced',
    boards: ['esp32cam'],
    hardware: ['ESP32-CAM AI Thinker', '5V supply', 'WiFi', 'AI gateway or API'],
    concepts: ['image capture', 'HTTP upload', 'AI inference'],
    expectedOutput: 'The local vision gateway receives the frame and returns a short analysis string.',
    load: loadEsp32CamVisionUpload
  }
] as Omit<HardwareExample, 'wiring' | 'requiredLibraries' | 'verificationStatus'>[]).map(example => ({
  ...example,
  ...exampleMetadata(example.id)
}));
