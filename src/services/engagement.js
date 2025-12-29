/**
 * NEURONAV - Smart Engagement Scoring Engine
 * Microsoft Imagine Cup 2026
 * 
 * Transforms raw webcam signals into meaningful engagement scores
 * with real-time content adaptation recommendations for neurodivergent learners.
 */

// ═══════════════════════════════════════════════════════════════════════════
// CONFIGURATION
// ═══════════════════════════════════════════════════════════════════════════

const WEIGHTS = {
    attention: 0.40,
    emotion: 0.35,
    stability: 0.25
};

const THRESHOLDS = {
    engaged: 70,
    struggling: 40
    // Below 40 = overloaded
};

const TIMING = {
    calibrationDuration: 10000,     // 10 seconds
    stateChangeDelay: 2000,         // 2 seconds at new level before state changes
    lookAwayWindow: 30000,          // 30 second window for look-away counting
    stillnessThreshold: 30000,      // 30 seconds of stillness = concern
    maxScoreChangePerSecond: 10,    // Smoothing limit
    historyWindow: 60000            // 60 seconds of history
};

const SMOOTHING = {
    factor: 0.15,                   // Lower = smoother transitions
    minFramesForChange: 3           // Ignore single-frame anomalies
};

// ═══════════════════════════════════════════════════════════════════════════
// MODULE STATE
// ═══════════════════════════════════════════════════════════════════════════

const state = {
    isInitialized: false,
    isCalibrating: true,
    calibrationStartTime: null,

    // Current engagement
    currentScore: 100,
    rawScore: 100,
    currentState: 'calibrating',
    previousState: 'calibrating',
    stateStartTime: Date.now(),
    potentialNewState: null,
    potentialStateStartTime: null,

    // Baseline (set during calibration)
    baseline: {
        averageScore: 85,
        typicalMovement: 'normal',
        attentionSpan: 30000
    },
    calibrationSamples: [],

    // History tracking
    history: [],
    maxHistoryLength: 300,          // 60 sec at ~5 updates/sec

    // Trend tracking
    trend: 'stable',
    trendStrength: 0,

    // Recommendation tracking
    lastRecommendation: 'none',
    lastRecommendationTime: 0,
    recommendationCooldown: 30000,

    // Factor scores (0-100 each)
    factors: {
        attention: 100,
        emotion: 100,
        stability: 100
    },

    // Trigger tracking
    currentTriggers: [],

    // Look-away tracking
    lookAwayEvents: [],
    lastLookingState: true,

    // Stillness tracking
    stillnessStartTime: null,
    lastMovementLevel: 'normal',

    // Timing
    lastUpdateTime: Date.now(),

    // Debug
    debugMode: false,
    lastDebugInfo: null
};

// ═══════════════════════════════════════════════════════════════════════════
// INITIALIZATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Initialize/reset engagement tracking
 * Call at session start or to reset
 */
function initEngagement() {
    state.isInitialized = true;
    state.isCalibrating = true;
    state.calibrationStartTime = Date.now();
    state.calibrationSamples = [];

    state.currentScore = 100;
    state.rawScore = 100;
    state.currentState = 'calibrating';
    state.previousState = 'calibrating';
    state.stateStartTime = Date.now();
    state.potentialNewState = null;
    state.potentialStateStartTime = null;

    state.baseline = {
        averageScore: 85,
        typicalMovement: 'normal',
        attentionSpan: 30000
    };

    state.history = [];
    state.trend = 'stable';
    state.trendStrength = 0;

    state.lastRecommendation = 'none';
    state.lastRecommendationTime = 0;

    state.factors = { attention: 100, emotion: 100, stability: 100 };
    state.currentTriggers = [];

    state.lookAwayEvents = [];
    state.lastLookingState = true;
    state.stillnessStartTime = null;
    state.lastMovementLevel = 'normal';
    state.lastUpdateTime = Date.now();

    log("Initialized, calibrating...");
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN PROCESSING
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Main processing function - call with each webcam update
 * @param {object} signals - Raw signals from webcam.js
 * @returns {object} Full engagement state
 */
function processSignals(signals) {
    if (!state.isInitialized) {
        initEngagement();
    }

    const now = Date.now();
    state.currentTriggers = [];

    // === STEP 1: Calibration ===
    if (state.isCalibrating) {
        runCalibration(signals);
        if (state.isCalibrating) {
            // Still calibrating, return early state
            return getEngagementState();
        }
    }

    // === STEP 2: Track look-away events ===
    trackLookAway(signals, now);

    // === STEP 3: Track stillness ===
    trackStillness(signals, now);

    // === STEP 4: Calculate factor scores ===
    state.factors.attention = calculateAttentionScore(signals);
    state.factors.emotion = calculateEmotionScore(signals);
    state.factors.stability = calculateStabilityScore(signals);

    // === STEP 5: Combine with weights ===
    const rawScore =
        (state.factors.attention * WEIGHTS.attention) +
        (state.factors.emotion * WEIGHTS.emotion) +
        (state.factors.stability * WEIGHTS.stability);

    state.rawScore = Math.round(rawScore);

    // === STEP 6: Apply smoothing ===
    const smoothedScore = applySmoothingAndUpdate(rawScore, now);

    // === STEP 7: Update history ===
    updateHistory(smoothedScore, now);

    // === STEP 8: Calculate trend ===
    calculateTrend();

    // === STEP 9: Determine state (with debouncing) ===
    determineState(smoothedScore, now);

    // === STEP 10: Generate recommendation ===
    const recommendation = generateRecommendation(now);
    state.lastRecommendation = recommendation;

    // === STEP 11: Update timing ===
    state.lastUpdateTime = now;

    // === STEP 12: Debug logging ===
    if (state.debugMode) {
        logDebug();
    }

    return getEngagementState();
}

// ═══════════════════════════════════════════════════════════════════════════
// ATTENTION SCORING
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Calculate attention component (0-100)
 * Weights: Face presence, confidence, gaze direction, patterns
 */
function calculateAttentionScore(signals) {
    let score = 50;  // Neutral baseline

    // Face detection (+40 base)
    if (signals.faceDetected) {
        score += 40;

        // High confidence bonus (+10)
        if (signals.faceConfidence > 0.8) {
            score += 10;
        }

        // Gaze direction
        if (signals.isLookingAtScreen) {
            score += 20;
        } else {
            score -= 30;
            state.currentTriggers.push('looking_away');
        }
    } else {
        // No face detected
        if (signals.timeSinceLastFace > 10000) {
            score -= 85; // Drop to 0 baseline
            state.currentTriggers.push('face_not_detected_long');
        } else if (signals.timeSinceLastFace > 5000) {
            score -= 60;
        } else if (signals.timeSinceLastFace > 2000) {
            score -= 40;
            state.currentTriggers.push('face_not_detected');
        } else {
            // Brief absence, less penalty
            score -= 15;
        }
    }

    // Pattern: Frequent look-aways (3+ in 30 sec)
    const recentLookAways = countRecentLookAways();
    if (recentLookAways >= 3) {
        score -= 20;
        state.currentTriggers.push('frequent_look_aways');
    }

    return clamp(score, 0, 100);
}

// ═══════════════════════════════════════════════════════════════════════════
// EMOTION SCORING
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Calculate emotion component (0-100)
 * Maps facial expressions to engagement levels
 */
function calculateEmotionScore(signals) {
    let score = 70;  // Neutral baseline (slightly positive)

    if (!signals.faceDetected || !signals.dominantExpression) {
        // If face is gone, emotion score should decline to prevent high floor
        const absenceTime = signals.timeSinceLastFace || 0;
        if (absenceTime > 10000) return 15;
        if (absenceTime > 5000) return 30;
        if (absenceTime > 2000) return 50;
        return score; // Default baseline 70
    }

    // Expression modifiers
    const modifiers = {
        neutral: 0,
        happy: 25,
        surprised: 10,
        sad: -30,
        angry: -35,
        disgusted: -25,
        fearful: -20
    };

    const expression = signals.dominantExpression.toLowerCase();
    const modifier = modifiers[expression] || 0;
    score += modifier;

    // Track negative emotion triggers
    if (['sad', 'angry', 'fearful'].includes(expression)) {
        state.currentTriggers.push(`${expression}_expression`);
    }

    // Optional: Weighted calculation using expressionScores
    if (signals.expressionScores) {
        const scores = signals.expressionScores;

        // Boost if happy with high confidence
        if (scores.happy > 0.5) {
            score += 10;
            state.currentTriggers.push('strong_positive_emotion');
        }

        // Extra penalty if strongly negative
        if (scores.angry > 0.6 || scores.sad > 0.6) {
            score -= 10;
            state.currentTriggers.push('strong_negative_emotion');
        }
    }

    return clamp(score, 0, 100);
}

// ═══════════════════════════════════════════════════════════════════════════
// STABILITY SCORING
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Calculate stability/movement component (0-100)
 * Assesses focus through physical stillness patterns
 */
function calculateStabilityScore(signals) {
    let score = 75;  // Baseline

    if (!signals.faceDetected) {
        // Drop stability score over time if face is missing
        const absenceTime = signals.timeSinceLastFace || 0;
        if (absenceTime > 10000) return 10;
        if (absenceTime > 5000) return 25;
        if (absenceTime > 2000) return 45;
        return 60;
    }

    const movement = signals.movementLevel || 'normal';

    switch (movement) {
        case 'normal':
            score += 15;
            break;

        case 'still':
            const stillnessDuration = getStillnessDuration();
            if (stillnessDuration > TIMING.stillnessThreshold) {
                // Prolonged stillness = possibly zoned out
                score -= 20;
                state.currentTriggers.push('prolonged_stillness');
            } else {
                // Brief stillness is fine
                score += 5;
            }
            break;

        case 'restless':
            score -= 25;
            state.currentTriggers.push('restless_movement');
            break;
    }

    // Trend bonus: Consistent engagement over time
    if (state.trend === 'improving' && state.trendStrength > 0.3) {
        score += 10;
    } else if (state.trend === 'declining' && state.trendStrength > 0.3) {
        score -= 5;
    }

    return clamp(score, 0, 100);
}

// ═══════════════════════════════════════════════════════════════════════════
// SMOOTHING & HISTORY
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Smooth score changes to prevent jitter
 * Uses exponential smoothing with rate limiting
 */
function applySmoothingAndUpdate(rawScore, now) {
    const deltaTime = now - state.lastUpdateTime;
    const maxDelta = TIMING.maxScoreChangePerSecond * (deltaTime / 1000);

    // Exponential smoothing toward target
    let targetDelta = (rawScore - state.currentScore) * SMOOTHING.factor;

    // Rate limiting
    targetDelta = clamp(targetDelta, -maxDelta, maxDelta);

    state.currentScore = clamp(
        state.currentScore + targetDelta,
        0,
        100
    );

    return Math.round(state.currentScore);
}

/**
 * Add score to history, maintain rolling window
 */
function updateHistory(score, timestamp) {
    state.history.push({ score, timestamp });

    // Remove entries older than 60 seconds
    const cutoff = timestamp - TIMING.historyWindow;
    state.history = state.history.filter(h => h.timestamp > cutoff);

    // Also enforce max length
    if (state.history.length > state.maxHistoryLength) {
        state.history = state.history.slice(-state.maxHistoryLength);
    }
}

/**
 * Calculate engagement trend (improving/declining/stable)
 */
function calculateTrend() {
    if (state.history.length < 20) {
        state.trend = 'stable';
        state.trendStrength = 0;
        return;
    }

    const now = Date.now();

    // Recent scores (last 10 seconds)
    const recentCutoff = now - 10000;
    const recentScores = state.history
        .filter(h => h.timestamp > recentCutoff)
        .map(h => h.score);

    // Older scores (10-20 seconds ago)
    const olderStart = now - 20000;
    const olderEnd = now - 10000;
    const olderScores = state.history
        .filter(h => h.timestamp > olderStart && h.timestamp <= olderEnd)
        .map(h => h.score);

    if (recentScores.length < 5 || olderScores.length < 5) {
        state.trend = 'stable';
        state.trendStrength = 0;
        return;
    }

    const recentAvg = average(recentScores);
    const olderAvg = average(olderScores);
    const diff = recentAvg - olderAvg;

    if (diff > 5) {
        state.trend = 'improving';
        state.trendStrength = Math.min(diff / 20, 1);
    } else if (diff < -5) {
        state.trend = 'declining';
        state.trendStrength = Math.min(Math.abs(diff) / 20, 1);
    } else {
        state.trend = 'stable';
        state.trendStrength = 0;
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// STATE MACHINE
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Determine engagement state with debouncing
 * Prevents rapid state oscillations
 */
function determineState(score, now) {
    // Calculate what state the score indicates
    let indicatedState;
    if (score >= THRESHOLDS.engaged) {
        indicatedState = 'engaged';
    } else if (score >= THRESHOLDS.struggling) {
        indicatedState = 'struggling';
    } else {
        indicatedState = 'overloaded';
    }

    // If same as current state, reset potential transition
    if (indicatedState === state.currentState) {
        state.potentialNewState = null;
        state.potentialStateStartTime = null;
        return;
    }

    // Different state indicated
    if (state.potentialNewState !== indicatedState) {
        // Start tracking new potential state
        state.potentialNewState = indicatedState;
        state.potentialStateStartTime = now;
        return;
    }

    // Same potential state, check if enough time has passed
    const timeAtPotentialState = now - state.potentialStateStartTime;
    if (timeAtPotentialState >= TIMING.stateChangeDelay) {
        // Commit to state change
        state.previousState = state.currentState;
        state.currentState = indicatedState;
        state.stateStartTime = now;
        state.potentialNewState = null;
        state.potentialStateStartTime = null;

        log(`State: ${state.previousState} → ${state.currentState} (score: ${score})`);
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// RECOMMENDATION ENGINE
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Generate adaptation recommendation based on state and factors
 */
function generateRecommendation(now) {
    // No recommendation during calibration or when engaged
    if (state.isCalibrating || state.currentState === 'engaged') {
        return 'none';
    }

    // Check cooldown (don't spam recommendations)
    const timeSinceLastRec = now - state.lastRecommendationTime;
    if (state.lastRecommendation !== 'none' && timeSinceLastRec < state.recommendationCooldown) {
        return state.lastRecommendation;  // Keep previous recommendation active
    }

    let recommendation = 'none';

    if (state.currentState === 'struggling') {
        // Check primary cause
        if (state.factors.emotion < 50) {
            // Emotional struggle (sad, angry, frustrated)
            recommendation = 'simplify';
            state.currentTriggers.push('recommend_simplify');
        } else if (state.factors.attention < 50) {
            // Attention issue (looking away, distracted)
            recommendation = 'chunk';
            state.currentTriggers.push('recommend_chunk');
        } else {
            // Default for struggling
            recommendation = 'simplify';
        }
    } else if (state.currentState === 'overloaded') {
        const timeInState = now - state.stateStartTime;

        if (timeInState > 60000) {
            // Overloaded for more than 60 seconds
            recommendation = 'break';
            state.currentTriggers.push('recommend_break');
        } else if (state.factors.attention < 30) {
            // Severely low attention
            recommendation = 'audio';
            state.currentTriggers.push('recommend_audio');
        } else {
            recommendation = 'chunk';
            state.currentTriggers.push('recommend_chunk');
        }
    }

    // Update tracking if recommendation changed
    if (recommendation !== 'none' && recommendation !== state.lastRecommendation) {
        state.lastRecommendationTime = now;
        log(`Recommendation: ${recommendation}`);
    }

    return recommendation;
}

// ═══════════════════════════════════════════════════════════════════════════
// CALIBRATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Run calibration logic during initial period
 * Establishes personalized baseline
 */
function runCalibration(signals) {
    const now = Date.now();
    const elapsed = now - state.calibrationStartTime;

    // Collect sample
    if (signals.faceDetected) {
        state.calibrationSamples.push({
            movementLevel: signals.movementLevel,
            isLookingAtScreen: signals.isLookingAtScreen,
            faceConfidence: signals.faceConfidence,
            dominantExpression: signals.dominantExpression,
            timestamp: now
        });
    }

    // Check if calibration period complete
    if (elapsed >= TIMING.calibrationDuration) {
        finishCalibration();
    }
}

/**
 * Complete calibration and set baseline
 */
function finishCalibration() {
    const samples = state.calibrationSamples;

    if (samples.length >= 10) {
        // Calculate baseline movement
        const movementCounts = { still: 0, normal: 0, restless: 0 };
        samples.forEach(s => {
            movementCounts[s.movementLevel] = (movementCounts[s.movementLevel] || 0) + 1;
        });
        state.baseline.typicalMovement = Object.keys(movementCounts)
            .reduce((a, b) => movementCounts[a] > movementCounts[b] ? a : b);

        // Calculate average face confidence
        const avgConfidence = average(samples.map(s => s.faceConfidence));
        state.baseline.averageScore = Math.round(avgConfidence * 100);

        log(`Calibration complete. Baseline: movement=${state.baseline.typicalMovement}, score=${state.baseline.averageScore}`);
    } else {
        log("Calibration complete (insufficient samples, using defaults).");
    }

    state.isCalibrating = false;
    state.currentState = 'engaged';
    state.stateStartTime = Date.now();
}

// ═══════════════════════════════════════════════════════════════════════════
// TRACKING HELPERS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Track look-away events for pattern detection
 */
function trackLookAway(signals, now) {
    // Detect transition from looking → not looking
    if (state.lastLookingState && !signals.isLookingAtScreen && signals.faceDetected) {
        state.lookAwayEvents.push(now);
    }
    state.lastLookingState = signals.isLookingAtScreen;

    // Clean old events (keep only last 30 seconds)
    const cutoff = now - TIMING.lookAwayWindow;
    state.lookAwayEvents = state.lookAwayEvents.filter(t => t > cutoff);
}

/**
 * Track stillness duration
 */
function trackStillness(signals, now) {
    if (signals.movementLevel === 'still') {
        if (state.lastMovementLevel !== 'still') {
            // Just became still
            state.stillnessStartTime = now;
        }
    } else {
        // Not still anymore
        state.stillnessStartTime = null;
    }
    state.lastMovementLevel = signals.movementLevel;
}

/**
 * Count look-away events in tracking window
 */
function countRecentLookAways() {
    const cutoff = Date.now() - TIMING.lookAwayWindow;
    return state.lookAwayEvents.filter(t => t > cutoff).length;
}

/**
 * Get current stillness duration in ms
 */
function getStillnessDuration() {
    if (!state.stillnessStartTime) return 0;
    return Date.now() - state.stillnessStartTime;
}

/**
 * Calculate confidence in current assessment (0-1)
 */
function calculateConfidence() {
    let confidence = 0.5;  // Base confidence

    // More history = higher confidence
    if (state.history.length > 50) confidence += 0.2;
    else if (state.history.length > 20) confidence += 0.1;

    // Stable trend = higher confidence
    if (state.trend === 'stable') confidence += 0.1;

    // Recent face detection = higher confidence
    const recentHistory = state.history.slice(-10);
    if (recentHistory.length > 0) {
        const avgRecentScore = average(recentHistory.map(h => h.score));
        const variance = calculateVariance(recentHistory.map(h => h.score));
        if (variance < 100) confidence += 0.1;  // Low variance = consistent
    }

    // Calibration complete = higher confidence
    if (!state.isCalibrating) confidence += 0.1;

    return clamp(confidence, 0, 1);
}

// ═══════════════════════════════════════════════════════════════════════════
// PUBLIC API
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Get current engagement state snapshot
 * @returns {object} Complete engagement state
 */
function getEngagementState() {
    return {
        score: Math.round(state.currentScore),
        state: state.currentState,
        confidence: calculateConfidence(),
        factors: { ...state.factors },
        triggers: [...state.currentTriggers],
        recommendation: state.lastRecommendation,
        trend: state.trend,
        trendStrength: state.trendStrength,
        isCalibrating: state.isCalibrating,
        timestamp: Date.now()
    };
}

/**
 * Get score history for visualization
 * @returns {Array} Last 60 seconds of {score, timestamp}
 */
function getHistory() {
    return [...state.history];
}

/**
 * Enable/disable debug mode
 * @param {boolean} enabled
 */
function setDebugMode(enabled) {
    state.debugMode = enabled;
    log(`Debug mode: ${enabled ? 'ON' : 'OFF'}`);
}

/**
 * Get detailed debug information
 * @returns {object} Internal state details for debugging
 */
function getDebugInfo() {
    return {
        rawScore: state.rawScore,
        smoothedScore: Math.round(state.currentScore),
        rawFactors: { ...state.factors },
        weights: { ...WEIGHTS },
        thresholds: { ...THRESHOLDS },
        triggers: [...state.currentTriggers],
        lookAwayCount: countRecentLookAways(),
        stillnessDuration: getStillnessDuration(),
        historyLength: state.history.length,
        trend: state.trend,
        trendStrength: state.trendStrength,
        stateTransition: {
            current: state.currentState,
            potential: state.potentialNewState,
            timeAtPotential: state.potentialStateStartTime
                ? Date.now() - state.potentialStateStartTime
                : 0
        },
        calibration: {
            isCalibrating: state.isCalibrating,
            samplesCollected: state.calibrationSamples.length,
            baseline: { ...state.baseline }
        },
        recommendation: {
            current: state.lastRecommendation,
            cooldownRemaining: Math.max(
                0,
                state.recommendationCooldown - (Date.now() - state.lastRecommendationTime)
            )
        }
    };
}

// ═══════════════════════════════════════════════════════════════════════════
// UTILITY FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════

function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
}

function average(arr) {
    if (arr.length === 0) return 0;
    return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function calculateVariance(arr) {
    if (arr.length === 0) return 0;
    const avg = average(arr);
    return arr.reduce((sum, val) => sum + Math.pow(val - avg, 2), 0) / arr.length;
}

function log(msg, type = "info") {
    const prefix = "[NeuroNav:Engagement]";
    if (type === "error") {
        console.error(`${prefix} ${msg}`);
    } else {
        console.log(`${prefix} ${msg}`);
    }
}

function logDebug() {
    const debug = getDebugInfo();
    console.table({
        'Raw Score': debug.rawScore,
        'Smoothed': debug.smoothedScore,
        'State': debug.stateTransition.current,
        'Attention': debug.rawFactors.attention,
        'Emotion': debug.rawFactors.emotion,
        'Stability': debug.rawFactors.stability,
        'Trend': `${debug.trend} (${(debug.trendStrength * 100).toFixed(0)}%)`,
        'Look-aways': debug.lookAwayCount,
        'Recommendation': debug.recommendation.current
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// EXPORTS
// ═══════════════════════════════════════════════════════════════════════════

export {
    initEngagement,
    processSignals,
    getEngagementState,
    getHistory,
    setDebugMode,
    getDebugInfo
};
