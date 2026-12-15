const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// --- CONNECT TO MULTIPLAYER SERVER ---
window.socket = io("https://tag-mania.onrender.com");
const socket = window.socket;

let myId = null;
let myUsername = "Player";
let myChosenColor = "#4faafe";
let isPlaying = false;
let tagCooldown = 0; 
let players = {}; 

const MAX_PLAYERS = 5;          // per game (enforced by the server, shown in the UI)
const MAP_UNITS = 15 * 40;      // the server's coordinate space
let currentRoom = null;         // { code, isPrivate, count, max } for the game we're in
let joinSession = { mode: 'public', code: null }; // how we got in (used to rejoin after a reconnect)
let uiBlocking = false;         // true while a modal is open: movement input is ignored

// Force-load Font Awesome WebFonts into memory before canvas draws
if (document.fonts) {
    Promise.all([
        document.fonts.load('900 11px "Font Awesome 6 Free"'),
        document.fonts.load('900 11px "Font Awesome 5 Free"'),
        document.fonts.load('900 11px FontAwesome')
    ]);
}

const mazeGrid = [
    [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
    [1,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
    [1,0,1,1,1,0,1,1,1,0,1,1,1,0,1],
    [1,0,0,0,1,0,0,0,0,0,1,0,0,0,1],
    [1,0,0,0,1,0,1,0,1,0,1,0,0,0,1],
    [1,0,0,0,0,0,1,0,1,0,0,0,0,0,1],
    [1,1,1,0,1,1,1,0,1,1,1,0,1,1,1],
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [1,1,1,0,1,1,1,0,1,1,1,0,1,1,1],
    [1,0,0,0,0,0,1,0,1,0,0,0,0,0,1],
    [1,1,1,0,1,0,1,0,1,0,1,0,1,1,1],
    [1,0,0,0,1,0,0,0,0,0,1,0,0,0,1],
    [1,0,1,1,1,0,1,1,1,0,1,1,1,0,1],
    [1,0,0,0,1,0,0,0,0,0,1,0,0,0,1],
    [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]
];

let wallSegments = [];
let tileSize = 40; 
let wallThickness = 16; 
let dynamicRadius = 14; 
const FIXED_RADIUS = 14; 

const FA_CANVAS_FONT = '900 11px "Font Awesome 6 Free", "Font Awesome 5 Free", "FontAwesome", sans-serif';

function resizeCanvas() {
    let size = Math.min(window.innerWidth, window.innerHeight * 0.60);
    canvas.width = size;
    canvas.height = size;
    
    canvas.style.width = size + "px";
    canvas.style.height = size + "px";
    canvas.style.maxHeight = size + "px";
    canvas.style.maxWidth = size + "px";
    canvas.style.display = "block";
    canvas.style.margin = "10px auto 0 auto";

    tileSize = size / mazeGrid[0].length;
    wallThickness = 16 * (size / 600);
    dynamicRadius = FIXED_RADIUS * (size / 600);

    wallSegments = [];
    for (let r = 0; r < mazeGrid.length; r++) {
        for (let c = 0; c < mazeGrid[r].length; c++) {
            if (mazeGrid[r][c] === 1) {
                let startX = c * tileSize + tileSize / 2;
                let startY = r * tileSize + tileSize / 2;

                if (c + 1 < mazeGrid[r].length && mazeGrid[r][c + 1] === 1) {
                    wallSegments.push({ x1: startX, y1: startY, x2: (c + 1) * tileSize + tileSize / 2, y2: startY });
                }
                if (r + 1 < mazeGrid.length && mazeGrid[r + 1][c] === 1) {
                    wallSegments.push({ x1: startX, y1: startY, x2: startX, y2: (r + 1) * tileSize + tileSize / 2 });
                }
            }
        }
    }
}
// The joystick sits under the map, never on it: it is placed from the map's real bottom edge
// (not a % of the screen), centered in the free space with at least a small gap.
function positionJoystick() {
    const zone = document.getElementById('joystick-zone');
    const container = document.getElementById('game-container');
    if (!zone || !container || getComputedStyle(container).display === 'none') return;

    const containerRect = container.getBoundingClientRect();
    const mapRect = canvas.getBoundingClientRect();
    const zoneSize = zone.getBoundingClientRect().height || 104;
    const free = containerRect.bottom - mapRect.bottom;              // room below the map
    const gap = Math.max(14, Math.min(40, (free - zoneSize) / 2));   // 14px minimum
    const lowestTop = containerRect.height - zoneSize - 8;           // keep 8px above the screen edge
    const top = Math.min(mapRect.bottom - containerRect.top + gap, lowestTop);

    zone.style.bottom = 'auto';
    zone.style.top = Math.round(top) + 'px';
}

window.addEventListener('resize', () => { resizeCanvas(); positionJoystick(); });
window.addEventListener('orientationchange', () => setTimeout(positionJoystick, 250));
resizeCanvas();

window.addEventListener('beforeunload', () => {
    socket.disconnect();
});

const joystickZone = document.getElementById('joystick-zone');
const joystickStick = document.getElementById('joystick-stick');

if (joystickZone) {
    joystickZone.style.position = "absolute";
    joystickZone.style.left = "50%";   // vertical position: see positionJoystick()
    joystickZone.style.transform = "translateX(-50%)";
}

let joystickActive = false;
let joystickStartX = 0;
let joystickStartY = 0;
let moveX = 0; 
let moveY = 0; 

const keysPressed = {
    w: false, a: false, s: false, d: false,
    ArrowUp: false, ArrowLeft: false, ArrowDown: false, ArrowRight: false
};

window.addEventListener('keydown', (e) => {
    if (e.key in keysPressed) keysPressed[e.key] = true;
});

window.addEventListener('keyup', (e) => {
    if (e.key in keysPressed) keysPressed[e.key] = false;
});

if (joystickZone) {
    joystickZone.addEventListener('touchstart', (e) => {
        joystickActive = true;
        document.body.classList.add('joystick-dragging');
        const rect = joystickZone.getBoundingClientRect();
        joystickStartX = rect.left + rect.width / 2;
        joystickStartY = rect.top + rect.height / 2;
    });

    joystickZone.addEventListener('mousedown', (e) => {
        e.preventDefault(); // avoid text/image selection while dragging
        joystickActive = true;
        document.body.classList.add('joystick-dragging');
        const rect = joystickZone.getBoundingClientRect();
        joystickStartX = rect.left + rect.width / 2;
        joystickStartY = rect.top + rect.height / 2;
        handleJoystickMove(e.clientX, e.clientY);
    });
}

window.addEventListener('touchmove', (e) => {
    if (!joystickActive) return;
    const touch = e.touches[0];
    handleJoystickMove(touch.clientX, touch.clientY);
});

window.addEventListener('mousemove', (e) => {
    if (!joystickActive) return;
    handleJoystickMove(e.clientX, e.clientY);
});

window.addEventListener('touchend', resetJoystick);
window.addEventListener('mouseup', () => {
    if (joystickActive) resetJoystick();
});

function handleJoystickMove(clientX, clientY) {
    let deltaX = clientX - joystickStartX;
    let deltaY = clientY - joystickStartY;
    let distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
    let maxRadius = 40; 

    if (distance > maxRadius) {
        deltaX = (deltaX / distance) * maxRadius;
        deltaY = (deltaY / distance) * maxRadius;
    }

    if (joystickStick) {
        joystickStick.style.transform = `translate(${deltaX}px, ${deltaY}px)`;
    }
    moveX = deltaX / maxRadius;
    moveY = deltaY / maxRadius;
}

function resetJoystick() {
    joystickActive = false;
    document.body.classList.remove('joystick-dragging');
    if (joystickStick) joystickStick.style.transform = 'translate(0px, 0px)';
    moveX = 0;
    moveY = 0;
}

function checkLineCollision(px, py, radius, seg) {
    let l2 = (seg.x1 - seg.x2) ** 2 + (seg.y1 - seg.y2) ** 2;
    if (l2 === 0) return Math.sqrt((px - seg.x1) ** 2 + (py - seg.y1) ** 2) < (radius + (wallThickness / 2));
    
    let t = ((px - seg.x1) * (seg.x2 - seg.x1) + (py - seg.y1) * (seg.y2 - seg.y1)) / l2;
    t = Math.max(0, Math.min(1, t)); 
    
    let closestX = seg.x1 + t * (seg.x2 - seg.x1);
    let closestY = seg.y1 + t * (seg.y2 - seg.y1);
    let dist = Math.sqrt((px - closestX) ** 2 + (py - closestY) ** 2);
    
    return dist < (radius + (wallThickness / 2)); 
}

function checkWallCollision(radius, nextX, nextY) {
    if (nextY > tileSize * 6.6 && nextY < tileSize * 7.4) {
        if (nextX < tileSize * 0.5 || nextX > (mazeGrid[0].length * tileSize) - (tileSize * 0.5)) {
            return false;
        }
    }
    for (let seg of wallSegments) {
        if (checkLineCollision(nextX, nextY, radius, seg)) {
            return true;
        }
    }
    return false;
}

socket.on('connect', () => {
    const previousId = myId;
    myId = socket.id;
    const statusBox = document.getElementById('status-box');
    if (statusBox) statusBox.innerText = "Connected! Click Join.";

    if (isPlaying) {
        if (previousId && players[previousId]) {
            players[myId] = players[previousId];
            players[myId].id = myId;
            if (previousId !== myId) delete players[previousId];
        }
        socket.timeout(5000).emit('playerJoin', {
            name: myUsername,
            color: myChosenColor,
            radius: FIXED_RADIUS,
            mode: joinSession.mode,
            code: joinSession.code
        }, (err, res) => {
            // Only bounce back to the start screen on an explicit rejection.
            if (res && res.ok) {
                currentRoom = res.room || currentRoom;
                updateRoomHud();
            } else if (res && !res.ok) {
                if (res.reason === 'color_taken' && res.suggestedColor) {
                    const picker = document.getElementById('color-picker');
                    if (picker) {
                        picker.value = res.suggestedColor;
                        picker.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                }
                showLoginScreen(describeJoinError(res, 'rejoin'));
            }
        });
    }
});

socket.on('syncPlayers', (serverPlayers) => {
    for (let id in serverPlayers) {
        let ratioX = serverPlayers[id].x / (15 * 40);
        let ratioY = serverPlayers[id].y / (15 * 40);
        let targetX = ratioX * canvas.width;
        let targetY = ratioY * canvas.height;

        let isBotPlayer = serverPlayers[id].isBot || id === "SERVER_BOT_999" || (serverPlayers[id].name && serverPlayers[id].name.toLowerCase().includes("bot"));

        if (id === myId && players[myId]) {
            players[myId].isIt = serverPlayers[id].isIt;
            if (players[myId].isIt && tagCooldown > 0) {
                players[myId].x = targetX;
                players[myId].y = targetY;
            }
        } else {
            if (!players[id]) {
                players[id] = {
                    id: serverPlayers[id].id,
                    name: serverPlayers[id].name,
                    isBot: isBotPlayer,
                    color: serverPlayers[id].color,
                    radius: dynamicRadius, 
                    isIt: serverPlayers[id].isIt,
                    x: targetX,
                    y: targetY
                };
            }
            players[id].isIt = serverPlayers[id].isIt;
            players[id].isBot = isBotPlayer;

            if (Math.abs(targetX - players[id].x) > canvas.width * 0.5) {
                players[id].x = targetX;
            }
            if (Math.abs(targetY - players[id].y) > canvas.height * 0.5) {
                players[id].y = targetY;
            }

            players[id].targetX = targetX;
            players[id].targetY = targetY;
        }
    }
    for (let id in players) {
        if (!serverPlayers[id]) delete players[id];
    }
});

socket.on('syncCooldown', (cooldownTime) => {
    tagCooldown = cooldownTime;
});

socket.on('roomInfo', (info) => {
    if (!isPlaying) return;
    currentRoom = info;
    updateRoomHud();
});

let toastTimer = null;
socket.on('systemMessage', (msg) => {
    const notifyBox = document.getElementById('notification-box');
    if (notifyBox) {
        notifyBox.innerHTML = msg;
        notifyBox.style.opacity = "1";
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { notifyBox.style.opacity = "0"; }, 3500);
    }
});

function setLoginError(message) {
    const el = document.getElementById('login-error');
    if (!el) return;
    el.textContent = message || '';
    el.style.display = message ? 'block' : 'none';
}

function showGameScreen() {
    const loginScreen = document.getElementById('login-screen');
    const gameContainer = document.getElementById('game-container');
    if (loginScreen) loginScreen.style.setProperty('display', 'none', 'important');
    if (gameContainer) gameContainer.style.setProperty('display', 'flex', 'important');
    document.body.classList.add('is-playing');
    positionJoystick();
}

function showLoginScreen(message) {
    isPlaying = false;
    players = {};
    tagCooldown = 0;
    currentRoom = null;
    joinSession = { mode: 'public', code: null };
    uiBlocking = false;
    resetJoystick();
    clearKeys();
    updateRoomHud();
    const loginScreen = document.getElementById('login-screen');
    const gameContainer = document.getElementById('game-container');
    if (gameContainer) gameContainer.style.removeProperty('display');
    if (loginScreen) loginScreen.style.removeProperty('display');
    document.body.classList.remove('is-playing');
    window.dispatchEvent(new CustomEvent('tagmania:home'));
    setLoginError(message);
}

// Shows the private game code (and player count) at the top of the screen.
function updateRoomHud() {
    const box = document.getElementById('room-code-box');
    if (!box) return;
    const isPrivate = !!(isPlaying && currentRoom && currentRoom.isPrivate && currentRoom.code);
    box.hidden = !isPrivate;
    if (!isPrivate) return;
    const codeEl = document.getElementById('room-code-text');
    const countEl = document.getElementById('room-count');
    if (codeEl) codeEl.textContent = currentRoom.code;
    if (countEl) countEl.textContent = `${currentRoom.count}/${currentRoom.max || MAX_PLAYERS}`;
}

function clearKeys() {
    for (const k in keysPressed) keysPressed[k] = false;
}

// Leaves the current game (server keeps the connection open) and returns to the start screen.
function leaveToHome() {
    if (socket.connected) socket.emit('leaveRoom');
    showLoginScreen();
}

function describeJoinError(res, context) {
    switch (res && res.reason) {
        case 'color_taken':
            return context === 'rejoin'
                ? 'That color is already taken. Pick another one to rejoin.'
                : 'That color is already taken in this game. We picked a free one for you.';
        case 'room_not_found':
            return context === 'rejoin'
                ? 'Your private game has ended. Start or join a new one.'
                : "We couldn't find a private game with that code.";
        case 'room_full':
            return `That private game is full (${MAX_PLAYERS}/${MAX_PLAYERS} players).`;
        case 'rate_limited':
            return res.retryAfter
                ? `Too many attempts. Try again in ${res.retryAfter}s.`
                : 'Too many attempts. Please wait a moment and try again.';
        case 'server_busy':
            return 'The arena is busy right now. Please try again shortly.';
        case 'not_connected':
        case 'no_response':
            return "Couldn't reach the arena server. Please try again.";
        default:
            return context === 'rejoin'
                ? 'Could not rejoin the arena. Please join again.'
                : "Couldn't join the arena. Please try again.";
    }
}

let joinPending = false;

// Joins a game and resolves with the server's reply ({ ok: true, ... } or { ok: false, reason }).
//   mode 'public'  -> matchmaking: fills a game up to MAX_PLAYERS, then opens a new one
//   mode 'private' -> joins the private game with the given 6-digit code
function attemptJoin({ mode, code }) {
    return new Promise((resolve) => {
        if (!myId || !socket.connected) return resolve({ ok: false, reason: 'not_connected' });

        const nameInput = document.getElementById('username-input')?.value.trim();
        const colorPicker = document.getElementById('color-picker');
        const chosenName = nameInput || myUsername;
        const chosenColor = colorPicker ? colorPicker.value : myChosenColor;

        socket.timeout(5000).emit('playerJoin', {
            name: chosenName,
            color: chosenColor,
            radius: FIXED_RADIUS,
            mode: mode,
            code: code || null
        }, (err, res) => {
            if (err || !res) return resolve({ ok: false, reason: 'no_response' });

            if (!res.ok) {
                if (res.reason === 'color_taken' && res.suggestedColor && colorPicker) {
                    colorPicker.value = res.suggestedColor;
                    colorPicker.dispatchEvent(new Event('change', { bubbles: true }));   // re-theme the site
                }
                return resolve(res);
            }

            myUsername = chosenName;
            myChosenColor = chosenColor;
            joinSession = { mode: mode, code: res.room && res.room.isPrivate ? res.room.code : null };
            currentRoom = res.room || null;

            if (window.TagManiaConsent) {
                window.TagManiaConsent.savePrefs({ name: chosenName, color: chosenColor });
            }

            showGameScreen();

            // The server hands out a spawn point (every player in a game gets a different one).
            const spawn = res.spawn || { x: tileSize * 1.5 * (MAP_UNITS / canvas.width), y: tileSize * 1.5 * (MAP_UNITS / canvas.height) };
            players[myId] = {
                id: myId,
                name: myUsername,
                color: myChosenColor,
                radius: dynamicRadius,
                x: (spawn.x / MAP_UNITS) * canvas.width,
                y: (spawn.y / MAP_UNITS) * canvas.height,
                isIt: false
            };
            isPlaying = true;
            updateRoomHud();
            resolve(res);
        });
    });
}

const startBtn = document.getElementById('start-btn');
if (startBtn) {
    startBtn.addEventListener('click', async () => {
        if (!myId) return setLoginError('Connecting to server...');
        if (joinPending) return;

        setLoginError('');
        joinPending = true;
        const res = await attemptJoin({ mode: 'public' });
        joinPending = false;

        if (!res.ok) setLoginError(describeJoinError(res, 'join'));
    });
}

function gameLoop() {
    if (isPlaying && players[myId]) {
        ctx.fillStyle = '#0a0a0c';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        let me = players[myId];
        let isMeFrozen = (me.isIt && tagCooldown > 0);
        
        let currentMoveX = moveX;
        let currentMoveY = moveY;

        if (!joystickActive) {
            if (keysPressed.a || keysPressed.w || keysPressed.s || keysPressed.d ||
                keysPressed.ArrowLeft || keysPressed.ArrowUp || keysPressed.ArrowDown || keysPressed.ArrowRight) {
                
                let kbX = 0;
                let kbY = 0;
                if (keysPressed.a || keysPressed.ArrowLeft) kbX -= 1;
                if (keysPressed.d || keysPressed.ArrowRight) kbX += 1;
                if (keysPressed.w || keysPressed.ArrowUp) kbY -= 1;
                if (keysPressed.s || keysPressed.ArrowDown) kbY += 1;

                if (kbX !== 0 && kbY !== 0) {
                    kbX *= 0.7071;
                    kbY *= 0.7071;
                }
                currentMoveX = kbX;
                currentMoveY = kbY;
            }
        }

        if (isMeFrozen || uiBlocking) {
            currentMoveX = 0;
            currentMoveY = 0;
        }
        
        let currentSpeed = isMeFrozen ? 0 : 4.2;
        let speedMultiplier = canvas.width / (15 * 40);
        let nextMeX = me.x + (currentMoveX * currentSpeed * speedMultiplier);
        let nextMeY = me.y + (currentMoveY * currentSpeed * speedMultiplier);
        
        if (!isMeFrozen) {
            if (!checkWallCollision(dynamicRadius, nextMeX, me.y)) me.x = nextMeX;
            if (!checkWallCollision(dynamicRadius, me.x, nextMeY)) me.y = nextMeY;

            if (me.x > canvas.width) me.x = me.x - canvas.width;
            else if (me.x < 0) me.x = me.x + canvas.width;

            if (me.y - dynamicRadius < 0) me.y = dynamicRadius;
            if (me.y + dynamicRadius > canvas.height) me.y = canvas.height - dynamicRadius;
        }

        let uploadX = (me.x / canvas.width) * (15 * 40);
        let uploadY = (me.y / canvas.height) * (15 * 40);
        socket.emit('playerMove', { x: uploadX, y: uploadY });

        let currentItName = "Nobody";
        for (let id in players) { 
            if (players[id].isIt) {
                currentItName = players[id].name.replace(/<[^>]*>?/gm, '').trim();
            } 
        }
        
        const statusBox = document.getElementById('status-box');
        if (statusBox) {
            if (tagCooldown > 0) {
                statusBox.innerHTML = `<i class="fa-solid fa-hourglass"></i> FREEZE: ${(tagCooldown/1000).toFixed(1)}s <br> ${currentItName} is IT!`;
            } else {
                statusBox.innerHTML = `<i class="fa-solid fa-person-running"></i> ${currentItName} is IT! RUN!`;
            }
        }

        // Draw Walls
        ctx.strokeStyle = '#ffffff'; 
        ctx.lineWidth = wallThickness;          
        ctx.lineCap = 'round';        
        ctx.lineJoin = 'round';       

        wallSegments.forEach(seg => {
            ctx.beginPath();
            ctx.moveTo(seg.x1, seg.y1);
            ctx.lineTo(seg.x2, seg.y2);
            ctx.stroke();
        });

        // Render Loop
        for (let id in players) {
            let p = players[id];
            
            if (id !== myId && p.targetX !== undefined) {
                p.x += (p.targetX - p.x) * 0.25;
                p.y += (p.targetY - p.y) * 0.25;
            }

            let isThisPlayerFrozen = (p.isIt && tagCooldown > 0);

            let renderX = p.x;
            let renderY = p.y;
            if (isThisPlayerFrozen) {
                renderX += Math.sin(Date.now() * 0.08) * 0.4; 
                renderY += Math.cos(Date.now() * 0.08) * 0.4;
            }

            // Draw Player Circle
            ctx.beginPath();
            ctx.arc(renderX, renderY, dynamicRadius, 0, Math.PI * 2);
            ctx.fillStyle = p.isIt ? '#dc3545' : p.color;
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = p.isIt ? '#4faafe' : '#fff';
            ctx.stroke();
            ctx.closePath();

            // --- BOT ICON (centered inside the circle) ---
            if (p.isBot) {
                ctx.fillStyle = '#fff';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'alphabetic';
                ctx.font = `900 ${dynamicRadius * 1.15}px "Font Awesome 6 Free", "Font Awesome 5 Free", "FontAwesome", sans-serif`;

                // Font metrics (ascent/descent) don't match the icon glyph's actual
                // visible pixels, so "middle" baseline renders off-center. Measure
                // the glyph's real bounding box and center on that instead.
                let iconMetrics = ctx.measureText('\uF544');
                let iconHeight = iconMetrics.actualBoundingBoxAscent + iconMetrics.actualBoundingBoxDescent;
                let iconBaselineY = renderY + (iconHeight / 2) - iconMetrics.actualBoundingBoxDescent;

                let iconOffsetX = dynamicRadius * 0.02;
                let iconOffsetY = dynamicRadius * 0.06;

                ctx.fillText('\uF544', renderX + iconOffsetX, iconBaselineY - iconOffsetY);
            }

            // --- STATUS BADGE (Crown \uF521 / Freeze \uF2DC) ---
            if (p.isIt) {
                ctx.fillStyle = '#ffc107';

                let iconChar = isThisPlayerFrozen ? '\uF2DC' : '\uF521';
                let labelText = isThisPlayerFrozen ? ' FROZEN' : ' IT';
                let badgeY = renderY - dynamicRadius - 16;

                ctx.font = FA_CANVAS_FONT;
                let iconWidth = ctx.measureText(iconChar).width;
                ctx.font = 'bold 11px "Segoe UI", Roboto, sans-serif';
                let labelWidth = ctx.measureText(labelText).width;
                let badgeStartX = renderX - ((iconWidth + labelWidth) / 2);

                ctx.textAlign = 'left';

                ctx.font = FA_CANVAS_FONT;
                ctx.fillText(iconChar, badgeStartX, badgeY);

                ctx.font = 'bold 11px "Segoe UI", Roboto, sans-serif';
                ctx.fillText(labelText, badgeStartX + iconWidth, badgeY);
            }

            // --- UNIFORM PLAYER / BOT NAME DISPLAY ---
            let cleanName = p.name.replace(/<[^>]*>?/gm, '').trim(); 
            ctx.fillStyle = '#fff';
            ctx.textAlign = 'center';
            ctx.font = 'bold 11px "Segoe UI", Roboto, sans-serif';
            ctx.fillText(cleanName, renderX, renderY - dynamicRadius - 4);
        }
    } else if (!isPlaying) {
        ctx.fillStyle = '#0a0a0c';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    requestAnimationFrame(gameLoop);
}

// Start game animation loop after document fonts register
if (document.fonts) {
    document.fonts.ready.then(() => {
        requestAnimationFrame(gameLoop);
    });
} else {
    requestAnimationFrame(gameLoop);
}

// Small surface for menu.js (home / private game dialogs).
window.TagManiaGame = {
    MAX_PLAYERS,
    attemptJoin,
    leaveToHome,
    describeJoinError,
    isPlaying: () => isPlaying,
    getRoom: () => currentRoom,
    setUiBlocking(blocking) {
        uiBlocking = !!blocking;
        if (uiBlocking) { clearKeys(); resetJoystick(); }
    }
};
