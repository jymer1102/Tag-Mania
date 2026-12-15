/* ==========================================================================
  Tag Mania - accent theme

  The color a player picks becomes the accent color of the whole site
  (borders, glows, links, buttons, the toast background...).

  A raw color is not always readable: a navy accent disappears on the dark
  cards, and white text on a pale accent is unreadable. So the picked color
  is never used as-is for UI. Instead:

    --accent      the picked color, nudged lighter (or darker on the light
                  404 theme) only as far as needed for >= 4.5:1 contrast
                  (WCAG AA, with a little margin) against every surface it is drawn on, including
                  the tinted hover backgrounds
    --on-accent   black or white, whichever reads better on a SOLID accent
                  fill (always >= 4.5:1)
    --accent-rgb  same color as "r, g, b" for the rgba() glows and tints

  The player's avatar in the maze keeps the exact color they picked.

  Load this in <head> (after consent.js) so the saved color is applied
  before the first paint. A saved color exists only if the visitor accepted
  cookies/storage; otherwise the theme resets to the default on each visit.

  Public API (window.TagManiaTheme):
    apply(hex)          -> applies the theme, returns the UI-safe accent
    contrast(hexA,hexB) -> WCAG contrast ratio
    current()           -> { chosen, accent, onAccent }
  ========================================================================== */
(function () {
    'use strict';

    var MIN_CONTRAST = 4.6;     // WCAG AA is 4.5; the extra margin absorbs 8-bit rounding when browsers blend the tints
    var TINT = 0.2;             // strongest accent tint drawn behind text (hover states)
    var DARK_SURFACES = ['#0a0a0c', '#131318', '#17171d', '#181822'];
    var LIGHT_SURFACES = ['#f4f5f8', '#ffffff', '#edeff3'];
    var DEFAULT_COLOR = '#4faafe';

    function parse(hex) {
        return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    }
    function toHex(rgb) {
        return '#' + rgb.map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join('');
    }
    function channel(c) {
        c /= 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }
    function luminance(rgb) {
        return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
    }
    function ratio(a, b) {
        var la = luminance(a), lb = luminance(b);
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    }
    function mix(a, b, t) {
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }

    function rgbToHsl(rgb) {
        var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
        var max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, h = 0, s = 0;
        if (max !== min) {
            var d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
            else if (max === g) h = (b - r) / d + 2;
            else h = (r - g) / d + 4;
            h /= 6;
        }
        return [h, s, l];
    }
    function hslToRgb(h, s, l) {
        function f(p, q, t) {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            if (t < 1 / 6) return p + (q - p) * 6 * t;
            if (t < 1 / 2) return q;
            if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
            return p;
        }
        if (s === 0) { var v = l * 255; return [v, v, v]; }
        var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
        return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
    }

    function isLightTheme() {
        return document.documentElement.getAttribute('data-theme') === 'light';
    }

    // Text in this color must stay readable on every surface and on its own hover tint.
    function readableOn(rgb, surfaces) {
        for (var i = 0; i < surfaces.length; i++) {
            var surface = parse(surfaces[i]);
            if (ratio(rgb, surface) < MIN_CONTRAST) return false;
            if (ratio(rgb, mix(surface, rgb, TINT)) < MIN_CONTRAST) return false;
        }
        return true;
    }

    // Nudge lightness (up on dark surfaces, down on light ones) just until the color is readable.
    function readableAccent(hex, light) {
        var surfaces = light ? LIGHT_SURFACES : DARK_SURFACES;
        var rgb = parse(hex);
        if (readableOn(rgb, surfaces)) return hex;

        var hsl = rgbToHsl(rgb);
        var step = light ? -0.01 : 0.01;
        for (var l = hsl[2] + step; l >= 0 && l <= 1; l += step) {
            var candidate = hslToRgb(hsl[0], hsl[1], l).map(Math.round);
            if (readableOn(candidate, surfaces)) return toHex(candidate);
        }
        return light ? '#000000' : '#ffffff';
    }

    // Black or white text for a SOLID accent fill; whichever is more readable.
    function textOn(hex) {
        var rgb = parse(hex);
        return ratio(rgb, [255, 255, 255]) >= ratio(rgb, [0, 0, 0]) ? '#ffffff' : '#000000';
    }

    var state = { chosen: DEFAULT_COLOR, accent: DEFAULT_COLOR, onAccent: '#000000' };

    function apply(hex) {
        if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return state.accent;
        hex = hex.toLowerCase();

        var accent = readableAccent(hex, isLightTheme());
        var onAccent = textOn(accent);
        var style = document.documentElement.style;
        style.setProperty('--accent', accent);
        style.setProperty('--accent-rgb', parse(accent).join(', '));
        style.setProperty('--on-accent', onAccent);

        state = { chosen: hex, accent: accent, onAccent: onAccent };
        try { window.dispatchEvent(new CustomEvent('tagmania:theme', { detail: state })); } catch (e) {}
        return accent;
    }

    window.TagManiaTheme = {
        apply: apply,
        contrast: function (a, b) { return ratio(parse(a), parse(b)); },
        current: function () { return state; }
    };

    // 1) Saved color (only exists if the visitor accepted storage) - applied before first paint.
    var savedColor = null;
    try {
        var prefs = window.TagManiaConsent && window.TagManiaConsent.loadPrefs();
        if (prefs && prefs.color) savedColor = prefs.color;
    } catch (e) {}
    if (savedColor) apply(savedColor);

    // 2) The color picker on the start screen drives the theme live.
    function bindPicker() {
        var picker = document.getElementById('color-picker');
        if (!picker) return;
        if (!savedColor) apply(picker.value);

        picker.addEventListener('input', function () { apply(picker.value); });
        picker.addEventListener('change', function () {
            apply(picker.value);
            if (window.TagManiaConsent) window.TagManiaConsent.savePrefs({ color: picker.value });
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindPicker);
    else bindPicker();
})();
