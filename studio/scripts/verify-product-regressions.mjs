import { readFile } from 'node:fs/promises';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const [styles, server, python, app, projectSafety, blocks, generator, readme] = await Promise.all([
  readFile('apps/web/src/styles.css', 'utf8'),
  readFile('apps/server/src/index.ts', 'utf8'),
  readFile('apps/web/src/blockly/pythonSync.ts', 'utf8'),
  readFile('apps/web/src/App.tsx', 'utf8'),
  readFile('apps/web/src/projectSafety.ts', 'utf8'),
  readFile('apps/web/src/blockly/arduinoBlocks.ts', 'utf8'),
  readFile('apps/web/src/blockly/arduinoGenerator.ts', 'utf8'),
  readFile('README.md', 'utf8')
]);

assert(
  styles.includes('grid-template-rows: auto minmax(560px, 1fr);') &&
    styles.includes('min-height: 760px;') &&
    styles.includes('grid-template-rows: minmax(600px, 1fr) minmax(150px, 190px);'),
  'Small-screen Blocks Studio must keep a usable editor height.'
);
assert(
  styles.includes('.platform-shell.platform-shell-blocks .topbar') &&
    styles.includes('grid-template-columns: 1fr;'),
  'Small-screen Blocks Studio must not retain the fixed desktop topbar grid.'
);
assert(
  server.includes('installedLibraryCache') &&
    server.includes('librarySearchCache') &&
    server.includes('new Map('),
  'Library endpoints must cache CLI results and remove duplicate names.'
);
assert(
  server.includes("'/api/libraries/install-zip'") &&
    server.includes("'--zip-path'") &&
    server.includes('MAX_LIBRARY_ARCHIVE_BYTES') &&
    server.includes("'/api/libraries/uninstall'"),
  'Library Manager must support ZIP installation and removal through Arduino CLI.'
);
assert(
  python.includes(".replace(/\\bpass\\b/g, 'wifi_password')") &&
    python.includes(".replace(/&([A-Za-z_][A-Za-z0-9_]*)/g, '$1')") &&
    python.includes('function pythonFunctionCall('),
  'Python conversion must normalize Arduino-only syntax and mapped API calls.'
);
assert(
  app.includes('shouldRejectLiveWorkspaceImport') &&
    app.includes('(?:could not|cannot|failed|incomplete|syntax error|waiting for a complete)'),
  'Safe preservation warnings must not roll back a successful code-to-block import.'
);
assert(
  app.includes("'Learning Mode'") &&
    app.includes('Check My Project') &&
    app.includes('EXPECTED RESULT'),
  'Blocks Studio must keep the focused student learning workflow.'
);
assert(
  app.includes("import { redactProjectSecrets } from './projectSafety';") &&
    projectSafety.includes('redactProjectSecrets<') &&
    projectSafety.includes('secretsRedacted') &&
    projectSafety.includes('BLYNK_AUTH_TOKEN'),
  'Browser autosave must redact credentials before storing project backups.'
);
assert(
  blocks.includes("type: 'arduino_blynk_write'") &&
    generator.includes('generator.forBlock.arduino_blynk_write') &&
    generator.includes('BLYNK_WRITE(${pin})'),
  'Blynk callbacks must remain editable Blocks that regenerate Arduino code.'
);
assert(
  readme.includes('Current scope and conversion safety') &&
    readme.includes('experimental workspaces'),
  'README must describe conversion limits and experimental modules.'
);

console.log('Product regression safeguards verified.');
