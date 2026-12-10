export type SceneId = 'xmasTree3D' | 'christmasEve' | 'liminalField' | 'typoTree3D';

export type CameraMode = 'auto' | 'free';

export interface SceneDescriptor {
  id: SceneId;
  tabLabel: string;
  subtitle: string;
  rendererType: 'webgl' | '2d';
  accentColor: string;
  dedicationTemplate: (name: string) => string;
  createEngine: () => SceneEngine;
}

export interface SceneEngine {
  readonly id: SceneId;
  readonly rendererType: 'webgl' | '2d';
  init(canvas: HTMLCanvasElement, recipientName: string): void;
  resize(width: number, height: number, dpr: number): void;
  update(dt: number, elapsed: number): void;
  render(): void;
  destroy(): void;
  setCameraMode(mode: CameraMode): void;
  triggerWish(): void;
  setAudioLevel?(level: number): void;
  setMessageHandler?(handler: (message: string) => void): void;
}
