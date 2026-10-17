import * as Blockly from 'blockly';

function initialise(block: Blockly.Block, x?: number, y?: number): Blockly.BlockSvg {
  const svgBlock = block as Blockly.BlockSvg;
  svgBlock.initSvg();
  svgBlock.render();
  if (x !== undefined && y !== undefined) svgBlock.moveBy(x, y);
  return svgBlock;
}

export function loadBlinkExample(workspace: Blockly.WorkspaceSvg): void {
  workspace.clear();

  Blockly.Events.setGroup(true);
  try {
    const setup = initialise(workspace.newBlock('arduino_setup'), 40, 40);
    const pinMode = initialise(workspace.newBlock('arduino_pin_mode'));
    pinMode.setFieldValue(13, 'PIN');
    pinMode.setFieldValue('OUTPUT', 'MODE');
    setup.getInput('DO')?.connection?.connect(pinMode.previousConnection!);

    const loop = initialise(workspace.newBlock('arduino_loop'), 360, 40);
    const high = initialise(workspace.newBlock('arduino_digital_write'));
    high.setFieldValue(13, 'PIN');
    high.setFieldValue('HIGH', 'STATE');

    const waitHigh = initialise(workspace.newBlock('arduino_delay'));
    waitHigh.setFieldValue(1000, 'MS');

    const low = initialise(workspace.newBlock('arduino_digital_write'));
    low.setFieldValue(13, 'PIN');
    low.setFieldValue('LOW', 'STATE');

    const waitLow = initialise(workspace.newBlock('arduino_delay'));
    waitLow.setFieldValue(1000, 'MS');

    loop.getInput('DO')?.connection?.connect(high.previousConnection!);
    high.nextConnection?.connect(waitHigh.previousConnection!);
    waitHigh.nextConnection?.connect(low.previousConnection!);
    low.nextConnection?.connect(waitLow.previousConnection!);

    workspace.cleanUp();
  } finally {
    Blockly.Events.setGroup(false);
  }
}
