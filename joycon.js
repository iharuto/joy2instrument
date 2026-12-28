// Joy-Con 2 BLE connection sequence adapted from mascii's MIT-licensed demo.
// Wire offsets cross-checked against everything-imu and joycon2py; see NOTICE.
const SERVICE = 'ab7de9be-89fe-49ad-828f-118f09df7fd0';
const INPUT = 'ab7de9be-89fe-49ad-828f-118f09df7fd2';
const WRITE = '649d4ac9-8eb7-4e6c-af44-1ea54fe5f005';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function decodeReport(view, side) {
  if (!(view instanceof DataView) || view.byteLength < 60) return null;
  const xyz = (offset, factor) => [0, 2, 4].map(i => view.getInt16(offset+i,true)*factor);
  const bits = view.getUint8(side === 'L' ? 6 : 4);
  return {
    // Native local sensor axes: no inferred position or yaw.
    accel: xyz(0x30, 1/4096), // g
    gyro: xyz(0x36, 34.8/32767), // rad/s, approximate sensor scale
    buttons: side === 'L'
      ? {reset:!!(bits&8), mute:!!(bits&1), higher:!!(bits&2), lower:!!(bits&4)}
      : {reset:!!(bits&8), mute:!!(bits&4), higher:!!(bits&2), lower:!!(bits&1)},
    length: view.byteLength,
  };
}

export class JoyCon {
  constructor(side, onSample, onStatus) {
    this.side = side; this.onSample = onSample; this.onStatus = onStatus;
    this.device = null; this.input = null;
    this.handleInput = event => {
      const view = event.target.value;
      const sample = decodeReport(view, side);
      if (sample) this.onSample({...sample, t:performance.now()/1000});
      else this.onStatus('short report (' + (view?.byteLength ?? 0) + ' bytes)');
    };
    this.handleDisconnect = () => {
      this.input?.removeEventListener('characteristicvaluechanged', this.handleInput);
      this.input = null; this.onStatus('disconnected');
    };
  }
  async connect() {
    if (!navigator.bluetooth) throw new Error('Web Bluetooth unavailable. Use desktop Chrome or Edge over HTTPS/localhost.');
    const pid = this.side === 'L' ? 0x67 : 0x66;
    this.device = await navigator.bluetooth.requestDevice({
      filters:[{manufacturerData:[{companyIdentifier:0x0553,
        dataPrefix:new Uint8Array([0,0,0,0,0,pid,0x20]),
        mask:new Uint8Array([0,0,0,0,0,0xff,0xff])}]},
        {name:'Joy-Con 2 (' + this.side + ')'}],
      optionalServices:[SERVICE],
    });
    this.device.addEventListener('gattserverdisconnected',this.handleDisconnect);
    try {
      this.onStatus('connecting');
      const gatt = await this.device.gatt.connect();
      const service = await gatt.getPrimaryService(SERVICE);
      const write = await service.getCharacteristic(WRITE);
      // Only the fixed initialization commands from the working public demo.
      // No arbitrary subcommands, bonding, flash writes or firmware changes.
      for (const command of [
        [0x09,0x91,0x01,0x07,0,0x08,0,0,1,0,0,0,0,0,0,0],
        [0x0c,0x91,0x01,0x02,0,0x04,0,0,0xff,0,0,0],
        [0x0c,0x91,0x01,0x04,0,0x04,0,0,0xff,0,0,0],
      ]) {
        await write.writeValueWithoutResponse(new Uint8Array(command));
        await sleep(500);
      }
      this.input = await service.getCharacteristic(INPUT);
      this.input.addEventListener('characteristicvaluechanged',this.handleInput);
      await this.input.startNotifications();
      this.onStatus('connected');
    } catch(error) {
      this.disconnect();
      throw error;
    }
  }
  disconnect() {
    this.input?.removeEventListener('characteristicvaluechanged',this.handleInput);
    this.input = null;
    if (this.device) {
      this.device.removeEventListener('gattserverdisconnected',this.handleDisconnect);
      if (this.device.gatt?.connected) this.device.gatt.disconnect();
    }
    this.device = null;
    this.onStatus('disconnected');
  }
}
