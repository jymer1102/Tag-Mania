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
    // Leave room below the arena for the joystick (100px + gaps) so they never overlap.
    const JOYSTICK_ROOM = 270;
    let size = Math.min(window.innerWidth, window.innerHeight * 0.60, window.innerHeight - JOYSTICK_ROOM);
    size = Math.max(200, size);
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
// Places the joystick just under the arena, centered in the free space below it.
// Looks the element up itself because this can run before joystickZone is declared.
function positionJoystick() {
    const zone = document.getElementById('joystick-zone');
    if (!zone) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.height) return; // game screen still hidden; showGameScreen() calls this again
    const zoneHeight = zone.offsetHeight || 100;
    const free = window.innerHeight - rect.bottom;
    const gap = Math.min(28, Math.max(12, (free - zoneHeight) / 2));
    zone.style.bottom = 'auto';
    zone.style.top = (rect.bottom + gap) + 'px';
}

window.addEventListener('resize', () => { resizeCanvas(); positionJoystick(); });
resizeCanvas();

window.addEventListener('beforeunload', () => {
    socket.disconnect();
});

const joystickZone = document.getElementById('joystick-zone');
const joystickStick = document.getElementById('joystick-stick');

if (joystickZone) {
    joystickZone.style.position = "absolute";
    joystickZone.style.left = "50%";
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

// Single letters are lowercased so WASD still works with Caps Lock / Shift on.
function normalizeKey(key) {
    return key.length === 1 ? key.toLowerCase() : key;
}

window.addEventListener('keydown', (e) => {
    const k = normalizeKey(e.key);
    if (k in keysPressed) keysPressed[k] = true;
});

window.addEventListener('keyup', (e) => {
    const k = normalizeKey(e.key);
    if (k in keysPressed) keysPressed[k] = false;
});

// Don't leave keys "stuck down" if the window loses focus mid-press.
window.addEventListener('blur', () => {
    for (const k in keysPressed) keysPressed[k] = false;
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
        socket.timeout(3000).emit('playerJoin', {
            name: myUsername,
            color: myChosenColor,
            radius: FIXED_RADIUS
        }, (err, res) => {
            // Only bounce back to login on an explicit rejection; no reply
            // just means an older server that doesn't confirm joins.
            if (res && !res.ok) {
                const colorTaken = res.reason === 'color_taken';
                if (colorTaken && res.suggestedColor) {
                    const picker = document.getElementById('color-picker');
                    if (picker) picker.value = res.suggestedColor;
                }
                showLoginScreen(colorTaken
                    ? 'That color is already taken. Pick another one to rejoin.'
                    : 'Could not rejoin the arena. Please join again.');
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

socket.on('systemMessage', (msg) => {
    const notifyBox = document.getElementById('notification-box');
    if (notifyBox) {
        notifyBox.innerHTML = msg;
        notifyBox.style.opacity = "1";
        setTimeout(() => { notifyBox.style.opacity = "0"; }, 3500);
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
    positionJoystick();
}

function showLoginScreen(message) {
    isPlaying = false;
    players = {};
    tagCooldown = 0;
    resetJoystick();
    const loginScreen = document.getElementById('login-screen');
    const gameContainer = document.getElementById('game-container');
    if (gameContainer) gameContainer.style.removeProperty('display');
    if (loginScreen) loginScreen.style.removeProperty('display');
    setLoginError(message);
}

let joinPending = false;

// Default avatar color (also guards against browsers restoring a stale value on reload).
const initialColorPicker = document.getElementById('color-picker');
if (initialColorPicker) initialColorPicker.value = myChosenColor;

const startBtn = document.getElementById('start-btn');
if (startBtn) {
    startBtn.addEventListener('click', () => {
        if (!myId) return alert("Connecting to server...");
        if (joinPending) return;

        const nameInput = document.getElementById('username-input')?.value.trim();
        const colorPicker = document.getElementById('color-picker');
        const chosenName = nameInput || myUsername;
        const chosenColor = colorPicker ? colorPicker.value : myChosenColor;

        setLoginError('');
        joinPending = true;

        socket.timeout(3000).emit('playerJoin', {
            name: chosenName,
            color: chosenColor,
            radius: FIXED_RADIUS
        }, (err, res) => {
            joinPending = false;

            // No reply while still connected means the server is an older version
            // that doesn't confirm joins. It has still registered the player, so
            // just join (color uniqueness is only enforced by the updated server).
            if (err && !socket.connected) {
                setLoginError("Couldn't reach the arena server. Please try again.");
                return;
            }

            if (res && !res.ok) {
                if (res.reason === 'color_taken') {
                    if (colorPicker && res.suggestedColor) colorPicker.value = res.suggestedColor;
                    setLoginError('That color is already taken by another player. We picked a free one for you.');
                } else {
                    setLoginError("Couldn't join the arena. Please try again.");
                }
                return;
            }

            myUsername = chosenName;
            myChosenColor = chosenColor;

            showGameScreen();

            let spawnPixel = tileSize * 1.5;
            players[myId] = {
                id: myId,
                name: myUsername,
                color: myChosenColor,
                radius: dynamicRadius,
                x: spawnPixel,
                y: spawnPixel,
                isIt: false
            };
            isPlaying = true;
        });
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

        if (isMeFrozen) {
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
