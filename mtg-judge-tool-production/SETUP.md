# Setup Instructions

## Step-by-Step Setup

### 1. Install Ollama (Required)

The system requires Ollama for LLM-powered features.

**macOS:**
```bash
brew install ollama
ollama serve
```

**Linux:**
```bash
curl -fsSL https://ollama.ai/install.sh | sh
ollama serve
```

**Pull the required model:**
```bash
ollama pull llama3.2
```

### 2. Install Backend

```bash
cd backend
npm install
npm run build
```

### 3. Install Frontend

```bash
cd frontend
npm install
```

### 4. Start Services

**Terminal 1 - Backend:**
```bash
cd backend
npm run dev
```

**Terminal 2 - Frontend:**
```bash
cd frontend
npm run dev
```

### 5. Verify Installation

- Backend: http://localhost:3001/api/health
- Frontend: http://localhost:3000

### 6. Test with Example Query

Open http://localhost:3000 and try:
- "A 5/5 creature with trample is blocked by a 2/2 with deathtouch. How is damage assigned?"
- "What does Humility do?"
- "3/3 with double strike and lifelink is blocked by 2/2 with first strike"

## Troubleshooting

### Ollama Connection Issues

If you see "Ollama not available" errors:
1. Ensure Ollama is running: `ollama serve`
2. Check it's accessible: `curl http://localhost:11434/api/tags`
3. Set `OLLAMA_ENABLED=true` in backend `.env`

### Database Not Found

The system will work without databases but with reduced card detection. To add databases:
- Place `normalized_cards.db` in `data/` folder
- Place `mtg_complete.db` in `Scryfall/` folder

### Port Already in Use

If port 3000 or 3001 is in use:
- Backend: Change `PORT` in `.env` file
- Frontend: Change port in `package.json` scripts

