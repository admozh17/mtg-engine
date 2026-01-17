# Performance Analysis Report

**Date**: 2024-12-19  
**Benchmark Run**: Initial profiling with timing instrumentation

---

## Executive Summary

**Average Response Time**: 11.9 seconds per question  
**Range**: 8.5s - 16.5s  
**Success Rate**: 100%

### Key Findings

1. **LLM Calls are the Primary Bottleneck**
   - OllamaClient.generate: 3.0-3.5 seconds per call
   - Multiple LLM calls per question can add up to 10-15 seconds

2. **Question Analyzer Has High Variance**
   - Range: 27ms - 631ms
   - Average: ~150ms
   - Some questions take 400-600ms (likely card name extraction)

3. **Modular System is Fast When Used**
   - Questions using modules: 8.5-10.9s
   - Questions using legacy handlers: 12.5-16.5s

4. **Module Execution Times Not Yet Visible**
   - Need to check logs for module-level timing
   - Overall compose time: 8.8s (includes all modules)

---

## Detailed Timing Breakdown

### LLM Calls (OllamaClient.generate)
- **Average**: ~3.2 seconds per call
- **Fetch Time**: ~3.0-3.5 seconds
- **Impact**: High - LLM calls dominate total time

### Question Analyzer
- **Fastest**: 27ms
- **Slowest**: 631ms
- **Average**: ~150ms
- **Bottleneck**: Card name extraction (likely dictionary lookups)

### Semantic Orchestrator
- **Compound queries**: 8.8s
- **Handler path**: 10.9s - 15.0s
- **Includes**: Analysis, routing, module execution, LLM calls

### Module Execution
- **ContinuousEffects**: Not yet profiled in detail
- **CombatResolution**: Not yet profiled in detail
- **Overall compose**: 8.8s for compound queries

---

## Performance by Question Category

| Category | Avg Time | Notes |
|----------|----------|-------|
| simple-card | 16.5s | Slowest - likely LLM fallback |
| simple-keyword | 8.8s | Fast - uses KeywordProcessor |
| simple-rules | 11.2s | Medium |
| combat-layers | 10.9s | Uses 3 modules |
| combat-layers-timestamp | 8.5s | Fastest - uses 2 modules |
| combat-keywords | 12.5s | No modules (legacy) |
| card-lookup | 12.8s | No modules (legacy) |
| llm-fallback | 11.9s | LLM calls |

---

## Identified Bottlenecks

### 1. LLM Call Latency (HIGH PRIORITY)
- **Issue**: Each Ollama call takes 3-3.5 seconds
- **Impact**: Questions requiring LLM fallback take 12-16 seconds
- **Recommendations**:
  - Cache LLM responses for common questions
  - Use faster/smaller models for simple classifications
  - Batch multiple LLM calls if possible
  - Consider streaming responses

### 2. Question Analyzer Variance (MEDIUM PRIORITY)
- **Issue**: Card name extraction takes 27ms - 631ms (23x variance)
- **Impact**: Adds 400-600ms to some questions
- **Recommendations**:
  - Optimize card dictionary lookups (use Map instead of array search)
  - Cache normalized card names
  - Pre-compute card name indexes
  - Use faster fuzzy matching algorithm

### 3. Legacy Handler Path (MEDIUM PRIORITY)
- **Issue**: Questions not using modular system take 12-16s vs 8-11s
- **Impact**: 30-50% slower for non-modular questions
- **Recommendations**:
  - Route more questions to modular system
  - Investigate why some questions don't trigger modules
  - Add fallback to modular system when legacy handler fails

### 4. Module Execution (LOW PRIORITY - needs more data)
- **Issue**: Module-level timing not yet visible in logs
- **Impact**: Unknown
- **Recommendations**:
  - Add detailed timing to each module
  - Profile timestamp conflict resolver
  - Check for unnecessary computations

---

## Optimization Recommendations

### Immediate (Quick Wins)

1. **Cache LLM Responses**
   - Hash question text
   - Store responses for 24 hours
   - Expected improvement: 50-70% reduction for repeated questions

2. **Optimize Card Name Extraction**
   - Use Map/Set for O(1) lookups instead of array.includes()
   - Pre-compute normalized card names
   - Expected improvement: 200-400ms per question

3. **Route More to Modular System**
   - Fix routing logic to use modules for card lookup questions
   - Expected improvement: 2-4 seconds per question

### Short-term (1-2 weeks)

4. **Parallel Module Execution**
   - Execute independent modules in parallel
   - Expected improvement: 20-30% for compound queries

5. **Optimize Timestamp Conflict Resolver**
   - Profile and optimize if slow
   - Cache common conflict scenarios

6. **Add Response Caching**
   - Cache full responses for identical questions
   - Expected improvement: 90%+ for cached questions

### Long-term (1+ month)

7. **Faster LLM Models**
   - Use smaller/faster models for classification
   - Use larger models only for complex reasoning

8. **Pre-compute Common Scenarios**
   - Pre-compute answers for common card interactions
   - Store in database for instant lookup

---

## Next Steps

1. ✅ **DONE**: Add timing instrumentation to key areas
2. ✅ **DONE**: Create benchmark script
3. ⏳ **TODO**: Add detailed module-level timing
4. ⏳ **TODO**: Profile card name extraction in detail
5. ⏳ **TODO**: Implement LLM response caching
6. ⏳ **TODO**: Optimize card dictionary lookups
7. ⏳ **TODO**: Route more questions to modular system

---

## Files Created/Modified

### New Files
- `backend/src/utils/performance-profiler.ts` - Profiler utility
- `backend/scripts/benchmark-performance.ts` - Benchmark script
- `PERFORMANCE_PROFILING_SETUP.md` - Setup documentation
- `PERFORMANCE_ANALYSIS_REPORT.md` - This report

### Modified Files
- `backend/src/adaptive/core/question-analyzer.ts` - Added timing
- `backend/src/adaptive/orchestrator/semantic-orchestrator.ts` - Added timing
- `backend/src/adaptive/modular/intent-composition-orchestrator.ts` - Added timing
- `backend/src/adaptive/modular/reasoning-modules.ts` - Added timing to modules
- `backend/src/adaptive/utils/ollama-client.ts` - Added LLM call timing
- `backend/package.json` - Added benchmark script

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

## Performance Targets

Based on current analysis, target improvements:

| Category | Current | Target | Improvement |
|----------|---------|--------|-------------|
| Simple queries | 8-16s | < 5s | 50-70% |
| Complex combat | 8-13s | < 8s | 20-40% |
| LLM fallback | 12-16s | < 10s | 30-40% |
| Cached queries | N/A | < 100ms | 99%+ |

---

## Conclusion

The system is functional but has clear performance bottlenecks:
1. **LLM calls** dominate response time (3-3.5s each)
2. **Card name extraction** has high variance (27-631ms)
3. **Legacy handlers** are slower than modular system

With the timing instrumentation in place, we can now:
- Identify exactly where time is spent
- Measure impact of optimizations
- Track performance improvements over time

Next steps: Implement caching and optimize the identified bottlenecks.


