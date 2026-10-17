#include <Keypad.h>
#include <IRremote.h>
#include <RTClib.h>
#include <EEPROM.h>
#include <Wire.h>

const byte superblocksKeypadRowskeypad[] = {9, 8, 7, 6};
const byte superblocksKeypadColskeypad[] = {5, 4, 3, 2};
char superblocksKeypadKeyskeypad[4][4] = {{'1','2','3','A'},{'4','5','6','B'},{'7','8','9','C'},{'*','0','#','D'}};
Keypad keypad = Keypad(makeKeymap(superblocksKeypadKeyskeypad), superblocksKeypadRowskeypad, superblocksKeypadColskeypad, 4, 4);
IRrecv ir(9);
decode_results irResults;
RTC_DS3231 superblocksRtc;
void superblocksInterruptHandler2() {
  digitalWrite(13, HIGH);
}


void superblocksI2CWrite(int address, byte value) {
  Wire.beginTransmission(address);
  Wire.write(value);
  Wire.endTransmission();
}


void setup() {
  superblocksRtc.begin();
  EEPROM.begin(512);
  Wire.begin();
  attachInterrupt(digitalPinToInterrupt(2), superblocksInterruptHandler2, RISING);

}


void loop() {
  EEPROM.write(10, 42);
  superblocksI2CWrite(0x27, 1);
  superblocksRtc.adjust(DateTime(2026, 8, 11, 10, 30, 0));
  analogSetPinAttenuation(32, ADC_11db);
}
