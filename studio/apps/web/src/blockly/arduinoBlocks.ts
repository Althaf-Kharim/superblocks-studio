import * as Blockly from 'blockly';

let registered = false;

const digitalPinOptions = [
  ['D0 / RX', '0'],
  ['D1 / TX', '1'],
  ['D2', '2'],
  ['D3 / PWM', '3'],
  ['D4', '4'],
  ['D5 / PWM', '5'],
  ['D6 / PWM', '6'],
  ['D7', '7'],
  ['D8', '8'],
  ['D9 / PWM', '9'],
  ['D10 / PWM', '10'],
  ['D11 / PWM', '11'],
  ['D12', '12'],
  ['D13 / LED', '13'],
  ['ESP32 GPIO14', '14'],
  ['ESP32 GPIO15', '15'],
  ['ESP32 GPIO16', '16'],
  ['ESP32 GPIO17', '17'],
  ['ESP32 GPIO18', '18'],
  ['ESP32 GPIO19', '19'],
  ['ESP32 GPIO21 / SDA', '21'],
  ['ESP32 GPIO22 / SCL', '22'],
  ['ESP32 GPIO23', '23'],
  ['ESP32 GPIO25', '25'],
  ['ESP32 GPIO26', '26'],
  ['ESP32 GPIO27', '27'],
  ['ESP32 GPIO32 / ADC', '32'],
  ['ESP32 GPIO33 / ADC', '33'],
  ['ESP32 GPIO34 / ADC input', '34'],
  ['ESP32 GPIO35 / ADC input', '35'],
  ['ESP32 GPIO36 / ADC input', '36'],
  ['ESP32 GPIO39 / ADC input', '39']
];

const pwmPinOptions = [
  ['D3 / Uno PWM', '3'],
  ['D5 / Uno PWM', '5'],
  ['D6 / Uno PWM', '6'],
  ['D9 / Uno PWM', '9'],
  ['D10 / Uno PWM', '10'],
  ['D11 / Uno PWM', '11'],
  ['ESP32 GPIO4', '4'],
  ['ESP32 GPIO13', '13'],
  ['ESP32 GPIO14', '14'],
  ['ESP32 GPIO16', '16'],
  ['ESP32 GPIO17', '17'],
  ['ESP32 GPIO18', '18'],
  ['ESP32 GPIO19', '19'],
  ['ESP32 GPIO21', '21'],
  ['ESP32 GPIO22', '22'],
  ['ESP32 GPIO23', '23'],
  ['ESP32 GPIO25', '25'],
  ['ESP32 GPIO26', '26'],
  ['ESP32 GPIO27', '27'],
  ['ESP32 GPIO32', '32'],
  ['ESP32 GPIO33', '33']
];

const analogPinOptions = [
  ['Uno A0', 'A0'],
  ['Uno A1', 'A1'],
  ['Uno A2', 'A2'],
  ['Uno A3', 'A3'],
  ['Uno A4', 'A4'],
  ['Uno A5', 'A5'],
  ['ESP32 GPIO32', '32'],
  ['ESP32 GPIO33', '33'],
  ['ESP32 GPIO34', '34'],
  ['ESP32 GPIO35', '35'],
  ['ESP32 GPIO36', '36'],
  ['ESP32 GPIO39', '39']
];

const pinModeOptions = [
  ...digitalPinOptions,
  ...analogPinOptions.filter(([, value]) =>
    /^A\d+$/.test(value)
  )
];

const dhtTypeOptions = [
  ['DHT11', 'DHT11'],
  ['DHT22', 'DHT22']
];

const dhtReadOptions = [
  ['temperature C', 'TEMP_C'],
  ['humidity %', 'HUMIDITY']
];

const motorDirectionOptions = [
  ['forward', 'FORWARD'],
  ['backward', 'BACKWARD'],
  ['stop', 'STOP']
];

const afMotorPortOptions = [
  ['M1', '1'],
  ['M2', '2'],
  ['M3', '3'],
  ['M4', '4']
];

const robotActionOptions = [
  ['move forward', 'FORWARD'],
  ['stop', 'STOP'],
  ['turn left', 'LEFT'],
  ['turn right', 'RIGHT']
];

const pulseStateOptions = [
  ['HIGH pulse', 'HIGH'],
  ['LOW pulse', 'LOW']
];

const noteFrequencyOptions = [
  ['C4', '262'],
  ['D4', '294'],
  ['E4', '330'],
  ['F4', '349'],
  ['G4', '392'],
  ['A4', '440'],
  ['B4', '494'],
  ['C5', '523']
];

const textCaseOptions = [
  ['UPPERCASE', 'UPPER'],
  ['lowercase', 'LOWER']
];

const trimModeOptions = [
  ['trim spaces', 'TRIM'],
  ['left trim', 'LEFT'],
  ['right trim', 'RIGHT']
];

const neopixelPatternOptions = [
  ['all pixels', 'ALL'],
  ['wipe once', 'WIPE'],
  ['rainbow placeholder', 'RAINBOW']
];

const frameSizeOptions = [
  ['QQVGA 160x120', 'FRAMESIZE_QQVGA'],
  ['QVGA 320x240', 'FRAMESIZE_QVGA'],
  ['VGA 640x480', 'FRAMESIZE_VGA'],
  ['SVGA 800x600', 'FRAMESIZE_SVGA']
];

const stepperStyleOptions = [
  ['FULL4WIRE', 'FULL4WIRE'],
  ['HALF4WIRE', 'HALF4WIRE']
];

const interruptModeOptions = [
  ['RISING (low to high)', 'RISING'],
  ['FALLING (high to low)', 'FALLING'],
  ['CHANGE (any change)', 'CHANGE'],
  ['LOW (while low)', 'LOW']
];

const keypadKeyOptions = [
  ['1', '1'],
  ['2', '2'],
  ['3', '3'],
  ['4', '4'],
  ['5', '5'],
  ['6', '6'],
  ['7', '7'],
  ['8', '8'],
  ['9', '9'],
  ['0', '0'],
  ['*', '*'],
  ['#', '#'],
  ['A', 'A'],
  ['B', 'B'],
  ['C', 'C'],
  ['D', 'D']
];

const rtcPartOptions = [
  ['hour (0-23)', 'HOUR'],
  ['minute (0-59)', 'MINUTE'],
  ['second (0-59)', 'SECOND'],
  ['day of month', 'DAY'],
  ['month (1-12)', 'MONTH'],
  ['year', 'YEAR']
];

const oledColorOptions = [
  ['white', 'SSD1306_WHITE'],
  ['black (erase)', 'SSD1306_BLACK'],
  ['inverse', 'SSD1306_INVERSE']
];

const esp32AdcPinOptions = [
  ['ESP32 GPIO32', '32'],
  ['ESP32 GPIO33', '33'],
  ['ESP32 GPIO34', '34'],
  ['ESP32 GPIO35', '35'],
  ['ESP32 GPIO36', '36'],
  ['ESP32 GPIO39', '39']
];

const esp32AdcAttenOptions = [
  ['0 dB (0-1.1V)', 'ADC_0db'],
  ['2.5 dB (0-1.5V)', 'ADC_2_5db'],
  ['6 dB (0-2.2V)', 'ADC_6db'],
  ['11 dB (0-3.3V, full range)', 'ADC_11db']
];

export function registerArduinoBlocks(): void {
  if (registered) return;

  registered = true;

  Blockly.common.defineBlocksWithJsonArray([
    {
      type: 'arduino_setup',
      message0: 'when board starts',
      message1: '%1',
      args1: [
        {
          type: 'input_statement',
          name: 'DO'
        }
      ],
      colour: 225,
      tooltip: 'Runs once when the board starts.'
    },

    {
      type: 'arduino_loop',
      message0: 'repeat forever',
      message1: '%1',
      args1: [
        {
          type: 'input_statement',
          name: 'DO'
        }
      ],
      colour: 120,
      tooltip: 'Runs repeatedly while the board is powered.'
    },

    {
      type: 'arduino_pin_mode',
      message0: 'set pin %1 mode %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: pinModeOptions
        },
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['OUTPUT', 'OUTPUT'],
            ['INPUT', 'INPUT'],
            ['INPUT_PULLUP', 'INPUT_PULLUP']
          ]
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 20
    },

    {
      type: 'arduino_digital_write',
      message0: 'set digital pin %1 %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['HIGH', 'HIGH'],
            ['LOW', 'LOW']
          ]
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 20
    },

    {
      type: 'arduino_digital_read',
      message0: 'digital read pin %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        }
      ],
      output: 'Number',
      colour: 20
    },

    {
      type: 'arduino_pin_state',
      message0: 'digital pin %1 is %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['HIGH', 'HIGH'],
            ['LOW', 'LOW']
          ]
        }
      ],
      output: 'Boolean',
      colour: 20
    },

    {
      type: 'arduino_analog_read',
      message0: 'analog read pin %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: analogPinOptions
        }
      ],
      output: 'Number',
      colour: 20,
      tooltip: 'Reads an analog sensor value.'
    },

    {
      type: 'arduino_flame_read',
      message0: 'flame sensor value pin %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: analogPinOptions
        }
      ],
      output: 'Number',
      colour: 190,
      tooltip: 'Reads a flame sensor analog value.'
    },

    {
      type: 'arduino_sound_sensor_read',
      message0: 'sound sensor value pin %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: analogPinOptions
        }
      ],
      output: 'Number',
      colour: 190,
      tooltip: 'Reads a sound sensor analog value.'
    },

    {
      type: 'arduino_water_level_read',
      message0: 'water level sensor pin %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: analogPinOptions
        }
      ],
      output: 'Number',
      colour: 190,
      tooltip: 'Reads a water level sensor analog value.'
    },

    {
      type: 'arduino_pwm_write',
      message0: 'set PWM pin %1 to %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: pwmPinOptions
        },
        {
          type: 'input_value',
          name: 'VALUE',
          check: 'Number'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 20,
      tooltip: 'Writes a PWM value from 0 to 255.'
    },

    {
      type: 'arduino_pulse_in',
      message0: 'measure %1 on pin %2 timeout %3 us',
      args0: [
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: pulseStateOptions
        },
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        },
        {
          type: 'field_number',
          name: 'TIMEOUT',
          value: 30000,
          min: 1,
          max: 1000000,
          precision: 1
        }
      ],
      output: 'Number',
      colour: 20,
      tooltip: 'Measures a HIGH or LOW pulse duration on a digital pin.'
    },

    {
      type: 'arduino_led_builtin',
      message0: 'set built-in LED %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['ON', 'HIGH'],
            ['OFF', 'LOW']
          ]
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 35,
      tooltip: 'Turns the built-in LED on or off.'
    },

    {
      type: 'arduino_blink_pin',
      message0: 'blink pin %1 on %2 ms off %3 ms',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        },
        {
          type: 'field_number',
          name: 'ON_MS',
          value: 500,
          min: 0,
          max: 600000,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'OFF_MS',
          value: 500,
          min: 0,
          max: 600000,
          precision: 1
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 35,
      tooltip: 'Blinks a digital output pin.'
    },

    {
      type: 'arduino_button_pressed',
      message0: 'button on pin %1 is pressed',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        }
      ],
      output: 'Boolean',
      colour: 35,
      tooltip: 'Checks a pull-up button. Pressed means the pin reads LOW.'
    },

    {
      type: 'arduino_buzzer_tone',
      message0: 'play tone pin %1 frequency %2 Hz for %3 ms',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        },
        {
          type: 'input_value',
          name: 'FREQUENCY',
          check: 'Number'
        },
        {
          type: 'field_number',
          name: 'DURATION',
          value: 200,
          min: 0,
          max: 600000,
          precision: 1
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 45,
      tooltip: 'Plays a tone on a piezo buzzer.'
    },

    {
      type: 'arduino_buzzer_stop',
      message0: 'stop tone pin %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 45,
      tooltip: 'Stops sound on a buzzer pin.'
    },

    {
      type: 'arduino_buzzer_note',
      message0: 'play note %1 on pin %2 for %3 ms',
      args0: [
        {
          type: 'field_dropdown',
          name: 'NOTE',
          options: noteFrequencyOptions
        },
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        },
        {
          type: 'field_number',
          name: 'DURATION',
          value: 250,
          min: 0,
          max: 600000,
          precision: 1
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 45,
      tooltip: 'Plays one named note for simple melodies and buzzer activities.'
    },

    {
      type: 'arduino_servo_write_pin',
      message0: 'move servo pin %1 to %2 degrees',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: pwmPinOptions
        },
        {
          type: 'input_value',
          name: 'ANGLE',
          check: 'Number'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 170,
      tooltip: 'Attaches and moves a servo motor.'
    },

    {
      type: 'arduino_servo_attach_pin',
      message0: 'attach servo %1 to pin %2',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'myServo'
        },
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: pwmPinOptions
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 170,
      tooltip: 'Attaches one named servo to a pin for round-trip projects.'
    },

    {
      type: 'arduino_servo_write_named',
      message0: 'move servo %1 on pin %2 to %3 degrees',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'myServo'
        },
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: pwmPinOptions
        },
        {
          type: 'input_value',
          name: 'ANGLE',
          check: 'Number'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 170,
      tooltip: 'Moves a servo that was attached with a named servo block.'
    },

    {
      type: 'arduino_servo_sweep',
      message0: 'sweep servo pin %1 from %2 to %3 by %4 wait %5 ms',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: pwmPinOptions
        },
        {
          type: 'field_number',
          name: 'FROM',
          value: 60,
          min: 0,
          max: 180,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'TO',
          value: 120,
          min: 0,
          max: 180,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'STEP',
          value: 5,
          min: 1,
          max: 90,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'DELAY',
          value: 100,
          min: 1,
          max: 5000,
          precision: 1
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 170,
      tooltip: 'Sweeps a servo between two angles.'
    },

    {
      type: 'arduino_ultrasonic_cm',
      message0: 'ultrasonic distance trig %1 echo %2 cm',
      args0: [
        {
          type: 'field_dropdown',
          name: 'TRIG',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'ECHO',
          options: digitalPinOptions
        }
      ],
      output: 'Number',
      colour: 190,
      tooltip: 'Reads HC-SR04 style ultrasonic distance in centimeters.'
    },

    {
      type: 'arduino_analog_threshold',
      message0: 'analog pin %1 is above %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: analogPinOptions
        },
        {
          type: 'input_value',
          name: 'VALUE',
          check: 'Number'
        }
      ],
      output: 'Boolean',
      colour: 190,
      tooltip: 'Compares an analog sensor reading with a threshold.'
    },

    {
      type: 'arduino_dht_read',
      message0: 'DHT pin %1 type %2 read %3',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'TYPE',
          options: dhtTypeOptions
        },
        {
          type: 'field_dropdown',
          name: 'READING',
          options: dhtReadOptions
        }
      ],
      output: 'Number',
      colour: 190,
      tooltip: 'Reads temperature or humidity from a DHT11/DHT22 sensor.'
    },

    {
      type: 'arduino_pir_motion',
      message0: 'motion detected on pin %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        }
      ],
      output: 'Boolean',
      colour: 190,
      tooltip: 'Reads a PIR motion sensor. HIGH usually means motion.'
    },

    {
      type: 'arduino_touch_read',
      message0: 'touch read pin %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: [
            ['ESP32 GPIO4', '4'],
            ['ESP32 GPIO12', '12'],
            ['ESP32 GPIO13', '13'],
            ['ESP32 GPIO14', '14'],
            ['ESP32 GPIO15', '15'],
            ['ESP32 GPIO27', '27'],
            ['ESP32 GPIO32', '32'],
            ['ESP32 GPIO33', '33']
          ]
        }
      ],
      output: 'Number',
      colour: 190,
      tooltip: 'Reads an ESP32 touch pin value.'
    },

    {
      type: 'arduino_ldr_read',
      message0: 'LDR light value pin %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: analogPinOptions
        }
      ],
      output: 'Number',
      colour: 190,
      tooltip: 'Reads an LDR or photoresistor value.'
    },

    {
      type: 'arduino_soil_moisture_read',
      message0: 'soil moisture value pin %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: analogPinOptions
        }
      ],
      output: 'Number',
      colour: 190,
      tooltip: 'Reads a soil moisture sensor value.'
    },

    {
      type: 'arduino_rain_sensor_read',
      message0: 'rain sensor value pin %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: analogPinOptions
        }
      ],
      output: 'Number',
      colour: 190,
      tooltip: 'Reads a rain or water sensor value.'
    },

    {
      type: 'arduino_gas_sensor_read',
      message0: 'gas sensor value pin %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: analogPinOptions
        }
      ],
      output: 'Number',
      colour: 190,
      tooltip: 'Reads an MQ-style gas sensor value.'
    },

    {
      type: 'arduino_ir_sensor_detected',
      message0: 'IR sensor on pin %1 detects object',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        }
      ],
      output: 'Boolean',
      colour: 190,
      tooltip: 'Checks an IR obstacle sensor. LOW usually means an object is detected.'
    },

    {
      type: 'arduino_line_follower_detected',
      message0: 'line follower pin %1 reads %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['LOW', 'LOW'],
            ['HIGH', 'HIGH']
          ]
        }
      ],
      output: 'Boolean',
      colour: 190,
      tooltip: 'Checks a line follower or line tracking sensor.'
    },

    {
      type: 'arduino_relay_set',
      message0: 'set relay pin %1 %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['ON', 'HIGH'],
            ['OFF', 'LOW']
          ]
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 10,
      tooltip: 'Controls a relay module.'
    },

    {
      type: 'arduino_motor_l298n',
      message0: 'L298N motor IN1 %1 IN2 %2 speed pin %3 direction %4 speed %5',
      args0: [
        {
          type: 'field_dropdown',
          name: 'IN1',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'IN2',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'ENA',
          options: pwmPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'DIR',
          options: motorDirectionOptions
        },
        {
          type: 'input_value',
          name: 'SPEED',
          check: 'Number'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 10,
      tooltip: 'Controls one DC motor through an L298N motor driver.'
    },

    {
      type: 'arduino_robot_car_config',
      message0: 'configure robot car servo %1 trig %2 echo %3 speed %4',
      args0: [
        {
          type: 'field_dropdown',
          name: 'SERVO_PIN',
          options: pwmPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'TRIG_PIN',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'ECHO_PIN',
          options: digitalPinOptions
        },
        {
          type: 'input_value',
          name: 'SPEED',
          check: 'Number'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 15,
      tooltip: 'Sets up a 4-motor obstacle-avoidance robot with servo scan and ultrasonic distance.'
    },

    {
      type: 'arduino_robot_action',
      message0: 'robot car %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'ACTION',
          options: robotActionOptions
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 15,
      tooltip: 'Runs one standard robot car movement action.'
    },

    {
      type: 'arduino_robot_action_timed',
      message0: 'robot car %1 speed %2 for %3 ms then brake %4',
      args0: [
        {
          type: 'field_dropdown',
          name: 'ACTION',
          options: robotActionOptions
        },
        {
          type: 'input_value',
          name: 'SPEED'
        },
        {
          type: 'input_value',
          name: 'DURATION'
        },
        {
          type: 'field_dropdown',
          name: 'BRAKE',
          options: [
            ['YES', 'YES'],
            ['NO', 'NO']
          ]
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 15,
      tooltip: 'Runs one robot movement for a duration and optionally stops.'
    },

    {
      type: 'arduino_robot_distance',
      message0: 'robot ultrasonic distance cm',
      output: 'Number',
      colour: 190,
      tooltip: 'Reads the configured robot car ultrasonic distance in centimeters.'
    },

    {
      type: 'arduino_afmotor_declare',
      message0: 'motor shield motor %1 on port %2',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'motor1'
        },
        {
          type: 'field_dropdown',
          name: 'PORT',
          options: afMotorPortOptions
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 15,
      tooltip: 'Declares one AFMotor DC motor object for Arduino motor shield projects.'
    },

    {
      type: 'arduino_motor_bts7960',
      message0: 'BTS7960 LPWM %1 RPWM %2 direction %3 speed %4',
      args0: [
        {
          type: 'field_dropdown',
          name: 'LPWM',
          options: pwmPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'RPWM',
          options: pwmPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'DIRECTION',
          options: motorDirectionOptions
        },
        {
          type: 'input_value',
          name: 'SPEED'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 15,
      tooltip: 'Controls one BTS7960 motor driver.'
    },

    {
      type: 'arduino_stepper_move',
      message0: 'stepper pins %1 %2 %3 %4 steps %5 speed %6 rpm',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN1',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'PIN2',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'PIN3',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'PIN4',
          options: digitalPinOptions
        },
        {
          type: 'input_value',
          name: 'STEPS'
        },
        {
          type: 'input_value',
          name: 'RPM'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 15,
      tooltip: 'Moves a 4-wire stepper motor.'
    },

    {
      type: 'arduino_pan_tilt_servo',
      message0: 'pan servo %1 to %2 tilt servo %3 to %4',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PAN_PIN',
          options: pwmPinOptions
        },
        {
          type: 'input_value',
          name: 'PAN_ANGLE'
        },
        {
          type: 'field_dropdown',
          name: 'TILT_PIN',
          options: pwmPinOptions
        },
        {
          type: 'input_value',
          name: 'TILT_ANGLE'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 15,
      tooltip: 'Moves a pan-tilt servo pair together.'
    },

    {
      type: 'arduino_define_alias',
      message0: 'define %1 as %2',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'trigPin'
        },
        {
          type: 'field_input',
          name: 'VALUE',
          text: '9'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 15,
      tooltip: 'Keeps one Arduino alias or constant such as #define trigPin 9.'
    },

    {
      type: 'arduino_rgb_led',
      message0: 'set RGB LED red pin %1 green pin %2 blue pin %3 to R %4 G %5 B %6',
      args0: [
        {
          type: 'field_dropdown',
          name: 'RED_PIN',
          options: pwmPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'GREEN_PIN',
          options: pwmPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'BLUE_PIN',
          options: pwmPinOptions
        },
        {
          type: 'input_value',
          name: 'RED',
          check: 'Number'
        },
        {
          type: 'input_value',
          name: 'GREEN',
          check: 'Number'
        },
        {
          type: 'input_value',
          name: 'BLUE',
          check: 'Number'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 35,
      tooltip: 'Sets a 3-pin RGB LED using PWM values from 0 to 255.'
    },

    {
      type: 'arduino_led_set_pin',
      message0: 'set LED pin %1 %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['ON', 'HIGH'],
            ['OFF', 'LOW']
          ]
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 35,
      tooltip: 'Turns an LED on or off on a chosen pin.'
    },

    {
      type: 'arduino_temperature_sensor_read',
      message0: 'temperature sensor on pin %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: analogPinOptions
        }
      ],
      output: 'Number',
      colour: 190,
      tooltip: 'Reads an analog temperature sensor such as LM35-style classroom modules.'
    },

    {
      type: 'arduino_state_constant',
      message0: '%1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['HIGH', 'HIGH'],
            ['LOW', 'LOW']
          ]
        }
      ],
      output: 'String',
      colour: 135,
      tooltip: 'Named digital state value for comparisons and simple classroom logic.'
    },

    {
      type: 'arduino_comment_title',
      message0: 'title block comment %1',
      args0: [
        {
          type: 'field_input',
          name: 'TEXT',
          text: 'describe your code here'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 0,
      tooltip: 'Adds a big section comment to generated code.'
    },

    {
      type: 'arduino_comment_line',
      message0: 'comment %1',
      args0: [
        {
          type: 'field_input',
          name: 'TEXT',
          text: 'helpful single-line comment here'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 0,
      tooltip: 'Adds a simple single-line comment to generated code.'
    },

    {
      type: 'arduino_blynk_write',
      message0: 'Blynk when virtual pin %1 receives value',
      args0: [
        { type: 'field_dropdown', name: 'PIN', options: [['V0', 'V0'], ['V1', 'V1'], ['V2', 'V2'], ['V3', 'V3'], ['V4', 'V4'], ['V5', 'V5']] }
      ],
      message1: '%1',
      args1: [{ type: 'input_statement', name: 'DO' }],
      colour: 200,
      tooltip: 'Runs when Blynk sends a value to this virtual pin. Arduino/ESP32 only.'
    },
    {
      type: 'arduino_function_definition_void',
      message0: 'function %1 args %2',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'helperFunction'
        },
        {
          type: 'field_input',
          name: 'ARGS',
          text: ''
        }
      ],
      message1: '%1',
      args1: [
        {
          type: 'input_statement',
          name: 'DO'
        }
      ],
      colour: 265,
      tooltip: 'Defines one reusable helper function for classroom projects.'
    },

    {
      type: 'arduino_function_definition_value',
      message0: 'function %1 args %2 returns',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'sensorHelper'
        },
        {
          type: 'field_input',
          name: 'ARGS',
          text: ''
        }
      ],
      message1: '%1',
      args1: [
        {
          type: 'input_statement',
          name: 'DO'
        }
      ],
      message2: 'return %1',
      args2: [
        {
          type: 'input_value',
          name: 'RETURN'
        }
      ],
      colour: 265,
      tooltip: 'Defines one reusable helper function that returns a value.'
    },

    {
      type: 'arduino_function_call_statement',
      message0: 'call function %1 args %2',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'helperFunction'
        },
        {
          type: 'field_input',
          name: 'ARGS',
          text: ''
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 265,
      tooltip: 'Calls one helper function that performs an action. Keep arguments exactly as needed.'
    },

    {
      type: 'arduino_function_call_value',
      message0: 'function result %1 args %2',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'sensorHelper'
        },
        {
          type: 'field_input',
          name: 'ARGS',
          text: ''
        }
      ],
      output: null,
      colour: 265,
      tooltip: 'Calls one helper function that returns a value. Keep arguments exactly as needed.'
    },

    {
      type: 'arduino_text',
      message0: 'text %1',
      args0: [
        {
          type: 'field_input',
          name: 'TEXT',
          text: 'Hello'
        }
      ],
      output: 'String',
      colour: 285,
      tooltip: 'Text value for display and serial blocks.'
    },

    {
      type: 'arduino_text_contains',
      message0: 'text %1 contains %2',
      args0: [
        {
          type: 'input_value',
          name: 'TEXT'
        },
        {
          type: 'input_value',
          name: 'PART'
        }
      ],
      output: 'Boolean',
      colour: 285,
      tooltip: 'Checks whether one text value includes another.'
    },

    {
      type: 'arduino_text_startswith',
      message0: 'text %1 starts with %2',
      args0: [
        {
          type: 'input_value',
          name: 'TEXT'
        },
        {
          type: 'input_value',
          name: 'PART'
        }
      ],
      output: 'Boolean',
      colour: 285,
      tooltip: 'Checks the beginning of a text value.'
    },

    {
      type: 'arduino_text_endswith',
      message0: 'text %1 ends with %2',
      args0: [
        {
          type: 'input_value',
          name: 'TEXT'
        },
        {
          type: 'input_value',
          name: 'PART'
        }
      ],
      output: 'Boolean',
      colour: 285,
      tooltip: 'Checks the ending of a text value.'
    },

    {
      type: 'arduino_text_replace',
      message0: 'in text %1 replace %2 with %3',
      args0: [
        {
          type: 'input_value',
          name: 'TEXT'
        },
        {
          type: 'input_value',
          name: 'FROM'
        },
        {
          type: 'input_value',
          name: 'TO'
        }
      ],
      output: 'String',
      colour: 285,
      tooltip: 'Replaces matching text.'
    },

    {
      type: 'arduino_text_change_case',
      message0: 'make text %1 %2',
      args0: [
        {
          type: 'input_value',
          name: 'TEXT'
        },
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: textCaseOptions
        }
      ],
      output: 'String',
      colour: 285,
      tooltip: 'Changes a text value to uppercase or lowercase.'
    },

    {
      type: 'arduino_text_trim',
      message0: '%1 text %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: trimModeOptions
        },
        {
          type: 'input_value',
          name: 'TEXT'
        }
      ],
      output: 'String',
      colour: 285,
      tooltip: 'Removes extra spaces from the start or end of text.'
    },

    {
      type: 'arduino_text_char_at',
      message0: 'character %1 of text %2',
      args0: [
        {
          type: 'input_value',
          name: 'INDEX'
        },
        {
          type: 'input_value',
          name: 'TEXT'
        }
      ],
      output: 'String',
      colour: 285,
      tooltip: 'Gets one character from text using a zero-based position.'
    },

    {
      type: 'arduino_text_index_of',
      message0: 'in text %1 find %2',
      args0: [
        {
          type: 'input_value',
          name: 'TEXT'
        },
        {
          type: 'input_value',
          name: 'PART'
        }
      ],
      output: 'Number',
      colour: 285,
      tooltip: 'Finds the first matching position in text. Returns -1 if not found.'
    },

    {
      type: 'arduino_text_to_number',
      message0: 'number from text %1',
      args0: [
        {
          type: 'input_value',
          name: 'TEXT'
        }
      ],
      output: 'Number',
      colour: 285,
      tooltip: 'Converts text like 42 into a number.'
    },

    {
      type: 'arduino_number_to_text',
      message0: 'text from value %1',
      args0: [
        {
          type: 'input_value',
          name: 'VALUE'
        }
      ],
      output: 'String',
      colour: 285,
      tooltip: 'Converts a number or value into text.'
    },

    {
      type: 'arduino_json_get_text',
      message0: 'JSON field %1 from %2',
      args0: [
        {
          type: 'field_input',
          name: 'KEY',
          text: 'answer'
        },
        {
          type: 'input_value',
          name: 'JSON'
        }
      ],
      output: 'String',
      colour: 210,
      tooltip: 'Reads one text field from a JSON response.'
    },

    {
      type: 'arduino_json_get_number',
      message0: 'JSON number %1 from %2',
      args0: [
        {
          type: 'field_input',
          name: 'KEY',
          text: 'score'
        },
        {
          type: 'input_value',
          name: 'JSON'
        }
      ],
      output: 'Number',
      colour: 210,
      tooltip: 'Reads one numeric field from a JSON response.'
    },

    {
      type: 'arduino_storage_set',
      message0: 'save setting %1 as %2',
      args0: [
        {
          type: 'field_input',
          name: 'KEY',
          text: 'wifiName'
        },
        {
          type: 'input_value',
          name: 'VALUE'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 230,
      tooltip: 'Stores one text value in board preferences on ESP32.'
    },

    {
      type: 'arduino_storage_get',
      message0: 'saved setting %1 default %2',
      args0: [
        {
          type: 'field_input',
          name: 'KEY',
          text: 'wifiName'
        },
        {
          type: 'input_value',
          name: 'DEFAULT'
        }
      ],
      output: 'String',
      colour: 230,
      tooltip: 'Loads one text value from board preferences on ESP32.'
    },

    {
      type: 'arduino_lcd_set_cursor',
      message0: 'LCD I2C address %1 set cursor row %2 column %3',
      args0: [
        {
          type: 'field_input',
          name: 'ADDRESS',
          text: '0x27'
        },
        {
          type: 'field_number',
          name: 'ROW',
          value: 0,
          min: 0,
          max: 3,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'COL',
          value: 0,
          min: 0,
          max: 39,
          precision: 1
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285,
      tooltip: 'Moves the LCD cursor without printing.'
    },

    {
      type: 'arduino_lcd_clear_row',
      message0: 'LCD I2C address %1 clear row %2 width %3',
      args0: [
        {
          type: 'field_input',
          name: 'ADDRESS',
          text: '0x27'
        },
        {
          type: 'field_number',
          name: 'ROW',
          value: 0,
          min: 0,
          max: 3,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'WIDTH',
          value: 16,
          min: 1,
          max: 40,
          precision: 1
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285,
      tooltip: 'Clears one row of an LCD.'
    },

    {
      type: 'arduino_lcd_scroll',
      message0: 'LCD I2C address %1 scroll %2 by %3',
      args0: [
        {
          type: 'field_input',
          name: 'ADDRESS',
          text: '0x27'
        },
        {
          type: 'field_dropdown',
          name: 'DIR',
          options: [
            ['left', 'LEFT'],
            ['right', 'RIGHT']
          ]
        },
        {
          type: 'field_number',
          name: 'COUNT',
          value: 1,
          min: 1,
          max: 40,
          precision: 1
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285,
      tooltip: 'Scrolls the LCD display left or right.'
    },

    {
      type: 'arduino_oled_line',
      message0: 'OLED line x1 %1 y1 %2 x2 %3 y2 %4',
      args0: [
        { type: 'input_value', name: 'X1', check: 'Number' },
        { type: 'input_value', name: 'Y1', check: 'Number' },
        { type: 'input_value', name: 'X2', check: 'Number' },
        { type: 'input_value', name: 'Y2', check: 'Number' }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285,
      tooltip: 'Draws one line on the OLED screen.'
    },

    {
      type: 'arduino_oled_rect',
      message0: 'OLED %1 rectangle x %2 y %3 width %4 height %5',
      args0: [
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['outline', 'OUTLINE'],
            ['filled', 'FILLED']
          ]
        },
        { type: 'input_value', name: 'X', check: 'Number' },
        { type: 'input_value', name: 'Y', check: 'Number' },
        { type: 'input_value', name: 'W', check: 'Number' },
        { type: 'input_value', name: 'H', check: 'Number' }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285,
      tooltip: 'Draws a rectangle on the OLED screen.'
    },

    {
      type: 'arduino_wifi_wait_connected',
      message0: 'wait until WiFi connects timeout %1 ms',
      args0: [
        {
          type: 'field_number',
          name: 'TIMEOUT',
          value: 10000,
          min: 100,
          max: 600000,
          precision: 100
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 210,
      tooltip: 'Waits for WiFi to connect and stops after a timeout.'
    },

    {
      type: 'arduino_wifi_status_text',
      message0: 'WiFi status text',
      output: 'String',
      colour: 210,
      tooltip: 'Returns a readable WiFi status string.'
    },

    {
      type: 'arduino_mqtt_publish',
      message0: 'MQTT server %1 port %2 topic %3 publish %4',
      args0: [
        { type: 'field_input', name: 'HOST', text: 'broker.hivemq.com' },
        { type: 'field_number', name: 'PORT', value: 1883, min: 1, max: 65535, precision: 1 },
        { type: 'field_input', name: 'TOPIC', text: 'superblocks/demo' },
        { type: 'input_value', name: 'PAYLOAD' }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 210,
      tooltip: 'Publishes a message to an MQTT topic.'
    },

    {
      type: 'arduino_mqtt_connected',
      message0: 'MQTT connected',
      output: 'Boolean',
      colour: 210,
      tooltip: 'Checks whether the MQTT client is connected.'
    },

    {
      type: 'arduino_esp32cam_flash',
      message0: 'ESP32-CAM flash %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['ON', 'ON'],
            ['OFF', 'OFF']
          ]
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 200,
      tooltip: 'Turns the ESP32-CAM flash LED on or off.'
    },

    {
      type: 'arduino_sd_write_text',
      message0: 'SD write file %1 text %2',
      args0: [
        { type: 'field_input', name: 'PATH', text: '/log.txt' },
        { type: 'input_value', name: 'TEXT' }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 210,
      tooltip: 'Writes text to an SD card file.'
    },

    {
      type: 'arduino_sd_read_text',
      message0: 'SD read file %1',
      args0: [
        { type: 'field_input', name: 'PATH', text: '/log.txt' }
      ],
      output: 'String',
      colour: 210,
      tooltip: 'Reads a text file from SD card.'
    },

    {
      type: 'arduino_dac_write',
      message0: 'ESP32 DAC pin %1 value %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: [
            ['GPIO25', '25'],
            ['GPIO26', '26']
          ]
        },
        { type: 'input_value', name: 'VALUE', check: 'Number' }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 35,
      tooltip: 'Writes an analog DAC value on ESP32 GPIO25 or GPIO26.'
    },

    {
      type: 'arduino_hall_read',
      message0: 'ESP32 hall sensor value',
      output: 'Number',
      colour: 190,
      tooltip: 'Reads the ESP32 hall sensor.'
    },

    {
      type: 'arduino_raw_expression',
      message0: 'custom value %1',
      args0: [
        {
          type: 'field_input',
          name: 'CODE',
          text: 'getDistance()'
        }
      ],
      output: null,
      colour: 285,
      tooltip: 'Keeps a custom expression when you want to preserve logic that does not yet have a dedicated block.'
    },

    {
      type: 'arduino_ternary_value',
      message0: 'if %1 choose %2 else %3',
      args0: [
        {
          type: 'input_value',
          name: 'CONDITION',
          check: 'Boolean'
        },
        {
          type: 'input_value',
          name: 'WHEN_TRUE'
        },
        {
          type: 'input_value',
          name: 'WHEN_FALSE'
        }
      ],
      output: null,
      colour: 285,
      tooltip: 'Chooses one of two values based on a condition.'
    },

    {
      type: 'arduino_raw_statement',
      message0: 'custom code step %1',
      args0: [
        {
          type: 'field_input',
          name: 'CODE',
          text: 'moveForward();'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 12,
      tooltip: 'Keeps a custom Arduino line when you want to preserve logic that does not yet have a dedicated block.'
    },

    {
      type: 'arduino_raw_function',
      message0: 'preserved Arduino helper %1 source line %2',
      args0: [
        { type: 'field_input', name: 'NAME', text: 'customHelper' },
        { type: 'field_number', name: 'LINE', value: 1, min: 1, precision: 1 }
      ],
      message1: '%1',
      args1: [
        { type: 'field_input', name: 'CODE', text: 'void customHelper() { /* Arduino-only source */ }' }
      ],
      colour: 12,
      tooltip: 'Preserves an unsupported Arduino helper exactly. It remains available when exporting Arduino code and is clearly marked for Python review.'
    },

    {
      type: 'arduino_raw_global',
      message0: 'preserved Arduino %1 %2 source line %3',
      args0: [
        { type: 'field_dropdown', name: 'KIND', options: [['class', 'class'], ['struct', 'struct'], ['source section', 'source']] },
        { type: 'field_input', name: 'NAME', text: 'CustomType' },
        { type: 'field_number', name: 'LINE', value: 1, min: 1, precision: 1 }
      ],
      message1: '%1',
      args1: [
        { type: 'field_input', name: 'CODE', text: 'struct CustomType { int value; };' }
      ],
      colour: 12,
      tooltip: 'Preserves an unsupported Arduino global section exactly for Arduino export.'
    },

    {
      type: 'arduino_return_statement',
      message0: 'return',
      previousStatement: null,
      colour: 12,
      tooltip: 'Stops the current helper function and returns to the caller.'
    },

    {
      type: 'arduino_return_value',
      message0: 'return value %1',
      args0: [{ type: 'input_value', name: 'VALUE' }],
      previousStatement: null,
      colour: 12,
      tooltip: 'Returns a value immediately from a helper function.'
    },

    {
      type: 'arduino_break_statement',
      message0: 'break loop',
      previousStatement: null,
      nextStatement: null,
      colour: 12,
      tooltip: 'Stops the current loop immediately.'
    },

    {
      type: 'arduino_continue_statement',
      message0: 'continue loop',
      previousStatement: null,
      nextStatement: null,
      colour: 12,
      tooltip: 'Skips to the next loop cycle.'
    },

    {
      type: 'arduino_lcd_print',
      message0: 'LCD I2C address %1 print %2 row %3 column %4',
      args0: [
        {
          type: 'field_input',
          name: 'ADDRESS',
          text: '0x27'
        },
        {
          type: 'input_value',
          name: 'TEXT'
        },
        {
          type: 'field_number',
          name: 'ROW',
          value: 0,
          min: 0,
          max: 1,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'COL',
          value: 0,
          min: 0,
          max: 15,
          precision: 1
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285,
      tooltip: 'Prints text or a value on a 16x2 I2C LCD.'
    },

    {
      type: 'arduino_lcd_init',
      message0: 'configure LCD I2C address %1 cols %2 rows %3 backlight %4',
      args0: [
        {
          type: 'field_input',
          name: 'ADDRESS',
          text: '0x27'
        },
        {
          type: 'field_number',
          name: 'COLS',
          value: 16,
          min: 8,
          max: 40,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'ROWS',
          value: 2,
          min: 1,
          max: 4,
          precision: 1
        },
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['ON', 'ON'],
            ['OFF', 'OFF']
          ]
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285,
      tooltip: 'Initialises an I2C LCD screen.'
    },

    {
      type: 'arduino_oled_print',
      message0: 'OLED print %1 x %2 y %3 size %4',
      args0: [
        {
          type: 'input_value',
          name: 'TEXT'
        },
        {
          type: 'field_number',
          name: 'X',
          value: 0,
          min: 0,
          max: 127,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'Y',
          value: 0,
          min: 0,
          max: 63,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'SIZE',
          value: 1,
          min: 1,
          max: 4,
          precision: 1
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285,
      tooltip: 'Prints text or a value on a 128x64 I2C OLED.'
    },

    {
      type: 'arduino_lcd_clear',
      message0: 'clear LCD I2C address %1',
      args0: [
        {
          type: 'field_input',
          name: 'ADDRESS',
          text: '0x27'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285,
      tooltip: 'Clears a 16x2 I2C LCD.'
    },

    {
      type: 'arduino_oled_clear',
      message0: 'clear OLED screen',
      previousStatement: null,
      nextStatement: null,
      colour: 285,
      tooltip: 'Clears a 128x64 OLED display.'
    },

    {
      type: 'arduino_lcd_backlight',
      message0: 'LCD I2C address %1 backlight %2',
      args0: [
        {
          type: 'field_input',
          name: 'ADDRESS',
          text: '0x27'
        },
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['ON', 'ON'],
            ['OFF', 'OFF']
          ]
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285,
      tooltip: 'Turns the LCD backlight on or off.'
    },

    {
      type: 'arduino_wifi_connect',
      message0: 'connect WiFi SSID %1 password %2',
      args0: [
        {
          type: 'field_input',
          name: 'SSID',
          text: 'YourWiFi'
        },
        {
          type: 'field_input',
          name: 'PASSWORD',
          text: 'password'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 210,
      tooltip: 'Connects an ESP32 board to WiFi.'
    },

    {
      type: 'arduino_wifi_disconnect',
      message0: 'disconnect WiFi',
      previousStatement: null,
      nextStatement: null,
      colour: 210,
      tooltip: 'Disconnects the ESP32 from WiFi.'
    },

    {
      type: 'arduino_wifi_connected',
      message0: 'WiFi is connected',
      output: 'Boolean',
      colour: 210,
      tooltip: 'Checks whether ESP32 WiFi is connected.'
    },

    {
      type: 'arduino_wifi_local_ip',
      message0: 'WiFi local IP',
      output: 'String',
      colour: 210,
      tooltip: 'Returns the ESP32 local IP address as text.'
    },

    {
      type: 'arduino_wifi_rssi',
      message0: 'WiFi signal strength',
      output: 'Number',
      colour: 210,
      tooltip: 'Returns WiFi RSSI signal strength in dBm.'
    },

    {
      type: 'arduino_http_get',
      message0: 'HTTP GET url %1',
      args0: [
        {
          type: 'field_input',
          name: 'URL',
          text: 'http://example.com'
        }
      ],
      output: 'String',
      colour: 210,
      tooltip: 'Makes an HTTP GET request and returns the response text.'
    },

    {
      type: 'arduino_http_post_json',
      message0: 'HTTP POST url %1 json %2',
      args0: [
        {
          type: 'field_input',
          name: 'URL',
          text: 'http://example.com/api'
        },
        {
          type: 'input_value',
          name: 'JSON'
        }
      ],
      output: 'String',
      colour: 210,
      tooltip: 'Posts JSON to a URL and returns the response text.'
    },

    {
      type: 'arduino_iot_send_value',
      message0: 'send value %1 named %2 to url %3',
      args0: [
        {
          type: 'input_value',
          name: 'VALUE'
        },
        {
          type: 'field_input',
          name: 'NAME',
          text: 'sensor'
        },
        {
          type: 'field_input',
          name: 'URL',
          text: 'http://example.com/data'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 210,
      tooltip: 'Sends one sensor value as JSON to an IoT endpoint.'
    },

    {
      type: 'arduino_ai_ask',
      message0: 'ask AI url %1 prompt %2',
      args0: [
        {
          type: 'field_input',
          name: 'URL',
          text: 'http://192.168.1.10:8788/ai'
        },
        {
          type: 'input_value',
          name: 'PROMPT'
        }
      ],
      output: 'String',
      colour: 250,
      tooltip: 'Sends a text prompt to your AI gateway and returns the response.'
    },

    {
      type: 'arduino_esp32cam_begin',
      message0: 'start ESP32-CAM',
      previousStatement: null,
      nextStatement: null,
      colour: 250,
      tooltip: 'Initializes the ESP32-CAM AI Thinker camera module.'
    },

    {
      type: 'arduino_esp32cam_stream_server',
      message0: 'start camera stream server',
      previousStatement: null,
      nextStatement: null,
      colour: 250,
      tooltip: 'Starts a simple live JPG snapshot server on the ESP32-CAM.'
    },

    {
      type: 'arduino_esp32cam_capture_post',
      message0: 'send camera frame to url %1 prompt %2',
      args0: [
        {
          type: 'field_input',
          name: 'URL',
          text: 'http://192.168.1.10:8788/vision'
        },
        {
          type: 'input_value',
          name: 'PROMPT'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 250,
      tooltip: 'Captures one JPEG frame and posts it to your AI or cloud endpoint.'
    },

    {
      type: 'arduino_esp32cam_note',
      message0: 'ESP32-CAM project note',
      previousStatement: null,
      nextStatement: null,
      colour: 250,
      tooltip: 'Reminder that ESP32-CAM needs board-specific wiring, power, and upload setup.'
    },

    {
      type: 'arduino_deep_sleep',
      message0: 'deep sleep for %1 milliseconds',
      args0: [
        {
          type: 'field_number',
          name: 'MS',
          value: 5000,
          min: 1,
          max: 86400000,
          precision: 1
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 210,
      tooltip: 'Puts an ESP32 board into deep sleep for low power projects.'
    },

    {
      type: 'arduino_if_else',
      message0: 'if %1',
      args0: [
        {
          type: 'input_value',
          name: 'CONDITION',
          check: 'Boolean'
        }
      ],
      message1: '%1',
      args1: [
        {
          type: 'input_statement',
          name: 'DO'
        }
      ],
      message2: 'else %1',
      args2: [
        {
          type: 'input_statement',
          name: 'ELSE'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 120
    },

    {
      type: 'arduino_repeat',
      message0: 'repeat %1 times',
      args0: [
        {
          type: 'field_number',
          name: 'COUNT',
          value: 10,
          min: 0,
          max: 100000,
          precision: 1
        }
      ],
      message1: '%1',
      args1: [
        {
          type: 'input_statement',
          name: 'DO'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 120
    },

    {
      type: 'arduino_delay',
      message0: 'wait %1 milliseconds',
      args0: [
        {
          type: 'field_number',
          name: 'MS',
          value: 1000,
          min: 0,
          max: 600000,
          precision: 1
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 65
    },

    {
      type: 'arduino_millis',
      message0: 'milliseconds since start',
      output: 'Number',
      colour: 65,
      tooltip: 'Returns the number of milliseconds since the board started.'
    },

    {
      type: 'arduino_micros',
      message0: 'microseconds since start',
      output: 'Number',
      colour: 65,
      tooltip: 'Returns the number of microseconds since the board started.'
    },

    {
      type: 'arduino_delay_seconds',
      message0: 'wait %1 seconds',
      args0: [
        {
          type: 'field_number',
          name: 'SECONDS',
          value: 1,
          min: 0,
          max: 3600,
          precision: 0.1
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 65,
      tooltip: 'Waits for a number of seconds.'
    },

    {
      type: 'arduino_serial_begin',
      message0: 'start serial at %1 baud',
      args0: [
        {
          type: 'field_dropdown',
          name: 'BAUD',
          options: [
            ['9600', '9600'],
            ['19200', '19200'],
            ['57600', '57600'],
            ['115200', '115200']
          ]
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285
    },

    {
      type: 'arduino_serial_println',
      message0: 'serial print text %1',
      args0: [
        {
          type: 'field_input',
          name: 'TEXT',
          text: 'Hello!'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285
    },

    {
      type: 'arduino_serial_print_inline',
      message0: 'serial print same line %1',
      args0: [
        {
          type: 'field_input',
          name: 'TEXT',
          text: 'Hello'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285,
      tooltip: 'Prints text without moving to a new line.'
    },

    {
      type: 'arduino_serial_print_value',
      message0: 'serial print value %1',
      args0: [
        {
          type: 'input_value',
          name: 'VALUE'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285,
      tooltip: 'Prints a variable, sensor reading, number or condition.'
    },

    {
      type: 'arduino_serial_print_label_value',
      message0: 'serial print label %1 value %2',
      args0: [
        {
          type: 'field_input',
          name: 'LABEL',
          text: 'Value'
        },
        {
          type: 'input_value',
          name: 'VALUE'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 285,
      tooltip: 'Prints a label and value together on Serial.'
    },

    {
      type: 'arduino_serial_available',
      message0: 'serial data available',
      output: 'Boolean',
      colour: 285,
      tooltip: 'Checks whether incoming serial data is ready.'
    },

    {
      type: 'arduino_serial_read_string',
      message0: 'read serial line',
      output: 'String',
      colour: 285,
      tooltip: 'Reads one incoming line from Serial.'
    },

    {
      type: 'arduino_serial_parse_int',
      message0: 'read serial number',
      output: 'Number',
      colour: 285,
      tooltip: 'Reads the next whole number from Serial.'
    },

    {
      type: 'arduino_map_value',
      message0: 'map %1 from %2 to %3 into %4 to %5',
      args0: [
        {
          type: 'input_value',
          name: 'VALUE',
          check: 'Number'
        },
        {
          type: 'input_value',
          name: 'FROM_LOW',
          check: 'Number'
        },
        {
          type: 'input_value',
          name: 'FROM_HIGH',
          check: 'Number'
        },
        {
          type: 'input_value',
          name: 'TO_LOW',
          check: 'Number'
        },
        {
          type: 'input_value',
          name: 'TO_HIGH',
          check: 'Number'
        }
      ],
      output: 'Number',
      colour: 225,
      tooltip: 'Maps one number range into another.'
    },

    {
      type: 'arduino_constrain_value',
      message0: 'constrain %1 between %2 and %3',
      args0: [
        {
          type: 'input_value',
          name: 'VALUE',
          check: 'Number'
        },
        {
          type: 'input_value',
          name: 'LOW',
          check: 'Number'
        },
        {
          type: 'input_value',
          name: 'HIGH',
          check: 'Number'
        }
      ],
      output: 'Number',
      colour: 225,
      tooltip: 'Keeps a number inside a minimum and maximum range.'
    },

    {
      type: 'arduino_random_range',
      message0: 'random number from %1 to %2',
      args0: [
        {
          type: 'input_value',
          name: 'LOW',
          check: 'Number'
        },
        {
          type: 'input_value',
          name: 'HIGH',
          check: 'Number'
        }
      ],
      output: 'Number',
      colour: 225,
      tooltip: 'Returns a random whole number in the selected range.'
    },

    {
      type: 'arduino_eeprom_write',
      message0: 'save value %1 to EEPROM address %2',
      args0: [
        {
          type: 'input_value',
          name: 'VALUE',
          check: 'Number'
        },
        {
          type: 'field_number',
          name: 'ADDRESS',
          value: 0,
          min: 0,
          max: 4095,
          precision: 1
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 225,
      tooltip: 'Saves one byte (0-255) to EEPROM so it survives power loss.'
    },

    {
      type: 'arduino_eeprom_read',
      message0: 'read EEPROM address %1',
      args0: [
        {
          type: 'field_number',
          name: 'ADDRESS',
          value: 0,
          min: 0,
          max: 4095,
          precision: 1
        }
      ],
      output: 'Number',
      colour: 225,
      tooltip: 'Reads one saved byte from EEPROM.'
    },

    {
      type: 'arduino_i2c_write_byte',
      message0: 'I2C send %1 to address %2',
      args0: [
        {
          type: 'input_value',
          name: 'VALUE',
          check: 'Number'
        },
        {
          type: 'field_input',
          name: 'ADDRESS',
          text: '0x27'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 260,
      tooltip: 'Sends one byte over I2C to a device address (use hex like 0x27).'
    },

    {
      type: 'arduino_i2c_read_byte',
      message0: 'I2C read byte from address %1',
      args0: [
        {
          type: 'field_input',
          name: 'ADDRESS',
          text: '0x27'
        }
      ],
      output: 'Number',
      colour: 260,
      tooltip: 'Requests and reads one byte from an I2C device address.'
    },

    {
      type: 'arduino_interrupt_set',
      message0: 'when pin %1 changes %2 run %3',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: [
            ['D2', '2'],
            ['D3', '3'],
            ['D4', '4'],
            ['D5', '5'],
            ['D6', '6'],
            ['D7', '7'],
            ['D8', '8'],
            ['D9', '9'],
            ['D10', '10'],
            ['D11', '11'],
            ['D12', '12'],
            ['D13', '13']
          ]
        },
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: interruptModeOptions
        },
        {
          type: 'input_statement',
          name: 'DO'
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 230,
      tooltip: 'Runs the attached blocks instantly when the pin changes, without waiting for the loop.'
    },

    {
      type: 'arduino_keypad_setup',
      message0: 'keypad %1 rows %2 %3 %4 %5 columns %6 %7 %8 %9',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'keypad'
        },
        {
          type: 'field_dropdown',
          name: 'ROW1',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'ROW2',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'ROW3',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'ROW4',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'COL1',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'COL2',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'COL3',
          options: digitalPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'COL4',
          options: digitalPinOptions
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 190,
      tooltip: 'Connects a 4x4 matrix keypad. Default keys are 1-9, 0, *, #, A, B, C, D.'
    },

    {
      type: 'arduino_keypad_key',
      message0: 'keypad %1 key pressed',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'keypad'
        }
      ],
      output: 'String',
      colour: 190,
      tooltip: 'Returns the key pressed on the keypad, or an empty string when no key is pressed.'
    },

    {
      type: 'arduino_keypad_pressed',
      message0: 'keypad %1 key %2 is pressed',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'keypad'
        },
        {
          type: 'field_dropdown',
          name: 'KEY',
          options: keypadKeyOptions
        }
      ],
      output: 'Boolean',
      colour: 190,
      tooltip: 'True only while the chosen key is held down.'
    },

    {
      type: 'arduino_ir_begin',
      message0: 'IR receiver %1 on pin %2',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'ir'
        },
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: digitalPinOptions
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 260,
      tooltip: 'Starts an IR remote receiver. Decoded codes appear as numbers.'
    },

    {
      type: 'arduino_ir_read_value',
      message0: 'IR receiver %1 read code',
      args0: [
        {
          type: 'field_input',
          name: 'NAME',
          text: 'ir'
        }
      ],
      output: 'Number',
      colour: 260,
      tooltip: 'Returns the last IR remote code, or 0 when nothing was received.'
    },

    {
      type: 'arduino_rtc_begin',
      message0: 'start RTC DS3231 clock',
      previousStatement: null,
      nextStatement: null,
      colour: 225,
      tooltip: 'Starts the DS3231 real-time clock over I2C.'
    },

    {
      type: 'arduino_rtc_now',
      message0: 'RTC current %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PART',
          options: rtcPartOptions
        }
      ],
      output: 'Number',
      colour: 225,
      tooltip: 'Reads the current hour, minute, second, day, month, or year from the RTC.'
    },

    {
      type: 'arduino_rtc_set',
      message0: 'set RTC to %1/%2/%3 %4:%5:%6',
      args0: [
        {
          type: 'field_number',
          name: 'DAY',
          value: 1,
          min: 1,
          max: 31,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'MONTH',
          value: 1,
          min: 1,
          max: 12,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'YEAR',
          value: 2026,
          min: 2000,
          max: 2099,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'HOUR',
          value: 12,
          min: 0,
          max: 23,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'MINUTE',
          value: 0,
          min: 0,
          max: 59,
          precision: 1
        },
        {
          type: 'field_number',
          name: 'SECOND',
          value: 0,
          min: 0,
          max: 59,
          precision: 1
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 225,
      tooltip: 'Sets the DS3231 clock to the chosen date and time (runs once).'
    },

    {
      type: 'arduino_oled_circle',
      message0: 'OLED circle at %1 , %2 radius %3 colour %4',
      args0: [
        {
          type: 'input_value',
          name: 'X',
          check: 'Number'
        },
        {
          type: 'input_value',
          name: 'Y',
          check: 'Number'
        },
        {
          type: 'input_value',
          name: 'RADIUS',
          check: 'Number'
        },
        {
          type: 'field_dropdown',
          name: 'COLOR',
          options: oledColorOptions
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 260,
      tooltip: 'Draws a circle outline on the OLED display.'
    },

    {
      type: 'arduino_oled_fill_circle',
      message0: 'OLED filled circle at %1 , %2 radius %3 colour %4',
      args0: [
        {
          type: 'input_value',
          name: 'X',
          check: 'Number'
        },
        {
          type: 'input_value',
          name: 'Y',
          check: 'Number'
        },
        {
          type: 'input_value',
          name: 'RADIUS',
          check: 'Number'
        },
        {
          type: 'field_dropdown',
          name: 'COLOR',
          options: oledColorOptions
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 260,
      tooltip: 'Draws a filled circle on the OLED display.'
    },

    {
      type: 'arduino_oled_pixel',
      message0: 'OLED pixel at %1 , %2 colour %3',
      args0: [
        {
          type: 'input_value',
          name: 'X',
          check: 'Number'
        },
        {
          type: 'input_value',
          name: 'Y',
          check: 'Number'
        },
        {
          type: 'field_dropdown',
          name: 'COLOR',
          options: oledColorOptions
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 260,
      tooltip: 'Turns on a single pixel on the OLED display.'
    },

    {
      type: 'arduino_esp32_adc_attenuation',
      message0: 'set ESP32 ADC pin %1 range %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'PIN',
          options: esp32AdcPinOptions
        },
        {
          type: 'field_dropdown',
          name: 'ATTEN',
          options: esp32AdcAttenOptions
        }
      ],
      previousStatement: null,
      nextStatement: null,
      colour: 225,
      tooltip: 'Sets the voltage range for an ESP32 ADC pin so readings stay accurate.'
    }
  ]);

  normalizeLegacyBlockStyles();
}

const CATEGORY_COLORS = {
  program: '#5b8def',
  input: '#ec4899',
  pins: '#ec4899',
  sensors: '#ec4899',
  output: '#ec4899',
  motors: '#ec4899',
  robotCar: '#ec4899',
  sound: '#ec4899',
  color: '#a855f7',
  variables: '#fb923c',
  procedures: '#fbbf24',
  customCode: '#111827',
  text: '#59c14f',
  data: '#ff6b57',
  math: '#14b8a6',
  logic: '#7c3aed',
  control: '#5b8def',
  time: '#38bdf8',
  serial: '#ff6b57',
  display: '#6d28d9',
  communication: '#ff6b57',
  aiVision: '#111827',
  notation: '#111827'
} as const;

export const blocksStudioTheme = Blockly.Theme.defineTheme('superblocks-studio', {
  name: 'superblocks-studio',
  base: Blockly.Themes.Classic,
  blockStyles: {
    input_blocks: {
      colourPrimary: '#ec4899',
      colourSecondary: '#f472b6',
      colourTertiary: '#db2777'
    },
    sensors_blocks: {
      colourPrimary: '#db2777',
      colourSecondary: '#f472b6',
      colourTertiary: '#be185d'
    },
    motion_blocks: {
      colourPrimary: '#ef2d8f',
      colourSecondary: '#f472b6',
      colourTertiary: '#db2777'
    },
    control_blocks: {
      colourPrimary: '#5b8def',
      colourSecondary: '#8ab4ff',
      colourTertiary: '#3b82f6'
    },
    logic_blocks: {
      colourPrimary: '#7c3aed',
      colourSecondary: '#a78bfa',
      colourTertiary: '#6d28d9'
    },
    loops_blocks: {
      colourPrimary: '#38bdf8',
      colourSecondary: '#7dd3fc',
      colourTertiary: '#0ea5e9'
    },
    math_blocks: {
      colourPrimary: '#14b8a6',
      colourSecondary: '#2dd4bf',
      colourTertiary: '#0f766e'
    },
    text_blocks: {
      colourPrimary: '#59c14f',
      colourSecondary: '#86efac',
      colourTertiary: '#16a34a'
    },
    variables_blocks: {
      colourPrimary: '#fb923c',
      colourSecondary: '#fdba74',
      colourTertiary: '#ea580c'
    },
    functions_blocks: {
      colourPrimary: '#fbbf24',
      colourSecondary: '#fde68a',
      colourTertiary: '#d97706'
    },
    messaging_blocks: {
      colourPrimary: '#ff6b57',
      colourSecondary: '#fca5a5',
      colourTertiary: '#ea580c'
    },
    color_blocks: {
      colourPrimary: '#a855f7',
      colourSecondary: '#c084fc',
      colourTertiary: '#9333ea'
    },
    display_blocks: {
      colourPrimary: '#6d28d9',
      colourSecondary: '#a78bfa',
      colourTertiary: '#5b21b6'
    },
    more_blocks: {
      colourPrimary: '#111827',
      colourSecondary: '#374151',
      colourTertiary: '#030712'
    }
  },
  componentStyles: {
    workspaceBackgroundColour: '#fbfdff',
    toolboxBackgroundColour: '#ffffff',
    flyoutBackgroundColour: '#ffffff',
    flyoutForegroundColour: '#111827',
    flyoutOpacity: 1,
    scrollbarColour: '#b7d6ec',
    insertionMarkerColour: '#60a5fa',
    insertionMarkerOpacity: 0.35,
    markerColour: '#2563eb',
    cursorColour: '#2563eb'
  }
});

const toolboxBase: Blockly.utils.toolbox.ToolboxDefinition = {
  kind: 'categoryToolbox',

  contents: [
    {
      kind: 'category',
      name: '🔌 Input/Output',
      colour: CATEGORY_COLORS.input,

      contents: [
        {
          kind: 'block',
          type: 'arduino_blynk_write'
        },
        {
          kind: 'block',
          type: 'arduino_pin_mode'
        },
        {
          kind: 'block',
          type: 'arduino_define_alias'
        },
        {
          kind: 'block',
          type: 'arduino_digital_write'
        },
        {
          kind: 'block',
          type: 'arduino_led_builtin'
        },
        {
          kind: 'block',
          type: 'arduino_led_set_pin'
        },
        {
          kind: 'block',
          type: 'arduino_blink_pin'
        },
        {
          kind: 'block',
          type: 'arduino_pwm_write',
          inputs: {
            VALUE: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 128
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_relay_set'
        },
        {
          kind: 'block',
          type: 'arduino_buzzer_tone',
          inputs: {
            FREQUENCY: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 440
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_buzzer_stop'
        },
        {
          kind: 'block',
          type: 'arduino_buzzer_note'
        },
        {
          kind: 'block',
          type: 'arduino_digital_read'
        },
        {
          kind: 'block',
          type: 'arduino_analog_read'
        },
        {
          kind: 'block',
          type: 'arduino_pin_state'
        },
        {
          kind: 'block',
          type: 'arduino_interrupt_set'
        },
        {
          kind: 'block',
          type: 'arduino_eeprom_write'
        },
        {
          kind: 'block',
          type: 'arduino_eeprom_read'
        },
        {
          kind: 'block',
          type: 'arduino_i2c_write_byte'
        },
        {
          kind: 'block',
          type: 'arduino_i2c_read_byte'
        },
        {
          kind: 'block',
          type: 'arduino_esp32_adc_attenuation'
        }
      ]
    },

    {
      kind: 'category',
      name: '📡 Sensors',
      colour: CATEGORY_COLORS.sensors,

      contents: [
        {
          kind: 'block',
          type: 'arduino_button_pressed'
        },
        {
          kind: 'block',
          type: 'arduino_analog_threshold',
          inputs: {
            VALUE: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 500
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_dht_read'
        },
        {
          kind: 'block',
          type: 'arduino_temperature_sensor_read'
        },
        {
          kind: 'block',
          type: 'arduino_ultrasonic_cm'
        },
        {
          kind: 'block',
          type: 'arduino_pulse_in'
        },
        {
          kind: 'block',
          type: 'arduino_keypad_setup'
        },
        {
          kind: 'block',
          type: 'arduino_keypad_key'
        },
        {
          kind: 'block',
          type: 'arduino_keypad_pressed'
        },
        {
          kind: 'block',
          type: 'arduino_ir_begin'
        },
        {
          kind: 'block',
          type: 'arduino_ir_read_value'
        },
        {
          kind: 'block',
          type: 'arduino_rtc_begin'
        },
        {
          kind: 'block',
          type: 'arduino_rtc_now'
        },
        {
          kind: 'block',
          type: 'arduino_rtc_set'
        },
        {
          kind: 'block',
          type: 'arduino_pir_motion'
        },
        {
          kind: 'block',
          type: 'arduino_touch_read'
        },
        {
          kind: 'block',
          type: 'arduino_ldr_read'
        },
        {
          kind: 'block',
          type: 'arduino_soil_moisture_read'
        },
        {
          kind: 'block',
          type: 'arduino_rain_sensor_read'
        },
        {
          kind: 'block',
          type: 'arduino_gas_sensor_read'
        },
        {
          kind: 'block',
          type: 'arduino_flame_read'
        },
        {
          kind: 'block',
          type: 'arduino_sound_sensor_read'
        },
        {
          kind: 'block',
          type: 'arduino_water_level_read'
        },
        {
          kind: 'block',
          type: 'arduino_ir_sensor_detected'
        },
        {
          kind: 'block',
          type: 'arduino_line_follower_detected'
        }
      ]
    },

    {
      kind: 'category',
      name: '⚙️ Motion',
      colour: CATEGORY_COLORS.motors,

      contents: [
        {
          kind: 'block',
          type: 'arduino_servo_attach_pin'
        },
        {
          kind: 'block',
          type: 'arduino_servo_write_pin',
          inputs: {
            ANGLE: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 90
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_servo_sweep'
        },
        {
          kind: 'block',
          type: 'arduino_motor_l298n',
          inputs: {
            SPEED: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 180
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_afmotor_declare'
        },
        {
          kind: 'block',
          type: 'arduino_motor_bts7960',
          inputs: {
            SPEED: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 180
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_stepper_move',
          inputs: {
            STEPS: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 200
                }
              }
            },
            RPM: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 30
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_pan_tilt_servo',
          inputs: {
            PAN_ANGLE: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 90
                }
              }
            },
            TILT_ANGLE: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 90
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_robot_car_config',
          inputs: {
            SPEED: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 200
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_robot_action'
        },
        {
          kind: 'block',
          type: 'arduino_robot_action_timed',
          inputs: {
            SPEED: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 180
                }
              }
            },
            DURATION: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 400
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_robot_distance'
        }
      ]
    },

    {
      kind: 'category',
      name: '🎛️ Control',
      colour: CATEGORY_COLORS.control,

      contents: [
        {
          kind: 'block',
          type: 'arduino_setup'
        },
        {
          kind: 'block',
          type: 'arduino_loop'
        },
        {
          kind: 'block',
          type: 'arduino_if_else'
        },
        {
          kind: 'block',
          type: 'arduino_delay'
        },
        {
          kind: 'block',
          type: 'arduino_delay_seconds'
        }
      ]
    },

    {
      kind: 'category',
      name: '🔀 Logic',
      colour: CATEGORY_COLORS.logic,

      contents: [
        {
          kind: 'block',
          type: 'logic_compare'
        },
        {
          kind: 'block',
          type: 'logic_operation'
        },
        {
          kind: 'block',
          type: 'logic_negate'
        },
        {
          kind: 'block',
          type: 'logic_boolean'
        },
        {
          kind: 'block',
          type: 'arduino_ternary_value'
        },
        {
          kind: 'block',
          type: 'arduino_state_constant'
        }
      ]
    },

    {
      kind: 'category',
      name: '🔁 Loops',
      colour: CATEGORY_COLORS.time,

      contents: [
        {
          kind: 'block',
          type: 'arduino_repeat'
        },
        {
          kind: 'block',
          type: 'controls_for'
        },
        {
          kind: 'block',
          type: 'controls_whileUntil'
        },
        {
          kind: 'block',
          type: 'arduino_break_statement'
        },
        {
          kind: 'block',
          type: 'arduino_continue_statement'
        },
        {
          kind: 'block',
          type: 'arduino_millis'
        },
        {
          kind: 'block',
          type: 'arduino_micros'
        },
        {
          kind: 'block',
          type: 'arduino_deep_sleep'
        }
      ]
    },

    {
      kind: 'category',
      name: '➗ Math',
      colour: CATEGORY_COLORS.math,

      contents: [
        {
          kind: 'block',
          type: 'math_number'
        },
        {
          kind: 'block',
          type: 'math_arithmetic'
        },
        {
          kind: 'block',
          type: 'math_modulo'
        },
        {
          kind: 'block',
          type: 'math_single'
        },
        {
          kind: 'block',
          type: 'math_change'
        },
        {
          kind: 'block',
          type: 'arduino_map_value',
          inputs: {
            VALUE: { shadow: { type: 'math_number', fields: { NUM: 512 } } },
            FROM_LOW: { shadow: { type: 'math_number', fields: { NUM: 0 } } },
            FROM_HIGH: { shadow: { type: 'math_number', fields: { NUM: 1023 } } },
            TO_LOW: { shadow: { type: 'math_number', fields: { NUM: 0 } } },
            TO_HIGH: { shadow: { type: 'math_number', fields: { NUM: 180 } } }
          }
        },
        {
          kind: 'block',
          type: 'arduino_constrain_value',
          inputs: {
            VALUE: { shadow: { type: 'math_number', fields: { NUM: 300 } } },
            LOW: { shadow: { type: 'math_number', fields: { NUM: 0 } } },
            HIGH: { shadow: { type: 'math_number', fields: { NUM: 255 } } }
          }
        },
        {
          kind: 'block',
          type: 'arduino_random_range',
          inputs: {
            LOW: { shadow: { type: 'math_number', fields: { NUM: 1 } } },
            HIGH: { shadow: { type: 'math_number', fields: { NUM: 10 } } }
          }
        }
      ]
    },

    {
      kind: 'category',
      name: '📝 Text',
      colour: CATEGORY_COLORS.text,

      contents: [
        {
          kind: 'block',
          type: 'text'
        },
        {
          kind: 'block',
          type: 'arduino_text'
        },
        {
          kind: 'block',
          type: 'text_join'
        },
        {
          kind: 'block',
          type: 'text_length'
        },
        {
          kind: 'block',
          type: 'arduino_text_contains'
        },
        {
          kind: 'block',
          type: 'arduino_text_startswith'
        },
        {
          kind: 'block',
          type: 'arduino_text_endswith'
        },
        {
          kind: 'block',
          type: 'arduino_text_replace'
        },
        {
          kind: 'block',
          type: 'arduino_text_change_case'
        },
        {
          kind: 'block',
          type: 'arduino_text_trim'
        },
        {
          kind: 'block',
          type: 'arduino_text_char_at',
          inputs: {
            INDEX: { shadow: { type: 'math_number', fields: { NUM: 0 } } },
            TEXT: { shadow: { type: 'arduino_text', fields: { TEXT: 'Hello' } } }
          }
        },
        {
          kind: 'block',
          type: 'arduino_text_index_of'
        },
        {
          kind: 'block',
          type: 'arduino_text_to_number'
        },
        {
          kind: 'block',
          type: 'arduino_number_to_text'
        }
      ]
    },

    {
      kind: 'category',
      name: '📦 Variables',
      colour: CATEGORY_COLORS.variables,
      custom: 'VARIABLE'
    },

    {
      kind: 'category',
      name: 'ƒ Functions',
      colour: CATEGORY_COLORS.procedures,
      contents: [
        {
          kind: 'block',
          type: 'arduino_function_definition_void'
        },
        {
          kind: 'block',
          type: 'arduino_function_definition_value',
          inputs: {
            RETURN: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 0
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_raw_function'
        },
        {
          kind: 'block',
          type: 'arduino_raw_global'
        },
        {
          kind: 'block',
          type: 'arduino_function_call_statement'
        },
        {
          kind: 'block',
          type: 'arduino_function_call_value'
        },
        {
          kind: 'block',
          type: 'arduino_return_statement'
        },
        {
          kind: 'block',
          type: 'arduino_return_value'
        }
      ]
    },

    {
      kind: 'category',
      name: '📨 Messaging',
      colour: CATEGORY_COLORS.communication,

      contents: [
        {
          kind: 'block',
          type: 'arduino_serial_begin'
        },
        {
          kind: 'block',
          type: 'arduino_serial_println'
        },
        {
          kind: 'block',
          type: 'arduino_serial_print_value'
        },
        {
          kind: 'block',
          type: 'arduino_serial_print_inline'
        },
        {
          kind: 'block',
          type: 'arduino_serial_print_label_value',
          inputs: {
            VALUE: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 0
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_serial_available'
        },
        {
          kind: 'block',
          type: 'arduino_serial_read_string'
        },
        {
          kind: 'block',
          type: 'arduino_serial_parse_int'
        },
        {
          kind: 'block',
          type: 'arduino_wifi_connect'
        },
        {
          kind: 'block',
          type: 'arduino_wifi_connected'
        },
        {
          kind: 'block',
          type: 'arduino_wifi_disconnect'
        },
        {
          kind: 'block',
          type: 'arduino_wifi_wait_connected'
        },
        {
          kind: 'block',
          type: 'arduino_wifi_local_ip'
        },
        {
          kind: 'block',
          type: 'arduino_wifi_rssi'
        },
        {
          kind: 'block',
          type: 'arduino_wifi_status_text'
        },
        {
          kind: 'block',
          type: 'arduino_http_get'
        },
        {
          kind: 'block',
          type: 'arduino_http_post_json',
          inputs: {
            JSON: {
              shadow: {
                type: 'arduino_text',
                fields: {
                  TEXT: '{"value":123}'
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_iot_send_value',
          inputs: {
            VALUE: {
              shadow: {
                type: 'math_number',
                fields: {
                  NUM: 42
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_mqtt_publish',
          inputs: {
            PAYLOAD: { shadow: { type: 'arduino_text', fields: { TEXT: 'hello' } } }
          }
        },
        {
          kind: 'block',
          type: 'arduino_mqtt_connected'
        },
        {
          kind: 'block',
          type: 'arduino_json_get_text',
          inputs: {
            JSON: { shadow: { type: 'arduino_text', fields: { TEXT: '{"answer":"ok"}' } } }
          }
        },
        {
          kind: 'block',
          type: 'arduino_json_get_number',
          inputs: {
            JSON: { shadow: { type: 'arduino_text', fields: { TEXT: '{"score":99}' } } }
          }
        },
        {
          kind: 'block',
          type: 'arduino_storage_set',
          inputs: {
            VALUE: { shadow: { type: 'arduino_text', fields: { TEXT: 'robotics' } } }
          }
        },
        {
          kind: 'block',
          type: 'arduino_storage_get',
          inputs: {
            DEFAULT: { shadow: { type: 'arduino_text', fields: { TEXT: 'default' } } }
          }
        },
        {
          kind: 'block',
          type: 'arduino_sd_write_text',
          inputs: {
            TEXT: { shadow: { type: 'arduino_text', fields: { TEXT: 'log entry' } } }
          }
        },
        {
          kind: 'block',
          type: 'arduino_sd_read_text'
        }
      ]
    },

    {
      kind: 'category',
      name: '🎨 Color',
      colour: CATEGORY_COLORS.color,

      contents: [
        {
          kind: 'block',
          type: 'arduino_rgb_led',
          inputs: {
            RED: {
              shadow: { type: 'math_number', fields: { NUM: 255 } }
            },
            GREEN: {
              shadow: { type: 'math_number', fields: { NUM: 0 } }
            },
            BLUE: {
              shadow: { type: 'math_number', fields: { NUM: 0 } }
            }
          }
        },
        {
          kind: 'block',
          type: 'colour_picker'
        },
        {
          kind: 'block',
          type: 'colour_random'
        },
        {
          kind: 'block',
          type: 'colour_rgb'
        },
        {
          kind: 'block',
          type: 'colour_blend'
        }
      ]
    },

    {
      kind: 'category',
      name: '🖥️ Displays',
      colour: CATEGORY_COLORS.display,

      contents: [
        {
          kind: 'block',
          type: 'arduino_text'
        },
        {
          kind: 'block',
          type: 'arduino_lcd_print',
          inputs: {
            TEXT: {
              shadow: {
                type: 'arduino_text',
                fields: {
                  TEXT: 'Hello'
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_oled_print',
          inputs: {
            TEXT: {
              shadow: {
                type: 'arduino_text',
                fields: {
                  TEXT: 'Hello'
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_lcd_init'
        },
        {
          kind: 'block',
          type: 'arduino_lcd_clear'
        },
        {
          kind: 'block',
          type: 'arduino_lcd_set_cursor'
        },
        {
          kind: 'block',
          type: 'arduino_lcd_clear_row'
        },
        {
          kind: 'block',
          type: 'arduino_lcd_scroll'
        },
        {
          kind: 'block',
          type: 'arduino_oled_clear'
        },
        {
          kind: 'block',
          type: 'arduino_oled_line',
          inputs: {
            X1: { shadow: { type: 'math_number', fields: { NUM: 0 } } },
            Y1: { shadow: { type: 'math_number', fields: { NUM: 0 } } },
            X2: { shadow: { type: 'math_number', fields: { NUM: 127 } } },
            Y2: { shadow: { type: 'math_number', fields: { NUM: 63 } } }
          }
        },
        {
          kind: 'block',
          type: 'arduino_oled_rect',
          inputs: {
            X: { shadow: { type: 'math_number', fields: { NUM: 10 } } },
            Y: { shadow: { type: 'math_number', fields: { NUM: 10 } } },
            W: { shadow: { type: 'math_number', fields: { NUM: 50 } } },
            H: { shadow: { type: 'math_number', fields: { NUM: 20 } } }
          }
        },
        {
          kind: 'block',
          type: 'arduino_oled_circle'
        },
        {
          kind: 'block',
          type: 'arduino_oled_fill_circle'
        },
        {
          kind: 'block',
          type: 'arduino_oled_pixel'
        },
        {
          kind: 'block',
          type: 'arduino_lcd_backlight'
        }
      ]
    },

    {
      kind: 'category',
      name: '🧩 More Blocks',
      colour: CATEGORY_COLORS.customCode,

      contents: [
        {
          kind: 'block',
          type: 'arduino_raw_expression'
        },
        {
          kind: 'block',
          type: 'arduino_raw_statement'
        },
        {
          kind: 'block',
          type: 'arduino_ai_ask',
          inputs: {
            PROMPT: {
              shadow: {
                type: 'arduino_text',
                fields: {
                  TEXT: 'What should I do with this sensor value?'
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_esp32cam_begin'
        },
        {
          kind: 'block',
          type: 'arduino_esp32cam_stream_server'
        },
        {
          kind: 'block',
          type: 'arduino_esp32cam_capture_post',
          inputs: {
            PROMPT: {
              shadow: {
                type: 'arduino_text',
                fields: {
                  TEXT: 'Describe what the camera sees.'
                }
              }
            }
          }
        },
        {
          kind: 'block',
          type: 'arduino_esp32cam_flash'
        },
        {
          kind: 'block',
          type: 'arduino_hall_read'
        },
        {
          kind: 'block',
          type: 'arduino_esp32cam_note'
        },
        {
          kind: 'block',
          type: 'arduino_comment_title'
        },
        {
          kind: 'block',
          type: 'arduino_comment_line'
        }
      ]
    }
  ]
};

const iotBlockTypes = /^(arduino_blynk_|arduino_wifi_|arduino_http_|arduino_mqtt_|arduino_iot_)/;
const beginnerBlockOrder = ['arduino_led_builtin', 'arduino_blink_pin', 'arduino_digital_write', 'arduino_digital_read', 'arduino_analog_read', 'arduino_button_pressed'];
const iotBlocks: Blockly.utils.toolbox.ToolboxItemInfo[] = [];
const toolboxCategories: Blockly.utils.toolbox.ToolboxItemInfo[] = (toolboxBase.contents ?? []).map((item: any) => {
  if (item.kind !== 'category' || !Array.isArray(item.contents)) return item;
  const contents = item.contents.filter((block: Blockly.utils.toolbox.ToolboxItemInfo) => {
    if (block.kind !== 'block' || !iotBlockTypes.test((block as Blockly.utils.toolbox.BlockInfo).type ?? '')) return true;
    iotBlocks.push(block);
    return false;
  }).sort((a: Blockly.utils.toolbox.ToolboxItemInfo, b: Blockly.utils.toolbox.ToolboxItemInfo) => {
    const rank = (block: Blockly.utils.toolbox.ToolboxItemInfo) => block.kind === 'block' ? beginnerBlockOrder.indexOf((block as Blockly.utils.toolbox.BlockInfo).type ?? '') : -1;
    const rankA = rank(a);
    const rankB = rank(b);
    return (rankA < 0 ? 99 : rankA) - (rankB < 0 ? 99 : rankB);
  });
  return { ...item, contents };
});
const beginnerCategoryOrder = ['Input/Output', 'Sensors', 'Control', 'Logic', 'Loops'];
toolboxCategories.sort((a: any, b: any) => {
  if (a.kind !== 'category' || b.kind !== 'category') return 0;
  const nameA = String(a.name ?? '').replace(/^.*?\s/, '');
  const nameB = String(b.name ?? '').replace(/^.*?\s/, '');
  const rankA = beginnerCategoryOrder.indexOf(nameA);
  const rankB = beginnerCategoryOrder.indexOf(nameB);
  return (rankA < 0 ? 99 : rankA) - (rankB < 0 ? 99 : rankB);
});
toolboxCategories.push({
  kind: 'category',
  name: 'IoT',
  colour: CATEGORY_COLORS.communication,
  contents: iotBlocks,
  id: undefined,
  categorystyle: undefined,
  cssconfig: undefined,
  hidden: undefined
});

export const toolbox: Blockly.utils.toolbox.ToolboxDefinition = {
  ...toolboxBase,
  contents: toolboxCategories
};

const CATEGORY_STYLE_BY_NAME = {
  'Input/Output': 'input_blocks',
  Sensors: 'sensors_blocks',
  Motion: 'motion_blocks',
  Control: 'control_blocks',
  Logic: 'logic_blocks',
  Loops: 'loops_blocks',
  Math: 'math_blocks',
  Text: 'text_blocks',
  Variables: 'variables_blocks',
  Functions: 'functions_blocks',
  Messaging: 'messaging_blocks',
  Color: 'color_blocks',
  Displays: 'display_blocks',
  'More Blocks': 'more_blocks'
} as const;

type BlockStyleName = (typeof CATEGORY_STYLE_BY_NAME)[keyof typeof CATEGORY_STYLE_BY_NAME];

function normalizeLegacyBlockStyles(): void {
  const styleMap = new Map<string, BlockStyleName>();
  const toolboxContents =
    typeof toolbox === 'string' ||
    !('contents' in toolbox)
      ? undefined
      : toolbox.contents;
  collectToolboxBlockStyles(toolboxContents, styleMap);

  styleMap.forEach((styleName, blockType) => {
    applyBlockStyle(blockType, styleName);
  });
}

function collectToolboxBlockStyles(
  contents: Blockly.utils.toolbox.ToolboxItemInfo[] | undefined,
  styleMap: Map<string, BlockStyleName>,
  activeStyle?: BlockStyleName
): void {
  if (!contents) return;

  contents.forEach((item) => {
    if (
      item.kind === 'category' &&
      'name' in item &&
      'contents' in item
    ) {
      const categoryName = item.name.replace(/^[^A-Za-z]+\s*/, '');
      const styleName =
        CATEGORY_STYLE_BY_NAME[categoryName as keyof typeof CATEGORY_STYLE_BY_NAME] ?? activeStyle;
      collectToolboxBlockStyles(item.contents, styleMap, styleName);
      return;
    }

    if (
      item.kind === 'block' &&
      activeStyle &&
      'type' in item &&
      typeof item.type === 'string'
    ) {
      styleMap.set(item.type, activeStyle);
    }
  });
}

function applyBlockStyle(blockType: string, styleName: BlockStyleName): void {
  const definition = Blockly.Blocks[blockType];
  if (!definition || (definition as { __superblocksStyled?: boolean }).__superblocksStyled) return;

  const originalInit = definition.init;
  definition.init = function wrappedInit(this: Blockly.Block) {
    originalInit.call(this);
    this.setStyle(styleName);

    const themeStyle = (
      blocksStudioTheme as unknown as {
        blockStyles?: Record<
          string,
          {
            colourPrimary?: string;
            colourSecondary?: string;
            colourTertiary?: string;
          }
        >;
      }
    ).blockStyles?.[styleName];

    if (themeStyle?.colourPrimary) {
      this.setColour(themeStyle.colourPrimary);
    }
  };

  (definition as { __superblocksStyled?: boolean }).__superblocksStyled = true;
}
