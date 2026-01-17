# Testing Instructions - CD2/CD3 Optimized System

**Date**: 2024-12-19  
**Status**: ✅ **READY FOR TESTING**

---

## ✅ System Status

### Backend ✅
- **URL**: http://localhost:3001
- **Status**: Running correctly
- **Response**: The JSON message you see is correct - it's telling you to use the frontend
- **API Endpoint**: POST http://localhost:3001/api/process

### Frontend ✅
- **URL**: http://localhost:3000
- **Status**: Should be accessible in browser

---

## How to Test

### Option 1: Use the Frontend (Recommended)

1. **Open Browser**: Navigate to http://localhost:3000

2. **You should see**:
   - A question input box
   - "Arcane Arbiter" header
   - Example questions button

3. **Test Queries**:
   - Type: "What is trample?"
   - Click "Ask" or press Enter
   - Wait for response (6-10s first time)

4. **Test Cache**:
   - Run the same query again
   - Should be much faster (75-100ms) - **60-120x speedup!**

### Option 2: Test API Directly (Advanced)

You can also test the backend API directly using curl:

```bash
# Test simple query
curl -X POST http://localhost:3001/api/process \
  -H "Content-Type: application/json" \
  -d '{"question": "What is trample?"}'

# Test compound query
curl -X POST http://localhost:3001/api/process \
  -H "Content-Type: application/json" \
  -d '{"question": "A 5/5 creature with trample is blocked by a 2/2 with deathtouch and dress down is on the field"}'
```

---

## Recommended Test Queries

### 1. Simple Keyword
**Question**: "What is trample?"

**Expected**:
- Uses `KeywordProcessor` module
- Fast response
- Includes citation

### 2. Timestamp Ordering (Best for Testing)
**Question**: "How do Humility and Opalescence interact?"

**Expected**:
- Uses `ContinuousEffects` module
- Includes timestamp ordering explanation
- Mentions both scenarios
- Cites CR 613.7
- **First run**: ~7-8s
- **Cached run**: ~75ms (100x faster!)

### 3. Compound Combat Query (Best Performance)
**Question**: "A 5/5 creature with trample is blocked by a 2/2 with deathtouch and dress down is on the field"

**Expected**:
- Uses `ContinuousEffects`, `KeywordProcessor`, `CombatResolution` modules
- Correctly identifies:
  - Dress Down removes abilities
  - Damage calculation
  - Which creature dies
- **First run**: ~9s
- **Cached run**: ~78ms (119x faster!)

---

## What You Should See

### Performance
- **First query**: 6-10 seconds
- **Same query again**: 75-100 milliseconds (60-120x faster!)

### Response Format
- **Answer**: Clear, concise ruling
- **Explanation**: Bullet points with details
- **Citations**: Rule numbers (e.g., CR 613.7, CR 702.19)
- **Sections**: Organized with headers (Continuous Effects, Combat Damage, etc.)

### Example Response Structure
```
**Continuous Effects:**
• Creatures lose all abilities until end of turn due to Dress Down.

**Combat Damage:**
• 5/5 Attacker deals 5 damage to 2/2 Blocker
• 2/2 Blocker deals 2 damage to 5/5 Attacker

**State-Based Actions:**
• 2/2 Blocker is destroyed
```

---

## Troubleshooting

### Frontend Not Loading

1. **Check if it's compiling**:
   ```bash
   tail -f /tmp/frontend.log
   ```
   Look for "ready" or "compiled" messages

2. **Try accessing directly**:
   - Open http://localhost:3000 in browser
   - Wait 10-20 seconds for first compilation

3. **Check for errors**:
   ```bash
   tail -50 /tmp/frontend.log | grep -i error
   ```

### Backend Not Responding

1. **Check backend logs**:
   ```bash
   tail -f /tmp/backend.log
   ```

2. **Test health endpoint**:
   ```bash
   curl http://localhost:3001/api/health
   ```

3. **Restart backend**:
   ```bash
   cd mtg-judge-tool-production/backend
   pkill -f "tsx.*server"
   npx tsx src/server.ts > /tmp/backend.log 2>&1 &
   ```

### Cache Not Working

1. **Check cache directory**:
   ```bash
   ls -la mtg-judge-tool-production/backend/cache/llm/
   ```

2. **Clear cache and retest**:
   ```bash
   rm -rf mtg-judge-tool-production/backend/cache/llm/*
   ```

---

## Performance Verification

### Check Cache Hits
```bash
tail -f /tmp/backend.log | grep "CACHED"
```

### Check Module Timing
```bash
tail -f /tmp/backend.log | grep "\[TIMER\]"
```

### Check Parallel Execution
```bash
tail -f /tmp/backend.log | grep "\[ParallelExecutor\]"
```

---

## Expected Results

### Performance
- ✅ Cold queries: 8-10s average
- ✅ Warm queries: 75-100ms average
- ✅ Cache speedup: 60-120x

### Accuracy
- ✅ Success rate: 100%
- ✅ Citations: Present
- ✅ Answer quality: No degradation

---

## Quick Test Checklist

- [ ] Frontend loads at http://localhost:3000
- [ ] Can submit questions
- [ ] Responses are accurate
- [ ] Citations are present
- [ ] Second run is faster (cache working)
- [ ] No errors in browser console

---

## You're All Set! 🚀

The backend response you saw is **correct** - it's just telling you to use the frontend. 

**Next Step**: Open http://localhost:3000 in your browser and start testing!

