export type BoardProfile = {
  id: string;
  name: string;
  fqbnPrefix: string;
  digitalPins: string[];
  pwmPins: string[];
  analogPins: string[];
  i2cPins: string[];
  serialPins: string[];
  safePins: string[];
  cautionPins: string[];
  notes: string[];
};

export type SketchInsight = {
  level: 'info' | 'warning';
  message: string;
};

export const boardProfiles: BoardProfile[] = [
  {
    id: 'uno',
    name: 'Arduino Uno',
    fqbnPrefix: 'arduino:avr:uno',
    digitalPins: [
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
      '13'
    ],
    pwmPins: ['3', '5', '6', '9', '10', '11'],
    analogPins: ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'],
    i2cPins: ['A4 SDA', 'A5 SCL'],
    serialPins: ['0 RX', '1 TX'],
    safePins: ['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13'],
    cautionPins: ['0', '1'],
    notes: [
      'Pins 0 and 1 are used for USB serial communication.',
      'PWM output is available only on pins 3, 5, 6, 9, 10, and 11.',
      'The built-in LED is usually pin 13.'
    ]
  },
  {
    id: 'nano',
    name: 'Arduino Nano',
    fqbnPrefix: 'arduino:avr:nano',
    digitalPins: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13'],
    pwmPins: ['3', '5', '6', '9', '10', '11'],
    analogPins: ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'],
    i2cPins: ['A4 SDA', 'A5 SCL'],
    serialPins: ['0 RX', '1 TX'],
    safePins: ['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13'],
    cautionPins: ['0', '1'],
    notes: [
      'Pins 0 and 1 are used by USB serial communication.',
      'A6 and A7 are analog-input only on classic Nano boards.',
      'Choose the correct Nano processor/bootloader option before uploading.'
    ]
  },
  {
    id: 'mega',
    name: 'Arduino Mega 2560',
    fqbnPrefix: 'arduino:avr:mega',
    digitalPins: Array.from({ length: 54 }, (_, pin) => String(pin)),
    pwmPins: ['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '44', '45', '46'],
    analogPins: Array.from({ length: 16 }, (_, pin) => `A${pin}`),
    i2cPins: ['20 SDA', '21 SCL'],
    serialPins: ['0 RX0', '1 TX0', '14 TX3', '15 RX3', '16 TX2', '17 RX2', '18 TX1', '19 RX1'],
    safePins: Array.from({ length: 50 }, (_, pin) => String(pin + 2)),
    cautionPins: ['0', '1', '20', '21'],
    notes: [
      'Use pins 20 and 21 for I2C, not Uno pins A4 and A5.',
      'Pins 0 and 1 are shared with USB serial communication.',
      'The Mega has four hardware serial ports for larger projects.'
    ]
  },
  {
    id: 'esp32',
    name: 'ESP32 Dev Module',
    fqbnPrefix: 'esp32:esp32:',
    digitalPins: [
      '2',
      '4',
      '5',
      '12',
      '13',
      '14',
      '15',
      '16',
      '17',
      '18',
      '19',
      '21',
      '22',
      '23',
      '25',
      '26',
      '27',
      '32',
      '33',
      '34',
      '35',
      '36',
      '39'
    ],
    pwmPins: [
      '2',
      '4',
      '5',
      '12',
      '13',
      '14',
      '15',
      '16',
      '17',
      '18',
      '19',
      '21',
      '22',
      '23',
      '25',
      '26',
      '27',
      '32',
      '33'
    ],
    analogPins: ['32', '33', '34', '35', '36', '39'],
    i2cPins: ['21 SDA', '22 SCL'],
    serialPins: ['1 TX0', '3 RX0', '16 RX2', '17 TX2'],
    safePins: ['4', '5', '13', '14', '16', '17', '18', '19', '21', '22', '23', '25', '26', '27', '32', '33'],
    cautionPins: ['0', '2', '12', '15', '34', '35', '36', '39'],
    notes: [
      'Pins 34, 35, 36, and 39 are input-only.',
      'Pins 0, 2, 12, and 15 can affect boot mode on many ESP32 boards.',
      'Classic Arduino Servo.h may not work on ESP32 without an ESP32-compatible servo library.'
    ]
  },
  {
    id: 'esp32cam',
    name: 'ESP32-CAM AI Thinker',
    fqbnPrefix: 'esp32:esp32:esp32cam',
    digitalPins: ['0', '1', '2', '3', '4', '12', '13', '14', '15', '16'],
    pwmPins: ['2', '4', '12', '13', '14', '15', '16'],
    analogPins: ['12', '13', '14', '15'],
    i2cPins: ['custom SDA', 'custom SCL'],
    serialPins: ['1 TX0', '3 RX0'],
    safePins: ['2', '4', '12', '13', '14', '15', '16'],
    cautionPins: ['0', '1', '3', '4', '12', '15'],
    notes: [
      'GPIO 0 affects flash/upload mode on ESP32-CAM boards.',
      'GPIO 4 is often connected to the flash LED.',
      'Many ESP32-CAM pins are already used by the camera module.',
      'Camera capture and AI vision blocks should use an ESP32-CAM-specific template.'
    ]
  }
];

export function findBoardProfile(
  fqbn: string
): BoardProfile | undefined {
  return boardProfiles.find(profile =>
    fqbn.startsWith(profile.fqbnPrefix)
  );
}

export function boardIdForFqbn(
  fqbn: string
): string | undefined {
  return findBoardProfile(fqbn)?.id;
}

function uniqueMatches(
  code: string,
  pattern: RegExp
): string[] {
  return Array.from(
    new Set(
      Array.from(code.matchAll(pattern))
        .map(match => match[1])
        .filter(Boolean)
    )
  );
}

export function analyzeSketch(
  code: string,
  fqbn: string
): SketchInsight[] {
  const profile = findBoardProfile(fqbn);

  if (!profile) {
    return [
      {
        level: 'info',
        message: 'Custom board selected. Pin validation is limited until a board profile is added.'
      }
    ];
  }

  const insights: SketchInsight[] = [];

  const digitalPins = uniqueMatches(
    code,
    /\b(?:pinMode|digitalWrite|digitalRead|tone|noTone|analogWrite)\s*\(\s*(\d+)/g
  );

  const analogPins = uniqueMatches(
    code,
    /\banalogRead\s*\(\s*([A-Za-z0-9]+)/g
  );

  for (const pin of digitalPins) {
    if (!profile.digitalPins.includes(pin)) {
      insights.push({
        level: 'warning',
        message: `Pin ${pin} is not listed as a normal digital pin for ${profile.name}.`
      });
    }

    if (profile.cautionPins.includes(pin)) {
      insights.push({
        level: 'warning',
        message: `Pin ${pin} needs caution on ${profile.name}. Check the board notes before uploading.`
      });
    }
  }

  const pwmPins = uniqueMatches(
    code,
    /\banalogWrite\s*\(\s*(\d+)/g
  );

  for (const pin of pwmPins) {
    if (!profile.pwmPins.includes(pin)) {
      insights.push({
        level: 'warning',
        message: `Pin ${pin} is not a recommended PWM pin for ${profile.name}.`
      });
    }
  }

  for (const pin of analogPins) {
    const normalizedPin = pin.toUpperCase();

    if (!profile.analogPins.includes(normalizedPin)) {
      insights.push({
        level: 'warning',
        message: `Analog pin ${pin} is not in the ${profile.name} analog pin list.`
      });
    }
  }

  if (
    profile.id === 'esp32' &&
    code.includes('#include <Servo.h>')
  ) {
    insights.push({
      level: 'warning',
      message: 'Servo blocks on ESP32 may require an ESP32-compatible servo library instead of classic Servo.h.'
    });
  }

  if (
    code.includes('#include <AFMotor.h>') &&
    profile.id !== 'uno'
  ) {
    insights.push({
      level: 'warning',
      message: 'AFMotor shield projects are mainly intended for Arduino Uno-style motor shield builds.'
    });
  }

  if (code.includes('pulseIn(')) {
    insights.push({
      level: 'info',
      message: 'Ultrasonic echo pins should use 5V-safe wiring or level shifting when needed.'
    });
  }

  if (
    code.includes('#include <WiFi.h>') &&
    !profile.id.startsWith('esp32')
  ) {
    insights.push({
      level: 'warning',
      message: 'WiFi.h networking blocks are intended for ESP32 boards, not Arduino Uno.'
    });
  }

  if (
    code.includes('#include <Adafruit_NeoPixel.h>')
  ) {
    insights.push({
      level: 'info',
      message: 'NeoPixel projects need enough current supply and a suitable data pin.'
    });
  }

  if (
    code.includes('#include <Wire.h>')
  ) {
    insights.push({
      level: 'info',
      message: `I2C projects should prefer the ${profile.name} I2C pair: ${profile.i2cPins.join(', ')}.`
    });
  }

  if (
    code.includes('Serial.begin(') &&
    (digitalPins.includes('0') || digitalPins.includes('1'))
  ) {
    insights.push({
      level: 'warning',
      message: 'Pins 0 and 1 are active while Serial is also used. Upload and monitor flow may conflict.'
    });
  }

  if (
    code.includes('esp_camera.h') &&
    profile.id !== 'esp32cam'
  ) {
    insights.push({
      level: 'warning',
      message: 'ESP32-CAM camera blocks are intended for the ESP32-CAM AI Thinker board profile.'
    });
  }

  if (
    code.includes('touchRead(') &&
    !profile.id.startsWith('esp32')
  ) {
    insights.push({
      level: 'warning',
      message: 'Touch sensor blocks are intended for ESP32-class boards, not Arduino Uno.'
    });
  }

  if (
    (code.includes('esp_deep_sleep_start(') ||
      code.includes('esp_sleep_enable_timer_wakeup(')) &&
    !profile.id.startsWith('esp32')
  ) {
    insights.push({
      level: 'warning',
      message: 'Deep sleep blocks are intended for ESP32 boards.'
    });
  }

  if (
    profile.id === 'esp32cam' &&
    digitalPins.some(pin => ['0', '4', '12', '15'].includes(pin))
  ) {
    insights.push({
      level: 'warning',
      message: 'This ESP32-CAM sketch uses camera-adjacent or boot-sensitive pins. Recheck the board notes before wiring.'
    });
  }

  const servoPins = uniqueMatches(
    code,
    /\.attach\s*\(\s*([A-Za-z0-9_]+)\s*\)/g
  );

  for (const pin of servoPins) {
    if (
      /^\d+$/.test(pin) &&
      !profile.pwmPins.includes(pin)
    ) {
      insights.push({
        level: 'warning',
        message: `Servo attach uses pin ${pin}, which is not in the preferred PWM list for ${profile.name}.`
      });
    }
  }

  if (!insights.length) {
    insights.push({
      level: 'info',
      message: `Sketch looks compatible with the ${profile.name} starter profile.`
    });
  }

  return insights;
}
