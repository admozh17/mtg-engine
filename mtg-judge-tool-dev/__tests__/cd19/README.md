# CD19 Test Suite

Comprehensive test suite for CD19 Multi-Intent Classification system.

## Test Files

- `multi-intent-classification.test.ts` - Main test suite with 14 test cases covering:
  - Multi-intent (compound) queries (6 tests)
  - Single-intent control cases (6 tests)
  - Stress tests with 3+ intents (2 tests)
  - Integration validation (4 tests)

## Running Tests

```bash
# Run all CD19 tests
npm test -- src/__tests__/cd19/

# Run with verbose output
npm test -- src/__tests__/cd19/ --reporter=verbose

# Run a specific test
npm test -- src/__tests__/cd19/multi-intent-classification.test.ts
```

## Test Categories

### Multi-Intent Tests
Tests compound queries that require multiple reasoning modules:
1. Combat + Layers (Humility + combat)
2. Triggers + Replacement (Dredge + Rest in Peace)
3. ETB + Stack Timing (Aether Vial + Lightning Bolt)
4. Keyword Conflicts (Hexproof + Protection)
5. Static Layer Effects + Combat (Gravity Well + combat)
6. Copy + Layer System (Clone + counters)

### Single-Intent Tests
Baseline tests for single-intent routing:
1. Pure Combat
2. Simple Replacement
3. State-Based Actions
4. Layer System
5. Trigger Resolution
6. Copying

### Stress Tests
Complex queries with 3+ intents:
1. Triple Intent (Combat + Keywords + Layers)
2. Timing + Zones + Triggers

## Validation Criteria

Each test validates:
- **Routing Correctness**: Intent matches expected intent(s)
- **Confidence Threshold**: Confidence > 0.4 (or > 0.5 for single-intent)
- **Answer Quality**: Answer is non-empty and relevant
- **Citations**: Includes relevant CR citations
- **Execution Order**: For compound queries, modules execute in correct order
- **Modular System**: Compound queries use modular composition

## Expected Behavior

### Compound Queries
- Should route to multiple intents
- Should use modular system (`modularSystem.isCompound = true`)
- Should execute multiple reasoning modules
- Should have proper execution order (e.g., layers before combat)

### Single-Intent Queries
- Should route to single intent
- Should have high confidence (> 0.5)
- May or may not use modular system (depending on complexity)

## Debugging

Tests log detailed information:
- Question text
- Expected vs. routed intents
- Confidence scores
- Answer preview
- Modular system details (if applicable)

Check console output for detailed trace information.

## Notes

- Tests require Ollama to be running for LLM classification
- Tests will fall back to feature-based routing if Ollama is unavailable
- Test timeout is 30 seconds per test (60 seconds for stress tests)
- Some tests may fail if Ollama model is not properly configured



