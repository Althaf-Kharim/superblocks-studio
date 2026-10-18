import cors from 'cors';
import express, { type Request, type Response } from 'express';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
const PORT = Number(process.env.PORT ?? 8787);
const localArduinoCliPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../tools',
  process.platform === 'win32' ? 'arduino-cli.exe' : 'arduino-cli'
);
const localArduinoConfigPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../arduino-cli.yaml'
);
if (!process.env.ARDUINO_CONFIG_FILE && existsSync(localArduinoConfigPath)) {
  process.env.ARDUINO_CONFIG_FILE = localArduinoConfigPath;
}
const ARDUINO_CLI = process.env.ARDUINO_CLI_PATH ??
  (existsSync(localArduinoCliPath) ? localArduinoCliPath : 'arduino-cli');
const BOARD_DETECTION_LOG = process.env.SUPERBLOCKS_DIAGNOSTIC_LOG ??
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../logs/board-detection.log');

async function writeBoardDetectionLog(entry: Record<string, unknown>): Promise<void> {
  try {
    await mkdir(path.dirname(BOARD_DETECTION_LOG), { recursive: true });
    await appendFile(
      BOARD_DETECTION_LOG,
      `${JSON.stringify({ timestamp: new Date().toISOString(), ...entry })}\n`,
      'utf8'
    );
  } catch (error) {
    console.error('Could not write board-detection diagnostic log:', error);
  }
}

app.use(cors({
  // The desktop editor loads from file:// (Origin: null), while browser
  // development uses localhost. The server is intended for local use.
  origin: true
}));
app.use(express.json({ limit: '1mb' }));

const MAX_LIBRARY_ARCHIVE_BYTES = 25 * 1024 * 1024;

type CliResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

type SketchPayload = {
  code?: unknown;
  fqbn?: unknown;
  port?: unknown;
};

type SerialPayload = {
  fqbn?: unknown;
  port?: unknown;
  baud?: unknown;
};

type SerialWritePayload = {
  data?: unknown;
};

type LibraryInstallPayload = {
  name?: unknown;
};

type CoreInstallPayload = {
  platform?: unknown;
};

type SerialSession = {
  process: ChildProcessWithoutNullStreams;
  output: string;
  port: string;
  baud: number;
  startedAt: number;
};

let serialSession: SerialSession | null = null;

type LibraryCatalogEntry = {
  name: string;
  library: string;
};

let installedLibraryCache: {
  expiresAt: number;
  libraries: LibraryCatalogEntry[];
} | null = null;
const librarySearchCache = new Map<string, {
  expiresAt: number;
  libraries: Array<{ name: string; description: string }>;
}>();
const LIBRARY_CACHE_MS = 60_000;

type GatewayTextRequest = {
  prompt?: unknown;
  source?: unknown;
  value?: unknown;
  board?: unknown;
};

type GatewayIotRequest = {
  [key: string]: unknown;
};

type GatewaySnapshot = {
  lastTextPrompt: string | null;
  lastTextResponse: string | null;
  lastVisionPrompt: string | null;
  lastVisionSummary: string | null;
  lastImageBytes: number | null;
  recentIotPayloads: Array<{
    receivedAt: string;
    payload: Record<string, unknown>;
  }>;
};

const gatewaySnapshot: GatewaySnapshot = {
  lastTextPrompt: null,
  lastTextResponse: null,
  lastVisionPrompt: null,
  lastVisionSummary: null,
  lastImageBytes: null,
  recentIotPayloads: []
};

function runCli(args: string[], cwd?: string, timeoutMs = 120_000): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(ARDUINO_CLI, args, {
      cwd,
      shell: false,
      windowsHide: true,
      env: process.env
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Arduino CLI timed out after ${timeoutMs / 1000} seconds.`));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => { stdout += String(chunk); });
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code ?? 1, stdout, stderr });
    });
  });
}

function validatePayload(body: SketchPayload, requirePort = false): { code: string; fqbn: string; port?: string } {
  const code = typeof body.code === 'string' ? body.code : '';
  const fqbn = typeof body.fqbn === 'string' ? body.fqbn.trim() : '';
  const port = typeof body.port === 'string' ? body.port.trim() : '';

  if (!code || code.length > 500_000) throw new Error('Arduino code is missing or too large.');
  if (!fqbn || fqbn.length > 200 || !/^[A-Za-z0-9_:,=.\-]+$/.test(fqbn)) {
    throw new Error('The board FQBN is invalid.');
  }
  if (requirePort && (!port || port.length > 260 || !/^[A-Za-z0-9_./:\\\-]+$/.test(port))) {
    throw new Error('The serial port is invalid.');
  }
  return { code, fqbn, port: port || undefined };
}

function validateSerialPayload(body: SerialPayload): { fqbn: string; port: string; baud: number } {
  const fqbn = typeof body.fqbn === 'string' ? body.fqbn.trim() : '';
  const port = typeof body.port === 'string' ? body.port.trim() : '';
  const baud = typeof body.baud === 'number' ? body.baud : Number(body.baud);

  if (!fqbn || fqbn.length > 200 || !/^[A-Za-z0-9_:,=.\-]+$/.test(fqbn)) {
    throw new Error('The board FQBN is invalid.');
  }
  if (!port || port.length > 260 || !/^[A-Za-z0-9_./:\\\-]+$/.test(port)) {
    throw new Error('The serial port is invalid.');
  }
  if (!Number.isInteger(baud) || ![9600, 19200, 57600, 115200].includes(baud)) {
    throw new Error('The serial baud rate is invalid.');
  }

  return { fqbn, port, baud };
}

function validateSerialWritePayload(body: SerialWritePayload): string {
  const data = typeof body.data === 'string' ? body.data : '';
  if (!data || data.length > 2000) {
    throw new Error('Serial data is empty or too large.');
  }
  return data;
}

function validateLibraryName(body: LibraryInstallPayload): string {
  const name = typeof body.name === 'string' ? body.name.trim() : '';

  if (!name || name.length > 120 || !/^[A-Za-z0-9 _.\-]+$/.test(name)) {
    throw new Error('The library name is invalid.');
  }

  return name;
}

function validateCorePlatform(body: CoreInstallPayload): string {
  const platform = typeof body.platform === 'string' ? body.platform.trim() : '';
  if (!platform || platform.length > 120 || !/^[A-Za-z0-9_.:-]+$/.test(platform)) {
    throw new Error('The board core identifier is invalid.');
  }
  return platform;
}

async function withTemporarySketch<T>(code: string, operation: (sketchDir: string) => Promise<T>): Promise<T> {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'superblocks-'));
  const sketchDir = path.join(tempRoot, 'SuperBlocksSketch');
  await import('node:fs/promises').then(({ mkdir }) => mkdir(sketchDir, { recursive: true }));
  await writeFile(path.join(sketchDir, 'SuperBlocksSketch.ino'), code, 'utf8');

  try {
    return await operation(sketchDir);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
}

function cliUnavailableMessage(error: unknown): string {
  if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
    return 'Arduino CLI was not found. Install it or set ARDUINO_CLI_PATH.';
  }
  return error instanceof Error ? error.message : 'Arduino CLI operation failed.';
}

function stopActiveSerialSession(): Promise<void> {
  const active = serialSession;
  if (!active) return Promise.resolve();

  serialSession = null;
  const child = active.process;
  if (child.exitCode !== null) return Promise.resolve();

  return new Promise((resolve) => {
    const timeout = setTimeout(resolve, 2_000);
    child.once('close', () => {
      clearTimeout(timeout);
      resolve();
    });
    child.kill();
  });
}

function asObjectRecord(
  value: unknown
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

function clampRecentGatewayPayloads(): void {
  gatewaySnapshot.recentIotPayloads =
    gatewaySnapshot.recentIotPayloads.slice(0, 8);
}

function buildGatewayTextResponse(
  payload: GatewayTextRequest
): string {
  const prompt =
    typeof payload.prompt === 'string'
      ? payload.prompt.trim()
      : '';
  const source =
    typeof payload.source === 'string'
      ? payload.source.trim()
      : 'device';
  const board =
    typeof payload.board === 'string'
      ? payload.board.trim()
      : 'board';

  if (!prompt) {
    return 'AI helper is ready. Send a prompt to summarize sensor data, explain a reading, or describe what the device should do next.';
  }

  const lower = prompt.toLowerCase();

  if (lower.includes('summarize') && lower.includes('sensor')) {
    return `Sensor summary from ${source} on ${board}: values look stable. Recommend printing the latest reading every few seconds and adding a warning threshold in the loop.`;
  }

  if (lower.includes('wifi')) {
    return `WiFi helper: make sure the board is connected before the request, then print the local IP and retry after a short delay when disconnected.`;
  }

  if (lower.includes('camera') || lower.includes('image')) {
    return `Vision helper: capture one frame, upload it to the vision endpoint, then print the returned summary to the serial monitor for students to read.`;
  }

  return `SuperTeacher AI demo response for ${board}: ${prompt}. Suggested next step: show the result in Serial Monitor and turn it into an if/else block for classroom discussion.`;
}

function buildGatewayVisionResponse(
  prompt: string,
  imageBytes: number
): string {
  const lower = prompt.toLowerCase();

  if (lower.includes('object')) {
    return `Vision demo: image received (${imageBytes} bytes). Likely classroom objects detected. Ask students to compare AI guesses with what the camera actually sees.`;
  }

  if (lower.includes('face') || lower.includes('person')) {
    return `Vision demo: frame uploaded (${imageBytes} bytes). A person-like subject may be present. Use this as a teaching example rather than a security decision.`;
  }

  return `Vision demo response: frame received (${imageBytes} bytes). Prompt: ${prompt || 'Describe this image.'}`;
}

app.get('/health', async (_request: Request, response: Response) => {
  try {
    const result = await runCli(['version'], undefined, 10_000);
    response.status(result.exitCode === 0 ? 200 : 503).json({
      ok: result.exitCode === 0,
      arduinoCli: (result.stdout || result.stderr).trim()
    });
  } catch (error) {
    response.status(503).json({ ok: false, message: cliUnavailableMessage(error) });
  }
});

app.get('/api/boards', async (request: Request, response: Response) => {
  const selectedPort = typeof request.query.selectedPort === 'string'
    ? request.query.selectedPort
    : '';
  try {
    let result = await runCli(['board', 'list', '--format', 'json'], undefined, 20_000);
    if (result.exitCode !== 0) result = await runCli(['board', 'list', '--json'], undefined, 20_000);
    if (result.exitCode !== 0) {
      await writeBoardDetectionLog({
        ports: [],
        selectedPort,
        errors: [result.stderr || result.stdout || `arduino-cli exited with code ${result.exitCode}`]
      });
      response.status(422).json({ ok: false, message: 'Board detection failed.', ...result });
      return;
    }

    const parsed = JSON.parse(result.stdout) as {
      detected_ports?: Array<{
        port?: { address?: string; label?: string };
        matching_boards?: Array<{ name?: string; fqbn?: string }>;
      }>;
    };

    const ports = (parsed.detected_ports ?? [])
      .map((entry) => ({
        address: entry.port?.address ?? '',
        label: entry.port?.label ?? entry.port?.address ?? 'Serial port'
      }))
      .filter((entry) => entry.address);

    const boards = (parsed.detected_ports ?? []).flatMap((entry) => {
      const port = entry.port?.address;
      return (entry.matching_boards ?? [])
        .filter((board) => board.fqbn)
        .map((board) => ({
          name: board.name ?? entry.port?.label ?? board.fqbn!,
          fqbn: board.fqbn!,
          port
        }));
    });

    await writeBoardDetectionLog({
      ports,
      selectedPort,
      errors: []
    });
    response.json({ ok: true, boards, ports });
  } catch (error) {
    await writeBoardDetectionLog({
      ports: [],
      selectedPort,
      errors: [error instanceof Error ? error.message : String(error)]
    });
    response.status(503).json({ ok: false, message: cliUnavailableMessage(error) });
  }
});

app.get('/api/cores', async (_request: Request, response: Response) => {
  try {
    const result = await runCli(['core', 'list', '--format', 'json'], undefined, 30_000);
    if (result.exitCode !== 0) {
      response.status(422).json({ ok: false, message: 'Could not list installed board cores.', stdout: result.stdout, stderr: result.stderr });
      return;
    }
    response.json({ ok: true, cores: JSON.parse(result.stdout || '[]') });
  } catch (error) {
    response.status(503).json({ ok: false, message: cliUnavailableMessage(error) });
  }
});

app.post('/api/cores/install', async (request: Request, response: Response) => {
  try {
    const platform = validateCorePlatform(request.body as CoreInstallPayload);
    const update = await runCli(['core', 'update-index', '--no-color'], undefined, 180_000);
    if (update.exitCode !== 0) {
      response.status(422).json({ ok: false, message: 'Could not refresh the board-core index.', stdout: update.stdout, stderr: update.stderr });
      return;
    }
    const result = await runCli(['core', 'install', platform, '--no-color'], undefined, 300_000);
    response.status(result.exitCode === 0 ? 200 : 422).json({
      ok: result.exitCode === 0,
      message: result.exitCode === 0 ? `${platform} board core installed.` : `Could not install ${platform}.`,
      stdout: result.stdout,
      stderr: result.stderr
    });
  } catch (error) {
    response.status(400).json({ ok: false, message: cliUnavailableMessage(error) });
  }
});

app.get('/api/libraries', async (_request: Request, response: Response) => {
  try {
    if (installedLibraryCache && installedLibraryCache.expiresAt > Date.now()) {
      response.json({ ok: true, libraries: installedLibraryCache.libraries, cached: true });
      return;
    }

    const result = await runCli(['lib', 'list', '--format', 'json'], undefined, 30_000);

    if (result.exitCode !== 0) {
      response.status(422).json({
        ok: false,
        message: 'Could not list installed libraries.',
        stdout: result.stdout,
        stderr: result.stderr
      });
      return;
    }

    const parsedLibraries: unknown = JSON.parse(result.stdout || '[]');
    const installedLibraries = Array.isArray(parsedLibraries)
      ? parsedLibraries
      : parsedLibraries &&
          typeof parsedLibraries === 'object' &&
          'installed_libraries' in parsedLibraries &&
          Array.isArray(parsedLibraries.installed_libraries)
        ? parsedLibraries.installed_libraries
        : [];

    const libraries = installedLibraries.flatMap(entry => {
      if (!entry || typeof entry !== 'object') {
        return [];
      }

      const record = entry as {
        name?: unknown;
        library?: unknown;
      };
      const nestedLibrary =
        record.library && typeof record.library === 'object'
          ? record.library as { name?: unknown }
          : null;
      const name =
        typeof record.name === 'string'
          ? record.name
          : typeof record.library === 'string'
            ? record.library
            : typeof nestedLibrary?.name === 'string'
              ? nestedLibrary.name
              : '';

      return name ? [{ name, library: name }] : [];
    });

    const uniqueLibraries = Array.from(
      new Map(
        libraries.map(entry => [entry.name.trim().toLocaleLowerCase(), entry])
      ).values()
    ).sort((left, right) => left.name.localeCompare(right.name));

    installedLibraryCache = {
      expiresAt: Date.now() + LIBRARY_CACHE_MS,
      libraries: uniqueLibraries
    };
    response.json({ ok: true, libraries: uniqueLibraries, cached: false });
  } catch (error) {
    response.status(503).json({
      ok: false,
      message: cliUnavailableMessage(error)
    });
  }
});

app.get('/api/libraries/search', async (request: Request, response: Response) => {
  try {
    const name = validateLibraryName({ name: request.query.q });
    const cacheKey = name.toLocaleLowerCase();
    const cached = librarySearchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      response.json({ ok: true, libraries: cached.libraries, cached: true });
      return;
    }
    const result = await runCli(['lib', 'search', name, '--format', 'json'], undefined, 30_000);

    if (result.exitCode !== 0) {
      response.status(422).json({
        ok: false,
        message: `Could not search Arduino libraries for ${name}.`,
        stdout: result.stdout,
        stderr: result.stderr
      });
      return;
    }

    const parsed: unknown = JSON.parse(result.stdout || '[]');
    const entries = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && 'libraries' in parsed && Array.isArray(parsed.libraries)
        ? parsed.libraries
        : [];
    const libraries = entries.flatMap(entry => {
      if (!entry || typeof entry !== 'object') return [];
      const record = entry as { name?: unknown; sentence?: unknown; library?: { name?: unknown; sentence?: unknown } };
      const nested = record.library;
      const libraryName = typeof record.name === 'string' ? record.name : typeof nested?.name === 'string' ? nested.name : '';
      const description = typeof record.sentence === 'string' ? record.sentence : typeof nested?.sentence === 'string' ? nested.sentence : '';
      return libraryName ? [{ name: libraryName, description }] : [];
    });

    const uniqueLibraries = Array.from(
      new Map(
        libraries.map(entry => [entry.name.trim().toLocaleLowerCase(), entry])
      ).values()
    ).slice(0, 30);
    librarySearchCache.set(cacheKey, {
      expiresAt: Date.now() + LIBRARY_CACHE_MS,
      libraries: uniqueLibraries
    });
    response.json({ ok: true, libraries: uniqueLibraries, cached: false });
  } catch (error) {
    response.status(400).json({ ok: false, message: cliUnavailableMessage(error) });
  }
});

app.post('/api/libraries/install', async (request: Request, response: Response) => {
  try {
    const name = validateLibraryName(request.body as LibraryInstallPayload);
    const result = await runCli(['lib', 'install', name, '--no-color'], undefined, 180_000);
    if (result.exitCode === 0) {
      installedLibraryCache = null;
      librarySearchCache.clear();
    }

    response.status(result.exitCode === 0 ? 200 : 422).json({
      ok: result.exitCode === 0,
      message:
        result.exitCode === 0
          ? `${name} installed.`
          : `Could not install ${name}.`,
      stdout: result.stdout,
      stderr: result.stderr
    });
  } catch (error) {
    response.status(400).json({
      ok: false,
      message: cliUnavailableMessage(error)
    });
  }
});

app.post('/api/libraries/uninstall', async (request: Request, response: Response) => {
  try {
    const name = validateLibraryName(request.body as LibraryInstallPayload);
    const result = await runCli(['lib', 'uninstall', name, '--no-color'], undefined, 120_000);
    if (result.exitCode === 0) {
      installedLibraryCache = null;
      librarySearchCache.clear();
    }

    response.status(result.exitCode === 0 ? 200 : 422).json({
      ok: result.exitCode === 0,
      message: result.exitCode === 0 ? `${name} removed.` : `Could not remove ${name}.`,
      stdout: result.stdout,
      stderr: result.stderr
    });
  } catch (error) {
    response.status(400).json({ ok: false, message: cliUnavailableMessage(error) });
  }
});

app.post(
  '/api/libraries/install-zip',
  express.raw({ type: ['application/zip', 'application/x-zip-compressed'], limit: '25mb' }),
  async (request: Request, response: Response) => {
    const fileName = String(request.header('x-superblocks-file-name') ?? 'library.zip').trim();
    const archive = request.body;

    if (!/^[A-Za-z0-9][A-Za-z0-9 ._()\-]{0,180}\.zip$/i.test(fileName)) {
      response.status(400).json({ ok: false, message: 'Choose a valid Arduino library .zip file.' });
      return;
    }

    if (!Buffer.isBuffer(archive) || !archive.length || archive.length > MAX_LIBRARY_ARCHIVE_BYTES) {
      response.status(400).json({ ok: false, message: 'Library ZIP is empty or exceeds the 25 MB limit.' });
      return;
    }

    const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'superblocks-library-'));
    const zipPath = path.join(tempRoot, fileName);

    try {
      await writeFile(zipPath, archive);
      const result = await runCli(['lib', 'install', '--zip-path', zipPath, '--no-color'], undefined, 180_000);

      if (result.exitCode === 0) {
        installedLibraryCache = null;
        librarySearchCache.clear();
      }

      response.status(result.exitCode === 0 ? 200 : 422).json({
        ok: result.exitCode === 0,
        message: result.exitCode === 0 ? `${fileName} installed.` : `Could not install ${fileName}.`,
        stdout: result.stdout,
        stderr: result.stderr
      });
    } catch (error) {
      response.status(400).json({ ok: false, message: cliUnavailableMessage(error) });
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  }
);

app.post('/api/compile', async (request: Request, response: Response) => {
  try {
    const { code, fqbn } = validatePayload(request.body as SketchPayload);
    const result = await withTemporarySketch(code, (sketchDir) =>
      runCli(['compile', '--fqbn', fqbn, '--no-color', sketchDir])
    );

    response.status(result.exitCode === 0 ? 200 : 422).json({
      ok: result.exitCode === 0,
      message: result.exitCode === 0 ? 'Compilation completed successfully.' : 'Compilation failed.',
      stdout: result.stdout,
      stderr: result.stderr
    });
  } catch (error) {
    response.status(400).json({ ok: false, message: cliUnavailableMessage(error) });
  }
});

app.post('/api/upload', async (request: Request, response: Response) => {
  try {
    const { code, fqbn, port } = validatePayload(
      request.body as SketchPayload,
      true
    );

    // The Arduino CLI uploader needs exclusive access to the port. A monitor
    // started from this app must always be released before flashing.
    await stopActiveSerialSession();
    // Give Windows a moment to release the COM handle after terminating the
    // monitor process before Arduino CLI opens the port exclusively.
    await new Promise((resolve) => setTimeout(resolve, 250));

    const result = await withTemporarySketch(code, (sketchDir) =>
      runCli(
        [
          'compile',
          '--fqbn',
          fqbn,
          '--port',
          port!,
          '--upload',
          '--no-color',
          sketchDir
        ],
        undefined,
        180_000
      )
    );

    response.status(result.exitCode === 0 ? 200 : 422).json({
      ok: result.exitCode === 0,
      message:
        result.exitCode === 0
          ? 'Sketch compiled and uploaded successfully.'
          : 'Compile or upload failed.',
      stdout: result.stdout,
      stderr: result.stderr
    });
  } catch (error) {
    response.status(400).json({
      ok: false,
      message: cliUnavailableMessage(error)
    });
  }
});

app.post('/api/serial/start', async (request: Request, response: Response) => {
  try {
    const { fqbn, port, baud } = validateSerialPayload(request.body as SerialPayload);

    // Avoid reporting an open monitor for a port that Arduino CLI cannot see.
    // This also prevents spawning a monitor process for stale COM selections.
    let portScan = await runCli(['board', 'list', '--format', 'json'], undefined, 20_000);
    if (portScan.exitCode !== 0) {
      portScan = await runCli(['board', 'list', '--json'], undefined, 20_000);
    }
    if (portScan.exitCode !== 0) {
      response.status(422).json({
        ok: false,
        message: 'Could not check the selected serial port. Detect boards and try again.',
        stdout: portScan.stdout,
        stderr: portScan.stderr
      });
      return;
    }

    const detected = JSON.parse(portScan.stdout) as {
      detected_ports?: Array<{ port?: { address?: string } }>;
    };
    const detectedPorts = (detected.detected_ports ?? [])
      .map((entry) => entry.port?.address ?? '')
      .filter(Boolean);
    if (!detectedPorts.includes(port)) {
      response.status(422).json({
        ok: false,
        message: `No device detected on ${port}. Check the cable and selected port.`,
        stdout: portScan.stdout,
        stderr: portScan.stderr
      });
      return;
    }

    await stopActiveSerialSession();

    const child = spawn(
      ARDUINO_CLI,
      [
        'monitor',
        '--port',
        port,
        '--fqbn',
        fqbn,
        '--config',
        `baudrate=${baud}`,
        '--no-color'
      ],
      {
        shell: false,
        windowsHide: true,
        env: process.env
      }
    );

    serialSession = {
      process: child,
      output: '',
      port,
      baud,
      startedAt: Date.now()
    };

    child.stdout.on('data', (chunk) => {
      if (serialSession?.process === child) {
        serialSession.output += String(chunk);
      }
    });

    child.stderr.on('data', (chunk) => {
      if (serialSession?.process === child) {
        serialSession.output += String(chunk);
      }
    });

    child.on('error', (error) => {
      if (serialSession?.process === child) {
        serialSession.output += `${cliUnavailableMessage(error)}\n`;
      }
    });

    child.on('close', () => {
      if (serialSession?.process === child) {
        serialSession = null;
      }
    });

    response.json({
      ok: true,
      running: true,
      message: `Serial monitor opened on ${port} at ${baud} baud.`
    });
  } catch (error) {
    response.status(400).json({
      ok: false,
      message: cliUnavailableMessage(error)
    });
  }
});

app.get('/api/serial/read', async (_request: Request, response: Response) => {
  if (!serialSession) {
    response.json({
      ok: true,
      running: false,
      output: ''
    });
    return;
  }

  const output = serialSession.output;
  serialSession.output = '';

  response.json({
    ok: true,
    running: true,
    port: serialSession.port,
    baud: serialSession.baud,
    output
  });
});

app.post('/api/serial/write', async (request: Request, response: Response) => {
  try {
    const data = validateSerialWritePayload(request.body as SerialWritePayload);
    if (!serialSession) {
      response.status(409).json({ ok: false, message: 'Serial monitor is closed.' });
      return;
    }
    serialSession.process.stdin.write(data);
    response.json({ ok: true });
  } catch (error) {
    response.status(400).json({
      ok: false,
      message: error instanceof Error ? error.message : 'Could not send serial data.'
    });
  }
});

app.post('/api/serial/stop', async (_request: Request, response: Response) => {
  await stopActiveSerialSession();

  response.json({
    ok: true,
    running: false,
    message: 'Serial monitor closed.'
  });
});

app.get('/api/gateway/status', async (_request: Request, response: Response) => {
  response.json({
    ok: true,
    status: 'ready',
    endpoints: {
      text: '/api/gateway/text',
      vision: '/api/gateway/vision',
      iot: '/api/gateway/iot'
    },
    snapshot: gatewaySnapshot
  });
});

app.post('/api/gateway/text', async (request: Request, response: Response) => {
  const payload = request.body as GatewayTextRequest;
  const message = buildGatewayTextResponse(payload);

  gatewaySnapshot.lastTextPrompt =
    typeof payload.prompt === 'string'
      ? payload.prompt
      : null;
  gatewaySnapshot.lastTextResponse = message;

  response.json({
    ok: true,
    response: message
  });
});

app.post('/api/gateway/iot', async (request: Request, response: Response) => {
  const payload = asObjectRecord(request.body as GatewayIotRequest);

  gatewaySnapshot.recentIotPayloads.unshift({
    receivedAt: new Date().toISOString(),
    payload
  });
  clampRecentGatewayPayloads();

  response.json({
    ok: true,
    received: payload,
    advice: 'Payload stored in the local SuperTeacher gateway. You can now ask the AI endpoint to summarize the latest sensor data.'
  });
});

app.post(
  '/api/gateway/vision',
  express.raw({
    type: ['image/jpeg', 'application/octet-stream'],
    limit: '8mb'
  }),
  async (request: Request, response: Response) => {
    const promptHeader = request.header('x-superblocks-prompt') ?? '';
    const image =
      Buffer.isBuffer(request.body)
        ? request.body
        : Buffer.from([]);
    const summary = buildGatewayVisionResponse(
      promptHeader,
      image.length
    );

    gatewaySnapshot.lastVisionPrompt = promptHeader || null;
    gatewaySnapshot.lastVisionSummary = summary;
    gatewaySnapshot.lastImageBytes = image.length;

    response.json({
      ok: true,
      response: summary,
      bytes: image.length
    });
  }
);

app.listen(PORT, () => {
  console.log(`SuperBlocks server listening at http://localhost:${PORT}`);
});
