# MTG Rules Judge - Architecture Overview

## 🎯 System Purpose

A modular, intelligent question-answering system for Magic: The Gathering rules that:
- Processes natural language questions about MTG rules
- Handles compound queries (multiple intents simultaneously)
- Uses both fast offline reasoning and optional LLM fallback
- Supports 30k+ card names with aliasing and fuzzy matching
- Provides accurate, explainable rulings with citations

---

## 📊 High-Level Architecture

```
User Question
    ↓
[Question Analyzer] → Extracts: cards, keywords, P/T values, features
    ↓
[Intent Classification] → Fast (verb-based) OR LLM (multi-intent)
    ↓
[Multi-Intent Router] → Determines: intents, compound patterns, execution order
    ↓
[Modular Orchestrator] → Routes to specialized reasoning modules
    ↓
[Reasoning Modules] → Process in dependency order:
    - ContinuousEffects (layers: Humility, Dress Down, etc.)
    - CombatResolution (combat engine)
    - StateBasedActions (death, damage)
    - ZoneTransitions (triggers, replacement effects)
    - KeywordProcessor (keyword rules)
    ↓
[Answer Post-Processor] → Resolves contradictions, clarifies outcomes
    ↓
Final Answer (ruling + explanation + citations)
```

---

## 🔍 Component Deep Dive

### 1. Question Analyzer (`question-analyzer.ts`)

**Purpose**: Extract structured features from natural language questions

**Key Functions**:
- **Card Name Extraction** (multi-step process):
  1. User aliases (highest priority)
  2. Known card names (fast path for common cards)
  3. Common aliases (e.g., "rip" → "rest in peace")
  4. Expanded dictionary (30k+ cards with normalization)
  5. Fuzzy matching (fallback)
  
- **Feature Extraction**:
  - Power/Toughness values (5/5, 2/2)
  - Keywords (trample, deathtouch, first strike)
  - Combat indicators (blocks, attacks, damage)
  - Timing words (respond, resolve, priority)
  - Zone words (dies, exile, blink)
  - Layer cards (Humility, Blood Moon, Dress Down)

**Output**: `AnalyzedQuestion` with:
- `cardNames`: Detected card names
- `keywords`: Extracted keywords
- `ptValues`: Power/toughness pairs
- `features`: Structured feature vector
- `mentionsCombat`, `mentionsTiming`, etc.

---

### 2. Intent Classification System

The system uses a **hybrid approach** with two classifiers:

#### A. Verb-Based Classifier (Fast, Offline)
**File**: `verb-based-detector.ts` + `verb-based-llm-classifier.ts`

**How it works**:
- Analyzes **verbs** and **structural patterns** (not card meanings)
- Maps verbs to intent domains:
  - "blocks", "attacks" → `CombatResolution`
  - "respond", "resolve" → `StackTiming`
  - "dies", "exile" → `ZoneReplacement`
  - "interact", "together" → `CardInteraction`
- Detects patterns like:
  - `5/5` → CombatResolution
  - `"when X"` → ZoneReplacement (triggers)
  - `"instead"` → ZoneReplacement (replacement)
  - Multiple card names → CardInteraction

**Advantages**:
- ✅ Instant (no LLM call)
- ✅ Deterministic
- ✅ Works offline

**Limitations**:
- May miss subtle compound queries
- Confidence threshold: 0.65 (falls back to LLM if lower)

#### B. Multi-Intent Classifier (LLM-Powered)
**File**: `multi-intent-classifier.ts`

**How it works**:
- Uses Ollama LLM to analyze question semantics
- Identifies **ALL relevant rule domains** (not just primary)
- Supports Chain-of-Thought reasoning
- Handles compound patterns explicitly

**Prompt Structure**:
- Intent definitions
- Compound pattern hints
- Few-shot examples
- Chain-of-thought instructions

**Output**: Array of intents with confidence scores

**Advantages**:
- ✅ Handles complex compound queries
- ✅ Understands context better
- ✅ Can detect subtle patterns

**Limitations**:
- ⚠️ Requires Ollama running
- ⚠️ Slower (network call)
- ⚠️ Non-deterministic

---

### 3. Multi-Intent Router (`multi-intent-router.ts`)

**Purpose**: Process classification results and determine execution strategy

**Key Functions**:
1. **Score Intents**: Combines verb-based + LLM results
2. **Detect Compound Patterns**: 
   - `combat-with-layers` (CombatResolution + CardInteraction)
   - `combat-with-keywords` (CombatResolution + KeywordRules)
   - `triggers-with-replacement` (ZoneReplacement + CardInteraction)
3. **Filter by Threshold**: Removes low-confidence intents (< 0.5)
4. **Determine Execution Order**: Based on dependencies

**Output**: `MultiIntentResult` with:
- `intents`: Array of detected intents with confidence
- `primary`: Highest confidence intent
- `isCompound`: Boolean flag
- `compoundPattern`: Pattern identifier
- `executionOrder`: Array of intents in execution order

---

### 4. Modular Reasoning System

#### Intent Composition Orchestrator (`intent-composition-orchestrator.ts`)

**Purpose**: Orchestrate multiple reasoning modules for compound queries

**Execution Flow**:
1. **Determine Required Modules**: Based on intents + card triggers
2. **Order by Dependencies**: 
   - `ContinuousEffects` runs first (affects other modules)
   - `CombatResolution` runs after (uses modified game state)
   - `StateBasedActions` runs last (checks final state)
3. **Execute Modules Sequentially**:
   - Each module receives:
     - Question text
     - Analysis (cards, keywords, etc.)
     - Game state (updated by previous modules)
     - Context (outputs from previous modules)
   - Each module outputs:
     - Rulings (structured answers)
     - Citations (rule references)
     - Updated game state
     - Explanation text
4. **Aggregate Results**: Combine all module outputs

#### Reasoning Modules (`reasoning-modules.ts`)

**Available Modules**:

##### A. ContinuousEffectsModule
- **Purpose**: Handle layer system (Humility, Dress Down, Blood Moon, etc.)
- **When Relevant**: Layer cards mentioned OR P/T modification questions
- **What it does**:
  - Processes Humility (removes abilities, sets P/T to 1/1)
  - Processes Dress Down (removes abilities, keeps P/T)
  - Processes Blood Moon (nonbasic lands → Mountains)
  - Processes Urborg (all lands are Swamps)
  - Updates game state flags
  - Applies layer effects in correct order

##### B. CombatResolutionModule
- **Purpose**: Resolve combat scenarios
- **When Relevant**: Combat verbs detected (block, attack, damage)
- **What it does**:
  - Converts question to combat scenario
  - Uses full `CombatEngine` for calculations
  - Handles keywords: first strike, deathtouch, trample, lifelink
  - Calculates damage assignment
  - Determines survivors/deaths
  - Respects game state from ContinuousEffects

##### C. StateBasedActionsModule
- **Purpose**: Check state-based actions (death, damage)
- **When Relevant**: Death/damage mentioned
- **What it does**:
  - Checks for lethal damage
  - Applies deathtouch rules
  - Determines what dies
  - Checks indestructible

##### D. ZoneTransitionsModule
- **Purpose**: Handle zone changes (triggers, replacement effects)
- **When Relevant**: Zone words detected (dies, exile, blink)
- **What it does**:
  - Processes replacement effects (Rest in Peace, etc.)
  - Handles triggers
  - Manages zone transitions

##### E. KeywordProcessorModule
- **Purpose**: Explain keyword abilities
- **When Relevant**: Single keyword question
- **What it does**:
  - Provides keyword definitions
  - Explains interactions

**Module Interface**:
```typescript
interface ReasoningModule {
  id: ModuleId;
  name: string;
  isRelevant(input: ModuleInput): boolean;
  execute(input: ModuleInput): Promise<ModuleOutput>;
}
```

**Game State Sharing**:
Modules share an `EvaluatedGameState` object that tracks:
- `powerToughness`: Current P/T of creatures
- `flags`: Special flags (e.g., "all-creatures-lose-abilities")
- `continuousEffects`: Active layer effects
- Updated by each module and passed to the next

---

### 5. Answer Post-Processor (`answer-post-processor.ts`)

**Purpose**: Resolve contradictions and clarify outcomes

**What it does**:
1. **Detects Contradictions**:
   - Abilities mentioned but removed (Humility/Dress Down)
   - P/T values mentioned but modified
   - Conflicting rulings from different modules

2. **Resolves Contradictions**:
   - Adds clarifications (e.g., "Note: Abilities removed by Humility")
   - Corrects P/T references
   - Merges conflicting explanations

3. **Clarifies Outcomes**:
   - Ensures final answer is consistent
   - Adds context about why certain outcomes occur

**Example**:
- **Input**: "5/5 with trample blocked by 2/2 with deathtouch, Humility in play"
- **Module Output**: Mentions trample and deathtouch
- **Post-Processor**: Adds "Note: All abilities removed by Humility, so neither trample nor deathtouch apply"

---

### 6. Rules Kernel (`rules-kernel.ts`)

**Purpose**: Core deterministic rules engine

**What it does**:
- Handles combat resolution calculations
- Applies keyword rules (deathtouch, trample, first strike, etc.)
- Manages state-based actions
- Provides rule citations (CR 702.x, CR 510.x, etc.)

**Key Methods**:
- `handleCombatOutcome()`: Full combat simulation
- `handleWhatDies()`: State-based action checks
- `handleFinalCharacteristics()`: Layer calculations

---

## 🔄 Complete Query Flow Example

### Example: "A 5/5 with trample is blocked by a 2/2 with deathtouch and Humility is in play."

#### Step 1: Question Analysis
```
cardNames: ["Humility"]
keywords: ["trample", "deathtouch"]
ptValues: [{power: 5, toughness: 5}, {power: 2, toughness: 2}]
mentionsCombat: true
mentionsInteraction: true
```

#### Step 2: Intent Classification
**Verb-Based Detector**:
- Detects: "blocked" → CombatResolution
- Detects: "Humility" (layer card) → CardInteraction
- Confidence: CombatResolution (0.9), CardInteraction (0.7)
- Result: Compound query detected

**Multi-Intent Classifier** (if verb-based confidence < 0.65):
- Confirms: CombatResolution + CardInteraction
- Pattern: `combat-with-layers`

#### Step 3: Multi-Intent Routing
```
intents: [
  { intent: "CombatResolution", confidence: 0.9 },
  { intent: "CardInteraction", confidence: 0.7 }
]
isCompound: true
compoundPattern: "combat-with-layers"
executionOrder: ["ContinuousEffects", "CombatResolution"]
```

#### Step 4: Module Execution

**Module 1: ContinuousEffects**
- Detects: "Humility"
- Actions:
  - Sets flag: `all-creatures-lose-abilities`
  - Sets flag: `all-creatures-1-1`
  - Updates game state: All creatures → 1/1
- Output:
  - Ruling: "All creatures lose all abilities and become 1/1 due to Humility"
  - Citation: "CR 613.1, CR 613.6, CR 613.7"
  - Updated game state passed to next module

**Module 2: CombatResolution**
- Receives: Modified game state (creatures are 1/1, no abilities)
- Actions:
  - Builds combat scenario: 1/1 vs 1/1 (no keywords)
  - Calculates damage: Each deals 1 damage
  - Determines outcome: Both die
- Output:
  - Ruling: "Each creature deals 1 damage to the other. Both creatures die."
  - Citation: "CR 510.1"

#### Step 5: Answer Aggregation
- Combines rulings from both modules
- Post-processor adds clarification about ability removal
- Final answer:
  ```
  "Due to Humility, both creatures become 1/1 and lose all abilities. 
  Each deals 1 damage to the other and both die.
  
  Note: Trample and deathtouch do not apply because all abilities are 
  removed by Humility."
  ```

---

## 🗂️ Key Data Structures

### AnalyzedQuestion
```typescript
{
  text: string;
  normalizedText: string;
  cardNames: string[];
  keywords: string[];
  ptValues: Array<{power: number, toughness: number}>;
  features: QuestionFeatures;
  mentionsCombat: boolean;
  mentionsTiming: boolean;
  mentionsInteraction: boolean;
}
```

### MultiIntentResult
```typescript
{
  intents: Array<{
    intent: IntentKind;
    confidence: number;
    reasons: string[];
  }>;
  primary: { intent: IntentKind; confidence: number };
  isCompound: boolean;
  compoundPattern?: string;
  executionOrder: IntentKind[];
  analysis: AnalyzedQuestion;
}
```

### ModuleOutput
```typescript
{
  moduleId: ModuleId;
  gameState: EvaluatedGameState;
  rulings: ModuleRuling[];
  explanation: string;
  citations: string[];
  wasRelevant: boolean;
  executionTimeMs: number;
}
```

### EvaluatedGameState
```typescript
{
  powerToughness: Record<string, CreatureStats>;
  flags: Set<string>;  // e.g., "all-creatures-lose-abilities"
  continuousEffects: Array<{
    source: string;
    layer: number;
    effect: string;
  }>;
}
```

---

## 🎛️ Configuration & Entry Points

### Main Entry Point: `server.ts`
- Express API server
- Endpoint: `POST /api/process`
- Uses `CD12Orchestrator` (wrapper around `SemanticModularOrchestrator`)

### Orchestrator: `cd12-orchestrator.ts`
- Wraps `SemanticModularOrchestrator`
- Provides training data logging
- Handles feedback collection

### Core Orchestrator: `semantic-orchestrator.ts`
- Main processing logic
- Routes to modular system for compound queries
- Falls back to handlers for simple queries
- Manages LLM availability

---

## 🔧 Key Design Patterns

### 1. **Modular Architecture**
- Each reasoning module is independent
- Modules communicate via shared game state
- Easy to add new modules

### 2. **Hybrid Classification**
- Fast path (verb-based) for speed
- LLM fallback for accuracy
- Confidence-based routing

### 3. **Dependency Resolution**
- Modules execute in dependency order
- ContinuousEffects → CombatResolution → StateBasedActions

### 4. **State Accumulation**
- Game state accumulates through module execution
- Each module builds on previous module's state

### 5. **Contradiction Resolution**
- Post-processor ensures consistency
- Clarifies edge cases
- Handles ability removal scenarios

---

## 📈 Performance Characteristics

### Fast Path (Verb-Based Only)
- **Latency**: < 50ms
- **Accuracy**: ~85% for simple queries
- **Offline**: ✅ Yes

### LLM Path (Multi-Intent Classifier)
- **Latency**: 500-2000ms (depends on Ollama)
- **Accuracy**: ~95% for complex queries
- **Offline**: ❌ No (requires Ollama)

### Module Execution
- **Latency**: 10-100ms per module
- **Parallel**: ❌ No (sequential due to dependencies)
- **Caching**: ✅ Yes (question-level caching)

---

## 🧪 Testing & Monitoring

### Test Coverage
- 100+ test cases in `mtg-judge-tool-dev/__tests__/`
- Compound query tests
- Card detection tests
- Module integration tests

### Monitoring
- Training data logger (CD13)
- Routing accuracy auditor (CD14)
- Disagreement tracking (LLM vs Symbolic)
- Performance metrics

---

## 🚀 Future Enhancements

Potential areas for improvement:
1. **Parallel Module Execution**: Where dependencies allow
2. **Module Caching**: Cache module outputs for common patterns
3. **Learning System**: Use training data to improve routing
4. **More Modules**: Add modules for specific card types
5. **Better LLM Integration**: Fine-tune prompts based on feedback

---

## 📚 Key Files Reference

### Core Components
- `question-analyzer.ts` - Question analysis
- `verb-based-detector.ts` - Fast intent detection
- `multi-intent-classifier.ts` - LLM intent classification
- `multi-intent-router.ts` - Intent routing
- `intent-composition-orchestrator.ts` - Module orchestration
- `reasoning-modules.ts` - Module implementations
- `answer-post-processor.ts` - Contradiction resolution

### Handlers (Legacy, still used for simple queries)
- `combat-resolution-handler.ts`
- `card-interaction-handler.ts`
- `keyword-rules-handler.ts`
- etc.

### Entry Points
- `server.ts` - Express API
- `cd12-orchestrator.ts` - Main orchestrator wrapper
- `semantic-orchestrator.ts` - Core orchestrator

---

This architecture provides a robust, scalable system for handling complex MTG rules questions with high accuracy and explainability.


