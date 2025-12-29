/**
 * NEURONAV – Main Orchestrator
 * Microsoft Imagine Cup 2026
 * 
 * Central hub for wiring webcam signals, engagement scoring, 
 * AI-driven content adaptation, and the learning user interface.
 */

import { initWebcam, startDetection, stopDetection, onSignalUpdate } from './services/webcam.js';
import { initEngagement, processSignals, getEngagementState, setDebugMode } from './services/engagement.js';
import {
    initAdaptation, processEngagementState, getAdaptationState,
    nextChunk, previousChunk, revertToOriginal
} from './services/adaptation.js';
import { initAI } from './services/ai.js';

// ═══════════════════════════════════════════════════════════════════════════
// CONFIGURATION & STATE
// ═══════════════════════════════════════════════════════════════════════════

// TODO: Move to environment variable for production
const GEMINI_API_KEY = 'YOUR_API_KEY_HERE';

const state = {
    isRunning: false,
    isLoading: false,

    // Content State
    lessons: [],
    currentLessonIndex: 0,
    currentSectionIndex: 0,

    // Engagement Mirror (for UI sync)
    engagementScore: 100,
    engagementState: 'engaged',

    // Audio State
    isSpeaking: false
};

// DOM Element cache
let elements = {};

// ═══════════════════════════════════════════════════════════════════════════
// INITIALIZATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Bootstraps the application on page load.
 * Prefetches data and initializes core AI services.
 */
async function init() {
    log("Initializing NeuroNav AI...");

    // 1. Cache DOM Elements
    elements = {
        permissionScreen: document.getElementById('permission-screen'),
        startBtn: document.getElementById('start-btn'),
        learningScreen: document.getElementById('learning-screen'),
        lessonTitle: document.getElementById('lesson-title'),

        // Engagement HUD
        engagementIndicator: document.getElementById('engagement-indicator'),
        engagementMeter: document.getElementById('engagement-meter'),
        engagementScore: document.getElementById('engagement-score'),
        statusText: document.getElementById('status-text'),

        // Content Area
        contentArea: document.getElementById('content-area'),
        originalContent: document.getElementById('original-content'),
        adaptedContent: document.getElementById('adapted-content'),
        adaptedBody: document.querySelector('.adapted-body'),
        adaptationBadge: document.getElementById('adaptation-badge'),
        showOriginalBtn: document.getElementById('show-original-btn'),

        // Navigation & Controls
        audioBtn: document.getElementById('audio-btn'),
        prevSectionBtn: document.getElementById('prev-section-btn'),
        nextSectionBtn: document.getElementById('next-section-btn'),

        // Chunk Navigation
        chunkNav: document.getElementById('chunk-nav'),
        prevChunkBtn: document.getElementById('prev-chunk-btn'),
        nextChunkBtn: document.getElementById('next-chunk-btn'),
        chunkCounter: document.getElementById('chunk-counter'),

        // Webcam
        webcamVideo: document.getElementById('webcam-video'),
        faceCanvas: document.getElementById('face-canvas'),

        // Overlays
        breakBanner: document.getElementById('break-banner'),
        dismissBreakBtn: document.getElementById('dismiss-break-btn'),
        startBreakBtn: document.getElementById('start-break-btn')
    };

    // 2. Setup Event Listeners
    setupEventListeners();

    // 3. Initialize AI Service
    try {
        initAI(GEMINI_API_KEY);
    } catch (err) {
        log("Gemini API initialization failed. Using local fallbacks.", "warn");
    }

    // 4. Fetch Lesson Content
    try {
        const response = await fetch('./src/content/lessons.json');
        const data = await response.json();
        state.lessons = data.lessons;
        log(`${state.lessons.length} lessons loaded.`);
    } catch (err) {
        log("Failed to load lessons.json. UI will be limited.", "error");
        alert("Educational content could not be loaded. Please check your connection.");
    }

    // 5. Pre-load Face Models
    try {
        if (elements.startBtn) {
            elements.startBtn.disabled = true;
            elements.startBtn.textContent = "Loading AI Models...";
        }

        // Import loadModels from webcam to ensure it's ready
        const { loadModels } = await import('./services/webcam.js');
        await loadModels();

        if (elements.startBtn) {
            elements.startBtn.disabled = false;
            elements.startBtn.textContent = "Enable Camera & Start Learning";
        }
        log("AI models ready.");
    } catch (err) {
        log("Model loading failed: " + err.message, "error");
        if (elements.startBtn) {
            elements.startBtn.disabled = false;
            elements.startBtn.textContent = "Retry Loading Models";
        }
    }
}

/**
 * Binds DOM events to handler functions.
 */
function setupEventListeners() {
    // Core Flow
    if (elements.startBtn) elements.startBtn.addEventListener('click', handleStart);
    if (elements.showOriginalBtn) elements.showOriginalBtn.addEventListener('click', handleRevertAdaptation);

    // Navigation
    if (elements.prevSectionBtn) elements.prevSectionBtn.addEventListener('click', () => handleSectionNavigation('prev'));
    if (elements.nextSectionBtn) elements.nextSectionBtn.addEventListener('click', () => handleSectionNavigation('next'));

    // Chunk Controls
    if (elements.prevChunkBtn) elements.prevChunkBtn.addEventListener('click', () => handleChunkNavigation('prev'));
    if (elements.nextChunkBtn) elements.nextChunkBtn.addEventListener('click', () => handleChunkNavigation('next'));

    // Media & Interactivity
    if (elements.audioBtn) elements.audioBtn.addEventListener('click', handleAudioToggle);
    if (elements.dismissBreakBtn) elements.dismissBreakBtn.addEventListener('click', hideBreakBanner);
    if (elements.startBreakBtn) {
        elements.startBreakBtn.addEventListener('click', () => {
            log("User accepted break.");
            hideBreakBanner();
            // Future: Implement break timer UI
        });
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// SESSION CONTROL
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Starts the learning session after user interaction.
 */
async function handleStart() {
    log("Starting session setup...");

    try {
        // Initialize camera
        const camResult = await initWebcam(elements.webcamVideo, elements.faceCanvas);

        if (!camResult.success) {
            throw new Error(camResult.error || "Webcam access denied.");
        }

        // Initialize internal engines
        initEngagement();
        initAdaptation();

        // Optional: enable debug mode if needed for development
        // setDebugMode(true);

        // UI Transition
        transitionToLearning();

        // Load initial content
        loadCurrentSection();

        // Start detection loop
        startDetection();
        state.isRunning = true;

        // Register for real-time signals
        onSignalUpdate((signals) => {
            handleSignalUpdate(signals);
        });

        log("System active and monitoring.");
    } catch (err) {
        log("Start failed: " + err.message, "error");
        alert(`Failed to start NeuroNav: ${err.message}\n\nPlease ensure camera permissions are granted.`);
    }
}

/**
 * Switches from the landing/permission screen to the learning HUD.
 */
function transitionToLearning() {
    if (elements.permissionScreen) elements.permissionScreen.classList.add('hidden');
    if (elements.learningScreen) {
        elements.learningScreen.classList.remove('hidden');
        elements.learningScreen.setAttribute('aria-hidden', 'false');
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// DATA PIPELINE (The Heart of NeuroNav)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Main pipeline executed ~5 times per second.
 * webcam -> engagement -> adaptation -> UI
 */
async function handleSignalUpdate(signals) {
    if (!state.isRunning) return;

    // 1. Scoring: Convert raw signals to engagement metrics
    const engagement = processSignals(signals);

    // Sync localized state for UI triggers
    state.engagementScore = engagement.score;
    state.engagementState = engagement.state;

    // 2. UI Update: Update the HUD metrics
    updateEngagementHUD(engagement);

    // 3. Adaptation: Decide if content needs changing
    const currentSection = state.lessons[state.currentLessonIndex].sections[state.currentSectionIndex];

    // We pass the raw content string for AI processing
    const adaptation = await processEngagementState(engagement, currentSection.content);

    // 4. UI Update: Sync content area
    handleAdaptationChange(adaptation);
}

// ═══════════════════════════════════════════════════════════════════════════
// UI ORCHESTRATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Updates the top header and sidebar with engagement scores.
 */
function updateEngagementHUD(engagement) {
    const { score, state, isCalibrating } = engagement;

    // Engagement Values
    if (elements.engagementScore) elements.engagementScore.textContent = `${score}%`;
    if (elements.engagementMeter) elements.engagementMeter.value = score;

    // Visual Indicator (Indicator Dot)
    if (elements.engagementIndicator) {
        elements.engagementIndicator.className = `engagement-badge ${state}`;
        const label = elements.engagementIndicator.querySelector('.status-label');
        if (label) label.textContent = state.charAt(0).toUpperCase() + state.slice(1);
    }

    // Status Text Messages
    if (elements.statusText && !getAdaptationState().isLoading) {
        if (isCalibrating) {
            elements.statusText.textContent = "Calibrating for your profile...";
        } else {
            elements.statusText.textContent = getStatusMessage(state);
        }
    }
}

/**
 * Handles UI transitions when content adaptation modes change.
 */
function handleAdaptationChange(adaptation) {
    // 1. Handle Loading States
    if (adaptation.isLoading) {
        showLoadingState();
        return;
    }
    hideLoadingState();

    // 2. Clear overlays if back to normal
    if (adaptation.type === 'none') {
        if (elements.adaptedContent) elements.adaptedContent.classList.add('hidden');
        if (elements.originalContent) elements.originalContent.style.opacity = "1";
        return;
    }

    // 3. Show Adapted Interface
    if (elements.adaptedContent) elements.adaptedContent.classList.remove('hidden');
    if (elements.originalContent) elements.originalContent.style.opacity = "0.3";

    // 4. Update Body Content
    if (elements.adaptedBody) {
        if (!adaptation.content) {
            elements.adaptedBody.innerHTML = '<p class="error-text">Content is currently being adapted...</p>';
        } else {
            // We split by double newline and wrap in paragraphs for a nice layout
            elements.adaptedBody.innerHTML = String(adaptation.content)
                .split('\n\n')
                .map(p => `<p>${p}</p>`)
                .join('');
        }
    }

    // 5. Update Badge
    if (elements.adaptationBadge) {
        const labels = {
            'simplified': '✨ Simplified For You',
            'chunked': '🧩 Content Chunked',
            'break': '☕ Recommended Break'
        };
        elements.adaptationBadge.textContent = labels[adaptation.type] || 'Adapted';
    }

    // 6. Chunk Navigation Visibility
    if (adaptation.type === 'chunked' && adaptation.chunkState) {
        if (elements.chunkNav) elements.chunkNav.classList.remove('hidden');
        if (elements.chunkCounter) {
            elements.chunkCounter.textContent = `${adaptation.chunkState.current} / ${adaptation.chunkState.total}`;
        }
    } else {
        if (elements.chunkNav) elements.chunkNav.classList.add('hidden');
    }

    // 7. Break Banner Logic
    if (adaptation.type === 'break') {
        showBreakBanner();
    }
}

/**
 * Resets adaptation and loads the selected section from memory.
 */
function loadCurrentSection() {
    const lesson = state.lessons[state.currentLessonIndex];
    const section = lesson.sections[state.currentSectionIndex];

    if (!lesson || !section) return;

    log(`Loading: ${lesson.title} - ${section.title}`);

    // Reset Engine State for fresh content
    initAdaptation();

    // Update Headings
    if (elements.lessonTitle) elements.lessonTitle.textContent = `${lesson.title}: ${section.title}`;

    // Fill Original Content
    if (elements.originalContent) {
        elements.originalContent.innerHTML = section.content
            .split('\n\n')
            .map(p => `<p>${p}</p>`)
            .join('');
    }

    // Sync UI Visibility
    if (elements.adaptedContent) elements.adaptedContent.classList.add('hidden');
    if (elements.originalContent) elements.originalContent.style.opacity = "1";

    // Navigation Buttons State
    if (elements.prevSectionBtn) elements.prevSectionBtn.disabled = (state.currentSectionIndex === 0);
    if (elements.nextSectionBtn) {
        const isLast = (state.currentSectionIndex === lesson.sections.length - 1);
        elements.nextSectionBtn.textContent = isLast ? "Finish Lesson" : "Next Section";
    }

    // Scroll to Top
    if (elements.contentArea) elements.contentArea.scrollTop = 0;
}

// ═══════════════════════════════════════════════════════════════════════════
// EVENT HANDLERS
// ═══════════════════════════════════════════════════════════════════════════

function handleSectionNavigation(direction) {
    const lesson = state.lessons[state.currentLessonIndex];
    if (!lesson) return;

    if (direction === 'next') {
        if (state.currentSectionIndex < lesson.sections.length - 1) {
            state.currentSectionIndex++;
            loadCurrentSection();
        } else {
            alert("Congratulations! You've finished this lesson.");
        }
    } else {
        if (state.currentSectionIndex > 0) {
            state.currentSectionIndex--;
            loadCurrentSection();
        }
    }
}

function handleChunkNavigation(direction) {
    const chunk = direction === 'next' ? nextChunk() : previousChunk();

    if (chunk) {
        const adaptation = getAdaptationState();
        handleAdaptationChange(adaptation);
    }
}

function handleRevertAdaptation() {
    log("User reset adaptation manually.");
    revertToOriginal();
    handleAdaptationChange(getAdaptationState());
}

/**
 * Handles Text-to-Speech (TTS) for the current view.
 */
function handleAudioToggle() {
    const synth = window.speechSynthesis;

    // If already speaking, stop
    if (synth.speaking || synth.pending) {
        log("Stopping audio.");
        synth.cancel();
        updateAudioButton(false);
        return;
    }

    // Get content based on what's visible
    const adaptation = getAdaptationState();
    const textToSpeak = adaptation.type !== 'none'
        ? adaptation.content
        : elements.originalContent.innerText;

    if (!textToSpeak) return;

    // Construct utterance
    const utterance = new SpeechSynthesisUtterance(textToSpeak.trim().replace(/\s+/g, ' '));

    // Prefer natural sounding English voice
    const voices = synth.getVoices();
    if (voices.length > 0) {
        utterance.voice = voices.find(v => v.lang.startsWith('en') && v.name.includes('Google')) || voices[0];
    }

    utterance.rate = 0.9;
    utterance.onstart = () => updateAudioButton(true);
    utterance.onend = () => updateAudioButton(false);
    utterance.onerror = () => updateAudioButton(false);

    log("Starting speech...");
    synth.speak(utterance);
}

// ═══════════════════════════════════════════════════════════════════════════
// UTILITIES
// ═══════════════════════════════════════════════════════════════════════════

function getStatusMessage(engState) {
    switch (engState) {
        case 'overloaded': return "System detected high load. Chunking content...";
        case 'struggling': return "Things look complex. Simplifying for you...";
        case 'engaged': return "Focus levels optimal. Keep it up!";
        case 'calibrating': return "Defining your unique focus profile...";
        default: return "Monitoring sensors...";
    }
}

function updateAudioButton(isPlaying) {
    if (!elements.audioBtn) return;
    const label = elements.audioBtn.querySelector('.label');
    const icon = elements.audioBtn.querySelector('.icon');

    if (isPlaying) {
        if (label) label.textContent = "Stop Audio";
        if (icon) icon.textContent = "⏹️";
    } else {
        if (label) label.textContent = "Listen";
        if (icon) icon.textContent = "🔊";
    }
}

function showLoadingState() {
    state.isLoading = true;
    if (elements.statusText) elements.statusText.textContent = "AI is tailoring content...";
    // Optionally add a class for CSS animations
    if (elements.contentArea) elements.contentArea.classList.add('loading');
}

function hideLoadingState() {
    state.isLoading = false;
    if (elements.contentArea) elements.contentArea.classList.remove('loading');
}

function showBreakBanner() {
    if (elements.breakBanner) elements.breakBanner.classList.remove('hidden');
}

function hideBreakBanner() {
    if (elements.breakBanner) elements.breakBanner.classList.add('hidden');
}

/**
 * Standardized logging with application prefix.
 */
function log(msg, level = "info") {
    const prefix = "[NeuroNav]";
    if (level === "error") console.error(`${prefix} ${msg}`);
    else if (level === "warn") console.warn(`${prefix} ${msg}`);
    else console.log(`${prefix} ${msg}`);
}

// Bootstrap
document.addEventListener('DOMContentLoaded', init);
