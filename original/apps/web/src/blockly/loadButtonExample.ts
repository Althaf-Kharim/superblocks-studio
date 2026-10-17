import * as Blockly from 'blockly';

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

export function loadButtonExample(
  workspace: Blockly.WorkspaceSvg
): void {
  workspace.clear();

  Blockly.Events.setGroup(true);

  try {
    const setup = initialise(
      workspace.newBlock('arduino_setup'),
      40,
      40
    );

    const ledPinMode = initialise(
      workspace.newBlock('arduino_pin_mode')
    );

    ledPinMode.setFieldValue(13, 'PIN');
    ledPinMode.setFieldValue('OUTPUT', 'MODE');

    const buttonPinMode = initialise(
      workspace.newBlock('arduino_pin_mode')
    );

    buttonPinMode.setFieldValue(2, 'PIN');
    buttonPinMode.setFieldValue(
      'INPUT_PULLUP',
      'MODE'
    );

    setup
      .getInput('DO')
      ?.connection
      ?.connect(ledPinMode.previousConnection!);

    ledPinMode.nextConnection?.connect(
      buttonPinMode.previousConnection!
    );

    const loop = initialise(
      workspace.newBlock('arduino_loop'),
      420,
      40
    );

    const ifElse = initialise(
      workspace.newBlock('arduino_if_else')
    );

    const buttonPressed = initialise(
      workspace.newBlock('arduino_pin_state')
    );

    buttonPressed.setFieldValue(2, 'PIN');
    buttonPressed.setFieldValue('LOW', 'STATE');

    const ledOn = initialise(
      workspace.newBlock('arduino_digital_write')
    );

    ledOn.setFieldValue(13, 'PIN');
    ledOn.setFieldValue('HIGH', 'STATE');

    const ledOff = initialise(
      workspace.newBlock('arduino_digital_write')
    );

    ledOff.setFieldValue(13, 'PIN');
    ledOff.setFieldValue('LOW', 'STATE');

    loop
      .getInput('DO')
      ?.connection
      ?.connect(ifElse.previousConnection!);

    ifElse
      .getInput('CONDITION')
      ?.connection
      ?.connect(buttonPressed.outputConnection!);

    ifElse
      .getInput('DO')
      ?.connection
      ?.connect(ledOn.previousConnection!);

    ifElse
      .getInput('ELSE')
      ?.connection
      ?.connect(ledOff.previousConnection!);

    workspace.cleanUp();
  } finally {
    Blockly.Events.setGroup(false);
  }
}