/**
 * NEURONAV - Gemini AI Service
 * Microsoft Imagine Cup 2026
 * 
 * Integrates Google Gemini API to dynamically simplify and chunk
 * educational content for neurodivergent learners.
 */

// ═══════════════════════════════════════════════════════════════════════════
// CONFIGURATION
// ═══════════════════════════════════════════════════════════════════════════

// TODO: Move API key to environment variable for production
const API_KEY = 'AIzaSyCK6avVnlYMs1jRdNlf7C44I0rxHqR3r1w';

const CONFIG = {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent',
    maxRequestsPerMinute: 60,
    defaultTimeout: 15000,      // 15 seconds
    maxRetries: 2,
    retryDelays: [1000, 3000],  // 1s, then 3s
    cacheMaxSize: 50,
    cacheTTL: 300000            // 5 minutes
};

const GENERATION_CONFIG = {
    temperature: 0.7,
    maxOutputTokens: 1024,
    topP: 0.95,
    topK: 40
};

// ═══════════════════════════════════════════════════════════════════════════
// MODULE STATE
// ═══════════════════════════════════════════════════════════════════════════

const state = {
    apiKey: null,
    isInitialized: false,

    // Rate limiting
    requestsThisMinute: 0,
    minuteStartTime: Date.now(),

    // Cache
    cache: new Map(),

    // Statistics
    totalRequests: 0,
    cachedResponses: 0,
    failedRequests: 0
};

// ═══════════════════════════════════════════════════════════════════════════
// INITIALIZATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Initialize the AI service with an API key
 * @param {string} apiKey - Google Gemini API key
 * @returns {Promise<{success: boolean, error?: string}>}
 */
async function initAI(apiKey = API_KEY) {
    log("Initializing...");

    if (!apiKey || apiKey === 'YOUR_GEMINI_API_KEY_HERE') {
        log("No valid API key provided", "error");
        return { success: false, error: "No API key provided" };
    }

    state.apiKey = apiKey;
    state.cache.clear();
    state.totalRequests = 0;
    state.cachedResponses = 0;
    state.failedRequests = 0;

    // Test connection with a simple prompt
    try {
        const testResponse = await askGemini("Say 'OK' if you can hear me.", {
            skipCache: true,
            maxOutputTokens: 10
        });

        if (testResponse) {
            state.isInitialized = true;
            log("Initialized successfully.");
            return { success: true };
        } else {
            log("Test request failed", "error");
            return { success: false, error: "API test failed" };
        }
    } catch (err) {
        log(`Initialization failed: ${err.message}`, "error");
        return { success: false, error: err.message };
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// CORE API FUNCTION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Make a request to the Gemini API
 * @param {string} prompt - The prompt to send
 * @param {object} options - Request options
 * @returns {Promise<string|null>} - Response text or null on failure
 */
async function askGemini(prompt, options = {}) {
    const {
        temperature = GENERATION_CONFIG.temperature,
        maxOutputTokens = GENERATION_CONFIG.maxOutputTokens,
        timeout = CONFIG.defaultTimeout,
        skipCache = false
    } = options;

    // Check rate limit
    if (!checkRateLimit()) {
        log("Rate limit exceeded, waiting...", "warn");
        await sleep(2000);
        if (!checkRateLimit()) {
            log("Rate limit still exceeded", "error");
            return null;
        }
    }

    // Check cache
    const cacheKey = getCacheKey(prompt, options);
    if (!skipCache) {
        const cached = getFromCache(cacheKey);
        if (cached) {
            state.cachedResponses++;
            return cached;
        }
    }

    // Make request with retry logic
    state.totalRequests++;

    for (let attempt = 0; attempt <= CONFIG.maxRetries; attempt++) {
        try {
            const response = await makeRequest(prompt, { temperature, maxOutputTokens, timeout });

            if (response) {
                // Cache successful response
                if (!skipCache) {
                    setInCache(cacheKey, response);
                }
                return response;
            }
        } catch (err) {
            log(`Request failed (attempt ${attempt + 1}): ${err.message}`, "error");

            if (attempt < CONFIG.maxRetries) {
                await sleep(CONFIG.retryDelays[attempt]);
            }
        }
    }

    state.failedRequests++;
    return null;
}

/**
 * Make the actual HTTP request to Gemini
 */
async function makeRequest(prompt, { temperature, maxOutputTokens, timeout }) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    try {
        const url = `${CONFIG.baseUrl}?key=${state.apiKey}`;

        const body = {
            contents: [{
                parts: [{
                    text: prompt
                }]
            }],
            generationConfig: {
                temperature,
                maxOutputTokens,
                topP: GENERATION_CONFIG.topP,
                topK: GENERATION_CONFIG.topK
            },
            safetySettings: [
                { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_ONLY_HIGH" },
                { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_ONLY_HIGH" },
                { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_ONLY_HIGH" },
                { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_ONLY_HIGH" }
            ]
        };

        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(body),
            signal: controller.signal
        });

        clearTimeout(timeoutId);
        incrementRateLimit();

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`HTTP ${response.status}: ${errorText.slice(0, 100)}`);
        }

        const data = await response.json();
        return extractText(data);

    } catch (err) {
        clearTimeout(timeoutId);

        if (err.name === 'AbortError') {
            throw new Error('Request timeout');
        }
        throw err;
    }
}

/**
 * Extract text from Gemini API response
 */
function extractText(response) {
    const text = response?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!text) {
        log("Empty response from API", "warn");
        return null;
    }

    return text.trim();
}

// ═══════════════════════════════════════════════════════════════════════════
// TEXT SIMPLIFICATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Simplify complex text for struggling students
 * @param {string} text - Original educational text
 * @param {number} targetAge - Target reading age (default: 12)
 * @returns {Promise<string>} - Simplified text or original on failure
 */
async function simplifyText(text, targetAge = 12) {
    if (!text || text.trim().length === 0) {
        return text;
    }

    log(`Simplifying text (${text.length} chars, target age: ${targetAge})`);

    const prompt = buildSimplifyPrompt(text, targetAge);
    const simplified = await askGemini(prompt);

    if (simplified) {
        log(`Simplified: ${text.length} → ${simplified.length} chars`);
        return simplified;
    }

    log("Simplification failed, returning original", "warn");
    return text;
}

/**
 * Build the simplification prompt
 */
function buildSimplifyPrompt(text, targetAge) {
    return `You are an expert educational content adapter for neurodivergent students.

TASK: Simplify the following educational text for a ${targetAge}-year-old student who is struggling to understand.

RULES:
- Use simpler vocabulary (common, everyday words)
- Write shorter sentences (max 15 words each)
- Add concrete examples or analogies where helpful
- Keep the same key information
- Use bullet points for lists
- Be encouraging, not condescending
- Keep it brief - about 60% of original length
- Do NOT include any preamble like "Here's the simplified version"
- Just output the simplified content directly

ORIGINAL TEXT:
${text}

SIMPLIFIED VERSION:`;
}

// ═══════════════════════════════════════════════════════════════════════════
// TEXT CHUNKING
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Break text into digestible chunks
 * @param {string} text - Original text
 * @param {number} maxChunkSize - Max words per chunk (default: 30)
 * @returns {Promise<string[]>} - Array of text chunks
 */
async function chunkText(text, maxChunkSize = 30) {
    if (!text || text.trim().length === 0) {
        return [text];
    }

    log(`Chunking text (${text.length} chars, max ${maxChunkSize} words/chunk)`);

    const prompt = buildChunkPrompt(text, maxChunkSize);
    const response = await askGemini(prompt);

    if (response) {
        const chunks = parseChunks(response);
        if (chunks.length > 0) {
            log(`Chunked into ${chunks.length} pieces`);
            return chunks;
        }
    }

    // Fallback: simple sentence splitting
    log("Chunking failed, using fallback", "warn");
    return fallbackChunk(text);
}

/**
 * Build the chunking prompt
 */
function buildChunkPrompt(text, maxChunkSize) {
    return `You are an educational content specialist helping neurodivergent learners.

TASK: Break this text into small, digestible chunks. Each chunk should contain ONE key idea.

RULES:
- Maximum ${maxChunkSize} words per chunk
- Each chunk = one complete thought
- Number each chunk (1. 2. 3. etc.)
- Preserve the logical order
- Use simple transitions between ideas
- Aim for 3-6 chunks total
- Do NOT include any preamble, just the numbered chunks

TEXT TO CHUNK:
${text}

CHUNKED VERSION:`;
}

/**
 * Parse numbered chunks from response
 */
function parseChunks(response) {
    const lines = response.split('\n').filter(line => line.trim());
    const chunks = [];

    for (const line of lines) {
        // Match lines starting with number followed by . or )
        const match = line.match(/^\d+[\.\)]\s*(.+)/);
        if (match) {
            chunks.push(match[1].trim());
        } else if (line.trim() && !line.match(/^(here|the|chunked)/i)) {
            // Include non-numbered lines that aren't preamble
            chunks.push(line.trim());
        }
    }

    return chunks;
}

/**
 * Fallback chunking by sentences
 */
function fallbackChunk(text) {
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
    const chunks = [];
    let current = '';

    for (const sentence of sentences) {
        if ((current + sentence).split(/\s+/).length > 25) {
            if (current) chunks.push(current.trim());
            current = sentence;
        } else {
            current += ' ' + sentence;
        }
    }

    if (current.trim()) {
        chunks.push(current.trim());
    }

    return chunks.length > 0 ? chunks : [text];
}

// ═══════════════════════════════════════════════════════════════════════════
// ENCOURAGEMENT GENERATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Generate contextual encouragement message
 * @param {string} context - 'struggling' | 'taking_break' | 'improving'
 * @returns {Promise<string>} - Encouraging message
 */
async function generateEncouragement(context = 'struggling') {
    log(`Generating encouragement for: ${context}`);

    const prompts = {
        struggling: "Generate a brief (1-2 sentences) encouraging message for a student who is finding the material challenging. Be warm, specific about learning being hard sometimes, and motivating. Don't be generic or cheesy. Just the message, no quotes.",

        taking_break: "Generate a brief (1-2 sentences) supportive message for a student taking a mental break from studying. Validate their self-care choice and gently encourage them to return refreshed. Just the message, no quotes.",

        improving: "Generate a brief (1-2 sentences) celebrating message for a student whose focus and engagement is improving. Acknowledge their effort specifically. Just the message, no quotes."
    };

    const fallbacks = {
        struggling: "Learning takes time, and it's okay to find things challenging. You're making progress just by trying!",
        taking_break: "Taking breaks is smart! Your brain needs rest to absorb new information. Come back when you're ready.",
        improving: "You're doing great! Your focus is getting stronger. Keep up the excellent work!"
    };

    const prompt = prompts[context] || prompts.struggling;
    const fallback = fallbacks[context] || fallbacks.struggling;

    const response = await askGemini(prompt, {
        maxOutputTokens: 100,
        temperature: 0.8  // Slightly more creative
    });

    if (response) {
        // Clean up quotes if present
        return response.replace(/^["']|["']$/g, '').trim();
    }

    return fallback;
}

// ═══════════════════════════════════════════════════════════════════════════
// CACHING
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Generate cache key from prompt and options
 */
function getCacheKey(prompt, options) {
    const hash = simpleHash(prompt.slice(0, 300));
    const optStr = JSON.stringify({ t: options.temperature, m: options.maxOutputTokens });
    return `${hash}:${simpleHash(optStr)}`;
}

/**
 * Simple string hash function
 */
function simpleHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        const char = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash; // Convert to 32bit integer
    }
    return Math.abs(hash).toString(36);
}

/**
 * Get value from cache if valid
 */
function getFromCache(key) {
    const entry = state.cache.get(key);

    if (!entry) return null;

    // Check TTL
    if (Date.now() - entry.timestamp > CONFIG.cacheTTL) {
        state.cache.delete(key);
        return null;
    }

    entry.hits++;
    return entry.value;
}

/**
 * Store value in cache
 */
function setInCache(key, value) {
    // Evict oldest if at max size
    if (state.cache.size >= CONFIG.cacheMaxSize) {
        const oldestKey = state.cache.keys().next().value;
        state.cache.delete(oldestKey);
    }

    state.cache.set(key, {
        value,
        timestamp: Date.now(),
        hits: 0
    });
}

/**
 * Clear all cached responses
 */
function clearCache() {
    state.cache.clear();
    log("Cache cleared");
}

// ═══════════════════════════════════════════════════════════════════════════
// RATE LIMITING
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Check if we're within rate limits
 */
function checkRateLimit() {
    const now = Date.now();

    // Reset counter if minute has passed
    if (now - state.minuteStartTime > 60000) {
        state.requestsThisMinute = 0;
        state.minuteStartTime = now;
    }

    return state.requestsThisMinute < CONFIG.maxRequestsPerMinute;
}

/**
 * Increment rate limit counter
 */
function incrementRateLimit() {
    state.requestsThisMinute++;
}

// ═══════════════════════════════════════════════════════════════════════════
// UTILITIES
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Sleep for specified milliseconds
 */
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Get service statistics
 */
function getStats() {
    return {
        isInitialized: state.isInitialized,
        totalRequests: state.totalRequests,
        cachedResponses: state.cachedResponses,
        failedRequests: state.failedRequests,
        cacheSize: state.cache.size,
        requestsThisMinute: state.requestsThisMinute,
        cacheHitRate: state.totalRequests > 0
            ? ((state.cachedResponses / (state.totalRequests + state.cachedResponses)) * 100).toFixed(1) + '%'
            : '0%'
    };
}

/**
 * Logging helper
 */
function log(msg, type = "info") {
    const prefix = "[NeuroNav:AI]";

    switch (type) {
        case "error":
            console.error(`${prefix} ${msg}`);
            break;
        case "warn":
            console.warn(`${prefix} ${msg}`);
            break;
        default:
            console.log(`${prefix} ${msg}`);
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// EXPORTS
// ═══════════════════════════════════════════════════════════════════════════

export {
    initAI,
    askGemini,
    simplifyText,
    chunkText,
    generateEncouragement,
    clearCache,
    getStats
};
