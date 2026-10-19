import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ChangeEvent,
  CSSProperties,
  PointerEvent as ReactPointerEvent,
  ReactNode
} from 'react';
import Editor from '@monaco-editor/react';
import * as Blockly from 'blockly';
import 'blockly/blocks';

import {
  blocksStudioTheme,
  registerArduinoBlocks,
  toolbox
} from './blockly/arduinoBlocks';

import {
  workspaceToArduino
} from './blockly/arduinoGenerator';

import {
  loadPythonIntoWorkspace,
  workspaceToPython
} from './blockly/pythonSync';
import {
  loadMicroPythonIntoWorkspace,
  workspaceToMicroPython
} from './blockly/microPythonSync';
import {
  loadArduinoIntoWorkspace
} from './blockly/arduinoSync';
import { analyseArduinoSource } from './blockly/conversionReport';
import type { ArduinoConversionReport } from './blockly/conversionReport';
import { ArduinoConversionReview } from './components/ArduinoConversionReview';
import { parseArduinoSyntaxTree } from './blockly/arduinoSyntaxTree';
import { redactProjectSecrets } from './projectSafety';

import {
  hardwareExamples
} from './blockly/hardwareExamples';

import {
  analyzeSketch,
  boardIdForFqbn,
  findBoardProfile
} from './boardProfiles';

import {
  transpilePythonToArduino
} from './pythonTranspiler';

import {
  libraryRequirements,
  detectLibraries
} from './libraryRequirements';
import type {
  LibraryRequirement
} from './libraryRequirements';

registerArduinoBlocks();

// Vite serves assets from / during browser development and from a relative
// base in the packaged file:// desktop build.
const SUPERTEACHER_LOGO = `${import.meta.env.BASE_URL}superteacher-logo.png`;

type BoardOption = {
  name: string;
  fqbn: string;
  port?: string;
};

function corePlatformForFqbn(fqbn: string): string {
  return fqbn.split(':').slice(0, 2).join(':');
}

function boardFamilyForFqbn(fqbn: string): string {
  const platform = corePlatformForFqbn(fqbn);
  return BOARD_MANAGER_CORES.find(core => core.platform === platform)?.family ?? 'Other boards';
}

function coreIdsFromResponse(cores: unknown): string[] {
  const entries = Array.isArray(cores)
    ? cores
    : cores && typeof cores === 'object' && Array.isArray((cores as { platforms?: unknown[] }).platforms)
      ? (cores as { platforms: unknown[] }).platforms
      : [];

  return entries.flatMap(entry => {
    if (typeof entry === 'string') return [entry];
    if (!entry || typeof entry !== 'object') return [];
    const value = entry as Record<string, unknown>;
    return [value.id, value.ID, value.platform, value.name]
      .filter((id): id is string => typeof id === 'string' && Boolean(id.trim()));
  });
}

function coreVersionsFromResponse(cores: unknown): Record<string, string> {
  const entries = Array.isArray(cores)
    ? cores
    : cores && typeof cores === 'object' && Array.isArray((cores as { platforms?: unknown[] }).platforms)
      ? (cores as { platforms: unknown[] }).platforms
      : [];

  return Object.fromEntries(entries.flatMap(entry => {
    if (!entry || typeof entry !== 'object') return [];
    const value = entry as Record<string, unknown>;
    const id = [value.id, value.ID, value.platform, value.name]
      .find(candidate => typeof candidate === 'string' && Boolean(candidate.trim()));
    const version = [value.version, value.Version, value.installed_version]
      .find(candidate => typeof candidate === 'string' && Boolean(candidate.trim()));
    return typeof id === 'string' && typeof version === 'string'
      ? [[id, version] as const]
      : [];
  }));
}

type PortOption = {
  address: string;
  label: string;
  boardName?: string;
};

type BlocksSidebarSection =
  | 'project'
  | 'device'
  | 'examples'
  | 'manage'
  | 'boards';

type BoardManagerCore = {
  platform: string;
  family: string;
  name: string;
  boards: string[];
  downloadSize: string;
};

type BuildResponse = {
  ok: boolean;
  stdout?: string;
  stderr?: string;
  message?: string;
  details?: string;
};

type SerialResponse = {
  ok: boolean;
  message?: string;
  output?: string;
  running?: boolean;
};

type GatewayStatusResponse = {
  ok: boolean;
  status?: string;
  endpoints?: {
    text?: string;
    vision?: string;
    iot?: string;
  };
  snapshot?: {
    lastTextPrompt?: string | null;
    lastTextResponse?: string | null;
    lastVisionPrompt?: string | null;
    lastVisionSummary?: string | null;
    lastImageBytes?: number | null;
    recentIotPayloads?: Array<{
      receivedAt: string;
      payload: Record<string, unknown>;
    }>;
  };
};

type SuperBlocksProject = {
  format: 'superblocks-studio';
  version: 1;
  name: string;
  board: {
    fqbn: string;
    port: string;
  };
  workspace: Record<string, unknown>;
  arduinoCode: string;
  pythonCode?: string;
  microPythonCode?: string;
  secretsRedacted?: boolean;
  updatedAt: string;
};

type RecentProjectEntry = {
  id: string;
  name: string;
  savedAt: string;
  fqbn: string;
  port: string;
  project: SuperBlocksProject;
};

type ComputerFileEntry = {
  file: File;
  folder: string;
  modifiedAt: string;
};

type DesktopFileBridge = {
  openFile?: () => Promise<{
    canceled: boolean;
    error?: string;
    file?: { name: string; content: string; modifiedAt?: string };
  }>;
  chooseDirectory?: () => Promise<{
    canceled: boolean;
    error?: string;
    folderName?: string;
    files?: Array<{ name: string; content: string; modifiedAt?: string }>;
  }>;
  loadRecentProjects?: () => Promise<unknown>;
  saveRecentProjects?: (entries: RecentProjectEntry[]) => Promise<unknown>;
};

type ActivityLogEntry = {
  id: string;
  time: string;
  kind:
    | 'project'
    | 'device'
    | 'build'
    | 'serial'
    | 'sync';
  message: string;
};

type EditorTab =
  | 'blocks'
  | 'python'
  | 'micropython'
  | 'code';

type EditorSnapshot = {
  text: string;
  workspaceRevision: number;
};

type EditorLayoutMode =
  | 'focus'
  | 'split';

type BlockCatalogEntry = {
  type: string;
  label: string;
  category: string;
};

type CircuitComponent = {
  id: string;
  name: string;
  pinHint: string;
  note: string;
  x: number;
  y: number;
};

type CircuitNodeRef = {
  kind: 'board' | 'component';
  pin: string;
  index: number;
  side?: 'top' | 'bottom';
  componentId?: string;
};

type CircuitWire = {
  id: string;
  from: string;
  to: string;
};

type AiProjectType =
  | 'image_classifier'
  | 'object_detection'
  | 'pose_classifier'
  | 'hand_pose_classifier'
  | 'audio_classifier'
  | 'numbers'
  | 'text_classifier';

type AiClass = {
  id: string;
  name: string;
  color: string;
  samples: number;
  lastCaptureDataUrl?: string | null;
};

type AiProject = {
  id: string;
  name: string;
  description: string;
  type: AiProjectType;
  classes: AiClass[];
  trained: boolean;
  updatedAt: string;
};

type TeacherLesson = {
  id: string;
  title: string;
  board: string;
  level: string;
  module: string;
  instructions: string;
  expectedOutput: string;
  status: 'Draft' | 'Ready' | 'Shared';
};

type TeacherStudent = {
  id: string;
  name: string;
  progress: number;
  status: 'On track' | 'Needs help' | 'Submitted';
  boardReady: boolean;
  lastProject: string;
};

type PlatformView =
  | 'home'
  | 'blocks'
  | 'ai'
  | 'python-studio'
  | 'iot'
  | 'circuits'
  | 'teacher';

// Electron loads the production editor from file://, so local API requests
// need an explicit loopback origin. Browser development keeps using Vite's
// relative /api proxy.
const API_BASE =
  import.meta.env.VITE_API_BASE ??
  (window.location.protocol === 'file:' ? 'http://127.0.0.1:8787' : '');

const AUTOSAVE_KEY =
  'superblocks-studio.autosave.v1';
const AUTOSAVE_HISTORY_KEY =
  'superblocks-studio.autosave-history.v1';
const RECENT_PROJECTS_KEY =
  'superblocks-studio.recent-projects.v1';
const MAX_RECENT_PROJECTS = 20;
const MAX_AUTOSAVE_HISTORY = 5;

const EMPTY_ARDUINO_CODE =
  'void setup() {\n}\n\nvoid loop() {\n}\n';

const DEFAULT_PYTHON_CODE =
  '# SuperBlocks Python mode\n' +
  '# Python-friendly helpers: set_pin_mode, write_digital, sleep_ms,\n' +
  '# start_serial, play_tone, stop_tone, set_servo_angle,\n' +
  '# connect_wifi, read_distance_cm, send_value, ask_ai,\n' +
  '# start_camera, start_camera_stream, send_camera_frame\n\n' +
  'def setup():\n' +
  '  set_pin_mode(13, "OUTPUT")\n\n' +
  'def loop():\n' +
  '  write_digital(13, "HIGH")\n' +
  '  sleep_ms(1000)\n' +
  '  write_digital(13, "LOW")\n' +
  '  sleep_ms(1000)\n';

const DEFAULT_MICROPYTHON_CODE =
  '# SuperBlocks MicroPython mode\n' +
  '# Beginner-friendly board code for ESP32 and ESP32-CAM activities.\n\n' +
  'from machine import Pin\n' +
  'from time import sleep_ms\n\n' +
  'pin_13 = Pin(13, Pin.OUT)\n\n' +
  'def setup():\n' +
  '  pass\n\n' +
  'def loop():\n' +
  '  pin_13.on()\n' +
  '  sleep_ms(1000)\n' +
  '  pin_13.off()\n' +
  '  sleep_ms(1000)\n\n' +
  'setup()\n' +
  'while True:\n' +
  '  loop()\n';

const presetBoards: BoardOption[] = [
  {
    name: 'Arduino Uno',
    fqbn: 'arduino:avr:uno'
  },
  {
    name: 'Arduino Nano',
    fqbn: 'arduino:avr:nano'
  },
  {
    name: 'Arduino Mega 2560',
    fqbn: 'arduino:avr:mega'
  },
  {
    name: 'UNO R4 Minima',
    fqbn: 'arduino:renesas_uno:unor4minima'
  },
  {
    name: 'UNO R4 WiFi',
    fqbn: 'arduino:renesas_uno:unor4wifi'
  },
  {
    name: 'Nano 33 IoT',
    fqbn: 'arduino:samd:nano_33_iot'
  },
  {
    name: 'MKR WiFi 1010',
    fqbn: 'arduino:samd:mkrwifi1010'
  },
  {
    name: 'ESP32 Dev Module',
    fqbn: 'esp32:esp32:esp32'
  },
  {
    name: 'ESP32-CAM AI Thinker',
    fqbn: 'esp32:esp32:esp32cam'
  },
  {
    name: 'ESP32-S3 Dev Module',
    fqbn: 'esp32:esp32:esp32s3'
  },
  {
    name: 'ESP32-C3 Dev Module',
    fqbn: 'esp32:esp32:esp32c3'
  },
  {
    name: 'NodeMCU 1.0',
    fqbn: 'esp8266:esp8266:nodemcuv2'
  },
  {
    name: 'LOLIN D1 mini',
    fqbn: 'esp8266:esp8266:d1_mini'
  },
  {
    name: 'Raspberry Pi Pico',
    fqbn: 'rp2040:rp2040:rpipico'
  },
  {
    name: 'Raspberry Pi Pico W',
    fqbn: 'rp2040:rp2040:rpipicow'
  },
  {
    name: 'Raspberry Pi Pico 2',
    fqbn: 'rp2040:rp2040:rpipico2'
  },
  {
    name: 'Generic STM32F1 series',
    fqbn: 'STMicroelectronics:stm32:GenF1'
  }
];

const BOARD_MANAGER_CORES: BoardManagerCore[] = [
  {
    platform: 'arduino:avr',
    family: 'Arduino AVR',
    name: 'Arduino AVR Boards',
    boards: ['Arduino Uno', 'Arduino Nano', 'Arduino Mega 2560', 'Arduino Leonardo', 'Arduino Micro'],
    downloadSize: '5 MB'
  },
  {
    platform: 'arduino:renesas_uno',
    family: 'Renesas',
    name: 'Arduino UNO R4 Boards',
    boards: ['UNO R4 Minima', 'UNO R4 WiFi'],
    downloadSize: '10 MB'
  },
  {
    platform: 'arduino:samd',
    family: 'SAMD',
    name: 'Arduino SAMD Boards',
    boards: ['Nano 33 IoT', 'MKR WiFi 1010'],
    downloadSize: '33 MB'
  },
  {
    platform: 'esp32:esp32',
    family: 'ESP32',
    name: 'esp32 by Espressif Systems',
    boards: ['ESP32 Dev Module', 'DOIT DevKit V1', 'ESP32-CAM AI Thinker', 'ESP32-S3 Dev Module', 'ESP32-C3 Dev Module'],
    downloadSize: '412 MB'
  },
  {
    platform: 'esp8266:esp8266',
    family: 'ESP8266',
    name: 'esp8266 by ESP8266 Community',
    boards: ['NodeMCU 1.0', 'LOLIN D1 mini'],
    downloadSize: '46 MB'
  },
  {
    platform: 'rp2040:rp2040',
    family: 'Raspberry Pi Pico',
    name: 'Raspberry Pi Pico/RP2040',
    boards: ['Raspberry Pi Pico', 'Raspberry Pi Pico W', 'Raspberry Pi Pico 2'],
    downloadSize: '45 MB'
  },
  {
    platform: 'STMicroelectronics:stm32',
    family: 'STM32',
    name: 'STM32 MCU based boards',
    boards: ['Generic STM32F1 series', 'Blue Pill'],
    downloadSize: '120 MB'
  }
];

function humanizeBlockType(
  type: string
): string {
  return type
    .replace(/^arduino_/, '')
    .split('_')
    .map(part =>
      part.length <= 3
        ? part.toUpperCase()
        : part.charAt(0).toUpperCase() +
          part.slice(1)
    )
    .join(' ');
}

function buildBlockCatalog(
  definition: Blockly.utils.toolbox.ToolboxDefinition
): BlockCatalogEntry[] {
  if (
    !definition ||
    typeof definition ===
      'string'
  ) {
    return [];
  }

  const rootContents =
    'contents' in definition &&
    Array.isArray(definition.contents)
      ? definition.contents
      : [];

  const entries: BlockCatalogEntry[] = [];

  for (const item of rootContents) {
    if (
      item.kind !== 'category' ||
      !('contents' in item) ||
      !Array.isArray(item.contents)
    ) {
      continue;
    }

    const categoryName =
      item.name ?? 'Blocks';

    for (const block of item.contents) {
      if (
        block.kind !== 'block' ||
        !('type' in block) ||
        typeof block.type !== 'string'
      ) {
        continue;
      }

      entries.push({
        type: block.type,
        label: humanizeBlockType(
          block.type
        ),
        category: categoryName
      });
    }
  }

  return entries;
}

const BOARD_FQBN_BY_ID: Record<string, string> = {
  uno: 'arduino:avr:uno',
  esp32: 'esp32:esp32:esp32',
  esp32cam: 'esp32:esp32:esp32cam'
};

const ROBOTICS_PYTHON_CHEATSHEET = [
  'set_pin_mode(pin, OUTPUT)',
  'write_digital(pin, HIGH)',
  'read_digital(pin)',
  'write_analog(pin, value)',
  'read_analog(pin)',
  'sleep_ms(ms)',
  'connect_wifi(ssid, password)',
  'send_value(value, name, url)',
  'ask_ai(url, prompt)'
];

const MICROPYTHON_CHEATSHEET = [
  'Pin(13, Pin.OUT)',
  'pin_13.on() / pin_13.off()',
  'sleep_ms(1000)',
  'wlan.isconnected()',
  'connect_wifi(ssid, password)',
  'http_get(url)',
  'send_value(value, name, url)',
  'ask_ai(url, prompt)',
  'start camera with ESP32-CAM blocks'
];

const ARDUINO_CHEATSHEET = [
  'pinMode(pin, OUTPUT);',
  'digitalWrite(pin, HIGH);',
  'analogRead(A0);',
  'delay(1000);',
  'WiFi.begin(ssid, password);',
  'Serial.println(value);',
  'HTTPClient for APIs',
  'esp_camera.h for ESP32-CAM'
];

const PYTHON_STUDIO_TEMPLATES: Array<{
  id: string;
  name: string;
  code: string;
  note: string;
}> = [
  {
    id: 'blink',
    name: 'Blink LED',
    code:
      'from time import sleep\n\n' +
      'def setup():\n' +
      '  print("Board ready")\n\n' +
      'def loop():\n' +
      '  print("LED ON")\n' +
      '  sleep(1)\n' +
      '  print("LED OFF")\n' +
      '  sleep(1)\n',
    note: 'A simple typed Python lesson for sequencing and delays.'
  },
  {
    id: 'sensor-log',
    name: 'Sensor Logger',
    code:
      'def read_sensor():\n' +
      '  return 42\n\n' +
      'def setup():\n' +
      '  print("Logging sensor values")\n\n' +
      'def loop():\n' +
      '  value = read_sensor()\n' +
      '  print("Sensor:", value)\n',
    note: 'Good for introducing variables, functions, and repeated readings.'
  },
  {
    id: 'wifi-ai',
    name: 'WiFi + AI Helper',
    code:
      'def connect_wifi(ssid, password):\n' +
      '  print("Connecting to", ssid)\n\n' +
      'def ask_ai(prompt):\n' +
      '  return "AI says: " + prompt\n\n' +
      'def setup():\n' +
      '  connect_wifi("SchoolWiFi", "password")\n\n' +
      'def loop():\n' +
      '  answer = ask_ai("How should the robot move?")\n' +
      '  print(answer)\n',
    note: 'A typed lesson that introduces helper functions and AI workflow ideas.'
  }
];

const CIRCUIT_PART_LIBRARY: Array<{
  name: string;
  pinHint: string;
  note: string;
}> = [
  {
    name: 'LED',
    pinHint: 'D13 or any digital pin',
    note: 'Great for blink and output lessons.'
  },
  {
    name: 'Push Button',
    pinHint: 'D2 with INPUT_PULLUP',
    note: 'Useful for condition and control flow activities.'
  },
  {
    name: 'Buzzer',
    pinHint: 'D8 or any digital pin',
    note: 'Used for sound and alert projects.'
  },
  {
    name: 'Servo Motor',
    pinHint: 'PWM pin such as D9 or GPIO13',
    note: 'Good for robotics arm and motion demos.'
  },
  {
    name: 'Ultrasonic Sensor',
    pinHint: 'Trig D9, Echo D10',
    note: 'Distance sensing for obstacle-avoidance projects.'
  },
  {
    name: 'LDR Sensor',
    pinHint: 'A0 or ESP32 ADC pin',
    note: 'Useful for light-based automation.'
  },
  {
    name: 'Relay Module',
    pinHint: 'D7 or GPIO26',
    note: 'Controls bulbs, pumps, or other switched loads in demos.'
  },
  {
    name: 'PIR Sensor',
    pinHint: 'D3 or GPIO27',
    note: 'Great for motion-triggered robotics and security lessons.'
  },
  {
    name: 'Soil Moisture Sensor',
    pinHint: 'A0 or ESP32 ADC pin',
    note: 'Useful for smart farming and irrigation activities.'
  },
  {
    name: 'Rain Sensor',
    pinHint: 'A1 or ESP32 ADC pin',
    note: 'Supports weather station and smart alert workflows.'
  },
  {
    name: 'Gas Sensor',
    pinHint: 'A2 or ESP32 ADC pin',
    note: 'Good for air quality and safety alert activities.'
  },
  {
    name: 'OLED Display',
    pinHint: 'I2C SDA/SCL pins',
    note: 'Shows live values, statuses, and tiny robot dashboards.'
  },
  {
    name: 'NeoPixel Ring',
    pinHint: 'D6 or GPIO15',
    note: 'Adds rich RGB feedback and animations for projects.'
  },
  {
    name: 'Motor Driver',
    pinHint: 'ENA/IN1/IN2 style motor pins',
    note: 'Needed for DC motors, robot cars, and obstacle avoidance.'
  },
  {
    name: 'ESP32-CAM',
    pinHint: 'Camera board with WiFi power and serial upload',
    note: 'Supports vision, AI, streaming, and capture-based lessons.'
  }
];

const AI_PROJECT_TYPES: Array<{
  id: AiProjectType;
  name: string;
  blurb: string;
  icon: string;
}> = [
  {
    id: 'image_classifier',
    name: 'Image Classifier',
    blurb:
      'Teach the model to classify uploaded or camera images into student-defined classes.',
    icon: 'IMG'
  },
  {
    id: 'object_detection',
    name: 'Object Detection',
    blurb:
      'Organize object-centric datasets and prepare model ideas for camera-based detection flows.',
    icon: 'OBJ'
  },
  {
    id: 'pose_classifier',
    name: 'Pose Classifier',
    blurb:
      'Group body pose activities for sports, dance, and movement-based lessons.',
    icon: 'POSE'
  },
  {
    id: 'hand_pose_classifier',
    name: 'Hand Pose Classifier',
    blurb:
      'Train gesture ideas for counting, signs, and robot control with hand positions.',
    icon: 'HAND'
  },
  {
    id: 'audio_classifier',
    name: 'Audio Classifier',
    blurb:
      'Collect sound classes for claps, voices, alarms, and sound-triggered projects.',
    icon: 'AUD'
  },
  {
    id: 'numbers',
    name: 'Numbers (C/R)',
    blurb:
      'Create simple number classification or regression teaching experiments.',
    icon: 'NUM'
  },
  {
    id: 'text_classifier',
    name: 'Text Classifier',
    blurb:
      'Organize sentence labels for chatbot intent, emotion, or topic classification.',
    icon: 'TXT'
  }
];

const AI_CLASS_COLORS = [
  '#e95a38',
  '#18a57b',
  '#4f7cff',
  '#f3a61d',
  '#9a4dff',
  '#0ea5a4'
];

const AI_STARTER_PROJECTS: AiProject[] = [
  {
    id: 'ai-starter-image',
    name: 'Classroom Objects',
    description:
      'Starter image classifier for bottle, notebook, and marker activities.',
    type: 'image_classifier',
    trained: true,
    updatedAt: new Date().toISOString(),
    classes: [
      {
        id: 'image-class-1',
        name: 'bottle',
        color: AI_CLASS_COLORS[0],
        samples: 12,
        lastCaptureDataUrl: null
      },
      {
        id: 'image-class-2',
        name: 'notebook',
        color: AI_CLASS_COLORS[1],
        samples: 11,
        lastCaptureDataUrl: null
      }
    ]
  },
  {
    id: 'ai-starter-text',
    name: 'Mood of Sensor Log',
    description:
      'Text classifier starter for classifying calm, warning, and alert summaries.',
    type: 'text_classifier',
    trained: false,
    updatedAt: new Date().toISOString(),
    classes: [
      {
        id: 'text-class-1',
        name: 'calm',
        color: AI_CLASS_COLORS[2],
        samples: 6,
        lastCaptureDataUrl: null
      },
      {
        id: 'text-class-2',
        name: 'alert',
        color: AI_CLASS_COLORS[3],
        samples: 4,
        lastCaptureDataUrl: null
      }
    ]
  }
];

const IOT_DEMO_PAYLOADS: Array<{
  receivedAt: string;
  payload: Record<string, unknown>;
}> = [
  {
    receivedAt: new Date(Date.now() - 1000 * 60 * 8).toISOString(),
    payload: {
      temperature: 27.4,
      humidity: 61,
      light: 422,
      device: 'ESP32 Lab 1'
    }
  },
  {
    receivedAt: new Date(Date.now() - 1000 * 60 * 5).toISOString(),
    payload: {
      temperature: 28.1,
      humidity: 58,
      distance: 36,
      device: 'ESP32 Lab 1'
    }
  },
  {
    receivedAt: new Date(Date.now() - 1000 * 60 * 2).toISOString(),
    payload: {
      temperature: 29.2,
      humidity: 57,
      gas: 212,
      device: 'ESP32 Lab 2'
    }
  }
];

const CIRCUIT_GRID_SIZE = 24;
const CIRCUIT_CANVAS_WIDTH = 1480;
const CIRCUIT_CANVAS_HEIGHT = 760;
const CIRCUIT_COMPONENT_WIDTH = 164;
const CIRCUIT_COMPONENT_HEIGHT = 78;
const CIRCUIT_BOARD_X = 36;
const CIRCUIT_BOARD_Y = 24;
const CIRCUIT_BOARD_PIN_STEP = 30;
const CIRCUIT_BOARD_PIN_Y = 96;
const CIRCUIT_BOARD_LEFT_PIN_X = 90;
const CIRCUIT_BOARD_RIGHT_PIN_X = 304;

const CIRCUIT_BOARD_VISUALS: Record<
  string,
  {
    accent: string;
    short: string;
    topPins: string[];
    bottomPins: string[];
  }
> = {
  'Arduino Uno': {
    accent: '#2563eb',
    short: 'UNO',
    topPins: [
      'D0',
      'D1',
      'D2',
      'D3',
      'D4',
      'D5',
      'D6',
      'D7'
    ],
    bottomPins: [
      'D8',
      'D9',
      'D10',
      'D11',
      'D12',
      'D13',
      '5V',
      'GND'
    ]
  },
  'ESP32 Dev Module': {
    accent: '#0f766e',
    short: 'ESP32',
    topPins: [
      '3V3',
      'EN',
      'VP',
      'VN',
      'GPIO34',
      'GPIO35',
      'GPIO32',
      'GPIO33'
    ],
    bottomPins: [
      'GPIO25',
      'GPIO26',
      'GPIO27',
      'GPIO14',
      'GPIO12',
      'GPIO13',
      'VIN',
      'GND'
    ]
  },
  'ESP32-CAM AI Thinker': {
    accent: '#7c3aed',
    short: 'CAM',
    topPins: [
      '5V',
      'GND',
      'U0R',
      'U0T',
      'GPIO12',
      'GPIO13',
      'GPIO14',
      'GPIO15'
    ],
    bottomPins: [
      'GPIO2',
      'GPIO4',
      'GPIO16',
      'GPIO0',
      '3V3',
      'RST',
      'IO33',
      'GND'
    ]
  }
};

function getCircuitPartFlavor(
  name: string
): string {
  const value = name.toLowerCase();
  if (
    /led|neopixel|display|oled/.test(
      value
    )
  ) {
    return 'light';
  }
  if (
    /button|pir|sensor|ldr|soil|rain|gas|ultrasonic/.test(
      value
    )
  ) {
    return 'sensor';
  }
  if (
    /servo|motor|relay|buzzer/.test(
      value
    )
  ) {
    return 'actuator';
  }
  if (/esp32-cam/.test(value)) {
    return 'camera';
  }
  return 'generic';
}

function getCircuitPartCategory(
  name: string
):
  | 'Boards'
  | 'Power'
  | 'Input'
  | 'Output'
  | 'Display'
  | 'Motion'
  | 'AI / Camera' {
  const value = name.toLowerCase();

  if (/esp32-cam|camera/.test(value)) {
    return 'AI / Camera';
  }

  if (/servo|motor/.test(value)) {
    return 'Motion';
  }

  if (/oled|display/.test(value)) {
    return 'Display';
  }

  if (/relay|led|buzzer|neopixel/.test(value)) {
    return 'Output';
  }

  if (
    /button|pir|sensor|ldr|soil|rain|gas|ultrasonic/.test(
      value
    )
  ) {
    return 'Input';
  }

  if (/board|uno|esp32/.test(value)) {
    return 'Boards';
  }

  return 'Power';
}

function renderCircuitComponentArtwork(
  component: CircuitComponent
): ReactNode {
  const name =
    component.name.toLowerCase();

  if (/led/.test(name)) {
    return (
      <div className="part-art part-art-led">
        <span className="led-bulb" />
        <span className="led-leg left" />
        <span className="led-leg right" />
      </div>
    );
  }

  if (/push button/.test(name)) {
    return (
      <div className="part-art part-art-button">
        <span className="button-body" />
        <span className="button-cap" />
      </div>
    );
  }

  if (/buzzer/.test(name)) {
    return (
      <div className="part-art part-art-buzzer">
        <span className="buzzer-top" />
      </div>
    );
  }

  if (/servo/.test(name)) {
    return (
      <div className="part-art part-art-servo">
        <span className="servo-body" />
        <span className="servo-arm" />
      </div>
    );
  }

  if (/ultrasonic/.test(name)) {
    return (
      <div className="part-art part-art-ultrasonic">
        <span className="ultra-eye" />
        <span className="ultra-eye" />
      </div>
    );
  }

  if (/resistor/.test(name)) {
    return (
      <div className="part-art part-art-resistor">
        <span className="res-wire left" />
        <span className="res-body" />
        <span className="res-wire right" />
      </div>
    );
  }

  if (
    /esp32-cam|esp32|motor driver|oled|display|relay|sensor|gas|soil|rain|pir|ldr|neopixel/.test(
      name
    )
  ) {
    return (
      <div className="part-art part-art-module">
        <span className="module-chip" />
        <span className="module-chip small" />
      </div>
    );
  }

  return (
    <div className="part-art part-art-generic">
      <span className="generic-pill" />
    </div>
  );
}

function getCircuitNodeKey(
  node: CircuitNodeRef
): string {
  return node.kind === 'board'
    ? `board:${node.side}:${node.pin}`
    : `component:${node.componentId}:${node.pin}:${node.index}`;
}

function isPowerPin(
  pin: string
): boolean {
  return /^(5V|3V3|VIN)$/i.test(pin);
}

function isGroundPin(
  pin: string
): boolean {
  return /^GND$/i.test(pin);
}

function parseCircuitNodeKey(
  key: string
): CircuitNodeRef | null {
  const parts = key.split(':');
  if (parts[0] === 'board') {
    return {
      kind: 'board',
      side:
        (parts[1] as
          | 'top'
          | 'bottom') ?? 'top',
      pin: parts[2] ?? '',
      index: 0
    };
  }
  if (parts[0] === 'component') {
    return {
      kind: 'component',
      componentId: parts[1] ?? '',
      pin: parts[2] ?? '',
      index: Number(parts[3] ?? 0)
    };
  }
  return null;
}

function parseCircuitPins(
  pinHint: string
): string[] {
  const matches =
    pinHint.match(
      /\b(?:D\d+|A\d+|GPIO\d+|Trig|Echo|SDA|SCL|5V|3V3|VIN|GND|RX|TX|ENA|ENB|IN1|IN2|IN3|IN4)\b/gi
    ) ?? [];

  const normalized = Array.from(
    new Set(
      matches.map(match =>
        match.toUpperCase()
      )
    )
  );

  if (normalized.length) {
    return normalized.slice(0, 4);
  }

  return ['SIG', 'VCC', 'GND'];
}

function getBoardPinPosition(
  side: 'top' | 'bottom',
  index: number
): {
  x: number;
  y: number;
} {
  return {
    x:
      side === 'top'
        ? CIRCUIT_BOARD_LEFT_PIN_X
        : CIRCUIT_BOARD_RIGHT_PIN_X,
    y:
      CIRCUIT_BOARD_PIN_Y +
      index * CIRCUIT_BOARD_PIN_STEP
  };
}

function getComponentPinPosition(
  component: CircuitComponent,
  pinCount: number,
  index: number
): {
  x: number;
  y: number;
} {
  const totalWidth =
    pinCount * 18 + (pinCount - 1) * 10;
  const startX =
    component.x +
    (CIRCUIT_COMPONENT_WIDTH - totalWidth) / 2 +
    9;
  return {
    x: startX + index * 28,
    y: component.y + 114
  };
}

function getCircuitPlacement(
  index: number
): {
  x: number;
  y: number;
} {
  const col = index % 4;
  const row = Math.floor(index / 4);
  return {
    x: 72 + col * 210,
    y: 72 + row * 118
  };
}

function snapCircuitPoint(
  value: number
): number {
  return (
    Math.round(value / CIRCUIT_GRID_SIZE) *
    CIRCUIT_GRID_SIZE
  );
}

function clampCircuitPoint(
  value: number,
  max: number
): number {
  return Math.max(
    0,
    Math.min(max, value)
  );
}

const DEMO_GATEWAY_STATUS: GatewayStatusResponse = {
  ok: true,
  status: 'Demo-ready gateway',
  endpoints: {
    text: '/api/gateway/text',
    vision: '/api/gateway/vision',
    iot: '/api/gateway/iot'
  },
  snapshot: {
    lastTextPrompt:
      'Summarize the sensor data for a grade 8 robotics class.',
    lastTextResponse:
      'The classroom sensor log is stable with mild temperature variation.',
    lastVisionPrompt:
      'Describe what this classroom camera image shows.',
    lastVisionSummary:
      'A robotics table with an ESP32 board, ultrasonic sensor, and wiring practice setup.',
    lastImageBytes: 182944,
    recentIotPayloads: IOT_DEMO_PAYLOADS
  }
};

const CIRCUIT_STARTER_COMPONENTS: CircuitComponent[] = [
  {
    id: 'starter-led',
    name: 'LED',
    pinHint: 'D13 with 220 ohm resistor',
    note: 'Safe starter output for blink and button-control lessons.',
    x: 96,
    y: 88
  },
  {
    id: 'starter-button',
    name: 'Push button',
    pinHint: 'D2 with INPUT_PULLUP',
    note: 'Common input component for beginner condition logic.',
    x: 320,
    y: 88
  }
];

const TEACHER_STARTER_LESSONS: TeacherLesson[] = [
  {
    id: 'lesson-blink',
    title: 'Blink LED Starter',
    board: 'Arduino Uno',
    level: 'Beginner',
    module: 'Blocks Studio',
    instructions:
      'Students build the blink sequence, upload it, and explain setup() versus loop().',
    expectedOutput:
      'The onboard LED blinks once every second and students can describe the code flow.',
    status: 'Ready'
  },
  {
    id: 'lesson-iot',
    title: 'ESP32 Sensor to Dashboard',
    board: 'ESP32 Dev Module',
    level: 'Intermediate',
    module: 'IoT Dashboard',
    instructions:
      'Students read one sensor, send values to the gateway, and inspect recent payloads.',
    expectedOutput:
      'Live values appear on the dashboard and the class can compare readings over time.',
    status: 'Draft'
  }
];

const TEACHER_STARTER_STUDENTS: TeacherStudent[] = [
  {
    id: 'student-1',
    name: 'Aarav',
    progress: 92,
    status: 'Submitted',
    boardReady: true,
    lastProject: 'Button controls LED'
  },
  {
    id: 'student-2',
    name: 'Diya',
    progress: 68,
    status: 'On track',
    boardReady: true,
    lastProject: 'WiFi sensor logger'
  },
  {
    id: 'student-3',
    name: 'Vihaan',
    progress: 41,
    status: 'Needs help',
    boardReady: false,
    lastProject: 'Servo sweep practice'
  }
];

const platformModules: Array<{
  id: Exclude<PlatformView, 'home'>;
  title: string;
  eyebrow: string;
  summary: string;
  bullets: string[];
}> = [
  {
    id: 'blocks',
    title: 'Blocks Studio',
    eyebrow: 'Live now',
    summary:
      'Block coding, Robotics Python, MicroPython, Arduino generation, upload, serial monitoring, and ESP32 workflows.',
    bullets: [
      'Two-way sync across blocks and code tabs',
      'Arduino, ESP32, ESP32-CAM starter flows',
      'Examples, libraries, and classroom-friendly guidance'
    ]
  },
  {
    id: 'ai',
    title: 'AI Studio',
    eyebrow: 'Experimental',
    summary:
      'Create AI projects, collect samples, test prompts, and explore classroom-friendly vision and text activities.',
    bullets: [
      'Text AI, vision AI, speech AI entry points',
      'ESP32-CAM image capture and gateway workflows',
      'Project-based beginner AI activities'
    ]
  },
  {
    id: 'python-studio',
    title: 'Python Studio',
    eyebrow: 'Experimental',
    summary:
      'Write Python with lesson templates, robotics examples, and student-friendly explain-code support.',
    bullets: [
      'Real Python editor mode',
      'Notebook-style lesson pages',
      'Robotics templates for grade 8+ learners'
    ]
  },
  {
    id: 'iot',
    title: 'IoT Dashboard',
    eyebrow: 'Experimental',
    summary:
      'Track sensor values, gateway activity, and board health from one clean classroom dashboard.',
    bullets: [
      'Sensor charts and cloud values',
      'Gateway request history',
      'ESP32 device status cards'
    ]
  },
  {
    id: 'circuits',
    title: 'Circuit Lab',
    eyebrow: 'Experimental',
    summary:
      'Plan circuits, place parts, and prepare wiring before trying projects on real hardware.',
    bullets: [
      'Board and component planning',
      'Wiring assistant and safe pin hints',
      'Circuit-first classroom preparation'
    ]
  },
  {
    id: 'teacher',
    title: 'Teacher Hub',
    eyebrow: 'Live preview',
    summary:
      'Manage lesson packs, classroom activities, student projects, and teaching workflows in one place.',
    bullets: [
      'Lesson templates and project packs',
      'Assignment and submission flow',
      'Classroom-ready activity planning'
    ]
  }
];

const moduleStarters: Record<
  Exclude<PlatformView, 'home' | 'blocks'>,
  {
    title: string;
    summary: string;
    panels: Array<{
      name: string;
      description: string;
    }>;
    primaryAction: string;
    secondaryAction: string;
  }
> = {
  ai: {
    title: 'AI Studio',
    summary:
      'A live AI learning workspace with text AI, vision AI, speech AI, and ESP32-CAM activities.',
    panels: [
      {
        name: 'Text AI Lab',
        description:
          'Prompt playground for chatbot, Q&A, reasoning, and coding help.'
      },
      {
        name: 'Vision AI Lab',
        description:
          'Upload images, run camera prompts, and inspect responses from the local vision gateway.'
      },
      {
        name: 'ESP32-CAM AI',
        description:
          'Connect camera capture lessons to object, scene, OCR, and inference workflows.'
      },
      {
        name: 'Model Trainer',
        description:
          'Student-friendly space for beginner machine learning datasets and training.'
      }
    ],
    primaryAction: 'Open AI Studio',
    secondaryAction: 'Back to Home'
  },
  'python-studio': {
    title: 'Python Studio',
    summary:
      'A dedicated Python-first environment for typed coding, robotics lessons, and notebook-style activities.',
    panels: [
      {
        name: 'Py Editor',
        description:
          'Real Python editor with examples, templates, and explain-this-code support.'
      },
      {
        name: 'Robotics Python',
        description:
          'Hardware-friendly starter programs for sensors, motors, and IoT activities.'
      },
      {
        name: 'Notebook Lessons',
        description:
          'Theory, code, and results in one place for classroom-friendly learning.'
      },
      {
        name: 'Python to Device',
        description:
          'Device-ready Python and MicroPython classroom workflow support.'
      }
    ],
    primaryAction: 'Open Python Studio',
    secondaryAction: 'Back to Home'
  },
  iot: {
    title: 'IoT Dashboard',
    summary:
      'Monitor data coming from boards, gateways, sensors, and cloud activities in one clean view.',
    panels: [
      {
        name: 'Live Sensor Feed',
        description:
          'Watch temperature, distance, light, and motion values as they arrive.'
      },
      {
        name: 'Gateway Monitor',
        description:
          'See recent text AI, vision AI, and IoT endpoint activity from the local backend.'
      },
      {
        name: 'Charts and Trends',
        description:
          'Plot values over time for classroom experiments and analytics.'
      },
      {
        name: 'Cloud Connectors',
        description:
          'Cloud-ready integrations for MQTT, webhooks, Firebase, and dashboards.'
      }
    ],
    primaryAction: 'Open IoT Dashboard',
    secondaryAction: 'Back to Home'
  },
  circuits: {
    title: 'Circuit Lab',
    summary:
      'A live circuit-planning workspace for building and testing virtual project setups before hardware upload.',
    panels: [
      {
        name: 'Board Canvas',
        description:
          'Place Arduino, ESP32, ESP32-CAM, breadboards, and core components.'
      },
      {
        name: 'Virtual Sensors',
        description:
          'Simulate buttons, LEDs, buzzers, ultrasonic sensors, and analog input.'
      },
      {
        name: 'Wiring Assistant',
        description:
          'Guide learners through pin connections with safer setup hints.'
      },
      {
        name: 'Run Simulation',
        description:
          'Live circuit behavior tied to the same blocks and code flows.'
      }
    ],
    primaryAction: 'Open Circuit Lab',
    secondaryAction: 'Back to Home'
  },
  teacher: {
    title: 'Teacher Hub',
    summary:
      'Organize lessons, projects, classroom activities, and student progress from one teacher-facing space.',
    panels: [
      {
        name: 'Lesson Packs',
        description:
          'Bundle activities, starter projects, notes, and expected output together.'
      },
      {
        name: 'Assignments',
        description:
          'Prepare tasks for students with clear steps and submission structure.'
      },
      {
        name: 'Project Review',
        description:
          'Inspect student code, blocks, and board usage in one place.'
      },
      {
        name: 'Classroom Dashboard',
        description:
          'Status view for class progress, submissions, and device readiness.'
      }
    ],
    primaryAction: 'Open Teacher Hub',
    secondaryAction: 'Back to Home'
  }
};

const platformRoadmap = [
  {
    phase: 'Phase 1',
    title: 'Complete Blocks Studio Core',
    status: 'In progress',
    summary:
      'Finish the day-to-day hardware IDE so learners can code, sync, compile, upload, and debug without friction.',
    items: [
      'Expand the block library for sensors, motors, displays, sound, communication, AI, and IoT',
      'Strengthen sync between Blocks, Arduino, Python for Robotics, and MicroPython',
      'Improve board intelligence with port detection, pin conflict checks, and unsupported-block warnings',
      'Upgrade examples, templates, project save/open, autosave, and serial workflow'
    ]
  },
  {
    phase: 'Phase 2',
    title: 'Launch Python and Teaching Layers',
    status: 'Next',
    summary:
      'Make the platform more classroom-ready with real Python learning paths and teacher-friendly workflows.',
    items: [
      'Grow Python Studio with lesson templates, explain-code support, and notebook-style activities',
      'Keep both Python for Robotics and MicroPython so schools can choose the right level',
      'Add teacher lesson packs, assignment flows, expected output guides, and review tools',
      'Create project types for Arduino, ESP32, ESP32-CAM, AI, and IoT lessons'
    ]
  },
  {
    phase: 'Phase 3',
    title: 'Build AI and IoT Depth',
    status: 'Planned',
    summary:
      'Turn the platform into a real AI plus hardware lab instead of only a code editor.',
    items: [
      'Add image classifier, object detection, text AI, speech AI, and ESP32-CAM vision workflows',
      'Support sample datasets, testing panels, result cards, and gateway-connected inference',
      'Expand the IoT Dashboard with live widgets, graphs, gauges, controls, and logs',
      'Support classroom experiments with cloud connectors, webhook flows, and device status monitoring'
    ]
  },
  {
    phase: 'Phase 4',
    title: 'Add Simulation and Classroom Scale',
    status: 'Future build',
    summary:
      'Move beyond direct device coding into virtual build, simulation, and multi-student delivery.',
    items: [
      'Create a Circuit Lab with drag-drop breadboards, wiring assistant, and virtual sensors',
      'Run simple simulations for LEDs, buzzers, buttons, ultrasonic sensors, and servo projects',
      'Link the same lesson to Blocks Studio, AI Studio, IoT Dashboard, and Teacher Hub',
      'Add classroom dashboards, submissions, progress tracking, and guided challenge missions'
    ]
  }
];

const platformFeatureTracks = [
  {
    title: 'Blocks Studio',
    focus: 'Make the current core stronger than a simple Blockly wrapper.',
    items: [
      'Full sensor and actuator blocks',
      'Two-way code sync',
      'Better compile and upload UX',
      'Project templates and autosave'
    ]
  },
  {
    title: 'AI Studio',
    focus: 'Give learners a visual machine learning lab, not just an API form.',
    items: [
      'Image classifier and object detection',
      'Text and speech AI entry points',
      'ESP32-CAM camera workflows',
      'Training, testing, and sample management'
    ]
  },
  {
    title: 'Python Studio',
    focus: 'Teach typed Python cleanly for grade 8 and above.',
    items: [
      'Real Python editor',
      'Robotics Python helpers',
      'MicroPython lessons',
      'Explain-this-code guidance'
    ]
  },
  {
    title: 'IoT Dashboard',
    focus: 'Make devices visible, measurable, and classroom-friendly.',
    items: [
      'Live sensor feed',
      'Charts and trends',
      'Controls and alerts',
      'Cloud and webhook connectors'
    ]
  },
  {
    title: 'Circuit Lab',
    focus: 'Let learners test wiring before touching hardware.',
    items: [
      'Virtual board canvas',
      'Breadboard and wiring hints',
      'Basic component simulation',
      'Future code-linked circuit behavior'
    ]
  },
  {
    title: 'Teacher Hub',
    focus: 'Wrap the studios into a full classroom system.',
    items: [
      'Lesson packs',
      'Assignments and submissions',
      'Project review',
      'Class progress dashboards'
    ]
  }
];

const platformDifferentiators = [
  'One flow across blocks, Arduino, Python for Robotics, and MicroPython',
  'ESP32, ESP32-CAM, AI, IoT, and classroom workflows in one platform',
  'Beginner-friendly robotics Python plus real MicroPython for advanced learners',
  'Future simulation, teacher tools, and guided missions built on the same project system'
];

function apiBaseOrigin(): string {
  if (API_BASE) {
    try {
      return new URL(API_BASE, window.location.origin).origin;
    } catch {
      return window.location.origin;
    }
  }

  return `${window.location.protocol}//${window.location.hostname}:8787`;
}

function initialiseBlock(
  workspace: Blockly.WorkspaceSvg,
  type: string,
  x: number,
  y: number
): Blockly.BlockSvg {
  const block =
    workspace.newBlock(type) as Blockly.BlockSvg;

  block.initSvg();
  block.render();
  block.moveBy(x, y);

  return block;
}

function loadBlankProgram(
  workspace: Blockly.WorkspaceSvg
): void {
  Blockly.Events.disable();

  try {
    workspace.clear();

    initialiseBlock(
      workspace,
      'arduino_setup',
      60,
      60
    );

    initialiseBlock(
      workspace,
      'arduino_loop',
      60,
      220
    );
  } finally {
    Blockly.Events.enable();
  }
}

function safeFileName(value: string): string {
  const cleaned = value
    .trim()
    .replace(/[^a-zA-Z0-9-_ ]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return cleaned || 'untitled-project';
}

const WINDOWS_INVALID_PROJECT_NAME_CHARS = /[<>:"/\\|?*\u0000-\u001F]/g;

function normalizeProjectName(value: string): string {
  const normalized = value
    .replace(WINDOWS_INVALID_PROJECT_NAME_CHARS, '-')
    .trim()
    .replace(/[. ]+$/g, '')
    .trim();

  return normalized || 'Untitled Project';
}

function downloadFile(
  fileName: string,
  content: string,
  mimeType: string
): void {
  const blob = new Blob(
    [content],
    { type: mimeType }
  );

  const url = URL.createObjectURL(blob);

  const anchor =
    document.createElement('a');

  anchor.href = url;
  anchor.download = fileName;

  document.body.appendChild(anchor);

  anchor.click();
  anchor.remove();

  window.setTimeout(
    () => URL.revokeObjectURL(url),
    0
  );
}

function isProjectFile(
  value: unknown
): value is SuperBlocksProject {
  if (
    !value ||
    typeof value !== 'object'
  ) {
    return false;
  }

  const project =
    value as Partial<SuperBlocksProject>;

  return (
    project.format ===
      'superblocks-studio' &&
    project.version === 1 &&
    typeof project.name === 'string' &&
    typeof project.arduinoCode ===
      'string' &&
    !!project.board &&
    typeof project.board.fqbn ===
      'string' &&
    typeof project.board.port ===
      'string' &&
    !!project.workspace &&
    typeof project.workspace ===
      'object'
  );
}

type HoverMenuProps = {
  label: string;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  children: ReactNode;
};

function HoverMenu({ label, open, onOpen, onClose, children }: HoverMenuProps) {
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const cancelClose = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openAfterHover = () => {
    cancelClose();
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      onOpen();
    }, 100);
  };

  const closeAfterLeave = () => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(onClose, 200);
  };

  const focusItem = (direction: 1 | -1) => {
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    if (!items?.length) return;
    const current = document.activeElement as HTMLElement | null;
    const index = Array.from(items).indexOf(current as HTMLButtonElement);
    const next = index < 0 ? (direction === 1 ? 0 : items.length - 1) : (index + direction + items.length) % items.length;
    items[next]?.focus();
  };

  return (
    <div
      ref={menuRef}
      className={`editor-menu ${open ? 'is-open' : ''}`}
      onMouseEnter={cancelClose}
      onMouseLeave={closeAfterLeave}
      onFocus={cancelClose}
    >
      <button
        type="button"
        className="editor-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseEnter={openAfterHover}
        onFocus={onOpen}
        onClick={() => (open ? onClose() : onOpen())}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onOpen();
            window.setTimeout(() => focusItem(1), 0);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
          }
        }}
      >
        {label}
      </button>
      {open ? (
        <div
          className="editor-menu-popover"
          role="menu"
          aria-label={`${label} menu`}
          onClick={onClose}
          onKeyDown={event => {
            if (event.key === 'ArrowDown') { event.preventDefault(); focusItem(1); }
            else if (event.key === 'ArrowUp') { event.preventDefault(); focusItem(-1); }
            else if (event.key === 'Escape') { event.preventDefault(); onClose(); }
          }}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

export default function App() {
  // The Windows desktop package is intentionally a focused Blocks Studio
  // workspace until the other studios are ready for offline use.
  const desktopOnly =
    window.location.protocol === 'file:' ||
    /Electron/i.test(navigator.userAgent);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const savedTheme = window.localStorage.getItem('sb.theme');
      if (savedTheme === 'light' || savedTheme === 'dark') return savedTheme;
      return 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('sb.theme', theme);
    } catch {
      // The editor remains usable when browser storage is unavailable.
    }
  }, [theme]);

  const decorateBlocklyToolbox = (
    host: HTMLDivElement | null
  ) => {
    if (!host) {
      return;
    }

    const normalizeCategoryName = (
      value: string
    ) =>
      value
        .replace(/\s+/g, ' ')
        .trim();

    const toolboxSvg = (
      paths: string,
      viewBox = '0 0 24 24'
    ) =>
      `<svg viewBox="${viewBox}" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${paths}</svg>`;

    const categoryMeta =
      new Map<
        string,
        {
          accent: string;
          selected: string;
          border: string;
          icon: string;
          glyph: string;
        }
      >([
        [
          '__default',
          {
            accent: '#111827',
            selected:
              'rgba(17, 24, 39, 0.16)',
            border:
              'rgba(17, 24, 39, 0.28)',
            glyph: '▦',
            icon: toolboxSvg(
              '<rect x="4" y="4" width="6" height="6" rx="1.5" fill="white"/><rect x="14" y="4" width="6" height="6" rx="1.5" fill="white"/><rect x="4" y="14" width="6" height="6" rx="1.5" fill="white"/><rect x="14" y="14" width="6" height="6" rx="1.5" fill="white"/>'
            )
          }
        ],
        [
          'Input/Output',
          {
            accent: '#ec4899',
            selected:
              'rgba(236, 72, 153, 0.18)',
            border:
              'rgba(236, 72, 153, 0.38)',
            glyph: '↗',
            icon: toolboxSvg(
              '<path d="M6 12h8" stroke="white" stroke-width="2.2" stroke-linecap="round"/><path d="M11 7l5 5-5 5" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 7h.01M7 17h.01" stroke="white" stroke-width="2.6" stroke-linecap="round"/>'
            )
          }
        ],
        [
          'Sensors',
          {
            accent: '#db2777',
            selected:
              'rgba(219, 39, 119, 0.16)',
            border:
              'rgba(219, 39, 119, 0.34)',
            glyph: '≋',
            icon: toolboxSvg(
              '<path d="M5 12h2M17 12h2M8 8.5v7M12 6v12M16 8.5v7" stroke="white" stroke-width="2.1" stroke-linecap="round"/><circle cx="12" cy="12" r="1.5" fill="white"/>'
            )
          }
        ],
        [
          'Motion',
          {
            accent: '#ef2d8f',
            selected:
              'rgba(239, 45, 143, 0.16)',
            border:
              'rgba(239, 45, 143, 0.34)',
            glyph: '⚙',
            icon: toolboxSvg(
              '<path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" stroke="white" stroke-width="2"/><path d="M12 4v2.2M12 17.8V20M4 12h2.2M17.8 12H20M6.3 6.3l1.55 1.55M16.15 16.15l1.55 1.55M17.7 6.3l-1.55 1.55M7.85 16.15 6.3 17.7" stroke="white" stroke-width="2" stroke-linecap="round"/>'
            )
          }
        ],
        [
          'Control',
          {
            accent: '#5b8def',
            selected:
              'rgba(91, 141, 239, 0.16)',
            border:
              'rgba(91, 141, 239, 0.34)',
            glyph: '▦',
            icon: toolboxSvg(
              '<rect x="5" y="5" width="5.2" height="5.2" rx="1.4" fill="white"/><rect x="13.8" y="5" width="5.2" height="5.2" rx="1.4" fill="white"/><rect x="5" y="13.8" width="5.2" height="5.2" rx="1.4" fill="white"/><rect x="13.8" y="13.8" width="5.2" height="5.2" rx="1.4" fill="white"/>'
            )
          }
        ],
        [
          'Logic',
          {
            accent: '#7c3aed',
            selected:
              'rgba(124, 58, 237, 0.18)',
            border:
              'rgba(124, 58, 237, 0.34)',
            glyph: '⌘',
            icon: toolboxSvg(
              '<circle cx="7" cy="7" r="2" fill="white"/><circle cx="17" cy="7" r="2" fill="white"/><circle cx="12" cy="17" r="2" fill="white"/><path d="M8.7 8.2 10.8 15M15.3 8.2 13.2 15M9 7h6" stroke="white" stroke-width="2" stroke-linecap="round"/>'
            )
          }
        ],
        [
          'Loops',
          {
            accent: '#38bdf8',
            selected:
              'rgba(56, 189, 248, 0.18)',
            border:
              'rgba(56, 189, 248, 0.34)',
            glyph: '↻',
            icon: toolboxSvg(
              '<path d="M7 8H16.5V5.5L20 9l-3.5 3.5V10H9.5a3.5 3.5 0 1 0 0 7H11" stroke="white" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/><path d="M17 16H7.5v2.5L4 15l3.5-3.5V14H14.5a3.5 3.5 0 1 1 0-7H13" stroke="white" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>'
            )
          }
        ],
        [
          'Math',
          {
            accent: '#14b8a6',
            selected:
              'rgba(20, 184, 166, 0.18)',
            border:
              'rgba(20, 184, 166, 0.34)',
            glyph: '∞',
            icon: toolboxSvg(
              '<path d="M6.5 15.5c-2.2 0-4-1.7-4-3.8s1.8-3.8 4-3.8c3.2 0 4.5 8.2 9 8.2 2.2 0 4-1.7 4-3.8s-1.8-3.8-4-3.8c-3.1 0-4.3 8.2-9 8.2Z" stroke="white" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>'
            )
          }
        ],
        [
          'Text',
          {
            accent: '#59c14f',
            selected:
              'rgba(89, 193, 79, 0.18)',
            border:
              'rgba(89, 193, 79, 0.34)',
            glyph: 'A',
            icon: toolboxSvg(
              '<path d="M7 18 11.2 6h1.6L17 18M8.5 14h7" stroke="white" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>'
            )
          }
        ],
        [
          'Variables',
          {
            accent: '#fb923c',
            selected:
              'rgba(251, 146, 60, 0.18)',
            border:
              'rgba(251, 146, 60, 0.34)',
            glyph: '▤',
            icon: toolboxSvg(
              '<rect x="5" y="6" width="14" height="4" rx="1.6" fill="white"/><rect x="5" y="14" width="14" height="4" rx="1.6" fill="white"/><circle cx="9" cy="8" r="1.2" fill="#fb923c"/><circle cx="15" cy="16" r="1.2" fill="#fb923c"/>'
            )
          }
        ],
        [
          'Functions',
          {
            accent: '#fbbf24',
            selected:
              'rgba(251, 191, 36, 0.18)',
            border:
              'rgba(251, 191, 36, 0.34)',
            glyph: 'ƒ',
            icon: toolboxSvg(
              '<path d="M10.2 19V9.5a3 3 0 0 1 3-3H16M8 12h8" stroke="white" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>'
            )
          }
        ],
        [
          'Messaging',
          {
            accent: '#ff6b57',
            selected:
              'rgba(255, 107, 87, 0.18)',
            border:
              'rgba(255, 107, 87, 0.34)',
            glyph: '✉',
            icon: toolboxSvg(
              '<path d="M7 17h6l4-4V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2Z" stroke="white" stroke-width="2" stroke-linejoin="round"/><path d="M10 10h4M10 13h2" stroke="white" stroke-width="2" stroke-linecap="round"/>'
            )
          }
        ],
        [
          'Color',
          {
            accent: '#a855f7',
            selected:
              'rgba(168, 85, 247, 0.18)',
            border:
              'rgba(168, 85, 247, 0.34)',
            glyph: '◍',
            icon: toolboxSvg(
              '<path d="M12 4.5c3.9 0 7 2.74 7 6.12 0 1.7-1.19 2.88-2.72 2.88h-1.14c-.63 0-1.14.44-1.14.98 0 .46.2.82.55 1.22.37.41.58.9.58 1.45 0 1.33-1.13 2.35-2.57 2.35-4.3 0-7.56-3.18-7.56-7.38 0-4.22 3.3-7.62 8-7.62Z" stroke="white" stroke-width="1.9" stroke-linejoin="round"/><circle cx="8.2" cy="10" r="1.2" fill="white"/><circle cx="11.6" cy="8.1" r="1.2" fill="white"/><circle cx="15.2" cy="9.4" r="1.2" fill="white"/><circle cx="8.9" cy="13.8" r="1.2" fill="white"/>'
            )
          }
        ],
        [
          'Displays',
          {
            accent: '#6d28d9',
            selected:
              'rgba(109, 40, 217, 0.18)',
            border:
              'rgba(109, 40, 217, 0.34)',
            glyph: '▣',
            icon: toolboxSvg(
              '<rect x="4.5" y="5.5" width="15" height="10.5" rx="2" stroke="white" stroke-width="2"/><path d="M9 19h6" stroke="white" stroke-width="2" stroke-linecap="round"/>'
            )
          }
        ],
        [
          'More Blocks',
          {
            accent: '#111827',
            selected:
              'rgba(17, 24, 39, 0.16)',
            border:
              'rgba(17, 24, 39, 0.28)',
            glyph: '✚',
            icon: toolboxSvg(
              '<rect x="5" y="5" width="6" height="6" rx="1.5" fill="white"/><rect x="13" y="5" width="6" height="6" rx="1.5" fill="white"/><rect x="5" y="13" width="6" height="6" rx="1.5" fill="white"/><path d="M14.2 16h4.6M16.5 13.7v4.6" stroke="white" stroke-width="2" stroke-linecap="round"/>'
            )
          }
        ]
      ]);

    const toolboxRoot =
      host.parentElement?.querySelector(
        '.blocklyToolboxDiv'
      ) ??
      host.querySelector(
        '.blocklyToolboxDiv'
      );

    if (!toolboxRoot) {
      return;
    }

    const rows = Array.from(
      toolboxRoot.querySelectorAll<HTMLElement>(
        '.blocklyTreeRow, .blocklyToolboxCategory'
      )
    );

    // Blockly renders the toolbox as SVG in some versions and HTML in others.
    // Keep an explicit text fallback so the category icon is visible in both.
    const visibleGlyphs: Record<string, string> = {
      '__default': String.fromCodePoint(0x2726),
      'Input/Output': String.fromCodePoint(0x21aa),
      'Sensors': String.fromCodePoint(0x224b),
      'Motion': String.fromCodePoint(0x2699),
      'Control': String.fromCodePoint(0x25a6),
      'Logic': String.fromCodePoint(0x2318),
      'Loops': String.fromCodePoint(0x21bb),
      'Math': String.fromCodePoint(0x221e),
      'Text': 'A',
      'Variables': String.fromCodePoint(0x25a4),
      'Functions': 'f',
      'Messaging': String.fromCodePoint(0x2709),
      'Color': String.fromCodePoint(0x25c9),
      'Displays': String.fromCodePoint(0x25a3),
      'More Blocks': String.fromCodePoint(0x271a)
    };

    rows.forEach((row) => {
      const label =
        row.querySelector<HTMLElement>(
          '.blocklyTreeLabel, .blocklyToolboxCategoryLabel'
        );

      const rawLabel =
        label?.getAttribute('data-superblocks-label') ??
        label?.textContent ??
        '';
      const normalized =
        normalizeCategoryName(
          rawLabel
        );

      const meta =
        categoryMeta.get(
          normalized
        ) ??
        categoryMeta.get(
          '__default'
        );

      if (!meta) {
        return;
      }

      const visibleGlyph =
        visibleGlyphs[normalized] ??
        visibleGlyphs.__default;
      meta.glyph = visibleGlyph;

      if (label) {
        label.setAttribute(
          'data-superblocks-label',
          normalized
        );
        label.textContent = normalized;
      }

      const category = normalized;

      row.setAttribute(
        'data-toolbox-category',
        category
      );
      row.classList.add(
        'superblocks-toolbox-row'
      );
      row.style.setProperty(
        '--toolbox-accent',
        meta.accent
      );
      row.style.setProperty(
        '--toolbox-selected',
        meta.selected
      );
      row.style.setProperty(
        '--toolbox-border',
        meta.border
      );
      row.style.setProperty(
        'background-color',
        meta.selected,
        'important'
      );
      row.style.setProperty(
        'border-color',
        meta.border,
        'important'
      );
      row.setAttribute(
        'data-toolbox-glyph',
        meta.glyph
      );

      row.parentElement?.setAttribute(
        'data-toolbox-category',
        category
      );
      row.parentElement?.setAttribute(
        'data-toolbox-glyph',
        meta.glyph
      );

      const contentHost =
        row.querySelector<HTMLElement>(
          '.blocklyTreeRowContentContainer'
        ) ?? row;

      let badge =
        contentHost.querySelector<HTMLElement>(
          '.superblocks-toolbox-badge'
        );

      if (!badge) {
        badge =
          document.createElement(
            'span'
          );
        badge.className =
          'superblocks-toolbox-badge';
        badge.setAttribute(
          'aria-hidden',
          'true'
        );

        const icon =
          document.createElement(
            'span'
          );
        icon.className =
          'superblocks-toolbox-icon';
        badge.append(icon);
        contentHost.prepend(badge);
      }

      let icon =
        badge.querySelector<HTMLElement>(
          '.superblocks-toolbox-icon'
        );

      if (!icon) {
        icon =
          document.createElement(
            'span'
          );
        icon.className =
          'superblocks-toolbox-icon';
        badge.append(icon);
      }

      badge.style.setProperty(
        '--toolbox-accent',
        meta.accent
      );
      badge.style.backgroundColor =
        meta.accent;
      // Keep a real text fallback because Blockly can replace its SVG skin
      // while the toolbox is being laid out or refreshed.
      const fallbackGlyphs: Record<string, string> = {
        'Input/Output': '↪',
        Sensors: '≋',
        Motion: '⚙',
        Control: '▦',
        Logic: '⌘',
        Loops: '↻',
        Math: '∞',
        Text: 'A',
        Variables: '▤',
        Functions: 'f',
        Messaging: '✉',
        Color: '◉',
        Displays: '▣',
        'More Blocks': '✚'
      };
      icon.textContent = fallbackGlyphs[normalized] ?? '✦';
      icon.innerHTML = meta.icon;
      icon.setAttribute('data-icon-name', normalized);
    });
  };

  const blocklyHost =
    useRef<HTMLDivElement>(null);
  const workAreaRef =
    useRef<HTMLDivElement>(null);
  const splitResizeRef =
    useRef<{
      active: boolean;
      startX: number;
      startWidth: number;
    } | null>(null);
  const serialOutputRef =
    useRef<HTMLPreElement>(null);
  const serialFollowOutputRef =
    useRef(true);
  const aiWebcamVideoRef =
    useRef<HTMLVideoElement>(null);
  const aiWebcamCanvasRef =
    useRef<HTMLCanvasElement>(null);
  const aiWebcamStreamRef =
    useRef<MediaStream | null>(null);
  const circuitCanvasRef =
    useRef<HTMLDivElement>(null);

  const workspaceRef =
    useRef<Blockly.WorkspaceSvg | null>(
      null
    );

  const openFileRef =
    useRef<HTMLInputElement>(null);
  const computerFolderInputRef =
    useRef<HTMLInputElement>(null);
  const libraryZipInputRef =
    useRef<HTMLInputElement>(null);

  const loadingProjectRef =
    useRef(false);

  const syncingFromPythonRef =
    useRef(false);
  const syncingWorkspaceImportRef =
    useRef(false);
  const protectArduinoEditorUntilRef =
    useRef(0);
  const protectPythonEditorUntilRef =
    useRef(0);
  const protectMicroPythonEditorUntilRef =
    useRef(0);
  const pythonEditorFocusedRef =
    useRef(false);
  const microPythonEditorFocusedRef =
    useRef(false);
  const preserveArduinoSourceRef =
    useRef(false);
  const boardDetectionInFlightRef =
    useRef(false);

  const suppressPythonSyncRef =
    useRef(false);

  const suppressMicroPythonSyncRef =
    useRef(false);
  const suppressArduinoSyncRef =
    useRef(false);
  const suppressArduinoEditorChangeRef =
    useRef<string | null>(null);
  const suppressPythonEditorChangeRef =
    useRef<string | null>(null);
  const suppressMicroPythonEditorChangeRef =
    useRef<string | null>(null);
  const ignoredArduinoEditorValueRef =
    useRef<string | null>(null);
  const arduinoCodeRevisionRef = useRef(0);
  const activeTabRef =
    useRef<EditorTab>('blocks');
  const workspaceRevisionRef =
    useRef(0);
  const editorSnapshotsRef =
    useRef<Partial<Record<EditorTab, EditorSnapshot>>>({});
  const pythonEditorRef =
    useRef<any>(null);
  const microPythonEditorRef =
    useRef<any>(null);
  const codeEditorRef =
    useRef<any>(null);
  const pythonDraftCodeRef =
    useRef(DEFAULT_PYTHON_CODE);
  const pythonCodeRef =
    useRef(DEFAULT_PYTHON_CODE);
  const microPythonDraftCodeRef =
    useRef(DEFAULT_MICROPYTHON_CODE);
  const microPythonCodeRef =
    useRef(DEFAULT_MICROPYTHON_CODE);
  const lastEditedSourceRef =
    useRef<
      | 'blocks'
      | 'python'
      | 'micropython'
      | 'code'
      | null
    >(null);

  const [
    projectName,
    setProjectName
  ] = useState('Untitled Project');

  const [projectNameDraft, setProjectNameDraft] =
    useState('Untitled Project');
  const [projectNameEditing, setProjectNameEditing] =
    useState(false);
  const projectNameTitleRef =
    useRef<HTMLDivElement | null>(null);
  const projectNameInputRef =
    useRef<HTMLInputElement | null>(null);
  const renameTimerRef =
    useRef<number | null>(null);

  function beginProjectNameEdit(): void {
    if (renameTimerRef.current !== null) {
      window.clearTimeout(renameTimerRef.current);
      renameTimerRef.current = null;
    }
    setProjectNameDraft(projectName);
    setProjectNameEditing(true);
  }

  function scheduleProjectNameEdit(): void {
    if (renameTimerRef.current !== null) {
      window.clearTimeout(renameTimerRef.current);
    }
    renameTimerRef.current = window.setTimeout(() => {
      renameTimerRef.current = null;
      beginProjectNameEdit();
    }, 260);
  }

  function commitProjectName(value = projectNameDraft): void {
    const nextName = normalizeProjectName(value);
    setProjectName(nextName);
    setProjectNameDraft(nextName);
    setProjectNameEditing(false);
    setDirty(true);
  }

  function cancelProjectNameEdit(): void {
    setProjectNameDraft(projectName);
    setProjectNameEditing(false);
  }

  useEffect(() => {
    if (!projectNameEditing) {
      setProjectNameDraft(projectName);
    }
  }, [projectName, projectNameEditing]);

  useEffect(() => {
    if (!projectNameEditing) {
      return;
    }
    const input = projectNameInputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, [projectNameEditing]);

  useEffect(() => {
    if (!projectNameEditing) {
      return;
    }
    const onOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && projectNameTitleRef.current?.contains(target)) {
        return;
      }
      commitProjectName();
    };
    document.addEventListener('pointerdown', onOutsidePointerDown);
    return () => document.removeEventListener('pointerdown', onOutsidePointerDown);
  }, [projectNameEditing, projectNameDraft]);

  const [code, setCode] =
    useState(EMPTY_ARDUINO_CODE);

  const [pythonCode, setPythonCode] =
    useState(DEFAULT_PYTHON_CODE);
  const [
    pythonDraftCode,
    setPythonDraftCode
  ] = useState(DEFAULT_PYTHON_CODE);

  const [
    microPythonCode,
    setMicroPythonCode
  ] = useState(DEFAULT_MICROPYTHON_CODE);
  const [
    microPythonDraftCode,
    setMicroPythonDraftCode
  ] = useState(DEFAULT_MICROPYTHON_CODE);

  useEffect(() => {
    pythonDraftCodeRef.current =
      pythonDraftCode;
  }, [pythonDraftCode]);

  useEffect(() => {
    pythonCodeRef.current = pythonCode;
  }, [pythonCode]);

  useEffect(() => {
    microPythonDraftCodeRef.current =
      microPythonDraftCode;
  }, [microPythonDraftCode]);

  useEffect(() => {
    microPythonCodeRef.current =
      microPythonCode;
  }, [microPythonCode]);

  function syncEditorModel(
    editor: any,
    nextValue: string,
    suppressRef: { current: string | null }
  ): void {
    if (!editor) return;

    try {
      const currentValue: string = typeof editor.getValue === 'function' ? editor.getValue() : '';
      if (currentValue === nextValue) {
        return;
      }

      suppressRef.current = nextValue;

      const model = typeof editor.getModel === 'function' ? editor.getModel() : null;
      if (!model || typeof model.applyEdits !== 'function') {
        if (typeof editor.setValue === 'function') {
          editor.setValue(nextValue);
        }
        return;
      }

      const currentLines = currentValue.split('\n');
      const nextLines = nextValue.split('\n');

      // Find common prefix lines
      let startLine = 0;
      while (
        startLine < currentLines.length &&
        startLine < nextLines.length &&
        currentLines[startLine] === nextLines[startLine]
      ) {
        startLine++;
      }

      // Find common suffix lines
      let currentEnd = currentLines.length - 1;
      let nextEnd = nextLines.length - 1;
      while (
        currentEnd >= startLine &&
        nextEnd >= startLine &&
        currentLines[currentEnd] === nextLines[nextEnd]
      ) {
        currentEnd--;
        nextEnd--;
      }

      const replacementLines = nextLines.slice(startLine, nextEnd + 1);
      const replacementText = replacementLines.join('\n');

      if (startLine > currentEnd) {
        // Pure insertion
        if (startLine >= currentLines.length) {
          // Appending to bottom
          const lastLineNum = Math.max(1, currentLines.length);
          const lastCol = (currentLines[lastLineNum - 1]?.length ?? 0) + 1;
          const insertText = (currentLines.length > 0 && (currentLines[lastLineNum - 1]?.length ?? 0) > 0 ? '\n' : '') + replacementText;
          model.applyEdits([
            {
              range: {
                startLineNumber: lastLineNum,
                startColumn: lastCol,
                endLineNumber: lastLineNum,
                endColumn: lastCol
              },
              text: insertText
            }
          ]);
        } else {
          // Inserting before startLine (0-indexed -> startLine + 1 in Monaco)
          const targetLineNum = startLine + 1;
          model.applyEdits([
            {
              range: {
                startLineNumber: targetLineNum,
                startColumn: 1,
                endLineNumber: targetLineNum,
                endColumn: 1
              },
              text: replacementText + '\n'
            }
          ]);
        }
      } else {
        // Replacement or deletion
        const startLineNum = startLine + 1;
        let endLineNum = currentEnd + 1;
        let endCol = (currentLines[currentEnd]?.length ?? 0) + 1;
        let textToInsert = replacementText;

        if (replacementLines.length === 0 && endLineNum < currentLines.length) {
          // Deleting entire lines: delete up to beginning of next line
          endLineNum += 1;
          endCol = 1;
        } else if (replacementLines.length > 0 && endLineNum < currentLines.length) {
          textToInsert = replacementText + '\n';
          endLineNum += 1;
          endCol = 1;
        }

        model.applyEdits([
          {
            range: {
              startLineNumber: startLineNum,
              startColumn: 1,
              endLineNumber: endLineNum,
              endColumn: endCol
            },
            text: textToInsert
          }
        ]);
      }
    } catch {
      suppressRef.current = nextValue;
      if (typeof editor.setValue === 'function') {
        editor.setValue(nextValue);
      }
    }
  }

  useEffect(() => {
    const editor = codeEditorRef.current;
    if (
      !editor ||
      (editor.hasTextFocus() &&
        lastEditedSourceRef.current === 'code')
    ) {
      return;
    }
    syncEditorModel(
      editor,
      code,
      suppressArduinoEditorChangeRef
    );
  }, [code]);

  useEffect(() => {
    const editor = pythonEditorRef.current;
    if (
      !editor ||
      (editor.hasTextFocus() &&
        lastEditedSourceRef.current === 'python')
    ) {
      return;
    }
    syncEditorModel(
      editor,
      pythonDraftCode,
      suppressPythonEditorChangeRef
    );
  }, [pythonDraftCode]);

  useEffect(() => {
    const editor = microPythonEditorRef.current;
    if (
      !editor ||
      (editor.hasTextFocus() &&
        lastEditedSourceRef.current === 'micropython')
    ) {
      return;
    }
    syncEditorModel(
      editor,
      microPythonDraftCode,
      suppressMicroPythonEditorChangeRef
    );
  }, [microPythonDraftCode]);

  function updateArduinoCode(
    nextCode: string,
    source: 'preserve' | 'generated'
  ): void {
    if (source === 'generated') {
      ignoredArduinoEditorValueRef.current = nextCode;
      window.setTimeout(() => {
        if (
          ignoredArduinoEditorValueRef.current ===
          nextCode
        ) {
          ignoredArduinoEditorValueRef.current = null;
        }
      }, 0);
    }

    preserveArduinoSourceRef.current =
      source === 'preserve';
    if (source === 'preserve') {
      arduinoCodeRevisionRef.current += 1;
    }
    setCode(nextCode);
  }

  async function convertArduinoEditorCode(
    source: string,
    revision = arduinoCodeRevisionRef.current
  ): Promise<void> {
    const workspace = workspaceRef.current;
    if (!workspace) return;

    if (!source.trim()) {
      Blockly.Events.disable();
      try {
        workspace.clear();
      } finally {
        Blockly.Events.enable();
      }
      updatePythonCode(DEFAULT_PYTHON_CODE, {
        source: 'generated',
        force: true
      });
      updateMicroPythonCode(DEFAULT_MICROPYTHON_CODE, {
        source: 'generated',
        force: true
      });
      setSyncNotes([]);
      setLatestArduinoConversionReport(null);
      setLog('Cleared Blocks and generated code because the Arduino editor is empty.');
      return;
    }

    protectArduinoEditorUntilRef.current = Date.now() + 2000;
    syncingFromPythonRef.current = true;
    syncingWorkspaceImportRef.current = true;
    let diagnostics: string[] = [];
    let syntaxNodes: Awaited<ReturnType<typeof parseArduinoSyntaxTree>> = [];
    let syntaxFallbackNote = '';

    try {
      setLatestArduinoConversionReport(
        analyseArduinoSource(source)
      );
      try {
        syntaxNodes = await parseArduinoSyntaxTree(source);
      } catch (syntaxError) {
        syntaxFallbackNote = `Syntax-tree parser unavailable; used the safe source-model fallback (${syntaxError instanceof Error ? syntaxError.message : 'unknown parser error'}).`;
      }
      if (revision !== arduinoCodeRevisionRef.current) {
        return;
      }
      const importResult = importTextIntoWorkspaceSafely(
        workspace,
        (target, input) => loadArduinoIntoWorkspace(target, input, syntaxNodes),
        source
      );
      diagnostics = importResult.diagnostics;
      if (!importResult.committed) {
        setLog('Arduino code needs review. Existing Blocks were kept unchanged.');
      } else {
        updatePythonCode(workspaceToPython(workspace, { fqbn }));
        updateMicroPythonCode(workspaceToMicroPython(workspace));
        setLog(`Converted Arduino editor code into ${workspace.getTopBlocks(false).length} block stack${workspace.getTopBlocks(false).length === 1 ? '' : 's'}.`);
      }
    } catch (conversionError) {
      diagnostics = [`Pasted Arduino code could not be converted safely: ${conversionError instanceof Error ? conversionError.message : 'Unknown conversion error'}`];
      setLog(diagnostics[0]);
    } finally {
      window.setTimeout(() => {
        syncingFromPythonRef.current = false;
        syncingWorkspaceImportRef.current = false;
      }, 0);
    }

    setSyncNotes(
      collectSyncNotes(
        diagnostics,
        preserveArduinoSourceRef.current
          ? ['Original Arduino code is being preserved. Use Refresh from Blocks only when you want to replace it with generated code.'].concat(syntaxFallbackNote ? [syntaxFallbackNote] : [])
          : syntaxFallbackNote ? [syntaxFallbackNote] : undefined
      )
    );
  }

  function updatePythonCode(
    nextCode: string,
    options?: {
      source?: 'user' | 'generated';
      force?: boolean;
    }
  ): void {
    const source =
      options?.source ?? 'generated';

    if (source === 'user') {
      protectPythonEditorUntilRef.current =
        Date.now() + 1000;
      setPythonDraftCode(nextCode);
      setPythonCode(nextCode);
      return;
    }

    if (
      !options?.force &&
      activeTabRef.current === 'python' &&
      (
        pythonEditorFocusedRef.current ||
        Date.now() <
          protectPythonEditorUntilRef.current
      )
    ) {
      return;
    }

    suppressPythonSyncRef.current = true;
    setPythonDraftCode(nextCode);
    setPythonCode(nextCode);
  }

  function updateMicroPythonCode(
    nextCode: string,
    options?: {
      source?: 'user' | 'generated';
      force?: boolean;
    }
  ): void {
    const source =
      options?.source ?? 'generated';

    if (source === 'user') {
      protectMicroPythonEditorUntilRef.current =
        Date.now() + 1000;
      setMicroPythonDraftCode(nextCode);
      setMicroPythonCode(nextCode);
      return;
    }

    if (
      !options?.force &&
      activeTabRef.current ===
        'micropython' &&
      (
        microPythonEditorFocusedRef.current ||
        Date.now() <
          protectMicroPythonEditorUntilRef.current
      )
    ) {
      return;
    }

    suppressMicroPythonSyncRef.current =
      true;
    setMicroPythonDraftCode(nextCode);
    setMicroPythonCode(nextCode);
  }

  function editorTextForTab(tab: EditorTab): string {
    if (tab === 'code') {
      return code;
    }
    if (tab === 'python') {
      return pythonDraftCodeRef.current;
    }
    if (tab === 'micropython') {
      return microPythonDraftCodeRef.current;
    }
    return '';
  }

  function rememberEditorSnapshot(tab: EditorTab): void {
    if (tab === 'blocks') {
      return;
    }

    editorSnapshotsRef.current[tab] = {
      text: editorTextForTab(tab),
      workspaceRevision: workspaceRevisionRef.current
    };
  }

  function restoreEditorSnapshot(
    tab: EditorTab,
    snapshot: EditorSnapshot
  ): void {
    if (tab === 'code') {
      updateArduinoCode(snapshot.text, 'preserve');
      return;
    }

    if (tab === 'python') {
      updatePythonCode(snapshot.text, {
        source: 'generated',
        force: true
      });
      return;
    }

    if (tab === 'micropython') {
      updateMicroPythonCode(snapshot.text, {
        source: 'generated',
        force: true
      });
    }
  }

  function invalidateEditorSnapshots(): void {
    workspaceRevisionRef.current += 1;
    editorSnapshotsRef.current = {};
  }

  function formatConversionNote(
    note: string,
    source: string
  ): string {
    if (/\bline\s+\d+\b/i.test(note)) {
      return note;
    }

    const candidate = note.match(/:\s*(.+)$/)?.[1]?.trim();
    const sourceLines = source.replace(/\r\n/g, '\n').split('\n');
    const lineIndex = candidate
      ? sourceLines.findIndex(line => line.includes(candidate))
      : -1;

    return `Line ${lineIndex >= 0 ? lineIndex + 1 : '—'}: ${note}`;
  }

  const [boards, setBoards] =
    useState<BoardOption[]>(
      presetBoards
    );
  const [
    detectedPorts,
    setDetectedPorts
  ] = useState<PortOption[]>([]);

  const [fqbn, setFqbn] =
    useState('arduino:avr:uno');

  const [port, setPort] =
    useState('');
  const [portWarning, setPortWarning] =
    useState('');
  const [manualPortMode, setManualPortMode] =
    useState(false);
  const [deviceBoardSearch, setDeviceBoardSearch] =
    useState('');
  const [favoriteBoards, setFavoriteBoards] =
    useState<string[]>(() => {
      try {
        const parsed = JSON.parse(window.localStorage.getItem('sb.device.favorites') ?? '[]');
        return Array.isArray(parsed) ? parsed.filter(item => typeof item === 'string') : [];
      } catch {
        return [];
      }
    });

  useEffect(() => {
    try {
      window.localStorage.setItem('sb.device.favorites', JSON.stringify(favoriteBoards));
    } catch {
      // Device favourites are optional when browser storage is unavailable.
    }
  }, [favoriteBoards]);

  const [log, setLog] = useState(
    'Ready. Create a project or drag blocks into the workspace.'
  );
  const [syncNotes, setSyncNotes] =
    useState<string[]>([]);
  const [
    latestArduinoConversionReport,
    setLatestArduinoConversionReport
  ] = useState<ArduinoConversionReport | null>(
    null
  );
  const [
    gatewayStatus,
    setGatewayStatus
  ] = useState<GatewayStatusResponse | null>(
    DEMO_GATEWAY_STATUS
  );

  const [busy, setBusy] =
    useState(false);

  const [serialBusy, setSerialBusy] =
    useState(false);

  const [
    installingLibraryId,
    setInstallingLibraryId
  ] = useState<string | null>(null);

  const [customLibraryName, setCustomLibraryName] =
    useState('');
  const [librarySearchResults, setLibrarySearchResults] =
    useState<Array<{ name: string; description: string }>>([]);
  const [librarySearchBusy, setLibrarySearchBusy] =
    useState(false);

  const [libraryManagerOpen, setLibraryManagerOpen] =
    useState(false);

  const [installedLibraryNames, setInstalledLibraryNames] =
    useState<string[]>([]);
  const [librariesRefreshing, setLibrariesRefreshing] =
    useState(false);
  const [installedCorePlatforms, setInstalledCorePlatforms] =
    useState<string[]>([]);
  const [coresRefreshing, setCoresRefreshing] =
    useState(false);
  const [installingCorePlatform, setInstallingCorePlatform] =
    useState<string | null>(null);
  const [installedCoreVersions, setInstalledCoreVersions] =
    useState<Record<string, string>>({});
  const [boardManagerOpen, setBoardManagerOpen] =
    useState(false);
  const [boardManagerTab, setBoardManagerTab] =
    useState<'installed' | 'available' | 'updates'>('installed');
  const [boardManagerSearch, setBoardManagerSearch] =
    useState('');
  const [expandedCorePlatform, setExpandedCorePlatform] =
    useState<string | null>(null);

  const [
    serialConnected,
    setSerialConnected
  ] = useState(false);

  const [serialBaud, setSerialBaud] =
    useState('9600');
  const [serialLineEnding, setSerialLineEnding] =
    useState<'none' | 'newline' | 'carriage' | 'both'>('newline');
  const [serialSendText, setSerialSendText] =
    useState('');

  const [
    serialOutput,
    setSerialOutput
  ] = useState('');
  const [
    bottomPanel,
    setBottomPanel
  ] = useState<'serial' | 'console'>(
    () => {
      try { return (window.localStorage.getItem('sb.layout.bottomPanel') as 'serial' | 'console') || 'serial'; }
      catch { return 'serial'; }
    }
  );

  const [dirty, setDirty] =
    useState(true);
  const [
    recentProjects,
    setRecentProjects
  ] = useState<RecentProjectEntry[]>([]);
  const [
    activityLog,
    setActivityLog
  ] = useState<ActivityLogEntry[]>([]);
  const [
    lastSavedAt,
    setLastSavedAt
  ] = useState<string | null>(null);
  const [
    lastAutosavedAt,
    setLastAutosavedAt
  ] = useState<string | null>(null);
  const [
    buildStatus,
    setBuildStatus
  ] = useState<
    | 'idle'
    | 'detecting'
    | 'compiling'
    | 'uploading'
    | 'serial'
    | 'error'
  >('idle');

  const [
    selectedExampleId,
    setSelectedExampleId
  ] = useState(
    hardwareExamples[0]?.id ?? ''
  );
  const [
    exampleDifficultyFilter,
    setExampleDifficultyFilter
  ] = useState<
    'All' | 'Beginner' | 'Intermediate' | 'Advanced'
  >('All');
  const [
    exampleBoardFilter,
    setExampleBoardFilter
  ] = useState<
    'all' | 'uno' | 'esp32' | 'esp32cam'
  >('all');
  const [
    exampleSearch,
    setExampleSearch
  ] = useState('');
  const [
    workspaceBlockCount,
    setWorkspaceBlockCount
  ] = useState(0);
  const [
    selectedBlockLabel,
    setSelectedBlockLabel
  ] = useState('No block selected');
  const [
    blockSearch,
    setBlockSearch
  ] = useState('');
  const [
    filesSearch,
    setFilesSearch
  ] = useState('');
  const [
    computerFolderName,
    setComputerFolderName
  ] = useState('');
  const [
    computerFiles,
    setComputerFiles
  ] = useState<ComputerFileEntry[]>([]);
  const [
    editorLayoutMode,
    setEditorLayoutMode
  ] = useState<EditorLayoutMode>(() => {
    try { return (window.localStorage.getItem('sb.layout.splitMode') as EditorLayoutMode) || 'split'; }
    catch { return 'split'; }
  });
  const [
    learningMode,
    setLearningMode
  ] = useState(false);
  const [openEditorMenu, setOpenEditorMenu] = useState<string | null>(null);
  const [
    splitPaneWidth,
    setSplitPaneWidth
  ] = useState(() => {
    try { const saved = Number(window.localStorage.getItem('sb.layout.split') ?? 44); return Number.isFinite(saved) ? Math.min(68, Math.max(32, saved)) : 44; }
    catch { return 44; }
  });
  const [dockHeight, setDockHeight] = useState(() => {
    try { const saved = Number(window.localStorage.getItem('sb.layout.dock') ?? 220); return Number.isFinite(saved) ? Math.min(440, Math.max(130, saved)) : 220; }
    catch { return 220; }
  });
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    try { const saved = Number(window.localStorage.getItem('sb.layout.sidebar') ?? 316); return Number.isFinite(saved) ? Math.min(440, Math.max(230, saved)) : 316; }
    catch { return 316; }
  });
  const [paletteWidth, setPaletteWidth] = useState(() => {
    try { const saved = Number(window.localStorage.getItem('sb.layout.palette') ?? 220); return Number.isFinite(saved) ? Math.min(350, Math.max(175, saved)) : 220; }
    catch { return 220; }
  });
  const [flyoutWidth, setFlyoutWidth] = useState(() => {
    try { const saved = Number(window.localStorage.getItem('sb.layout.flyout') ?? 280); return Number.isFinite(saved) ? Math.min(380, Math.max(180, saved)) : 280; }
    catch { return 280; }
  });
  const [
    autosaveAvailable,
    setAutosaveAvailable
  ] = useState(false);
  const blockCatalog = useMemo(
    () => buildBlockCatalog(toolbox),
    []
  );

  const filteredExamples = useMemo(
    () =>
      hardwareExamples.filter(
        example => {
          const query = exampleSearch.trim().toLowerCase();
          const matchesSearch = !query || `${example.name} ${example.category} ${example.description} ${example.hardware.join(' ')}`.toLowerCase().includes(query);
          return matchesSearch &&
          (exampleDifficultyFilter ===
            'All' ||
            example.difficulty ===
              exampleDifficultyFilter) &&
          (exampleBoardFilter ===
            'all' ||
            example.boards.includes(
              exampleBoardFilter
            ));
        }
      ),
    [
      exampleDifficultyFilter,
      exampleBoardFilter,
      exampleSearch
    ]
  );

  const selectedExample = useMemo(
    () =>
      filteredExamples.find(
        example =>
          example.id ===
          selectedExampleId
      ) ??
      filteredExamples[0] ??
      hardwareExamples[0],
    [
      selectedExampleId,
      filteredExamples
    ]
  );

  const matchingRecentProjects = useMemo(() => {
    const query = filesSearch.trim().toLowerCase();
    if (!query) return recentProjects;
    return recentProjects.filter(entry =>
      `${entry.name} ${entry.fqbn} ${entry.port} superblocks`.toLowerCase().includes(query)
    );
  }, [filesSearch, recentProjects]);

  const buildStatusLabel = useMemo(() => {
    switch (buildStatus) {
      case 'detecting':
        return 'Detecting board';
      case 'compiling':
        return 'Compiling';
      case 'uploading':
        return 'Uploading';
      case 'serial':
        return 'Serial open';
      case 'error':
        return 'Needs attention';
      default:
        return serialConnected
          ? 'Board connected'
          : port.trim()
            ? 'Board ready'
            : 'Idle';
    }
  }, [buildStatus, port, serialConnected]);

  const [
    activeTab,
    setActiveTab
  ] = useState<EditorTab>(() => {
    try { return (window.localStorage.getItem('sb.layout.tab') as EditorTab) || 'blocks'; }
    catch { return 'blocks'; }
  });

  const isCodeTab =
    activeTab !== 'blocks';
  const isSplitMode =
    isCodeTab &&
    editorLayoutMode === 'split';
  const filteredBlockCatalog =
    useMemo(() => {
      const query =
        blockSearch.trim().toLowerCase();

      if (!query) {
        return blockCatalog.slice(0, 14);
      }

      return blockCatalog
        .filter(
          entry =>
            entry.label
              .toLowerCase()
              .includes(query) ||
            entry.category
              .toLowerCase()
              .includes(query) ||
            entry.type
              .toLowerCase()
              .includes(query)
        )
        .slice(0, 18);
    }, [blockCatalog, blockSearch]);

  const [
    inspectorOpen,
    setInspectorOpen
  ] = useState(() => {
    try { return window.localStorage.getItem('sb.layout.inspector') === 'true'; }
    catch { return false; }
  });
  const [
    blocksSidebarSection,
    setBlocksSidebarSection
  ] = useState<BlocksSidebarSection>(() => {
    try { return (window.localStorage.getItem('sb.layout.section') as BlocksSidebarSection) || 'device'; }
    catch { return 'device'; }
  });
  const [
    blocksSidebarCollapsed,
    setBlocksSidebarCollapsed
  ] = useState(() => {
    try { return window.localStorage.getItem('sb.layout.sidebarCollapsed') === 'true'; }
    catch { return false; }
  });
  const [
    bottomDockCollapsed,
    setBottomDockCollapsed
  ] = useState(true);
  const [bottomDockMaximized, setBottomDockMaximized] = useState(false);
  useEffect(() => {
    try {
      window.localStorage.setItem('sb.layout.split', String(splitPaneWidth));
      window.localStorage.setItem('sb.layout.dock', String(dockHeight));
      window.localStorage.setItem('sb.layout.sidebar', String(sidebarWidth));
      window.localStorage.setItem('sb.layout.palette', String(paletteWidth));
      window.localStorage.setItem('sb.layout.flyout', String(flyoutWidth));
      window.localStorage.setItem('sb.layout.tab', activeTab);
      window.localStorage.setItem('sb.layout.splitMode', editorLayoutMode);
      window.localStorage.setItem('sb.layout.bottomPanel', bottomPanel);
      window.localStorage.setItem('sb.layout.inspector', String(inspectorOpen));
      window.localStorage.setItem('sb.layout.section', blocksSidebarSection);
      window.localStorage.setItem('sb.layout.sidebarCollapsed', String(blocksSidebarCollapsed));
    } catch { /* Layout preferences are optional. */ }
  }, [splitPaneWidth, dockHeight, sidebarWidth, paletteWidth, flyoutWidth, activeTab, editorLayoutMode, bottomPanel, inspectorOpen, blocksSidebarSection, blocksSidebarCollapsed]);
  useEffect(() => {
    const resizeToolbox = () => {
      const toolboxDiv = blocklyHost.current?.querySelector<HTMLElement>('.blocklyToolboxDiv');
      if (toolboxDiv) { toolboxDiv.style.width = `${paletteWidth}px`; if (workspaceRef.current) Blockly.svgResize(workspaceRef.current); }
      applyFlyoutWidth(flyoutWidth);
    };
    resizeToolbox();
    const timer = window.setTimeout(resizeToolbox, 120);
    return () => window.clearTimeout(timer);
  }, [paletteWidth, flyoutWidth]);
  useEffect(() => {
    if (workspaceRef.current) {
      Blockly.svgResize(workspaceRef.current);
      const timer = window.setTimeout(() => {
        if (workspaceRef.current) Blockly.svgResize(workspaceRef.current);
      }, 100);
      return () => window.clearTimeout(timer);
    }
  }, [dockHeight, bottomDockCollapsed, bottomDockMaximized]);
  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTextEntry = Boolean(target && (target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.closest('.monaco-editor')));
      if (event.key === 'F2') {
        if (isTextEntry) return;
        event.preventDefault();
        beginProjectNameEdit();
        return;
      }
      if (!event.ctrlKey && !event.metaKey) return;
      if (isTextEntry) return;
      const key = event.key.toLowerCase();
      if (key === 's') { event.preventDefault(); void saveProject(); }
      else if (key === 'o') { event.preventDefault(); requestOpenProject(); }
      else if (key === 'z' && event.shiftKey || key === 'y') { event.preventDefault(); redoWorkspace(); }
      else if (key === 'z') { event.preventDefault(); undoWorkspace(); }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [saveProject, undoWorkspace, redoWorkspace, projectName]);
  useEffect(() => {
    const closeMenus = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenEditorMenu(null);
    };
    window.addEventListener('keydown', closeMenus);
    return () => window.removeEventListener('keydown', closeMenus);
  }, []);
  const [
    currentView,
    setCurrentView
  ] = useState<PlatformView>(
    desktopOnly ? 'blocks' : 'home'
  );
  const [aiPrompt, setAiPrompt] =
    useState(
      'Summarize the sensor data for a grade 8 robotics class.'
    );
  const [aiStudioScreen, setAiStudioScreen] =
    useState<
      'projects' | 'create' | 'workspace'
    >('projects');
  const [aiSearch, setAiSearch] =
    useState('');
  const [aiProjectFilter, setAiProjectFilter] =
    useState<
      'all' | 'draft' | 'trained'
    >('all');
  const [aiProjectName, setAiProjectName] =
    useState('');
  const [
    aiProjectDescription,
    setAiProjectDescription
  ] = useState('');
  const [
    aiProjectType,
    setAiProjectType
  ] = useState<AiProjectType>(
    'image_classifier'
  );
  const [
    aiProjects,
    setAiProjects
  ] = useState<AiProject[]>(
    AI_STARTER_PROJECTS
  );
  const [
    activeAiProjectId,
    setActiveAiProjectId
  ] = useState<string | null>(
    AI_STARTER_PROJECTS[0]?.id ?? null
  );
  const [
    aiTestingInput,
    setAiTestingInput
  ] = useState('');
  const [
    aiTestingResult,
    setAiTestingResult
  ] = useState('');
  const [
    aiStudioNotice,
    setAiStudioNotice
  ] = useState('');
  const [aiResponse, setAiResponse] =
    useState('');
  const [aiVisionPrompt, setAiVisionPrompt] =
    useState(
      'Describe what this classroom camera image shows.'
    );
  const [aiVisionResponse, setAiVisionResponse] =
    useState('');
  const [aiImageName, setAiImageName] =
    useState('');
  const [aiBusy, setAiBusy] =
    useState(false);
  const [
    aiWebcamOpen,
    setAiWebcamOpen
  ] = useState(false);
  const [
    aiWebcamClassId,
    setAiWebcamClassId
  ] = useState<string | null>(null);
  const [
    aiWebcamError,
    setAiWebcamError
  ] = useState('');
  const [
    pythonStudioTemplateId,
    setPythonStudioTemplateId
  ] = useState(
    PYTHON_STUDIO_TEMPLATES[0]?.id ?? ''
  );
  const [
    pythonStudioCode,
    setPythonStudioCode
  ] = useState(
    PYTHON_STUDIO_TEMPLATES[0]?.code ?? ''
  );
  const [
    pythonStudioNotes,
    setPythonStudioNotes
  ] = useState(
    PYTHON_STUDIO_TEMPLATES[0]?.note ?? ''
  );
  const [
    pythonStudioOutput,
    setPythonStudioOutput
  ] = useState(
    'Run a template to preview classroom-friendly output here.'
  );
  const [
    circuitBoard,
    setCircuitBoard
  ] = useState('Arduino Uno');
  const [
    circuitComponents,
    setCircuitComponents
  ] = useState<CircuitComponent[]>(
    CIRCUIT_STARTER_COMPONENTS
  );
  const [
    circuitNotes,
    setCircuitNotes
  ] = useState(
    'Start by choosing a board, then add the parts you want to wire together.'
  );
  const [
    activeCircuitDrag,
    setActiveCircuitDrag
  ] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const [
    circuitWires,
    setCircuitWires
  ] = useState<CircuitWire[]>([]);
  const [
    selectedCircuitNode,
    setSelectedCircuitNode
  ] = useState<string | null>(null);
  const [
    circuitPartSearch,
    setCircuitPartSearch
  ] = useState('');
  const [
    circuitPartCategory,
    setCircuitPartCategory
  ] = useState<
    | 'All'
    | 'Boards'
    | 'Power'
    | 'Input'
    | 'Output'
    | 'Display'
    | 'Motion'
    | 'AI / Camera'
  >('All');
  const [
    selectedCircuitComponentId,
    setSelectedCircuitComponentId
  ] = useState<string | null>(null);
  const [
    teacherLessons,
    setTeacherLessons
  ] = useState<TeacherLesson[]>(
    TEACHER_STARTER_LESSONS
  );
  const [
    teacherStudents,
    setTeacherStudents
  ] = useState<TeacherStudent[]>(
    TEACHER_STARTER_STUDENTS
  );
  const [
    teacherLessonTitle,
    setTeacherLessonTitle
  ] = useState('New robotics lesson');
  const [
    teacherLessonBoard,
    setTeacherLessonBoard
  ] = useState('Arduino Uno');
  const [
    teacherLessonLevel,
    setTeacherLessonLevel
  ] = useState('Beginner');
  const [
    teacherLessonModule,
    setTeacherLessonModule
  ] = useState('Blocks Studio');
  const [
    teacherLessonInstructions,
    setTeacherLessonInstructions
  ] = useState(
    'Students should build, upload, observe output, and explain what each section does.'
  );
  const [
    teacherLessonExpected,
    setTeacherLessonExpected
  ] = useState(
    'A working program on hardware plus a short explanation of the result.'
  );

  useEffect(() => {
    if (!activeCircuitDrag) {
      return undefined;
    }

    const dragState =
      activeCircuitDrag;

    function handlePointerMove(
      event: PointerEvent
    ): void {
      const canvas =
        circuitCanvasRef.current;

      if (!canvas) {
        return;
      }

      const rect =
        canvas.getBoundingClientRect();
      const snappedX =
        snapCircuitPoint(
          event.clientX -
            rect.left -
            dragState.offsetX
        );
      const snappedY =
        snapCircuitPoint(
          event.clientY -
            rect.top -
            dragState.offsetY
        );

      moveCircuitComponent(
        dragState.id,
        clampCircuitPoint(
          snappedX,
          CIRCUIT_CANVAS_WIDTH -
            CIRCUIT_COMPONENT_WIDTH
        ),
        clampCircuitPoint(
          snappedY,
          CIRCUIT_CANVAS_HEIGHT -
            CIRCUIT_COMPONENT_HEIGHT
        )
      );
    }

    function handlePointerUp(): void {
      setActiveCircuitDrag(null);
    }

    window.addEventListener(
      'pointermove',
      handlePointerMove
    );
    window.addEventListener(
      'pointerup',
      handlePointerUp
    );

    return () => {
      window.removeEventListener(
        'pointermove',
        handlePointerMove
      );
      window.removeEventListener(
        'pointerup',
        handlePointerUp
      );
    };
  }, [activeCircuitDrag]);

  const filteredAiProjects = useMemo(
    () =>
      aiProjects.filter(project => {
        const haystack =
          `${project.name} ${project.description} ${project.type}`.toLowerCase();
        const matchesSearch =
          haystack.includes(
            aiSearch.trim().toLowerCase()
          );
        const matchesStatus =
          aiProjectFilter ===
            'all' ||
          (aiProjectFilter ===
            'trained' &&
            project.trained) ||
          (aiProjectFilter ===
            'draft' &&
            !project.trained);

        return (
          matchesSearch &&
          matchesStatus
        );
      }),
    [aiProjectFilter, aiProjects, aiSearch]
  );

  const activeAiProject = useMemo(
    () =>
      aiProjects.find(
        project =>
          project.id ===
          activeAiProjectId
      ) ?? null,
    [aiProjects, activeAiProjectId]
  );
  const aiProjectSummary =
    useMemo(() => {
      const trainedCount =
        aiProjects.filter(
          project => project.trained
        ).length;
      const totalClasses =
        aiProjects.reduce(
          (sum, project) =>
            sum +
            project.classes.length,
          0
        );
      const totalSamples =
        aiProjects.reduce(
          (sum, project) =>
            sum +
            project.classes.reduce(
              (classSum, item) =>
                classSum +
                item.samples,
              0
            ),
          0
        );

      return {
        trainedCount,
        draftCount:
          aiProjects.length -
          trainedCount,
        totalClasses,
        totalSamples
      };
    }, [aiProjects]);

  const activeAiProjectTotals =
    useMemo(() => {
      if (!activeAiProject) {
        return {
          classes: 0,
          samples: 0
        };
      }

      return {
        classes:
          activeAiProject.classes
            .length,
        samples:
          activeAiProject.classes.reduce(
            (sum, item) =>
              sum + item.samples,
            0
          )
      };
    }, [activeAiProject]);

  const selectedCorePlatform = useMemo(
    () => corePlatformForFqbn(fqbn),
    [fqbn]
  );

  const selectedCoreInstalled = useMemo(
    () => installedCorePlatforms.some(platform => platform === selectedCorePlatform),
    [installedCorePlatforms, selectedCorePlatform]
  );

  const selectedBoard = useMemo(
    () =>
      boards.find(
        board =>
          board.fqbn === fqbn
      ),
    [boards, fqbn]
  );

  const filteredDeviceBoards = useMemo(() => {
    const query = deviceBoardSearch.trim().toLowerCase();
    return [...boards]
      .filter(board => !query || `${board.name} ${board.fqbn}`.toLowerCase().includes(query))
      .sort((left, right) => {
        const leftFavourite = favoriteBoards.includes(left.fqbn) ? 0 : 1;
        const rightFavourite = favoriteBoards.includes(right.fqbn) ? 0 : 1;
        return leftFavourite - rightFavourite || left.name.localeCompare(right.name);
      });
  }, [boards, deviceBoardSearch, favoriteBoards]);

  const deviceStatus = useMemo(() => {
    if (buildStatus === 'detecting') {
      return { label: 'Checking connected boards…', detail: 'Reading the detected ports.', tone: 'checking' };
    }
    if (buildStatus === 'error') {
      return { label: 'Error', detail: log.split('\n')[0] || 'Board detection failed.', tone: 'error' };
    }
    if (portWarning) {
      return { label: 'Selected port is missing', detail: portWarning, tone: 'warning' };
    }
    if (!port.trim()) {
      return { label: 'No port selected', detail: 'Connect a board or choose a port.', tone: 'empty' };
    }
    if (!selectedBoard) {
      return { label: 'No board found', detail: `${port.trim()} is available, but its board is not identified.`, tone: 'empty' };
    }
    if (!selectedCoreInstalled) {
      return { label: 'Core missing', detail: `${selectedCorePlatform} needs installation before building.`, tone: 'warning' };
    }
    return {
      label: serialConnected ? 'Serial monitor open' : 'Ready',
      detail: `${selectedBoard.name} on ${port.trim()}`,
      tone: 'ready'
    };
  }, [buildStatus, log, port, portWarning, selectedBoard, selectedCoreInstalled, selectedCorePlatform, serialConnected]);

  const boardProfile = useMemo(
    () => findBoardProfile(fqbn),
    [fqbn]
  );

  const currentBoardId = useMemo(
    () => boardIdForFqbn(fqbn),
    [fqbn]
  );

  const sketchInsights = useMemo(
    () => analyzeSketch(code, fqbn),
    [code, fqbn]
  );

  const requiredLibraries = useMemo(
    () => detectLibraries(code),
    [code]
  );
  const availableLibraries = useMemo(
    () => {
      const requiredIds = new Set(
        requiredLibraries.map(
          library => library.id
        )
      );

      const suggestedLibraries = [
        ...requiredLibraries,
        ...libraryRequirements.filter(
          library =>
            !requiredIds.has(
              library.id
            )
        )
      ];

      const suggestedNames = new Set(
        suggestedLibraries.flatMap(library => [
          library.displayName,
          library.installName
        ]).map(name => name.toLowerCase())
      );
      const installedLibraries: LibraryRequirement[] = installedLibraryNames
        .filter(name => !suggestedNames.has(name.toLowerCase()))
        .map(name => ({
          id: `installed-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          displayName: name,
          installName: name,
          includes: [],
          note: 'Installed on this computer.'
        }));

      return [...suggestedLibraries, ...installedLibraries];
    },
    [requiredLibraries, installedLibraryNames]
  );

  const visibleBoardManagerCores = useMemo(() => {
    const query = boardManagerSearch.trim().toLowerCase();
    const matches = BOARD_MANAGER_CORES.filter(core =>
      !query || `${core.family} ${core.name} ${core.platform} ${core.boards.join(' ')}`.toLowerCase().includes(query)
    );

    if (boardManagerTab === 'available') {
      return matches.filter(core => !installedCorePlatforms.includes(core.platform));
    }
    if (boardManagerTab === 'updates') {
      return [];
    }
    return matches.filter(core => installedCorePlatforms.includes(core.platform));
  }, [boardManagerSearch, boardManagerTab, installedCorePlatforms]);

  const installedLibrarySet = useMemo(
    () =>
      new Set(
        installedLibraryNames.map(name =>
          name.toLowerCase()
        )
      ),
    [installedLibraryNames]
  );

  function libraryIsInstalled(
    library: LibraryRequirement
  ): boolean {
    return [
      library.id,
      library.displayName,
      library.installName
    ].some(name =>
      installedLibrarySet.has(name.toLowerCase())
    );
  }

  const activeCheatsheet = useMemo(() => {
    if (activeTab === 'micropython') {
      return MICROPYTHON_CHEATSHEET;
    }

    if (activeTab === 'code') {
      return ARDUINO_CHEATSHEET;
    }

    return ROBOTICS_PYTHON_CHEATSHEET;
  }, [activeTab]);

  const exampleBoardSummary = useMemo(
    () =>
      (selectedExample?.boards ?? [])
        .map(boardId => BOARD_FQBN_BY_ID[boardId] ? presetBoards.find(board => board.fqbn === BOARD_FQBN_BY_ID[boardId])?.name ?? boardId : boardId)
        .join(', '),
    [selectedExample]
  );
  const activeModule = useMemo(
    () =>
      platformModules.find(
        module =>
          module.id ===
          currentView
      ) ?? null,
    [currentView]
  );
  const activeStarter = useMemo(
    () =>
      currentView !== 'home' &&
      currentView !== 'blocks'
        ? moduleStarters[currentView]
        : null,
    [currentView]
  );
  const pythonStudioChecklist =
    useMemo(() => {
      const codeLower =
        pythonStudioCode.toLowerCase();
      return [
        {
          label: 'Uses setup()',
          done:
            codeLower.includes(
              'def setup'
            )
        },
        {
          label: 'Uses loop()',
          done:
            codeLower.includes(
              'def loop'
            )
        },
        {
          label: 'Has output/debug lines',
          done:
            codeLower.includes(
              'print('
            )
        },
        {
          label: 'Touches hardware logic',
          done:
            codeLower.includes(
              'pin'
            ) ||
            codeLower.includes(
              'sensor'
            ) ||
            codeLower.includes(
              'wifi'
            )
        }
      ];
    }, [pythonStudioCode]);

  const recentPayloads =
    gatewayStatus?.snapshot
      ?.recentIotPayloads ?? [];
  const iotNumericSummary =
    useMemo(() => {
      const stats = new Map<
        string,
        {
          total: number;
          count: number;
          latest: number;
        }
      >();

      for (const entry of recentPayloads) {
        for (const [key, value] of Object.entries(
          entry.payload
        )) {
          if (
            typeof value !==
            'number'
          ) {
            continue;
          }

          const current =
            stats.get(key) ?? {
              total: 0,
              count: 0,
              latest: value
            };

          stats.set(key, {
            total:
              current.total + value,
            count:
              current.count + 1,
            latest: value
          });
        }
      }

      return Array.from(
        stats.entries()
      ).map(([name, data]) => ({
        name,
        latest: data.latest,
        average:
          data.total / data.count
      }));
    }, [recentPayloads]);

  const circuitReadyChecklist =
    useMemo(
      () => [
        {
          label: 'Board selected',
          done: !!circuitBoard
        },
        {
          label: 'At least 2 parts added',
          done:
            circuitComponents.length >= 2
        },
        {
          label: 'Input device present',
          done: circuitComponents.some(
            component =>
              /button|sensor/i.test(
                component.name
              )
          )
        },
        {
          label: 'Output device present',
          done: circuitComponents.some(
            component =>
              /led|buzzer|servo|relay|display/i.test(
                component.name
              )
          )
        }
      ],
      [circuitBoard, circuitComponents]
    );

  const teacherClassSummary =
    useMemo(() => {
      const readyBoards =
        teacherStudents.filter(
          student => student.boardReady
        ).length;
      const submitted =
        teacherStudents.filter(
          student =>
            student.status ===
            'Submitted'
        ).length;
      const averageProgress =
        teacherStudents.length
          ? Math.round(
              teacherStudents.reduce(
                (sum, student) =>
                  sum +
                  student.progress,
                0
              ) /
                teacherStudents.length
            )
          : 0;

      return {
        readyBoards,
        submitted,
        averageProgress
      };
    }, [teacherStudents]);

  const syncWarningCount = useMemo(
    () =>
      syncNotes.filter(note =>
        /unsupported|preserv|placeholder|empty|custom|notes:/i.test(
          note
        )
      ).length,
    [syncNotes]
  );

  const projectHealthChecklist = useMemo(
    () => [
      {
        label: 'Project has live workspace blocks',
        done: workspaceBlockCount > 0
      },
      {
        label: 'Arduino code has setup() and loop()',
        done:
          /void\s+setup\s*\(/.test(
            code
          ) &&
          /void\s+loop\s*\(/.test(
            code
          )
      },
      {
        label: 'Board profile is known',
        done: !!boardProfile
      },
      {
        label: 'Port is selected or connected',
        done:
          !!port.trim() ||
          serialConnected
      },
      {
        label: 'Conversion warnings are low',
        done:
          syncWarningCount === 0
      },
      {
        label: 'Sketch checks are mostly clean',
        done:
          sketchInsights.filter(
            item =>
              item.level ===
              'warning'
          ).length <= 1
      }
    ],
    [
      workspaceBlockCount,
      code,
      boardProfile,
      port,
      serialConnected,
      syncWarningCount,
      sketchInsights
    ]
  );

  const projectHealthScore = useMemo(
    () =>
      projectHealthChecklist.filter(
        item => item.done
      ).length,
    [projectHealthChecklist]
  );

  const projectHealthLabel = useMemo(() => {
    const ratio =
      projectHealthChecklist.length
        ? projectHealthScore /
          projectHealthChecklist.length
        : 0;

    if (ratio >= 0.84) {
      return 'Demo ready';
    }
    if (ratio >= 0.6) {
      return 'Mostly ready';
    }
    return 'Needs work';
  }, [
    projectHealthChecklist.length,
    projectHealthScore
  ]);

  const conversionReadiness = useMemo(
    () => ({
      arduinoToBlocks:
        preserveArduinoSourceRef.current
          ? 'Preserved source'
          : syncWarningCount === 0
            ? 'Aligned'
            : 'Review needed',
      blocksToPython:
        /Unsupported block/i.test(
          pythonCode
        ) ||
        /Unsupported/i.test(
          microPythonCode
        )
          ? 'Partial'
          : 'Healthy',
      pythonToBlocks:
        activeTab === 'python' &&
        lastEditedSourceRef.current ===
          'python'
          ? 'Live'
          : 'Available',
      microPythonToBlocks:
        activeTab ===
          'micropython' &&
        lastEditedSourceRef.current ===
          'micropython'
          ? 'Live'
          : 'Available'
    }),
    [
      syncWarningCount,
      pythonCode,
      microPythonCode,
      activeTab
    ]
  );

  const dependencySummary = useMemo(() => {
    const ids = new Set(
      requiredLibraries.map(
        library => library.id
      )
    );

    return {
      total:
        requiredLibraries.length,
      installable:
        requiredLibraries.filter(
          library =>
            library.installable !==
            false
        ).length,
      core:
        requiredLibraries.filter(
          library =>
            library.installable ===
            false
        ).length,
      hasRobotCar:
        ids.has('afmotor'),
      hasVision:
        ids.has('esp32-camera'),
      hasDisplays:
        ids.has('lcd-i2c') ||
        ids.has(
          'adafruit-ssd1306'
        ),
      hasLighting:
        ids.has('neopixel')
    };
  }, [requiredLibraries]);

  const aiStudioChecklist = useMemo(
    () => [
      {
        label: 'Projects available',
        done:
          aiProjects.length > 0
      },
      {
        label: 'At least one trained model',
        done:
          aiProjectSummary.trainedCount >
          0
      },
      {
        label: 'Sample data collected',
        done:
          aiProjectSummary.totalSamples >=
          10
      },
      {
        label: 'Gateway reachable',
        done:
          !!gatewayStatus?.status
      }
    ],
    [
      aiProjects.length,
      aiProjectSummary,
      gatewayStatus
    ]
  );

  const pythonStudioLessonMetrics =
    useMemo(() => {
      const helperFunctions =
        (
          pythonStudioCode.match(
            /^def\s+[A-Za-z_]\w*\s*\(/gm
          ) ?? []
        ).length;
      const printCalls =
        (
          pythonStudioCode.match(
            /\bprint\(/g
          ) ?? []
        ).length;
      return {
        helperFunctions,
        printCalls,
        hasWifi:
          /\bconnect_wifi\b/.test(
            pythonStudioCode
          ),
        hasAi:
          /\bask_ai\b/.test(
            pythonStudioCode
          ),
        hasLoop:
          /\bdef\s+loop\s*\(/.test(
            pythonStudioCode
          )
      };
    }, [pythonStudioCode]);

  const iotDeviceCards = useMemo(() => {
    const devices = new Map<
      string,
      {
        name: string;
        lastSeen: string;
        fields: string[];
      }
    >();

    for (const entry of recentPayloads) {
      const deviceName =
        typeof entry.payload.device ===
        'string'
          ? entry.payload.device
          : 'Unknown device';
      const fields = Object.keys(
        entry.payload
      ).filter(
        key => key !== 'device'
      );
      devices.set(deviceName, {
        name: deviceName,
        lastSeen:
          entry.receivedAt,
        fields
      });
    }

    return Array.from(
      devices.values()
    );
  }, [recentPayloads]);

  const circuitSimulationSummary =
    useMemo(() => {
      const componentNames =
        circuitComponents.map(
          component =>
            component.name.toLowerCase()
        );
      const outputDetected =
        /digitalWrite|analogWrite|tone|Servo|WiFi|print|display/i.test(
          code
        );
      const sensorDetected =
        /analogRead|digitalRead|pulseIn|getDistance|DHT|soil|rain|gas/i.test(
          code
        );

      return {
        board: circuitBoard,
        componentCount:
          circuitComponents.length,
        hasPowerPath:
          circuitComponents.length >= 2,
        hasInput:
          componentNames.some(name =>
            /button|sensor|pir|soil|rain|gas|ldr|ultrasonic/i.test(
              name
            )
          ),
        hasOutput:
          componentNames.some(name =>
            /led|buzzer|servo|relay|display|neopixel|motor/i.test(
              name
            )
          ),
        outputDetected,
        sensorDetected
      };
    }, [
      circuitBoard,
      circuitComponents,
      code
    ]);

  const circuitBoardVisual =
    useMemo(
      () =>
        CIRCUIT_BOARD_VISUALS[
          circuitBoard
        ] ??
        CIRCUIT_BOARD_VISUALS[
          'Arduino Uno'
        ],
      [circuitBoard]
    );

  const circuitWireGeometry = useMemo(
    () =>
      circuitWires
        .map(wire => {
          const [fromKind, fromA, fromB, fromC] =
            wire.from.split(':');
          const [toKind, toA, toB, toC] =
            wire.to.split(':');

          const resolveNode = (
            kind: string,
            a?: string,
            b?: string,
            c?: string
          ) => {
            if (kind === 'board') {
              return getBoardPinPosition(
                (a as 'top' | 'bottom') ??
                  'top',
                circuitBoardVisual[
                  a === 'top'
                    ? 'topPins'
                    : 'bottomPins'
                ].findIndex(
                  pin => pin === b
                )
              );
            }

            const component =
              circuitComponents.find(
                item => item.id === a
              );
            if (!component) {
              return null;
            }
            const pins =
              parseCircuitPins(
                component.pinHint
              );
            return getComponentPinPosition(
              component,
              pins.length,
              Number(c)
            );
          };

          const from =
            resolveNode(
              fromKind,
              fromA,
              fromB,
              fromC
            );
          const to =
            resolveNode(
              toKind,
              toA,
              toB,
              toC
            );

          if (!from || !to) {
            return null;
          }

          return {
            id: wire.id,
            from,
            to
          };
        })
        .filter(Boolean) as Array<{
        id: string;
        from: { x: number; y: number };
        to: { x: number; y: number };
      }>,
    [
      circuitBoardVisual,
      circuitComponents,
      circuitWires
    ]
  );

  const circuitValidation = useMemo(() => {
    const warnings: string[] = [];
    const boardPinsInUse = new Set<string>();
    const componentWireCounts = new Map<
      string,
      number
    >();
    let hasPowerWire = false;
    let hasGroundWire = false;

    for (const wire of circuitWires) {
      const from =
        parseCircuitNodeKey(wire.from);
      const to =
        parseCircuitNodeKey(wire.to);

      for (const node of [from, to]) {
        if (!node) {
          continue;
        }
        if (node.kind === 'board') {
          boardPinsInUse.add(node.pin);
          if (isPowerPin(node.pin)) {
            hasPowerWire = true;
          }
          if (isGroundPin(node.pin)) {
            hasGroundWire = true;
          }
        }
        if (
          node.kind === 'component' &&
          node.componentId
        ) {
          componentWireCounts.set(
            node.componentId,
            (componentWireCounts.get(
              node.componentId
            ) ?? 0) + 1
          );
        }
      }
    }

    if (!hasPowerWire) {
      warnings.push(
        'No power rail is connected yet. Add a wire from 5V, 3V3, or VIN.'
      );
    }

    if (!hasGroundWire) {
      warnings.push(
        'No ground wire is connected yet. Real circuits usually need GND.'
      );
    }

    for (const component of circuitComponents) {
      const flavor =
        getCircuitPartFlavor(
          component.name
        );
      const wireCount =
        componentWireCounts.get(
          component.id
        ) ?? 0;

      if (wireCount === 0) {
        warnings.push(
          `${component.name} is placed but not wired to anything.`
        );
        continue;
      }

      if (
        flavor === 'light' &&
        wireCount < 2
      ) {
        warnings.push(
          `${component.name} usually needs at least signal and ground connections.`
        );
      }

      if (
        /ultrasonic/i.test(
          component.name
        ) &&
        wireCount < 4
      ) {
        warnings.push(
          'Ultrasonic sensor usually needs VCC, GND, Trig, and Echo wiring.'
        );
      }

      if (
        /servo/i.test(component.name) &&
        wireCount < 3
      ) {
        warnings.push(
          'Servo motor usually needs power, ground, and one signal wire.'
        );
      }
    }

    return {
      hasPowerWire,
      hasGroundWire,
      boardPinsInUse:
        boardPinsInUse.size,
      warnings
    };
  }, [circuitComponents, circuitWires]);

  const circuitPartCategories = useMemo(
    () =>
      [
        'All',
        'Boards',
        'Input',
        'Output',
        'Motion',
        'Display',
        'AI / Camera',
        'Power'
      ] as const,
    []
  );

  const filteredCircuitParts = useMemo(() => {
    const query =
      circuitPartSearch.trim().toLowerCase();

    return CIRCUIT_PART_LIBRARY.filter(part => {
      const category =
        getCircuitPartCategory(part.name);
      const matchesCategory =
        circuitPartCategory === 'All' ||
        category === circuitPartCategory;
      const haystack = `${part.name} ${part.pinHint} ${part.note}`.toLowerCase();
      const matchesQuery =
        !query || haystack.includes(query);

      return matchesCategory && matchesQuery;
    });
  }, [
    circuitPartCategory,
    circuitPartSearch
  ]);

  const selectedCircuitComponent =
    useMemo(
      () =>
        circuitComponents.find(
          component =>
            component.id ===
            selectedCircuitComponentId
        ) ?? null,
      [
        circuitComponents,
        selectedCircuitComponentId
      ]
    );

  const teacherAssignmentQueue =
    useMemo(
      () =>
        teacherStudents.map(
          student => {
            const recommendedLesson =
              teacherLessons.find(
                lesson =>
                  lesson.status !==
                    'Draft' &&
                  lesson.level ===
                    (student.progress > 75
                      ? 'Intermediate'
                      : 'Beginner')
              ) ??
              teacherLessons[0];

            return {
              student: student.name,
              boardReady:
                student.boardReady,
              status:
                student.status,
              recommendedLesson:
                recommendedLesson?.title ??
                'No lesson'
            };
          }
        ),
      [teacherLessons, teacherStudents]
    );

  const gatewayBase = useMemo(
    () => apiBaseOrigin(),
    []
  );

  const localGatewayEndpoints = useMemo(
    () => ({
      text: `${gatewayBase}/api/gateway/text`,
      vision: `${gatewayBase}/api/gateway/vision`,
      iot: `${gatewayBase}/api/gateway/iot`
    }),
    [gatewayBase]
  );

  function describeSelectedBlock(
    block: Blockly.Block | null
  ): string {
    if (!block) {
      return 'No block selected';
    }

    const fieldValues =
      block.inputList
        .flatMap(input =>
          input.fieldRow.map(field =>
            String(
              field.getText?.() ?? ''
            ).trim()
          )
        )
        .filter(Boolean)
        .join(' ');

    return fieldValues
      ? `${block.type}: ${fieldValues}`
      : block.type;
  }

  function getSelectedBlock():
    Blockly.BlockSvg | null {
    const selectedApi =
      Blockly as typeof Blockly & {
        getSelected?: () =>
          | Blockly.Block
          | null;
      };
    const selected =
      selectedApi.getSelected?.() ??
      null;

    return selected instanceof Blockly.BlockSvg
      ? selected
      : null;
  }

  function refreshWorkspaceState():
    void {
    const workspace =
      workspaceRef.current;

    if (!workspace) {
      setWorkspaceBlockCount(0);
      setSelectedBlockLabel(
        'No block selected'
      );
      return;
    }

    setWorkspaceBlockCount(
      workspace.getAllBlocks(false)
        .length
    );
    setSelectedBlockLabel(
      describeSelectedBlock(
        getSelectedBlock()
      )
    );
  }

  function insertBlockFromCatalog(
    type: string
  ): void {
    const workspace =
      workspaceRef.current;

    if (!workspace) {
      return;
    }

    const nextBlock =
      workspace.newBlock(type);

    nextBlock.initSvg();
    nextBlock.render();

    const viewMetrics =
      workspace.getMetrics();
    const originX =
      (viewMetrics?.viewLeft ?? 0) +
      (viewMetrics?.viewWidth ?? 640) *
        0.45;
    const originY =
      (viewMetrics?.viewTop ?? 0) +
      (viewMetrics?.viewHeight ?? 360) *
        0.2;

    nextBlock.moveBy(
      originX,
      originY
    );
    nextBlock.select();
    Blockly.svgResize(workspace);
    refreshWorkspaceState();
    setActiveTab('blocks');
    setLog(
      `Added ${humanizeBlockType(type)} to the workspace.`
    );
  }

  function createProjectSnapshot():
    SuperBlocksProject | null {
    const workspace =
      workspaceRef.current;

    if (!workspace) {
      return null;
    }

    return {
      format: 'superblocks-studio',
      version: 1,

      name:
        normalizeProjectName(projectName),

      board: {
        fqbn,
        port: port.trim()
      },

      workspace:
        Blockly.serialization.workspaces.save(
          workspace
        ),

      arduinoCode: code,
      pythonCode,
      microPythonCode,

      updatedAt:
        new Date().toISOString()
    };
  }

  function writeAutosaveSnapshot(
    project: SuperBlocksProject
  ): void {
    const protectedProject = redactProjectSecrets(project);
    window.localStorage.setItem(
      AUTOSAVE_KEY,
      JSON.stringify(protectedProject)
    );

    const raw =
      window.localStorage.getItem(
        AUTOSAVE_HISTORY_KEY
      );

    const history = raw
      ? ((JSON.parse(raw) as unknown[]).filter(
          isProjectFile
        ) as SuperBlocksProject[])
      : [];

    const nextHistory = [
      protectedProject,
      ...history.filter(
        entry =>
          entry.updatedAt !==
          project.updatedAt
      )
    ].slice(0, MAX_AUTOSAVE_HISTORY);

    window.localStorage.setItem(
      AUTOSAVE_HISTORY_KEY,
      JSON.stringify(nextHistory)
    );
    setAutosaveAvailable(true);
  }

  function collectSyncNotes(
    ...groups: Array<string[] | undefined>
  ): string[] {
    return groups
      .flatMap(group => group ?? [])
      .map(note => note.trim())
      .filter(Boolean);
  }

  function shouldRejectLiveWorkspaceImport(
    diagnostics: string[]
  ): boolean {
    return diagnostics.some(diagnostic =>
      /(?:could not|cannot|failed|incomplete|syntax error|waiting for a complete)/i.test(
        diagnostic
      )
    );
  }

  function restoreWorkspaceSnapshot(
    workspace: Blockly.WorkspaceSvg,
    snapshot: ReturnType<
      typeof Blockly.serialization.workspaces.save
    >
  ): void {
    Blockly.Events.disable();
    try {
      workspace.clear();
      Blockly.serialization.workspaces.load(
        snapshot,
        workspace
      );
    } finally {
      Blockly.Events.enable();
    }
  }

  function importTextIntoWorkspaceSafely(
    workspace: Blockly.WorkspaceSvg,
    importer: (
      target: Blockly.WorkspaceSvg,
      source: string
    ) => string[],
    source: string
  ): {
    diagnostics: string[];
    committed: boolean;
  } {
    const snapshot =
      Blockly.serialization.workspaces.save(
        workspace
      );
    const diagnostics = importer(
      workspace,
      source
    );

    if (
      shouldRejectLiveWorkspaceImport(
        diagnostics
      )
    ) {
      restoreWorkspaceSnapshot(
        workspace,
        snapshot
      );
      return {
        diagnostics: [
          'Waiting for a complete or valid code statement before refreshing Blocks.',
          ...diagnostics
        ],
        committed: false
      };
    }

    return {
      diagnostics,
      committed: true
    };
  }

  function setExampleGatewayDefaults(
    workspace: Blockly.WorkspaceSvg,
    exampleId: string
  ): void {
    const textUrl =
      localGatewayEndpoints.text;
    const visionUrl =
      localGatewayEndpoints.vision;
    const iotUrl =
      localGatewayEndpoints.iot;

    for (const block of workspace.getAllBlocks(false)) {
      if (
        block.type === 'arduino_http_get' &&
        exampleId === 'http-get-serial'
      ) {
        block.setFieldValue(
          `${gatewayBase}/api/gateway/status`,
          'URL'
        );
      }

      if (
        block.type === 'arduino_iot_send_value' &&
        exampleId === 'iot-send-analog'
      ) {
        block.setFieldValue(iotUrl, 'URL');
      }

      if (
        block.type === 'arduino_ai_ask' &&
        exampleId === 'ai-gateway-serial'
      ) {
        block.setFieldValue(textUrl, 'URL');
      }

      if (
        block.type ===
          'arduino_esp32cam_capture_post' &&
        exampleId ===
          'esp32cam-vision-upload'
      ) {
        block.setFieldValue(
          visionUrl,
          'URL'
        );
      }
    }
  }

  function refreshFromBlocks(
    target:
      | 'python'
      | 'micropython'
      | 'code',
    options?: {
      preserveNotes?: boolean;
    }
  ): void {
    const workspace =
      workspaceRef.current;

    if (!workspace) {
      return;
    }

    if (target === 'python') {
      updatePythonCode(
        workspaceToPython(workspace, { fqbn })
      );
      if (!options?.preserveNotes) {
        setSyncNotes([]);
      }
      setLog(
        'Python for Robotics regenerated from Blocks.'
      );
      return;
    }

    if (target === 'micropython') {
      updateMicroPythonCode(
        workspaceToMicroPython(
          workspace
        )
      );
      if (!options?.preserveNotes) {
        setSyncNotes([]);
      }
      setLog(
        'MicroPython regenerated from Blocks.'
      );
      return;
    }

    updateArduinoCode(
      workspaceToArduino(workspace),
      'generated'
    );
    if (!options?.preserveNotes) {
      setSyncNotes([]);
    }
    setLog(
      'Arduino code regenerated from Blocks.'
    );
  }

  async function selectEditorTab(
    target: EditorTab
  ): Promise<void> {
    const source = activeTabRef.current;

    if (source === target) {
      setActiveTab(target);
      return;
    }

    const workspace = workspaceRef.current;

    if (!workspace) {
      setActiveTab(target);
      return;
    }

    rememberEditorSnapshot(source);
    const targetSnapshot = target === 'blocks'
      ? undefined
      : editorSnapshotsRef.current[target];

    const wasSourceEdited = lastEditedSourceRef.current === source;

    if (wasSourceEdited) {
      if (source === 'code') {
        await convertArduinoEditorCode(
          code,
          arduinoCodeRevisionRef.current
        );
      } else if (source === 'python' || source === 'micropython') {
        const sourceText = source === 'python'
          ? pythonDraftCodeRef.current
          : microPythonDraftCodeRef.current;
        const importer = source === 'python'
          ? loadPythonIntoWorkspace
          : loadMicroPythonIntoWorkspace;

        syncingFromPythonRef.current = true;
        syncingWorkspaceImportRef.current = true;

        let importResult: {
          diagnostics: string[];
          committed: boolean;
        };

        try {
          importResult = importTextIntoWorkspaceSafely(
            workspace,
            importer,
            sourceText
          );
        } finally {
          syncingFromPythonRef.current = false;
          syncingWorkspaceImportRef.current = false;
        }

        if (importResult.committed) {
          updateArduinoCode(
            workspaceToArduino(workspace),
            'generated'
          );
          if (source === 'python') {
            updateMicroPythonCode(
              workspaceToMicroPython(workspace)
            );
          } else {
            updatePythonCode(
              workspaceToPython(workspace, { fqbn })
            );
          }
        }

        setSyncNotes(
          collectSyncNotes(importResult.diagnostics)
        );
        setLog(
          importResult.committed
            ? `Converted ${source === 'python' ? 'Python' : 'MicroPython'} through Blocks.`
            : `Could not convert ${source === 'python' ? 'Python' : 'MicroPython'} into Blocks.`
        );
      }
    }

    if (
      targetSnapshot &&
      targetSnapshot.workspaceRevision ===
        workspaceRevisionRef.current
    ) {
      restoreEditorSnapshot(
        target,
        targetSnapshot
      );
      setLog(
        `Returned to the preserved ${target === 'code' ? 'C++' : target === 'micropython' ? 'MicroPython' : 'Python'} text.`
      );
    } else if (target !== 'blocks') {
      refreshFromBlocks(target, {
        preserveNotes: true
      });
    }

    setActiveTab(target);
  }

  function undoWorkspace():
    void {
    workspaceRef.current?.undo(false);
    refreshWorkspaceState();
  }

  function redoWorkspace():
    void {
    workspaceRef.current?.undo(true);
    refreshWorkspaceState();
  }

  function duplicateSelectedBlock():
    void {
    const workspace =
      workspaceRef.current;
    const selected =
      getSelectedBlock();

    if (!workspace || !selected) {
      setLog(
        'Select a block before duplicating it.'
      );
      return;
    }

    const xml =
      Blockly.Xml.blockToDom(
        selected,
        true
      ) as Element;
    const duplicate =
      Blockly.Xml.domToBlock(
        xml,
        workspace
      ) as Blockly.BlockSvg;
    duplicate.moveBy(28, 28);
    refreshWorkspaceState();
    setLog('Selected block duplicated.');
  }

  function deleteSelectedBlock():
    void {
    const selected =
      getSelectedBlock();

    if (!selected) {
      setLog(
        'Select a block before deleting it.'
      );
      return;
    }

    selected.dispose(true);
    refreshWorkspaceState();
    setLog('Selected block deleted.');
  }

  function centerWorkspace():
    void {
    const workspace =
      workspaceRef.current as
        | (Blockly.WorkspaceSvg & {
            scrollCenter?: () => void;
          })
        | null;

    workspace?.scrollCenter?.();
  }

  function fitWorkspace():
    void {
    const workspace =
      workspaceRef.current as
        | (Blockly.WorkspaceSvg & {
            zoomToFit?: () => void;
          })
        | null;

    workspace?.zoomToFit?.();
  }

  function reflowWorkspace(
    fitToViewport = false
  ): void {
    const workspace =
      workspaceRef.current as
        | (Blockly.WorkspaceSvg & {
            zoomToFit?: () => void;
          })
        | null;

    if (!workspace) {
      return;
    }

    window.requestAnimationFrame(
      () => {
        if (!workspaceRef.current) {
          return;
        }

        Blockly.svgResize(workspace);

        if (fitToViewport) {
          workspace.zoomToFit?.();
        }

        refreshWorkspaceState();
      }
    );
  }

  function resetWorkspaceZoom():
    void {
    const workspace =
      workspaceRef.current as
        | (Blockly.WorkspaceSvg & {
            setScale?: (
              scale: number
            ) => void;
            scrollCenter?: () => void;
          })
        | null;

    workspace?.setScale?.(0.68);
    workspace?.scrollCenter?.();
  }

  function beginSplitResize(
    clientX: number
  ): void {
    const container =
      workAreaRef.current;

    if (!container) {
      return;
    }

    const bounds =
      container.getBoundingClientRect();

    splitResizeRef.current = {
      active: true,
      startX: clientX,
      startWidth:
        (splitPaneWidth / 100) *
        bounds.width
    };
  }

  useEffect(() => {
    if (!isSplitMode) {
      splitResizeRef.current =
        null;
      return;
    }

    const onPointerMove = (
      event: PointerEvent
    ) => {
      const resizeState =
        splitResizeRef.current;
      const container =
        workAreaRef.current;

      if (
        !resizeState?.active ||
        !container
      ) {
        return;
      }

      const bounds =
        container.getBoundingClientRect();
      const nextWidth =
        resizeState.startWidth +
        (event.clientX -
          resizeState.startX);
      const nextPercent =
        Math.min(
          68,
          Math.max(
            32,
            (nextWidth /
              bounds.width) *
              100
          )
        );

      setSplitPaneWidth(
        Number(nextPercent.toFixed(1))
      );
    };

    const onPointerUp = () => {
      if (
        splitResizeRef.current
      ) {
        splitResizeRef.current.active =
          false;
      }
    };

    window.addEventListener(
      'pointermove',
      onPointerMove
    );
    window.addEventListener(
      'pointerup',
      onPointerUp
    );

    return () => {
      window.removeEventListener(
        'pointermove',
        onPointerMove
      );
      window.removeEventListener(
        'pointerup',
        onPointerUp
      );
    };
  }, [isSplitMode, splitPaneWidth]);

  function pushActivity(
    kind: ActivityLogEntry['kind'],
    message: string
  ): void {
    const entry: ActivityLogEntry = {
      id: `${kind}-${Date.now()}-${Math.random()}`
        .replace(/\./g, ''),
      time: new Date().toISOString(),
      kind,
      message
    };

    setActivityLog(current =>
      [entry, ...current].slice(0, 18)
    );
  }

  function desktopFileBridge(): DesktopFileBridge | undefined {
    return (window as Window & { superblocksDesktop?: DesktopFileBridge }).superblocksDesktop;
  }

  function rememberRecentProject(
    project: SuperBlocksProject
  ): void {
    const entry: RecentProjectEntry = {
      id: `${safeFileName(project.name)}-${Date.now()}`,
      name: project.name,
      savedAt:
        project.updatedAt ||
        new Date().toISOString(),
      fqbn: project.board.fqbn,
      port: project.board.port,
      project
    };

    setRecentProjects(current => {
      const next = [
        entry,
        ...current.filter(
          item =>
            item.name !==
              entry.name ||
            item.fqbn !==
              entry.fqbn
        )
      ].slice(0, MAX_RECENT_PROJECTS);

      try {
        window.localStorage.setItem(
          RECENT_PROJECTS_KEY,
          JSON.stringify(next)
        );
        void desktopFileBridge()?.saveRecentProjects?.(next);
      } catch (error) {
        console.warn(
          'Could not update recent projects.',
          error
        );
      }

      return next;
    });
  }

  function removeRecentProject(id: string): void {
    setRecentProjects(current => {
      const next = current.filter(entry => entry.id !== id);
      try {
        window.localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(next));
        void desktopFileBridge()?.saveRecentProjects?.(next);
      } catch (error) {
        console.warn('Could not update the recent files list.', error);
      }
      return next;
    });
  }

  function openRecentProject(
    entry: RecentProjectEntry
  ): void {
    if (
      dirty &&
      !window.confirm(
        'Open this recent project and discard the current unsaved changes?'
      )
    ) {
      return;
    }

    applyProject(entry.project, 'file');
    setLog(
      `Opened recent project: ${entry.name}`
    );
    pushActivity(
      'project',
      `Reopened ${entry.name} from recent projects.`
    );
  }

  function restoreLatestBackup():
    void {
    try {
      const raw =
        window.localStorage.getItem(
          AUTOSAVE_KEY
        );

      if (!raw) {
        setLog(
          'No browser backup is available yet.'
        );
        return;
      }

      const parsed: unknown =
        JSON.parse(raw);

      if (!isProjectFile(parsed)) {
        setLog(
          'The latest browser backup could not be restored.'
        );
        return;
      }

      applyProject(
        parsed,
        'autosave'
      );
      setLog(
        `Restored the latest browser backup for ${parsed.name}.`
      );
    } catch (error) {
      console.warn(
        'Could not restore browser backup.',
        error
      );
      setLog(
        'The latest browser backup could not be restored.'
      );
    }
  }

  function formatEventTime(
    value: string | null
  ): string {
    if (!value) {
      return 'Not yet';
    }

    return new Date(value).toLocaleString();
  }

  function toggleBottomPanel(panel: 'serial' | 'console'): void {
    if (!bottomDockCollapsed && bottomPanel === panel) {
      setBottomDockCollapsed(true);
      setBottomDockMaximized(false);
      return;
    }
    setBottomPanel(panel);
    setBottomDockCollapsed(false);
  }

  async function quickConnectDevice():
    Promise<void> {
    setBottomPanel('serial');
    setBottomDockCollapsed(false);
    const preferredBoard =
      await detectBoards(true);

    const nextPort =
      preferredBoard?.port ??
      port.trim();

    if (!nextPort) {
      setLog(
        'No serial port was detected yet. Pick a board or port manually.'
      );
      pushActivity(
        'device',
        'Quick connect could not find a serial port.'
      );
      return;
    }

    if (!serialConnected) {
      await startSerialMonitor();
    }
  }

  async function copyActiveCode():
    Promise<void> {
    const content =
      activeTab === 'python'
        ? pythonCode
        : activeTab ===
            'micropython'
          ? microPythonCode
          : activeTab === 'code'
            ? code
            : '';

    if (!content) {
      setLog(
        'Switch to a code tab before copying.'
      );
      return;
    }

    try {
      await navigator.clipboard.writeText(
        content
      );
      setLog('Code copied to clipboard.');
    } catch {
      setLog(
        'Clipboard copy failed in this browser session.'
      );
    }
  }

  function explainBuildOutput(
    output: string
  ): string[] {
    const lower =
      output.toLowerCase();
    const notes: string[] = [];

    if (
      lower.includes(
        'wifi.h'
      ) &&
      lower.includes(
        'no such file'
      )
    ) {
      notes.push(
        'This sketch uses WiFi features. Choose an ESP32 board instead of Arduino Uno.'
      );
    }

    if (
      lower.includes(
        'esp_camera.h'
      ) &&
      lower.includes(
        'no such file'
      )
    ) {
      notes.push(
        'Camera features need the ESP32-CAM board package and the ESP32-CAM board profile.'
      );
    }

    if (
      lower.includes(
        'avrdude'
      ) ||
      lower.includes(
        'failed uploading'
      )
    ) {
      notes.push(
        'Upload issue: check the selected serial port, cable, board type, and whether another app is using the port.'
      );
    }

    if (
      lower.includes(
        'not declared in this scope'
      )
    ) {
      notes.push(
        'A symbol is missing in the generated sketch. Re-open the example or regenerate from Blocks to restore the required helper code.'
      );
    }

    return notes;
  }

  function appendTimestampedSerial(
    chunk: string
  ): string {
    const stamp =
      new Date().toLocaleTimeString();
    return chunk
      .split(/\r?\n/)
      .filter(Boolean)
      .map(line => `[${stamp}] ${line}`)
      .join('\n');
  }

  async function refreshGatewayStatus():
    Promise<void> {
    try {
      const response =
        await fetch(
          `${API_BASE}/api/gateway/status`
        );
      const data =
        (await response.json()) as GatewayStatusResponse;
      if (response.ok && data.ok) {
        setGatewayStatus(data);
      }
    } catch {
      setGatewayStatus(
        DEMO_GATEWAY_STATUS
      );
    }
  }

  async function runAiTextStudio():
    Promise<void> {
    setAiBusy(true);

    try {
      const response =
        await fetch(
          `${API_BASE}/api/gateway/text`,
          {
            method: 'POST',
            headers: {
              'Content-Type':
                'application/json'
            },
            body: JSON.stringify({
              prompt: aiPrompt,
              source: 'ai-studio',
              board: selectedBoard?.name ?? fqbn
            })
          }
        );

      const data =
        (await response.json()) as {
          ok?: boolean;
          response?: string;
          message?: string;
        };

      setAiResponse(
        data.response ??
          data.message ??
          'No AI response returned.'
      );
      await refreshGatewayStatus();
    } catch {
      setAiResponse(
        'Could not reach the local AI gateway just now.'
      );
    } finally {
      setAiBusy(false);
    }
  }

  function createAiProject():
    void {
    const name =
      aiProjectName.trim() ||
      'Untitled AI Project';

    const project: AiProject = {
      id:
        `${Date.now()}-${Math.random()}`
          .replace(/\./g, ''),
      name,
      description:
        aiProjectDescription.trim(),
      type: aiProjectType,
      trained: false,
      updatedAt:
        new Date().toISOString(),
      classes: [
        {
          id: 'class-1',
          name: 'class1',
          color: AI_CLASS_COLORS[0],
          samples: 0,
          lastCaptureDataUrl: null
        },
        {
          id: 'class-2',
          name: 'class2',
          color: AI_CLASS_COLORS[1],
          samples: 0,
          lastCaptureDataUrl: null
        }
      ]
    };

    setAiProjects(current => [
      project,
      ...current
    ]);
    setActiveAiProjectId(
      project.id
    );
    setAiStudioScreen(
      'workspace'
    );
    setAiProjectName('');
    setAiProjectDescription('');
    setAiTestingInput('');
    setAiTestingResult('');
    setAiStudioNotice('');
  }

  function openAiProject(
    projectId: string
  ): void {
    setActiveAiProjectId(
      projectId
    );
    setAiStudioScreen(
      'workspace'
    );
    setAiTestingResult('');
  }

  function duplicateAiProject(
    projectId: string
  ): void {
    const sourceProject =
      aiProjects.find(
        project =>
          project.id === projectId
      );

    if (!sourceProject) {
      return;
    }

    const duplicated: AiProject = {
      ...sourceProject,
      id: `${Date.now()}-${Math.random()}`
        .replace(/\./g, ''),
      name: `${sourceProject.name} Copy`,
      trained: false,
      updatedAt:
        new Date().toISOString(),
      classes: sourceProject.classes.map(
        item => ({
          ...item,
          id: `${item.id}-${Date.now()}`,
          samples: 0,
          lastCaptureDataUrl: null
        })
      )
    };

    setAiProjects(current => [
      duplicated,
      ...current
    ]);
    pushActivity(
      'project',
      `Duplicated AI project ${sourceProject.name}.`
    );
  }

  function deleteAiProject(
    projectId: string
  ): void {
    const sourceProject =
      aiProjects.find(
        project =>
          project.id === projectId
      );

    if (!sourceProject) {
      return;
    }

    setAiProjects(current =>
      current.filter(
        project =>
          project.id !== projectId
      )
    );

    if (
      activeAiProjectId === projectId
    ) {
      setActiveAiProjectId(null);
      setAiStudioScreen(
        'projects'
      );
    }

    pushActivity(
      'project',
      `Deleted AI project ${sourceProject.name}.`
    );
  }

  function updateAiProject(
    projectId: string,
    updater: (project: AiProject) => AiProject
  ): void {
    setAiProjects(current =>
      current.map(project =>
        project.id === projectId
          ? {
              ...updater(project),
              updatedAt:
                new Date().toISOString()
            }
          : project
      )
    );
  }

  function addAiSample(
    classId: string,
    amount: number
  ): void {
    if (!activeAiProjectId) {
      return;
    }

    updateAiProject(
      activeAiProjectId,
      project => ({
        ...project,
        trained: false,
        classes:
          project.classes.map(
            item =>
              item.id === classId
                ? {
                    ...item,
                    samples:
                      item.samples +
                      amount
                  }
                : item
          )
      })
    );
  }

  function handleAiSampleUpload(
    event: ChangeEvent<HTMLInputElement>,
    classId: string
  ): void {
    const files = Array.from(
      event.target.files ?? []
    );

    if (!files.length) {
      return;
    }

    addAiSample(
      classId,
      files.length
    );
    updateAiProject(
      activeAiProjectId ?? '',
      project => ({
        ...project,
        classes:
          project.classes.map(
            item =>
              item.id === classId
                ? {
                    ...item,
                    lastCaptureDataUrl:
                      item.lastCaptureDataUrl ?? null
                  }
                : item
          )
      })
    );
    setAiStudioNotice(
      `${files.length} real file${files.length === 1 ? '' : 's'} added to ${activeAiProject?.classes.find(item => item.id === classId)?.name ?? 'the selected class'}.`
    );
    event.target.value = '';
  }

  function openAiWebcam(
    classId: string
  ): void {
    setAiWebcamClassId(classId);
    setAiWebcamError('');
    setAiWebcamOpen(true);
  }

  function closeAiWebcam():
    void {
    aiWebcamStreamRef.current
      ?.getTracks()
      .forEach(track =>
        track.stop()
      );
    aiWebcamStreamRef.current =
      null;
    setAiWebcamOpen(false);
    setAiWebcamClassId(null);
    setAiWebcamError('');
  }

  function captureAiWebcamSample():
    void {
    if (
      !activeAiProjectId ||
      !aiWebcamClassId ||
      !aiWebcamVideoRef.current ||
      !aiWebcamCanvasRef.current
    ) {
      return;
    }

    const video =
      aiWebcamVideoRef.current;
    const canvas =
      aiWebcamCanvasRef.current;
    const width =
      video.videoWidth || 640;
    const height =
      video.videoHeight || 480;
    canvas.width = width;
    canvas.height = height;

    const context =
      canvas.getContext('2d');

    if (!context) {
      setAiWebcamError(
        'Could not capture the webcam frame.'
      );
      return;
    }

    context.drawImage(
      video,
      0,
      0,
      width,
      height
    );

    const dataUrl =
      canvas.toDataURL(
        'image/jpeg',
        0.92
      );

    updateAiProject(
      activeAiProjectId,
      project => ({
        ...project,
        trained: false,
        classes:
          project.classes.map(
            item =>
              item.id ===
              aiWebcamClassId
                ? {
                    ...item,
                    samples:
                      item.samples + 1,
                    lastCaptureDataUrl:
                      dataUrl
                  }
                : item
          )
      })
    );

    setAiStudioNotice(
      `Webcam sample captured for ${activeAiProject?.classes.find(item => item.id === aiWebcamClassId)?.name ?? 'the selected class'}.`
    );
    closeAiWebcam();
  }

  function renameAiClass(
    classId: string,
    name: string
  ): void {
    if (!activeAiProjectId) {
      return;
    }

    updateAiProject(
      activeAiProjectId,
      project => ({
        ...project,
        classes:
          project.classes.map(
            item =>
              item.id === classId
                ? {
                    ...item,
                    name:
                      name.trim() ||
                      item.name
                  }
                : item
          )
      })
    );
  }

  function addAiClass(): void {
    if (!activeAiProjectId) {
      return;
    }

    updateAiProject(
      activeAiProjectId,
      project => ({
        ...project,
        trained: false,
        classes: [
          ...project.classes,
          {
            id:
              `class-${project.classes.length + 1}-${Date.now()}`
                .replace(/\./g, ''),
            name: `class${project.classes.length + 1}`,
            color:
              AI_CLASS_COLORS[
                project.classes.length %
                  AI_CLASS_COLORS.length
              ],
            samples: 0,
            lastCaptureDataUrl: null
          }
        ]
      })
    );
  }

  function removeAiClass(
    classId: string
  ): void {
    if (
      !activeAiProjectId ||
      !activeAiProject ||
      activeAiProject.classes
        .length <= 2
    ) {
      return;
    }

    updateAiProject(
      activeAiProjectId,
      project => ({
        ...project,
        trained: false,
        classes:
          project.classes.filter(
            item =>
              item.id !== classId
          )
      })
    );
  }

  function trainAiProject(): void {
    if (!activeAiProject) {
      return;
    }

    const ready =
      activeAiProject.classes.length >=
        2 &&
      activeAiProject.classes.every(
        item => item.samples > 0
      );

    if (!ready) {
      setAiTestingResult(
        'Add at least one sample to each class before training.'
      );
      return;
    }

    updateAiProject(
      activeAiProject.id,
      project => ({
        ...project,
        trained: true
      })
    );

    setAiTestingResult(
      `Model trained for ${activeAiProject.name}. You can now test a sample description on the right.`
    );
  }

  function testAiProject(): void {
    if (!activeAiProject) {
      return;
    }

    if (!activeAiProject.trained) {
      setAiTestingResult(
        'Train the model first before testing.'
      );
      return;
    }

    const bestClass =
      [...activeAiProject.classes].sort(
        (left, right) =>
          right.samples -
          left.samples
      )[0];

    setAiTestingResult(
      `Test result for "${aiTestingInput || 'sample'}": predicted ${bestClass?.name ?? 'unknown'} based on the strongest class sample set.`
    );
  }

  async function runAiVisionStudio(
    event: ChangeEvent<HTMLInputElement>
  ): Promise<void> {
    const file =
      event.target.files?.[0];

    if (!file) {
      return;
    }

    setAiBusy(true);
    setAiImageName(file.name);

    try {
      const bytes =
        await file.arrayBuffer();

      const response =
        await fetch(
          `${API_BASE}/api/gateway/vision`,
          {
            method: 'POST',
            headers: {
              'Content-Type':
                file.type ||
                'application/octet-stream',
              'X-SuperBlocks-Prompt':
                aiVisionPrompt
            },
            body: bytes
          }
        );

      const data =
        (await response.json()) as {
          ok?: boolean;
          summary?: string;
          message?: string;
        };

      setAiVisionResponse(
        data.summary ??
          data.message ??
          'No vision summary returned.'
      );
      await refreshGatewayStatus();
    } catch {
      setAiVisionResponse(
        'Could not upload the image to the local vision gateway.'
      );
    } finally {
      event.target.value = '';
      setAiBusy(false);
    }
  }

  function loadPythonStudioTemplate(
    templateId: string
  ): void {
    const template =
      PYTHON_STUDIO_TEMPLATES.find(
        entry =>
          entry.id === templateId
      );

    if (!template) {
      return;
    }

    setPythonStudioTemplateId(
      template.id
    );
    setPythonStudioCode(
      template.code
    );
    setPythonStudioNotes(
      template.note
    );
    setPythonStudioOutput(
      `${template.name} loaded. Students can now edit and run the lesson preview.`
    );
  }

  function explainPythonStudioCode():
    void {
    const notes: string[] = [];

    if (
      pythonStudioCode.includes(
        'def setup'
      )
    ) {
      notes.push(
        'This lesson uses setup() for one-time startup steps.'
      );
    }

    if (
      pythonStudioCode.includes(
        'def loop'
      )
    ) {
      notes.push(
        'loop() is the repeated part, so students can reason about ongoing behavior.'
      );
    }

    if (
      pythonStudioCode.includes(
        'connect_wifi'
      )
    ) {
      notes.push(
        'There is a WiFi workflow here, so this template can lead into IoT or AI projects.'
      );
    }

    if (
      pythonStudioCode.includes(
        'print('
      )
    ) {
      notes.push(
        'print() is being used for visible output, which is good for beginner debugging.'
      );
    }

    setPythonStudioNotes(
      notes.join(' ') ||
        'This template introduces typed Python structure with functions, output, and classroom-friendly sequencing.'
    );
  }

  function runPythonStudioPreview():
    void {
    const previewLines: string[] =
      [];
    const printMatches =
      pythonStudioCode.match(
        /print\(([^)]+)\)/g
      ) ?? [];

    if (printMatches.length) {
      previewLines.push(
        ...printMatches.map(
          line =>
            `Output: ${line
              .replace(/^print\(/, '')
              .replace(/\)$/, '')}`
        )
      );
    }

    if (
      pythonStudioCode.includes(
        'connect_wifi'
      )
    ) {
      previewLines.push(
        'Network step: lesson includes WiFi connection flow.'
      );
    }

    if (
      pythonStudioCode.includes(
        'ask_ai'
      )
    ) {
      previewLines.push(
        'AI step: lesson introduces prompt and response workflow.'
      );
    }

    setPythonStudioOutput(
      previewLines.join('\n') ||
        'Preview ready. This lesson mostly focuses on structure rather than printed output.'
    );
  }

  async function copyPythonStudioCode():
    Promise<void> {
    try {
      await navigator.clipboard.writeText(
        pythonStudioCode
      );
      setPythonStudioOutput(
        'Python code copied to clipboard.'
      );
    } catch {
      setPythonStudioOutput(
        'Clipboard copy was blocked in this browser session.'
      );
    }
  }

  function sendPythonStudioToBlocks():
    void {
    updatePythonCode(
      pythonStudioCode
    , { source: 'user', force: true });
    setCurrentView('blocks');
    setActiveTab('python');
    setLog(
      'Python Studio code sent to the Blocks Python tab.'
    );
  }

  function createTeacherLesson():
    void {
    const lesson: TeacherLesson = {
      id: `lesson-${Date.now()}`,
      title:
        teacherLessonTitle.trim() ||
        'New lesson',
      board: teacherLessonBoard,
      level: teacherLessonLevel,
      module: teacherLessonModule,
      instructions:
        teacherLessonInstructions.trim(),
      expectedOutput:
        teacherLessonExpected.trim(),
      status: 'Draft'
    };

    setTeacherLessons(current => [
      lesson,
      ...current
    ]);
    pushActivity(
      'project',
      `Created lesson pack ${lesson.title}.`
    );
  }

  function toggleTeacherLessonStatus(
    lessonId: string
  ): void {
    setTeacherLessons(current =>
      current.map(lesson =>
        lesson.id === lessonId
          ? {
              ...lesson,
              status:
                lesson.status ===
                'Draft'
                  ? 'Ready'
                  : lesson.status ===
                      'Ready'
                    ? 'Shared'
                    : 'Draft'
            }
          : lesson
      )
    );
  }

  function addCircuitComponent(
    name: string,
    pinHint: string,
    note: string
  ): void {
    const placement =
      getCircuitPlacement(
        circuitComponents.length
      );
    const entry: CircuitComponent = {
      id:
        `${name}-${Date.now()}-${Math.random()}`
          .replace(/\./g, ''),
      name,
      pinHint,
      note,
      x: placement.x,
      y: placement.y
    };

    setCircuitComponents(
      current => [
        ...current,
        entry
      ]
    );
    setSelectedCircuitComponentId(entry.id);
    setCircuitNotes(
      `${name} added to the ${circuitBoard} plan. ${note}`
    );
  }

  function removeCircuitComponent(
    id: string
  ): void {
    setCircuitComponents(
      current =>
        current.filter(
          component =>
            component.id !== id
        )
    );
    setCircuitWires(current =>
      current.filter(
        wire =>
          !wire.from.includes(
            `component:${id}:`
          ) &&
          !wire.to.includes(
            `component:${id}:`
          )
      )
    );
    setSelectedCircuitComponentId(current =>
      current === id ? null : current
    );
  }

  function moveCircuitComponent(
    id: string,
    x: number,
    y: number
  ): void {
    setCircuitComponents(
      current =>
        current.map(component =>
          component.id === id
            ? {
                ...component,
                x,
                y
              }
            : component
        )
    );
  }

  function startCircuitDrag(
    event: ReactPointerEvent<HTMLDivElement>,
    component: CircuitComponent
  ): void {
    if (
      (
        event.target as HTMLElement
      ).closest('button')
    ) {
      return;
    }

    const canvas =
      circuitCanvasRef.current;

    if (!canvas) {
      return;
    }

    const rect =
      canvas.getBoundingClientRect();

    setActiveCircuitDrag({
      id: component.id,
      offsetX:
        event.clientX -
        rect.left -
        component.x,
      offsetY:
        event.clientY -
        rect.top -
        component.y
    });
    setSelectedCircuitComponentId(
      component.id
    );
  }

  function autoLayoutCircuit(): void {
    setCircuitComponents(current =>
      current.map(
        (component, index) => ({
          ...component,
          ...getCircuitPlacement(
            index
          )
        })
      )
    );
    setCircuitNotes(
      'Circuit parts were auto-arranged onto the snap grid.'
    );
  }

  function toggleCircuitNode(
    node: CircuitNodeRef
  ): void {
    const nodeKey =
      getCircuitNodeKey(node);

    if (!selectedCircuitNode) {
      setSelectedCircuitNode(nodeKey);
      setCircuitNotes(
        `Selected ${node.pin}. Choose another pin to create a wire.`
      );
      return;
    }

    if (selectedCircuitNode === nodeKey) {
      setSelectedCircuitNode(null);
      setCircuitNotes(
        'Wire selection cleared.'
      );
      return;
    }

    const wireExists =
      circuitWires.some(
        wire =>
          (wire.from ===
            selectedCircuitNode &&
            wire.to === nodeKey) ||
          (wire.from === nodeKey &&
            wire.to ===
              selectedCircuitNode)
      );

    if (!wireExists) {
      setCircuitWires(current => [
        ...current,
        {
          id: `wire-${Date.now()}-${Math.random()}`
            .replace(/\./g, ''),
          from: selectedCircuitNode,
          to: nodeKey
        }
      ]);
      setCircuitNotes(
        `Connected ${selectedCircuitNode.split(':').slice(1).join(' ')} to ${node.pin}.`
      );
    }

    setSelectedCircuitNode(null);
  }

  function applyProject(
    project: SuperBlocksProject,
    source: 'file' | 'autosave'
  ): void {
    const workspace =
      workspaceRef.current;

    if (!workspace) {
      return;
    }

    invalidateEditorSnapshots();
    loadingProjectRef.current = true;

    Blockly.Events.disable();

    try {
      workspace.clear();

      Blockly.serialization.workspaces.load(
        project.workspace,
        workspace
      );
    } finally {
      Blockly.Events.enable();

      loadingProjectRef.current =
        false;
    }

    const nextCode =
      project.arduinoCode.trim()
        ? project.arduinoCode
        : workspaceToArduino(
            workspace
          );

    setProjectName(
      normalizeProjectName(project.name || '')
    );

    setFqbn(
      project.board.fqbn ||
        'arduino:avr:uno'
    );

    setPort(
      project.board.port || ''
    );
    setManualPortMode(false);

    updateArduinoCode(
      nextCode,
      project.arduinoCode.trim()
        ? 'preserve'
        : 'generated'
    );

    updatePythonCode(
      project.pythonCode ||
        DEFAULT_PYTHON_CODE
    , { force: true });

    updateMicroPythonCode(
      project.microPythonCode ||
        DEFAULT_MICROPYTHON_CODE
    , { force: true });

    setActiveTab('blocks');
    setLastSavedAt(
      project.updatedAt ?? null
    );

    setDirty(
      source === 'autosave'
    );

    const boardExists =
      presetBoards.some(
        board =>
          board.fqbn ===
          project.board.fqbn
      );

    if (!boardExists) {
      setBoards(current => [
        ...current,
        {
          name: 'Project board',
          fqbn:
            project.board.fqbn,
          port:
            project.board.port
        }
      ]);
    }

    reflowWorkspace(true);

    pushActivity(
      'project',
      source === 'autosave'
        ? `Recovered autosave for ${project.name}.`
        : `Loaded project ${project.name}.`
    );
  }

  useEffect(() => {
    activeTabRef.current =
      activeTab;
  }, [activeTab]);

  useEffect(() => {
    if (currentView !== 'blocks') {
      return;
    }

    if (activeTab !== 'blocks') {
      setBlocksSidebarCollapsed(
        true
      );
    }
  }, [activeTab, currentView]);

  useEffect(() => {
    if (currentView !== 'blocks') {
      return;
    }

    if (
      blocklyHost.current &&
      workspaceRef.current &&
      !blocklyHost.current.querySelector(
        '.blocklySvg'
      )
    ) {
      workspaceRef.current.dispose();
      workspaceRef.current =
        null;
    }

    if (
      !blocklyHost.current ||
      workspaceRef.current
    ) {
      if (
        currentView === 'blocks' &&
        workspaceRef.current
      ) {
        reflowWorkspace(
          activeTabRef.current ===
            'blocks'
        );
      }
      return;
    }

    const workspace =
      Blockly.inject(
        blocklyHost.current,
        {
          toolbox,

          renderer: 'zelos',
          theme:
            blocksStudioTheme,
          toolboxPosition:
            'start',

          trashcan: true,
          comments: true,
          collapse: true,
          disable: true,
          sounds: false,
          move: {
            scrollbars: {
              horizontal: true,
              vertical: true
            },
            drag: true,
            wheel: true
          },

          zoom: {
            controls: true,
            wheel: true,
            startScale: 0.68,
            maxScale: 1.4,
            minScale: 0.45,
            scaleSpeed: 1.1
          },

          grid: {
            spacing: 20,
            length: 3,
            colour: '#d1d5db',
            snap: true
          }
        }
      );

    workspaceRef.current =
      workspace;

    const toolboxDiv =
      blocklyHost.current?.querySelector<HTMLElement>(
        '.blocklyToolboxDiv'
      );
    if (toolboxDiv) {
      toolboxDiv.style.width = `${paletteWidth}px`;
    }
    applyFlyoutWidth(flyoutWidth);

    const decorateToolbox =
      () => {
        decorateBlocklyToolbox(
          blocklyHost.current
        );
      };

    requestAnimationFrame(
      decorateToolbox
    );
    window.setTimeout(decorateToolbox, 80);
    window.setTimeout(decorateToolbox, 320);

    let restored = false;

    const savedProject =
      window.localStorage.getItem(
        AUTOSAVE_KEY
      );

    if (savedProject) {
      try {
        const parsed: unknown =
          JSON.parse(savedProject);

        if (
          isProjectFile(parsed)
        ) {
          applyProject(
            parsed,
            'autosave'
          );

          setLog(
            'Recovered the latest browser backup. Save the project to keep a file copy.'
          );
          setAutosaveAvailable(true);

          restored = true;
        }
      } catch {
        window.localStorage.removeItem(
          AUTOSAVE_KEY
        );
      }
    }

    if (!restored) {
      loadBlankProgram(
        workspace
      );

      suppressArduinoSyncRef.current = true;
      updateArduinoCode(
        workspaceToArduino(
          workspace
        ),
        'generated'
      );
      updatePythonCode(
        workspaceToPython(workspace, { fqbn }),
        { force: true }
      );
      updateMicroPythonCode(
        workspaceToMicroPython(
          workspace
        ),
        { force: true }
      );
      refreshWorkspaceState();
    }

    const listener = (
      event:
        Blockly.Events.Abstract
    ) => {
      if (
        event.isUiEvent ||
        loadingProjectRef.current ||
        syncingFromPythonRef.current ||
        syncingWorkspaceImportRef.current ||
        (
          lastEditedSourceRef.current ===
            'code' &&
          Date.now() <
            protectArduinoEditorUntilRef.current
        )
      ) {
        if (
          event.type ===
          Blockly.Events.SELECTED
        ) {
          refreshWorkspaceState();
        }
        return;
      }

      workspaceRevisionRef.current += 1;
      lastEditedSourceRef.current =
        'blocks';

      if (workspace.getAllBlocks(false).length === 0) {
        loadingProjectRef.current = true;
        loadBlankProgram(workspace);
        loadingProjectRef.current = false;
        updateArduinoCode(
          workspaceToArduino(workspace),
          'generated'
        );
        updatePythonCode(
          workspaceToPython(workspace, { fqbn })
        );
        updateMicroPythonCode(
          workspaceToMicroPython(workspace)
        );
        setDirty(true);
        refreshWorkspaceState();
        return;
      }

      updateArduinoCode(
        workspaceToArduino(
          workspace
        ),
        'generated'
      );

      if (
        !syncingFromPythonRef.current
      ) {
        updatePythonCode(
          workspaceToPython(workspace, { fqbn })
        );
        updateMicroPythonCode(
          workspaceToMicroPython(
            workspace
          )
        );
      }

      setDirty(true);
      refreshWorkspaceState();
    };

    workspace.addChangeListener(
      listener
    );

    const toolboxObserver =
      typeof MutationObserver !==
      'undefined'
        ? new MutationObserver(
            () => {
              requestAnimationFrame(
                decorateToolbox
              );
            }
          )
        : null;

    const onResize = () =>
      reflowWorkspace(
        activeTabRef.current ===
          'blocks'
      );

    const resizeObserver =
      typeof ResizeObserver !==
      'undefined' &&
      workAreaRef.current
        ? new ResizeObserver(
            () => {
              reflowWorkspace(
                activeTabRef.current ===
                  'blocks'
              );
            }
          )
        : null;

    window.addEventListener(
      'resize',
      onResize
    );

    resizeObserver?.observe(
      workAreaRef.current ??
        blocklyHost.current!
    );

    const toolboxMount =
      blocklyHost.current
        ?.parentElement ??
      blocklyHost.current;

    toolboxObserver?.observe(
      toolboxMount,
      {
        childList: true,
        subtree: true
      }
    );

    reflowWorkspace(true);

    return () => {
      window.removeEventListener(
        'resize',
        onResize
      );

      resizeObserver?.disconnect();
      toolboxObserver?.disconnect();

      workspace.removeChangeListener(
        listener
      );

      workspace.dispose();

      workspaceRef.current =
        null;
    };
  }, [currentView]);

  useEffect(() => {
    if (
      currentView !== 'blocks'
    ) {
      return;
    }

    reflowWorkspace(true);
  }, [
    currentView,
    activeTab,
    inspectorOpen,
    editorLayoutMode,
    splitPaneWidth
  ]);

  useEffect(() => {
    let cancelled = false;
    const loadRecentProjects = async () => {
      try {
        const desktopEntries = await desktopFileBridge()?.loadRecentProjects?.();
        const localRaw = window.localStorage.getItem(RECENT_PROJECTS_KEY);
        const parsed: unknown = desktopEntries ?? (localRaw ? JSON.parse(localRaw) : []);
        if (!cancelled && Array.isArray(parsed)) {
          setRecentProjects(
            parsed.filter(item => !!item && typeof item === 'object' && 'project' in item) as RecentProjectEntry[]
          );
        }
      } catch (error) {
        console.warn('Could not read recent projects.', error);
      }
    };

    void loadRecentProjects();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    try {
      setAutosaveAvailable(
        !!window.localStorage.getItem(
          AUTOSAVE_KEY
        )
      );
    } catch (error) {
      console.warn(
        'Could not read autosave state.',
        error
      );
    }
  }, []);

  useEffect(() => {
    const timeoutId =
      window.setTimeout(() => {
        const project =
          createProjectSnapshot();

        if (!project) {
          return;
        }

        try {
          writeAutosaveSnapshot(
            project
          );
          setLastAutosavedAt(
            project.updatedAt
          );
        } catch (error) {
          console.warn(
            'Could not create browser backup.',
            error
          );
        }
      }, 350);

    return () =>
      window.clearTimeout(
        timeoutId
      );
  }, [
    projectName,
    code,
    pythonCode,
    microPythonCode,
    fqbn,
    port
  ]);

  useEffect(() => {
    const flushAutosave = () => {
      const project =
        createProjectSnapshot();

      if (!project) {
        return;
      }

      try {
        writeAutosaveSnapshot(
          project
        );
        setLastAutosavedAt(
          project.updatedAt
        );
      } catch (error) {
        console.warn(
          'Could not flush browser backup.',
          error
        );
      }
    };

    const onBeforeUnload = (
      event: BeforeUnloadEvent
    ) => {
      flushAutosave();

      if (dirty && !desktopOnly) {
        event.preventDefault();
        event.returnValue = '';
      }
    };

    window.addEventListener(
      'beforeunload',
      onBeforeUnload
    );

    return () =>
      window.removeEventListener(
        'beforeunload',
        onBeforeUnload
      );
  }, [
    dirty,
    projectName,
    code,
    pythonCode,
    microPythonCode,
    fqbn,
    port
  ]);

  useEffect(() => {
    if (suppressPythonSyncRef.current) {
      suppressPythonSyncRef.current = false;
      return;
    }

    if (
      lastEditedSourceRef.current !==
      'python'
    ) {
      return;
    }

    const timeoutId =
      window.setTimeout(() => {
        if (
          pythonCodeRef.current !==
          pythonDraftCode
        ) {
          setPythonCode(
            pythonDraftCode
          );
        }

        const workspace =
          workspaceRef.current;

        const result =
          transpilePythonToArduino(
            pythonDraftCode
          );

        if (!workspace) {
          updateArduinoCode(
            result.code,
            'generated'
          );
          setSyncNotes(
            collectSyncNotes(
              result.diagnostics
            )
          );
          return;
        }

        let blockDiagnostics:
          string[] = [];
        let committed = false;

        syncingFromPythonRef.current = true;
        syncingWorkspaceImportRef.current = true;

        try {
          const importResult =
            importTextIntoWorkspaceSafely(
              workspace,
              loadPythonIntoWorkspace,
              pythonDraftCode
            );
          blockDiagnostics =
            importResult.diagnostics;
          committed =
            importResult.committed;

          if (committed) {
            updateArduinoCode(
              workspaceToArduino(
                workspace
              ),
              'generated'
            );
          updateMicroPythonCode(
            workspaceToMicroPython(
              workspace
            )
          );
          }
        } finally {
          window.setTimeout(() => {
            syncingFromPythonRef.current = false;
            syncingWorkspaceImportRef.current = false;
          }, 0);
        }

        setSyncNotes(
          collectSyncNotes(
            result.diagnostics,
            blockDiagnostics
          )
        );
      }, 180);

    return () =>
      window.clearTimeout(
        timeoutId
      );
  }, [pythonDraftCode]);

  useEffect(() => {
    if (suppressMicroPythonSyncRef.current) {
      suppressMicroPythonSyncRef.current = false;
      return;
    }

    if (
      lastEditedSourceRef.current !==
      'micropython'
    ) {
      return;
    }

    const timeoutId =
      window.setTimeout(() => {
        if (
          microPythonCodeRef.current !==
          microPythonDraftCode
        ) {
          setMicroPythonCode(
            microPythonDraftCode
          );
        }

        const workspace =
          workspaceRef.current;

        if (!workspace) {
          return;
        }

        syncingFromPythonRef.current = true;
        syncingWorkspaceImportRef.current = true;

        let blockDiagnostics:
          string[] = [];
        let committed = false;

        try {
          const importResult =
            importTextIntoWorkspaceSafely(
              workspace,
              loadMicroPythonIntoWorkspace,
              microPythonDraftCode
            );
          blockDiagnostics =
            importResult.diagnostics;
          committed =
            importResult.committed;

          if (committed) {
            updateArduinoCode(
              workspaceToArduino(
                workspace
              ),
              'generated'
            );
            updatePythonCode(
              workspaceToPython(workspace, { fqbn })
            );
          }
        } finally {
          window.setTimeout(() => {
            syncingFromPythonRef.current = false;
            syncingWorkspaceImportRef.current = false;
          }, 0);
        }

        setSyncNotes(
          collectSyncNotes(
            blockDiagnostics
          )
        );
      }, 180);

    return () =>
      window.clearTimeout(
        timeoutId
      );
  }, [microPythonDraftCode]);

  useEffect(() => {
    const workspace =
      workspaceRef.current;

    if (!workspace) {
      return;
    }

    if (
      activeTab === 'code' &&
      !preserveArduinoSourceRef.current &&
      lastEditedSourceRef.current !==
        'code'
    ) {
      updateArduinoCode(
        workspaceToArduino(
          workspace
        ),
        'generated'
      );
      return;
    }

    if (
      activeTab === 'python' &&
      lastEditedSourceRef.current !==
        'python' &&
      Date.now() >=
        protectPythonEditorUntilRef.current
    ) {
      updatePythonCode(
        workspaceToPython(workspace, { fqbn })
      );
      return;
    }

    if (
      activeTab ===
        'micropython' &&
      lastEditedSourceRef.current !==
        'micropython' &&
      Date.now() >=
        protectMicroPythonEditorUntilRef.current
    ) {
      updateMicroPythonCode(
        workspaceToMicroPython(
          workspace
        )
      );
    }
  }, [activeTab]);

  useEffect(() => {
    if (!serialConnected) {
      return;
    }

    const intervalId =
      window.setInterval(async () => {
        try {
          const response =
            await fetch(
              `${API_BASE}/api/serial/read`
            );

          const data =
            (await response.json()) as SerialResponse;

          if (!data.running) {
            setSerialConnected(false);
          }

          const serialChunk =
            data.output;

          if (serialChunk) {
            setSerialOutput(current =>
              `${current}${appendTimestampedSerial(serialChunk)}\n`
            );
          }
        } catch {
          setSerialConnected(false);
        }
      }, 500);

    return () =>
      window.clearInterval(
        intervalId
      );
  }, [serialConnected]);

  useEffect(() => {
    const timeoutId =
      window.setTimeout(() => {
        void detectBoards(true);
      }, 600);

    return () =>
      window.clearTimeout(
        timeoutId
      );
  }, []);

  useEffect(() => {
    if (
      currentView !== 'blocks' ||
      serialConnected ||
      busy ||
      serialBusy
    ) {
      return;
    }

    const intervalId =
      window.setInterval(() => {
        void detectBoards(true);
      }, 8000);

    return () =>
      window.clearInterval(
        intervalId
      );
  }, [currentView, serialConnected, busy, serialBusy]);

  useEffect(() => {
    const timeoutId =
      window.setTimeout(async () => {
        await refreshGatewayStatus();
      }, 700);

    return () =>
      window.clearTimeout(
        timeoutId
      );
  }, []);

  useEffect(() => {
    if (
      currentView !== 'iot' &&
      currentView !== 'ai'
    ) {
      return;
    }

    const intervalId =
      window.setInterval(() => {
        void refreshGatewayStatus();
      }, 4000);

    return () =>
      window.clearInterval(
        intervalId
      );
  }, [currentView]);

  useEffect(() => {
    if (!filteredExamples.length) {
      return;
    }

    const stillVisible =
      filteredExamples.some(
        example =>
          example.id ===
          selectedExampleId
      );

    if (!stillVisible) {
      const firstExample =
        filteredExamples[0];

      if (!firstExample) {
        return;
      }

      setSelectedExampleId(
        firstExample.id
      );
    }
  }, [
    filteredExamples,
    selectedExampleId
  ]);

  useEffect(() => {
    if (!serialFollowOutputRef.current) return;
    const output = serialOutputRef.current;
    if (!output) return;
    output.scrollTop = output.scrollHeight;
  }, [serialOutput]);

  useEffect(() => {
    if (!aiWebcamOpen) {
      return;
    }

    let cancelled = false;

    const startCamera = async () => {
      try {
        const stream =
          await navigator.mediaDevices.getUserMedia(
            {
              video: true,
              audio: false
            }
          );

        if (cancelled) {
          stream
            .getTracks()
            .forEach(track =>
              track.stop()
            );
          return;
        }

        aiWebcamStreamRef.current =
          stream;

        if (
          aiWebcamVideoRef.current
        ) {
          aiWebcamVideoRef.current.srcObject =
            stream;
          await aiWebcamVideoRef.current.play();
        }
      } catch (error) {
        setAiWebcamError(
          error instanceof Error
            ? error.message
            : 'Could not open the webcam.'
        );
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      aiWebcamStreamRef.current
        ?.getTracks()
        .forEach(track =>
          track.stop()
        );
      aiWebcamStreamRef.current =
        null;
    };
  }, [aiWebcamOpen]);

  useEffect(() => {
    if (!port.trim() || manualPortMode) {
      setPortWarning('');
      return;
    }

    const portStillKnown = detectedPorts.some(item => item.address === port.trim())
      || boards.some(board => board.port === port.trim() && board.fqbn === fqbn);

    setPortWarning(portStillKnown ? '' : `Port ${port.trim()} is no longer detected. Choose another port or refresh detection.`);
  }, [boards, detectedPorts, fqbn, manualPortMode, port]);

  function createNewProject(): void {
    if (
      dirty &&
      !window.confirm(
        'Discard the current unsaved changes and create a new project?'
      )
    ) {
      return;
    }

    const workspace =
      workspaceRef.current;

    if (!workspace) {
      return;
    }

    invalidateEditorSnapshots();
    loadingProjectRef.current =
      true;

    loadBlankProgram(
      workspace
    );

    loadingProjectRef.current =
      false;

    setProjectName(
      'Untitled Project'
    );

    setFqbn(
      'arduino:avr:uno'
    );

    setPort('');
    setManualPortMode(false);

    updateArduinoCode(
      workspaceToArduino(
        workspace
      ),
      'generated'
    );

    updatePythonCode(
      workspaceToPython(workspace, { fqbn }),
      { force: true }
    );
    updateMicroPythonCode(
      workspaceToMicroPython(
        workspace
      ),
      { force: true }
    );

    setActiveTab('blocks');

    setDirty(true);
    setLastSavedAt(null);

    setLog(
      'New project created. Browser backup is active. Save the project when ready.'
    );
    pushActivity(
      'project',
      'Started a new project workspace.'
    );

    window.requestAnimationFrame(
      () =>
        Blockly.svgResize(
          workspace
        )
    );
  }

  function saveProject(): void {
    const project =
      createProjectSnapshot();

    if (!project) {
      return;
    }

    const protectedProject = redactProjectSecrets(project);
    const fileName =
      `${safeFileName(
        project.name
      )}.superblocks`;

    downloadFile(
      fileName,
      JSON.stringify(
        protectedProject,
        null,
        2
      ),
      'application/json'
    );

    setDirty(false);
    setLastSavedAt(
      project.updatedAt
    );
    rememberRecentProject(protectedProject);

    setLog(
      protectedProject.secretsRedacted
        ? `Project saved as ${fileName}. Wi-Fi and token values were redacted.`
        : `Project saved as ${fileName}`
    );
    pushActivity(
      'project',
      `Saved project ${project.name}.`
    );
  }

  async function saveProjectAs(): Promise<void> {
    const project = createProjectSnapshot();

    if (!project) {
      return;
    }

    const protectedProject = redactProjectSecrets(project);
    const fileName = `${safeFileName(project.name)}.superblocks`;
    const payload = JSON.stringify(protectedProject, null, 2);
    const pickerWindow = window as Window & {
      showSaveFilePicker?: (options?: unknown) => Promise<{
        createWritable: () => Promise<{
          write: (value: string) => Promise<void>;
          close: () => Promise<void>;
        }>;
      }>;
    };

    try {
      if (pickerWindow.showSaveFilePicker) {
        const handle = await pickerWindow.showSaveFilePicker({
          suggestedName: fileName,
          types: [{
            description: 'SuperBlocks Studio project',
            accept: { 'application/json': ['.superblocks'] }
          }]
        });
        const writable = await handle.createWritable();
        await writable.write(payload);
        await writable.close();
      } else {
        downloadFile(fileName, payload, 'application/json');
      }

      setDirty(false);
      setLastSavedAt(project.updatedAt);
      rememberRecentProject(protectedProject);
      setLog(`Project saved as ${fileName}`);
      pushActivity('project', `Saved project ${project.name}.`);
    } catch (error) {
      if ((error as { name?: string })?.name === 'AbortError') {
        return;
      }
      setLog(error instanceof Error ? error.message : 'Could not save the project.');
    }
  }

  function saveProjectTemplate():
    void {
    const project =
      createProjectSnapshot();

    if (!project) {
      return;
    }

    const template = {
      ...redactProjectSecrets(project),
      template: true
    };

    const fileName =
      `${safeFileName(
        project.name
      )}-template.superblocks.json`;

    downloadFile(
      fileName,
      JSON.stringify(
        template,
        null,
        2
      ),
      'application/json'
    );

    setLog(`Template exported as ${fileName}. Private credentials are redacted.`);
    pushActivity(
      'project',
      `Exported template ${fileName}.`
    );
  }

  function downloadArduinoCode():
    void {
    const fileName =
      `${safeFileName(
        projectName
      )}.ino`;

    downloadFile(
      fileName,
      code,
      'text/x-arduino;charset=utf-8'
    );

    setLog(
      `Arduino sketch downloaded as ${fileName}`
    );
    pushActivity(
      'project',
      `Downloaded Arduino sketch ${fileName}.`
    );
  }

  async function requestOpenProject():
    Promise<void> {
    if (
      dirty &&
      !window.confirm(
        'Open another project and discard the current unsaved changes?'
      )
    ) {
      return;
    }

    const desktopBridge = (window as Window & { superblocksDesktop?: DesktopFileBridge }).superblocksDesktop;
    if (desktopBridge?.openFile) {
      const result = await desktopBridge.openFile();
      if (result.error) {
        setLog(result.error);
      } else if (result.file) {
        await openProjectFile(new File([result.file.content], result.file.name, {
          type: 'text/plain',
          lastModified: result.file.modifiedAt ? Date.parse(result.file.modifiedAt) : Date.now()
        }));
      }
      return;
    }

    openFileRef.current?.click();
  }

  async function openProjectFile(file: File): Promise<void> {
    try {
      if (file.name.toLowerCase().endsWith('.ino')) {
        const source = await file.text();
        const workspace = workspaceRef.current;

        invalidateEditorSnapshots();

        if (!source.trim()) {
          throw new Error('The selected Arduino sketch is empty.');
        }

        let syntaxNodes: Awaited<ReturnType<typeof parseArduinoSyntaxTree>> = [];
        let syntaxFallbackNote = '';
        try {
          syntaxNodes = await parseArduinoSyntaxTree(source);
        } catch (syntaxError) {
          syntaxFallbackNote = `Syntax-tree parser unavailable; used the safe source-model fallback (${syntaxError instanceof Error ? syntaxError.message : 'unknown parser error'}).`;
        }
        const report = analyseArduinoSource(source);
        setLatestArduinoConversionReport(report);
        const importResult = workspace
          ? importTextIntoWorkspaceSafely(
              workspace,
              (target, input) => loadArduinoIntoWorkspace(target, input, syntaxNodes),
              source
            )
          : { diagnostics: ['Workspace is still loading; Arduino source was preserved in the Code tab.'], committed: false };
        const diagnostics = importResult.diagnostics;

        setProjectName(file.name.replace(/\.ino$/i, '') || 'Imported Arduino Sketch');
        const importedFqbn = BOARD_FQBN_BY_ID[report.recommendedBoard];
        if (importedFqbn && importedFqbn !== fqbn) {
          setFqbn(importedFqbn);
        }
        updateArduinoCode(source, 'preserve');
        setActiveTab(importResult.committed ? 'blocks' : 'code');
        window.requestAnimationFrame(() => {
          reflowWorkspace(false);
          const importWorkspace = workspaceRef.current as
            | (Blockly.WorkspaceSvg & {
                setScale?: (scale: number) => void;
                scrollCenter?: () => void;
              })
            | null;
          importWorkspace?.setScale?.(0.72);
          importWorkspace?.scrollCenter?.();
        });
        setSyncNotes(collectSyncNotes(diagnostics, report.unsupported, [
          `Conversion report: ${report.recommendedBoard === 'arduino-uno' ? 'Arduino Uno' : report.recommendedBoard === 'esp32-cam' ? 'ESP32-CAM' : 'ESP32'} profile; ${report.helperFunctions.length} helper function${report.helperFunctions.length === 1 ? '' : 's'}; ${report.includes.length} library include${report.includes.length === 1 ? '' : 's'}.`,
          syntaxFallbackNote || `Syntax tree parsed ${syntaxNodes.length} Arduino declaration${syntaxNodes.length === 1 ? '' : 's'} before block import.`,
          importedFqbn && importedFqbn !== fqbn ? `Selected the matching ${report.recommendedBoard === 'arduino-uno' ? 'Arduino Uno' : report.recommendedBoard === 'esp32-cam' ? 'ESP32-CAM' : 'ESP32'} board profile for this import.` : 'Current board profile matches the imported sketch.',
          report.requiredLibraries.length ? `Required libraries: ${report.requiredLibraries.join(', ')}.` : 'No managed Arduino libraries were detected.',
          report.localIncludes.length ? `Project file required: ${report.localIncludes.join(', ')}. Keep it beside the .ino sketch when compiling.` : 'No project-local header files detected.',
          report.preservedSectionCount ? `${report.preservedSectionCount} source section${report.preservedSectionCount === 1 ? '' : 's'} preserved with review notes.` : 'No advanced source sections need preservation notes.',
          'Original Arduino source is preserved. Unsupported code remains editable in raw-code blocks.'
        ]));
        setDirty(true);
        setLog(importResult.committed
          ? `Imported ${file.name}. ${diagnostics.length} conversion note${diagnostics.length === 1 ? '' : 's'}.`
          : `Opened ${file.name} in Code view. Blocks were kept because conversion needs review.`);
        pushActivity('project', `Imported Arduino sketch ${file.name}.`);
        return;
      }

      if (file.name.toLowerCase().endsWith('.py')) {
        const source = await file.text();
        const workspace = workspaceRef.current;

        invalidateEditorSnapshots();
        const isMicroPython = /(?:from\s+machine\s+import|import\s+machine|micropython)/i.test(source)
          || /micro|mpy/i.test(file.name);
        const diagnostics = workspace
          ? (isMicroPython
            ? loadMicroPythonIntoWorkspace(workspace, source)
            : loadPythonIntoWorkspace(workspace, source))
          : [];

        setProjectName(file.name.replace(/\.py$/i, '') || 'Imported Python file');
        if (isMicroPython) {
          updateMicroPythonCode(source, { source: 'user', force: true });
          setActiveTab('micropython');
        } else {
          updatePythonCode(source, { source: 'user', force: true });
          setActiveTab('python');
        }
        if (workspace) {
          updateArduinoCode(workspaceToArduino(workspace), 'generated');
          reflowWorkspace(false);
        }
        setSyncNotes(diagnostics);
        setDirty(true);
        setLog(`Opened ${file.name} in ${isMicroPython ? 'MicroPython' : 'Python'} mode.`);
        pushActivity('project', `Opened Python source file ${file.name}.`);
        return;
      }

      const parsed: unknown =
        JSON.parse(
          await file.text()
        );

      if (
        !isProjectFile(parsed)
      ) {
        throw new Error(
          'This is not a valid SuperBlocks Studio project file.'
        );
      }

      applyProject(
        parsed,
        'file'
      );
      rememberRecentProject(parsed);

      setLog(
        `Opened ${file.name}`
      );
      pushActivity(
        'project',
        `Opened project file ${file.name}.`
      );
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : 'Could not open the project file.'
      );
    }
  }

  async function openProject(
    event: ChangeEvent<HTMLInputElement>
  ): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      await openProjectFile(file);
    }
  }

  async function browseComputerFolder(): Promise<void> {
    const desktopBridge = (window as Window & { superblocksDesktop?: DesktopFileBridge }).superblocksDesktop;
    if (desktopBridge?.chooseDirectory) {
      const result = await desktopBridge.chooseDirectory();
      if (result.error) {
        setLog(result.error);
        return;
      }
      const files = (result.files ?? []).map(item => ({
        file: new File([item.content], item.name, {
          type: 'text/plain',
          lastModified: item.modifiedAt ? Date.parse(item.modifiedAt) : Date.now()
        }),
        folder: result.folderName ?? 'Selected folder',
        modifiedAt: item.modifiedAt ?? new Date().toISOString()
      }));
      setComputerFolderName(result.folderName ?? 'Selected folder');
      setComputerFiles(files);
      return;
    }

    computerFolderInputRef.current?.click();
  }

  function readComputerFolder(event: ChangeEvent<HTMLInputElement>): void {
    const files = Array.from(event.target.files ?? [])
      .filter(file => /\.(?:ino|py|superblocks|json)$/i.test(file.name))
      .map(file => ({
        file,
        folder: file.webkitRelativePath.split('/').slice(0, -1).join('/') || 'Selected folder',
        modifiedAt: new Date(file.lastModified).toISOString()
      }));
    const firstPath = files[0]?.file.webkitRelativePath ?? '';
    setComputerFolderName(firstPath.split('/')[0] || 'Selected folder');
    setComputerFiles(files);
    event.target.value = '';
  }

  function loadSelectedExample(exampleOverride = selectedExample):
    void {
    const workspace =
      workspaceRef.current;

    const example = exampleOverride;

    if (
      !workspace ||
      !example
    ) {
      return;
    }

    if (
      dirty &&
      !window.confirm(
        'Load this example and discard the current unsaved changes?'
      )
    ) {
      return;
    }

    invalidateEditorSnapshots();
    loadingProjectRef.current = true;

    try {
      example.load(workspace);
      setExampleGatewayDefaults(
        workspace,
        example.id
      );
    } finally {
      loadingProjectRef.current = false;
    }

    setProjectName(example.name);

    const preferredBoardId =
      example.boards[0];
    const preferredBoardName =
      preferredBoardId
        ? presetBoards.find(
            board =>
              board.fqbn ===
              BOARD_FQBN_BY_ID[
                preferredBoardId
              ]
          )?.name ??
          preferredBoardId
        : '';

    if (
      preferredBoardId &&
      preferredBoardId !==
        currentBoardId
    ) {
      const nextFqbn =
        BOARD_FQBN_BY_ID[
          preferredBoardId
        ];

      if (nextFqbn) {
        setFqbn(nextFqbn);
        setPort('');
      }
    }

    updateArduinoCode(
      workspaceToArduino(
        workspace
      ),
      'generated'
    );
    updatePythonCode(
      workspaceToPython(workspace, { fqbn })
    );
    updateMicroPythonCode(
      workspaceToMicroPython(
        workspace
      )
    );
    setActiveTab('blocks');
    setDirty(true);
    setSyncNotes([
      `${example.name} is loaded with recommended starter code.`,
      'Local AI and IoT examples were pointed to the built-in gateway endpoints when supported.'
    ]);
    setLog(
      `${example.name} loaded. ${example.description}${preferredBoardId && preferredBoardId !== currentBoardId ? ` Recommended board switched to ${preferredBoardName}.` : ''}`
    );
    pushActivity(
      'project',
      `Loaded example ${example.name}.`
    );

    reflowWorkspace(true);
  }

  function convertPythonToArduino():
    void {
    const workspace =
      workspaceRef.current;

    let blockDiagnostics:
      string[] = [];

    if (
      workspace &&
      activeTab === 'micropython'
    ) {
      syncingFromPythonRef.current = true;

      try {
        blockDiagnostics =
          loadMicroPythonIntoWorkspace(
            workspace,
            microPythonCode
          );
      } finally {
        syncingFromPythonRef.current = false;
      }

      updateArduinoCode(
        workspaceToArduino(
          workspace
        ),
        'generated'
      );
      updatePythonCode(
        workspaceToPython(workspace, { fqbn })
      );
      setActiveTab('blocks');
      setDirty(true);
      setSyncNotes(
        collectSyncNotes(
          blockDiagnostics
        )
      );
      setLog(
        blockDiagnostics.length
          ? `MicroPython synced with notes:\n${blockDiagnostics.join('\n')}`
          : 'MicroPython synced to Blocks, Robotics Python, and Arduino code.'
      );

      reflowWorkspace(true);
      return;
    }

    if (workspace) {
      syncingFromPythonRef.current = true;

      try {
        blockDiagnostics =
          loadPythonIntoWorkspace(
            workspace,
            pythonCode
          );
      } finally {
        syncingFromPythonRef.current = false;
      }
    }

    const result =
      transpilePythonToArduino(
        pythonCode
      );

    updateArduinoCode(
      workspace
        ? workspaceToArduino(
            workspace
          )
        : result.code,
      'generated'
    );
    if (workspace) {
      updateMicroPythonCode(
        workspaceToMicroPython(
          workspace
        )
      );
    }
    setActiveTab('blocks');
    setDirty(true);

    const diagnostics = [
      ...result.diagnostics,
      ...blockDiagnostics
    ];

    setSyncNotes(
      collectSyncNotes(
        diagnostics
      )
    );

    setLog(
      diagnostics.length
        ? `Python synced with notes:\n${diagnostics.join('\n')}`
        : 'Python synced to Blocks, MicroPython, and Arduino code.'
    );

    if (workspace) {
      reflowWorkspace(true);
    }
  }

  async function detectBoards(
    silent = false
  ): Promise<BoardOption | undefined> {
    if (boardDetectionInFlightRef.current) {
      return undefined;
    }
    boardDetectionInFlightRef.current = true;
    setBuildStatus('detecting');

    if (!silent) {
      setBusy(true);

      setLog(
        'Detecting connected boards...'
      );
    }

    try {
      const response =
        await fetch(
          `${API_BASE}/api/boards?selectedPort=${encodeURIComponent(port)}`
        );

      const data =
        await response.json();

      if (!response.ok) {
        throw new Error(
          data.message ??
            'Board detection failed.'
        );
      }

      const detected:
        BoardOption[] =
        Array.isArray(
          data.boards
        )
          ? data.boards
          : [];
      const rawPorts: PortOption[] =
        Array.isArray(data.ports)
          ? data.ports.filter(
              (
                item: unknown
              ): item is PortOption =>
                !!item &&
                typeof item ===
                  'object' &&
                'address' in item &&
                typeof (
                  item as PortOption
                ).address ===
                  'string' &&
                'label' in item &&
                typeof (
                  item as PortOption
                ).label ===
                  'string'
            )
          : [];
      const ports: PortOption[] = rawPorts.map(portOption => ({
        ...portOption,
        boardName: detected.find(board => board.port === portOption.address)?.name
      }));

      const merged = [
        ...presetBoards
      ];

      for (
        const board of detected
      ) {
        const exists =
          merged.some(
            item =>
              item.fqbn ===
                board.fqbn &&
              item.port ===
                board.port
          );

        if (!exists) {
          merged.push(board);
        }
      }

      setBoards(merged);
      setDetectedPorts(ports);

      const matchingCurrentBoard =
        detected.find(
          board =>
            board.fqbn === fqbn &&
            board.port
        );

      const preferredBoard =
        matchingCurrentBoard ??
        detected[0];
      const preferredPort =
        preferredBoard?.port ??
        ports[0]?.address ??
        '';

      if (preferredBoard) {
        setFqbn(
          preferredBoard.fqbn
        );

        if (!silent) {
          setDirty(true);
        }
      }

      if (preferredPort) {
        setPort(preferredPort);
        setManualPortMode(false);
      }

      if (!silent) {
        setLog(
          detected.length
            ? `Detected ${detected.length} board option(s).`
            : ports.length
              ? `Detected ${ports.length} serial port(s). Choose a board profile if needed.`
              : 'No connected board was identified. You can still compile using a preset board.'
        );
        pushActivity(
          'device',
          detected.length
            ? `Detected ${detected.length} board option(s).`
            : ports.length
              ? `Detected ${ports.length} serial port(s) without a known board match.`
              : 'Board detection returned no connected devices.'
        );
      } else if (preferredPort) {
        setLog(
          `Connected device detected on ${preferredPort}.`
        );
        pushActivity(
          'device',
          `Auto-detected device on ${preferredPort}.`
        );
      }

      return preferredBoard;
    } catch (error) {
      setBuildStatus('error');
      if (!silent) {
        setLog(
          error instanceof Error
            ? error.message
            : 'Board detection failed.'
        );
        pushActivity(
          'device',
          'Board detection failed.'
        );
      }
      return undefined;
    } finally {
      boardDetectionInFlightRef.current = false;
      if (silent) {
        setBuildStatus('idle');
      } else {
        window.setTimeout(() => {
          setBuildStatus('idle');
        }, 1200);
      }
      if (!silent) {
        setBusy(false);
      }
    }
  }

  async function runBuild(
    action:
      'compile' | 'upload'
  ) {
    if (
      action === 'upload' &&
      !port.trim()
    ) {
      setLog(
        'Choose or enter a serial port before uploading, for example COM3 or /dev/ttyUSB0.'
      );

      return;
    }

    // Arduino CLI and the serial monitor cannot own the same COM port.
    // Release the monitor first so Upload works from the connected device view.
    if (action === 'upload' && serialConnected) {
      await stopSerialMonitor();
    }

    setBusy(true);
    setBottomPanel('console');
    setBottomDockCollapsed(false);
    setBuildStatus(
      action === 'compile'
        ? 'compiling'
        : 'uploading'
    );

    setLog(
      action === 'compile'
        ? 'Compiling sketch...'
        : 'Compiling and uploading sketch...'
    );

    try {
      const response =
        await fetch(
          `${API_BASE}/api/${action}`,
          {
            method: 'POST',

            headers: {
              'Content-Type':
                'application/json'
            },

            body: JSON.stringify({
              code,
              fqbn,
              port:
                port.trim()
            })
          }
        );

      const rawResponse =
        await response.text();

      let data:
        BuildResponse;

      try {
        data = JSON.parse(
          rawResponse
        ) as BuildResponse;
      } catch {
        data = {
          ok: false,

          message:
            rawResponse ||
            `Server returned HTTP ${response.status}`
        };
      }

      const output = [
        data.message,
        data.stdout,
        data.stderr,
        data.details
      ]
        .filter(Boolean)
        .join('\n\n');

      if (!response.ok) {
        const explanations =
          explainBuildOutput(output);
        throw new Error(
          [
            output,
            explanations.length
              ? `Helpful notes:\n${explanations.join('\n')}`
              : ''
          ]
            .filter(Boolean)
            .join('\n\n') ||
            `${action} failed with HTTP status ${response.status}`
        );
      }

      setLog(
        output ||
          'Completed successfully.'
      );
      pushActivity(
        'build',
        action === 'compile'
          ? 'Compile completed successfully.'
          : 'Upload completed successfully.'
      );
    } catch (error) {
      setBuildStatus('error');
      setLog(
        error instanceof Error
          ? error.message
          : 'The operation failed.'
      );
      pushActivity(
        'build',
        action === 'compile'
          ? 'Compile failed.'
          : 'Upload failed.'
      );
    } finally {
      setBusy(false);
      if (action !== 'upload') {
        setBuildStatus('idle');
      } else if (port.trim()) {
        setBuildStatus('idle');
      }
    }
  }

  async function startSerialMonitor():
    Promise<void> {
    if (!port.trim()) {
      setLog(
        'Choose or enter a serial port before opening the serial monitor.'
      );

      return;
    }

    setSerialBusy(true);
    setBottomPanel('serial');
    setBottomDockCollapsed(false);
    setBuildStatus('serial');

    try {
      const response =
        await fetch(
          `${API_BASE}/api/serial/start`,
          {
            method: 'POST',
            headers: {
              'Content-Type':
                'application/json'
            },
            body: JSON.stringify({
              port: port.trim(),
              fqbn,
              baud: Number(serialBaud)
            })
          }
        );

      const data =
        (await response.json()) as SerialResponse;

      if (!response.ok || !data.ok) {
        throw new Error(
          data.message ??
            'Could not open the serial monitor.'
        );
      }

      setSerialConnected(true);
      setSerialOutput(current =>
        current ||
        `[${new Date().toLocaleTimeString()}] Serial monitor opened on ${port.trim()} at ${serialBaud} baud.\n`
      );
      pushActivity(
        'serial',
        `Opened serial monitor on ${port.trim()} at ${serialBaud} baud.`
      );
    } catch (error) {
      setBuildStatus('error');
      setLog(
        error instanceof Error
          ? error.message
          : 'Could not open the serial monitor.'
      );
      pushActivity(
        'serial',
        'Serial monitor failed to open.'
      );
    } finally {
      setSerialBusy(false);
    }
  }

  async function stopSerialMonitor():
    Promise<void> {
    setSerialBusy(true);

    try {
      await fetch(
        `${API_BASE}/api/serial/stop`,
        {
          method: 'POST'
        }
      );
    } finally {
      setSerialConnected(false);
      setBuildStatus('idle');
      setSerialBusy(false);
      pushActivity(
        'serial',
        'Closed serial monitor.'
      );
    }
  }

  async function sendSerialMessage(): Promise<void> {
    if (!serialConnected || !serialSendText) return;

    const suffix = {
      none: '',
      newline: '\n',
      carriage: '\r',
      both: '\r\n'
    }[serialLineEnding];

    try {
      const response = await fetch(`${API_BASE}/api/serial/write`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: `${serialSendText}${suffix}` })
      });
      if (!response.ok) {
        const data = (await response.json()) as { message?: string };
        throw new Error(data.message ?? 'Could not send serial data.');
      }
      setSerialSendText('');
    } catch (error) {
      setLog(error instanceof Error ? error.message : 'Could not send serial data.');
    }
  }

  async function installLibrary(
    library: LibraryRequirement
  ): Promise<void> {
    setInstallingLibraryId(library.id);
    setLog(
      `Installing ${library.displayName}...`
    );

    try {
      const response =
        await fetch(
          `${API_BASE}/api/libraries/install`,
          {
            method: 'POST',
            headers: {
              'Content-Type':
                'application/json'
            },
            body: JSON.stringify({
              name: library.installName
            })
          }
        );

      const data =
        (await response.json()) as BuildResponse;

      const output = [
        data.message,
        data.stdout,
        data.stderr
      ]
        .filter(Boolean)
        .join('\n\n');

      if (!response.ok || !data.ok) {
        throw new Error(
          output ||
            `Could not install ${library.displayName}.`
        );
      }

      setLog(output);
      await refreshLibraries();
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : `Could not install ${library.displayName}.`
      );
    } finally {
      setInstallingLibraryId(null);
    }
  }

  function resizeSidebarFromPointer(event: React.PointerEvent<HTMLDivElement>): void {
    const startX = event.clientX;
    const startWidth = sidebarWidth;
    const onMove = (move: PointerEvent) => {
      const value = Math.min(440, Math.max(230, startWidth + move.clientX - startX));
      setSidebarWidth(value);
      try { window.localStorage.setItem('sb.layout.sidebar', String(value)); } catch { /* optional */ }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
  }

  function resizeDockFromPointer(event: React.PointerEvent<HTMLDivElement>): void {
    if (bottomDockCollapsed) setBottomDockCollapsed(false);
    if (bottomDockMaximized) setBottomDockMaximized(false);
    const startY = event.clientY;
    const startHeight = dockHeight;
    const onMove = (move: PointerEvent) => {
      const deltaY = startY - move.clientY;
      const proposed = startHeight + deltaY;
      if (proposed < 65) {
        setBottomDockCollapsed(true);
        return;
      }
      if (bottomDockCollapsed) setBottomDockCollapsed(false);
      const value = Math.min(520, Math.max(120, proposed));
      setDockHeight(value);
      try { window.localStorage.setItem('sb.layout.dock', String(value)); } catch { /* optional */ }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
  }

  function resizePaletteFromPointer(event: React.PointerEvent<HTMLDivElement>): void {
    const startX = event.clientX;
    const startWidth = paletteWidth;
    const onMove = (move: PointerEvent) => {
      const value = Math.min(350, Math.max(175, startWidth + move.clientX - startX));
      setPaletteWidth(value);
      const toolboxDiv = blocklyHost.current?.querySelector<HTMLElement>('.blocklyToolboxDiv');
      if (toolboxDiv) toolboxDiv.style.width = `${value}px`;
      if (workspaceRef.current) Blockly.svgResize(workspaceRef.current);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
  }

  function applyFlyoutWidth(width: number): void {
    const flyout = workspaceRef.current?.getToolbox()?.getFlyout() as (Blockly.IFlyout & { width_?: number }) | null;
    if (!flyout) return;
    flyout.width_ = width;
    flyout.position();
    blocklyHost.current?.querySelector<SVGRectElement>('.blocklyFlyoutBackground')?.setAttribute('width', String(width));
  }

  function resizeFlyoutFromPointer(event: React.PointerEvent<HTMLDivElement>): void {
    const startX = event.clientX;
    const startWidth = flyoutWidth;
    const onMove = (move: PointerEvent) => {
      const value = Math.min(380, Math.max(180, startWidth + move.clientX - startX));
      setFlyoutWidth(value);
      applyFlyoutWidth(value);
      if (workspaceRef.current) Blockly.svgResize(workspaceRef.current);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
  }

  async function uninstallLibrary(
    library: LibraryRequirement
  ): Promise<void> {
    const confirmed = window.confirm(
      `Remove ${library.displayName} from Arduino CLI? Projects using it will not compile until it is installed again.`
    );

    if (!confirmed) {
      return;
    }

    const actionId = `remove-${library.id}`;
    setInstallingLibraryId(actionId);
    setLog(`Removing ${library.displayName}...`);

    try {
      const response = await fetch(
        `${API_BASE}/api/libraries/uninstall`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            name: library.installName
          })
        }
      );
      const data = (await response.json()) as BuildResponse;
      const output = [data.message, data.stdout, data.stderr]
        .filter(Boolean)
        .join('\n\n');

      if (!response.ok || !data.ok) {
        throw new Error(
          output || `Could not remove ${library.displayName}.`
        );
      }

      setLog(output || `${library.displayName} removed.`);
      await refreshLibraries();
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : `Could not remove ${library.displayName}.`
      );
    } finally {
      setInstallingLibraryId(null);
    }
  }

  function installCustomLibrary(): void {
    const name = customLibraryName.trim();

    if (!name) {
      setLog('Enter an Arduino library name before installing it.');
      return;
    }

    void installLibrary({
      id: `custom-${name.toLowerCase()}`,
      displayName: name,
      installName: name,
      includes: [],
      note: 'Installed from the Library Manager.'
    });
  }

  async function installLibraryZip(
    file: File
  ): Promise<void> {
    if (!file.name.toLowerCase().endsWith('.zip')) {
      setLog('Choose an Arduino library ZIP file (.zip).');
      return;
    }

    if (file.size === 0 || file.size > 25 * 1024 * 1024) {
      setLog('Library ZIP must be between 1 byte and 25 MB.');
      return;
    }

    setInstallingLibraryId('zip-library');
    setLog(`Installing ${file.name} from ZIP...`);

    try {
      const response = await fetch(
        `${API_BASE}/api/libraries/install-zip`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/zip',
            'x-superblocks-file-name': file.name
          },
          body: file
        }
      );
      const data = (await response.json()) as BuildResponse;
      const output = [data.message, data.stdout, data.stderr]
        .filter(Boolean)
        .join('\n\n');

      if (!response.ok || !data.ok) {
        throw new Error(output || `Could not install ${file.name}.`);
      }

      setLog(output || `${file.name} installed.`);
      await refreshLibraries();
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : `Could not install ${file.name}.`
      );
    } finally {
      setInstallingLibraryId(null);
    }
  }

  async function searchLibraryCatalog(): Promise<void> {
    const query = customLibraryName.trim();
    if (!query) {
      setLog('Enter a library name to search the Arduino catalog.');
      return;
    }

    setLibrarySearchBusy(true);
    try {
      const response = await fetch(`${API_BASE}/api/libraries/search?q=${encodeURIComponent(query)}`);
      const data = await response.json() as { ok?: boolean; message?: string; libraries?: Array<{ name?: unknown; description?: unknown }> };
      if (!response.ok || !data.ok) throw new Error(data.message || 'Could not search the Arduino library catalog.');
      const results = (data.libraries ?? []).flatMap(item => typeof item.name === 'string' ? [{ name: item.name, description: typeof item.description === 'string' ? item.description : '' }] : []);
      setLibrarySearchResults(results);
      setLog(`Found ${results.length} Arduino library result${results.length === 1 ? '' : 's'} for ${query}.`);
    } catch (error) {
      setLog(error instanceof Error ? error.message : 'Could not search the Arduino library catalog.');
    } finally {
      setLibrarySearchBusy(false);
    }
  }

  async function refreshLibraries(): Promise<void> {
    setLibrariesRefreshing(true);

    try {
      const response = await fetch(
        `${API_BASE}/api/libraries`
      );
      const data = (await response.json()) as {
        ok?: boolean;
        libraries?: Array<{
          name?: unknown;
          library?: unknown;
        }>;
        message?: string;
      };

      if (!response.ok || !data.ok) {
        throw new Error(
          data.message ||
            'Could not read installed Arduino libraries.'
        );
      }

      const names = (data.libraries ?? [])
        .flatMap(item => [item.name, item.library])
        .filter(
          (name): name is string =>
            typeof name === 'string' && Boolean(name.trim())
        );

      setInstalledLibraryNames(
        Array.from(new Set(names))
      );
      setLog(
        `Library list refreshed. ${names.length} installed libraries found.`
      );
    } catch (error) {
      setLog(
        error instanceof Error
          ? error.message
          : 'Could not refresh installed Arduino libraries.'
      );
    } finally {
      setLibrariesRefreshing(false);
    }
  }

  async function refreshBoardCores(options?: { quiet?: boolean }): Promise<void> {
    setCoresRefreshing(true);
    try {
      const response = await fetch(`${API_BASE}/api/cores`);
      const data = await response.json() as { ok?: boolean; cores?: unknown; message?: string };
      if (!response.ok || !data.ok) {
        throw new Error(data.message || 'Could not read installed board cores.');
      }

      const platforms = Array.from(new Set(coreIdsFromResponse(data.cores)));
      setInstalledCorePlatforms(platforms);
      setInstalledCoreVersions(coreVersionsFromResponse(data.cores));
      if (!options?.quiet) {
        setLog(`Board-core status refreshed. ${platforms.length} installed core${platforms.length === 1 ? '' : 's'} found.`);
      }
    } catch (error) {
      if (!options?.quiet) {
        setLog(error instanceof Error ? error.message : 'Could not refresh board-core status.');
      }
    } finally {
      setCoresRefreshing(false);
    }
  }

  async function installSelectedBoardCore(platform = selectedCorePlatform): Promise<void> {
    setInstallingCorePlatform(platform);
    try {
      const response = await fetch(`${API_BASE}/api/cores/install`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform })
      });
      const data = await response.json() as { ok?: boolean; message?: string; stdout?: string; stderr?: string };
      if (!response.ok || !data.ok) {
        throw new Error(data.message || `Could not install ${platform}.`);
      }

      const output = [data.stdout, data.stderr].filter(Boolean).join('\n').trim();
      setLog(output || `${platform} board core installed.`);
      await refreshBoardCores({ quiet: true });
    } catch (error) {
      setLog(error instanceof Error ? error.message : `Could not install ${platform}.`);
    } finally {
      setInstallingCorePlatform(null);
    }
  }

  useEffect(() => {
    if (blocksSidebarSection === 'device') {
      void refreshBoardCores({ quiet: true });
    }
  }, [blocksSidebarSection]);

  useEffect(() => {
    if (!boardManagerOpen && !libraryManagerOpen) return;

    const closeManagersOutside = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('.library-manager-dialog')) {
        return;
      }
      setBoardManagerOpen(false);
      setLibraryManagerOpen(false);
    };
    const closeManagersOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setBoardManagerOpen(false);
      setLibraryManagerOpen(false);
    };

    document.addEventListener('pointerdown', closeManagersOutside, true);
    document.addEventListener('keydown', closeManagersOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeManagersOutside, true);
      document.removeEventListener('keydown', closeManagersOnEscape);
    };
  }, [boardManagerOpen, libraryManagerOpen]);

  return (
    <div
      className={`platform-shell ${
        currentView === 'blocks'
          ? 'platform-shell-blocks'
          : ''
      } ${desktopOnly ? 'desktop-blocks-only' : ''} ${
        learningMode ? 'learning-mode' : ''
      }`}
    >
      {currentView !== 'blocks' ? (
        <header className="platform-topbar">
          <div className="platform-brand">
            <img
              className="platform-logo"
              src={SUPERTEACHER_LOGO}
              alt="SuperTeacher"
            />

            <div>
              <div className="eyebrow">
                SuperTeacher platform
              </div>

              <h1 className="platform-title">
                SuperBlocks Universe
              </h1>

              <p className="platform-subtitle">
                One platform for robotics, coding, AI, IoT, circuits, and classroom workflows.
              </p>
            </div>
          </div>

          <nav className="platform-nav">
            <button
              className={
                currentView === 'home'
                  ? 'secondary active-nav'
                  : 'secondary'
              }
              onClick={() =>
                setCurrentView('home')
              }
            >
              Home
            </button>

            {platformModules.map(
              module => (
                <button
                  key={module.id}
                  className={
                    currentView ===
                    module.id
                      ? 'secondary active-nav'
                      : 'secondary'
                  }
                  onClick={() =>
                    setCurrentView(
                      module.id
                    )
                  }
                >
                  {module.title}
                </button>
              )
            )}
          </nav>
        </header>
      ) : null}

      {currentView === 'home' ? (
        <main className="launcher-shell">
          <section className="launcher-hero">
            <div className="launcher-copy">
              <div className="eyebrow">
                Pick a studio
              </div>

              <h2>
                Start building
              </h2>

              <p>
                Choose one place to begin.
              </p>
            </div>

            <div className="launcher-actions">
              <button
                className="primary"
                onClick={() =>
                  setCurrentView(
                    'blocks'
                  )
                }
              >
                Open Blocks Studio
              </button>

              <button
                className="secondary"
                onClick={() =>
                  setCurrentView('ai')
                }
              >
                Explore AI Studio
              </button>
            </div>

            <div className="module-stat-grid">
              <div className="module-stat-card">
                <span>Project health</span>
                <strong>
                  {projectHealthLabel}
                </strong>
              </div>
              <div className="module-stat-card">
                <span>Detected libraries</span>
                <strong>
                  {dependencySummary.total}
                </strong>
              </div>
              <div className="module-stat-card">
                <span>AI projects</span>
                <strong>
                  {aiProjects.length}
                </strong>
              </div>
              <div className="module-stat-card">
                <span>IoT devices</span>
                <strong>
                  {iotDeviceCards.length}
                </strong>
              </div>
            </div>
          </section>

          <section className="module-grid">
            {platformModules.map(
              module => (
                <article
                  key={module.id}
                  className="module-card"
                >
                  <div className="module-card-top">
                    <span className="module-eyebrow">
                      {module.eyebrow}
                    </span>

                    <h3>
                      {module.title}
                    </h3>
                  </div>

                  <p>
                    {module.summary}
                  </p>

                  <button
                    className={
                      module.id ===
                      'blocks'
                        ? 'primary'
                        : 'secondary'
                    }
                    onClick={() =>
                      setCurrentView(
                        module.id
                      )
                    }
                  >
                    {module.id ===
                    'blocks'
                      ? 'Enter Module'
                      : 'Open Module'}
                  </button>
                </article>
              )
            )}
          </section>
        </main>
      ) : currentView !== 'blocks' ? (
        <main className="module-shell">
          <div className="experimental-notice" role="status">
            <strong>Experimental workspace.</strong> Save important work in Blocks Studio and verify hardware behavior with generated Arduino code before uploading.
          </div>
          {currentView === 'ai' ? (
            <section className="ai-studio-shell">
              <div className="ai-studio-topbar">
                <div className="ai-studio-brand">
                  <div className="ai-studio-logo">
                    AI
                  </div>
                  <div>
                    <div className="ai-studio-title">
                      Machine Learning Environment
                    </div>
                    <div className="ai-studio-subtitle">
                      Projects, classifiers, training, testing, and gateway-connected AI labs.
                    </div>
                  </div>
                </div>

                <div className="ai-studio-toolbar">
                  <button
                    className="secondary"
                    onClick={() =>
                      setAiStudioScreen(
                        'projects'
                      )
                    }
                  >
                    My Projects
                  </button>
                  <button
                    className="primary"
                    onClick={() =>
                      setAiStudioScreen(
                        'create'
                      )
                    }
                  >
                    Create New Project
                  </button>
                </div>
              </div>

              {aiStudioScreen ===
              'projects' ? (
                <div className="ai-studio-panel">
                  <div className="ai-studio-panel-toolbar">
                    <input
                      className="ai-search"
                      value={aiSearch}
                      onChange={event =>
                        setAiSearch(
                          event.target.value
                        )
                      }
                      placeholder="Search projects"
                    />

                    <div className="module-actions">
                      <button
                        className={
                          aiProjectFilter ===
                          'all'
                            ? 'primary'
                            : 'secondary'
                        }
                        onClick={() =>
                          setAiProjectFilter(
                            'all'
                          )
                        }
                      >
                        All
                      </button>
                      <button
                        className={
                          aiProjectFilter ===
                          'draft'
                            ? 'primary'
                            : 'secondary'
                        }
                        onClick={() =>
                          setAiProjectFilter(
                            'draft'
                          )
                        }
                      >
                        Draft
                      </button>
                      <button
                        className={
                          aiProjectFilter ===
                          'trained'
                            ? 'primary'
                            : 'secondary'
                        }
                        onClick={() =>
                          setAiProjectFilter(
                            'trained'
                          )
                        }
                      >
                        Trained
                      </button>
                      <button
                        className="primary"
                        onClick={() =>
                          setAiStudioScreen(
                            'create'
                          )
                        }
                      >
                        Create New Project
                      </button>
                    </div>
                  </div>

                  <div className="module-stat-grid">
                    <div className="module-stat-card">
                      <span>Total projects</span>
                      <strong>
                        {aiProjects.length}
                      </strong>
                    </div>
                    <div className="module-stat-card">
                      <span>Trained</span>
                      <strong>
                        {
                          aiProjectSummary.trainedCount
                        }
                      </strong>
                    </div>
                    <div className="module-stat-card">
                      <span>Classes</span>
                      <strong>
                        {
                          aiProjectSummary.totalClasses
                        }
                      </strong>
                    </div>
                    <div className="module-stat-card">
                      <span>Samples</span>
                      <strong>
                        {
                          aiProjectSummary.totalSamples
                        }
                      </strong>
                    </div>
                  </div>

                  <div className="guidance-block">
                    <div className="guidance-title">
                      AI readiness
                    </div>
                    <div className="module-checklist">
                      {aiStudioChecklist.map(
                        item => (
                          <div
                            key={item.label}
                            className={`check-item ${
                              item.done
                                ? 'done'
                                : ''
                            }`}
                          >
                            <span>
                              {item.done
                                ? 'OK'
                                : 'WAIT'}
                            </span>
                            <strong>
                              {item.label}
                            </strong>
                          </div>
                        )
                      )}
                    </div>
                  </div>

                  <div className="ai-project-table">
                    <div className="ai-project-table-head">
                      <span>
                        Project Details
                      </span>
                      <span>Type</span>
                      <span>
                        No. of Classes
                      </span>
                      <span>
                        Last Updated
                      </span>
                      <span>Status</span>
                    </div>

                    {filteredAiProjects.length ? (
                      filteredAiProjects.map(
                        project => (
                          <div
                            key={project.id}
                            className="ai-project-row"
                          >
                            <button
                              className="ai-project-main"
                              onClick={() =>
                                openAiProject(
                                  project.id
                                )
                              }
                            >
                              <span>
                                <strong>
                                  {project.name}
                                </strong>
                                <small>
                                  {project.description ||
                                    'No description yet'}
                                </small>
                              </span>
                              <span>
                                {AI_PROJECT_TYPES.find(
                                  item =>
                                    item.id ===
                                    project.type
                                )?.name ??
                                  project.type}
                              </span>
                              <span>
                                {
                                  project.classes.length
                                }
                              </span>
                              <span>
                                {new Date(
                                  project.updatedAt
                                ).toLocaleDateString()}
                              </span>
                              <span>
                                {project.trained
                                  ? 'Trained'
                                  : 'Draft'}
                              </span>
                            </button>

                            <div className="module-inline-actions">
                              <button
                                className="secondary"
                                onClick={() =>
                                  duplicateAiProject(
                                    project.id
                                  )
                                }
                              >
                                Duplicate
                              </button>
                              <button
                                className="secondary"
                                onClick={() =>
                                  deleteAiProject(
                                    project.id
                                  )
                                }
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        )
                      )
                    ) : (
                      <div className="ai-empty-state">
                        <div className="ai-empty-illustration">
                          <div className="ai-empty-circle">
                            AI
                          </div>
                          <span>IMG</span>
                          <span>TXT</span>
                          <span>AUD</span>
                        </div>
                        <p>
                          No AI projects yet. Create an image, text, audio, or pose project to begin training activities.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              ) : aiStudioScreen ===
                'create' ? (
                <div className="ai-studio-panel">
                  <div className="ai-create-header">
                    <h3>
                      Create New Project
                    </h3>
                    <button
                      className="secondary"
                      onClick={() =>
                        setAiStudioScreen(
                          'projects'
                        )
                      }
                    >
                      Back
                    </button>
                  </div>

                  <div className="module-columns">
                    <div className="guidance-block">
                      <label>
                        Enter Project Name
                        <input
                          value={aiProjectName}
                          onChange={event =>
                            setAiProjectName(
                              event.target.value
                            )
                          }
                          placeholder="Enter Project Name"
                        />
                      </label>

                      <label>
                        Enter Project Description
                        <input
                          value={
                            aiProjectDescription
                          }
                          onChange={event =>
                            setAiProjectDescription(
                              event.target.value
                            )
                          }
                          placeholder="Enter Project Description"
                        />
                      </label>
                    </div>

                    <div className="guidance-block">
                      <div className="guidance-title">
                        Select Project Type
                      </div>
                      <div className="ai-type-grid">
                        {AI_PROJECT_TYPES.map(
                          type => (
                            <button
                              key={type.id}
                              className={`ai-type-card ${
                                aiProjectType ===
                                type.id
                                  ? 'selected'
                                  : ''
                              }`}
                              onClick={() =>
                                setAiProjectType(
                                  type.id
                                )
                              }
                            >
                              <span className="ai-type-icon">
                                {type.icon}
                              </span>
                              <strong>
                                {type.name}
                              </strong>
                              <small>
                                {type.blurb}
                              </small>
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="module-actions">
                    <button
                      className="primary"
                      onClick={
                        createAiProject
                      }
                    >
                      Create Project
                    </button>
                    <button
                      className="secondary"
                      onClick={() =>
                        setAiStudioScreen(
                          'projects'
                        )
                      }
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : activeAiProject ? (
                <div className="ai-studio-workspace">
                  <div className="ai-workspace-topbar">
                    <div>
                      <div className="ai-workspace-type">
                        {AI_PROJECT_TYPES.find(
                          item =>
                            item.id ===
                            activeAiProject.type
                        )?.name ??
                          activeAiProject.type}
                      </div>
                      <h3>
                        {activeAiProject.name}
                      </h3>
                    </div>

                    <div className="module-actions">
                      <button
                        className="secondary"
                        onClick={() =>
                          setAiStudioScreen(
                            'projects'
                          )
                        }
                      >
                        Back
                      </button>
                      <button
                        className="primary"
                        onClick={
                          trainAiProject
                        }
                      >
                        Train Model
                      </button>
                    </div>
                  </div>

                  <div className="ai-workspace-grid">
                    <div className="ai-class-column">
                      <div className="module-stat-grid">
                        <div className="module-stat-card">
                          <span>Classes</span>
                          <strong>
                            {
                              activeAiProjectTotals.classes
                            }
                          </strong>
                        </div>
                        <div className="module-stat-card">
                          <span>Samples</span>
                          <strong>
                            {
                              activeAiProjectTotals.samples
                            }
                          </strong>
                        </div>
                        <div className="module-stat-card">
                          <span>Status</span>
                          <strong>
                            {activeAiProject.trained
                              ? 'Trained'
                              : 'Draft'}
                          </strong>
                        </div>
                      </div>

                      {activeAiProject.classes.map(
                        item => (
                          <div
                            key={item.id}
                            className="ai-class-card"
                          >
                            <div
                              className="ai-class-header"
                              style={{
                                background:
                                  item.color
                              }}
                            >
                              <input
                                value={item.name}
                                onChange={event =>
                                  renameAiClass(
                                    item.id,
                                    event.target.value
                                  )
                                }
                              />
                            </div>

                            <div className="ai-class-body">
                              <div className="module-inline-actions">
                                <button
                                  className="secondary"
                                  onClick={() =>
                                    removeAiClass(
                                      item.id
                                    )
                                  }
                                  disabled={
                                    activeAiProject.classes.length <=
                                    2
                                  }
                                >
                                  Remove Class
                                </button>
                              </div>
                              <div className="ai-sample-actions">
                                <label className="ai-upload-button secondary">
                                  Upload
                                  <input
                                    type="file"
                                    accept="image/*"
                                    multiple
                                    onChange={event =>
                                      handleAiSampleUpload(
                                        event,
                                        item.id
                                      )
                                    }
                                  />
                                </label>
                                <button
                                  className="secondary"
                                  onClick={() =>
                                    openAiWebcam(
                                      item.id
                                    )
                                  }
                                >
                                  Webcam
                                </button>
                              </div>
                              <p>
                                {item.samples} image samples
                              </p>
                              {item.lastCaptureDataUrl ? (
                                <img
                                  className="ai-capture-preview"
                                  src={
                                    item.lastCaptureDataUrl
                                  }
                                  alt={`${item.name} latest sample`}
                                />
                              ) : null}
                            </div>
                          </div>
                        )
                      )}

                      <button
                        className="ai-add-class"
                        onClick={addAiClass}
                      >
                        Add Class
                      </button>
                    </div>

                    <div className="ai-train-column">
                      <div className="guidance-block">
                        <div className="guidance-title">
                          Training
                        </div>
                        <p>
                          {aiStudioNotice ||
                            'Upload real files into each class before training the model.'}
                        </p>
                        <p>
                          Project type:{' '}
                          {AI_PROJECT_TYPES.find(
                            item =>
                              item.id ===
                              activeAiProject.type
                          )?.name}
                        </p>
                        <p>
                          Status:{' '}
                          <strong>
                            {activeAiProject.trained
                              ? 'Model trained'
                              : 'Waiting for samples'}
                          </strong>
                        </p>
                        <button
                          className="primary"
                          onClick={
                            trainAiProject
                          }
                        >
                          Train Model
                        </button>
                      </div>

                      <div className="guidance-block">
                        <div className="guidance-title">
                          Text AI lab
                        </div>
                        <label>
                          Prompt
                          <textarea
                            className="module-textarea"
                            value={aiPrompt}
                            onChange={event =>
                              setAiPrompt(
                                event.target.value
                              )
                            }
                          />
                        </label>
                        <div className="module-actions">
                          <button
                            className="secondary"
                            onClick={() =>
                              void runAiTextStudio()
                            }
                            disabled={aiBusy}
                          >
                            Run Text AI
                          </button>
                        </div>
                        <div className="module-output">
                          {aiResponse ||
                            'Ask the local AI gateway to summarize, reason, or help with a coding lesson.'}
                        </div>
                      </div>

                      <div className="guidance-block">
                        <div className="guidance-title">
                          Testing
                        </div>
                        <label>
                          Test input
                          <input
                            value={
                              aiTestingInput
                            }
                            onChange={event =>
                              setAiTestingInput(
                                event.target.value
                              )
                            }
                            placeholder="Describe or name a test sample"
                          />
                        </label>
                        <div className="module-actions">
                          <button
                            className="secondary"
                            onClick={
                              testAiProject
                            }
                          >
                            Test Model
                          </button>
                        </div>
                        <div className="module-output">
                          {aiTestingResult ||
                            'Train the model on the left, then test it here.'}
                        </div>
                      </div>

                      <div className="guidance-block">
                        <div className="guidance-title">
                          Vision Gateway
                        </div>
                        <label>
                          Prompt
                          <textarea
                            className="module-textarea"
                            value={
                              aiVisionPrompt
                            }
                            onChange={event =>
                              setAiVisionPrompt(
                                event.target.value
                              )
                            }
                          />
                        </label>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={event =>
                            void runAiVisionStudio(
                              event
                            )
                          }
                        />
                        <div className="module-output">
                          {aiVisionResponse ||
                            'Upload one image to compare your classroom ML project with the gateway vision response.'}
                        </div>
                        {aiImageName ? (
                          <p>
                            Latest file:{' '}
                            <strong>
                              {aiImageName}
                            </strong>
                          </p>
                        ) : null}
                      </div>

                      <div className="guidance-block">
                        <div className="guidance-title">
                          Gateway snapshot
                        </div>
                        <p>
                          Last text prompt:{' '}
                          {gatewayStatus?.snapshot
                            ?.lastTextPrompt ||
                            'none'}
                        </p>
                        <p>
                          Last vision summary:{' '}
                          {gatewayStatus?.snapshot
                            ?.lastVisionSummary ||
                            'none'}
                        </p>
                        <p>
                          Last image bytes:{' '}
                          {gatewayStatus?.snapshot
                            ?.lastImageBytes ??
                            0}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}

              {aiWebcamOpen ? (
                <div className="ai-webcam-modal">
                  <div className="ai-webcam-card">
                    <div className="ai-create-header">
                      <h3>
                        Capture Webcam Sample
                      </h3>
                      <button
                        className="secondary"
                        onClick={closeAiWebcam}
                      >
                        Close
                      </button>
                    </div>

                    <p>
                      This uses the browser camera picker, so laptop cameras and USB webcams can both be selected here.
                    </p>

                    {aiWebcamError ? (
                      <div className="module-output">
                        {aiWebcamError}
                      </div>
                    ) : null}

                    <video
                      ref={aiWebcamVideoRef}
                      className="ai-webcam-video"
                      playsInline
                      muted
                    />
                    <canvas
                      ref={aiWebcamCanvasRef}
                      className="ai-webcam-canvas"
                    />

                    <div className="module-actions">
                      <button
                        className="primary"
                        onClick={captureAiWebcamSample}
                        disabled={!!aiWebcamError}
                      >
                        Capture Sample
                      </button>
                      <button
                        className="secondary"
                        onClick={closeAiWebcam}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </section>
          ) : currentView === 'python-studio' ? (
            <section className="module-focus-card">
              <div className="module-focus-header">
                <span className="module-eyebrow">
                  Live module
                </span>
                <h2>Python Studio</h2>
              </div>

              <p className="module-focus-summary">
                A typed coding space for classroom Python, robotics templates, and guided explanation.
              </p>

              <div className="module-columns">
                <div className="guidance-block">
                  <div className="guidance-title">
                    Lesson templates
                  </div>
                  <div className="module-stat-grid">
                    <div className="module-stat-card">
                      <span>Helpers</span>
                      <strong>
                        {
                          pythonStudioLessonMetrics.helperFunctions
                        }
                      </strong>
                    </div>
                    <div className="module-stat-card">
                      <span>Print calls</span>
                      <strong>
                        {
                          pythonStudioLessonMetrics.printCalls
                        }
                      </strong>
                    </div>
                    <div className="module-stat-card">
                      <span>Runtime</span>
                      <strong>
                        {pythonStudioLessonMetrics.hasLoop
                          ? 'Loop ready'
                          : 'Script mode'}
                      </strong>
                    </div>
                  </div>
                  <label>
                    Choose template
                    <select
                      value={
                        pythonStudioTemplateId
                      }
                      onChange={event =>
                        loadPythonStudioTemplate(
                          event.target.value
                        )
                      }
                    >
                      {PYTHON_STUDIO_TEMPLATES.map(
                        template => (
                          <option
                            key={template.id}
                            value={template.id}
                          >
                            {template.name}
                          </option>
                        )
                      )}
                    </select>
                  </label>
                  <div className="module-actions">
                    <button
                      className="secondary"
                      onClick={
                        runPythonStudioPreview
                      }
                    >
                      Run Preview
                    </button>
                    <button
                      className="secondary"
                      onClick={
                        explainPythonStudioCode
                      }
                    >
                      Explain Code
                    </button>
                    <button
                      className="secondary"
                      onClick={() =>
                        updatePythonCode(
                          pythonStudioCode,
                          { source: 'user', force: true }
                        )
                      }
                    >
                      Send to Blocks Python Tab
                    </button>
                    <button
                      className="secondary"
                      onClick={() =>
                        void copyPythonStudioCode()
                      }
                    >
                      Copy Code
                    </button>
                  </div>
                  <p>{pythonStudioNotes}</p>
                  <div className="module-checklist">
                    {pythonStudioChecklist.map(
                      item => (
                        <div
                          key={item.label}
                          className={`check-item ${
                            item.done
                              ? 'done'
                              : ''
                          }`}
                        >
                          <span>
                            {item.done
                              ? 'OK'
                              : 'TODO'}
                          </span>
                          <strong>
                            {item.label}
                          </strong>
                        </div>
                      )
                    )}
                  </div>
                  <div className="module-checklist">
                    <div
                      className={`check-item ${
                        pythonStudioLessonMetrics.hasWifi
                          ? 'done'
                          : ''
                      }`}
                    >
                      <span>
                        {pythonStudioLessonMetrics.hasWifi
                          ? 'OK'
                          : 'TODO'}
                      </span>
                      <strong>
                        WiFi helper present
                      </strong>
                    </div>
                    <div
                      className={`check-item ${
                        pythonStudioLessonMetrics.hasAi
                          ? 'done'
                          : ''
                      }`}
                    >
                      <span>
                        {pythonStudioLessonMetrics.hasAi
                          ? 'OK'
                          : 'TODO'}
                      </span>
                      <strong>
                        AI helper present
                      </strong>
                    </div>
                  </div>
                  <div className="module-output">
                    {pythonStudioOutput}
                  </div>
                </div>

                <div className="guidance-block">
                  <div className="guidance-title">
                    Py Editor
                  </div>
                  <Editor
                    height="360px"
                    defaultLanguage="python"
                    value={pythonStudioCode}
                    onChange={value =>
                      setPythonStudioCode(
                        value ?? ''
                      )
                    }
                    theme="vs-dark"
                    options={{
                      minimap: {
                        enabled: false
                      },
                      fontSize: 15,
                      automaticLayout:
                        true,
                      scrollBeyondLastLine:
                        false,
                      wordWrap: 'on'
                    }}
                  />
                  <div className="module-actions">
                    <button
                      className="secondary"
                      onClick={() =>
                        loadPythonStudioTemplate(
                          pythonStudioTemplateId
                        )
                      }
                    >
                      Reset Template
                    </button>
                    <button
                      className="secondary"
                      onClick={() =>
                        updateMicroPythonCode(
                          pythonStudioCode,
                          { source: 'user', force: true }
                        )
                      }
                    >
                      Send to MicroPython Tab
                    </button>
                  </div>
                </div>
              </div>
            </section>
          ) : currentView === 'iot' ? (
            <section className="module-focus-card">
              <div className="module-focus-header">
                <span className="module-eyebrow">
                  Live module
                </span>
                <h2>IoT Dashboard</h2>
              </div>

              <p className="module-focus-summary">
                Watch gateway activity, recent sensor payloads, and board readiness from one screen.
              </p>

              <div className="module-columns">
                <div className="guidance-block">
                  <div className="guidance-title">
                    Gateway monitor
                  </div>
                  <p>
                    Status:{' '}
                    <strong>
                      {gatewayStatus?.status ??
                        'Unavailable'}
                    </strong>
                  </p>
                  <p>
                    Last AI prompt:{' '}
                    {gatewayStatus?.snapshot
                      ?.lastTextPrompt ??
                      'none'}
                  </p>
                  <p>
                    Last vision summary:{' '}
                    {gatewayStatus?.snapshot
                      ?.lastVisionSummary ??
                      'none'}
                  </p>
                  <button
                    className="secondary"
                    onClick={() =>
                      void refreshGatewayStatus()
                    }
                  >
                    Refresh Dashboard
                  </button>
                </div>

                <div className="guidance-block">
                  <div className="guidance-title">
                    Board snapshot
                  </div>
                  <p>
                    Selected board:{' '}
                    <strong>
                      {selectedBoard?.name ??
                        'Custom board'}
                    </strong>
                  </p>
                  <p>
                    FQBN: {fqbn}
                  </p>
                  <p>
                    Port:{' '}
                    {port || 'not selected'}
                  </p>
                  <p>
                    Serial monitor:{' '}
                    {serialConnected
                      ? 'Open'
                      : 'Closed'}
                  </p>
                  <div className="module-checklist">
                    {iotDeviceCards.map(
                      device => (
                        <div
                          key={device.name}
                          className="check-item done"
                        >
                          <span>LIVE</span>
                          <strong>
                            {device.name}
                          </strong>
                        </div>
                      )
                    )}
                  </div>
                </div>
              </div>

              <div className="module-stat-grid">
                <div className="module-stat-card">
                  <span>Payload count</span>
                  <strong>
                    {recentPayloads.length}
                  </strong>
                </div>
                <div className="module-stat-card">
                  <span>Numeric metrics</span>
                  <strong>
                    {
                      iotNumericSummary.length
                    }
                  </strong>
                </div>
                <div className="module-stat-card">
                  <span>Gateway link</span>
                  <strong>
                    {gatewayStatus?.status ??
                      'Offline'}
                  </strong>
                </div>
              </div>

              {iotNumericSummary.length ? (
                <div className="module-stat-grid">
                  {iotNumericSummary.map(
                    metric => (
                      <div
                        key={metric.name}
                        className="module-stat-card"
                      >
                        <span>
                          {metric.name}
                        </span>
                        <strong>
                          {metric.latest}
                        </strong>
                        <small>
                          Avg{' '}
                          {metric.average.toFixed(
                            1
                          )}
                        </small>
                      </div>
                    )
                  )}
                </div>
              ) : null}

              <div className="guidance-block">
                <div className="guidance-title">
                  Active devices
                </div>
                {iotDeviceCards.length ? (
                  <div className="module-stat-grid">
                    {iotDeviceCards.map(
                      device => (
                        <div
                          key={device.name}
                          className="module-stat-card"
                        >
                          <span>
                            {device.name}
                          </span>
                          <strong>
                            {device.fields.length}{' '}
                            fields
                          </strong>
                          <small>
                            Last seen{' '}
                            {new Date(
                              device.lastSeen
                            ).toLocaleTimeString()}
                          </small>
                        </div>
                      )
                    )}
                  </div>
                ) : (
                  <p>
                    No device cards yet. Send payloads from blocks, AI gateway, or student boards.
                  </p>
                )}
                <div className="module-inline-actions">
                  <span className="module-tag">
                    Text: {localGatewayEndpoints.text}
                  </span>
                  <span className="module-tag">
                    Vision: {localGatewayEndpoints.vision}
                  </span>
                  <span className="module-tag">
                    IoT: {localGatewayEndpoints.iot}
                  </span>
                </div>
              </div>

              <div className="guidance-block">
                <div className="guidance-title">
                  Recent IoT payloads
                </div>
                {gatewayStatus?.snapshot
                  ?.recentIotPayloads
                  ?.length ? (
                  <div className="payload-list">
                    {gatewayStatus.snapshot.recentIotPayloads.map(
                      payload => (
                        <div
                          key={
                            payload.receivedAt
                          }
                          className="payload-item"
                        >
                          <strong>
                            {new Date(
                              payload.receivedAt
                            ).toLocaleString()}
                          </strong>
                          <pre>
                            {JSON.stringify(
                              payload.payload,
                              null,
                              2
                            )}
                          </pre>
                        </div>
                      )
                    )}
                  </div>
                ) : (
                  <p>
                    No IoT payloads yet. Send values from Blocks Studio to populate this dashboard.
                  </p>
                )}
              </div>
            </section>
          ) : currentView === 'circuits' ? (
            <section className="circuit-designer-shell">
              <div className="circuit-designer-topbar">
                <div className="circuit-designer-brand">
                  <span className="module-eyebrow">
                    Circuit lab
                  </span>
                  <h2>Circuit Designer</h2>
                  <p>
                    Real parts, snap layout, visible wiring, and live build checks.
                  </p>
                </div>
                <div className="circuit-designer-toolbar">
                  <div className="circuit-mode-switch">
                    <button className="active">
                      Design
                    </button>
                    <button
                      onClick={() =>
                        setCircuitNotes(
                          `Simulation review: ${circuitValidation.warnings.length ? `${circuitValidation.warnings.length} warning(s) to fix before a classroom demo.` : 'wiring plan looks clean enough to try on hardware.'}`
                        )
                      }
                    >
                      Simulate
                    </button>
                    <button
                      onClick={() =>
                        setCircuitNotes(
                          `Upload prep: ${circuitSimulationSummary.outputDetected ? 'code already contains output logic.' : 'add output logic in Blocks or Code before upload.'}`
                        )
                      }
                    >
                      Upload
                    </button>
                  </div>
                  <div className="module-inline-actions">
                    <button
                      className="secondary"
                      onClick={autoLayoutCircuit}
                    >
                      Auto Layout
                    </button>
                    <button
                      className="secondary"
                      onClick={() => {
                        setCircuitWires([]);
                        setSelectedCircuitNode(null);
                        setCircuitNotes(
                          'All circuit wires were cleared.'
                        );
                      }}
                    >
                      Clear Wires
                    </button>
                  </div>
                </div>
              </div>

              <div className="circuit-designer-layout">
                <aside className="circuit-sidebar circuit-sidebar-left">
                  <div className="circuit-sidebar-panel">
                    <div className="circuit-panel-header">
                      <strong>Board</strong>
                    </div>
                    <select
                      value={circuitBoard}
                      onChange={event =>
                        setCircuitBoard(
                          event.target.value
                        )
                      }
                    >
                      <option>
                        Arduino Uno
                      </option>
                      <option>
                        ESP32 Dev Module
                      </option>
                      <option>
                        ESP32-CAM AI Thinker
                      </option>
                    </select>
                    <p className="circuit-panel-copy">
                      {circuitNotes}
                    </p>
                  </div>

                  <div className="circuit-sidebar-panel">
                    <div className="circuit-panel-header">
                      <strong>Parts</strong>
                      <span>
                        {filteredCircuitParts.length}
                      </span>
                    </div>
                    <input
                      value={circuitPartSearch}
                      onChange={event =>
                        setCircuitPartSearch(
                          event.target.value
                        )
                      }
                      placeholder="Search components"
                    />
                    <div className="circuit-category-chips">
                      {circuitPartCategories.map(
                        category => (
                          <button
                            key={category}
                            className={
                              circuitPartCategory ===
                              category
                                ? 'active'
                                : ''
                            }
                            onClick={() =>
                              setCircuitPartCategory(
                                category
                              )
                            }
                          >
                            {category}
                          </button>
                        )
                      )}
                    </div>
                    <div className="circuit-parts-list">
                      {filteredCircuitParts.map(
                        part => (
                          <button
                            key={part.name}
                            className="circuit-part-card"
                            onClick={() =>
                              addCircuitComponent(
                                part.name,
                                part.pinHint,
                                part.note
                              )
                            }
                          >
                            <span>
                              {part.name}
                            </span>
                            <small>
                              {part.pinHint}
                            </small>
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </aside>

                <div className="circuit-stage-shell">
                  <div className="circuit-stage-toolbar">
                    <div className="circuit-stage-metrics">
                      <div className="circuit-metric-chip">
                        <span>Board</span>
                        <strong>{circuitBoard}</strong>
                      </div>
                      <div className="circuit-metric-chip">
                        <span>Parts</span>
                        <strong>
                          {circuitComponents.length}
                        </strong>
                      </div>
                      <div className="circuit-metric-chip">
                        <span>Wires</span>
                        <strong>
                          {circuitWires.length}
                        </strong>
                      </div>
                      <div className="circuit-metric-chip">
                        <span>Status</span>
                        <strong>
                          {circuitValidation.warnings.length
                            ? 'Review'
                            : 'Ready'}
                        </strong>
                      </div>
                    </div>
                    <div className="circuit-stage-hint">
                      Click a board pin, then a component pin to draw a wire.
                    </div>
                  </div>

                  <div
                    ref={circuitCanvasRef}
                    className="circuit-canvas"
                    style={
                      {
                        '--circuit-width': `${CIRCUIT_CANVAS_WIDTH}px`,
                        '--circuit-height': `${CIRCUIT_CANVAS_HEIGHT}px`
                      } as CSSProperties
                    }
                  >
                  <svg
                    className="circuit-wire-layer"
                    viewBox={`0 0 ${CIRCUIT_CANVAS_WIDTH} ${CIRCUIT_CANVAS_HEIGHT}`}
                    preserveAspectRatio="none"
                  >
                    {circuitWireGeometry.map(
                      wire => (
                        <line
                          key={wire.id}
                          x1={wire.from.x}
                          y1={wire.from.y}
                          x2={wire.to.x}
                          y2={wire.to.y}
                          className="circuit-wire"
                        />
                      )
                    )}
                  </svg>
                  <div className="circuit-breadboard">
                    <div className="circuit-breadboard-rail positive">
                      {Array.from(
                        { length: 12 },
                        (_, index) => (
                          <span
                            key={`plus-${index}`}
                          />
                        )
                      )}
                    </div>
                    <div className="circuit-breadboard-grid">
                      {Array.from(
                        { length: 10 },
                        (_, row) => (
                          <div
                            key={`row-${row}`}
                            className="circuit-breadboard-row"
                          >
                            {Array.from(
                              {
                                length: 10
                              },
                              (
                                _,
                                col
                              ) => (
                                <span
                                  key={`hole-${row}-${col}`}
                                />
                              )
                            )}
                          </div>
                        )
                      )}
                    </div>
                    <div className="circuit-breadboard-rail negative">
                      {Array.from(
                        { length: 12 },
                        (_, index) => (
                          <span
                            key={`minus-${index}`}
                          />
                        )
                      )}
                    </div>
                  </div>
                  <div
                    className="circuit-board-ghost"
                    style={
                      {
                        '--board-accent':
                          circuitBoardVisual.accent
                      } as CSSProperties
                    }
                  >
                    <div className="circuit-board-shell">
                      <div className="circuit-board-header">
                        <strong>
                          {circuitBoard}
                        </strong>
                        <span>
                          {
                            circuitBoardVisual.short
                          }
                        </span>
                      </div>
                      <div className="circuit-board-body">
                        <div className="circuit-pin-column">
                          {circuitBoardVisual.topPins.map(
                            (
                              pin,
                              index
                            ) => (
                              <div
                                key={pin}
                                className="circuit-board-pin"
                              >
                                {pin}
                                <button
                                  type="button"
                                  className={`circuit-pin-target ${
                                    selectedCircuitNode ===
                                    getCircuitNodeKey({
                                      kind: 'board',
                                      pin,
                                      index,
                                      side: 'top'
                                    })
                                      ? 'selected'
                                      : ''
                                  }`}
                                  onClick={() =>
                                    toggleCircuitNode(
                                      {
                                        kind: 'board',
                                        pin,
                                        index,
                                        side: 'top'
                                      }
                                    )
                                  }
                                  aria-label={`Connect ${pin}`}
                                />
                              </div>
                            )
                          )}
                        </div>
                        <div className="circuit-board-core">
                          <div className="circuit-board-chip" />
                          <div className="circuit-board-usb" />
                          <div className="circuit-board-label">
                            Place components and wire them to matching headers.
                          </div>
                        </div>
                        <div className="circuit-pin-column">
                          {circuitBoardVisual.bottomPins.map(
                            (
                              pin,
                              index
                            ) => (
                              <div
                                key={pin}
                                className="circuit-board-pin"
                              >
                                {pin}
                                <button
                                  type="button"
                                  className={`circuit-pin-target ${
                                    selectedCircuitNode ===
                                    getCircuitNodeKey({
                                      kind: 'board',
                                      pin,
                                      index,
                                      side: 'bottom'
                                    })
                                      ? 'selected'
                                      : ''
                                  }`}
                                  onClick={() =>
                                    toggleCircuitNode(
                                      {
                                        kind: 'board',
                                        pin,
                                        index,
                                        side: 'bottom'
                                      }
                                    )
                                  }
                                  aria-label={`Connect ${pin}`}
                                />
                              </div>
                            )
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                  {circuitComponents.map(
                    component => (
                      <div
                        key={component.id}
                        className={`circuit-part circuit-part-${getCircuitPartFlavor(
                          component.name
                        )} ${
                          activeCircuitDrag?.id ===
                          component.id
                            ? 'dragging'
                            : ''
                        }`}
                        style={{
                          left: component.x,
                          top: component.y
                        }}
                        onPointerDown={event =>
                          startCircuitDrag(
                            event,
                            component
                          )
                        }
                      >
                        {renderCircuitComponentArtwork(
                          component
                        )}
                        <div className="circuit-part-name">
                          {component.name}
                        </div>
                        <div className="circuit-part-pin">
                          {component.pinHint}
                        </div>
                        <div className="circuit-pin-row">
                          {parseCircuitPins(
                            component.pinHint
                          ).map(
                            (
                              pin,
                              index
                            ) => (
                              <button
                                key={`${component.id}-${pin}-${index}`}
                                type="button"
                                className={`circuit-part-pin-target ${
                                  selectedCircuitNode ===
                                  getCircuitNodeKey({
                                    kind: 'component',
                                    componentId:
                                      component.id,
                                    pin,
                                    index
                                  })
                                    ? 'selected'
                                    : ''
                                }`}
                                onClick={() =>
                                  toggleCircuitNode(
                                    {
                                      kind: 'component',
                                      componentId:
                                        component.id,
                                      pin,
                                      index
                                    }
                                  )
                                }
                              >
                                {pin}
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    )
                  )}
                  </div>
                </div>

                <aside className="circuit-sidebar circuit-sidebar-right">
                  <div className="circuit-sidebar-panel">
                    <div className="circuit-panel-header">
                      <strong>Build checks</strong>
                      <span>
                        {circuitValidation.warnings.length}
                      </span>
                    </div>
                    <div className="module-checklist">
                      {circuitReadyChecklist.map(
                        item => (
                          <div
                            key={item.label}
                            className={`check-item ${
                              item.done
                                ? 'done'
                                : ''
                            }`}
                          >
                            <span>
                              {item.done
                                ? 'OK'
                                : 'WAIT'}
                            </span>
                            <strong>
                              {item.label}
                            </strong>
                          </div>
                        )
                      )}
                      <div
                        className={`check-item ${
                          circuitValidation.hasPowerWire
                            ? 'done'
                            : ''
                        }`}
                      >
                        <span>
                          {circuitValidation.hasPowerWire
                            ? 'OK'
                            : 'WAIT'}
                        </span>
                        <strong>
                          Power wired
                        </strong>
                      </div>
                      <div
                        className={`check-item ${
                          circuitValidation.hasGroundWire
                            ? 'done'
                            : ''
                        }`}
                      >
                        <span>
                          {circuitValidation.hasGroundWire
                            ? 'OK'
                            : 'WAIT'}
                        </span>
                        <strong>
                          Ground wired
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="circuit-sidebar-panel">
                    <div className="circuit-panel-header">
                      <strong>Warnings</strong>
                    </div>
                    {circuitValidation.warnings.length ? (
                      <div className="module-checklist">
                        {circuitValidation.warnings.map(
                          warning => (
                            <div
                              key={warning}
                              className="check-item"
                            >
                              <span>WARN</span>
                              <strong>
                                {warning}
                              </strong>
                            </div>
                          )
                        )}
                      </div>
                    ) : (
                      <p className="circuit-panel-copy">
                        No blocking wiring warnings right now.
                      </p>
                    )}
                  </div>

                  <div className="circuit-sidebar-panel">
                    <div className="circuit-panel-header">
                      <strong>Selected part</strong>
                    </div>
                    {selectedCircuitComponent ? (
                      <div className="payload-item">
                        <strong>
                          {selectedCircuitComponent.name}
                        </strong>
                        <p>
                          Pin hint:{' '}
                          {selectedCircuitComponent.pinHint}
                        </p>
                        <p>
                          {selectedCircuitComponent.note}
                        </p>
                        <button
                          className="secondary"
                          onClick={() =>
                            removeCircuitComponent(
                              selectedCircuitComponent.id
                            )
                          }
                        >
                          Remove part
                        </button>
                      </div>
                    ) : (
                      <p className="circuit-panel-copy">
                        Select a part on the canvas to inspect or remove it.
                      </p>
                    )}
                  </div>
                </aside>
              </div>
            </section>
          ) : (
            <section className="module-focus-card">
              <div className="module-focus-header">
                <span className="module-eyebrow">
                  Live module
                </span>
                <h2>Teacher Hub</h2>
              </div>

              <p className="module-focus-summary">
                Organize lesson packs, projects, and classroom delivery around the studios already in the platform.
              </p>

              <div className="module-columns">
                <div className="guidance-block">
                  <div className="guidance-title">
                    Lesson pack builder
                  </div>
                  <label>
                    Lesson title
                    <input
                      value={
                        teacherLessonTitle
                      }
                      onChange={event =>
                        setTeacherLessonTitle(
                          event.target.value
                        )
                      }
                    />
                  </label>
                  <div className="module-columns compact-columns">
                    <label>
                      Board
                      <select
                        value={
                          teacherLessonBoard
                        }
                        onChange={event =>
                          setTeacherLessonBoard(
                            event.target.value
                          )
                        }
                      >
                        <option>
                          Arduino Uno
                        </option>
                        <option>
                          ESP32 Dev Module
                        </option>
                        <option>
                          ESP32-CAM AI Thinker
                        </option>
                      </select>
                    </label>
                    <label>
                      Level
                      <select
                        value={
                          teacherLessonLevel
                        }
                        onChange={event =>
                          setTeacherLessonLevel(
                            event.target.value
                          )
                        }
                      >
                        <option>
                          Beginner
                        </option>
                        <option>
                          Intermediate
                        </option>
                        <option>
                          Advanced
                        </option>
                      </select>
                    </label>
                  </div>
                  <label>
                    Module
                    <select
                      value={
                        teacherLessonModule
                      }
                      onChange={event =>
                        setTeacherLessonModule(
                          event.target.value
                        )
                      }
                    >
                      <option>
                        Blocks Studio
                      </option>
                      <option>
                        AI Studio
                      </option>
                      <option>
                        Python Studio
                      </option>
                      <option>
                        IoT Dashboard
                      </option>
                      <option>
                        Circuit Lab
                      </option>
                    </select>
                  </label>
                  <label>
                    Student instructions
                    <textarea
                      className="module-textarea"
                      value={
                        teacherLessonInstructions
                      }
                      onChange={event =>
                        setTeacherLessonInstructions(
                          event.target.value
                        )
                      }
                    />
                  </label>
                  <label>
                    Expected output
                    <textarea
                      className="module-textarea"
                      value={
                        teacherLessonExpected
                      }
                      onChange={event =>
                        setTeacherLessonExpected(
                          event.target.value
                        )
                      }
                    />
                  </label>
                  <button
                    className="primary"
                    onClick={
                      createTeacherLesson
                    }
                  >
                    Save Lesson Pack
                  </button>
                </div>

                <div className="guidance-block">
                  <div className="guidance-title">
                    Classroom workflow
                  </div>
                  <div className="module-stat-grid">
                    <div className="module-stat-card">
                      <span>Lessons</span>
                      <strong>
                        {
                          teacherLessons.length
                        }
                      </strong>
                    </div>
                    <div className="module-stat-card">
                      <span>Avg progress</span>
                      <strong>
                        {
                          teacherClassSummary.averageProgress
                        }
                        %
                      </strong>
                    </div>
                    <div className="module-stat-card">
                      <span>Boards ready</span>
                      <strong>
                        {
                          teacherClassSummary.readyBoards
                        }
                        /
                        {
                          teacherStudents.length
                        }
                      </strong>
                    </div>
                  </div>
                  <div className="payload-list">
                    {teacherStudents.map(
                      student => (
                        <div
                          key={student.id}
                          className="payload-item"
                        >
                          <strong>
                            {student.name}
                          </strong>
                          <p>
                            Status:{' '}
                            {
                              student.status
                            }
                          </p>
                          <p>
                            Progress:{' '}
                            {
                              student.progress
                            }
                            %
                          </p>
                          <p>
                            Device:{' '}
                            {student.boardReady
                              ? 'Ready'
                              : 'Needs setup'}
                          </p>
                          <p>
                            Last project:{' '}
                            {
                              student.lastProject
                            }
                          </p>
                        </div>
                      )
                    )}
                  </div>
                </div>
              </div>

              <div className="guidance-block">
                <div className="guidance-title">
                  Recommended assignments
                </div>
                <div className="payload-list">
                  {teacherAssignmentQueue.map(
                    item => (
                      <div
                        key={item.student}
                        className="payload-item"
                      >
                        <strong>
                          {item.student}
                        </strong>
                        <p>
                          Status: {item.status}
                        </p>
                        <p>
                          Board:{' '}
                          {item.boardReady
                            ? 'Ready'
                            : 'Needs setup'}
                        </p>
                        <p>
                          Suggested lesson:{' '}
                          {
                            item.recommendedLesson
                          }
                        </p>
                      </div>
                    )
                  )}
                </div>
              </div>

              <div className="guidance-block">
                <div className="guidance-title">
                  Saved lesson packs
                </div>
                <div className="payload-list">
                  {teacherLessons.map(
                    lesson => (
                      <div
                        key={lesson.id}
                        className="payload-item"
                      >
                        <strong>
                          {lesson.title}
                        </strong>
                        <p>
                          {lesson.board} |{' '}
                          {lesson.level} |{' '}
                          {lesson.module}
                        </p>
                        <p>
                          Instructions:{' '}
                          {
                            lesson.instructions
                          }
                        </p>
                        <p>
                          Expected:{' '}
                          {
                            lesson.expectedOutput
                          }
                        </p>
                        <div className="module-inline-actions">
                          <span className="module-tag">
                            {lesson.status}
                          </span>
                          <button
                            className="secondary"
                            onClick={() =>
                              toggleTeacherLessonStatus(
                                lesson.id
                              )
                            }
                          >
                            Advance Status
                          </button>
                        </div>
                      </div>
                    )
                  )}
                </div>
              </div>
            </section>
          )}
        </main>
      ) : (
        <main className="app-shell" style={{ ['--dock-height' as string]: `${dockHeight}px` } as CSSProperties}>
      <header className="topbar">
        <div className="brand-area">
          <div className="brand-lockup">
            <div className="brand-mark">
              <img
                className="brand-logo"
                src={SUPERTEACHER_LOGO}
                alt="SuperTeacher"
              />
            </div>

            <div className="brand-copy">
              <div className="eyebrow">
                Arduino + ESP32
                learning IDE
              </div>

              <h1>
                SuperBlocks Studio
              </h1>

              <p className="brand-subtitle">
                SuperTeacher robotics workspace for blocks, Python, MicroPython, and Arduino.
              </p>
            </div>
          </div>

        </div>

        <div
          ref={projectNameTitleRef}
          className={`top-project-title ${projectNameEditing ? 'is-editing' : ''}`}
          title={projectNameEditing ? undefined : projectName}
          onClick={() => {
            if (!projectNameEditing) {
              scheduleProjectNameEdit();
            }
          }}
        >
          {projectNameEditing ? (
            <input
              ref={projectNameInputRef}
              className="project-name-inline-input"
              value={projectNameDraft}
              maxLength={80}
              aria-label="Project name"
              onClick={event => event.stopPropagation()}
              onChange={event => setProjectNameDraft(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitProjectName();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  cancelProjectNameEdit();
                }
              }}
              spellCheck={false}
            />
          ) : (
            <>
              <strong>{projectName}</strong>
              <button
                type="button"
                className="project-name-rename-button"
                aria-label="Rename (F2)"
                title="Rename (F2)"
                onClick={event => {
                  event.stopPropagation();
                  beginProjectNameEdit();
                }}
              >
                <span aria-hidden="true">✎</span>
              </button>
            </>
          )}
          <span className={`project-save-indicator ${dirty ? 'dirty' : ''}`} aria-label={dirty ? 'Unsaved changes' : 'Saved'} />
        </div>

        <nav className="top-mode-switcher" aria-label="Editor mode">
          {([
            ['blocks', 'Blocks'],
            ['code', 'C++'],
            ['python', 'Python'],
            ['micropython', 'MicroPython']
          ] as const).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={`top-mode-button ${activeTab === mode ? 'active' : ''} ${mode === 'python' || mode === 'micropython' ? 'learning-advanced-tab' : ''}`}
              aria-pressed={activeTab === mode}
              onClick={() => void selectEditorTab(mode)}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="top-actions">
          <nav className="editor-menus" aria-label="Editor menus">
            <HoverMenu label="File" open={openEditorMenu === 'File'} onOpen={() => setOpenEditorMenu('File')} onClose={() => setOpenEditorMenu(null)}>
              <button role="menuitem" onClick={createNewProject} disabled={busy}>New project</button>
              <button role="menuitem" onClick={requestOpenProject} disabled={busy}>Open project</button>
              <button role="menuitem" onClick={saveProject} disabled={busy}>Save project <kbd>Ctrl+S</kbd></button>
              <button role="menuitem" onClick={() => void saveProjectAs()} disabled={busy}>Save as…</button>
              <button role="menuitem" onClick={saveProjectTemplate} disabled={busy}>Save template</button>
              <button role="menuitem" onClick={downloadArduinoCode} disabled={busy}>Download .ino</button>
              <button role="menuitem" onClick={restoreLatestBackup} disabled={!autosaveAvailable}>Restore backup</button>
              {!desktopOnly ? <button role="menuitem" onClick={() => setCurrentView('home')}>Back to Home</button> : null}
            </HoverMenu>
            <HoverMenu label="Edit" open={openEditorMenu === 'Edit'} onOpen={() => setOpenEditorMenu('Edit')} onClose={() => setOpenEditorMenu(null)}>
              <button role="menuitem" onClick={undoWorkspace}>Undo <kbd>Ctrl+Z</kbd></button><button role="menuitem" onClick={redoWorkspace}>Redo <kbd>Ctrl+Y</kbd></button>
              <button role="menuitem" onClick={duplicateSelectedBlock}>Duplicate block</button><button role="menuitem" onClick={deleteSelectedBlock}>Delete block</button>
              <button role="menuitem" onClick={() => void copyActiveCode()}>Copy code</button>
            </HoverMenu>
            <HoverMenu label="View" open={openEditorMenu === 'View'} onOpen={() => setOpenEditorMenu('View')} onClose={() => setOpenEditorMenu(null)}>
              <button role="menuitem" onClick={() => setInspectorOpen(value => !value)}>Toggle inspector</button>
              <button role="menuitem" onClick={() => setLearningMode(current => { const next = !current; if (next) { setActiveTab('blocks'); setInspectorOpen(false); setBlocksSidebarCollapsed(false); } return next; })}>{learningMode ? 'Exit Learning Mode' : 'Learning Mode'}</button>
              <button role="menuitem" onClick={() => setEditorLayoutMode('focus')}>Code Focus</button><button role="menuitem" onClick={() => setEditorLayoutMode('split')}>Split View</button>
              <button role="menuitem" onClick={centerWorkspace}>Center workspace</button><button role="menuitem" onClick={fitWorkspace}>Fit workspace</button><button role="menuitem" onClick={resetWorkspaceZoom}>Reset zoom</button>
            </HoverMenu>
            <HoverMenu label="Tools" open={openEditorMenu === 'Tools'} onOpen={() => setOpenEditorMenu('Tools')} onClose={() => setOpenEditorMenu(null)}>
              <button role="menuitem" onClick={() => void detectBoards()} disabled={busy}>Detect Board</button><button role="menuitem" onClick={() => void quickConnectDevice()} disabled={serialBusy}>Quick Connect</button>
              <button role="menuitem" onClick={() => { setBoardManagerOpen(true); void refreshBoardCores(); }}>Board Manager</button>
              <button role="menuitem" onClick={() => { setLibraryManagerOpen(true); void refreshLibraries(); }}>Library Manager</button>
              <button role="menuitem" onClick={convertPythonToArduino} disabled={busy}>{activeTab === 'micropython' ? 'Convert MicroPython' : 'Convert Python'}</button>
              <button role="menuitem" onClick={() => refreshFromBlocks(activeTab === 'python' ? 'python' : activeTab === 'micropython' ? 'micropython' : 'code')}>Refresh code from Blocks</button>
              {activeTab === 'code' ? <button role="menuitem" onClick={() => void convertArduinoEditorCode(code)}>Convert C++ to Blocks</button> : null}
            </HoverMenu>
          </nav>

          <button
            className="theme-toggle secondary"
            type="button"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            aria-pressed={theme === 'dark'}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            onClick={event => {
              const nextTheme = theme === 'dark' ? 'light' : 'dark';
              const startTransition = (document as Document & {
                startViewTransition?: (update: () => void) => { ready: Promise<void> };
              }).startViewTransition?.bind(document);
              if (!startTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                setTheme(nextTheme);
                return;
              }
              const transition = startTransition(() => setTheme(nextTheme));
              const x = event.clientX;
              const y = event.clientY;
              const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
              void transition.ready.then(() => {
                document.documentElement.animate(
                  { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
                  { duration: 650, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' }
                );
              });
            }}
          >
            <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span>
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          <label className="top-select-label">Board
            <select aria-label="Board selector" value={fqbn} onChange={event => { const next = event.target.value; setFqbn(next); const match = boards.find(board => board.fqbn === next && board.port); if (match?.port) { setManualPortMode(false); setPort(match.port); } setDirty(true); }}>
              {boards.map((board, index) => <option key={`top-board-${board.fqbn}-${board.port ?? index}`} value={board.fqbn}>{board.name}</option>)}
            </select>
          </label>
          <label className="top-select-label top-port-label">Port
            <input aria-label="Serial port selector" list="serial-port-options" value={port} onChange={event => { setManualPortMode(true); setPort(event.target.value); setDirty(true); }} placeholder="Select port" spellCheck={false} />
          </label>

          <button
            className="primary top-build-button"
            onClick={() => runBuild('compile')}
            disabled={busy}
          >
            Verify
          </button>

          <button
            className="success top-upload-button"
            onClick={() => runBuild('upload')}
            disabled={busy}
          >
            Upload
          </button>
        </div>

        <input
          ref={openFileRef}
          className="hidden-file-input"
          type="file"
          accept=".superblocks,.ino,.py,.json,application/json,text/x-c++src,text/x-python"
          onChange={openProject}
        />
        <input
          ref={element => {
            computerFolderInputRef.current = element;
            element?.setAttribute('webkitdirectory', '');
            element?.setAttribute('directory', '');
          }}
          className="hidden-file-input"
          type="file"
          multiple
          onChange={readComputerFolder}
        />
      </header>

      {desktopOnly ? (
        <section className="desktop-device-strip" aria-label="Board and upload controls">
          <label>
            Board
            <select
              value={fqbn}
              onChange={event => {
                const nextFqbn = event.target.value;
                setFqbn(nextFqbn);
                const match = boards.find(
                  board => board.fqbn === nextFqbn && board.port
                );
                if (match?.port) setPort(match.port);
                setDirty(true);
              }}
            >
              {boards.map((board, index) => (
                <option
                  key={`desktop-board-${board.fqbn}-${board.port ?? index}`}
                  value={board.fqbn}
                >
                  {board.name}
                  {board.port ? ` - ${board.port}` : ''}
                </option>
              ))}
            </select>
          </label>

          <label>
            FQBN
            <input value={fqbn} readOnly aria-label="Board FQBN" />
          </label>

          <label>
            Serial port
            <input
              list="serial-port-options"
              value={port}
              onChange={event => {
                setPort(event.target.value);
                setDirty(true);
              }}
              placeholder="COM3 or /dev/ttyUSB0"
              spellCheck={false}
            />
          </label>

          <div className="desktop-device-status">
            <span>Status</span>
            <strong>{selectedBoard?.name ?? 'Custom board'}</strong>
            <small>{buildStatusLabel}</small>
          </div>

          <button
            className="secondary"
            onClick={() => void detectBoards()}
            disabled={busy}
          >
            Detect Board
          </button>
          <button
            className="secondary"
            onClick={() => void quickConnectDevice()}
            disabled={serialBusy}
          >
            Quick Connect
          </button>
          <button
            className="primary"
            onClick={() => runBuild('compile')}
            disabled={busy}
          >
            Compile
          </button>
          <button
            className="success"
            onClick={() => runBuild('upload')}
            disabled={busy}
          >
            Upload
          </button>
        </section>
      ) : null}

      <section
        className={`blocks-studio-grid ${
          blocksSidebarCollapsed
            ? 'sidebar-collapsed'
            : ''
        }`}
        style={{ ['--sidebar-width' as string]: `${sidebarWidth}px` } as CSSProperties}
      >
        <aside
          className={`blocks-sidebar ${
            blocksSidebarCollapsed
              ? 'collapsed'
              : ''
          }`}
        >
          <div className="sidebar-rail">
            {[
              ['project', 'Project', '📁'],
              ['device', 'Device', '🔌'],
              ['examples', 'Examples', '📚'],
              ['manage', 'Library Manager', '⚙']
              , ['boards', 'Board Manager', '▣']
            ].map(([id, label, glyph]) => (
              <button
                key={id}
                className={`sidebar-rail-button ${
                  blocksSidebarSection ===
                  id
                    ? 'active'
                    : ''
                } section-${id}`}
                onClick={() => {
                  if (id === 'boards') {
                    setBoardManagerOpen(true);
                    void refreshBoardCores();
                    return;
                  }
                  if (id === 'manage') {
                    setLibraryManagerOpen(true);
                    void refreshLibraries();
                    return;
                  }

                  setBlocksSidebarSection(
                    id as BlocksSidebarSection
                  );
                  setBlocksSidebarCollapsed(
                    false
                  );
                  if (id === 'manage') {
                    void refreshLibraries();
                  }
                }}
                title={label}
                data-tooltip={`${label} · Open the ${label.toLowerCase()} panel · ${id === 'project' ? 'Ctrl+O' : id === 'device' ? 'Board and port' : id === 'examples' ? 'Starter projects' : 'Manage libraries'}`}
              >
                <span className="sidebar-rail-glyph">
                  {glyph}
                </span>
                <span className="sidebar-rail-label">
                  {label}
                </span>
              </button>
            ))}

            <button
              className="sidebar-rail-toggle secondary"
              title={blocksSidebarCollapsed ? 'Open the navigation drawer' : 'Hide the navigation drawer'}
              data-tooltip={blocksSidebarCollapsed ? 'Open drawer · Show project, device, and examples' : 'Hide drawer · Collapse the left navigation'}
              onClick={() =>
                setBlocksSidebarCollapsed(
                current => !current
              )
            }
            >
              <span className="sidebar-rail-glyph">
                {blocksSidebarCollapsed
                  ? '+'
                  : '-'}
              </span>
              {blocksSidebarCollapsed
                ? 'Open'
                : 'Hide'}
            </button>
          </div>

          {!blocksSidebarCollapsed ? (
            <div className="sidebar-content">
              {blocksSidebarSection ===
              'project' ? (
                <>
                  <section className="sidebar-panel compact files-panel" aria-label="Files">
                    <div className="files-panel-header">
                      <div className="sidebar-panel-title">Files</div>
                      <span
                        className={`files-save-dot ${dirty ? 'dirty' : ''}`}
                        title={dirty ? 'Unsaved changes' : 'Saved'}
                        aria-label={dirty ? 'Unsaved changes' : 'Saved'}
                      />
                    </div>

                    <div className="files-project-row">
                      <input
                        className="project-name-input compact-project-input"
                        value={projectName}
                        maxLength={80}
                        aria-label="Project name"
                        onChange={event => {
                          setProjectName(event.target.value);
                          setDirty(true);
                        }}
                        onBlur={() => {
                          const nextName = normalizeProjectName(projectName);
                          if (nextName !== projectName) {
                            setProjectName(nextName);
                            setDirty(true);
                          }
                        }}
                        onKeyDown={event => {
                          if (event.key === 'Enter') {
                            event.currentTarget.blur();
                          }
                        }}
                        spellCheck={false}
                      />
                      <span className="files-project-type">Studio project</span>
                    </div>

                    <div className="files-action-row" aria-label="File actions">
                      <button type="button" className="icon-action" onClick={createNewProject} disabled={busy} title="New project">＋ <span>New</span></button>
                      <button type="button" className="icon-action" onClick={requestOpenProject} disabled={busy} title="Open from computer">↥ <span>Open</span></button>
                      <button type="button" className="icon-action" onClick={saveProject} disabled={busy} title="Save project">↓ <span>Save</span></button>
                      <button type="button" className="icon-action" onClick={() => void saveProjectAs()} disabled={busy} title="Save project as">✎ <span>Save as</span></button>
                    </div>

                    <input
                      className="files-search"
                      value={filesSearch}
                      onChange={event => setFilesSearch(event.target.value)}
                      placeholder="Search files"
                      aria-label="Search files"
                      spellCheck={false}
                    />

                    <div className="files-section">
                      <div className="files-section-title">Recent <span>{matchingRecentProjects.length}</span></div>
                      {matchingRecentProjects.length ? matchingRecentProjects.map(entry => (
                        <div className="files-row" key={`recent-${entry.id}`}>
                          <button type="button" className="files-row-main" onClick={() => openRecentProject(entry)} title={`Open ${entry.name}`}>
                            <strong>{entry.name}</strong>
                            <span><em>.superblocks</em> · Studio downloads · {formatEventTime(entry.savedAt)}</span>
                          </button>
                          <div className="files-row-actions">
                            <button type="button" onClick={() => openRecentProject(entry)}>Open</button>
                            <button type="button" onClick={() => setLog('This saved project is already in the browser app storage.')}>Show</button>
                            <button type="button" onClick={() => removeRecentProject(entry.id)}>Remove</button>
                          </div>
                        </div>
                      )) : <p className="files-empty">No recent files yet.</p>}
                    </div>

                    <div className="files-section">
                      <div className="files-section-title">Saved projects <span>{matchingRecentProjects.length}</span></div>
                      {matchingRecentProjects.length ? matchingRecentProjects.map(entry => (
                        <div className="files-row" key={`saved-${entry.id}`}>
                          <button type="button" className="files-row-main" onClick={() => openRecentProject(entry)} title={`Open ${entry.name}`}>
                            <strong>{entry.name}</strong>
                            <span><em>Saved in Studio</em> · {entry.fqbn} · {formatEventTime(entry.savedAt)}</span>
                          </button>
                          <div className="files-row-actions">
                            <button type="button" onClick={() => openRecentProject(entry)}>Open</button>
                            <button type="button" onClick={() => setLog('Saved projects use the browser app storage in this build.')}>Show</button>
                            <button type="button" onClick={() => removeRecentProject(entry.id)}>Remove</button>
                          </div>
                        </div>
                      )) : <p className="files-empty">Save a project to keep it here.</p>}
                    </div>

                    <div className="files-section">
                      <div className="files-section-title">On this computer</div>
                      <button type="button" className="files-browse-button secondary" onClick={browseComputerFolder}>
                        Browse a folder
                      </button>
                      {computerFolderName ? <span className="files-folder-name">{computerFolderName}</span> : null}
                      {computerFiles.length ? computerFiles
                        .filter(entry => !filesSearch.trim() || entry.file.name.toLowerCase().includes(filesSearch.trim().toLowerCase()))
                        .map(entry => (
                          <div className="files-row" key={`${entry.file.name}-${entry.file.lastModified}`}>
                            <button type="button" className="files-row-main" onClick={() => void openProjectFile(entry.file)} title={`Open ${entry.file.name}`}>
                              <strong>{entry.file.name}</strong>
                              <span><em>{entry.file.name.split('.').pop()?.toLowerCase() === 'ino' ? '.ino' : '.py'}</em> · {entry.folder} · {formatEventTime(entry.modifiedAt)}</span>
                            </button>
                            <div className="files-row-actions">
                              <button type="button" onClick={() => void openProjectFile(entry.file)}>Open</button>
                              <button type="button" onClick={() => setLog(`Selected folder: ${entry.folder}`)}>Show</button>
                            </div>
                          </div>
                        )) : <p className="files-empty">Choose a folder to list .ino, .py and Studio project files.</p>}
                    </div>

                    <footer className="files-footer">
                      Last backup: {formatEventTime(lastAutosavedAt)}
                    </footer>
                  </section>
                </>
              ) : null}

              {blocksSidebarSection ===
              'device' ? (
                <>
                  <div className="sidebar-panel compact device-setup-panel">
                    <div className="sidebar-panel-title">
                      Device
                    </div>

                    <div className={`device-status-card ${deviceStatus.tone}`}>
                      <span>Status</span>
                      <strong>{deviceStatus.label}</strong>
                      <small>{deviceStatus.detail}</small>
                    </div>

                    <div className="device-field-heading">
                      <label htmlFor="device-board-search">Board</label>
                      <button
                        type="button"
                        className="device-favourite-toggle"
                        title={selectedBoard && favoriteBoards.includes(selectedBoard.fqbn) ? 'Remove board favourite' : 'Favourite selected board'}
                        aria-label={selectedBoard && favoriteBoards.includes(selectedBoard.fqbn) ? 'Remove board favourite' : 'Favourite selected board'}
                        onClick={() => {
                          if (!selectedBoard) return;
                          setFavoriteBoards(current => current.includes(selectedBoard.fqbn)
                            ? current.filter(item => item !== selectedBoard.fqbn)
                            : [...current, selectedBoard.fqbn]);
                        }}
                      >
                        {selectedBoard && favoriteBoards.includes(selectedBoard.fqbn) ? '★' : '☆'}
                      </button>
                    </div>
                    <input
                      id="device-board-search"
                      className="device-board-search"
                      value={deviceBoardSearch}
                      onChange={event => setDeviceBoardSearch(event.target.value)}
                      placeholder="Search boards"
                      aria-label="Search boards"
                    />
                    <select
                      value={fqbn}
                      aria-label="Board selector"
                      onChange={event => {
                        const nextFqbn = event.target.value;
                        setFqbn(nextFqbn);
                        const match = boards.find(board => board.fqbn === nextFqbn && board.port);
                        if (match?.port) {
                          setPort(match.port);
                          setManualPortMode(false);
                        }
                        setDirty(true);
                      }}
                    >
                      {Array.from(new Set(filteredDeviceBoards.map(board => boardFamilyForFqbn(board.fqbn)))).map(family => (
                        <optgroup key={family} label={family}>
                          {filteredDeviceBoards.filter(board => boardFamilyForFqbn(board.fqbn) === family).map(board => (
                            <option key={board.fqbn} value={board.fqbn}>
                              {favoriteBoards.includes(board.fqbn) ? '★ ' : ''}{board.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>

                    <div className="device-port-field">
                      <div className="device-field-heading">
                        <label htmlFor="device-port-select">Port</label>
                        <button
                          type="button"
                          className="device-refresh-button"
                          title="Refresh detected ports"
                          aria-label="Refresh detected ports"
                          onClick={() => void detectBoards()}
                          disabled={busy}
                        >
                          ↻
                        </button>
                      </div>
                      <select
                        id="device-port-select"
                        value={manualPortMode ? '__manual__' : port}
                        aria-label="Detected port selector"
                        onFocus={() => void detectBoards(true)}
                        onChange={event => {
                          if (event.target.value === '__manual__') {
                            setManualPortMode(true);
                            setPort('');
                          } else {
                            setManualPortMode(false);
                            setPort(event.target.value);
                          }
                          setDirty(true);
                        }}
                      >
                        <option value="">{detectedPorts.length ? 'Select a detected port' : 'No ports found. Plug in your board'}</option>
                        {detectedPorts.map(portOption => (
                          <option key={portOption.address} value={portOption.address}>
                            {portOption.address} · {portOption.boardName ?? portOption.label}
                          </option>
                        ))}
                        <option value="__manual__">Type a port</option>
                      </select>
                    </div>
                    {manualPortMode ? (
                      <input
                        value={port}
                        onChange={event => { setPort(event.target.value); setDirty(true); }}
                        placeholder="COM3 or /dev/ttyUSB0"
                        aria-label="Type a serial port"
                        spellCheck={false}
                      />
                    ) : null}
                    {portWarning ? <p className="device-port-warning">{portWarning}</p> : null}

                    <div className="blocks-status-card board-core-card">
                      <span>Board core</span>
                      <strong>
                        {coresRefreshing
                          ? 'Checking installed cores…'
                          : selectedCoreInstalled
                            ? `${selectedCorePlatform} installed`
                            : `${selectedCorePlatform} needs installation`}
                      </strong>
                      <small>
                        Install the matching Arduino core before compiling or uploading.
                      </small>
                    </div>

                    <div className="sidebar-button-grid">
                      <button
                        className="secondary"
                        onClick={() =>
                          void detectBoards()
                        }
                        disabled={busy}
                      >
                        Detect Board
                      </button>
                      <button
                        className="secondary"
                        onClick={() =>
                          void quickConnectDevice()
                        }
                        disabled={
                          serialBusy
                        }
                      >
                        Quick Connect
                      </button>
                    </div>

                    <div className="sidebar-button-grid">
                      <button
                        className="secondary"
                        onClick={() => void refreshBoardCores()}
                        disabled={coresRefreshing || Boolean(installingCorePlatform)}
                      >
                        {coresRefreshing ? 'Checking Cores…' : 'Refresh Cores'}
                      </button>
                      <button
                        className="secondary"
                        onClick={() => void installSelectedBoardCore()}
                        disabled={selectedCoreInstalled || Boolean(installingCorePlatform)}
                      >
                        {installingCorePlatform === selectedCorePlatform
                          ? 'Installing Core…'
                          : selectedCoreInstalled
                            ? 'Core Installed'
                            : 'Install Board Core'}
                      </button>
                    </div>

                    <button
                      className="secondary"
                      onClick={() => {
                        setBlocksSidebarSection('manage');
                        void refreshLibraries();
                      }}
                    >
                      Open Library Manager
                    </button>
                  </div>

                  <div className="sidebar-panel compact build-tools-panel">
                    <div className="sidebar-panel-title">
                      Build &amp; Upload
                    </div>

                    <button
                      className="secondary"
                      onClick={convertPythonToArduino}
                      disabled={busy}
                    >
                      {activeTab === 'micropython'
                        ? 'Convert MicroPython'
                        : 'Convert Python'}
                    </button>

                    <div className="sidebar-button-grid">
                      <button
                        className="primary"
                        onClick={() => runBuild('compile')}
                        disabled={busy}
                      >
                        Compile
                      </button>
                      <button
                        className="success"
                        onClick={() => runBuild('upload')}
                        disabled={busy}
                      >
                        Upload
                      </button>
                    </div>
                  </div>

                </>
              ) : null}

              {blocksSidebarSection ===
              'examples' ? (
                <>
                  <section className="sidebar-panel compact examples-panel" aria-label="Example projects">
                    <div className="examples-panel-heading">
                      <div className="sidebar-panel-title">Projects</div>
                      <span className="examples-count">{filteredExamples.length}</span>
                    </div>
                    <input
                      className="examples-search"
                      value={exampleSearch}
                      onChange={event => setExampleSearch(event.target.value)}
                      placeholder="Search projects"
                      aria-label="Search projects"
                    />
                    <div className="examples-filter-group" aria-label="Difficulty filters">
                      {(['All', 'Beginner', 'Intermediate', 'Advanced'] as const).map(level => (
                        <button
                          key={level}
                          type="button"
                          className={exampleDifficultyFilter === level ? 'active' : ''}
                          onClick={() => setExampleDifficultyFilter(level)}
                        >
                          {level}
                        </button>
                      ))}
                    </div>
                    <div className="examples-filter-group" aria-label="Board filters">
                      {([
                        ['all', 'All boards'],
                        ['uno', 'Uno'],
                        ['esp32', 'ESP32'],
                        ['esp32cam', 'ESP32-CAM']
                      ] as const).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          className={exampleBoardFilter === value ? 'active' : ''}
                          onClick={() => setExampleBoardFilter(value)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div className="examples-project-list">
                      {filteredExamples.length ? filteredExamples.map(example => (
                        <article
                          key={`sidebar-project-${example.id}`}
                          className={`example-project-row ${selectedExampleId === example.id ? 'selected' : ''}`}
                          onClick={() => setSelectedExampleId(example.id)}
                          title={`${example.name}: ${example.description}`}
                        >
                          <div className="example-project-copy">
                            <strong>{example.name}</strong>
                            <span>{example.category} · {example.difficulty}</span>
                            <small>{example.description}</small>
                          </div>
                          <button
                            type="button"
                            className="secondary example-load-button"
                            onClick={event => {
                              event.stopPropagation();
                              setSelectedExampleId(example.id);
                              loadSelectedExample(example);
                            }}
                            disabled={busy}
                          >
                            Load
                          </button>
                        </article>
                      )) : <p className="files-empty">No projects match these filters.</p>}
                    </div>
                  </section>

                  <div className="sidebar-panel compact">
                    <div className="sidebar-panel-title">
                      Activity
                    </div>
                    <strong>
                      {selectedExample?.name ??
                        'No example selected'}
                    </strong>
                    <p className="sidebar-summary">
                      {
                        selectedExample?.description
                      }
                    </p>
                    <div className="sidebar-meta-list">
                      <span>
                        Difficulty:{' '}
                        {
                          selectedExample?.difficulty
                        }
                      </span>
                      <span>
                        Boards:{' '}
                        {exampleBoardSummary ||
                          'Any'}
                      </span>
                      <span>
                        Hardware:{' '}
                        {selectedExample?.hardware.join(
                          ', '
                        ) ?? 'none'}
                      </span>
                    </div>
                  </div>
                </>
              ) : null}

              {blocksSidebarSection ===
              'manage' ? (
                <>
                  <div className="sidebar-panel compact">
                    <div className="sidebar-panel-title">
                      Project Health
                    </div>
                    <strong>
                      {projectHealthLabel}
                    </strong>
                    <div className="sidebar-meta-list">
                      <span>
                        Score:{' '}
                        {projectHealthScore}/
                        {
                          projectHealthChecklist.length
                        }
                      </span>
                      <span>
                        Dependencies:{' '}
                        {
                          dependencySummary.total
                        }
                      </span>
                      <span>
                        Sync warnings:{' '}
                        {
                          syncWarningCount
                        }
                      </span>
                    </div>
                    <div className="module-checklist">
                      {projectHealthChecklist.map(
                        item => (
                          <div
                            key={item.label}
                            className={`check-item ${
                              item.done
                                ? 'done'
                                : ''
                            }`}
                          >
                            <span>
                              {item.done
                                ? 'OK'
                                : 'WAIT'}
                            </span>
                            <strong>
                              {item.label}
                            </strong>
                          </div>
                        )
                      )}
                    </div>
                  </div>

                  <div className="sidebar-panel compact">
                    <div className="sidebar-panel-title">
                      Conversion Trust
                    </div>
                    <div className="sidebar-meta-list">
                      <span>
                        Arduino to Blocks:{' '}
                        {
                          conversionReadiness.arduinoToBlocks
                        }
                      </span>
                      <span>
                        Blocks to Python:{' '}
                        {
                          conversionReadiness.blocksToPython
                        }
                      </span>
                      <span>
                        Python to Blocks:{' '}
                        {
                          conversionReadiness.pythonToBlocks
                        }
                      </span>
                      <span>
                        MicroPython to Blocks:{' '}
                        {
                          conversionReadiness.microPythonToBlocks
                        }
                      </span>
                    </div>
                  </div>

                  <div className="sidebar-panel compact">
                    <div className="sidebar-panel-title library-manager-heading">
                      <span>Library Manager</span>
                      <button
                        className="secondary library-refresh-button"
                        onClick={() => void refreshLibraries()}
                        disabled={librariesRefreshing}
                      >
                        {librariesRefreshing ? 'Refreshing' : 'Refresh'}
                      </button>
                    </div>

                    <div className="sidebar-meta-list">
                      <span>
                        Required by this project: {requiredLibraries.length}
                      </span>
                      <span>
                        Installed libraries: {installedLibraryNames.length}
                      </span>
                    </div>

                    <div className="library-install-form">
                      <input
                        value={customLibraryName}
                        onChange={event =>
                          setCustomLibraryName(event.target.value)
                        }
                        onKeyDown={event => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            installCustomLibrary();
                          }
                        }}
                        placeholder="Library name, e.g. ArduinoJson"
                        aria-label="Arduino library name"
                      />
                      <button
                        className="secondary"
                        onClick={installCustomLibrary}
                        disabled={installingLibraryId !== null}
                      >
                        Install name
                      </button>
                    </div>

                    <input
                      ref={libraryZipInputRef}
                      type="file"
                      accept=".zip,application/zip,application/x-zip-compressed"
                      hidden
                      onChange={event => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        if (file) void installLibraryZip(file);
                      }}
                    />
                    <button
                      className="secondary library-zip-install"
                      onClick={() => libraryZipInputRef.current?.click()}
                      disabled={installingLibraryId !== null}
                    >
                      {installingLibraryId === 'zip-library'
                        ? 'Installing ZIP'
                        : 'Install Library ZIP'}
                    </button>
                    <p className="library-zip-note">
                      Use a library ZIP downloaded from Arduino Library Manager or GitHub (up to 25 MB).
                    </p>

                    <div className="library-list compact">
                      {availableLibraries.length === 0 ? (
                        <p className="library-empty-state">
                          No library packages are required by the current project.
                        </p>
                      ) : (
                        availableLibraries.map(library => {
                          const installed = libraryIsInstalled(library);
                          const removing = installingLibraryId === `remove-${library.id}`;

                          return (
                            <div
                              className="library-item"
                              key={`manager-${library.id}`}
                            >
                              <div>
                                <strong>{library.displayName}</strong>
                                <p>{library.note}</p>
                              </div>

                              <button
                                className="secondary"
                                onClick={() => {
                                  if (installed) {
                                    void uninstallLibrary(library);
                                  } else {
                                    void installLibrary(library);
                                  }
                                }}
                                disabled={
                                  library.installable === false ||
                                  installingLibraryId !== null
                                }
                              >
                                {library.installable === false
                                  ? 'Core'
                                  : removing
                                    ? 'Removing'
                                    : installingLibraryId === library.id
                                    ? 'Installing'
                                    : installed
                                      ? 'Remove'
                                      : 'Install'}
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div className="sidebar-panel compact">
                    <div className="sidebar-panel-title">
                      Workspace Tools
                    </div>
                    <div className="sidebar-button-grid">
                      <button
                        className="secondary"
                        onClick={() =>
                          setInspectorOpen(
                            true
                          )
                        }
                      >
                        Open Inspector
                      </button>
                      <button
                        className="secondary"
                        onClick={() =>
                          setBottomPanel(
                            'console'
                          )
                        }
                      >
                        Show Console
                      </button>
                    </div>
                    <div className="sidebar-meta-list">
                      <span>
                        Blocks:{' '}
                        {
                          workspaceBlockCount
                        }
                      </span>
                      <span>
                        Selected:{' '}
                        {
                          selectedBlockLabel
                        }
                      </span>
                      <span>
                        Sync notes:{' '}
                        {
                          syncNotes.length
                        }
                      </span>
                      <span>
                        Core libs:{' '}
                        {
                          dependencySummary.core
                        }
                      </span>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
        </aside>

        {!blocksSidebarCollapsed ? (
          <div className="layout-resizer sidebar-resizer" role="separator" aria-label="Resize left palette" aria-orientation="vertical" onPointerDown={resizeSidebarFromPointer} onDoubleClick={() => { setSidebarWidth(316); try { window.localStorage.setItem('sb.layout.sidebar', '316'); } catch { /* optional */ } }} />
        ) : null}

        <div
          className={`blocks-main ${
            bottomDockCollapsed
              ? 'dock-collapsed'
              : bottomDockMaximized
                ? 'dock-maximized'
                : 'dock-expanded'
          }`}
          style={{ ['--dock-height' as string]: `${dockHeight}px` } as CSSProperties}
        >

      <section className="device-bar">
        <label>
          Board

          <select
            value={fqbn}
            onChange={event => {
              const nextFqbn =
                event.target.value;

              setFqbn(nextFqbn);

              const match =
                boards.find(
                  board =>
                    board.fqbn ===
                      nextFqbn &&
                    board.port
                );

              if (match?.port) {
                setPort(
                  match.port
                );
              }

              setDirty(true);
            }}
          >
            {boards.map(
              (
                board,
                index
              ) => (
                <option
                  key={
                    `${board.fqbn}-${
                      board.port ??
                      index
                    }`
                  }
                  value={
                    board.fqbn
                  }
                >
                  {board.name}

                  {board.port
                    ? ` — ${board.port}`
                    : ''}
                </option>
              )
            )}
          </select>
        </label>

        <label>
          FQBN

          <input
            value={fqbn}
            onChange={event => {
              setFqbn(
                event.target.value
              );

              setDirty(true);
            }}
            spellCheck={false}
          />
        </label>

        <label>
          Serial port

          <input
            list="serial-port-options"
            value={port}
            onChange={event => {
              setPort(
                event.target.value
              );

              setDirty(true);
            }}
            placeholder="COM3 or /dev/ttyUSB0"
            spellCheck={false}
          />
          <datalist id="serial-port-options">
            {detectedPorts.map(
              portOption => (
                <option
                  key={
                    portOption.address
                  }
                  value={
                    portOption.address
                  }
                >
                  {portOption.label}
                </option>
              )
            )}
          </datalist>
        </label>

          <div className="selected-board">
            <span>Status</span>

            <strong>
              {selectedBoard?.name ??
                'Custom board'}
            </strong>
            <small>
              {buildStatusLabel}
            </small>
          </div>
      </section>

      <section className="workspace-card">
        <div className="workspace-header">
          <div className="tabs">
            <button
              className={`workspace-tab tab-blocks ${
                activeTab ===
                'blocks'
                  ? 'active'
                  : ''
              }`}
              onClick={() => void selectEditorTab('blocks')}
            >
              Blocks
            </button>

            <button
              className={`workspace-tab tab-python learning-advanced-tab ${
                activeTab ===
                  'python'
                  ? 'active'
                  : ''
              }`}
              onClick={() => void selectEditorTab('python')}
            >
              Python for Robotics
            </button>

            <button
              className={`workspace-tab tab-micropython learning-advanced-tab ${
                activeTab ===
                'micropython'
                  ? 'active'
                  : ''
              }`}
              onClick={() => void selectEditorTab('micropython')}
            >
              MicroPython
            </button>

            <button
              className={`workspace-tab tab-code ${
                activeTab ===
                'code'
                  ? 'active'
                  : ''
              }`}
              onClick={() => void selectEditorTab('code')}
            >
              Arduino Code
            </button>
          </div>

          <div className="workspace-device-actions" aria-label="Device and build controls">
            <button
              className={`secondary learning-mode-toggle ${
                learningMode ? 'active-layout-mode' : ''
              }`}
              onClick={() => {
                setLearningMode(current => {
                  const next = !current;
                  if (next) {
                    setActiveTab('blocks');
                    setInspectorOpen(false);
                    setBlocksSidebarCollapsed(false);
                  }
                  return next;
                });
              }}
            >
              {learningMode ? 'Exit Learning Mode' : 'Learning Mode'}
            </button>
            <button
              className="secondary"
              onClick={() => void detectBoards()}
              disabled={busy}
            >
              Detect Board
            </button>

            <button
              className="secondary learning-advanced-control"
              onClick={() => void quickConnectDevice()}
              disabled={serialBusy}
            >
              Quick Connect
            </button>

            <button
              className="secondary learning-advanced-control"
              onClick={() => {
                setLibraryManagerOpen(true);
                void refreshLibraries();
              }}
            >
              Library Manager
            </button>

            <button
              className="secondary learning-advanced-control"
              onClick={convertPythonToArduino}
              disabled={busy}
            >
              {activeTab === 'micropython'
                ? 'Convert MicroPython'
                : 'Convert Python'}
            </button>

            <button
              className="primary"
              onClick={() => runBuild('compile')}
              disabled={busy}
            >
              Compile
            </button>

            <button
              className="success"
              onClick={() => runBuild('upload')}
              disabled={busy}
            >
              Upload
            </button>
          </div>

          {learningMode ? (
            <div className="learning-mode-guide">
              <div>
                <span>STUDENT STEPS</span>
                <strong>{selectedExample?.name ?? 'Build your first hardware project'}</strong>
                <p>Build with Blocks, compile the Arduino code, then upload it to the selected board.</p>
              </div>
              <div className="learning-mode-outcome">
                <span>EXPECTED RESULT</span>
                <p>{selectedExample?.expectedOutput ?? 'Load an example to see the expected hardware result.'}</p>
              </div>
              <div className="learning-mode-actions">
                <button
                  className="secondary"
                  onClick={() => {
                    setBlocksSidebarSection('manage');
                    setBottomDockCollapsed(false);
                    setLog(`Project check: ${projectHealthScore}/${projectHealthChecklist.length} readiness checks passed.`);
                  }}
                >
                  Check My Project
                </button>
                <button
                  className="secondary"
                  onClick={() => {
                    void selectEditorTab('code');
                    setEditorLayoutMode('split');
                  }}
                >
                  See Arduino Code
                </button>
              </div>
            </div>
          ) : null}

          <div className="workspace-actions">
            <button
              className="secondary"
              onClick={
                undoWorkspace
              }
            >
              Undo
            </button>

            <button
              className="secondary"
              onClick={
                redoWorkspace
              }
            >
              Redo
            </button>

            <button
              className="secondary"
              onClick={
                duplicateSelectedBlock
              }
            >
              Duplicate
            </button>

            <button
              className="secondary"
              onClick={
                deleteSelectedBlock
              }
            >
              Delete
            </button>

            <button
              className="secondary"
              onClick={
                centerWorkspace
              }
            >
              Center
            </button>

            <button
              className="secondary"
              onClick={
                fitWorkspace
              }
            >
              Fit
            </button>

            <button
              className="secondary"
              onClick={
                resetWorkspaceZoom
              }
            >
              Reset Zoom
            </button>

            {activeTab !==
            'blocks' ? (
              <>
                <button
                  className={`secondary ${
                    editorLayoutMode ===
                    'focus'
                      ? 'active-layout-mode'
                      : ''
                  }`}
                  onClick={() =>
                    setEditorLayoutMode(
                      'focus'
                    )
                  }
                >
                  Code Focus
                </button>

                <button
                  className={`secondary ${
                    editorLayoutMode ===
                    'split'
                      ? 'active-layout-mode'
                      : ''
                  }`}
                  onClick={() =>
                    setEditorLayoutMode(
                      'split'
                    )
                  }
                >
                  Split View
                </button>

                <button
                  className="secondary"
                  onClick={() =>
                    refreshFromBlocks(
                      activeTab ===
                        'python'
                        ? 'python'
                        : activeTab ===
                            'micropython'
                          ? 'micropython'
                          : 'code'
                    )
                  }
                >
                  Refresh from Blocks
                </button>

                {activeTab === 'code' ? (
                  <button
                    className="primary"
                    onClick={() => void convertArduinoEditorCode(code)}
                  >
                    Convert Code to Blocks
                  </button>
                ) : null}

                <button
                  className="secondary"
                  onClick={() =>
                    void copyActiveCode()
                  }
                >
                  Copy Code
                </button>
              </>
            ) : null}

            <button
              className={`secondary inspector-toggle ${
                inspectorOpen
                  ? 'active'
                  : ''
              }`}
              onClick={() =>
                setInspectorOpen(
                  current =>
                    !current
                )
              }
            >
              {inspectorOpen
                ? 'Hide Inspector'
                : 'Show Inspector'}
            </button>
          </div>
        </div>

        <div
          className={`workspace-layout ${
            isCodeTab &&
            !isSplitMode
              ? 'code-mode'
              : ''
          } ${
            isSplitMode
              ? 'split-mode'
              : ''
          } ${
            inspectorOpen
              ? 'inspector-open'
              : ''
          }`}
        >
          <div
            className={`work-area ${
              isSplitMode
                ? 'split-mode'
                : ''
            }`}
            ref={workAreaRef}
            style={
              isSplitMode
                ? ({
                  ['--split-pane-width' as string]: `${splitPaneWidth}%`,
                  ['--palette-width' as string]: `${paletteWidth}px`,
                  ['--flyout-width' as string]: `${flyoutWidth}px`
                  } as CSSProperties)
                : ({ ['--palette-width' as string]: `${paletteWidth}px`, ['--flyout-width' as string]: `${flyoutWidth}px` } as CSSProperties)
            }
          >
            <div
              className={
                `blockly-panel ${
                  activeTab ===
                    'blocks' ||
                  isSplitMode
                    ? 'visible'
                    : ''
                }`
              }
              ref={blocklyHost}
            />
            {(activeTab === 'blocks' || isSplitMode) ? <div className="layout-resizer palette-resizer" role="separator" aria-label="Resize block palette" aria-orientation="vertical" onPointerDown={resizePaletteFromPointer} onDoubleClick={() => { setPaletteWidth(220); const toolboxDiv = blocklyHost.current?.querySelector<HTMLElement>('.blocklyToolboxDiv'); if (toolboxDiv) toolboxDiv.style.width = '220px'; try { window.localStorage.setItem('sb.layout.palette', '220'); } catch { /* optional */ } }} /> : null}
            {(activeTab === 'blocks' || isSplitMode) ? <div className="layout-resizer flyout-resizer" role="separator" aria-label="Resize block flyout" aria-orientation="vertical" onPointerDown={resizeFlyoutFromPointer} onDoubleClick={() => { setFlyoutWidth(280); applyFlyoutWidth(280); try { window.localStorage.setItem('sb.layout.flyout', '280'); } catch { /* optional */ } }} /> : null}
            {isSplitMode ? (
              <button
                className="split-resizer"
                type="button"
                aria-label="Resize workspace panels"
                onDoubleClick={() => { setSplitPaneWidth(44); try { window.localStorage.setItem('sb.layout.split', '44'); } catch { /* optional */ } }}
                onPointerDown={event =>
                  beginSplitResize(
                    event.clientX
                  )
                }
              />
            ) : null}

            <div className="editor-stack">
              <div
                className={
                  `editor-panel editor-panel-python ${
                    activeTab ===
                    'python'
                      ? 'visible'
                      : ''
                  }`
                }
              >
                <Editor
                  path="superblocks-python.py"
                  height="100%"
                  defaultLanguage="python"
                  defaultValue={pythonDraftCode}
                  onMount={editor => {
                    pythonEditorRef.current =
                      editor;
                    pythonEditorFocusedRef.current =
                      editor.hasTextFocus();
                    editor.onDidFocusEditorText(() => {
                      pythonEditorFocusedRef.current =
                        true;
                    });
                    editor.onDidBlurEditorText(() => {
                      pythonEditorFocusedRef.current =
                        false;
                      if (
                        lastEditedSourceRef.current ===
                          'python' &&
                        pythonDraftCodeRef.current !==
                          pythonCodeRef.current
                      ) {
                        setPythonCode(
                          pythonDraftCodeRef.current
                        );
                      }
                    });
                  }}
                  onChange={value => {
                    const nextValue = value ?? '';
                    if (
                      suppressPythonSyncRef.current ||
                      suppressPythonEditorChangeRef.current ===
                        nextValue
                    ) {
                      suppressPythonEditorChangeRef.current = null;
                      return;
                    }
                    workspaceRevisionRef.current += 1;
                    lastEditedSourceRef.current =
                      'python';
                    suppressPythonSyncRef.current =
                      false;
                    protectPythonEditorUntilRef.current =
                      Date.now() + 1000;
                    setPythonDraftCode(
                      nextValue
                    );

                    setDirty(true);
                  }}
                  theme="vs-dark"
                  options={{
                    minimap: {
                      enabled: false
                    },

                    fontSize: 15,

                    automaticLayout:
                      true,

                    scrollBeyondLastLine:
                      false,

                    wordWrap: 'on'
                  }}
                />
              </div>

              <div
                className={
                  `editor-panel editor-panel-micropython ${
                    activeTab ===
                    'micropython'
                      ? 'visible'
                      : ''
                  }`
                }
              >
                <Editor
                  path="superblocks-micropython.py"
                  height="100%"
                  defaultLanguage="python"
                  defaultValue={microPythonDraftCode}
                  onMount={editor => {
                    microPythonEditorRef.current =
                      editor;
                    microPythonEditorFocusedRef.current =
                      editor.hasTextFocus();
                    editor.onDidFocusEditorText(() => {
                      microPythonEditorFocusedRef.current =
                        true;
                    });
                    editor.onDidBlurEditorText(() => {
                      microPythonEditorFocusedRef.current =
                        false;
                      if (
                        lastEditedSourceRef.current ===
                          'micropython' &&
                        microPythonDraftCodeRef.current !==
                          microPythonCodeRef.current
                      ) {
                        setMicroPythonCode(
                          microPythonDraftCodeRef.current
                        );
                      }
                    });
                  }}
                  onChange={value => {
                    const nextValue = value ?? '';
                    if (
                      suppressMicroPythonSyncRef.current ||
                      suppressMicroPythonEditorChangeRef.current ===
                        nextValue
                    ) {
                      suppressMicroPythonEditorChangeRef.current = null;
                      return;
                    }
                    workspaceRevisionRef.current += 1;
                    lastEditedSourceRef.current =
                      'micropython';
                    suppressMicroPythonSyncRef.current =
                      false;
                    protectMicroPythonEditorUntilRef.current =
                      Date.now() + 1000;
                    setMicroPythonDraftCode(
                      nextValue
                    );

                    setDirty(true);
                  }}
                  theme="vs-dark"
                  options={{
                    minimap: {
                      enabled: false
                    },

                    fontSize: 15,

                    automaticLayout:
                      true,

                    scrollBeyondLastLine:
                      false,

                    wordWrap: 'on'
                  }}
                />
              </div>

              <div
                className={
                  `editor-panel editor-panel-code ${
                    activeTab ===
                    'code'
                      ? 'visible'
                      : ''
                  }`
                }
              >
                <Editor
                  path="superblocks-code.ino"
                  height="100%"
                  defaultLanguage="cpp"
                  defaultValue={code}
                  onMount={editor => {
                    codeEditorRef.current = editor;
                  }}
                  onChange={value => {
                    const nextCode = value ?? '';
                    if (
                      suppressArduinoEditorChangeRef.current ===
                      nextCode
                    ) {
                      suppressArduinoEditorChangeRef.current = null;
                      return;
                    }
                    if (
                      ignoredArduinoEditorValueRef.current ===
                      nextCode
                    ) {
                      ignoredArduinoEditorValueRef.current = null;
                      return;
                    }

                    workspaceRevisionRef.current += 1;
                    lastEditedSourceRef.current =
                      'code';
                    protectArduinoEditorUntilRef.current =
                      Date.now() + 2500;
                    updateArduinoCode(
                      nextCode,
                      'preserve'
                    );

                    const revision =
                      arduinoCodeRevisionRef.current;
                    void convertArduinoEditorCode(
                      nextCode,
                      revision
                    );

                    setDirty(true);
                  }}
                  theme="vs-dark"
                  options={{
                    minimap: {
                      enabled: false
                    },

                    fontSize: 15,

                    automaticLayout:
                      true,

                    scrollBeyondLastLine:
                      false,

                    wordWrap: 'on'
                  }}
                />
              </div>
            </div>
          </div>

          {activeTab !== 'blocks' && syncNotes.length ? (
            <div
              className={`editor-conversion-report ${isSplitMode ? 'split-editor-conversion-report' : ''}`}
              role="status"
              aria-live="polite"
            >
              <strong>Conversion report</strong>
              <ul>
                {syncNotes.slice(0, 8).map(note => (
                  <li key={note}>
                    {formatConversionNote(
                      note,
                      editorTextForTab(activeTab)
                    )}
                  </li>
                ))}
              </ul>
              {syncNotes.length > 8 ? (
                <small>{syncNotes.length - 8} more note(s) in Sync Status.</small>
              ) : null}
            </div>
          ) : null}

          <div
            className={
              `workspace-inspector ${
                isCodeTab &&
                !isSplitMode
                  ? 'hidden-for-code'
                  : ''
              } ${
                inspectorOpen
                  ? 'open'
                  : ''
              }`
            }
          >
            <div className="guidance-card inspector-card">
              <div className="guidance-block">
                <div className="guidance-title">
                  Board Profile
                </div>

                <strong>
                  {boardProfile?.name ??
                    'Custom board'}
                </strong>

                <p>
                  Safe pins:{' '}
                  {boardProfile?.safePins.join(
                    ', '
                  ) ?? 'not available'}
                </p>

                <p>
                  PWM pins:{' '}
                  {boardProfile?.pwmPins.join(
                    ', '
                  ) ?? 'not available'}
                </p>
                <p>
                  Current selection:{' '}
                  {selectedBlockLabel}
                </p>
              </div>

              <div className="guidance-block">
                <div className="guidance-title">
                  Block Finder
                </div>

                <input
                  value={blockSearch}
                  onChange={event =>
                    setBlockSearch(
                      event.target.value
                    )
                  }
                  placeholder="Search blocks, sensors, motors..."
                  spellCheck={false}
                />

                <div className="block-search-results">
                  {filteredBlockCatalog.map(
                    entry => (
                      <button
                        key={`${entry.category}-${entry.type}`}
                        className="block-search-item secondary"
                        onClick={() =>
                          insertBlockFromCatalog(
                            entry.type
                          )
                        }
                      >
                        <strong>
                          {entry.label}
                        </strong>
                        <span>
                          {entry.category}
                        </span>
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="guidance-block">
                <div className="guidance-title">
                  Board Notes
                </div>

                <ul>
                  {(boardProfile?.notes ?? [
                    'Add a board profile to enable pin guidance.'
                  ]).map(note => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </div>

              <div className="guidance-block">
                <div className="guidance-title">
                  Sketch Checks
                </div>

                <ul>
                  {sketchInsights.map(
                    insight => (
                      <li
                        key={insight.message}
                        className={
                          insight.level ===
                          'warning'
                            ? 'warning'
                            : ''
                        }
                      >
                        {insight.message}
                      </li>
                    )
                  )}
                </ul>
              </div>

              <div className="guidance-block library-block">
                <div className="guidance-title">
                  Libraries
                </div>

                {requiredLibraries.length ? (
                  <div className="library-list">
                    {requiredLibraries.map(
                      library => (
                        <div
                          className="library-item"
                          key={library.id}
                        >
                          <div>
                            <strong>
                              {library.displayName}
                            </strong>

                            <p>{library.note}</p>
                          </div>

                          <button
                            className="secondary"
                            onClick={() =>
                              installLibrary(
                                library
                              )
                            }
                            disabled={
                              library.installable ===
                                false ||
                              installingLibraryId !== null
                            }
                          >
                            {library.installable ===
                            false
                              ? 'Core'
                              : installingLibraryId ===
                            library.id
                              ? 'Installing'
                              : 'Install'}
                          </button>
                        </div>
                      )
                    )}
                  </div>
                ) : (
                  <p>
                    No external libraries required by the current sketch.
                  </p>
                )}
              </div>

              <div className="guidance-block lesson-block">
                <div className="guidance-title">
                  Activity Brief
                </div>

                <strong>
                  {selectedExample?.name ??
                    'No example selected'}
                </strong>

                <p>
                  {selectedExample?.description}
                </p>

                <p>
                  Difficulty:{' '}
                  {selectedExample?.difficulty ??
                    'Beginner'}
                </p>

                <p>
                  Boards:{' '}
                  {exampleBoardSummary ||
                    'Any'}
                </p>

                <p>
                  Hardware:{' '}
                  {selectedExample?.hardware.join(
                    ', '
                  ) ?? 'none'}
                </p>

                <p>
                  Concepts:{' '}
                  {selectedExample?.concepts.join(
                    ', '
                  ) ?? 'none'}
                </p>

                <p>
                  Required libraries:{' '}
                  {selectedExample?.requiredLibraries.join(', ') || 'None'}
                </p>

                <p>
                  Wiring:{' '}
                  {selectedExample?.wiring.join(' ')
                    ?? 'Check the loaded Blocks workspace for pin assignments.'}
                </p>

                <p>
                  Verification:{' '}
                  {selectedExample?.verificationStatus
                    ?? 'Not yet verified.'}
                </p>

                <p>
                  Expected output:{' '}
                  {selectedExample?.expectedOutput ??
                    'Observe the board behavior and serial output.'}
                </p>

                <p>
                  Matching examples:{' '}
                  {filteredExamples.length}
                </p>
              </div>

              <div className="guidance-block">
                <div className="guidance-title">
                  Sync Status
                </div>

                <p>
                  {activeTab ===
                  'blocks'
                    ? 'Blocks are the source workspace. Code tabs stay live-synced from here.'
                    : activeTab ===
                      'python'
                      ? 'Robotics Python edits sync back into Blocks, then regenerate Arduino and MicroPython.'
                      : activeTab ===
                        'micropython'
                        ? 'MicroPython edits sync into Blocks and refresh the Robotics Python and Arduino views.'
                        : 'Arduino code reflects the current block workspace and can be regenerated anytime.'}
                </p>

                {syncNotes.length ? (
                  <ul>
                    {syncNotes.map(
                      note => (
                        <li key={note}>
                          {note}
                        </li>
                      )
                    )}
                  </ul>
                ) : (
                  <p>
                    No sync notes right now. The editors are aligned.
                  </p>
                )}
              </div>

              <ArduinoConversionReview
                report={latestArduinoConversionReport}
              />

              <div className="guidance-block">
                <div className="guidance-title">
                  Recent Projects
                </div>

                {recentProjects.length ? (
                  <div className="activity-list">
                    {recentProjects.map(
                      entry => (
                        <button
                          key={entry.id}
                          className="recent-project-item secondary"
                          onClick={() =>
                            openRecentProject(
                              entry
                            )
                          }
                        >
                          <strong>
                            {entry.name}
                          </strong>
                          <span>
                            {entry.fqbn}
                          </span>
                          <span>
                            {formatEventTime(
                              entry.savedAt
                            )}
                          </span>
                        </button>
                      )
                    )}
                  </div>
                ) : (
                  <p>
                    No recent projects yet. Save or open a project to build a quick-access list.
                  </p>
                )}
              </div>

              <div className="guidance-block">
                <div className="guidance-title">
                  Activity Log
                </div>

                {activityLog.length ? (
                  <div className="activity-list">
                    {activityLog.map(
                      entry => (
                        <div
                          key={entry.id}
                          className="activity-item"
                        >
                          <strong>
                            {entry.kind}
                          </strong>
                          <span>
                            {new Date(
                              entry.time
                            ).toLocaleTimeString()}
                          </span>
                          <p>
                            {entry.message}
                          </p>
                        </div>
                      )
                    )}
                  </div>
                ) : (
                  <p>
                    Activity will appear here as you save projects, detect boards, compile, upload, and open serial.
                  </p>
                )}
              </div>

              <div className="guidance-block">
                <div className="guidance-title">
                  AI + IoT Gateway
                </div>

                <p>
                  Status:{' '}
                  <strong>
                    {gatewayStatus?.status ??
                      'Unavailable'}
                  </strong>
                </p>

                <ul>
                  <li>
                    <code>
                      {localGatewayEndpoints.text}
                    </code>
                  </li>
                  <li>
                    <code>
                      {localGatewayEndpoints.vision}
                    </code>
                  </li>
                  <li>
                    <code>
                      {localGatewayEndpoints.iot}
                    </code>
                  </li>
                </ul>

                <p>
                  Last AI prompt:{' '}
                  {gatewayStatus?.snapshot
                    ?.lastTextPrompt ??
                    'none yet'}
                </p>

                <p>
                  Last vision summary:{' '}
                  {gatewayStatus?.snapshot
                    ?.lastVisionSummary ??
                    'none yet'}
                </p>
              </div>

              <div className="guidance-block cheatsheet-block">
                <div className="guidance-title">
                  Quick Help
                </div>

                <p>
                  {activeTab ===
                  'micropython'
                    ? 'MicroPython for ESP32-class boards'
                    : activeTab ===
                      'code'
                      ? 'Arduino / ESP32 C++ output'
                      : 'Student-friendly robotics Python'}
                </p>

                <ul>
                  {activeCheatsheet.map(
                    item => (
                      <li key={item}>
                        <code>{item}</code>
                      </li>
                    )
                  )}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        className={`bottom-dock ${
          bottomDockCollapsed
            ? 'collapsed'
            : bottomDockMaximized ? 'maximized' : ''
        }`}
      >
        <div className="layout-resizer dock-resizer" role="separator" aria-label="Resize bottom panel" aria-orientation="horizontal" onPointerDown={resizeDockFromPointer} onDoubleClick={() => { setDockHeight(220); setBottomDockMaximized(false); try { window.localStorage.setItem('sb.layout.dock', '220'); } catch { /* optional */ } }} />
        <div
          className="bottom-dock-tabs"
          onDoubleClick={event => {
            if ((event.target as HTMLElement).closest('button')) return;
            if (bottomDockCollapsed) {
              setBottomDockCollapsed(false);
            } else {
              setBottomDockCollapsed(true);
              setBottomDockMaximized(false);
            }
          }}
        >
          <button
            className={
              bottomPanel === 'serial' && !bottomDockCollapsed
                ? 'dock-tab active'
                : 'dock-tab'
            }
            onClick={() => toggleBottomPanel('serial')}
          >
            Serial Monitor
            <span
              aria-label={serialConnected ? 'Connected' : 'Closed'}
              className={
                serialConnected
                  ? 'serial-state connected'
                  : 'serial-state'
              }
            />
          </button>

          <button
            className={
              bottomPanel === 'console' && !bottomDockCollapsed
                ? 'dock-tab active'
                : 'dock-tab'
            }
            onClick={() => toggleBottomPanel('console')}
          >
            Output
          </button>
          <div className="dock-tab-actions">
            {bottomPanel === 'serial' ? (
              <button className="dock-icon-button" aria-label="Clear serial monitor" title="Clear" onClick={() => setSerialOutput('')} disabled={serialBusy}>⌫</button>
            ) : (
              <>
                <button className="dock-icon-button" aria-label="Clear output" title="Clear" onClick={() => setLog('')}>⌫</button>
                <button className="dock-icon-button" aria-label="Copy output" title="Copy" onClick={() => void navigator.clipboard.writeText(log)}>⧉</button>
              </>
            )}
            <button
              className="dock-icon-button"
              aria-label={bottomDockMaximized ? 'Restore panel height' : 'Maximize panel'}
              title={bottomDockMaximized ? 'Restore panel height' : 'Maximize panel'}
              onClick={e => {
                e.stopPropagation();
                if (bottomDockCollapsed) setBottomDockCollapsed(false);
                setBottomDockMaximized(prev => !prev);
              }}
            >
              {bottomDockMaximized ? '🗗' : '⛶'}
            </button>
            <button
              className="dock-icon-button dock-chevron-button"
              aria-label={bottomDockCollapsed ? 'Expand panel' : 'Collapse panel'}
              title={bottomDockCollapsed ? 'Expand panel' : 'Collapse panel'}
              onClick={e => {
                e.stopPropagation();
                if (bottomDockMaximized) setBottomDockMaximized(false);
                setBottomDockCollapsed(prev => !prev);
              }}
            >
              <span className="dock-chevron" aria-hidden="true">{bottomDockCollapsed ? '⌃' : '⌄'}</span>
            </button>
          </div>
          {/* chevron moved inside button */}
        </div>

        {!bottomDockCollapsed ? (
          bottomPanel === 'serial' ? (
            <div className="dock-panel serial-card dock-card">
              <div className="serial-toolbar">
                <label className="serial-message-box">
                  <span className="sr-only">Serial message</span>
                  <input
                    aria-label="Serial message"
                    value={serialSendText}
                    onChange={event => setSerialSendText(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === 'Enter') void sendSerialMessage();
                    }}
                    placeholder="Type a message and press Enter"
                    disabled={!serialConnected || serialBusy}
                  />
                </label>
                <div className="serial-toolbar-right">
                  <label>
                    <span className="sr-only">Line ending</span>
                    <select aria-label="Line ending" value={serialLineEnding} onChange={event => setSerialLineEnding(event.target.value as typeof serialLineEnding)}>
                      <option value="none">No line ending</option>
                      <option value="newline">Newline</option>
                      <option value="carriage">Carriage return</option>
                      <option value="both">Both</option>
                    </select>
                  </label>
                  <label>
                    <span className="sr-only">Baud rate</span>
                    <select aria-label="Baud rate" value={serialBaud} onChange={event => setSerialBaud(event.target.value)} disabled={serialBusy || serialConnected}>
                      {['9600', '19200', '57600', '115200'].map(baud => <option key={baud} value={baud}>{baud}</option>)}
                    </select>
                  </label>
                  <button
                    className="serial-connect-toggle"
                    aria-label={serialConnected ? 'Close serial monitor' : 'Open serial monitor'}
                    title={serialConnected ? 'Close serial monitor' : 'Open serial monitor'}
                    onClick={() => void (serialConnected ? stopSerialMonitor() : startSerialMonitor())}
                    disabled={serialBusy}
                  >
                    {serialConnected ? '⏏' : '🔌'}
                  </button>
                </div>
              </div>

              <pre
                ref={serialOutputRef}
                onScroll={event => {
                  const output = event.currentTarget;
                  serialFollowOutputRef.current = output.scrollHeight - output.scrollTop - output.clientHeight <= 8;
                }}
              >
                {serialOutput ||
                  'Open the monitor after upload to read Serial.println output.'}
              </pre>
            </div>
          ) : (
            <div className="dock-panel console-card dock-card">
              <pre>{log}</pre>
            </div>
          )
        ) : null}
      </section>

      {boardManagerOpen ? (
        <div
          className="library-manager-modal board-manager-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="board-manager-title"
        >
          <button
            className="library-manager-backdrop"
            aria-label="Close Board Manager"
            onClick={() => setBoardManagerOpen(false)}
          />
          <section className="library-manager-dialog board-manager-dialog">
            <header className="library-manager-dialog-header">
              <div>
                <span>Arduino Board Manager</span>
                <h2 id="board-manager-title">Install board cores</h2>
                <p>Choose a board family to see its installed core and supported boards.</p>
              </div>
              <button className="secondary" onClick={() => setBoardManagerOpen(false)}>Close</button>
            </header>

            <div className="board-manager-toolbar">
              <input
                value={boardManagerSearch}
                onChange={event => setBoardManagerSearch(event.target.value)}
                placeholder="Search boards or cores"
                aria-label="Search boards or cores"
              />
              <button className="secondary" onClick={() => void refreshBoardCores()} disabled={coresRefreshing || Boolean(installingCorePlatform)}>
                {coresRefreshing ? 'Refreshing…' : 'Refresh list'}
              </button>
            </div>

            <div className="board-manager-tabs" role="tablist" aria-label="Board core status">
              {(['installed', 'available', 'updates'] as const).map(tab => (
                <button
                  key={tab}
                  role="tab"
                  aria-selected={boardManagerTab === tab}
                  className={boardManagerTab === tab ? 'active' : ''}
                  onClick={() => setBoardManagerTab(tab)}
                >
                  {tab[0].toUpperCase() + tab.slice(1)}
                </button>
              ))}
            </div>

            <div className="board-manager-summary">
              <span>{installedCorePlatforms.length} installed core{installedCorePlatforms.length === 1 ? '' : 's'}</span>
              <span>Families shown: {BOARD_MANAGER_CORES.length}</span>
            </div>

            <div className="board-manager-core-list">
              {boardManagerTab === 'updates' ? (
                <p className="board-manager-empty">No update data is available from the current installed-core check.</p>
              ) : visibleBoardManagerCores.length ? visibleBoardManagerCores.map(core => {
                const installed = installedCorePlatforms.includes(core.platform);
                const expanded = expandedCorePlatform === core.platform;
                const version = installedCoreVersions[core.platform] ?? 'Installed';
                const installing = installingCorePlatform === core.platform;

                return (
                  <article className={`board-manager-core ${installed ? 'installed' : 'available'}`} key={core.platform}>
                    <div className="board-manager-core-main">
                      <button
                        type="button"
                        className="board-manager-core-heading"
                        onClick={() => setExpandedCorePlatform(expanded ? null : core.platform)}
                        aria-expanded={expanded}
                      >
                        <span className="board-manager-chevron">{expanded ? '▾' : '▸'}</span>
                        <span>
                          <strong>{core.family}</strong>
                          <small>{core.name} · {core.platform}</small>
                        </span>
                      </button>
                      <div className="board-manager-core-meta">
                        <span>Installed: {installed ? version : '—'}</span>
                        <span>Latest: CLI index</span>
                        <span>Download: {core.downloadSize}</span>
                      </div>
                    </div>
                    <div className="board-manager-core-actions">
                      {installed ? (
                        <button className="secondary" disabled={Boolean(installingCorePlatform)} onClick={() => void installSelectedBoardCore(core.platform)}>
                          {installing ? 'Updating…' : 'Update'}
                        </button>
                      ) : (
                        <button className="primary" disabled={Boolean(installingCorePlatform)} onClick={() => void installSelectedBoardCore(core.platform)}>
                          {installing ? 'Installing…' : 'Install'}
                        </button>
                      )}
                      <button className="secondary" disabled title="Core removal is not exposed by the current Arduino CLI server endpoint">Remove</button>
                    </div>
                    {installing ? <progress className="board-manager-progress" aria-label={`Installing ${core.name}`} /> : null}
                    {expanded ? (
                      <div className="board-manager-board-list">
                        {core.boards.map(board => <span key={board}>{board}</span>)}
                      </div>
                    ) : null}
                  </article>
                );
              }) : (
                <p className="board-manager-empty">
                  {boardManagerTab === 'installed' ? 'No installed core matches this search.' : 'All known board cores are installed.'}
                </p>
              )}
            </div>
          </section>
        </div>
      ) : null}

      {libraryManagerOpen ? (
        <div
          className="library-manager-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="library-manager-title"
        >
          <button
            className="library-manager-backdrop"
            aria-label="Close Library Manager"
            onClick={() => setLibraryManagerOpen(false)}
          />
          <section className="library-manager-dialog">
            <header className="library-manager-dialog-header">
              <div>
                <span>Arduino Library Manager</span>
                <h2 id="library-manager-title">Add project libraries</h2>
                <p>
                  Install a suggested dependency or enter any Arduino Library Manager package name.
                </p>
              </div>
              <button
                className="secondary"
                onClick={() => setLibraryManagerOpen(false)}
              >
                Close
              </button>
            </header>

            <div className="library-manager-summary">
              <span>Required by this project: {requiredLibraries.length}</span>
              <span>Installed: {installedLibraryNames.length}</span>
              <button
                className="secondary"
                onClick={() => void refreshLibraries()}
                disabled={librariesRefreshing}
              >
                {librariesRefreshing ? 'Refreshing' : 'Refresh list'}
              </button>
            </div>

            <div className="library-install-form library-install-form-dialog">
              <input
                value={customLibraryName}
                onChange={event => setCustomLibraryName(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    installCustomLibrary();
                  }
                }}
                placeholder="Search/install by name, e.g. ArduinoJson"
                aria-label="Arduino library name"
              />
              <button
                className="primary"
                onClick={installCustomLibrary}
                disabled={installingLibraryId !== null}
              >
                Install library
              </button>
              <button
                className="secondary"
                onClick={() => void searchLibraryCatalog()}
                disabled={librarySearchBusy}
              >
                {librarySearchBusy ? 'Searching' : 'Search catalog'}
              </button>
            </div>

            <div className="library-zip-import-row">
              <input
                ref={libraryZipInputRef}
                type="file"
                accept=".zip,application/zip,application/x-zip-compressed"
                hidden
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void installLibraryZip(file);
                }}
              />
              <button
                className="secondary"
                onClick={() => libraryZipInputRef.current?.click()}
                disabled={installingLibraryId !== null}
              >
                {installingLibraryId === 'zip-library'
                  ? 'Installing ZIP'
                  : 'Install Library ZIP'}
              </button>
              <span>Install a downloaded Arduino library archive (up to 25 MB).</span>
            </div>

            {librarySearchResults.length ? (
              <div className="library-manager-list" aria-label="Library catalog search results">
                {librarySearchResults.map(result => {
                  const library: LibraryRequirement = {
                    id: `search-${result.name.toLowerCase()}`,
                    displayName: result.name,
                    installName: result.name,
                    includes: [],
                    note: result.description || 'Arduino Library Manager result.'
                  };
                  const installed = libraryIsInstalled(library);

                  return (
                    <article className="library-manager-item" key={`search-${result.name}`}>
                      <div><strong>{result.name}</strong><p>{library.note}</p></div>
                      <button
                        className="secondary"
                        disabled={installingLibraryId !== null}
                        onClick={() => {
                          if (installed) {
                            void uninstallLibrary(library);
                          } else {
                            void installLibrary(library);
                          }
                        }}
                      >
                        {installingLibraryId === `remove-${library.id}`
                          ? 'Removing'
                          : installingLibraryId === library.id
                            ? 'Installing'
                            : installed
                              ? 'Remove'
                              : 'Install'}
                      </button>
                    </article>
                  );
                })}
              </div>
            ) : null}

            <div className="library-manager-list">
              {availableLibraries.map(library => {
                const installed = libraryIsInstalled(library);
                const required = requiredLibraries.some(
                  item => item.id === library.id
                );
                const removing = installingLibraryId === `remove-${library.id}`;

                return (
                  <article
                    className="library-manager-item"
                    key={`dialog-${library.id}`}
                  >
                    <div>
                      <div className="library-manager-item-title">
                        <strong>{library.displayName}</strong>
                        {required ? <span>Required</span> : null}
                      </div>
                      <p>{library.note}</p>
                    </div>
                    <button
                      className="secondary"
                      onClick={() => {
                        if (installed) {
                          void uninstallLibrary(library);
                        } else {
                          void installLibrary(library);
                        }
                      }}
                      disabled={
                        library.installable === false ||
                        installingLibraryId !== null
                      }
                    >
                      {library.installable === false
                        ? 'Included with board'
                        : removing
                          ? 'Removing...'
                        : installingLibraryId === library.id
                          ? 'Installing…'
                          : installed
                            ? 'Remove'
                            : 'Install'}
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
        </div>
      ) : null}
        </div>
      </section>
    </main>
      )}
    </div>
  );
}
