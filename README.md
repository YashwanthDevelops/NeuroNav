# 🧠 NeuroNav - AI Adaptive Learning Companion

> **Microsoft Imagine Cup 2026**  
> *Helping neurodivergent students stay engaged through real-time AI-driven content adaptation.*

NeuroNav is an intelligent educational platform designed to support neurodivergent learners. It uses computer vision to monitor a student's engagement levels (attention, emotion, and physical stability) and dynamically adapts the complexity of the lesson content to prevent cognitive overload.

![NeuroNav UI Mocup](https://raw.githubusercontent.com/placeholder/neuronav/main/public/preview.png) *(Placeholder for your actual screenshot)*

## ✨ Key Features

- **Real-time Engagement Monitoring**: Uses `face-api.js` to detect focus, frustration, and distraction patterns directly in the browser.
- **Smart Scoring Engine**: A custom engagement algorithm tailored to neurodivergent focus profiles, with stable state detection and debounced transitions.
- **Dynamic Content Adaptation**: 
  - **✨ Simplification**: AI-driven simplification of complex academic language into 6th-grade reading levels.
  - **🧩 Chunking**: Breaks long passages into bite-sized, digestible "chunks" for better cognitive processing.
  - **☕ Break Recommendations**: Suggests micro-breaks when sustained overload is detected.
- **Gemini AI Integration**: Leverages Google Gemini Pro for sophisticated, context-aware text transformations and motivational encouragement.
- **Adaptive HUD**: A beautifully designed learning interface with real-time feedback meters and navigation controls.

## 🛠️ Tech Stack

- **Core**: Vanilla HTML5, CSS3 (Modern dark-theme design), JavaScript (ES6+ Modules)
- **Computer Vision**: [face-api.js](https://github.com/justadudewhohacks/face-api.js/)
- **Large Language Model**: [Google Gemini Pro API](https://ai.google.dev/)
- **Build Tooling**: [Vite](https://vitejs.dev/)

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v16+)
- A Google Gemini API Key. Get one at [Google AI Studio](https://aistudio.google.com/).

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/your-username/neuronav.git
   cd neuronav
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure Environment Variables**
   Create a `.env` file in the root directory (you can copy `.env.example`) and add your Gemini API key:
   ```bash
   cp .env.example .env
   # Then edit .env and add your key:
   VITE_GEMINI_API_KEY=your_gemini_api_key_here
   ```

4. **Run the development server**
   ```bash
   npm run dev
   ```

## 📂 Project Structure

```text
neuronav/
├── src/
│   ├── services/
│   │   ├── webcam.js      # Face detection & signals
│   │   ├── engagement.js  # Smart scoring & state machine
│   │   ├── adaptation.js  # Content decision engine
│   │   └── ai.js          # Gemini API integration
│   ├── content/
│   │   └── lessons.json   # Curated educational content
│   └── styles/
│       └── main.css       # Premium dark-theme UI
├── index.html             # Main application HUD
└── vite.config.js         # Build configuration
```

## 🧪 How it Works

1. **Detection**: `webcam.js` captures facial markers 5 times per second.
2. **Analysis**: `engagement.js` processes these markers into an engagement score (0-100%).
3. **Decision**: `adaptation.js` monitors trends. If the score drops below 70%, it triggers a content adaptation.
4. **Transformation**: `ai.js` calls Gemini to simplify or chunk the current lesson section.
5.  **Rendering**: The UI reflects the change immediately, dimming original content and focusing on the adapted version.

---

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🙏 Acknowledgments

- Built for the **Microsoft Imagine Cup 2026**.
- Inspired by the need for more inclusive and accessible digital learning environments.
- Special thanks to the creators of `face-api.js` and the Google Gemini team.
