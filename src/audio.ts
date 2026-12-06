type SoundName =
  | 'start'
  | 'rotate'
  | 'lock'
  | 'drop'
  | 'clear'
  | 'gameover';

export class SoundEngine {
  enabled = true;

  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.master) {
      this.master.gain.value = enabled ? 0.16 : 0;
    }
  }

  unlock(): void {
    if (!this.enabled) return;
    try {
      if (!this.context) {
        const Context =
          window.AudioContext ??
          (
            window as unknown as {
              webkitAudioContext?: typeof AudioContext;
            }
          ).webkitAudioContext;
        if (!Context) return;

        this.context = new Context();
        this.master = this.context.createGain();
        this.master.gain.value = 0.16;
        this.master.connect(this.context.destination);
        this.buildNoise();
      }

      if (this.context.state === 'suspended') {
        void this.context.resume();
      }
    } catch {
      // Audio is a progressive enhancement.
    }
  }

  play(name: SoundName, combo = 1): void {
    if (!this.enabled) return;
    this.unlock();
    if (!this.context || !this.master) return;

    const now = this.context.currentTime;
    switch (name) {
      case 'start':
        this.tone(392, 0.09, now, 'triangle', 0.06);
        this.tone(587.33, 0.16, now + 0.08, 'triangle', 0.06);
        break;
      case 'rotate':
        this.tone(340, 0.035, now, 'square', 0.018, 180);
        break;
      case 'lock':
        this.noise(0.09, now, 620, 0.05);
        this.tone(92, 0.1, now, 'sine', 0.055, 58);
        break;
      case 'drop':
        this.tone(120, 0.12, now, 'sine', 0.06, 48);
        this.noise(0.06, now, 1100, 0.02);
        break;
      case 'clear': {
        const lift = Math.min(combo, 8);
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((frequency, index) => {
          this.tone(
            frequency * (1 + (lift - 1) * 0.035),
            0.11,
            now + index * 0.045,
            'sine',
            0.045,
          );
        });
        this.noise(0.18, now + 0.05, 2800, 0.018);
        break;
      }
      case 'gameover':
        this.tone(220, 0.18, now, 'triangle', 0.05, 196);
        this.tone(164.81, 0.24, now + 0.15, 'triangle', 0.05, 130);
        this.tone(110, 0.42, now + 0.33, 'sine', 0.055, 72);
        break;
    }
  }

  private tone(
    frequency: number,
    duration: number,
    start: number,
    type: OscillatorType,
    volume: number,
    endFrequency?: number,
  ): void {
    if (!this.context || !this.master) return;

    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (endFrequency) {
      oscillator.frequency.exponentialRampToValueAtTime(
        Math.max(20, endFrequency),
        start + duration,
      );
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      start + duration,
    );

    oscillator.connect(gain);
    gain.connect(this.master);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  private noise(
    duration: number,
    start: number,
    cutoff: number,
    volume: number,
  ): void {
    if (!this.context || !this.master || !this.noiseBuffer) return;

    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();

    source.buffer = this.noiseBuffer;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, start);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      start + duration,
    );

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start(start);
    source.stop(start + duration + 0.02);
  }

  private buildNoise(): void {
    if (!this.context) return;

    const length = Math.floor(this.context.sampleRate * 0.4);
    const buffer = this.context.createBuffer(
      1,
      length,
      this.context.sampleRate,
    );
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      channel[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }
}
