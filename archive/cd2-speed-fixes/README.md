# MTG Adaptive Router

A complete adaptive intent routing system for the MTG rules engine with:

- **Feature-based scoring** - Not regex/hardcoded, uses extracted features
- **Confidence thresholds** - Triggers clarification when uncertain
- **Personalization** - Card aliases, preferred intents, learning from feedback
- **LLM fallback** - Ollama integration when handlers can't answer
- **Modular handlers** - Easy to add new intent handlers

## Architecture Overview

```
User Question
    ↓
┌───────────────────────────────────────┐
│         QuestionAnalyzer              │
│  - Extract card names, keywords       │
│  - Detect P/T values                  │
│  - Identify rule topics               │
│  - Build feature vector               │
└───────────────────────────────────────┘
    ↓
┌───────────────────────────────────────┐
│       AdaptiveIntentRouter            │
│  - Score all intents (0-1)            │
│  - Apply user profile boosts          │
│  - Check confidence threshold         │
│  - Return RoutedIntent + trace        │
└───────────────────────────────────────┘
    ↓
┌───────────────────────────────────────┐
│       ModularOrchestrator             │
│  - Dispatch to registered handler     │
│  - LLM fallback if handler fails      │
│  - Record success/failure             │
│  - Return EngineResponse              │
└───────────────────────────────────────┘
    ↓
EngineResponse (answer, explanation, citations, debug)
```

## File Structure

```
src/
├── core/
│   ├── types.ts              # All TypeScript types
│   ├── keyword-hints.ts      # Keyword → intent/topic mappings
│   ├── question-analyzer.ts  # Feature extraction
│   ├── adaptive-intent-router.ts  # Scoring-based routing
│   └── modular-orchestrator.ts    # Main coordinator
├── handlers/
│   └── example-handlers.ts   # Reference handler implementations
├── personalization/
│   └── user-profile-manager.ts  # User profiles & learning
├── utils/
│   └── ollama-client.ts      # LLM integration
└── index.ts                  # Public exports
```

## Quick Start

### 1. Install & Build

```bash
npm install
npm run build
```

### 2. Basic Usage

```typescript
import { 
  createModularOrchestrator, 
  createAllHandlers 
} from 'mtg-adaptive-router';

// Create orchestrator
const orchestrator = createModularOrchestrator({
  clarificationThreshold: 0.6,
  enableLLMFallback: true,
  enablePersonalization: true,
  ollama: {
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2'
  }
});

// Register handlers
orchestrator.registerHandlers(createAllHandlers());

// Process a question
const response = await orchestrator.processQuestion(
  "What happens when a 5/5 with trample blocks a 2/2 with deathtouch?",
  "user123"  // optional userId for personalization
);

console.log(response.answer);
console.log(response.explanation);
console.log(response.citations);
console.log(response.debug.routedIntent);
```

### 3. Just Routing (No Handlers)

```typescript
import { createAdaptiveRouter } from 'mtg-adaptive-router';

const router = createAdaptiveRouter();
const result = router.route("How does Blood Moon interact with Urborg?");

console.log(result.primary.kind);        // 'CardInteraction'
console.log(result.primary.confidence);  // 0.85
console.log(result.primary.reasons);     // ['hasLayerCards: +0.30', ...]
console.log(result.alternatives);        // Other possible intents
console.log(result.needsClarification);  // false
```

## Key Components

### 1. Types (`src/core/types.ts`)

Defines all interfaces:

- `IntentKind` - The 8 intent categories
- `AnalyzedQuestion` - Extracted features from a question
- `ScoredIntent` - Intent with confidence score
- `RoutedIntent` - Final routing decision
- `HandlerInput/Response` - Handler contracts
- `EngineResponse` - Frontend response format
- `UserProfile` - Personalization data
- `RouterConfig` - Configuration options

### 2. Keyword Hints (`src/core/keyword-hints.ts`)

Database of 100+ keywords/phrases mapped to intents and topics:

```typescript
{
  keyword: 'deathtouch',
  intents: ['CombatResolution', 'KeywordRules'],
  topics: ['combat', 'keywords', 'state-based'],
  priority: 0.8
}
```

### 3. Question Analyzer (`src/core/question-analyzer.ts`)

Extracts features from questions:

- Card names (known list + capitalization patterns)
- P/T values (regex: `\d+/\d+`)
- Keywords (flying, deathtouch, etc.)
- Rule topics (combat, layers, triggers, etc.)
- Question patterns (how does X work, what happens, etc.)

### 4. Adaptive Router (`src/core/adaptive-intent-router.ts`)

Scores intents using weighted features:

```typescript
CombatResolution: {
  features: {
    hasPowerToughness: 0.25,
    hasBlocksAttacks: 0.35,
    hasDamageWords: 0.15,
    hasCombatKeywords: 0.20
  },
  topicBoosts: {
    'combat': 0.30,
    'stack': -0.10  // Negative = penalty
  }
}
```

### 5. Modular Orchestrator (`src/core/modular-orchestrator.ts`)

Coordinates the full pipeline:

1. Analyze question
2. Route to intent
3. Dispatch to handler
4. LLM fallback if needed
5. Record for personalization
6. Return formatted response

### 6. User Profile Manager (`src/personalization/user-profile-manager.ts`)

Manages personalization:

- **Aliases**: "bob" → "Dark Confidant"
- **Preferred intents**: Boost frequently-used intents
- **Failed intents**: Track and learn from mistakes
- **Routing adjustments**: Custom boosts for patterns

### 7. Ollama Client (`src/utils/ollama-client.ts`)

LLM integration for fallback:

- Check availability
- Generate with system prompt
- Parse structured responses (ANSWER/EXPLANATION/CITATIONS)

## Configuration Options

```typescript
const config: RouterConfig = {
  // Threshold below which clarification is requested
  clarificationThreshold: 0.6,
  
  // Max alternative intents to show
  maxAlternatives: 3,
  
  // Enable Ollama fallback
  enableLLMFallback: true,
  
  // Enable user profile personalization
  enablePersonalization: true,
  
  // Ollama settings
  ollama: {
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2',
    timeout: 30000,
    temperature: 0.3,
    maxTokens: 1000
  },
  
  // Debug logging
  debugMode: false
};
```

## Creating Custom Handlers

```typescript
import { BaseHandler, HandlerInput, HandlerResponse, IntentKind } from 'mtg-adaptive-router';

class MyCustomHandler extends BaseHandler {
  name = 'MyCustomHandler';
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'CardRules';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    const startTime = Date.now();
    
    // Your logic here...
    const cardNames = input.routedIntent.analysis.cardNames;
    
    // Look up in your database, call your engine, etc.
    
    return this.createSuccessResponse(
      'Answer text here',
      ['Step 1...', 'Step 2...'],
      ['CR 123.4', 'CR 567.8'],
      0.95,
      this.createDebug(['step1', 'step2'], ['my_database'], Date.now() - startTime)
    );
  }
}

// Register it
orchestrator.registerHandler('CardRules', new MyCustomHandler());
```

## Personalization Example

```typescript
const profileManager = orchestrator.getProfileManager();

// Add alias
profileManager.addAlias('user123', 'bob', 'dark confidant');

// Record feedback
orchestrator.recordFeedback(
  'user123',
  'How does bob work?',
  false,  // was incorrect
  'CombatResolution',  // routed to
  'CardRules',  // correct intent
  'This is a card question, not combat'
);

// Check stats
const stats = profileManager.getStats('user123');
console.log(stats.successRate);
console.log(stats.topIntents);
```

## Integration with Your Backend

Replace your current `intent-router-v2.ts` orchestrator:

```typescript
// OLD
const result = await oldOrchestrator.processQuestion(question);

// NEW
import { createModularOrchestrator, createAllHandlers } from 'mtg-adaptive-router';

const orchestrator = createModularOrchestrator();
orchestrator.registerHandlers(createAllHandlers());

// Or register your existing handlers
orchestrator.registerHandler('CombatResolution', yourCombatHandler);
orchestrator.registerHandler('CardInteraction', yourCardInteractionHandler);
// etc.

const result = await orchestrator.processQuestion(question, userId);
```

## Debug Output

Every response includes detailed debug info:

```typescript
response.debug = {
  requestId: 'req_1234567890_abc123',
  totalTimeMs: 45,
  routedIntent: {
    primary: {
      kind: 'CombatResolution',
      confidence: 0.87,
      reasons: ['hasPowerToughness: +0.25', 'hasBlocksAttacks: +0.35', ...],
      contributingFeatures: ['hasPowerToughness', 'hasBlocksAttacks'],
      ruleTopics: ['combat', 'keywords']
    },
    alternatives: [...],
    needsClarification: false,
    routingTrace: [
      { step: 'analyze', result: 'Found 0 cards, 2 keywords, 2 topics' },
      { step: 'score', result: 'Scoring all intents' },
      { step: 'rank', result: 'Ranked 8 intents' },
      { step: 'complete', result: 'Routing complete in 12ms' }
    ]
  },
  handlerUsed: 'CombatResolutionHandler',
  userProfileApplied: true,
  llmFallbackUsed: false,
  analysis: { /* full question analysis */ }
}
```

## License

MIT
