# Production Package Contents

## Overview

This is a complete, production-ready package of the MTG Rules Judge system with all essential components and no test files or development artifacts.

## Contents Summary

- **Total Size**: ~405 MB (includes databases)
- **Source Files**: 68 TypeScript files
- **Total Files**: 107 files

## Directory Structure

```
mtg-judge-tool-production/
├── backend/                      # Express API server
│   ├── src/                     # All source code
│   │   ├── adaptive/           # Adaptive routing system
│   │   │   ├── audit/         # Routing accuracy auditing
│   │   │   ├── core/          # Core routing logic
│   │   │   ├── feedback/      # Feedback collection
│   │   │   ├── handlers/      # Example handlers
│   │   │   ├── logging/       # Routing trace logging
│   │   │   ├── modular/       # Modular reasoning system
│   │   │   ├── orchestrator/  # Semantic orchestrator
│   │   │   ├── personalization/ # User profile management
│   │   │   ├── router/        # Hybrid adaptive router
│   │   │   ├── scoring/       # Enhanced scoring engine
│   │   │   ├── semantic/      # Semantic intent classification
│   │   │   ├── telemetry/     # Telemetry collection
│   │   │   ├── training/      # Training data logging
│   │   │   ├── triage/        # Triage tools
│   │   │   └── utils/         # Utility functions
│   │   ├── constants/          # Common aliases
│   │   ├── core/              # Core combat engine
│   │   ├── handlers/          # Intent handlers
│   │   └── [main files]       # Server, types, routers, etc.
│   ├── data/                   # Runtime data (empty initially)
│   ├── package.json            # Backend dependencies
│   └── tsconfig.json           # TypeScript configuration
│
├── frontend/                    # Next.js frontend
│   ├── app/                    # Next.js 14 app directory
│   ├── components/             # React components
│   │   ├── CitationCard.tsx
│   │   ├── DebugPanel.tsx
│   │   ├── JudgeInterface.tsx
│   │   ├── MagicParticles.tsx
│   │   └── index.ts
│   ├── public/                 # Static assets
│   ├── types/                  # TypeScript types
│   ├── package.json            # Frontend dependencies
│   ├── tsconfig.json           # TypeScript configuration
│   ├── next.config.js          # Next.js configuration
│   ├── tailwind.config.js      # Tailwind CSS configuration
│   └── postcss.config.js       # PostCSS configuration
│
├── data/                        # Card databases
│   ├── normalized_cards.db     # Normalized card data (36 MB)
│   └── normalized/             # JSON backups
│
├── Scryfall/                    # Scryfall database
│   └── mtg_complete.db         # Complete Scryfall database (356 MB)
│
├── README.md                    # Main documentation
├── SETUP.md                     # Setup instructions
├── PACKAGE_CONTENTS.md          # This file
└── .gitignore                   # Git ignore rules
```

## Key Features Included

### ✅ Full Combat Engine
- `src/core/combat-engine.ts` - Complete combat simulation
- Handles all combat phases, keywords, state-based actions

### ✅ Smart Card Detection
- `src/adaptive/core/question-analyzer.ts` - Multi-step detection
- `src/constants/common-aliases.ts` - Common aliases
- `src/adaptive/semantic/expanded-card-dictionary.ts` - 30k+ cards

### ✅ Semantic Routing
- `src/adaptive/semantic/verb-based-detector.ts` - Fast verb-based classifier
- `src/adaptive/semantic/multi-intent-classifier.ts` - LLM-based classifier
- `src/adaptive/orchestrator/semantic-orchestrator.ts` - Main orchestrator

### ✅ Modular Reasoning
- `src/adaptive/modular/reasoning-modules.ts` - Reasoning modules
- `src/adaptive/modular/intent-composition-orchestrator.ts` - Module composition
- `src/adaptive/modular/combat-engine-adapter.ts` - Engine adapter

### ✅ Full Rules Engine
- `src/rules-kernel.ts` - Rules kernel
- `src/handlers/` - All intent handlers

## Excluded Items

- ❌ All test files (`__tests__/`, `*.test.ts`)
- ❌ Development scripts (`scripts/`)
- ❌ Documentation files (`*.md` in source)
- ❌ Build artifacts (`dist/`, `node_modules/`)
- ❌ Development configuration (test configs, etc.)

## Databases

### normalized_cards.db (36 MB)
- 1,100+ normalized cards
- Used for card name resolution
- Contains processed card data

### mtg_complete.db (356 MB)
- 30,000+ Scryfall cards
- Complete card database
- Used for expanded dictionary generation

## Dependencies

### Backend
- `express` - Web framework
- `better-sqlite3` - Database
- `cors` - CORS middleware

### Frontend
- `next` - React framework
- `react` / `react-dom` - UI library
- `framer-motion` - Animations
- `tailwindcss` - Styling

## Setup Required

1. Install Node.js >= 18.0.0
2. Install Ollama for LLM features
3. Run `npm install` in both backend/ and frontend/
4. Run `npm run build` in backend/
5. Start both servers

See `SETUP.md` for detailed instructions.

