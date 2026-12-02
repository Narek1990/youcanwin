/*
 * YouCanWin - advent wheel calendar
 *
 * Standalone browser script. Load it after the wheel page has mounted:
 *
 *   <script src="/path/to/wheel-calendar.js"></script>
 *
 * The calendar owns the presentation, while the existing wheel button keeps
 * ownership of authentication, spin balance, prize selection, and the native
 * result dialog. On a playable card the calendar temporarily reveals the
 * original wheel, clicks its real spin button, and returns when the native
 * dialog is closed.
 *
 * Remove the enhancement with:
 *   window.__youcanwinWheelCalendar.destroy()
 *
 * Useful QA hooks:
 *   window.__youcanwinWheelCalendar.setDate('2026-12-02')
 *   window.__youcanwinWheelCalendar.refresh()
 */
(function youcanwinWheelCalendar() {
  'use strict';

  var VERSION = '2026-12-02-v1';
  var STYLE_ID = 'youcanwin-wheel-calendar-style';
  var ROOT_SELECTOR = '[class*="wheelWrapper_wrapper"]';
  var CONTENT_SELECTOR = '[class*="wheelWrapper_content"]';
  var SPIN_BUTTON_SELECTOR = 'button[class*="spinButton"]';
  var SPIN_COUNT_SELECTOR = '[class*="spinCount"]';
  var API_ORIGIN = /(^|\.)youcan\.win$/i.test(window.location.hostname) ? '' : 'https://youcan.win';
  var API_ENDPOINT = API_ORIGIN + '/api/wheel/api/v1/WheelsSite/wheels/623';
  var ASSET_ENDPOINT = API_ORIGIN + '/api/cmsgateway/api/v1.0/AssetsSite/';
  var CARD_ASSET_BASE = 'https://cdn.jsdelivr.net/gh/Narek1990/youcanwin@main/assets/wheel-calendar';
  var STORAGE_KEY = 'youcanwin:wheel-calendar:623:used-days';
  var SOURCE_HIDDEN_CLASS = 'youcanwin-wheel-calendar-source-hidden';
  var CALENDAR_HIDDEN_CLASS = 'youcanwin-wheel-calendar-hidden';

  var FALLBACK_PRIZES = [
    ['Aviator $200', 'b3d840de-83fc-4203-aabf-13ef24297b93'],
    ['10 Free Spin', '35888503-0971-419f-b95f-30c250d9e7aa'],
    ['Try Again', '1ee89a1f-8fd8-42e7-9484-f92fd369a512'],
    ['Aviator $200', 'f96c4901-00c5-41fa-add9-a01f6b2c70b0'],
    ['10$ Cash Money', 'ea1a8ba9-811b-4f1f-8dc0-d72a69dda8a3'],
    ['Phone', 'f188f9cd-4f8e-4064-ab75-8684ea8435d6'],
    ['Aviator $10', '9b120a9e-e62a-4beb-a616-a2475ea1e53c'],
    ['50$ Cash Money', '5174b25a-8c09-41a4-a542-0c987a8bdff2'],
    ['25$ Cash Money', 'ac8bc277-8ad4-41f6-b754-40dd04c97c56'],
    ['10$ Cash Money', '25287349-3544-4fc0-b525-6d20d8e18c52'],
    ['50 Free Spins', '9ff6c775-ca90-4f3c-a2a3-58e744fc3c91'],
    ['Aviator $200', '6ea85756-896e-4bb1-9938-8d3df08fdf4b'],
    ['25 Free Spins', '0a632b2f-fd8d-4301-82e4-d45d918e93fe'],
    ['10 Free Spins', '13fc980b-07ad-423a-bb48-30864ef7950a'],
    ['Phone', '04c06f7f-c3e0-4609-ac50-bada2a53cd50'],
    ['Try Again', '55690d0f-a861-49ea-a988-a0a88a7ba123']
  ].map(function (item) {
    return { title: item[0], icon: item[1] };
  });

  if (window.__youcanwinWheelCalendar) {
    if (window.__youcanwinWheelCalendar.version === VERSION) return;
    window.__youcanwinWheelCalendar.destroy();
  }

  var state = {
    observer: null,
    retryTimer: null,
    resultPollTimer: null,
    resultFallbackTimer: null,
    wheelRoot: null,
    wheelContent: null,
    calendar: null,
    originalWheelClass: null,
    originalWheelStyle: null,
    prizes: FALLBACK_PRIZES.slice(),
    overrideDate: null,
    calendarTimer: null,
    busy: false,
    resultDialogSeen: false,
    mounted: false
  };

  window.__youcanwinWheelCalendar = {
    version: VERSION,
    mount: mount,
    refresh: mount,
    setDate: setDate,
    getDate: function () { return getNow(); },
    destroy: destroy
  };

  injectStyles();
  mount();

  state.observer = new MutationObserver(function (mutations) {
    if (state.calendar && mutations.length && mutations.every(function (mutation) {
      return state.calendar.contains(mutation.target);
    })) return;
    mount();
  });
  state.observer.observe(document.documentElement, { childList: true, subtree: true });

  var attempts = 0;
  state.retryTimer = window.setInterval(function () {
    mount();
    attempts += 1;
    if (attempts >= 40) window.clearInterval(state.retryTimer);
  }, 500);

  document.addEventListener('click', handleDocumentClick, true);

  function mount() {
    var wheelRoot = document.querySelector(ROOT_SELECTOR);
    var wheelContent = wheelRoot && wheelRoot.querySelector(CONTENT_SELECTOR);
    if (!wheelRoot || !wheelContent) return false;

    if (state.wheelRoot === wheelRoot && state.calendar && document.documentElement.contains(state.calendar)) {
      if (!state.busy) state.wheelRoot.classList.add(SOURCE_HIDDEN_CLASS);
      applyDateState();
      return true;
    }

    unmountCalendar();
    state.wheelRoot = wheelRoot;
    state.wheelContent = wheelContent;
    state.originalWheelClass = wheelRoot.className;
    state.originalWheelStyle = wheelRoot.getAttribute('style');
    state.wheelRoot.classList.add(SOURCE_HIDDEN_CLASS);

    renderCalendar(wheelRoot);
    state.mounted = true;
    state.calendarTimer = window.setInterval(function () {
      if (!state.busy) applyDateState();
    }, 1000);
    fetchWheelMetadata();
    return true;
  }

  function renderCalendar(wheelRoot) {
    var calendar = document.createElement('section');
    calendar.className = 'youcanwin-wheel-calendar';
    calendar.setAttribute('aria-label', 'Advent calendar');
    calendar.innerHTML = [
      '<div class="youcanwin-calendar-shell">',
        '<header class="youcanwin-calendar-header">',
          '<div class="youcanwin-calendar-brand"><span class="youcanwin-calendar-brand-mark">YW</span><span>YOUCANWIN</span></div>',
          '<div class="youcanwin-calendar-copy">',
            '<p class="youcanwin-calendar-kicker">NEW YEAR WHEEL REWARDS</p>',
            '<h1>ADVENT CALENDAR</h1>',
            '<p class="youcanwin-calendar-subtitle">The next window opens in <strong data-calendar-countdown>--:--:--</strong></p>',
            '<button type="button" class="youcanwin-calendar-rules">Rules</button>',
          '</div>',
          '<div class="youcanwin-calendar-date-badge"><strong data-calendar-day>1</strong><span>of 24</span></div>',
        '</header>',
        '<div class="youcanwin-calendar-rail" aria-hidden="true">',
          '<span class="youcanwin-calendar-rail-track"></span>',
          '<span class="youcanwin-calendar-rail-progress" data-calendar-progress></span>',
          '<span class="youcanwin-calendar-rail-marker" data-calendar-marker></span>',
        '</div>',
        '<p class="youcanwin-calendar-status" data-calendar-status>Choose today\'s card to spin.</p>',
        '<div class="youcanwin-calendar-grid" data-calendar-grid></div>',
        '<div class="youcanwin-calendar-legend">',
          '<span><i class="youcanwin-legend-dot is-open"></i>Open today</span>',
          '<span><i class="youcanwin-legend-dot is-locked"></i>Coming soon</span>',
          '<span><i class="youcanwin-legend-dot is-past"></i>Past days</span>',
        '</div>',
      '</div>'
    ].join('');

    var grid = calendar.querySelector('[data-calendar-grid]');
    for (var day = 1; day <= 24; day += 1) {
      grid.appendChild(createDayCard(day));
    }

    calendar.querySelector('.youcanwin-calendar-rules').addEventListener('click', showRules);
    wheelRoot.parentNode.insertBefore(calendar, wheelRoot);
    state.calendar = calendar;
    applyDateState();
  }

  function createDayCard(day) {
    var card = document.createElement('button');
    card.type = 'button';
    card.className = 'youcanwin-calendar-day day-' + day;
    card.dataset.day = String(day);
    card.setAttribute('aria-label', 'Day ' + day);
    card.innerHTML = [
      '<span class="youcanwin-day-status" aria-hidden="true"></span>',
      '<span class="youcanwin-day-art" aria-hidden="true"></span>',
      '<span class="youcanwin-day-number"></span>',
      '<span class="youcanwin-day-caption"></span>'
    ].join('');
    card.querySelector('.youcanwin-day-number').textContent = String(day);
    card.addEventListener('click', function () { handleDayClick(day); });
    setCardArtwork(card, day);
    setCardPrize(card, day);
    return card;
  }

  function setCardArtwork(card, day) {
    card.style.setProperty('--card-image', 'url("' + CARD_ASSET_BASE + '/day-' + pad(day) + '.png")');
  }

  function setCardPrize(card, day) {
    var prize = state.prizes[(day - 1) % state.prizes.length] || FALLBACK_PRIZES[(day - 1) % FALLBACK_PRIZES.length];
    var art = card.querySelector('.youcanwin-day-art');
    art.textContent = '';
    card.dataset.prizeTitle = prize && prize.title ? prize.title : '';
  }

  function applyDateState() {
    if (!state.calendar) return;
    var now = getNow();
    var today = getCalendarDay(now);
    var dayLabel = state.calendar.querySelector('[data-calendar-day]');
    var status = state.calendar.querySelector('[data-calendar-status]');
    var progress = state.calendar.querySelector('[data-calendar-progress]');
    var marker = state.calendar.querySelector('[data-calendar-marker]');
    var countdown = state.calendar.querySelector('[data-calendar-countdown]');
    var cards = state.calendar.querySelectorAll('.youcanwin-calendar-day');
    var usedDays = getUsedDays();

    dayLabel.textContent = String(Math.max(1, Math.min(24, today || 1)));
    progress.style.width = (Math.max(0, Math.min(24, today || 0)) / 24 * 100).toFixed(2) + '%';
    marker.style.left = (Math.max(0.04, Math.min(0.96, (today || 1) / 24)) * 100).toFixed(2) + '%';
    countdown.textContent = formatCountdown(getNextOpening(now, today));

    for (var i = 0; i < cards.length; i += 1) {
      var card = cards[i];
      var day = Number(card.dataset.day);
      var type = getDayState(day, now);
      var used = usedDays.indexOf(day) !== -1;
      card.classList.remove('is-open', 'is-locked', 'is-past', 'is-used', 'is-spinning');
      card.classList.add('is-' + type);
      if (used) card.classList.add('is-used');
      card.disabled = type !== 'open' || used || state.busy;
      card.setAttribute('aria-disabled', card.disabled ? 'true' : 'false');
      var stateLabel = card.querySelector('.youcanwin-day-status');
      var caption = card.querySelector('.youcanwin-day-caption');
      if (type === 'past') {
        stateLabel.textContent = '';
        caption.textContent = '';
      } else if (used) {
        stateLabel.textContent = 'USED';
        caption.textContent = 'One spin only';
      } else if (type === 'locked') {
        stateLabel.textContent = 'LOCKED';
        caption.textContent = 'Opens Dec ' + day;
      } else {
        stateLabel.textContent = 'OPEN TODAY';
        caption.textContent = 'Spin now';
      }
    }

    if (state.busy) {
      status.textContent = 'Opening the wheel…';
    } else if (today > 24) {
      status.textContent = 'This calendar is complete. Check back for the next event.';
    } else if (today < 1) {
      status.textContent = 'The first window opens on December 1.';
    } else if (isDayUsed(today)) {
      status.textContent = 'Today\'s card has already been used.';
    } else {
      status.textContent = 'Choose today\'s card to spin.';
    }
  }

  function handleDayClick(day) {
    if (state.busy || getDayState(day, getNow()) !== 'open' || isDayUsed(day)) return;
    var wheelButton = state.wheelRoot && state.wheelRoot.querySelector(SPIN_BUTTON_SELECTOR);
    if (!wheelButton) {
      setStatus('The wheel is still loading. Try again in a moment.');
      return;
    }
    if (wheelButton.disabled) {
      setStatus('No spins are available right now.');
      return;
    }

    state.busy = true;
    state.resultDialogSeen = false;
    applyDateState();
    if (state.wheelRoot) state.wheelRoot.classList.remove(SOURCE_HIDDEN_CLASS);
    if (state.calendar) state.calendar.classList.add(CALENDAR_HIDDEN_CLASS);

    window.setTimeout(function () {
      markDayUsed(day);
      wheelButton.click();
      watchForResultDialog();
    }, 70);
  }

  function watchForResultDialog() {
    clearResultTimers();
    var startedAt = Date.now();
    state.resultPollTimer = window.setInterval(function () {
      var hasDialog = hasNativeResultDialog();
      if (hasDialog) {
        state.resultDialogSeen = true;
        window.clearInterval(state.resultPollTimer);
        state.resultPollTimer = null;
        waitForDialogClose();
        return;
      }
      if (Date.now() - startedAt > 10000) {
        restoreCalendar();
      }
    }, 250);
  }

  function waitForDialogClose() {
    state.resultFallbackTimer = window.setInterval(function () {
      if (!hasNativeResultDialog()) restoreCalendar();
    }, 350);
  }

  function hasNativeResultDialog() {
    var bodyText = document.body && document.body.innerText ? document.body.innerText : '';
    if (!/(congratulations|you won|try again|no luck)/i.test(bodyText)) return false;
    return /\b(close|закрыть)\b/i.test(bodyText) || !!document.querySelector('[role="dialog"], [class*="modal" i], [class*="popup" i]');
  }

  function handleDocumentClick(event) {
    if (!state.busy) return;
    var target = event.target && event.target.closest ? event.target.closest('button, a') : null;
    if (!target || !/^(close|закрыть)$/i.test((target.textContent || '').trim())) return;
    window.setTimeout(function () {
      if (!hasNativeResultDialog()) restoreCalendar();
    }, 250);
  }

  function restoreCalendar() {
    clearResultTimers();
    state.busy = false;
    if (state.wheelRoot) state.wheelRoot.classList.add(SOURCE_HIDDEN_CLASS);
    if (state.calendar) state.calendar.classList.remove(CALENDAR_HIDDEN_CLASS);
    applyDateState();
  }

  function setStatus(message) {
    if (!state.calendar) return;
    var status = state.calendar.querySelector('[data-calendar-status]');
    if (status) status.textContent = message;
  }

  function showRules() {
    setStatus('One spin is available on the card that is open today. Past cards cannot be replayed.');
  }

  function fetchWheelMetadata() {
    fetch(API_ENDPOINT, {
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        'Accept-Language': (document.documentElement.lang || navigator.language || 'en').split('-')[0]
      }
    }).then(function (response) {
      if (!response.ok) throw new Error('Wheel metadata request failed.');
      return response.json();
    }).then(function (payload) {
      var prizes = extractPrizes(payload);
      if (!prizes.length) return;
      state.prizes = prizes;
      if (!state.calendar) return;
      var cards = state.calendar.querySelectorAll('.youcanwin-calendar-day');
      for (var i = 0; i < cards.length; i += 1) setCardPrize(cards[i], Number(cards[i].dataset.day));
    }).catch(function () {
      // The pasted wheel markup already provides a complete local fallback.
    });
  }

  function extractPrizes(payload) {
    if (!payload || typeof payload !== 'object') return [];
    var sectors = Array.isArray(payload.sectors) ? payload.sectors : [];
    var prizes = [];
    sectors.forEach(function (sector) {
      (sector && Array.isArray(sector.prizes) ? sector.prizes : []).forEach(function (prize) {
        if (prize && (prize.icon || prize.title)) prizes.push({
          title: prize.title || 'Wheel reward',
          icon: prize.icon || ''
        });
      });
    });
    return prizes;
  }

  function getDayState(day, now) {
    var currentDay = getCalendarDay(now);
    if (currentDay < 1) return 'locked';
    if (currentDay > 24) return 'past';
    if (day < currentDay) return 'past';
    if (day > currentDay) return 'locked';
    return 'open';
  }

  function getUsedDays() {
    try {
      var stored = window.localStorage.getItem(STORAGE_KEY);
      if (!stored) return [];
      var parsed = JSON.parse(stored);
      var currentYear = getNow().getFullYear();
      if (Array.isArray(parsed)) return cleanUsedDays(parsed);
      if (!parsed || parsed.year !== currentYear) return [];
      return cleanUsedDays(parsed.days);
    } catch (error) {
      return [];
    }
  }

  function cleanUsedDays(days) {
    if (!Array.isArray(days)) return [];
    return days.filter(function (day, index) {
      return Number.isInteger(day) && day >= 1 && day <= 24 && days.indexOf(day) === index;
    });
  }

  function isDayUsed(day) {
    return getUsedDays().indexOf(day) !== -1;
  }

  function markDayUsed(day) {
    var usedDays = getUsedDays();
    if (usedDays.indexOf(day) !== -1) return;
    usedDays.push(day);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        year: getNow().getFullYear(),
        days: usedDays.sort(function (left, right) { return left - right; })
      }));
    } catch (error) {
      // The visual flow remains usable if browser storage is unavailable.
    }
  }

  function getCalendarDay(date) {
    if (date.getMonth() !== 11) return date.getMonth() < 11 ? 0 : 25;
    return date.getDate();
  }

  function getNextOpening(now, currentDay) {
    if (currentDay < 1) return new Date(now.getFullYear(), 11, 1);
    if (currentDay >= 24) return new Date(now.getFullYear(), 11, 25);
    return new Date(now.getFullYear(), 11, currentDay + 1);
  }

  function formatCountdown(target) {
    var seconds = Math.max(0, Math.floor((target.getTime() - getNow().getTime()) / 1000));
    var hours = Math.floor(seconds / 3600);
    var minutes = Math.floor((seconds % 3600) / 60);
    var remainder = seconds % 60;
    return pad(hours) + ':' + pad(minutes) + ':' + pad(remainder);
  }

  function setDate(value) {
    var date = value == null ? null : new Date(value);
    if (date && Number.isNaN(date.getTime())) throw new TypeError('Calendar date must be valid.');
    state.overrideDate = date;
    applyDateState();
    return getNow();
  }

  function getNow() {
    return state.overrideDate ? new Date(state.overrideDate.getTime()) : new Date();
  }

  function assetUrl(id) {
    if (!id) return '';
    if (/^https?:\/\//i.test(id) || id.charAt(0) === '/') return id;
    return ASSET_ENDPOINT + id;
  }

  function pad(value) {
    return String(value).padStart(2, '0');
  }

  function clearResultTimers() {
    if (state.resultPollTimer) window.clearInterval(state.resultPollTimer);
    if (state.resultFallbackTimer) window.clearInterval(state.resultFallbackTimer);
    state.resultPollTimer = null;
    state.resultFallbackTimer = null;
  }

  function unmountCalendar() {
    clearResultTimers();
    if (state.calendarTimer) window.clearInterval(state.calendarTimer);
    state.calendarTimer = null;
    state.busy = false;
    if (state.calendar) state.calendar.remove();
    if (state.wheelRoot) {
      if (state.originalWheelClass != null) state.wheelRoot.className = state.originalWheelClass;
      if (state.originalWheelStyle == null) state.wheelRoot.removeAttribute('style');
      else state.wheelRoot.setAttribute('style', state.originalWheelStyle);
    }
    state.calendar = null;
    state.wheelRoot = null;
    state.wheelContent = null;
    state.originalWheelClass = null;
    state.originalWheelStyle = null;
  }

  function destroy() {
    if (state.observer) state.observer.disconnect();
    if (state.retryTimer) window.clearInterval(state.retryTimer);
    document.removeEventListener('click', handleDocumentClick, true);
    unmountCalendar();
    var style = document.getElementById(STYLE_ID);
    if (style) style.remove();
    delete window.__youcanwinWheelCalendar;
  }

  function injectStyles() {
    var existing = document.getElementById(STYLE_ID);
    if (existing) existing.remove();

    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${SOURCE_HIDDEN_CLASS} { display: none !important; }
      .${CALENDAR_HIDDEN_CLASS} { display: none !important; }

      .youcanwin-wheel-calendar {
        --calendar-ink: #f5f8ff;
        --calendar-muted: rgba(220, 232, 255, .7);
        --calendar-blue: #a7d9ff;
        --calendar-deep: #0c1421;
        --calendar-card: rgba(136, 191, 230, .66);
        --calendar-line: rgba(220, 245, 255, .72);
        box-sizing: border-box;
        position: relative;
        z-index: 20;
        width: 100%;
        min-height: 100%;
        padding: clamp(18px, 3vw, 48px) clamp(14px, 4vw, 60px) 26px;
        overflow: hidden;
        color: var(--calendar-ink);
        background-color: #071321;
        background-image: radial-gradient(circle at 8% 15%, rgba(255, 255, 255, .66) 0 1px, transparent 2px), radial-gradient(circle at 24% 72%, rgba(170, 226, 255, .55) 0 1px, transparent 2px), radial-gradient(circle at 79% 26%, rgba(255, 255, 255, .72) 0 1px, transparent 2px), radial-gradient(circle at 92% 78%, rgba(190, 231, 255, .48) 0 1px, transparent 2px), linear-gradient(180deg, rgba(3, 12, 28, .12), rgba(2, 8, 18, .86));
        background-size: 83px 71px, 137px 109px, 191px 157px, 229px 177px, auto;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        isolation: isolate;
      }

      .youcanwin-wheel-calendar::before,
      .youcanwin-wheel-calendar::after {
        content: "";
        position: absolute;
        z-index: -1;
        pointer-events: none;
        width: 240px;
        height: 240px;
        border-radius: 50%;
        background: rgba(120, 188, 242, .09);
        filter: blur(30px);
      }
      .youcanwin-wheel-calendar::before { top: -110px; left: 18%; }
      .youcanwin-wheel-calendar::after { right: 8%; bottom: -130px; }

      .youcanwin-calendar-shell { position: relative; max-width: 1240px; margin: 0 auto; }
      .youcanwin-calendar-header { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: clamp(16px, 3vw, 48px); }
      .youcanwin-calendar-brand { display: inline-flex; align-items: center; gap: 8px; color: #fff; font-size: clamp(12px, 1vw, 17px); font-weight: 800; letter-spacing: .11em; white-space: nowrap; }
      .youcanwin-calendar-brand-mark { display: grid; place-items: center; width: 32px; height: 32px; color: #06263f; font-size: 10px; letter-spacing: -.04em; border-radius: 50% 50% 44% 56%; background: #8fd4ff; box-shadow: 0 0 16px rgba(129, 210, 255, .62); }
      .youcanwin-calendar-copy { text-align: left; }
      .youcanwin-calendar-kicker { margin: 0 0 8px; color: #f3c36e; font-size: 11px; font-weight: 900; letter-spacing: .19em; text-shadow: 0 0 14px rgba(243, 195, 110, .32); }
      .youcanwin-calendar-copy h1 { margin: 0; color: #fff; font-size: clamp(26px, 4vw, 58px); font-weight: 900; letter-spacing: -.045em; line-height: .98; }
      .youcanwin-calendar-subtitle { margin: 10px 0 8px; color: var(--calendar-muted); font-size: clamp(12px, 1.3vw, 16px); }
      .youcanwin-calendar-subtitle strong { display: inline-block; margin-left: 5px; padding: 4px 8px; color: #13314d; border-radius: 6px; background: #c8e8ff; font-variant-numeric: tabular-nums; }
      .youcanwin-calendar-rules { padding: 0; color: #d8edff; font: inherit; font-size: 12px; text-decoration: underline; text-underline-offset: 4px; border: 0; background: transparent; cursor: pointer; }
      .youcanwin-calendar-date-badge { display: grid; place-items: center; width: clamp(64px, 8vw, 96px); aspect-ratio: 1; color: #5a3513; border: 2px solid rgba(255, 245, 214, .95); border-radius: 50%; background: radial-gradient(circle at 36% 28%, #fff7db, #e7ad4f 58%, #9b4c22); box-shadow: 0 0 0 5px rgba(235, 171, 82, .15), 0 0 22px rgba(241, 178, 84, .35), inset 0 0 0 3px rgba(255, 218, 133, .35); transform: rotate(7deg); }
      .youcanwin-calendar-date-badge strong { font-size: clamp(26px, 3vw, 42px); line-height: .8; }
      .youcanwin-calendar-date-badge span { margin-top: -8px; font-size: 10px; font-weight: 900; letter-spacing: .08em; text-transform: uppercase; }

      .youcanwin-calendar-rail { position: relative; height: 34px; margin: clamp(18px, 3vw, 34px) 4px 17px; }
      .youcanwin-calendar-rail-track,
      .youcanwin-calendar-rail-progress { position: absolute; top: 13px; left: 0; height: 8px; border-radius: 999px; }
      .youcanwin-calendar-rail-track { right: 0; border: 1px solid rgba(199, 224, 247, .35); background: rgba(10, 28, 49, .58); box-shadow: inset 0 0 6px rgba(156, 215, 255, .12); }
      .youcanwin-calendar-rail-progress { width: 0; background: rgba(187, 229, 255, .8); box-shadow: 0 0 12px rgba(146, 218, 255, .5); transition: width 260ms ease; }
      .youcanwin-calendar-rail-marker { position: absolute; top: 2px; left: 4%; width: 28px; height: 28px; border: 2px solid #d8f2ff; border-radius: 50%; background: #3478a7; box-shadow: 0 0 14px rgba(152, 220, 255, .6); transform: translateX(-50%); transition: left 260ms ease; }
      .youcanwin-calendar-status { min-height: 20px; margin: 0 0 12px; color: var(--calendar-muted); font-size: 12px; text-align: center; }

      .youcanwin-calendar-grid { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); grid-template-rows: repeat(4, minmax(116px, 1fr)); gap: clamp(6px, .8vw, 12px); }
      .youcanwin-calendar-day { position: relative; display: grid; min-width: 0; min-height: 116px; padding: 10px; overflow: hidden; color: #1b4779; text-align: left; border: 1px solid rgba(238, 250, 255, .92); border-radius: 17px; background-color: rgba(150, 205, 239, .86); background-image: var(--card-image); background-position: center; background-size: cover; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .34), inset 0 -24px 40px rgba(46, 113, 165, .32), 0 8px 18px rgba(0, 0, 0, .3); cursor: pointer; isolation: isolate; transition: transform 180ms ease, filter 180ms ease, opacity 180ms ease, box-shadow 180ms ease; }
      .youcanwin-calendar-day:hover:not(:disabled), .youcanwin-calendar-day:focus-visible:not(:disabled) { z-index: 3; transform: translateY(-3px); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .7), 0 0 0 2px rgba(206, 240, 255, .55), 0 12px 26px rgba(0, 0, 0, .38); outline: none; }
      .youcanwin-calendar-day:disabled { cursor: default; }
      .youcanwin-calendar-day::before { content: ""; position: absolute; z-index: -1; inset: 0; background: linear-gradient(135deg, rgba(255, 255, 255, .48), transparent 26%, transparent 72%, rgba(212, 243, 255, .5)); opacity: .7; }
      .youcanwin-calendar-day::after { content: ""; position: absolute; z-index: -1; right: -24px; bottom: -25px; width: 92px; height: 92px; border-radius: 50%; background: rgba(255, 255, 255, .22); filter: blur(12px); }
      .youcanwin-calendar-day.day-4 { grid-column: 4 / span 2; grid-row: 1 / span 2; min-height: 100%; }
      .youcanwin-calendar-day.day-7 { grid-column: 8; grid-row: 1 / span 2; min-height: 100%; }
      .youcanwin-calendar-day.day-20 { grid-column: 2 / span 2; grid-row: 4; }
      .youcanwin-calendar-day.day-24 { grid-column: 7 / span 2; grid-row: 3 / span 2; min-height: 100%; }
      .youcanwin-day-number { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
      .youcanwin-day-art { display: none; }
      .youcanwin-day-status, .youcanwin-day-caption { position: absolute; z-index: 2; left: 10px; font-size: 9px; font-weight: 900; letter-spacing: .12em; text-transform: uppercase; }
      .youcanwin-day-status { top: 10px; }
      .youcanwin-day-caption { right: 10px; bottom: 10px; left: auto; color: rgba(28, 68, 111, .8); letter-spacing: .02em; text-transform: none; }
      .youcanwin-calendar-day.is-open { border-color: rgba(255, 247, 214, .95); background-color: rgba(164, 212, 242, .83); box-shadow: inset 0 0 0 1px rgba(255, 251, 228, .45), 0 0 0 2px rgba(255, 225, 136, .25), 0 0 24px rgba(142, 214, 255, .3); }
      .youcanwin-calendar-day.is-open .youcanwin-day-status { color: #87500d; }
      .youcanwin-calendar-day.is-locked { filter: saturate(.82); }
      .youcanwin-calendar-day.is-past { color: #c4d2e0; border-color: rgba(173, 198, 219, .3); background-color: rgba(56, 75, 95, .75); background-image: var(--card-image), linear-gradient(180deg, rgba(22, 34, 48, .52), rgba(22, 34, 48, .72)); background-blend-mode: saturation, multiply; box-shadow: inset 0 0 35px rgba(4, 16, 31, .5); filter: grayscale(.72); opacity: .74; }
      .youcanwin-calendar-day.is-past .youcanwin-day-number { color: #c3ced9; }
      .youcanwin-calendar-day.is-past .youcanwin-day-status, .youcanwin-calendar-day.is-past .youcanwin-day-caption { display: none; }
      .youcanwin-calendar-day.is-past .youcanwin-day-art { opacity: .18; }
      .youcanwin-calendar-day.is-past::before { z-index: 3; inset: 0 0 auto; height: 30px; background: rgba(31, 45, 60, .76); opacity: 1; }
      .youcanwin-calendar-day.is-used { opacity: .62; filter: saturate(.48); }
      .youcanwin-calendar-day.is-used .youcanwin-day-status { color: #77551f; }
      .youcanwin-calendar-day.is-spinning { animation: youcanwin-card-pulse 800ms ease-in-out infinite alternate; }
      @keyframes youcanwin-card-pulse { to { transform: scale(.985); filter: brightness(1.2); } }

      .youcanwin-calendar-legend { display: flex; flex-wrap: wrap; justify-content: center; gap: 18px; margin-top: 18px; color: rgba(222, 239, 255, .68); font-size: 11px; }
      .youcanwin-calendar-legend span { display: inline-flex; align-items: center; gap: 6px; }
      .youcanwin-legend-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #9edbff; box-shadow: 0 0 7px rgba(155, 218, 255, .65); }
      .youcanwin-legend-dot.is-locked { background: #52728f; box-shadow: none; }
      .youcanwin-legend-dot.is-past { background: #9aa8b4; box-shadow: none; }

      @media (max-width: 760px) {
        .youcanwin-calendar-header { grid-template-columns: 1fr auto; align-items: start; gap: 12px; }
        .youcanwin-calendar-brand { grid-column: 1 / -1; }
        .youcanwin-calendar-copy h1 { font-size: clamp(28px, 9vw, 44px); }
        .youcanwin-calendar-date-badge { grid-column: 2; grid-row: 2; }
        .youcanwin-calendar-copy { grid-column: 1; grid-row: 2; }
        .youcanwin-calendar-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); grid-template-rows: none; grid-auto-rows: minmax(108px, 1fr); gap: 7px; }
        .youcanwin-calendar-day, .youcanwin-calendar-day.day-4, .youcanwin-calendar-day.day-7, .youcanwin-calendar-day.day-20, .youcanwin-calendar-day.day-24 { grid-column: auto; grid-row: auto; min-height: 108px; }
        .youcanwin-calendar-day.day-4 { grid-column: span 2; grid-row: span 2; }
        .youcanwin-calendar-day.day-7 { grid-row: span 2; }
        .youcanwin-calendar-day.day-20, .youcanwin-calendar-day.day-24 { grid-column: span 2; }
        .youcanwin-day-number { font-size: clamp(24px, 8vw, 36px); }
      }
      @media (prefers-reduced-motion: reduce) {
        .youcanwin-calendar-day { transition: none; }
        .youcanwin-calendar-day.is-spinning { animation: none; }
      }
    `;
    document.head.appendChild(style);
  }
})();
