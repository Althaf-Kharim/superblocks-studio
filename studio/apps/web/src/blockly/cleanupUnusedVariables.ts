import * as Blockly from 'blockly';

export function cleanupUnusedVariables(workspace: Blockly.Workspace): void {
  const usedVariableIds = new Set<string>();
  for (const block of workspace.getAllBlocks(false)) {
    const value = block.getField('VAR')?.getValue();
    if (typeof value === 'string' && value) usedVariableIds.add(value);
  }

  for (const variable of workspace.getVariableMap().getAllVariables()) {
    if (!usedVariableIds.has(variable.getId())) {
      workspace.getVariableMap().deleteVariable(variable);
    }
  }
}
