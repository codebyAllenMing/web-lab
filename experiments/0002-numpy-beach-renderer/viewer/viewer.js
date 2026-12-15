// Viewer for the frames in out/frames/ (served at /frames/). No framework, no build step.
"use strict";

const $ = (id) => document.getElementById(id);
const canvas = $("frame");
const ctx = canvas.getContext("2d");
const state = { manifest: null, images: [], index: 0, playing: false, last: 0, carry: 0, cell: 0 };

// The dot-matrix look (the same as beach/post.py dot_matrix): every frame pixel is a round dot in a cell of
// `cell` device pixels on a dark ground. Per frame: the frame onto a small canvas, lifted to make up for the
// gaps; one nearest-neighbour upscale; one "destination-in" blit of a mask of discs drawn once. The ground is
// the canvas's CSS background showing through the gaps.
const DOT_RADIUS = 0.45;   // of the cell
const DOT_EDGE = 0.9;      // device pixels over which a dot's edge fades
const DOT_MIN_SCALE = 3;   // below this a cell has no room for a dot
// The lift: the frame drawn over itself with "screen" at this alpha, c + LIFT * c * (1 - c). It brightens the
// middle and leaves white alone. 0.55 puts the mean light of the result within 3 % of dot_matrix's at 07:00,
// 15:00, 18:36 and 22:00 (measured by doing the browser's arithmetic in NumPy: see NOTES, phase 6).
const DOT_LIFT = 0.55;
const small = document.createElement("canvas");   // the frame at its own size, lifted
const smallCtx = small.getContext("2d");
const mask = document.createElement("canvas");    // the discs, as large as the visible canvas

// Sound: the synthesised ambience (tools/audio.py) and any music in audio/, listed by /tracks.json. Each is
// decoded once and played by Web Audio in a gapless loop (an <audio loop> leaves a gap at the seam of an mp3).
// While sound runs, its clock drives the picture, so the two cannot drift apart.
const sound = { context: null, tracks: [], startedAt: 0, running: false };

function setStatus(text) { $("status").textContent = text; }

async function loadTracks() {
    let list = [];
    try {
        const response = await fetch("/tracks.json", { cache: "no-store" });
        if (response.ok) list = await response.json();
    } catch (error) { /* no sound is fine */ }
    const panel = $("sound");
    panel.hidden = list.length === 0;
    for (const item of list) {
        const label = document.createElement("label");
        const volume = document.createElement("input");
        volume.type = "range";
        volume.min = 0;
        volume.max = 100;
        // The surf sits behind the music (the user turns it down every time): as in tools/export.py.
        volume.value = item.name === "ambience" ? 35 : item.kind === "music" ? 55 : 85;
        label.append(`${item.name} `, volume);
        panel.append(label);
        const track = { ...item, volume, buffer: null, gain: null, source: null, failed: false };
        volume.addEventListener("input", () => { if (track.gain) track.gain.gain.value = volume.value / 100; });
        sound.tracks.push(track);
    }
}

// Called from a click or a key press: browsers only let sound start from a user's gesture.
async function readySound() {
    if (sound.tracks.length === 0 || $("mute").checked) return false;
    if (!sound.context) sound.context = new AudioContext();
    await sound.context.resume();
    const waiting = sound.tracks.filter((track) => !track.buffer && !track.failed);
    if (waiting.length) setStatus("loading sound");
    await Promise.all(waiting.map(async (track) => {
        try {
            const data = await (await fetch(track.url)).arrayBuffer();
            track.buffer = await sound.context.decodeAudioData(data);
            track.gain = sound.context.createGain();
            track.gain.connect(sound.context.destination);
        } catch (error) {
            track.failed = true;
            console.log(`cannot play ${track.url}: ${error.message}`);
        }
    }));
    if (waiting.length) setStatus("");
    return sound.tracks.some((track) => track.buffer);
}

// Start every track `position` seconds into the loop. Music of another length loops at its own length.
function startSound(position) {
    stopSound();
    const when = sound.context.currentTime + 0.05;
    for (const track of sound.tracks) {
        if (!track.buffer) continue;
        track.source = sound.context.createBufferSource();
        track.source.buffer = track.buffer;
        track.source.loop = true;
        track.source.connect(track.gain);
        track.gain.gain.value = track.volume.value / 100;
        track.source.start(when, position % track.buffer.duration);
    }
    sound.startedAt = when - position;
    sound.running = true;
}

function stopSound() {
    for (const track of sound.tracks) {
        if (track.source) track.source.stop();
        track.source = null;
    }
    sound.running = false;
}

// Seconds into the loop that are being heard right now (what was scheduled, less the way to the speakers).
function soundPosition() {
    const latency = sound.context.outputLatency || sound.context.baseLatency || 0;
    return Math.max(sound.context.currentTime - sound.startedAt - latency, 0);
}

// The sound can lead the picture only when the frames cover the whole loop evenly.
function wholeLoop() {
    const m = state.manifest;
    return m.frames.length * m.step === m.loopFrames;
}

async function load() {
    layout();
    let manifest;
    try {
        const response = await fetch("/frames/manifest.json", { cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        manifest = await response.json();
    } catch (error) {
        setStatus(`No frames yet (${error.message}). Run: uv run python -m tools.frames`);
        return;
    }
    state.manifest = manifest;
    $("slider").max = manifest.frames.length - 1;
    let loaded = 0;
    state.images = manifest.frames.map((frame, i) => {
        const image = new Image();
        image.onload = () => {
            loaded += 1;
            setStatus(loaded < manifest.frames.length ? `loading ${loaded}/${manifest.frames.length}` : "");
            if (i === state.index) draw();
        };
        image.src = `/frames/${frame.file}`;
        return image;
    });
    layout();
    show(0);
}

// One disc per cell, tiled over a canvas of the given size. Alpha 1 inside, 0 outside, a linear edge.
function buildMask(cell, width, height) {
    const tile = document.createElement("canvas");
    tile.width = tile.height = cell;
    const tileCtx = tile.getContext("2d");
    const outer = DOT_RADIUS * cell + DOT_EDGE / 2;
    const gradient = tileCtx.createRadialGradient(cell / 2, cell / 2, 0, cell / 2, cell / 2, outer);
    gradient.addColorStop(0, "rgba(0, 0, 0, 1)");
    gradient.addColorStop(Math.max(outer - DOT_EDGE, 0) / outer, "rgba(0, 0, 0, 1)");
    gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
    tileCtx.fillStyle = gradient;
    tileCtx.fillRect(0, 0, cell, cell);
    mask.width = width;
    mask.height = height;
    const maskCtx = mask.getContext("2d");
    maskCtx.fillStyle = maskCtx.createPattern(tile, "repeat");
    maskCtx.fillRect(0, 0, width, height);
}

// Size the canvas's own pixels: the frame's size without dots, cell x that with them. `cell` is 0 without dots.
function setCell(cell) {
    const baseWidth = state.manifest ? state.manifest.width : 320;
    const baseHeight = state.manifest ? state.manifest.height : 180;
    const width = baseWidth * (cell || 1);
    const height = baseHeight * (cell || 1);
    if (state.cell === cell && canvas.width === width && canvas.height === height) return;
    state.cell = cell;
    canvas.width = width;     // this also resets the context's state
    canvas.height = height;
    canvas.classList.toggle("dots", cell > 0);
    if (cell > 0) {
        small.width = baseWidth;
        small.height = baseHeight;
        buildMask(cell, width, height);
    }
}

function draw() {
    const image = state.images[state.index];
    if (!(image && image.complete && image.naturalWidth)) return;
    if (!state.cell) {
        ctx.drawImage(image, 0, 0);
        return;
    }
    smallCtx.globalCompositeOperation = "source-over";
    smallCtx.globalAlpha = 1;
    smallCtx.drawImage(image, 0, 0);
    smallCtx.globalCompositeOperation = "screen";
    smallCtx.globalAlpha = DOT_LIFT;
    smallCtx.drawImage(image, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(mask, 0, 0);
}

function show(index) {
    const frames = state.manifest.frames;
    state.index = (index + frames.length) % frames.length;
    const frame = frames[state.index];
    $("slider").value = state.index;
    $("clock").textContent = frame.clock;
    $("info").textContent = `frame ${frame.index} / ${state.manifest.loopFrames} · t = ${frame.t.toFixed(4)}`;
    draw();
}

// Play in real time: a manifest rendered with --step N shows 30 / N frames per second.
function tick(now) {
    if (!state.playing) return;
    if (sound.running) {   // the sound's clock leads
        const m = state.manifest;
        const loop = m.loopFrames / m.fps;
        const index = Math.floor((soundPosition() % loop) / loop * m.frames.length) % m.frames.length;
        if (index !== state.index) show(index);
        requestAnimationFrame(tick);
        return;
    }
    const interval = 1000 * state.manifest.step / state.manifest.fps;
    state.carry += now - state.last;
    state.last = now;
    const steps = Math.floor(state.carry / interval);
    if (steps > 0) {
        state.carry -= steps * interval;
        show(state.index + steps);
    }
    requestAnimationFrame(tick);
}

function setPlaying(playing) {
    if (!state.manifest) return;
    state.playing = playing;
    $("play").textContent = playing ? "Pause" : "Play";
    if (playing) {
        state.last = performance.now();
        state.carry = 0;
        requestAnimationFrame(tick);
        beginSound();
    } else {
        stopSound();
    }
}

// Start the sound where the picture is, if there is any and the frames allow it. The picture plays on its
// own timer until the sound is decoded, then follows it.
async function beginSound() {
    if (!wholeLoop() || !(await readySound()) || !state.playing) return;
    const m = state.manifest;
    startSound(m.frames[state.index].index / m.fps);
}

// "fit": the largest whole scale that fits the window (both images when side by side), so every pixel stays an
// even square; below 1x it shrinks smoothly.
function fitScale(baseWidth, baseHeight, sideBySide) {
    const stage = $("stage");
    const gap = parseFloat(getComputedStyle(stage).columnGap) || 0;
    const below = document.querySelector(".keys").offsetHeight + 40;  // the key hints and the page padding
    const availableWidth = (stage.clientWidth - (sideBySide ? gap : 0)) / (sideBySide ? 2 : 1);
    const availableHeight = window.innerHeight - stage.offsetTop - below;
    const scale = Math.min(availableWidth / baseWidth, availableHeight / baseHeight);
    return scale >= 1 ? Math.floor(scale) : Math.max(scale, 0.25);
}

function layout() {
    const baseWidth = state.manifest ? state.manifest.width : 320;
    const baseHeight = state.manifest ? state.manifest.height : 180;
    const sideBySide = Boolean($("reference").value) && $("mode").value === "side";
    const chosen = $("scale").value;
    const scale = chosen === "fit" ? fitScale(baseWidth, baseHeight, sideBySide) : Number(chosen);
    const width = baseWidth * scale;
    const height = baseHeight * scale;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    // Dots need a whole scale with room for a dot. On a display with a whole device pixel ratio a cell is
    // drawn in device pixels, so the dots are as fine as the screen allows (unless that is a huge canvas).
    const dots = $("dots");
    dots.disabled = !(Number.isInteger(scale) && scale >= DOT_MIN_SCALE);
    dots.parentElement.classList.toggle("disabled", dots.disabled);
    dots.parentElement.title = dots.disabled ? `needs a whole scale of ${DOT_MIN_SCALE} or more` : "";
    const ratio = window.devicePixelRatio || 1;
    const fine = Number.isInteger(ratio) && width * ratio <= 4096 ? ratio : 1;
    setCell(dots.checked && !dots.disabled ? scale * fine : 0);
    draw();
    const ref = $("ref");
    const name = $("reference").value;
    ref.hidden = !name;
    if (name && ref.dataset.name !== name) {  // not on every resize: the server sends no-store
        ref.dataset.name = name;
        ref.src = `/reference/${name}.png`;
    }
    ref.style.width = `${width}px`;
    ref.style.height = `${height}px`;
    const toggle = Boolean(name) && $("mode").value === "toggle";
    $("stage").classList.toggle("toggle", toggle);
    $("flip").hidden = !toggle;
    if (!toggle) showReference(false);
}

function showReference(on) {
    $("stage").classList.toggle("show-ref", on);
    $("flip").textContent = on ? "Show render" : "Show reference";
}

$("play").addEventListener("click", () => setPlaying(!state.playing));
$("slider").addEventListener("input", (event) => { setPlaying(false); show(Number(event.target.value)); });
for (const id of ["scale", "reference", "mode", "dots"]) $(id).addEventListener("change", layout);
$("mute").addEventListener("change", () => {
    if ($("mute").checked) stopSound();
    else if (state.playing) beginSound();
});
window.addEventListener("resize", layout);
$("flip").addEventListener("click", () => showReference(!$("stage").classList.contains("show-ref")));

document.addEventListener("keydown", (event) => {
    if (!state.manifest || event.target.tagName === "SELECT") return;
    if (event.code === "Space") { event.preventDefault(); setPlaying(!state.playing); }
    else if (event.code === "ArrowRight") { setPlaying(false); show(state.index + 1); }
    else if (event.code === "ArrowLeft") { setPlaying(false); show(state.index - 1); }
    else if (event.code === "Home") { setPlaying(false); show(0); }
    else if (event.code === "KeyC" && $("stage").classList.contains("toggle")) showReference(true);
});
document.addEventListener("keyup", (event) => {
    if (event.code === "KeyC" && $("stage").classList.contains("toggle")) showReference(false);
});

loadTracks();
load();
