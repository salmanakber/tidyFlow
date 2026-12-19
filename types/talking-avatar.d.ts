declare module '@interviewflowai/talking-avatar' {
  export class TalkingAvatar {
    constructor(options: {
      container: HTMLElement;
      avatarUrl?: string;
      modelUrl?: string;
      morphTargets?: Record<string, string | string[]>;
    });
    setAvatar(url: string, morphTargets?: Record<string, string | string[]>): Promise<void>;
    speak(audio: Blob | ArrayBuffer | string): Promise<void>;
    attachStream(stream: MediaStream): Promise<void>;
    stopSpeaking(): void;
    setStatus(status: 'listening' | 'thinking'): void;
    dispose(): void;
  }
}
