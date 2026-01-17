# MTG Rules Judge - Production Version

Complete, production-ready MTG Rules Judge system with full combat engine, semantic routing, and modular reasoning.

## Features

✅ **Full Combat Engine** - Complete combat simulation with all keywords  
✅ **Smart Card Detection** - Multi-step detection with aliases and fuzzy matching  
✅ **Semantic Routing** - LLM-powered intent classification  
✅ **Modular Reasoning** - Compound query handling with module composition  
✅ **Full Rules Engine** - Complete layer system and state-based actions  

## Quick Start

### Prerequisites

- Node.js >= 18.0.0
- Ollama installed and running (for LLM features)

### Setup

1. **Install Backend Dependencies**
   ```bash
   cd backend
   npm install
   ```

2. **Install Frontend Dependencies**
   ```bash
   cd frontend
   npm install
   ```

3. **Build Backend**
   ```bash
   cd backend
   npm run build
   ```

4. **Start Backend Server**
   ```bash
   cd backend
   npm run dev
   ```
   Backend runs on `http://localhost:3001`

5. **Start Frontend Server**
   ```bash
   cd frontend
   npm run dev
   ```
   Frontend runs on `http://localhost:3000`

## Project Structure

```
mtg-judge-tool-production/
├── backend/                 # Express API server
│   ├── src/                # Source code (no tests)
│   ├── data/               # Runtime data (feedback, telemetry)
│   ├── package.json        # Backend dependencies
│   └── tsconfig.json       # TypeScript config
├── frontend/               # Next.js frontend
│   ├── app/               # Next.js app directory
│   ├── components/        # React components
│   ├── public/            # Static assets
│   └── package.json       # Frontend dependencies
├── data/                   # Card databases
│   └── normalized_cards.db # Normalized card data
└── Scryfall/              # Scryfall database
    └── mtg_complete.db    # Complete Scryfall card database
```

## Configuration

### Backend Environment Variables

Create a `.env` file in the `backend/` directory:

```env
PORT=3001
OLLAMA_ENABLED=true
OLLAMA_URL=http://localhost:11434
```

### Frontend Configuration

The frontend is configured to proxy API requests to `http://localhost:3001` in `next.config.js`.

## API Endpoints

- `POST /api/process` - Process a question and get a ruling
- `GET /api/health` - Health check endpoint

## Features Included

### Combat Engine
- Full combat simulation with all phases
- First strike, double strike handling
- Deathtouch, trample, lifelink calculations
- Multiple blockers support
- State-based actions

### Card Detection
- Smart multi-step detection
- User aliases support
- Common aliases (rip, bolt, pod, etc.)
- Expanded dictionary (30k+ cards)
- Fuzzy matching capability

### Semantic Routing
- Verb-based fast classifier
- LLM-based multi-intent classifier
- Hybrid fallback system
- Confidence-based routing

### Modular Reasoning
- Compound query handling
- Module composition
- Dependency resolution
- Answer post-processing

## Database Files

- `data/normalized_cards.db` - Normalized card data (1,100+ cards)
- `Scryfall/mtg_complete.db` - Complete Scryfall database (30k+ cards)

These databases are used for:
- Card name resolution
- Card rule lookups
- Expanded card dictionary generation

## Development

### Backend Development
```bash
cd backend
npm run dev        # Start with hot reload
npm run build      # Build for production
npm start          # Run production build
```

### Frontend Development
```bash
cd frontend
npm run dev        # Start development server
npm run build      # Build for production
npm start          # Run production build
```

## Production Deployment

1. Build both backend and frontend
2. Set environment variables
3. Ensure databases are accessible
4. Start backend server
5. Start frontend server (or deploy to static hosting)

## License

Proprietary - All rights reserved

