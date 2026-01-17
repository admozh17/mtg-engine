# Manual Testing Guide - CD2/CD3 Optimized System

**Date**: 2024-12-19  
**Status**: Ready for Manual Testing

---

## System Status

### Backend
- **URL**: http://localhost:3001
- **Health Check**: http://localhost:3001/api/health
- **Status**: ✅ Running with CD2/CD3 optimizations

### Frontend
- **URL**: http://localhost:3000
- **Status**: ✅ Running

---

## Features Enabled

### CD2 Optimizations ✅
- ✅ LLM Response Caching
- ✅ Optimized Card Lookup (Map-based)
- ✅ Route to Modular System by Default
- ✅ Module-Level Timing Logs

### CD3 Optimizations ✅
- ✅ Parallel Module Execution
- ✅ Dependency-Aware Execution Planning
- ✅ Performance Tracking

---

## Test Queries

### 1. Simple Keyword Query
**Question**: "What is trample?"

**Expected**:
- Uses `KeywordProcessor` module
- Fast response (< 7s first time, < 100ms cached)
- Includes citation

### 2. Compound Combat Query (Best Performance)
**Question**: "A 5/5 creature with trample is blocked by a 2/2 with deathtouch and dress down is on the field"

**Expected**:
- Uses `ContinuousEffects`, `KeywordProcessor`, `CombatResolution` modules
- First run: ~9s
- Cached run: ~78ms (119x faster!)
- Correctly identifies:
  - Dress Down removes abilities
  - Damage calculation
  - Which creature dies

### 3. Timestamp Ordering Query
**Question**: "How do Humility and Opalescence interact?"

**Expected**:
- Uses `ContinuousEffects` module
- Includes timestamp ordering explanation
- Mentions both scenarios
- Cites CR 613.7

### 4. LLM Fallback Query
**Question**: "If a 3/3 indestructible creature is dealt 3 damage, does it die?"

**Expected**:
- Uses LLM fallback
- Correct answer: No (indestructible prevents destruction)
- Response time: ~10s

---

## Performance Expectations

### First Run (Cold Cache)
- Simple queries: 6-8s
- Compound queries: 8-10s
- LLM fallback: 10-12s

### Second Run (Warm Cache)
- Simple queries: 75-100ms (60-80x faster)
- Compound queries: 75-100ms (100-120x faster)
- LLM fallback: Still 10-12s (not cached by default)

---

## What to Look For

### Performance Indicators
1. **Response Time**: Should see significant improvement on repeated queries
2. **Module Timing**: Check browser console for `[TIMER]` logs
3. **Cache Hits**: Second run of same query should be much faster

### Accuracy Indicators
1. **Citations**: Should include rule citations (e.g., CR 613.7)
2. **Completeness**: Answers should be complete and accurate
3. **Formatting**: Should use bullet points and section headers

### Debug Information
- Check browser console for any errors
- Check backend logs: `tail -f /tmp/backend.log`
- Look for `[TIMER]` and `[ParallelExecutor]` logs

---

## Testing Checklist

- [ ] Backend is running (http://localhost:3001/api/health)
- [ ] Frontend is running (http://localhost:3000)
- [ ] Can submit questions
- [ ] Responses are accurate
- [ ] Citations are present
- [ ] Second run of same query is faster (cache working)
- [ ] No errors in console
- [ ] Module timing logs visible (if debug enabled)

---

## Troubleshooting

### Backend Not Starting
```bash
cd mtg-judge-tool-production/backend
npm install
npx tsx src/server.ts
```

### Frontend Not Starting
```bash
cd mtg-judge-tool-production/frontend
npm install
npm run dev
```

### Check Logs
```bash
# Backend logs
tail -f /tmp/backend.log

# Frontend logs
tail -f /tmp/frontend.log
```

### Clear Cache
```bash
# Clear LLM cache
rm -rf mtg-judge-tool-production/backend/cache/llm/*
```

---

## Performance Monitoring

### View Timing Logs
```bash
tail -f /tmp/backend.log | grep "\[TIMER\]"
```

### View Parallel Execution
```bash
tail -f /tmp/backend.log | grep "\[ParallelExecutor\]"
```

### View Cache Hits
```bash
tail -f /tmp/backend.log | grep "CACHED"
```

---

## Expected Results

### Performance
- **Cold queries**: 8-10s average
- **Warm queries**: 75-100ms average
- **Cache speedup**: 60-120x

### Accuracy
- **Success rate**: 100%
- **Citations**: Present in all responses
- **Answer quality**: No degradation

---

## Next Steps

1. Test various query types
2. Verify cache is working (run same query twice)
3. Check accuracy of responses
4. Monitor performance improvements
5. Report any issues or unexpected behavior

