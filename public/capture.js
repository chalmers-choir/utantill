// Stamp microphone blocks on the same audio clock that schedules the choir.
class Capture extends AudioWorkletProcessor {
  buffer = new Float32Array(1024);
  used = 0;
  process(inputs) {
    const input = inputs[0]?.[0];
    if (input) {
      for (let i = 0; i < input.length; i++) {
        if (!this.used) this.start = currentFrame + i;
        this.buffer[this.used++] = input[i];
        if (this.used === this.buffer.length) {
          this.port.postMessage({ start: this.start, data: this.buffer });
          this.used = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("capture", Capture);
