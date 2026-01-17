#!/bin/bash

# CD12 Setup Script
# Sets up Ollama and enables CD12 semantic routing

set -e

echo "🚀 CD12 Setup Script"
echo "════════════════════════════════════════════════════════════"

# Check if Ollama is installed
if ! command -v ollama &> /dev/null; then
    echo "⚠️  Ollama is not installed."
    echo "📥 Installing Ollama..."
    curl -fsSL https://ollama.ai/install.sh | sh
else
    echo "✅ Ollama is installed"
    ollama --version
fi

# Check if Ollama is running
echo ""
echo "🔍 Checking Ollama status..."
if curl -s http://localhost:11434/api/tags > /dev/null 2>&1; then
    echo "✅ Ollama is running"
else
    echo "⚠️  Ollama is not running"
    echo "🚀 Starting Ollama..."
    ollama serve &
    sleep 3
    
    # Check again
    if curl -s http://localhost:11434/api/tags > /dev/null 2>&1; then
        echo "✅ Ollama started successfully"
    else
        echo "❌ Failed to start Ollama. Please start it manually: ollama serve"
    fi
fi

# Check if llama3.2 model is available
echo ""
echo "🔍 Checking for llama3.2 model..."
if ollama list 2>/dev/null | grep -q "llama3.2"; then
    echo "✅ llama3.2 model is available"
else
    echo "📥 Pulling llama3.2 model..."
    ollama pull llama3.2
    echo "✅ llama3.2 model downloaded"
fi

# Enable CD12 in .env
echo ""
echo "⚙️  Configuring CD12..."
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
    if [ -f .env.example ]; then
        cp .env.example .env
        echo "✅ Created .env from .env.example"
    else
        echo "USE_CD12_SEMANTIC=true" > .env
        echo "OLLAMA_URL=http://localhost:11434" >> .env
        echo "OLLAMA_MODEL=llama3.2" >> .env
        echo "✅ Created .env file"
    fi
else
    # Update .env to enable CD12
    if grep -q "USE_CD12_SEMANTIC" .env; then
        sed -i.bak 's/^USE_CD12_SEMANTIC=.*/USE_CD12_SEMANTIC=true/' .env
        echo "✅ Updated USE_CD12_SEMANTIC=true in .env"
    else
        echo "USE_CD12_SEMANTIC=true" >> .env
        echo "✅ Added USE_CD12_SEMANTIC=true to .env"
    fi
fi

echo ""
echo "✅ Setup complete!"
echo ""
echo "📋 Next steps:"
echo "   1. Start the server: npm start"
echo "   2. Check status: curl http://localhost:3001/api/status"
echo "   3. Test routing: npm run cli test 'How does persist work?'"
echo "   4. View stats: npm run cli stats"
echo ""



