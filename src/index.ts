import * as THREE from 'three';
import * as xb from 'xrblocks';
import { bgm } from './audio/backgroundMusic';
import { sfx } from './audio/soundEffects';
import { VRAetherGame } from './game/VRAetherGame';

async function bootstrap() {
  const options = new xb.Options();
  options.enableVR();
  options.enableHands();
  options.enableReticles();
  options.enableSimulator = false;
  options.camera.far = 450;
  options.xrButton.enabled = false;
  options.setAppTitle('Мир Элиар — VR MMORPG');
  options.setAppDescription(
    'VR MMORPG пролог: 7 залов, выбор языка, 15-частная IK кастомизация, бой со слизнями и портал в город.',
  );

  const game = new VRAetherGame();
  xb.add(game);

  // Meta Quest Browser (Chromium) defines navigator.xr.offerSession, which xrblocks
  // invokes automatically during init and can conflict with explicit requestSession()
  // from our custom "Войти в VR" button. Temporarily mask offerSession during init.
  const xrObj = ('xr' in navigator ? navigator.xr : null) as
    | (XRSystem & { offerSession?: unknown })
    | null;
  let maskedOfferSession = false;
  let savedOfferProp: PropertyDescriptor | undefined;
  if (xrObj && typeof xrObj.offerSession === 'function') {
    try {
      savedOfferProp = Object.getOwnPropertyDescriptor(xrObj, 'offerSession');
      Object.defineProperty(xrObj, 'offerSession', {
        value: undefined,
        configurable: true,
        writable: true,
      });
      maskedOfferSession = true;
    } catch {
      maskedOfferSession = false;
    }
  }

  try {
    await xb.init(options);
  } finally {
    if (maskedOfferSession && xrObj) {
      try {
        if (savedOfferProp) {
          Object.defineProperty(xrObj, 'offerSession', savedOfferProp);
        } else {
          delete xrObj.offerSession;
        }
      } catch {
        // Ignore restore failures
      }
    }
  }

  const entryScreen = document.getElementById('entry-screen');
  const nameInput = document.getElementById('input-player-name') as HTMLInputElement | null;
  const nameError = document.getElementById('entry-name-error');
  const btnEnterVR = document.getElementById('btn-enter-vr') as HTMLButtonElement | null;
  const btnEnterBrowser = document.getElementById('btn-enter-browser') as HTMLButtonElement | null;
  const vrStatus = document.getElementById('entry-vr-status');

  try {
    const savedName = localStorage.getItem('eliar_player_name');
    if (savedName && nameInput) {
      nameInput.value = savedName;
    }
  } catch {
    // Ignore storage access restrictions
  }

  nameInput?.addEventListener('input', () => {
    nameInput.classList.remove('error');
    nameError?.classList.add('hidden');
  });

  const validateAndApplyName = (): boolean => {
    const raw = nameInput?.value.trim() ?? '';
    if (!raw) {
      nameInput?.classList.add('error');
      nameError?.classList.remove('hidden');
      nameInput?.focus();
      return false;
    }
    try {
      localStorage.setItem('eliar_player_name', raw);
    } catch {
      // Ignore storage access restrictions
    }
    game.setPlayerName(raw);
    return true;
  };

  // Deduplicate optionalFeatures in webXRSessionManager for clean Quest 3 negotiation
  const sessionManager = xb.core.webXRSessionManager;
  const mgrOpts = sessionManager?.getSessionOptions?.();
  if (mgrOpts?.optionalFeatures) {
    mgrOpts.optionalFeatures = Array.from(new Set(mgrOpts.optionalFeatures));
  }

  // Check WebXR immersive-vr capability (Meta Quest 3 / Wolvic / Android XR / PCVR)
  let vrSupported = false;
  if ('xr' in navigator && navigator.xr) {
    try {
      vrSupported = await navigator.xr.isSessionSupported('immersive-vr');
    } catch {
      vrSupported = false;
    }
  }

  if (!vrSupported && vrStatus) {
    vrStatus.textContent =
      'На этом устройстве шлем WebXR не обнаружен — используйте «Браузерный режим» или откройте ссылку в браузере Quest 3.';
  }

  const formatVRError = (err: unknown): string => {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    if (msg.includes('SecurityError')) {
      return 'Доступ к VR ограничен политикой окна (SecurityError). Откройте страницу напрямую в браузере Quest 3 или в новой вкладке.';
    }
    return `Не удалось войти в VR (${msg}). Попробуйте ещё раз или выберите «Браузерный режим».`;
  };

  if (sessionManager) {
    sessionManager.addEventListener(xb.WebXRSessionEventType.SESSION_START, () => {
      entryScreen?.classList.add('hidden');
      if (btnEnterVR) btnEnterVR.disabled = false;
      if (vrStatus) vrStatus.textContent = '';
    });

    sessionManager.addEventListener(xb.WebXRSessionEventType.SESSION_ERROR, (ev) => {
      const error = (ev as unknown as { error?: unknown }).error;
      entryScreen?.classList.remove('hidden');
      if (btnEnterVR) btnEnterVR.disabled = false;
      if (vrStatus) {
        vrStatus.textContent = formatVRError(error);
      }
    });

    sessionManager.addEventListener(xb.WebXRSessionEventType.SESSION_END, () => {
      if (btnEnterVR) btnEnterVR.disabled = false;
      if (!game.isBrowserModeActive()) {
        entryScreen?.classList.remove('hidden');
      }
    });
  }

  btnEnterVR?.addEventListener('click', () => {
    if (!validateAndApplyName()) return;

    if (!('xr' in navigator) || !navigator.xr) {
      if (vrStatus) {
        vrStatus.textContent =
          'WebXR не поддерживается в этом браузере. Нажмите «Браузерный режим (Клавиатура)».';
      }
      return;
    }

    btnEnterVR.disabled = true;
    if (vrStatus) {
      vrStatus.textContent = 'Запуск VR-режима...';
    }

    // Request WebXR session immediately inside click handler to preserve user activation
    try {
      if (sessionManager && sessionManager.isXRSupported()) {
        sessionManager.startSession();
      } else {
        void navigator.xr
          .requestSession('immersive-vr', {
            optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
          })
          .then(async (session) => {
            const internalStart = (
              sessionManager as unknown as
                | { onSessionStartedInternal?: (s: XRSession) => Promise<void> }
                | undefined
            )?.onSessionStartedInternal;
            if (internalStart) {
              await internalStart(session);
            } else if (xb.core.renderer instanceof THREE.WebGLRenderer) {
              await xb.core.renderer.xr.setSession(session);
              entryScreen?.classList.add('hidden');
            }
          })
          .catch((err) => {
            entryScreen?.classList.remove('hidden');
            btnEnterVR.disabled = false;
            if (vrStatus) vrStatus.textContent = formatVRError(err);
          });
      }
    } catch (err) {
      entryScreen?.classList.remove('hidden');
      btnEnterVR.disabled = false;
      if (vrStatus) vrStatus.textContent = formatVRError(err);
    }

    sfx.unlock();
    bgm.unlock();
  });

  btnEnterBrowser?.addEventListener('click', () => {
    if (!validateAndApplyName()) return;
    sfx.unlock();
    bgm.unlock();
    entryScreen?.classList.add('hidden');
    game.activateBrowserMode();
  });
}

document.addEventListener('DOMContentLoaded', () => {
  void bootstrap();
});
