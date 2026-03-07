// ui.js — Status bar rendering, scroll toggle button, WakeLock management

(function () {
  'use strict';

  // ── State ────────────────────────────────────────────────────────────────
  let _scrollMode = false;
  let _wakeLock = null;

  // ── DOM references (populated after DOMContentLoaded) ────────────────────
  let statusDot = null;
  let statusText = null;
  let scrollToggleBtn = null;

  // ── Status bar ───────────────────────────────────────────────────────────

  /**
   * Update the status bar to reflect the current connection state.
   * Valid states: 'connected' | 'reconnecting' | 'offline' | 'expired' | 'full' | 'blocked'
   * @param {string} state
   */
  function updateStatus(state) {
    if (!statusDot || !statusText) return;

    switch (state) {
      case 'connected':
        statusDot.textContent = '\u{1F7E2}'; // green circle
        statusText.textContent = '연결됨';
        statusText.style.color = '#22c55e';
        break;

      case 'reconnecting':
        statusDot.textContent = '\u{1F7E1}'; // yellow circle
        statusText.textContent = '재연결 중\u2026';
        statusText.style.color = '#eab308';
        break;

      case 'offline':
        statusDot.textContent = '\u{1F534}'; // red circle
        statusText.textContent = '오프라인';
        statusText.style.color = '#ef4444';
        break;

      case 'expired':
        statusDot.textContent = '\u{1F480}'; // skull
        statusText.textContent = 'QR 만료됨 \u2014 PC에서 새 QR을 생성하세요';
        statusText.style.color = '#f97316';
        break;

      case 'full':
        statusDot.textContent = '\u{1F534}'; // red circle
        statusText.textContent = '방 꽉 참 \u2014 폰 1대만 연결 가능';
        statusText.style.color = '#ef4444';
        break;

      case 'blocked':
        statusDot.textContent = '\u26D4'; // no entry sign
        statusText.textContent = '\u26D4 차단됨 \u2014 PC 소유자에게 문의';
        statusText.style.color = '#ef4444';
        break;

      default:
        statusDot.textContent = '\u{1F534}';
        statusText.textContent = '알 수 없는 상태';
        statusText.style.color = '#ef4444';
    }
  }

  // ── Scroll toggle ────────────────────────────────────────────────────────

  /** Returns the current scroll mode state. */
  function isScrollMode() {
    return _scrollMode;
  }

  /** Toggles scroll mode and updates the button appearance + haptic feedback. */
  function toggleScrollMode() {
    _scrollMode = !_scrollMode;
    _applyScrollButtonStyle();
    window.Haptic.onScrollToggle();
  }

  function _applyScrollButtonStyle() {
    if (!scrollToggleBtn) return;

    if (_scrollMode) {
      scrollToggleBtn.textContent = '스크롤 ON';
      scrollToggleBtn.style.backgroundColor = '#16a34a';
      scrollToggleBtn.style.color = '#ffffff';
    } else {
      scrollToggleBtn.textContent = '스크롤 OFF';
      scrollToggleBtn.style.backgroundColor = '#27272a';
      scrollToggleBtn.style.color = '#a1a1aa';
    }
  }

  // ── WakeLock ─────────────────────────────────────────────────────────────

  async function _requestWakeLock() {
    if (typeof navigator === 'undefined') return;

    if (navigator.wakeLock) {
      try {
        _wakeLock = await navigator.wakeLock.request('screen');
        _wakeLock.addEventListener('release', () => {
          _wakeLock = null;
        });
      } catch (err) {
        // WakeLock request may be denied (e.g. page not visible)
      }
    } else {
      // iOS Safari does not support the WakeLock API
      // Log a hint only — no functional fallback available in PWA context
      if (typeof console !== 'undefined') {
        console.info('[PhoneTrackpad] WakeLock unavailable on iOS — screen may sleep');
      }
    }
  }

  // Re-acquire WakeLock when the page becomes visible again
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && !_wakeLock) {
      _requestWakeLock();
    }
  });

  // ── Click / R-Click buttons ───────────────────────────────────────────────

  function _sendClick(button) {
    if (window.AppWS && window.AppWS.readyState === WebSocket.OPEN) {
      window.AppWS.send(JSON.stringify({ type: 'click', button: button }));
    }
  }

  // ── Initialisation ───────────────────────────────────────────────────────

  function init() {
    statusDot = document.getElementById('status-dot');
    statusText = document.getElementById('status-text');
    scrollToggleBtn = document.getElementById('scroll-toggle-btn');

    // Scroll toggle
    if (scrollToggleBtn) {
      _applyScrollButtonStyle();
      scrollToggleBtn.addEventListener('click', function (e) {
        e.preventDefault();
        toggleScrollMode();
      });
    }

    // L-Click button
    const lClickBtn = document.getElementById('lclick-btn');
    if (lClickBtn) {
      lClickBtn.addEventListener('click', function (e) {
        e.preventDefault();
        _sendClick('left');
      });
    }

    // R-Click button
    const rClickBtn = document.getElementById('rclick-btn');
    if (rClickBtn) {
      rClickBtn.addEventListener('click', function (e) {
        e.preventDefault();
        _sendClick('right');
      });
    }

    // Initial status
    updateStatus('offline');

    // Request WakeLock
    _requestWakeLock();
  }

  // Run after DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // ── Public API ────────────────────────────────────────────────────────────
  window.UI = {
    updateStatus,
    toggleScrollMode,
    isScrollMode,
  };
})();
