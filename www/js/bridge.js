/**
 * Bhakti Mala — Android WebView Native Bridge + Safe Browser Fallbacks
 * Wraps `window.BhaktiMalaBridge` and registers `window.BhaktiMalaHost`.
 */

let wakeLockSentinel = null;

const hostHandlers = {
  onVolumeKey: null,
  onBackPressed: null,
  onLifecycle: null,
  onImportResult: null,
  onExportResult: null,
};

function getNativeBridge() {
  if (typeof window !== 'undefined' && window.BhaktiMalaBridge) {
    return window.BhaktiMalaBridge;
  }
  return null;
}

/**
 * Returns true when running inside the native Android WebView host.
 * @returns {boolean}
 */
export function isNativeAndroid() {
  return Boolean(getNativeBridge());
}

/**
 * Triggers tactile haptic feedback.
 * @param {'bead'|'meru'|'mala'|'undo'|'ui'|'light'|'heavy'} [type='bead']
 */
export function haptic(type = 'bead') {
  const native = getNativeBridge();
  if (native && typeof native.haptic === 'function') {
    try {
      native.haptic(String(type));
      return;
    } catch {
      // Fall through to Web Vibration API.
    }
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    const patterns = {
      bead: 12,
      light: 10,
      ui: 10,
      undo: [10, 25, 10],
      meru: [20, 40, 35],
      quarter: [20, 40, 35],
      mala: [30, 50, 30, 50, 60],
      mala_complete: [30, 50, 30, 50, 60],
      heavy: 40,
    };
    try {
      navigator.vibrate(patterns[type] ?? 12);
    } catch {
      // Ignore unsupported vibration calls.
    }
  }
}

/**
 * Updates Android status/navigation bar colors and PWA theme-color meta tag.
 * @param {boolean} isDark
 * @param {string} bgHex
 */
export function setSystemBarTheme(isDark, bgHex) {
  if (typeof document !== 'undefined') {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && bgHex) {
      meta.setAttribute('content', bgHex);
    }
  }
  const native = getNativeBridge();
  if (native && typeof native.setSystemBarTheme === 'function') {
    try {
      native.setSystemBarTheme(Boolean(isDark), String(bgHex || '#000000'));
    } catch {
      // Ignore native bridge call errors.
    }
  }
}

/**
 * Configures hardware volume key counting mode on native Android.
 * @param {'both_plus'|'up_plus_down_undo'|'off'} mode
 */
export function setVolumeCountMode(mode) {
  const native = getNativeBridge();
  if (native && typeof native.setVolumeCountMode === 'function') {
    try {
      native.setVolumeCountMode(String(mode || 'both_plus'));
    } catch {
      // Ignore native bridge call errors.
    }
  }
}

/**
 * Keeps the screen awake during japa via native flag or Web Screen Wake Lock API.
 * @param {boolean} enabled
 */
export async function setKeepScreenOn(enabled) {
  const flag = Boolean(enabled);
  const native = getNativeBridge();
  if (native && typeof native.setKeepScreenOn === 'function') {
    try {
      native.setKeepScreenOn(flag);
      return;
    } catch {
      // Fall through to Web Wake Lock.
    }
  }
  if (typeof navigator !== 'undefined' && navigator.wakeLock) {
    try {
      if (flag) {
        if (!wakeLockSentinel) {
          wakeLockSentinel = await navigator.wakeLock.request('screen');
          wakeLockSentinel.addEventListener('release', () => {
            wakeLockSentinel = null;
          });
        }
      } else if (wakeLockSentinel) {
        await wakeLockSentinel.release();
        wakeLockSentinel = null;
      }
    } catch {
      // Wake lock can fail if page is hidden or unsupported.
    }
  }
}

/**
 * Dims the display in Dhyana AMOLED Veil mode when supported natively.
 * @param {boolean} dimmed
 */
export function setScreenDimmed(dimmed) {
  const native = getNativeBridge();
  if (native && typeof native.setScreenDimmed === 'function') {
    try {
      native.setScreenDimmed(Boolean(dimmed));
    } catch {
      // Ignore native bridge call errors.
    }
  }
}

/**
 * Enables/disables Android back-button interception (for open sheets or Dhyana veil).
 * @param {boolean} enabled
 */
export function setBackInterceptEnabled(enabled) {
  const native = getNativeBridge();
  if (native && typeof native.setBackInterceptEnabled === 'function') {
    try {
      native.setBackInterceptEnabled(Boolean(enabled));
    } catch {
      // Ignore native bridge call errors.
    }
  }
}

/**
 * Exports a text file (JSON/CSV) via Android SAF or browser Blob download.
 * @param {string} filename
 * @param {string} mimeType
 * @param {string} content
 * @returns {boolean}
 */
export function exportFile(filename, mimeType, content) {
  const native = getNativeBridge();
  if (native && typeof native.exportFile === 'function') {
    try {
      native.exportFile(String(filename), String(mimeType), String(content));
      return true;
    } catch {
      // Fall back to browser download.
    }
  }
  if (typeof document === 'undefined' || typeof Blob === 'undefined') return false;
  try {
    const blob = new Blob([content], { type: mimeType || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 1000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Requests a JSON backup file from Android SAF or browser `<input type="file">`.
 * Delivers result to the registered `onImportResult(jsonString)` host handler.
 */
export function requestImportJson() {
  const native = getNativeBridge();
  if (native && typeof native.requestImportJson === 'function') {
    try {
      native.requestImportJson();
      return;
    } catch {
      // Fall back to browser file picker.
    }
  }
  if (typeof document === 'undefined') return;
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.style.display = 'none';
  input.addEventListener('cancel', () => input.remove());
  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    if (!file) {
      input.remove();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof hostHandlers.onImportResult === 'function') {
        hostHandlers.onImportResult(String(reader.result || ''));
      }
      input.remove();
    };
    reader.onerror = () => {
      input.remove();
    };
    reader.readAsText(file);
  });
  document.body.appendChild(input);
  input.click();
}

/**
 * Registers callbacks invoked by the native Android host via `window.BhaktiMalaHost`.
 * @param {{ onVolumeKey?: Function, onBackPressed?: Function, onLifecycle?: Function, onImportResult?: Function, onExportResult?: Function }} handlers
 */
export function registerHostHandlers(handlers = {}) {
  if (typeof handlers.onVolumeKey === 'function') hostHandlers.onVolumeKey = handlers.onVolumeKey;
  if (typeof handlers.onBackPressed === 'function') hostHandlers.onBackPressed = handlers.onBackPressed;
  if (typeof handlers.onLifecycle === 'function') hostHandlers.onLifecycle = handlers.onLifecycle;
  if (typeof handlers.onImportResult === 'function') hostHandlers.onImportResult = handlers.onImportResult;
  if (typeof handlers.onExportResult === 'function') hostHandlers.onExportResult = handlers.onExportResult;
}

if (typeof window !== 'undefined') {
  window.BhaktiMalaHost = {
    onVolumeKey(direction) {
      if (typeof hostHandlers.onVolumeKey === 'function') {
        return hostHandlers.onVolumeKey(direction);
      }
      return false;
    },
    onBackPressed() {
      if (typeof hostHandlers.onBackPressed === 'function') {
        return Boolean(hostHandlers.onBackPressed());
      }
      return false;
    },
    onLifecycle(event) {
      if (typeof hostHandlers.onLifecycle === 'function') {
        hostHandlers.onLifecycle(event);
      }
    },
    onImportResult(jsonStr) {
      if (typeof hostHandlers.onImportResult === 'function') {
        hostHandlers.onImportResult(jsonStr);
      }
    },
    onExportResult(success) {
      if (typeof hostHandlers.onExportResult === 'function') {
        hostHandlers.onExportResult(Boolean(success));
      }
    },
  };
}
