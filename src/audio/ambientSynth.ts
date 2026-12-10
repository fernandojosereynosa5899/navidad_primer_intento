import type { SceneId } from '../types/scene';

interface WebAudioWindow {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

interface ActiveSceneController {
  readonly id: SceneId;
  readonly bus: GainNode;
  stop: (fadeDurationSeconds: number) => void;
}

const MASTER_VOLUME = 0.18;
const CROSSFADE_SECONDS = 0.35;
const MUTE_TIME_CONSTANT = 0.04;

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as WebAudioWindow;
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function safeDisconnect(node: AudioNode | null | undefined): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Ignore already-disconnected nodes
  }
}

function safeStopSource(
  node: AudioScheduledSourceNode | null | undefined,
  when?: number,
): void {
  if (!node) return;
  try {
    if (when !== undefined) {
      node.stop(when);
    } else {
      node.stop();
    }
  } catch {
    // Ignore nodes that were already stopped or never started
  }
}

function createNoiseBuffer(
  ctx: AudioContext,
  durationSeconds: number,
  color: 'brown' | 'white',
): AudioBuffer {
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * durationSeconds));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  if (color === 'white') {
    for (let i = 0; i < sampleCount; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  let lastOut = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const white = Math.random() * 2 - 1;
    lastOut = (lastOut + 0.028 * white) / 1.028;
    data[i] = Math.max(-1, Math.min(1, lastOut * 3.2));
  }
  return buffer;
}

export class AmbientSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBuffer: Uint8Array<ArrayBuffer> = new Uint8Array(
    new ArrayBuffer(32),
  );
  private activeScene: ActiveSceneController | null = null;
  private pendingSceneId: SceneId | null = null;
  private muted = false;
  private cleanupTimers = new Set<number>();

  unlock(): void {
    const AudioCtxCtor = getAudioContextConstructor();
    if (!AudioCtxCtor) {
      return;
    }

    if (!this.ctx) {
      try {
        const ctx = new AudioCtxCtor();
        const masterGain = ctx.createGain();
        const compressor = ctx.createDynamicsCompressor();
        const analyser = ctx.createAnalyser();

        masterGain.gain.setValueAtTime(
          this.muted ? 0 : MASTER_VOLUME,
          ctx.currentTime,
        );

        compressor.threshold.setValueAtTime(-16, ctx.currentTime);
        compressor.knee.setValueAtTime(18, ctx.currentTime);
        compressor.ratio.setValueAtTime(6, ctx.currentTime);
        compressor.attack.setValueAtTime(0.005, ctx.currentTime);
        compressor.release.setValueAtTime(0.25, ctx.currentTime);

        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.82;

        masterGain.connect(compressor);
        compressor.connect(analyser);
        analyser.connect(ctx.destination);

        this.ctx = ctx;
        this.masterGain = masterGain;
        this.compressor = compressor;
        this.analyser = analyser;
      } catch {
        this.ctx = null;
        this.masterGain = null;
        this.compressor = null;
        this.analyser = null;
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }

    if (this.pendingSceneId && !this.activeScene) {
      const sceneToStart = this.pendingSceneId;
      this.pendingSceneId = null;
      this.setScene(sceneToStart);
    }
  }

  setScene(sceneId: SceneId): void {
    this.pendingSceneId = sceneId;

    if (!this.ctx || !this.masterGain) {
      return;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }

    if (this.activeScene?.id === sceneId) {
      return;
    }

    if (this.activeScene) {
      this.activeScene.stop(CROSSFADE_SECONDS);
      this.activeScene = null;
    }

    const nextScene = this.createSceneController(
      this.ctx,
      this.masterGain,
      sceneId,
    );
    const now = this.ctx.currentTime;
    nextScene.bus.gain.cancelScheduledValues(now);
    nextScene.bus.gain.setValueAtTime(0.0001, now);
    nextScene.bus.gain.linearRampToValueAtTime(1, now + CROSSFADE_SECONDS);

    this.activeScene = nextScene;
    this.pendingSceneId = null;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.ctx || !this.masterGain) {
      return;
    }

    const now = this.ctx.currentTime;
    const target = muted ? 0 : MASTER_VOLUME;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, MUTE_TIME_CONSTANT);
  }

  getFrequencyData(): Uint8Array {
    if (
      !this.analyser ||
      !this.ctx ||
      this.muted ||
      this.ctx.state !== 'running'
    ) {
      this.freqBuffer.fill(0);
      return this.freqBuffer;
    }

    this.analyser.getByteFrequencyData(this.freqBuffer);
    return this.freqBuffer;
  }

  getNormalizedEnergy(): number {
    if (
      !this.analyser ||
      !this.ctx ||
      this.muted ||
      this.ctx.state !== 'running'
    ) {
      this.freqBuffer.fill(0);
      return 0;
    }

    const data = this.getFrequencyData();
    if (data.length === 0) {
      return 0;
    }

    let sum = 0;
    for (let i = 0; i < data.length; i += 1) {
      sum += data[i];
    }
    return sum / (data.length * 255);
  }

  playWishChime(): void {
    if (!this.ctx || !this.masterGain || this.muted) {
      return;
    }

    const ctx = this.ctx;
    if (ctx.state === 'closed') {
      return;
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const chimeFilter = ctx.createBiquadFilter();
    chimeFilter.type = 'lowpass';
    chimeFilter.frequency.setValueAtTime(4200, ctx.currentTime);
    chimeFilter.Q.setValueAtTime(0.7, ctx.currentTime);
    chimeFilter.connect(this.masterGain);

    // Bright C-major pentatonic sparkle (G5, A5, C6, E6, G6)
    const chimeNotes: readonly number[] = [79, 81, 84, 88, 91];
    let remainingVoices = chimeNotes.length;
    const baseTime = ctx.currentTime;

    chimeNotes.forEach((midi, idx) => {
      const startTime = baseTime + idx * 0.065;
      const freq = midiToFreq(midi);

      const mainOsc = ctx.createOscillator();
      const overtoneOsc = ctx.createOscillator();
      const overtoneGain = ctx.createGain();
      const noteGain = ctx.createGain();

      mainOsc.type = 'sine';
      mainOsc.frequency.setValueAtTime(freq, startTime);

      overtoneOsc.type = 'triangle';
      overtoneOsc.frequency.setValueAtTime(freq * 2, startTime);
      overtoneGain.gain.setValueAtTime(0.18, startTime);
      overtoneGain.gain.exponentialRampToValueAtTime(0.002, startTime + 0.35);

      const peak = 0.24 - idx * 0.015;
      const duration = 0.95;
      noteGain.gain.setValueAtTime(0.0001, startTime);
      noteGain.gain.linearRampToValueAtTime(peak, startTime + 0.012);
      noteGain.gain.exponentialRampToValueAtTime(0.0004, startTime + duration);

      mainOsc.connect(noteGain);
      overtoneOsc.connect(overtoneGain);
      overtoneGain.connect(noteGain);
      noteGain.connect(chimeFilter);

      mainOsc.start(startTime);
      overtoneOsc.start(startTime);
      mainOsc.stop(startTime + duration + 0.04);
      overtoneOsc.stop(startTime + 0.4);

      mainOsc.onended = () => {
        safeDisconnect(mainOsc);
        safeDisconnect(overtoneOsc);
        safeDisconnect(overtoneGain);
        safeDisconnect(noteGain);
        remainingVoices -= 1;
        if (remainingVoices <= 0) {
          safeDisconnect(chimeFilter);
        }
      };
    });
  }

  playCatPurr(): void {
    if (!this.ctx || !this.masterGain || this.muted) {
      return;
    }

    const ctx = this.ctx;
    if (ctx.state === 'closed') {
      return;
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    const duration = 1.45;

    const purrOsc = ctx.createOscillator();
    const purrHarm = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const lpf = ctx.createBiquadFilter();
    const purrGain = ctx.createGain();

    purrOsc.type = 'triangle';
    purrOsc.frequency.setValueAtTime(27, now);

    purrHarm.type = 'sine';
    purrHarm.frequency.setValueAtTime(54, now);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(3.2, now);
    lfoGain.gain.setValueAtTime(0.14, now);

    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(190, now);
    lpf.Q.setValueAtTime(1.1, now);

    purrGain.gain.setValueAtTime(0.0001, now);
    purrGain.gain.linearRampToValueAtTime(0.28, now + 0.18);
    purrGain.gain.setValueAtTime(0.26, now + 0.9);
    purrGain.gain.exponentialRampToValueAtTime(0.0005, now + duration);

    lfo.connect(lfoGain);
    lfoGain.connect(purrGain.gain);
    purrOsc.connect(lpf);
    purrHarm.connect(lpf);
    lpf.connect(purrGain);
    purrGain.connect(this.masterGain);

    purrOsc.start(now);
    purrHarm.start(now);
    lfo.start(now);
    purrOsc.stop(now + duration + 0.05);
    purrHarm.stop(now + duration + 0.05);
    lfo.stop(now + duration + 0.05);

    purrOsc.onended = () => {
      safeDisconnect(purrOsc);
      safeDisconnect(purrHarm);
      safeDisconnect(lfo);
      safeDisconnect(lfoGain);
      safeDisconnect(lpf);
      safeDisconnect(purrGain);
    };
  }

  playSparkleNote(pitchOffset = 0): void {
    if (!this.ctx || !this.masterGain || this.muted) {
      return;
    }

    const ctx = this.ctx;
    if (ctx.state === 'closed') {
      return;
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    const midi = Math.max(60, Math.min(102, 84 + Math.round(pitchOffset)));
    const freq = midiToFreq(midi);

    const osc = ctx.createOscillator();
    const harmonic = ctx.createOscillator();
    const harmGain = ctx.createGain();
    const noteGain = ctx.createGain();
    const lpf = ctx.createBiquadFilter();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    harmonic.type = 'triangle';
    harmonic.frequency.setValueAtTime(freq * 2, now);
    harmGain.gain.setValueAtTime(0.16, now);
    harmGain.gain.exponentialRampToValueAtTime(0.002, now + 0.25);

    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(3800, now);

    noteGain.gain.setValueAtTime(0.0001, now);
    noteGain.gain.linearRampToValueAtTime(0.18, now + 0.01);
    noteGain.gain.exponentialRampToValueAtTime(0.0004, now + 0.65);

    osc.connect(noteGain);
    harmonic.connect(harmGain);
    harmGain.connect(noteGain);
    noteGain.connect(lpf);
    lpf.connect(this.masterGain);

    osc.start(now);
    harmonic.start(now);
    osc.stop(now + 0.68);
    harmonic.stop(now + 0.3);

    osc.onended = () => {
      safeDisconnect(osc);
      safeDisconnect(harmonic);
      safeDisconnect(harmGain);
      safeDisconnect(noteGain);
      safeDisconnect(lpf);
    };
  }

  destroy(): void {
    for (const timerId of this.cleanupTimers) {
      window.clearTimeout(timerId);
    }
    this.cleanupTimers.clear();

    if (this.activeScene) {
      this.activeScene.stop(0.02);
      this.activeScene = null;
    }

    this.pendingSceneId = null;

    safeDisconnect(this.masterGain);
    safeDisconnect(this.compressor);
    safeDisconnect(this.analyser);
    this.masterGain = null;
    this.compressor = null;
    this.analyser = null;

    if (this.ctx) {
      const ctxToClose = this.ctx;
      this.ctx = null;
      try {
        if (ctxToClose.state !== 'closed') {
          void ctxToClose.close().catch(() => undefined);
        }
      } catch {
        // Ignore close failures
      }
    }
  }

  private trackTimeout(fn: () => void, delayMs: number): number {
    const id = window.setTimeout(() => {
      this.cleanupTimers.delete(id);
      fn();
    }, delayMs);
    this.cleanupTimers.add(id);
    return id;
  }

  private createSceneController(
    ctx: AudioContext,
    destination: AudioNode,
    sceneId: SceneId,
  ): ActiveSceneController {
    switch (sceneId) {
      case 'xmasTree3D':
        return this.buildXmasTreeScene(ctx, destination);
      case 'christmasEve':
        return this.buildChristmasEveScene(ctx, destination);
      case 'liminalField':
        return this.buildLiminalFieldScene(ctx, destination);
      case 'typoTree3D':
        return this.buildTypoTreeScene(ctx, destination);
    }
  }

  /**
   * 'xmasTree3D': Lo-fi warm music box playing classic Christmas motifs
   * (inspired by Jingle Bells and Silent Night) over a soft harmonic pad.
   */
  private buildXmasTreeScene(
    ctx: AudioContext,
    destination: AudioNode,
  ): ActiveSceneController {
    const bus = ctx.createGain();
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(1950, ctx.currentTime);
    lpf.Q.setValueAtTime(0.7, ctx.currentTime);

    lpf.connect(bus);
    bus.connect(destination);

    const intervals = new Set<number>();
    const activeSources = new Set<AudioScheduledSourceNode>();
    let stopped = false;

    // Gentle harmonic pad voices cycling C -> F -> G -> C
    const padChords: readonly number[][] = [
      [60, 64, 67], // C maj
      [65, 69, 72], // F maj
      [62, 67, 71], // G6/D
      [60, 64, 67], // C maj
    ];
    let chordIndex = 0;

    const triggerPadChord = (): void => {
      if (stopped) return;
      const chord = padChords[chordIndex % padChords.length];
      chordIndex += 1;
      const now = ctx.currentTime;

      for (const midi of chord) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(midiToFreq(midi) * 0.5, now);
        osc.detune.setValueAtTime((Math.random() - 0.5) * 8, now);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.06, now + 1.2);
        gain.gain.linearRampToValueAtTime(0.0001, now + 4.9);

        osc.connect(gain);
        gain.connect(lpf);
        osc.start(now);
        osc.stop(now + 5.0);
        activeSources.add(osc);
        osc.onended = () => {
          activeSources.delete(osc);
          safeDisconnect(gain);
        };
      }
    };

    // Music box melody steps (MIDI note or null for rest)
    const melodyPattern: readonly (number | null)[] = [
      // Jingle Bells motif
      76, 76, 76, null,
      76, 76, 76, null,
      76, 79, 72, 74,
      76, null, null, null,
      // Silent Night motif
      79, 81, 79, 76,
      null, 79, 81, 79,
      76, null, 86, 86,
      83, null, 84, 84,
      79, null, null, null,
    ];
    let step = 0;

    const triggerMusicBoxNote = (): void => {
      if (stopped) return;
      const midi = melodyPattern[step % melodyPattern.length];
      step += 1;
      if (midi === null) return;

      const now = ctx.currentTime;
      const baseFreq = midiToFreq(midi);

      const bodyOsc = ctx.createOscillator();
      const overtoneOsc = ctx.createOscillator();
      const noteGain = ctx.createGain();
      const overtoneGain = ctx.createGain();

      bodyOsc.type = 'triangle';
      bodyOsc.frequency.setValueAtTime(baseFreq, now);
      // Slight lo-fi tape pitch drift
      bodyOsc.detune.setValueAtTime((Math.random() - 0.5) * 10, now);

      overtoneOsc.type = 'sine';
      overtoneOsc.frequency.setValueAtTime(baseFreq * 2, now);
      overtoneGain.gain.setValueAtTime(0.22, now);

      noteGain.gain.setValueAtTime(0.0001, now);
      noteGain.gain.linearRampToValueAtTime(0.24, now + 0.014);
      noteGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.78);

      bodyOsc.connect(noteGain);
      overtoneOsc.connect(overtoneGain);
      overtoneGain.connect(noteGain);
      noteGain.connect(lpf);

      bodyOsc.start(now);
      overtoneOsc.start(now);
      bodyOsc.stop(now + 0.82);
      overtoneOsc.stop(now + 0.82);

      activeSources.add(bodyOsc);
      activeSources.add(overtoneOsc);
      bodyOsc.onended = () => {
        activeSources.delete(bodyOsc);
        activeSources.delete(overtoneOsc);
        safeDisconnect(overtoneGain);
        safeDisconnect(noteGain);
      };
    };

    triggerPadChord();
    triggerMusicBoxNote();

    intervals.add(window.setInterval(triggerPadChord, 4600));
    intervals.add(window.setInterval(triggerMusicBoxNote, 410));

    return {
      id: 'xmasTree3D',
      bus,
      stop: (fadeDurationSeconds: number) => {
        if (stopped) return;
        stopped = true;
        for (const id of intervals) {
          window.clearInterval(id);
        }
        intervals.clear();

        const now = ctx.currentTime;
        bus.gain.cancelScheduledValues(now);
        bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), now);
        bus.gain.linearRampToValueAtTime(0.0001, now + fadeDurationSeconds);

        this.trackTimeout(() => {
          for (const src of activeSources) {
            safeStopSource(src);
          }
          activeSources.clear();
          safeDisconnect(lpf);
          safeDisconnect(bus);
        }, Math.ceil(fadeDurationSeconds * 1000) + 60);
      },
    };
  }

  /**
   * 'christmasEve': Warm fireplace crackle (brown noise + subtle bandpass sparks)
   * with sparse, warm electric piano chords/notes.
   */
  private buildChristmasEveScene(
    ctx: AudioContext,
    destination: AudioNode,
  ): ActiveSceneController {
    const bus = ctx.createGain();
    bus.connect(destination);

    const activeSources = new Set<AudioScheduledSourceNode>();
    const timers = new Set<number>();
    const intervals = new Set<number>();
    let stopped = false;

    // 1. Warm hearth rumble (filtered brown noise + slow flicker LFO)
    const brownBuffer = createNoiseBuffer(ctx, 3.0, 'brown');
    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = brownBuffer;
    rumbleSrc.loop = true;

    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.setValueAtTime(320, ctx.currentTime);
    rumbleFilter.Q.setValueAtTime(0.8, ctx.currentTime);

    const rumbleGain = ctx.createGain();
    rumbleGain.gain.setValueAtTime(0.32, ctx.currentTime);

    const flickerLfo = ctx.createOscillator();
    const flickerDepth = ctx.createGain();
    flickerLfo.type = 'sine';
    flickerLfo.frequency.setValueAtTime(0.35, ctx.currentTime);
    flickerDepth.gain.setValueAtTime(90, ctx.currentTime);

    flickerLfo.connect(flickerDepth);
    flickerDepth.connect(rumbleFilter.frequency);

    rumbleSrc.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(bus);

    rumbleSrc.start(ctx.currentTime);
    flickerLfo.start(ctx.currentTime);
    activeSources.add(rumbleSrc);
    activeSources.add(flickerLfo);

    // 2. Subtle random fireplace crackle/sparks
    const sparkBuffer = createNoiseBuffer(ctx, 0.4, 'white');
    const scheduleCrackle = (): void => {
      if (stopped) return;
      const delayMs = 95 + Math.random() * 240;
      const timerId = window.setTimeout(() => {
        timers.delete(timerId);
        if (stopped) return;

        const now = ctx.currentTime;
        const sparkSrc = ctx.createBufferSource();
        sparkSrc.buffer = sparkBuffer;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1900 + Math.random() * 2800, now);
        bp.Q.setValueAtTime(3.5 + Math.random() * 4.5, now);

        const sparkGain = ctx.createGain();
        const peak = 0.04 + Math.random() * 0.08;
        const dur = 0.012 + Math.random() * 0.026;
        sparkGain.gain.setValueAtTime(0.0001, now);
        sparkGain.gain.linearRampToValueAtTime(peak, now + 0.002);
        sparkGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        sparkSrc.connect(bp);
        bp.connect(sparkGain);
        sparkGain.connect(bus);

        const offset = Math.random() * 0.3;
        sparkSrc.start(now, offset, dur + 0.005);
        activeSources.add(sparkSrc);
        sparkSrc.onended = () => {
          activeSources.delete(sparkSrc);
          safeDisconnect(bp);
          safeDisconnect(sparkGain);
        };

        scheduleCrackle();
      }, delayMs);
      timers.add(timerId);
    };
    scheduleCrackle();

    // 3. Sparse warm electric piano notes/dyads
    const epLpf = ctx.createBiquadFilter();
    epLpf.type = 'lowpass';
    epLpf.frequency.setValueAtTime(1450, ctx.currentTime);
    epLpf.connect(bus);

    const epVoicings: readonly number[][] = [
      [65, 69, 72, 76], // Fmaj7
      [62, 65, 69, 72], // Dm7
      [58, 62, 65, 69], // Bbmaj7
      [60, 65, 67, 72], // Csus4
    ];
    let voicingIdx = 0;

    const playElectricPianoChord = (): void => {
      if (stopped) return;
      const chord = epVoicings[voicingIdx % epVoicings.length];
      voicingIdx += 1;

      chord.forEach((midi, idx) => {
        const startOffset = idx * 0.075;
        const now = ctx.currentTime + startOffset;
        const freq = midiToFreq(midi);

        const fundOsc = ctx.createOscillator();
        const tineOsc = ctx.createOscillator();
        const tineGain = ctx.createGain();
        const voiceGain = ctx.createGain();

        fundOsc.type = 'sine';
        fundOsc.frequency.setValueAtTime(freq, now);

        tineOsc.type = 'triangle';
        tineOsc.frequency.setValueAtTime(freq * 2, now);
        tineGain.gain.setValueAtTime(0.18, now);
        tineGain.gain.exponentialRampToValueAtTime(0.005, now + 0.28);

        voiceGain.gain.setValueAtTime(0.0001, now);
        voiceGain.gain.linearRampToValueAtTime(0.11, now + 0.02);
        voiceGain.gain.exponentialRampToValueAtTime(0.0005, now + 2.6);

        fundOsc.connect(voiceGain);
        tineOsc.connect(tineGain);
        tineGain.connect(voiceGain);
        voiceGain.connect(epLpf);

        fundOsc.start(now);
        tineOsc.start(now);
        fundOsc.stop(now + 2.65);
        tineOsc.stop(now + 0.32);

        activeSources.add(fundOsc);
        activeSources.add(tineOsc);
        fundOsc.onended = () => {
          activeSources.delete(fundOsc);
          activeSources.delete(tineOsc);
          safeDisconnect(tineGain);
          safeDisconnect(voiceGain);
        };
      });
    };

    playElectricPianoChord();
    intervals.add(window.setInterval(playElectricPianoChord, 3400));

    return {
      id: 'christmasEve',
      bus,
      stop: (fadeDurationSeconds: number) => {
        if (stopped) return;
        stopped = true;
        for (const id of timers) {
          window.clearTimeout(id);
        }
        timers.clear();
        for (const id of intervals) {
          window.clearInterval(id);
        }
        intervals.clear();

        const now = ctx.currentTime;
        bus.gain.cancelScheduledValues(now);
        bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), now);
        bus.gain.linearRampToValueAtTime(0.0001, now + fadeDurationSeconds);

        this.trackTimeout(() => {
          for (const src of activeSources) {
            safeStopSource(src);
          }
          activeSources.clear();
          safeDisconnect(flickerDepth);
          safeDisconnect(rumbleFilter);
          safeDisconnect(rumbleGain);
          safeDisconnect(epLpf);
          safeDisconnect(bus);
        }, Math.ceil(fadeDurationSeconds * 1000) + 60);
      },
    };
  }

  /**
   * 'liminalField': Serene nocturnal ambient pad (slow maj7/sus2 chords
   * with organic detuning, slow filter LFO, and subtle wind chimes).
   */
  private buildLiminalFieldScene(
    ctx: AudioContext,
    destination: AudioNode,
  ): ActiveSceneController {
    const bus = ctx.createGain();
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(920, ctx.currentTime);
    padFilter.Q.setValueAtTime(0.9, ctx.currentTime);

    const filterLfo = ctx.createOscillator();
    const filterLfoGain = ctx.createGain();
    filterLfo.type = 'sine';
    filterLfo.frequency.setValueAtTime(0.09, ctx.currentTime);
    filterLfoGain.gain.setValueAtTime(320, ctx.currentTime);

    filterLfo.connect(filterLfoGain);
    filterLfoGain.connect(padFilter.frequency);
    padFilter.connect(bus);
    bus.connect(destination);

    const activeSources = new Set<AudioScheduledSourceNode>();
    const intervals = new Set<number>();
    const timers = new Set<number>();
    let stopped = false;

    filterLfo.start(ctx.currentTime);
    activeSources.add(filterLfo);

    const chords: readonly number[][] = [
      [50, 57, 62, 64], // Dsus2
      [47, 54, 59, 62], // Bm7
      [43, 50, 54, 59], // Gmaj7
      [45, 52, 57, 59], // Asus2
    ];
    let chordIdx = 0;

    const triggerPadChord = (): void => {
      if (stopped) return;
      const chord = chords[chordIdx % chords.length];
      chordIdx += 1;
      const now = ctx.currentTime;

      for (const midi of chord) {
        const freq = midiToFreq(midi);
        const detuneOffsets = [-4.5, 4.5];

        for (const detuneCents of detuneOffsets) {
          const osc = ctx.createOscillator();
          const voiceGain = ctx.createGain();
          osc.type = detuneCents < 0 ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(freq, now);
          osc.detune.setValueAtTime(detuneCents, now);

          voiceGain.gain.setValueAtTime(0.0001, now);
          voiceGain.gain.linearRampToValueAtTime(0.075, now + 2.0);
          voiceGain.gain.setValueAtTime(0.075, now + 4.8);
          voiceGain.gain.linearRampToValueAtTime(0.0001, now + 7.4);

          osc.connect(voiceGain);
          voiceGain.connect(padFilter);

          osc.start(now);
          osc.stop(now + 7.5);
          activeSources.add(osc);
          osc.onended = () => {
            activeSources.delete(osc);
            safeDisconnect(voiceGain);
          };
        }
      }
    };

    const chimeNotes = [81, 83, 86, 88, 90, 93]; // A5, B5, D6, E6, F#6, A6
    const scheduleWindChime = (): void => {
      if (stopped) return;
      const delayMs = 2600 + Math.random() * 2800;
      const timerId = window.setTimeout(() => {
        timers.delete(timerId);
        if (stopped) return;

        const now = ctx.currentTime;
        const midi = chimeNotes[Math.floor(Math.random() * chimeNotes.length)];
        const osc = ctx.createOscillator();
        const chimeGain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(midiToFreq(midi), now);

        chimeGain.gain.setValueAtTime(0.0001, now);
        chimeGain.gain.linearRampToValueAtTime(0.045, now + 0.04);
        chimeGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);

        osc.connect(chimeGain);
        chimeGain.connect(bus);

        osc.start(now);
        osc.stop(now + 2.45);
        activeSources.add(osc);
        osc.onended = () => {
          activeSources.delete(osc);
          safeDisconnect(chimeGain);
        };

        scheduleWindChime();
      }, delayMs);
      timers.add(timerId);
    };

    triggerPadChord();
    intervals.add(window.setInterval(triggerPadChord, 6200));
    scheduleWindChime();

    return {
      id: 'liminalField',
      bus,
      stop: (fadeDurationSeconds: number) => {
        if (stopped) return;
        stopped = true;
        for (const id of timers) {
          window.clearTimeout(id);
        }
        timers.clear();
        for (const id of intervals) {
          window.clearInterval(id);
        }
        intervals.clear();

        const now = ctx.currentTime;
        bus.gain.cancelScheduledValues(now);
        bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), now);
        bus.gain.linearRampToValueAtTime(0.0001, now + fadeDurationSeconds);

        this.trackTimeout(() => {
          for (const src of activeSources) {
            safeStopSource(src);
          }
          activeSources.clear();
          safeDisconnect(filterLfoGain);
          safeDisconnect(padFilter);
          safeDisconnect(bus);
        }, Math.ceil(fadeDurationSeconds * 1000) + 60);
      },
    };
  }

  /**
   * 'typoTree3D': Crystalline Christmas arpeggio (celesta / soft bright 8-bit).
   */
  private buildTypoTreeScene(
    ctx: AudioContext,
    destination: AudioNode,
  ): ActiveSceneController {
    const bus = ctx.createGain();
    const sparkleFilter = ctx.createBiquadFilter();
    sparkleFilter.type = 'lowpass';
    sparkleFilter.frequency.setValueAtTime(3400, ctx.currentTime);
    sparkleFilter.Q.setValueAtTime(0.6, ctx.currentTime);

    sparkleFilter.connect(bus);
    bus.connect(destination);

    const activeSources = new Set<AudioScheduledSourceNode>();
    const intervals = new Set<number>();
    let stopped = false;

    const arpSequence: readonly number[] = [
      // Cadd9
      72, 76, 79, 86, 79, 76, 84, 79,
      // G6/B
      71, 74, 79, 83, 79, 74, 86, 79,
      // Am7
      69, 72, 76, 84, 76, 72, 83, 76,
      // Fmaj7
      65, 69, 72, 79, 72, 69, 81, 72,
    ];
    let step = 0;

    const playCrystallineStep = (): void => {
      if (stopped) return;
      const midi = arpSequence[step % arpSequence.length];
      step += 1;
      const now = ctx.currentTime;
      const freq = midiToFreq(midi);

      const celestaOsc = ctx.createOscillator();
      const chipOsc = ctx.createOscillator();
      const shimmerOsc = ctx.createOscillator();

      const chipGain = ctx.createGain();
      const shimmerGain = ctx.createGain();
      const noteGain = ctx.createGain();

      celestaOsc.type = 'sine';
      celestaOsc.frequency.setValueAtTime(freq, now);

      chipOsc.type = 'square';
      chipOsc.frequency.setValueAtTime(freq, now);
      chipGain.gain.setValueAtTime(0.12, now);

      shimmerOsc.type = 'sine';
      shimmerOsc.frequency.setValueAtTime(freq * 3, now);
      shimmerGain.gain.setValueAtTime(0.08, now);
      shimmerGain.gain.exponentialRampToValueAtTime(0.002, now + 0.14);

      noteGain.gain.setValueAtTime(0.0001, now);
      noteGain.gain.linearRampToValueAtTime(0.19, now + 0.007);
      noteGain.gain.exponentialRampToValueAtTime(0.0006, now + 0.42);

      celestaOsc.connect(noteGain);
      chipOsc.connect(chipGain);
      chipGain.connect(noteGain);
      shimmerOsc.connect(shimmerGain);
      shimmerGain.connect(noteGain);
      noteGain.connect(sparkleFilter);

      celestaOsc.start(now);
      chipOsc.start(now);
      shimmerOsc.start(now);

      celestaOsc.stop(now + 0.45);
      chipOsc.stop(now + 0.45);
      shimmerOsc.stop(now + 0.16);

      activeSources.add(celestaOsc);
      activeSources.add(chipOsc);
      activeSources.add(shimmerOsc);

      celestaOsc.onended = () => {
        activeSources.delete(celestaOsc);
        activeSources.delete(chipOsc);
        activeSources.delete(shimmerOsc);
        safeDisconnect(chipGain);
        safeDisconnect(shimmerGain);
        safeDisconnect(noteGain);
      };
    };

    playCrystallineStep();
    intervals.add(window.setInterval(playCrystallineStep, 215));

    return {
      id: 'typoTree3D',
      bus,
      stop: (fadeDurationSeconds: number) => {
        if (stopped) return;
        stopped = true;
        for (const id of intervals) {
          window.clearInterval(id);
        }
        intervals.clear();

        const now = ctx.currentTime;
        bus.gain.cancelScheduledValues(now);
        bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), now);
        bus.gain.linearRampToValueAtTime(0.0001, now + fadeDurationSeconds);

        this.trackTimeout(() => {
          for (const src of activeSources) {
            safeStopSource(src);
          }
          activeSources.clear();
          safeDisconnect(sparkleFilter);
          safeDisconnect(bus);
        }, Math.ceil(fadeDurationSeconds * 1000) + 60);
      },
    };
  }
}

export const ambientSynth = new AmbientSynth();
