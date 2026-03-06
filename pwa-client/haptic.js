// haptic.js — Vibration feedback wrapper for touch events

(function () {
  'use strict';

  /**
   * Internal helper — calls navigator.vibrate only when available.
   * @param {number|number[]} pattern
   */
  function vibrate(pattern) {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch (err) {
        // Silently ignore — vibration API may be restricted in some contexts
      }
    }
  }

  /** Fired when WebSocket connection is successfully established. */
  function onConnect() {
    vibrate(50);
  }

  /** Fired when WebSocket disconnects or connection is lost. */
  function onDisconnect() {
    vibrate(100);
  }

  /** Fired when scroll mode toggle button is pressed. */
  function onScrollToggle() {
    vibrate(30);
  }

  /** Fired on connection error (pattern: double-pulse). */
  function onConnectionError() {
    vibrate([50, 30, 50]);
  }

  // Expose on global so ui.js and app.js can call these
  window.Haptic = {
    onConnect,
    onDisconnect,
    onScrollToggle,
    onConnectionError,
  };
})();
