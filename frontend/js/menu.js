/* ==========================================================================
  Tag Mania - menus
    - Home button -> "Return to home?" confirmation
    - Private Game dialog: create (6-digit code + copy) or join with a code
    - Copy button next to the code shown at the top of a private game
    - Restores the saved username/color (only if cookies were accepted)
  Depends on game.js (window.TagManiaGame) and consent.js (window.TagManiaConsent).
  ========================================================================== */
(function () {
    'use strict';

    var game = window.TagManiaGame;
    if (!game) return;

    var socket = window.socket;
    var $ = function (id) { return document.getElementById(id); };

    // ------------------------------------------------------------------
    // Modal plumbing: focus handling, Esc to close, focus trap
    // ------------------------------------------------------------------
    var activeModal = null;
    var lastFocus = null;
    var onModalClose = null;

    function focusables(modal) {
        return Array.prototype.filter.call(
            modal.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href]'),
            function (el) { return el.offsetParent !== null; }
        );
    }

    function openModal(modal, focusEl, closeHandler) {
        lastFocus = document.activeElement;
        activeModal = modal;
        onModalClose = closeHandler || null;
        modal.hidden = false;
        game.setUiBlocking(true);
        var target = focusEl || focusables(modal)[0];
        if (target) target.focus();
    }

    function closeModal(modal) {
        if (!modal || modal.hidden) return;
        modal.hidden = true;
        if (activeModal === modal) {
            activeModal = null;
            onModalClose = null;
        }
        game.setUiBlocking(false);
        if (lastFocus && document.contains(lastFocus) && lastFocus.offsetParent !== null) {
            try { lastFocus.focus(); } catch (e) {}
        }
        lastFocus = null;
    }

    // Esc = dismiss (same as "No" / closing the private dialog); Tab stays inside the dialog.
    document.addEventListener('keydown', function (e) {
        if (!activeModal) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            dismissActiveModal();
            return;
        }
        if (e.key === 'Tab') {
            var items = focusables(activeModal);
            if (!items.length) return;
            var first = items[0];
            var last = items[items.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
            else if (items.indexOf(document.activeElement) === -1) { e.preventDefault(); first.focus(); }
        }
    });

    function dismissActiveModal() {
        if (!activeModal) return;
        var modal = activeModal;
        var handler = onModalClose;
        if (handler) handler(); else closeModal(modal);
    }

    // Clicking the dimmed backdrop dismisses too.
    [$('home-modal'), $('private-modal')].forEach(function (modal) {
        if (!modal) return;
        modal.addEventListener('mousedown', function (e) {
            if (e.target === modal) dismissActiveModal();
        });
    });

    // ------------------------------------------------------------------
    // Clipboard (with a fallback for browsers/contexts without the async API)
    // ------------------------------------------------------------------
    function copyText(text) {
        var previouslyFocused = document.activeElement;

        function fallback() {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;user-select:text;-webkit-user-select:text;';
            document.body.appendChild(ta);
            ta.select();
            ta.setSelectionRange(0, text.length);
            var ok = false;
            try { ok = document.execCommand('copy'); } catch (e) {}
            ta.remove();
            if (previouslyFocused && previouslyFocused.focus) { try { previouslyFocused.focus(); } catch (e) {} }
            return ok;
        }

        if (navigator.clipboard && window.isSecureContext) {
            return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallback(); });
        }
        return Promise.resolve(fallback());
    }

    // Swaps the copy icon for a check mark for a couple of seconds.
    var copyTimers = new WeakMap();
    function flashCopied(button, ok, statusEl) {
        var icon = button.querySelector('i');
        clearTimeout(copyTimers.get(button));
        if (ok) {
            button.classList.add('is-copied');
            button.setAttribute('aria-label', 'Code copied');
            if (icon) icon.className = 'fa-solid fa-circle-check';
        }
        if (statusEl) {
            statusEl.classList.toggle('is-error', !ok);
            statusEl.textContent = ok ? 'Code copied to clipboard!' : 'Couldn\u2019t copy. Select the code and copy it manually.';
        }
        copyTimers.set(button, setTimeout(function () {
            button.classList.remove('is-copied');
            button.setAttribute('aria-label', 'Copy code');
            if (icon) icon.className = 'fa-solid fa-copy';
            if (statusEl) { statusEl.textContent = ''; statusEl.classList.remove('is-error'); }
        }, 2200));
    }

    // ------------------------------------------------------------------
    // Home button -> "Return to home?"
    // ------------------------------------------------------------------
    var homeModal = $('home-modal');
    var homeBtn = $('home-btn');
    var homeYes = $('home-yes');
    var homeNo = $('home-no');

    function closeHomeModal() { closeModal(homeModal); }

    if (homeBtn && homeModal) {
        homeBtn.addEventListener('click', function () {
            openModal(homeModal, homeNo, closeHomeModal);
        });
        homeNo.addEventListener('click', closeHomeModal);
        homeYes.addEventListener('click', function () {
            closeHomeModal();
            game.leaveToHome();
        });
    }

    // ------------------------------------------------------------------
    // Private game dialog
    // ------------------------------------------------------------------
    var privateModal = $('private-modal');
    var privateBtn = $('private-btn');
    var views = privateModal ? privateModal.querySelectorAll('.pm-view') : [];
    var errorEl = $('pm-error');
    var codeEl = $('pm-code');
    var copyBtn = $('pm-copy');
    var copyStatus = $('pm-copy-status');
    var codeInput = $('pm-code-input');
    var createBtn = $('pm-create');
    var enterBtn = $('pm-enter');
    var joinSubmit = $('pm-join-submit');

    var createdCode = null;   // a code we generated that nobody has joined yet
    var busy = false;

    function showView(name) {
        Array.prototype.forEach.call(views, function (v) { v.hidden = v.getAttribute('data-view') !== name; });
        setError('');
    }

    function setError(message) {
        if (!errorEl) return;
        errorEl.textContent = message || '';
        errorEl.classList.toggle('is-visible', !!message);
    }

    function setBusy(value) {
        busy = value;
        [createBtn, enterBtn, joinSubmit].forEach(function (b) { if (b) b.disabled = value; });
    }

    // Throw away a generated code that was never used.
    function releaseCreatedCode() {
        if (createdCode && socket && socket.connected) socket.emit('cancelPrivateRoom');
        createdCode = null;
    }

    function closePrivateModal() {
        releaseCreatedCode();
        setBusy(false);
        closeModal(privateModal);
    }

    function openPrivateModal() {
        createdCode = null;
        setBusy(false);
        showView('choose');
        if (codeInput) codeInput.value = '';
        openModal(privateModal, createBtn, closePrivateModal);
    }

    function backToChoose() {
        releaseCreatedCode();
        setBusy(false);
        showView('choose');
        if (createBtn) createBtn.focus();
    }

    function createPrivateGame() {
        if (busy) return;
        if (!socket || !socket.connected) { setError(game.describeJoinError({ reason: 'not_connected' })); return; }
        setError('');
        setBusy(true);
        socket.timeout(5000).emit('createPrivateRoom', {}, function (err, res) {
            setBusy(false);
            if (err || !res || !res.ok) {
                setError(game.describeJoinError(err || !res ? { reason: 'no_response' } : res));
                return;
            }
            createdCode = res.code;
            codeEl.textContent = res.code;
            flashCopied(copyBtn, false, null);
            copyStatus.textContent = '';
            showView('created');
            enterBtn.focus();
        });
    }

    function joinPrivate(code) {
        if (busy) return;
        setError('');
        setBusy(true);
        game.attemptJoin({ mode: 'private', code: code }).then(function (res) {
            setBusy(false);
            if (res.ok) {
                createdCode = null;       // the room now has a player; the server keeps it
                closeModal(privateModal);
                return;
            }
            if (res.reason === 'room_not_found' && code === createdCode) {
                setError('This code expired. Go back and create a new one.');
            } else {
                setError(game.describeJoinError(res, 'join'));
            }
        });
    }

    if (privateModal && privateBtn) {
        privateBtn.addEventListener('click', function () {
            if (privateBtn.disabled) return;
            openPrivateModal();
        });
        $('private-close').addEventListener('click', closePrivateModal);

        createBtn.addEventListener('click', createPrivateGame);
        $('pm-join-choice').addEventListener('click', function () {
            showView('join');
            codeInput.value = '';
            codeInput.focus();
        });

        copyBtn.addEventListener('click', function () {
            if (!createdCode) return;
            copyText(createdCode).then(function (ok) { flashCopied(copyBtn, ok, copyStatus); });
        });
        enterBtn.addEventListener('click', function () { if (createdCode) joinPrivate(createdCode); });

        $('pm-back-created').addEventListener('click', backToChoose);
        $('pm-back-join').addEventListener('click', backToChoose);

        codeInput.addEventListener('input', function () {
            codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 6);
            setError('');
        });
        codeInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); submitJoinForm(); }
        });
        joinSubmit.addEventListener('click', submitJoinForm);
    }

    function submitJoinForm() {
        var code = codeInput.value.trim();
        if (!/^\d{6}$/.test(code)) { setError('Enter the 6-digit code.'); codeInput.focus(); return; }
        joinPrivate(code);
    }

    // ------------------------------------------------------------------
    // Code badge at the top of a private game (copy button)
    // ------------------------------------------------------------------
    var hudCopy = $('room-code-copy');
    if (hudCopy) {
        hudCopy.addEventListener('click', function () {
            var room = game.getRoom();
            if (!room || !room.code) return;
            copyText(room.code).then(function (ok) { flashCopied(hudCopy, ok, null); });
        });
    }

    // Leaving the game for any reason (Yes on the home dialog, a failed rejoin...) clears any open dialog.
    window.addEventListener('tagmania:home', function () {
        if (homeModal && !homeModal.hidden) closeModal(homeModal);
    });

    // ------------------------------------------------------------------
    // Remember username + color (only if cookies/storage were accepted)
    // ------------------------------------------------------------------
    function applySavedPrefs() {
        var prefs = window.TagManiaConsent && window.TagManiaConsent.loadPrefs();
        if (!prefs) return;
        var nameInput = $('username-input');
        var picker = $('color-picker');
        if (prefs.name && nameInput && !nameInput.value) {
            nameInput.value = prefs.name;
            nameInput.dispatchEvent(new Event('input'));   // refresh the custom glow-input display
        }
        if (prefs.color && picker) {
            picker.value = prefs.color;
            picker.dispatchEvent(new Event('input'));      // keeps the site accent in step
        }
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applySavedPrefs);
    else applySavedPrefs();
})();
