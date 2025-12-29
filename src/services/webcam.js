/**
 * NEURONAV - Webcam & Face Detection Service
 * Microsoft Imagine Cup 2026
 * 
 * Uses face-api.js for real-time face detection and signal extraction.
 */

/* global faceapi */

const MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/';

// Detection Options
const detectionOptions = new faceapi.TinyFaceDetectorOptions({
    inputSize: 224,    // Faster than default 416
    scoreThreshold: 0.5
});

// Module State
const state = {
    isInitialized: false,
    isRunning: false,
    videoElement: null,
    canvasElement: null,
    canvasContext: null,
    detectionInterval: null,

    // Current signals
    signals: {
        faceDetected: false,
        faceConfidence: 0,
        isLookingAtScreen: true,
        lookAwayCount: 0,
        dominantExpression: 'neutral',
        expressionScores: {},
        movementLevel: 'normal',
        timeSinceLastFace: 0,
        timestamp: Date.now()
    },

    // Tracking
    previousLandmarks: null,
    lastFaceDetectedTime: Date.now(),
    lookAwayStartTime: null,
    callbacks: []
};

/**
 * Initialize webcam and load face-api models
 * @param {HTMLVideoElement} videoElement - Video element for camera feed
 * @param {HTMLCanvasElement} canvasElement - Canvas for drawing overlay
 * @returns {Promise<{success: boolean, error?: string}>}
 */
async function initWebcam(videoElement, canvasElement) {
    try {
        log("Initializing...");
        state.videoElement = videoElement;
        state.canvasElement = canvasElement;
        state.canvasContext = canvasElement.getContext('2d');

        // Load models if not already loaded
        if (!state.isInitialized) {
            await loadModels();
        }

        // Request camera stream
        const stream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: { ideal: 640 },
                height: { ideal: 480 },
                facingMode: 'user'
            }
        });
        videoElement.srcObject = stream;

        // Use a more robust check for video readiness
        return new Promise((resolve, reject) => {
            videoElement.onloadedmetadata = () => {
                videoElement.play()
                    .then(() => {
                        state.isInitialized = true;
                        log("Initialized successfully.");
                        resolve({ success: true });
                    })
                    .catch(e => reject({ success: false, error: "Play failed: " + e.message }));
            };
            videoElement.onerror = () => reject({ success: false, error: "Video error" });

            // Timeout after 10s
            setTimeout(() => reject({ success: false, error: "Camera timeout" }), 10000);
        });
    } catch (err) {
        log(`Initialization failed: ${err.message}`, "error");
        return { success: false, error: err.message };
    }
}

/**
 * Load required face-api.js models from CDN
 */
async function loadModels() {
    log("Loading models...");
    try {
        await Promise.all([
            faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
            faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
            faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL)
        ]);
        log("Models loaded.");
    } catch (err) {
        log(`Model loading failed: ${err.message}`, "error");
        throw err;
    }
}

/**
 * Start the face detection loop (every 200ms)
 */
function startDetection() {
    if (!state.isInitialized || state.isRunning) return;

    state.isRunning = true;
    state.detectionInterval = setInterval(detectFace, 200);
    log("Detection started.");
}

/**
 * Stop the face detection loop
 */
function stopDetection() {
    if (state.detectionInterval) {
        clearInterval(state.detectionInterval);
        state.detectionInterval = null;
    }
    state.isRunning = false;
    log("Detection stopped.");
}

/**
 * Single detection cycle
 */
async function detectFace() {
    if (!state.videoElement || state.videoElement.paused || state.videoElement.ended) return;

    try {
        const detection = await faceapi.detectSingleFace(state.videoElement, detectionOptions)
            .withFaceLandmarks(true)
            .withFaceExpressions();

        if (detection) {
            processFaceDetection(detection);
        } else {
            handleNoFace();
        }

        drawOverlay(detection);
        notifyCallbacks();
    } catch (err) {
        log(`Detection cycle error: ${err.message}`, "error");
    }
}

/**
 * Process face detection result and extract signals
 */
function processFaceDetection(detection) {
    const { signals } = state;
    const now = Date.now();

    signals.faceDetected = true;
    signals.faceConfidence = detection.detection.score;
    signals.timestamp = now;
    signals.timeSinceLastFace = 0;
    state.lastFaceDetectedTime = now;

    // Landmarks & Gaze
    const landmarks = detection.landmarks;
    signals.isLookingAtScreen = calculateHeadPose(landmarks);

    if (!signals.isLookingAtScreen) {
        if (!state.lookAwayStartTime) state.lookAwayStartTime = now;
        if (now - state.lookAwayStartTime > 3000) {
            signals.lookAwayCount++;
            state.lookAwayStartTime = now; // Reset to avoid double counting same lookaway
        }
    } else {
        state.lookAwayStartTime = null;
    }

    // Expressions
    signals.expressionScores = detection.expressions;
    signals.dominantExpression = getDominantExpression(detection.expressions);

    // Movement
    signals.movementLevel = calculateMovement(landmarks);
    state.previousLandmarks = landmarks;
}

/**
 * Estimate if user is looking at screen based on landmarks
 */
function calculateHeadPose(landmarks) {
    // Simple heuristic: distance between nose and horizontal eye midpoint
    const nose = landmarks.getNose()[3]; // Tip of nose
    const leftEye = landmarks.getLeftEye();
    const rightEye = landmarks.getRightEye();

    // Eye midpoints
    const leftEyeCenter = leftEye.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
    const rightEyeCenter = rightEye.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });

    const eyeMidX = (leftEyeCenter.x / 6 + rightEyeCenter.x / 6) / 2;
    const faceWidth = landmarks.getJawOutline().reduce((max, p) => Math.max(max, p.x), 0) -
        landmarks.getJawOutline().reduce((min, p) => Math.min(min, p.x), 9999);

    const deviation = Math.abs(nose.x - eyeMidX);

    // If nose is shifted more than 18% of face width, user is likely looking away
    return deviation < (faceWidth * 0.18);
}

/**
 * Calculate face movement intensity
 */
function calculateMovement(landmarks) {
    if (!state.previousLandmarks) return 'normal';

    const currentNose = landmarks.getNose()[3];
    const previousNose = state.previousLandmarks.getNose()[3];

    const dx = currentNose.x - previousNose.x;
    const dy = currentNose.y - previousNose.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance < 2) return 'still';
    if (distance > 15) return 'restless';
    return 'normal';
}

/**
 * Handle case when no face is detected
 */
function handleNoFace() {
    state.signals.faceDetected = false;
    state.signals.timeSinceLastFace = Date.now() - state.lastFaceDetectedTime;
    state.previousLandmarks = null;
}

/**
 * Get the expression with highest probability
 */
function getDominantExpression(expressions) {
    return Object.keys(expressions).reduce((a, b) => expressions[a] > expressions[b] ? a : b);
}

/**
 * Draw visual overlay on canvas for demo effect
 */
function drawOverlay(detection) {
    const ctx = state.canvasContext;
    const canvas = state.canvasElement;
    const video = state.videoElement;

    if (!ctx || !canvas) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!detection) {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.4)'; // Red semi-transparent
        ctx.font = '12px system-ui';
        ctx.fillText("SEARCHING...", 10, 20);
        return;
    }

    // Draw scaled box
    const dims = faceapi.matchDimensions(canvas, video, true);
    const resized = faceapi.resizeResults(detection, dims);
    const box = resized.detection.box;
    const color = getOverlayColor();

    // Bounding box with rounded corners effect
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const r = 8; // corner radius
    ctx.moveTo(box.x + r, box.y);
    ctx.lineTo(box.x + box.width - r, box.y);
    ctx.arcTo(box.x + box.width, box.y, box.x + box.width, box.y + r, r);
    ctx.lineTo(box.x + box.width, box.y + box.height - r);
    ctx.arcTo(box.x + box.width, box.y + box.height, box.x + box.width - r, box.y + box.height, r);
    ctx.lineTo(box.x + r, box.y + box.height);
    ctx.arcTo(box.x, box.y + box.height, box.x, box.y + box.height - r, r);
    ctx.lineTo(box.x, box.y + r);
    ctx.arcTo(box.x, box.y, box.x + r, box.y, r);
    ctx.stroke();

    // Landmarks
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    resized.landmarks.positions.forEach(p => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.5, 0, Math.PI * 2);
        ctx.fill();
    });

    // Expression Badge
    const label = `${state.signals.dominantExpression.toUpperCase()} (${Math.round(state.signals.faceConfidence * 100)}%)`;
    ctx.font = 'bold 10px system-ui';
    const textWidth = ctx.measureText(label).width;
    ctx.fillStyle = color;
    ctx.fillRect(box.x, box.y - 20, textWidth + 10, 20);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, box.x + 5, box.y - 6);

    // Scanning effect lines
    const scanPos = (Date.now() % 2000) / 2000;
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.1 + Math.sin(scanPos * Math.PI) * 0.2})`;
    ctx.beginPath();
    ctx.moveTo(box.x, box.y + (box.height * scanPos));
    ctx.lineTo(box.x + box.width, box.y + (box.height * scanPos));
    ctx.stroke();
}

/**
 * Get overlay color based on current signals
 */
function getOverlayColor() {
    const { signals } = state;
    if (!signals.isLookingAtScreen) return '#f59e0b'; // Amber
    if (['sad', 'angry', 'fearful'].includes(signals.dominantExpression)) return '#ef4444'; // Red
    if (signals.faceConfidence > 0.8) return '#22c55e'; // Green
    return '#3b82f6'; // Blue
}

/**
 * Get current snapshot of engagement signals
 */
function getEngagementSignals() {
    return { ...state.signals };
}

/**
 * Register callback for signal updates
 */
function onSignalUpdate(callback) {
    state.callbacks.push(callback);
}

/**
 * Notify all registered callbacks with current signals
 */
function notifyCallbacks() {
    const currentSignals = getEngagementSignals();
    state.callbacks.forEach(cb => cb(currentSignals));
}

function log(msg, type = "info") {
    const prefix = "[NeuroNav:Webcam]";
    if (type === "error") {
        console.error(`${prefix} ${msg}`);
    } else {
        console.log(`${prefix} ${msg}`);
    }
}

export {
    initWebcam,
    loadModels,
    startDetection,
    stopDetection,
    getEngagementSignals,
    onSignalUpdate
};
