/* ==========================================================================
  Tag Mania - cookie & storage consent

  Tag Mania itself sets no cookies. It uses the browser's local storage for:
    tagmania_cookie_consent  (necessary)  remembers the choice made in the banner
    tagmania_prefs           (optional)   remembers username + avatar color (the color also themes the site)

  The optional item is only ever written after the visitor presses "Accept".
  Pressing "Decline" deletes it. Anything marked "necessary" is just the
  record of the choice itself.

  Public API (window.TagManiaConsent):
    get()            -> 'accepted' | 'declined' | null (null = not decided yet)
    open()           -> (re)open the banner so the choice can be changed
    loadPrefs()      -> saved { name, color } or null (null unless accepted)
    savePrefs(obj)   -> saves only if accepted
  A "tagmania:consent" event fires on window whenever the choice changes.
  ========================================================================== */
(function () {
    'use strict';

    var CONSENT_KEY = 'tagmania_cookie_consent';
    var PREFS_KEY = 'tagmania_prefs';

    function readConsent() {
        try {
            var raw = localStorage.getItem(CONSENT_KEY);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            return parsed && (parsed.choice === 'accepted' || parsed.choice === 'declined') ? parsed.choice : null;
        } catch (e) {
            return null;
        }
    }

    function writeConsent(choice) {
        try {
            localStorage.setItem(CONSENT_KEY, JSON.stringify({
                choice: choice,
                savedAt: new Date().toISOString(),
                version: 1
            }));
        } catch (e) { /* storage unavailable (private mode, blocked) - the banner just reappears next visit */ }
    }

    function removePrefs() {
        try { localStorage.removeItem(PREFS_KEY); } catch (e) {}
    }

    var banner = null;

    function buildBanner() {
        if (banner) return banner;

        banner = document.createElement('div');
        banner.className = 'cookie-banner';
        banner.setAttribute('role', 'dialog');
        banner.setAttribute('aria-labelledby', 'cookie-banner-title');
        banner.setAttribute('aria-describedby', 'cookie-banner-text');
        banner.hidden = true;
        banner.innerHTML =
            '<h2 id="cookie-banner-title">Cookies &amp; storage</h2>' +
            '<p id="cookie-banner-text">Tag Mania sets no tracking or advertising cookies. If you accept, ' +
            'we save your username and avatar color in this browser, so you don\u2019t have to retype them and the site keeps your color theme. ' +
            'If you decline, nothing but this choice is stored. ' +
            '<a href="/cookies/">Cookie Policy</a> \u00b7 <a href="/privacy/">Privacy Policy</a></p>' +
            '<div class="cookie-banner__actions">' +
            '<button type="button" class="tm-btn tm-btn--ghost" data-consent="declined">Decline</button>' +
            '<button type="button" class="tm-btn" data-consent="accepted">Accept</button>' +
            '</div>';

        banner.addEventListener('click', function (e) {
            var btn = e.target.closest('[data-consent]');
            if (!btn) return;
            choose(btn.getAttribute('data-consent'));
        });
        banner.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && readConsent()) hide();
        });

        document.body.appendChild(banner);
        return banner;
    }

    function show() {
        var el = buildBanner();
        el.hidden = false;
    }

    function hide() {
        if (banner) banner.hidden = true;
    }

    function choose(choice) {
        writeConsent(choice);
        if (choice === 'declined') removePrefs();
        hide();
        try {
            window.dispatchEvent(new CustomEvent('tagmania:consent', { detail: { choice: choice } }));
        } catch (e) {}
    }

    function loadPrefs() {
        if (readConsent() !== 'accepted') return null;
        try {
            var data = JSON.parse(localStorage.getItem(PREFS_KEY));
            if (!data || typeof data !== 'object') return null;
            return {
                name: typeof data.name === 'string' ? data.name.slice(0, 30) : '',
                color: typeof data.color === 'string' && /^#[0-9a-f]{6}$/i.test(data.color) ? data.color : ''
            };
        } catch (e) {
            return null;
        }
    }

    // Merges into whatever is already saved, so saving just the color keeps the name (and vice versa).
    function savePrefs(prefs) {
        if (readConsent() !== 'accepted' || !prefs) return;
        try {
            var existing = {};
            try { existing = JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch (e) {}
            if (typeof prefs.name === 'string') existing.name = prefs.name;
            if (typeof prefs.color === 'string') existing.color = prefs.color;
            localStorage.setItem(PREFS_KEY, JSON.stringify({ name: existing.name || '', color: existing.color || '' }));
        } catch (e) {}
    }

    window.TagManiaConsent = {
        get: readConsent,
        open: show,
        loadPrefs: loadPrefs,
        savePrefs: savePrefs
    };

    function init() {
        // Any element marked data-cookie-settings reopens the banner.
        document.addEventListener('click', function (e) {
            var trigger = e.target.closest('[data-cookie-settings]');
            if (!trigger) return;
            e.preventDefault();
            show();
        });
        if (!readConsent()) show();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
