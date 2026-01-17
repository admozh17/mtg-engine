#!/bin/bash

# CD12 Monitoring Script
# Provides quick access to monitoring tools

set -e

cd "$(dirname "$0")/.."

echo "📊 CD12 Monitoring Dashboard"
echo "════════════════════════════════════════════════════════════"

# Check server status
echo ""
echo "🔍 Server Status:"
if curl -s http://localhost:3001/api/status > /dev/null 2>&1; then
    echo "✅ Server is running"
    curl -s http://localhost:3001/api/status | jq '.' 2>/dev/null || curl -s http://localhost:3001/api/status
else
    echo "❌ Server is not running"
    echo "   Start with: npm start"
fi

# Check Ollama status
echo ""
echo "🔍 Ollama Status:"
if curl -s http://localhost:11434/api/tags > /dev/null 2>&1; then
    echo "✅ Ollama is running"
    MODEL=$(curl -s http://localhost:11434/api/tags | jq -r '.models[0].name // "none"' 2>/dev/null || echo "unknown")
    echo "   Model: $MODEL"
else
    echo "❌ Ollama is not running"
    echo "   Start with: ollama serve"
fi

# Show recent traces
echo ""
echo "📋 Recent Traces:"
if [ -d "./data/traces" ] && [ "$(ls -A ./data/traces 2>/dev/null)" ]; then
    LATEST=$(ls -t ./data/traces/*.jsonl 2>/dev/null | head -1)
    if [ -n "$LATEST" ]; then
        echo "   Latest trace file: $(basename $LATEST)"
        echo "   Traces: $(wc -l < $LATEST 2>/dev/null || echo 0) entries"
    else
        echo "   No trace files found"
    fi
else
    echo "   No traces directory or empty"
fi

# Show feedback stats
echo ""
echo "📝 Feedback Stats:"
if [ -f "./data/feedback/feedback-entries.json" ]; then
    COUNT=$(jq '. | length' ./data/feedback/feedback-entries.json 2>/dev/null || echo "0")
    echo "   Feedback entries: $COUNT"
else
    echo "   No feedback data yet"
fi

# Show telemetry
echo ""
echo "📈 Telemetry:"
if [ -f "./data/telemetry/telemetry.json" ]; then
    echo "   Telemetry data available"
    # Could parse and show stats here
else
    echo "   No telemetry data yet"
fi

# Quick commands
echo ""
echo "🔧 Quick Commands:"
echo "   npm run cli stats          - View detailed statistics"
echo "   npm run cli triage         - Generate triage report"
echo "   npm run cli test <q>       - Test routing for a question"
echo "   npm run cli batch          - Run batch tests"
echo "   npm run validate:cd12     - Run full validation suite"
echo ""



