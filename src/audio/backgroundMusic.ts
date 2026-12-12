const CALM_TRACKS = [
  '/assets/audio/Fon_001_dc0e98e5.mp3',
  '/assets/audio/Fon_007_f7a41f2f.mp3',
] as const;

const ALERT_TRACKS = [
  '/assets/audio/Trevoga_1_add0a704.mp3',
  '/assets/audio/Trevoga_2_4389bfea.mp3',
] as const;

export type MusicMood = 'calm' | 'alert';

interface DeckConfig {
  tracks: readonly string[];
  targetVolume: number;
  fadeInSpeed: number;
  fadeOutSpeed: number;
  minRestartDelay: number;
  maxRestartDelay: number;
  reselectAfterPauseSec: number;
}

class MusicDeck {
  private audio: HTMLAudioElement | null = null;
  private currentTrackIndex = -1;
  private currentVolume = 0;
  private waitingToStart = false;
  private nextTrackDelay = 0;
  private pausedDuration = 0;
  private playPending = false;

  constructor(private readonly config: DeckConfig) {}

  public ensureAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (!this.audio) {
      const el = new Audio();
      el.preload = 'metadata';
      el.loop = false;
      el.volume = 0;
      el.addEventListener('ended', this.handleTrackEnded);
      el.addEventListener('error', this.handleTrackError);
      this.audio = el;
    }
    return this.audio;
  }

  private pickRandomTrackIndex(avoidImmediateRepeat: boolean): number {
    const count = this.config.tracks.length;
    if (count <= 1) return 0;
    if (avoidImmediateRepeat && this.currentTrackIndex >= 0 && Math.random() < 0.72) {
      const pool = this.config.tracks.map((_, i) => i).filter((i) => i !== this.currentTrackIndex);
      return pool[Math.floor(Math.random() * pool.length)];
    }
    return Math.floor(Math.random() * count);
  }

  private loadRandomTrack(avoidImmediateRepeat: boolean) {
    const audio = this.ensureAudio();
    if (!audio) return;
    this.currentTrackIndex = this.pickRandomTrackIndex(avoidImmediateRepeat);
    audio.src = this.config.tracks[this.currentTrackIndex];
    audio.currentTime = 0;
  }

  private tryPlay() {
    const audio = this.ensureAudio();
    if (!audio || this.playPending) return;
    if (!audio.src) {
      this.loadRandomTrack(false);
    }
    if (!audio.paused) return;

    this.playPending = true;
    const p = audio.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        this.playPending = false;
      }).catch(() => {
        this.playPending = false;
      });
    } else {
      this.playPending = false;
    }
  }

  private handleTrackEnded = () => {
    const span = this.config.maxRestartDelay - this.config.minRestartDelay;
    this.waitingToStart = true;
    this.nextTrackDelay = this.config.minRestartDelay + Math.random() * span;
    this.currentVolume = 0;
    if (this.audio) this.audio.volume = 0;
  };

  private handleTrackError = () => {
    this.playPending = false;
    this.waitingToStart = true;
    this.nextTrackDelay = 2.0;
  };

  public prepareForActivation(freshRandomOnFirstStart = false) {
    if (this.currentTrackIndex < 0) {
      this.loadRandomTrack(false);
      this.pausedDuration = 0;
    } else if (this.pausedDuration > this.config.reselectAfterPauseSec) {
      this.loadRandomTrack(!freshRandomOnFirstStart);
      this.pausedDuration = 0;
      this.waitingToStart = false;
    }
  }

  public startIfReady(unlocked: boolean) {
    if (!unlocked || this.waitingToStart) return;
    this.tryPlay();
  }

  public update(dt: number, shouldPlay: boolean, countPauseDuration: boolean) {
    const audio = this.audio;
    if (!audio) return;

    if (shouldPlay && this.waitingToStart) {
      this.nextTrackDelay -= dt;
      if (this.nextTrackDelay <= 0) {
        this.waitingToStart = false;
        this.loadRandomTrack(true);
        this.tryPlay();
      }
      return;
    }

    if (shouldPlay) {
      if (audio.paused && !this.playPending) {
        this.tryPlay();
      }
      this.pausedDuration = 0;
      if (!audio.paused) {
        this.currentVolume = Math.min(
          this.config.targetVolume,
          this.currentVolume + this.config.fadeInSpeed * dt,
        );
        audio.volume = this.currentVolume;
      }
    } else {
      if (this.currentVolume > 0.001) {
        this.currentVolume = Math.max(0, this.currentVolume - this.config.fadeOutSpeed * dt);
        audio.volume = this.currentVolume;
      } else {
        this.currentVolume = 0;
        audio.volume = 0;
        if (!audio.paused) {
          audio.pause();
        }
        if (countPauseDuration) {
          this.pausedDuration += dt;
        }
      }
    }
  }

  public dispose() {
    if (this.audio) {
      this.audio.pause();
      this.audio.removeEventListener('ended', this.handleTrackEnded);
      this.audio.removeEventListener('error', this.handleTrackError);
      this.audio.src = '';
      this.audio = null;
    }
  }
}

class BackgroundMusicManager {
  private readonly calmDeck = new MusicDeck({
    tracks: CALM_TRACKS,
    targetVolume: 0.28,
    fadeInSpeed: 0.16,
    fadeOutSpeed: 0.38,
    minRestartDelay: 1.8,
    maxRestartDelay: 4.3,
    reselectAfterPauseSec: 6.0,
  });

  private readonly alertDeck = new MusicDeck({
    tracks: ALERT_TRACKS,
    targetVolume: 0.30,
    fadeInSpeed: 0.48,
    fadeOutSpeed: 0.28,
    minRestartDelay: 0.35,
    maxRestartDelay: 0.9,
    reselectAfterPauseSec: 2.5,
  });

  private unlocked = false;
  private active = false;
  private mood: MusicMood = 'calm';

  private getActiveDeck(): MusicDeck {
    return this.mood === 'calm' ? this.calmDeck : this.alertDeck;
  }

  public unlock() {
    this.unlocked = true;
    this.calmDeck.ensureAudio();
    this.alertDeck.ensureAudio();
    if (this.active) {
      const deck = this.getActiveDeck();
      deck.prepareForActivation(this.mood === 'alert');
      deck.startIfReady(true);
    }
  }

  public setActive(active: boolean) {
    if (this.active === active) return;
    this.active = active;
    if (active) {
      const deck = this.getActiveDeck();
      deck.prepareForActivation(this.mood === 'alert');
      deck.startIfReady(this.unlocked);
    }
  }

  public setMood(mood: MusicMood) {
    if (this.mood === mood) return;
    this.mood = mood;
    if (this.active) {
      const deck = this.getActiveDeck();
      deck.prepareForActivation(mood === 'alert');
      deck.startIfReady(this.unlocked);
    }
  }

  public setCalm(isCalm: boolean) {
    this.setMood(isCalm ? 'calm' : 'alert');
  }

  public update(dt: number) {
    const canPlay = this.unlocked && this.active;
    this.calmDeck.update(dt, canPlay && this.mood === 'calm', this.active && this.mood !== 'calm');
    this.alertDeck.update(dt, canPlay && this.mood === 'alert', this.active && this.mood !== 'alert');
  }

  public dispose() {
    this.calmDeck.dispose();
    this.alertDeck.dispose();
  }
}

export const bgm = new BackgroundMusicManager();
