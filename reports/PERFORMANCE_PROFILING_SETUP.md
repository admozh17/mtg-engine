# Performance Profiling Setup

**Date**: 2024-12-19  
**Status**: ✅ **IMPLEMENTED**

---

## What Was Added

### 1. Performance Profiler Utility
**File**: `backend/src/utils/performance-profiler.ts`

A comprehensive profiling utility that provides:
- High-resolution timing using `performance.now()` or `process.hrtime()`
- Stage-by-stage timing tracking
- Summary statistics (avg, min, max per stage)
- Slowest stages identification
- Metadata tracking

### 2. Timing Instrumentation

Added timing logs to key areas:

#### Question Analyzer
- **File**: `backend/src/adaptive/core/question-analyzer.ts`
- **Logs**: `[TIMER] QuestionAnalyzer.analyze took Xms`
- **Threshold**: Logs if > 10ms

#### Semantic Orchestrator
- **File**: `backend/src/adaptive/orchestrator/semantic-orchestrator.ts`
- **Logs**: 
  - `[TIMER] SemanticOrchestrator.processQuestion (compound) took Xms`
  - `[TIMER] SemanticOrchestrator.processQuestion (handler) took Xms`
- **Threshold**: Logs if > 100ms

#### Intent Composition Orchestrator
- **File**: `backend/src/adaptive/modular/intent-composition-orchestrator.ts`
- **Logs**: 
  - `[TIMER] IntentCompositionOrchestrator.compose took Xms`
  - `[TIMER] Module {moduleId} took Xms` (per module)
- **Threshold**: Logs if > 50ms

#### Continuous Effects Module
- **File**: `backend/src/adaptive/modular/reasoning-modules.ts`
- **Logs**: `[TIMER] ContinuousEffectsModule.execute took Xms`
- **Threshold**: Logs if > 50ms

#### Combat Resolution Module
- **File**: `backend/src/adaptive/modular/reasoning-modules.ts`
- **Logs**: 
  - `[TIMER] CombatResolutionModule.scenarioConversion took Xms`
  - `[TIMER] CombatEngine.resolve took Xms`
  - `[TIMER] CombatResolutionModule.outputConversion took Xms`
  - `[TIMER] CombatResolutionModule.execute took Xms`
- **Threshold**: Logs if > 10-50ms depending on stage

### 3. Benchmark Script
**File**: `backend/scripts/benchmark-performance.ts`

Comprehensive benchmark script that:
- Tests multiple question categories:
  - Simple queries (single card, keywords, rules)
  - Complex combat queries (layers, multiple cards)
  - Card lookup questions
  - LLM fallback scenarios
- Tracks:
  - Total latency per query
  - Success/failure rates
  - Module execution
  - Category breakdowns
- Saves results to `benchmark_results.json`

**Usage**: `npm run benchmark`

---

## Initial Benchmark Results

**Test Date**: 2024-12-19  
**Total Questions**: 11  
**Success Rate**: 100%

### Performance Statistics

- **Average Time**: 12.85 seconds per question
- **Min Time**: 8.3 seconds
- **Max Time**: 26.1 seconds
- **Range**: 8.3s - 26.1s

### By Category

| Category | Questions | Avg Time | Notes |
|----------|-----------|----------|-------|
| simple-card | 1 | 26.1s | Slowest - likely LLM fallback |
| simple-keyword | 1 | 8.5s | Fast - uses KeywordProcessor module |
| simple-rules | 1 | 11.0s | Medium |
| combat-layers | 1 | 10.1s | Uses 3 modules |
| combat-layers-timestamp | 1 | 8.3s | Fastest - uses 2 modules |
| combat-keywords | 1 | 13.0s | No modules (legacy handler) |
| card-lookup | 3 | 13.0s | No modules (legacy handler) |
| llm-fallback | 2 | 12.8s | LLM calls |

### Observations

1. **Module Usage**: Questions using the modular system (ContinuousEffects, CombatResolution) are faster (8-10s) than those using legacy handlers (13-26s).

2. **LLM Calls**: Questions requiring LLM fallback are slower (12-26s), with "Lightning Bolt" taking 26s.

3. **Combat with Modules**: Complex combat queries with multiple modules (ContinuousEffects + CombatResolution) perform well (8-10s).

4. **Legacy Handlers**: Questions routed to legacy handlers show no modules executed and take longer (13-26s).

---

## Next Steps for Optimization

### Priority 1: Identify LLM Bottlenecks
- Add timing to LLM calls (Ollama requests)
- Track LLM call count per request
- Identify which questions trigger LLM fallback unnecessarily

### Priority 2: Optimize Legacy Handler Path
- Investigate why some questions don't use modular system
- Add timing to legacy handlers
- Consider routing more questions to modular system

### Priority 3: Module Execution Optimization
- Profile individual module execution times
- Identify slow modules
- Optimize timestamp conflict resolver if needed

### Priority 4: Caching
- Add caching for:
  - Card name lookups
  - Intent classification results
  - Module outputs for identical questions

---

## How to Use

### Run Benchmarks
```bash
cd backend
npm run benchmark
```

### View Timing Logs
```bash
tail -f /tmp/backend.log | grep "\[TIMER\]"
```

### Analyze Results
```bash
cat benchmark_results.json | jq '.summary'
```

---

## Files Modified

1. `backend/src/utils/performance-profiler.ts` - New profiler utility
2. `backend/src/adaptive/core/question-analyzer.ts` - Added timing
3. `backend/src/adaptive/orchestrator/semantic-orchestrator.ts` - Added timing
4. `backend/src/adaptive/modular/intent-composition-orchestrator.ts` - Added timing
5. `backend/src/adaptive/modular/reasoning-modules.ts` - Added timing to modules
6. `backend/scripts/benchmark-performance.ts` - New benchmark script
7. `backend/package.json` - Added benchmark script

---

## Performance Targets

Based on initial results, target improvements:

- **Simple queries**: < 5s (currently 8-26s)
- **Complex combat**: < 8s (currently 8-13s)
- **LLM fallback**: < 15s (currently 12-26s)

Key areas to optimize:
1. Reduce LLM call latency
2. Route more questions to modular system
3. Add caching for repeated queries
4. Optimize card name extraction
5. Parallelize independent module execution


