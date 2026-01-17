# Compound Question Failure Diagnosis

**Date**: 2024-12-19  
**Issue**: Compound questions with multiple cards are failing - system stops after processing continuous effects and doesn't continue to combat resolution.

---

## Problem Summary

### Failing Questions

1. **"A 5/5 creature with trample is blocked by a 2/2 with deathtouch and dress down is on the field"**
   - **Expected**: Should process Dress Down (Layer 6) → Combat Resolution (damage calculation)
   - **Actual**: Only processes Dress Down, stops there
   - **Modules Executed**: `['ContinuousEffects', 'KeywordProcessor']`
   - **Missing**: `CombatResolution`

2. **"A 5/5 creature with trample is blocked by a 2/2 with deathtouch and humility and opalescence is on the field"**
   - **Expected**: Should process Humility + Opalescence (timestamp conflict) → Combat Resolution
   - **Actual**: Only processes Humility, no timestamp conflict shown, no combat
   - **Modules Executed**: `['ContinuousEffects', 'KeywordProcessor']`
   - **Missing**: `CombatResolution`, timestamp conflict explanation

---

## Root Cause Analysis

### Issue #1: Wrong Compound Pattern Detection

**Current Behavior**:
- Question: "A 5/5 creature with trample is blocked by a 2/2 with deathtouch and dress down is on the field"
- **Detected Pattern**: `keyword-conflict` (because it has deathtouch + trample)
- **Required Modules**: `['KeywordProcessor', 'CombatResolution']`
- **But**: Pattern detection happens BEFORE checking for layer cards, so `combat-with-layers` pattern is not detected

**The Problem**:
- The `keyword-conflict` pattern matches first (deathtouch + trample)
- The `combat-with-layers` pattern should also match (combat + dress down)
- But pattern detection only returns ONE pattern, not multiple
- The `combat-with-layers` pattern has higher priority (should include `ContinuousEffects`)

**Code Location**: `multi-intent-router.ts` - `detectCompoundPattern()` method

### Issue #2: Empty Intents Array

**Current Behavior**:
- `multiIntent.intents = []` (empty array)
- `determineRequiredModules()` relies on `multiIntent.intents` to map intents to modules (step 3)
- Since `intents` is empty, step 3 adds no modules
- Only compound pattern detection (step 1) adds modules

**The Problem**:
- When compound pattern is detected, the system relies ONLY on the pattern's `requiredModules`
- But if the wrong pattern is detected, wrong modules are added
- The explicit checks (steps 4-6) in `determineRequiredModules` should still work, but they're not being triggered

**Code Location**: `intent-composition-orchestrator.ts` - `determineRequiredModules()` method

### Issue #3: Pattern Priority/Ordering

**Current Behavior**:
- `keyword-conflict` pattern matches: deathtouch + trample
- `combat-with-layers` pattern should also match: combat + dress down
- But only the FIRST matching pattern is returned

**The Problem**:
- Pattern detection returns the first match, not the most specific match
- `combat-with-layers` is more specific (includes layer cards) but may not be checked first
- Need to prioritize patterns that include more modules or are more specific

**Code Location**: `multi-intent-router.ts` - `detectCompoundPattern()` method

### Issue #4: Timestamp Conflict Not Detected

**Current Behavior**:
- Question: "humility and opalescence is on the field"
- `extractLayerCards()` should find both cards
- But timestamp conflict resolution only runs if `detectedCards.length >= 2`
- The issue is that the question text might not have both cards detected properly

**The Problem**:
- `extractLayerCards()` searches for card names in text
- If the question format is "humility and opalescence is on the field", both should be found
- But maybe the text normalization is losing one of them

**Code Location**: `reasoning-modules.ts` - `extractLayerCards()` method

---

## What I Need to Fix

### 1. Pattern Detection Priority
- **File**: `multi-intent-router.ts`
- **Method**: `detectCompoundPattern()`
- **Fix**: Prioritize more specific patterns (e.g., `combat-with-layers` over `keyword-conflict` when both match)
- **Or**: Allow multiple patterns to match and merge their `requiredModules`

### 2. Explicit Module Detection
- **File**: `intent-composition-orchestrator.ts`
- **Method**: `determineRequiredModules()`
- **Fix**: Ensure steps 4-6 (explicit checks) always run, even when compound pattern is detected
- **Current**: Steps 4-6 should add `ContinuousEffects` and `CombatResolution`, but they're not

### 3. Combat Detection Regex
- **File**: `intent-composition-orchestrator.ts`
- **Line**: 285
- **Current**: `/\b(blocked?|attacks?|damage\s+assignment|combat\s+damage)\b/i`
- **Issue**: Should match "blocked" but maybe word boundary issue
- **Fix**: Verify regex works, or make it more robust

### 4. Timestamp Conflict Detection
- **File**: `reasoning-modules.ts`
- **Method**: `extractLayerCards()`
- **Fix**: Ensure both "humility" and "opalescence" are detected in "humility and opalescence is on the field"
- **Test**: Add logging to see what cards are detected

---

## Debug Information Needed

To fully diagnose, I need:

1. **Full debug output** from a failing request showing:
   - What compound pattern was detected
   - What `requiredModules` were determined
   - What `executionOrder` was calculated
   - What modules actually executed

2. **Pattern detection logs** showing:
   - All patterns that matched
   - Which pattern was selected
   - Why other patterns were rejected

3. **Module execution logs** showing:
   - Which modules were checked for relevance
   - Which modules passed `isRelevant()` check
   - Why `CombatResolution` module wasn't executed

4. **Card detection logs** showing:
   - What cards were detected by `extractLayerCards()`
   - Why timestamp conflict wasn't detected

---

## Proposed Fixes

### Fix #1: Improve Pattern Detection Priority

```typescript
// In multi-intent-router.ts - detectCompoundPattern()
// Sort patterns by specificity (more modules = more specific)
const sortedPatterns = COMPOUND_PATTERNS.sort((a, b) => 
  b.requiredModules.length - a.requiredModules.length
);

// Check patterns in order of specificity
for (const pattern of sortedPatterns) {
  if (pattern.detect(analysis)) {
    return pattern;
  }
}
```

### Fix #2: Always Run Explicit Checks

```typescript
// In intent-composition-orchestrator.ts - determineRequiredModules()
// Steps 4-6 should ALWAYS run, regardless of compound pattern
// Move them outside the conditional check
```

### Fix #3: Merge Multiple Patterns

```typescript
// Allow multiple patterns to match and merge their requiredModules
const matchingPatterns = COMPOUND_PATTERNS.filter(p => p.detect(analysis));
if (matchingPatterns.length > 0) {
  const allModules = new Set();
  for (const pattern of matchingPatterns) {
    pattern.requiredModules.forEach(m => allModules.add(m));
  }
  return Array.from(allModules);
}
```

---

## Next Steps

1. Add comprehensive logging to see exactly what's happening
2. Fix pattern detection to prioritize more specific patterns
3. Ensure explicit module checks always run
4. Test with both failing questions
5. Verify timestamp conflicts are detected correctly


