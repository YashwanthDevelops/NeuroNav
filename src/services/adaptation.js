/**
 * NEURONAV - Content Adaptation Engine
 * Microsoft Imagine Cup 2026
 * 
 * Orchestrates educational content adaptations based on student engagement.
 * Decides when to simplify, chunk, or suggest breaks to optimize learning.
 */

import { simplifyText, chunkText, generateEncouragement } from './ai.js';

// ═══════════════════════════════════════════════════════════════════════════
// MODULE STATE
// ═══════════════════════════════════════════════════════════════════════════

const state = {
    currentAdaptation: 'none',
    adaptationStartTime: null,

    originalContent: null,
    adaptedContent: null,

    chunkState: {
        chunks: [],
        currentIndex: 0,
        total: 0
    },

    isLocked: false,
    lastAdaptationChange: 0,
    cooldownPeriod: 30000, // 30 seconds

    overloadStartTime: null,
    breakThreshold: 60000, // 60 seconds

    isLoading: false,
    lastKnownScore: 100
};

// ═══════════════════════════════════════════════════════════════════════════
// INITIALIZATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Reset adaptation state to defaults
 */
function initAdaptation() {
    state.currentAdaptation = 'none';
    state.adaptationStartTime = null;
    state.originalContent = null;
    state.adaptedContent = null;
    state.chunkState = { chunks: [], currentIndex: 0, total: 0 };
    state.isLocked = false;
    state.lastAdaptationChange = 0;
    state.overloadStartTime = null;
    state.isLoading = false;
    state.lastKnownScore = 100;

    log("Initialized and ready.");
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN ENGINE LOGIC
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Process new engagement state and decide on adaptation
 * @param {object} engagementState - From engagement.js
 * @param {string} content - Current lesson content
 */
async function processEngagementState(engagementState, content) {
    if (state.isLoading) return getAdaptationState();

    const now = Date.now();
    const { score, state: engState, triggers } = engagementState;

    // Store original content on first call
    if (!state.originalContent) {
        state.originalContent = content;
    }

    // Handle overload timer
    if (engState === 'overloaded') {
        if (!state.overloadStartTime) state.overloadStartTime = now;
    } else {
        state.overloadStartTime = null;
    }

    // Check if we should even consider a change
    if (!shouldAdapt(engagementState)) {
        state.lastKnownScore = score;
        return getAdaptationState();
    }

    // Select the best adaptation
    const targetType = selectAdaptation(engagementState);

    // Apply if different from current
    if (targetType !== state.currentAdaptation) {
        await applyAdaptation(targetType, state.originalContent);
    }

    state.lastKnownScore = score;
    return getAdaptationState();
}

/**
 * Determine if an adaptation change is allowed/warranted
 */
function shouldAdapt(engagementState) {
    if (state.isLocked) return false;

    const now = Date.now();
    const timeSinceLastChange = now - state.lastAdaptationChange;

    // URGENCY OVERRIDE: If score drops > 20 points suddenly, bypass cooldown
    const scoreDrop = state.lastKnownScore - engagementState.score;
    if (scoreDrop > 20) {
        log("Urgent engagement drop detected. Bypassing cooldown.");
        return true;
    }

    // Respect normal cooldown
    if (timeSinceLastChange < state.cooldownPeriod) return false;

    // Only adapt if state indicates need (engaged -> something else OR vice versa)
    if (engagementState.state === 'engaged' && state.currentAdaptation === 'none') return false;

    return true;
}

/**
 * Choose the best adaptation type based on signals
 */
function selectAdaptation(engagementState) {
    const { score, state: engState, triggers } = engagementState;
    const now = Date.now();

    if (score >= 70) return 'none';

    // Overloaded logic
    if (engState === 'overloaded') {
        const overloadDuration = state.overloadStartTime ? (now - state.overloadStartTime) : 0;
        if (overloadDuration >= state.breakThreshold) {
            return 'break';
        }
        return 'chunked';
    }

    // Struggling logic (40-69)
    if (triggers.includes('emotion_sad') || triggers.includes('emotion_angry') || triggers.includes('emotion_fearful')) {
        return 'simplified';
    }

    if (triggers.includes('looking_away') || triggers.includes('frequent_look_aways')) {
        return 'chunked';
    }

    // Default progression: simplified -> chunked
    if (state.currentAdaptation === 'simplified') return 'chunked';
    return 'simplified';
}

// ═══════════════════════════════════════════════════════════════════════════
// ADAPTATION EXECUTION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Apply a specific adaptation type
 * @param {string} type - 'none'|'simplified'|'chunked'|'break'
 * @param {string|object} content - Raw content or section object to adapt
 */
async function applyAdaptation(type, content) {
    if (state.isLoading) return;

    // Validation: ensure we have a string for AI processing
    let textToProcess = content;
    if (content && typeof content === 'object') {
        textToProcess = content.content || '';
    }

    if (type !== 'none' && (!textToProcess || typeof textToProcess !== 'string')) {
        log(`No valid content string to adapt (type: ${typeof textToProcess})`, "error");
        return;
    }

    log(`Switching adaptation: ${state.currentAdaptation} → ${type}`);
    state.isLoading = true;

    try {
        switch (type) {
            case 'none':
                await handleRevert();
                break;
            case 'simplified':
                await applySimplification(textToProcess);
                break;
            case 'chunked':
                await applyChunking(textToProcess);
                break;
            case 'break':
                await handleBreak();
                break;
        }

        state.currentAdaptation = type;
        state.adaptationStartTime = Date.now();
        state.lastAdaptationChange = Date.now();
    } catch (err) {
        log(`Failed to apply ${type}: ${err.message}`, "error");
    } finally {
        state.isLoading = false;
    }
}

async function applySimplification(content) {
    log("Generating simplified version...");
    const simplified = await simplifyText(content, 12);
    state.adaptedContent = simplified;
}

async function applyChunking(content) {
    log("Generating chunked version...");
    const chunks = await chunkText(content, 35);
    state.chunkState = {
        chunks: chunks,
        currentIndex: 0,
        total: chunks.length
    };
    state.adaptedContent = chunks[0];
}

async function handleBreak() {
    log("Triggering break recommendation...");
    const encouragement = await generateEncouragement('taking_break');
    state.adaptedContent = encouragement;
}

async function handleRevert() {
    state.adaptedContent = null;
    state.chunkState = { chunks: [], currentIndex: 0, total: 0 };
    state.isLocked = false;
}

// ═══════════════════════════════════════════════════════════════════════════
// CHUNK NAVIGATION
// ═══════════════════════════════════════════════════════════════════════════

function nextChunk() {
    if (state.currentAdaptation !== 'chunked') return null;

    if (state.chunkState.currentIndex < state.chunkState.total - 1) {
        state.chunkState.currentIndex++;
        state.adaptedContent = state.chunkState.chunks[state.chunkState.currentIndex];
        return state.adaptedContent;
    }
    return null;
}

function previousChunk() {
    if (state.currentAdaptation !== 'chunked') return null;

    if (state.chunkState.currentIndex > 0) {
        state.chunkState.currentIndex--;
        state.adaptedContent = state.chunkState.chunks[state.chunkState.currentIndex];
        return state.adaptedContent;
    }
    return null;
}

// ═══════════════════════════════════════════════════════════════════════════
// PUBLIC API
// ═══════════════════════════════════════════════════════════════════════════

function revertToOriginal() {
    log("Manual revert to original.");
    state.currentAdaptation = 'none';
    state.adaptedContent = null;
    state.isLocked = false;
    state.lastAdaptationChange = Date.now();
    return state.originalContent;
}

function lockAdaptation() {
    state.isLocked = true;
    log("Adaptation locked by user.");
}

function unlockAdaptation() {
    state.isLocked = false;
    log("Adaptation unlocked.");
}

function getAdaptationState() {
    return {
        type: state.currentAdaptation,
        content: state.adaptedContent || state.originalContent,
        isLocked: state.isLocked,
        isLoading: state.isLoading,
        chunkState: state.currentAdaptation === 'chunked' ? {
            current: state.chunkState.currentIndex + 1,
            total: state.chunkState.total
        } : null
    };
}

// ═════════════════════════════════════════════════════════════
// LOGGING
// ═════════════════════════════════════════════════════════════

function log(msg, type = "info") {
    const prefix = "[NeuroNav:Adaptation]";
    if (type === "error") {
        console.error(`${prefix} ${msg}`);
    } else {
        console.log(`${prefix} ${msg}`);
    }
}

export {
    initAdaptation,
    processEngagementState,
    applyAdaptation,
    revertToOriginal,
    getAdaptationState,
    nextChunk,
    previousChunk,
    lockAdaptation,
    unlockAdaptation
};
