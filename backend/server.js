const express = require('express');
const http = require('http');
const crypto = require('crypto');
const { Server } = require('socket.io');
const cors = require('cors');

const app = express();
app.use(cors({ origin: "*", methods: ["GET", "POST"] }));

const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: "*", methods: ["GET", "POST"] }
});

// ---------------------------------------------------------------------------
// Rooms
// Every game lives in its own room. A room holds at most MAX_PLAYERS_PER_ROOM
// human players (the practice bot never counts toward the cap).
//   - Public rooms are matched automatically; when every public room is full a
//     brand new one is created.
//   - Private rooms are created on request and joined with a 6-digit code.
// ---------------------------------------------------------------------------
const MAX_PLAYERS_PER_ROOM = 5;
const MAX_ROOMS = 200;                          // hard ceiling so the server can't be flooded
const PRIVATE_RESERVE_TTL_MS = 10 * 60 * 1000;  // a code nobody has joined yet lives 10 min
const PRIVATE_EMPTY_GRACE_MS = 2 * 60 * 1000;   // an emptied private room lives 2 min (reconnects)
const JOIN_FAIL_LIMIT = 8;                      // wrong-code guesses allowed per window...
const JOIN_FAIL_WINDOW_MS = 60 * 1000;          // ...per connection

const rooms = new Map();         // roomId -> room
const privateRooms = new Map();  // 6-digit code -> room

const BOT_ID = "SERVER_BOT_999";
const FIXED_RADIUS = 14; 
const wallThickness = 16;
const DEFAULT_COLOR = "#4faafe";
const SUGGESTED_COLORS = [
    "#4faafe", "#ff9f43", "#1dd1a1", "#feca57", "#a55eea", "#ff6b81",
    "#48dbfb", "#badc58", "#e056fd", "#f78fb3", "#7ed6df", "#f8a5c2"
];

// Open maze cells, one per possible player, so a full room never stacks everyone on one pixel.
const SPAWN_POINTS = [
    { x: 60, y: 60 }, { x: 540, y: 540 }, { x: 540, y: 60 }, { x: 60, y: 540 }, { x: 300, y: 300 }
];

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

const tileSize = 40;
const MAP_SIZE = 15 * tileSize;

let wallSegments = [];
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

const DIRECTIONS = [
    {x: 1, y: 0}, {x: -1, y: 0}, {x: 0, y: 1}, {x: 0, y: -1}
];

function findShortestPath(startGridX, startGridY, targetGridX, targetGridY) {
    startGridX = Math.max(0, Math.min(14, Math.floor(startGridX) || 0));
    startGridY = Math.max(0, Math.min(14, Math.floor(startGridY) || 0));
    targetGridX = Math.max(0, Math.min(14, Math.floor(targetGridX) || 0));
    targetGridY = Math.max(0, Math.min(14, Math.floor(targetGridY) || 0));

    if (startGridX === targetGridX && startGridY === targetGridY) return [];
    
    let queue = [ [startGridX, startGridY] ];
    let visited = Array(mazeGrid.length).fill(null).map(() => Array(mazeGrid[0].length).fill(false));
    let parentMap = {};

    visited[startGridY][startGridX] = true;

    while (queue.length > 0) {
        let [cx, cy] = queue.shift();

        if (cx === targetGridX && cy === targetGridY) {
            let path = [];
            let key = `${cx},${cy}`;
            while (key) {
                let p = parentMap[key];
                if (!p) break;
                path.push(p.current);
                key = p.parentKey;
            }
            return path.reverse(); 
        }

        for (let dir of DIRECTIONS) {
            let nx = cx + dir.x;
            let ny = cy + dir.y;

            if (ny === 7) {
                if (nx < 0) nx = 14;
                if (nx > 14) nx = 0;
            }

            if (nx >= 0 && nx < 15 && ny >= 0 && ny < 15) {
                if (mazeGrid[ny][nx] === 0 && !visited[ny][nx]) {
                    visited[ny][nx] = true;
                    parentMap[`${nx},${ny}`] = { current: {x: nx, y: ny}, parentKey: `${cx},${cy}` };
                    queue.push([nx, ny]);
                }
            }
        }
    }
    return [];
}

function lineIntersects(x1, y1, x2, y2, x3, y3, x4, y4) {
    let det = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
    if (det === 0) return false;
    let lambda = ((y4 - y3) * (x4 - x1) + (x3 - x4) * (y4 - y1)) / det;
    let gamma = ((y1 - y2) * (x4 - x1) + (x2 - x1) * (y4 - y1)) / det;
    return (0 < lambda && lambda < 1) && (0 < gamma && gamma < 1);
}

function checkLineOfSight(x1, y1, x2, y2) {
    for (let seg of wallSegments) {
        if (lineIntersects(x1, y1, x2, y2, seg.x1, seg.y1, seg.x2, seg.y2)) {
            return false;
        }
    }
    return true;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function normalizeColor(color) {
    return (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) ? color.toLowerCase() : DEFAULT_COLOR;
}

// Names are echoed into HTML system messages on the client, so strip anything
// that could carry markup (and bidi-override tricks) before they go any further.
function sanitizeName(name) {
    if (typeof name !== 'string') return "Player";
    const clean = name
        .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>&"'`]/g, '')
        .trim()
        .slice(0, 30);
    return clean || "Player";
}

function humanIdsOf(room) {
    return Object.keys(room.players).filter(id => id !== BOT_ID);
}

function humanCount(room) {
    return humanIdsOf(room).length;
}

// True if any player (or the bot) in this room other than `exceptId` is already using this color.
function isColorTaken(room, color, exceptId) {
    return Object.values(room.players).some(p =>
        p.id !== exceptId && String(p.color).toLowerCase() === color
    );
}

function suggestFreeColor(room, exceptId) {
    for (let c of SUGGESTED_COLORS) {
        if (!isColorTaken(room, c, exceptId)) return c;
    }
    let c;
    do {
        c = '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
    } while (isColorTaken(room, c, exceptId));
    return c;
}

// Spawn on whichever open cell is farthest from everybody already in the room.
function pickSpawn(room) {
    const others = Object.values(room.players);
    let best = SPAWN_POINTS[0];
    let bestScore = -1;
    for (const point of SPAWN_POINTS) {
        let nearest = Infinity;
        for (const p of others) {
            nearest = Math.min(nearest, Math.hypot(point.x - p.x, point.y - p.y));
        }
        if (nearest > bestScore) { bestScore = nearest; best = point; }
    }
    return { x: best.x, y: best.y };
}

// ---------------------------------------------------------------------------
// Room lifecycle
// ---------------------------------------------------------------------------
function createRoom({ isPrivate, code = null }) {
    const id = isPrivate ? `private:${code}` : `public:${crypto.randomUUID()}`;
    const room = {
        id,
        code,
        isPrivate,
        players: {},
        tagCooldown: 0,
        expiresAt: null,      // set while a private room has no humans in it
        reservedBy: null      // socket id that generated the code (until someone joins)
    };
    rooms.set(id, room);
    if (isPrivate) privateRooms.set(code, room);
    return room;
}

function deleteRoom(room) {
    rooms.delete(room.id);
    if (room.isPrivate) privateRooms.delete(room.code);
}

function generatePrivateCode() {
    for (let attempt = 0; attempt < 50; attempt++) {
        const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
        if (!privateRooms.has(code)) return code;
    }
    return null;
}

// Fullest public room that still has space (and a free color) so players
// cluster together instead of being spread thin across empty games.
function findPublicRoom(color) {
    let best = null;
    let bestCount = -1;
    for (const room of rooms.values()) {
        if (room.isPrivate) continue;
        const count = humanCount(room);
        if (count >= MAX_PLAYERS_PER_ROOM) continue;
        if (isColorTaken(room, color, null)) continue;
        if (count > bestCount) { best = room; bestCount = count; }
    }
    if (best) return best;
    if (rooms.size >= MAX_ROOMS) return null;
    return createRoom({ isPrivate: false });
}

function roomSummary(room) {
    return {
        code: room.isPrivate ? room.code : null,
        isPrivate: room.isPrivate,
        count: humanCount(room),
        max: MAX_PLAYERS_PER_ROOM
    };
}

function emitRoomInfo(room) {
    io.to(room.id).emit('roomInfo', roomSummary(room));
}

function ensureSomeoneIsIt(room) {
    let ids = Object.keys(room.players);
    if (ids.length === 0) return;
    
    let itCount = ids.filter(id => room.players[id].isIt).length;
    if (itCount === 0) {
        if (room.players[BOT_ID]) room.players[BOT_ID].isIt = true;
        else room.players[ids[0]].isIt = true;
    }
}

function handleBotSpawningAndRemoval(room) {
    let humanIds = humanIdsOf(room);
    if (humanIds.length === 0) {
        delete room.players[BOT_ID];
        return;
    }
    if (humanIds.length === 1 && !room.players[BOT_ID]) {
        room.players[BOT_ID] = {
            id: BOT_ID,
            name: "Practice Bot",
            isBot: true,
            color: "#6c757d",
            x: 540, 
            y: 540,
            radius: FIXED_RADIUS,
            isIt: true,
            dirX: -1,
            dirY: 0
        };
        room.players[humanIds[0]].isIt = false;
    } else if (humanIds.length > 1 && room.players[BOT_ID]) {
        delete room.players[BOT_ID];
    }
    ensureSomeoneIsIt(room);
}

function checkBotWallCollision(px, py, radius) {
    if (py > tileSize * 6.6 && py < tileSize * 7.4) {
        if (px < tileSize * 0.5 || px > MAP_SIZE - (tileSize * 0.5)) return false;
    }
    for (let seg of wallSegments) {
        let l2 = (seg.x1 - seg.x2) ** 2 + (seg.y1 - seg.y2) ** 2;
        let t = 0;
        if (l2 !== 0) {
            t = ((px - seg.x1) * (seg.x2 - seg.x1) + (py - seg.y1) * (seg.y2 - seg.y1)) / l2;
            t = Math.max(0, Math.min(1, t));
        }
        let closestX = seg.x1 + t * (seg.x2 - seg.x1);
        let closestY = seg.y1 + t * (seg.y2 - seg.y1);
        let dist = Math.sqrt((px - closestX) ** 2 + (py - closestY) ** 2);
        if (dist < (radius + (wallThickness / 2))) return true;
    }
    return false;
}

// Attempts to move the bot toward (nextX, nextY), sliding along walls if the
// direct path is blocked. Returns true if the bot actually moved.
function tryMoveBot(bot, nextX, nextY) {
    if (!checkBotWallCollision(nextX, nextY, bot.radius)) {
        bot.x = nextX; bot.y = nextY;
        return true;
    } else if (!checkBotWallCollision(nextX, bot.y, bot.radius)) {
        bot.x = nextX;
        return true;
    } else if (!checkBotWallCollision(bot.x, nextY, bot.radius)) {
        bot.y = nextY;
        return true;
    }
    return false;
}

// Removes a socket from whatever room it is in. Used by "leave", disconnect and re-joins.
function leaveCurrentRoom(socket) {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    socket.data.roomId = null;
    socket.leave(roomId);

    const room = rooms.get(roomId);
    if (!room) return;
    const leaving = room.players[socket.id];
    if (!leaving) return;

    delete room.players[socket.id];
    io.to(room.id).emit('systemMessage', `<i class="fa-solid fa-right-from-bracket"></i> ${leaving.name} left.`);

    if (humanCount(room) === 0) {
        delete room.players[BOT_ID];
        if (room.isPrivate) {
            room.expiresAt = Date.now() + PRIVATE_EMPTY_GRACE_MS;
        } else {
            deleteRoom(room);
        }
        return;
    }

    if (leaving.isIt) ensureSomeoneIsIt(room);
    handleBotSpawningAndRemoval(room);
    emitRoomInfo(room);
    io.to(room.id).emit('syncPlayers', room.players);
}

// A generated private code that nobody has used yet is thrown away when its
// creator backs out, joins somewhere else, or disconnects.
function releaseReservedRoom(socket) {
    const code = socket.data.reservedCode;
    if (!code) return;
    socket.data.reservedCode = null;
    const room = privateRooms.get(code);
    if (room && room.reservedBy === socket.id && humanCount(room) === 0) {
        deleteRoom(room);
    }
}

function throttleJoinAttempts(socket) {
    const now = Date.now();
    const recent = (socket.data.joinFailures || []).filter(t => now - t < JOIN_FAIL_WINDOW_MS);
    socket.data.joinFailures = recent;
    if (recent.length >= JOIN_FAIL_LIMIT) {
        return Math.ceil((JOIN_FAIL_WINDOW_MS - (now - recent[0])) / 1000);
    }
    return 0;
}

function recordJoinFailure(socket) {
    (socket.data.joinFailures = socket.data.joinFailures || []).push(Date.now());
}

// ---------------------------------------------------------------------------
// HTTP (handy for uptime pings / Render health checks)
// ---------------------------------------------------------------------------
app.get(['/', '/health'], (req, res) => {
    res.json({ status: 'ok', game: 'tag-mania', rooms: rooms.size });
});

// ---------------------------------------------------------------------------
// Sockets
// ---------------------------------------------------------------------------
io.on('connection', (socket) => {
    socket.data.roomId = null;

    // Reserve a private room and hand the creator its 6-digit code.
    socket.on('createPrivateRoom', (data, ack) => {
        const reply = typeof ack === 'function' ? ack : () => {};

        const now = Date.now();
        const recent = (socket.data.createStamps || []).filter(t => now - t < 60 * 1000);
        if (recent.length >= 5) {
            reply({ ok: false, reason: 'rate_limited' });
            return;
        }
        socket.data.createStamps = [...recent, now];

        releaseReservedRoom(socket);

        if (rooms.size >= MAX_ROOMS) {
            reply({ ok: false, reason: 'server_busy' });
            return;
        }
        const code = generatePrivateCode();
        if (!code) {
            reply({ ok: false, reason: 'server_busy' });
            return;
        }

        const room = createRoom({ isPrivate: true, code });
        room.reservedBy = socket.id;
        room.expiresAt = now + PRIVATE_RESERVE_TTL_MS;
        socket.data.reservedCode = code;
        reply({ ok: true, code, max: MAX_PLAYERS_PER_ROOM });
    });

    socket.on('cancelPrivateRoom', () => {
        releaseReservedRoom(socket);
    });

    socket.on('playerJoin', (data, ack) => {
        const reply = typeof ack === 'function' ? ack : () => {};
        data = (data && typeof data === 'object') ? data : {};

        const name = sanitizeName(data.name);
        const color = normalizeColor(data.color);
        const wantsPrivate = data.mode === 'private';
        const code = typeof data.code === 'string' ? data.code.trim() : '';

        let room = null;

        if (wantsPrivate) {
            const wait = throttleJoinAttempts(socket);
            if (wait > 0) {
                reply({ ok: false, reason: 'rate_limited', retryAfter: wait });
                return;
            }
            if (!/^\d{6}$/.test(code)) {
                recordJoinFailure(socket);
                reply({ ok: false, reason: 'room_not_found' });
                return;
            }
            room = privateRooms.get(code);
            if (!room) {
                recordJoinFailure(socket);
                reply({ ok: false, reason: 'room_not_found' });
                return;
            }
            const alreadyInside = socket.data.roomId === room.id;
            if (!alreadyInside && humanCount(room) >= MAX_PLAYERS_PER_ROOM) {
                reply({ ok: false, reason: 'room_full' });
                return;
            }
            if (isColorTaken(room, color, socket.id)) {
                reply({ ok: false, reason: 'color_taken', suggestedColor: suggestFreeColor(room, socket.id) });
                return;
            }
        }

        // Past this point the join will go through: tidy up anything from before.
        if (socket.data.reservedCode && !(wantsPrivate && socket.data.reservedCode === code)) {
            releaseReservedRoom(socket);
        }
        if (socket.data.roomId && (!room || socket.data.roomId !== room.id)) {
            leaveCurrentRoom(socket);
        }

        if (!wantsPrivate) {
            room = findPublicRoom(color);
            if (!room) {
                reply({ ok: false, reason: 'server_busy' });
                return;
            }
        }

        const spawn = socket.data.roomId === room.id && room.players[socket.id]
            ? { x: room.players[socket.id].x, y: room.players[socket.id].y }
            : pickSpawn(room);

        room.players[socket.id] = { id: socket.id, name: name, color: color, x: spawn.x, y: spawn.y, radius: FIXED_RADIUS, isIt: false };
        room.expiresAt = null;
        room.reservedBy = null;
        socket.data.roomId = room.id;
        socket.data.reservedCode = null;
        socket.join(room.id);

        handleBotSpawningAndRemoval(room);
        io.to(room.id).emit('systemMessage', `<i class="fa-solid fa-bullhorn"></i> ${name} joined the arena!`);
        emitRoomInfo(room);
        io.to(room.id).emit('syncPlayers', room.players);
        socket.emit('syncCooldown', room.tagCooldown);
        reply({ ok: true, color: color, spawn: spawn, room: roomSummary(room) });
    });

    socket.on('playerMove', (data) => {
        const room = rooms.get(socket.data.roomId);
        const me = room && room.players[socket.id];
        if (!me || !data) return;

        const x = Number(data.x);
        const y = Number(data.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        me.x = Math.max(0, Math.min(MAP_SIZE, x));
        me.y = Math.max(0, Math.min(MAP_SIZE, y));

        if (me.isIt && room.tagCooldown === 0) {
            for (let id in room.players) {
                if (id !== socket.id) {
                    let target = room.players[id];
                    let dist = Math.sqrt((me.x - target.x)**2 + (me.y - target.y)**2);
                    if (dist < (FIXED_RADIUS * 2)) {
                        me.isIt = false;
                        target.isIt = true;
                        room.tagCooldown = 3000; 
                        io.to(room.id).emit('systemMessage', `<i class="fa-solid fa-burst"></i> ${me.name} tagged ${target.name}! 3s FREEZE! <i class="fa-solid fa-snowflake"></i>`);
                        io.to(room.id).emit('syncCooldown', room.tagCooldown);
                        break;
                    }
                }
            }
        }
        // Positions are broadcast to the room by the game loop below.
    });

    // "Return to home": leave the game but keep the connection open.
    socket.on('leaveRoom', () => {
        leaveCurrentRoom(socket);
    });

    socket.on('disconnect', () => {
        releaseReservedRoom(socket);
        leaveCurrentRoom(socket);
    });
});

// ---------------------------------------------------------------------------
// Game loop: bot AI, freeze timer and state broadcast, one room at a time
// ---------------------------------------------------------------------------
function tickRoom(room) {
    const players = room.players;

    if (room.tagCooldown > 0) {
        room.tagCooldown -= 16.67;
        if (room.tagCooldown < 0) {
            room.tagCooldown = 0;
            io.to(room.id).emit('syncCooldown', 0);
        }
    }

    if (players[BOT_ID]) {
        let bot = players[BOT_ID];
        let targetPlayer = null;
        let minDist = 999999;
        
        for (let id in players) {
            if (id !== BOT_ID) {
                let dist = Math.sqrt((players[id].x - bot.x)**2 + (players[id].y - bot.y)**2);
                if (dist < minDist) { minDist = dist; targetPlayer = players[id]; }
            }
        }

        let currentSpeed = (bot.isIt && room.tagCooldown > 0) ? 0 : 3.8; 
        
        let hasLOS = targetPlayer ? checkLineOfSight(bot.x, bot.y, targetPlayer.x, targetPlayer.y) : false;
        let isLunging = (bot.isIt && room.tagCooldown === 0 && targetPlayer && minDist < 160 && hasLOS);

        if (currentSpeed > 0) {
            if (isLunging && targetPlayer) {
                let angleToTarget = Math.atan2(targetPlayer.y - bot.y, targetPlayer.x - bot.x);
                let nextX = bot.x + Math.cos(angleToTarget) * currentSpeed;
                let nextY = bot.y + Math.sin(angleToTarget) * currentSpeed;

                tryMoveBot(bot, nextX, nextY);
            } else {
                let botGridX = Math.floor(bot.x / tileSize);
                let botGridY = Math.floor(bot.y / tileSize);
                
                let destGridX = 1;
                let destGridY = 1;

                if (targetPlayer && !bot.isIt) {
                    destGridX = targetPlayer.x > 300 ? 1 : 13;
                    destGridY = targetPlayer.y > 300 ? 1 : 13;
                } else if (targetPlayer) {
                    destGridX = Math.floor(targetPlayer.x / tileSize);
                    destGridY = Math.floor(targetPlayer.y / tileSize);
                }

                let path = findShortestPath(botGridX, botGridY, destGridX, destGridY);

                if (path.length > 0) {
                    let nextNode = path[0];
                    let trackTargetX = nextNode.x * tileSize + tileSize / 2;
                    let trackTargetY = nextNode.y * tileSize + tileSize / 2;

                    if (Math.abs(trackTargetX - bot.x) > 300) {
                        // Wrap-around corridor (row 7 tunnel): move in x only,
                        // still collision-checked so it can't cut through a wall.
                        let nextX = bot.x < trackTargetX ? bot.x - currentSpeed : bot.x + currentSpeed;
                        tryMoveBot(bot, nextX, bot.y);
                    } else {
                        let angle = Math.atan2(trackTargetY - bot.y, trackTargetX - bot.x);
                        let nextX = bot.x + Math.cos(angle) * currentSpeed;
                        let nextY = bot.y + Math.sin(angle) * currentSpeed;
                        tryMoveBot(bot, nextX, nextY);
                    }
                } else {
                    let nextX = bot.x + bot.dirX * currentSpeed;
                    let nextY = bot.y + bot.dirY * currentSpeed;
                    if (!tryMoveBot(bot, nextX, nextY)) {
                        // Hit a wall with no path available - reverse direction
                        // instead of sitting stuck against it.
                        bot.dirX *= -1;
                        bot.dirY *= -1;
                    }
                }
            }
        }

        if (bot.x > MAP_SIZE) bot.x -= MAP_SIZE;
        if (bot.x < 0) bot.x += MAP_SIZE;

        if (bot.isIt && room.tagCooldown === 0) {
            for (let id in players) {
                if (id !== BOT_ID) {
                    let p = players[id];
                    let dist = Math.sqrt((bot.x - p.x)**2 + (bot.y - p.y)**2);
                    if (dist < (FIXED_RADIUS * 2)) {
                        bot.isIt = false; p.isIt = true; 
                        room.tagCooldown = 3000; 
                        io.to(room.id).emit('systemMessage', `<i class="fa-solid fa-burst"></i> Bot tagged ${p.name}! 3s FREEZE! <i class="fa-solid fa-snowflake"></i>`);
                        io.to(room.id).emit('syncCooldown', room.tagCooldown);
                        break;
                    }
                }
            }
        }
    }
    
    ensureSomeoneIsIt(room);
    io.to(room.id).emit('syncPlayers', players);
}

setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
        // Expire private rooms nobody joined (or everybody left).
        if (room.expiresAt && now >= room.expiresAt && humanCount(room) === 0) {
            deleteRoom(room);
            continue;
        }
        if (Object.keys(room.players).length === 0) continue;
        tickRoom(room);
    }
}, 16.67);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Engine loaded on port ${PORT}`));
