// Hands the microphone to the page in blocks of 100 ms at 16 kHz.
class WestRecorderTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Int16Array(1600);
    this.used = 0;
  }

  process([channels]) {
    const length = channels[0]?.length ?? 0;
    for (let i = 0; i < length; i++) {
      let sample = 0;
      for (const channel of channels) sample += channel[i];
      sample = Math.max(-1, Math.min(1, sample / channels.length));
      this.block[this.used++] = Math.round(sample * 32767);
      if (this.used === this.block.length) {
        this.port.postMessage(this.block.buffer, [this.block.buffer]);
        this.block = new Int16Array(1600);
        this.used = 0;
      }
    }
    return true;
  }
}
registerProcessor('west-recorder-tap', WestRecorderTap);
