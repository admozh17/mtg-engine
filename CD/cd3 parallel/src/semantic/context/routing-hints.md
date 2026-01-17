# Magic: The Gathering Rules Routing Primer

Use these routing hints to identify which rules modules are needed to answer the question.
**Do not simulate gameplay or calculate outcomes.** Only identify the relevant rule domains.

---

## Core Concepts

### Power/Toughness
- Represented as `X/X` (e.g., `5/5`, `2/2`, `3/3`)
- Indicates creature stats for combat calculations
- **Routes to:** `CombatResolution`

### Keyword Abilities
Keywords determine which rules modules to activate. They may appear alone or in combination.

**Combat Keywords** → `CombatResolution` + `KeywordRules`
- `trample` - Excess damage carries over to player/planeswalker
- `deathtouch` - Any damage is lethal
- `first strike` - Deals damage before regular combat damage
- `double strike` - Deals damage in both first strike and regular steps
- `lifelink` - Damage causes life gain
- `menace` - Must be blocked by 2+ creatures
- `vigilance` - Doesn't tap when attacking

**Evasion Keywords** → `KeywordRules` (+ `CombatResolution` if blocking)
- `flying` - Can only be blocked by flying/reach
- `reach` - Can block flying
- `shadow` - Can only block/be blocked by shadow
- `fear` / `intimidate` - Blocking restrictions by color/type
- `skulk` - Can't be blocked by greater power

**Protection Keywords** → `KeywordRules` + potentially `StackTiming`
- `hexproof` - Can't be targeted by opponents
- `shroud` - Can't be targeted by anyone
- `protection from X` - DEBT (Damage, Enchanting, Blocking, Targeting)
- `ward` - Counter unless cost paid
- `indestructible` - Can't be destroyed

**Triggered Ability Markers** → `ZoneReplacement` or `StackTiming`
- `persist` - Returns with -1/-1 counter
- `undying` - Returns with +1/+1 counter
- `dredge` - Replace draw with mill + return
- `cascade` - Cast free spell on cast
- `annihilator` - Sacrifice on attack

---

## Effect-Based Routing Signals

### Stack & Timing Language → `StackTiming`
- "the stack"
- "respond" / "response" / "in response"
- "resolves" / "resolution"
- "priority"
- "fizzle" / "countered"
- "split second"
- "what happens first"
- "before" / "after" (in timing context)

### Replacement Effects → `ZoneReplacement`
- "instead" (key replacement word)
- "exile instead of"
- "graveyard" + "exile" together
- "would go to graveyard"
- "dies" + replacement context
- "if it would"
- Card references: Rest in Peace, Leyline of the Void, Grafdigger's Cage

### Continuous Effects & Layers → `CardInteraction` + `GeneralRules`
- "layer" / "layers"
- "timestamp"
- "dependency"
- "continuous effect"
- "static ability"
- "all creatures" / "each creature" (global effects)
- Card references: Humility, Blood Moon, Urborg, Opalescence, Dress Down

### Zone Transitions → `ZoneReplacement`
- "enters the battlefield" / "ETB"
- "leaves the battlefield" / "LTB"
- "blink" / "flicker"
- "exile and return"
- "dies" (graveyard from battlefield)
- "cast from graveyard"

### Triggered Abilities → `ZoneReplacement` or `StackTiming`
- "when" / "whenever" / "at"
- "triggered ability"
- "trigger" (as noun or verb)
- "intervening if"

---

## Compound Pattern Recognition

When multiple signals appear together, route to multiple modules:

| Pattern | Signals | Modules |
|---------|---------|---------|
| Combat + Layers | `X/X` + layer card (Humility, etc.) | `CardInteraction` → `CombatResolution` |
| Combat + Keywords | `X/X` + 2+ combat keywords | `KeywordRules` → `CombatResolution` |
| Triggers + Replacement | "dies"/"trigger" + "instead"/"exile" | `ZoneReplacement` → triggered check |
| Stack + Triggers | "respond" + "trigger"/"ability" | `StackTiming` |
| Layer Interaction | 2+ layer cards | `CardInteraction` + `GeneralRules` |
| ETB + Blink | "enters" + "exile and return" | `ZoneReplacement` |

---

## Common Card → Module Mappings

### Layer System Cards → `CardInteraction`
- Humility (Layer 6 abilities, Layer 7 P/T)
- Opalescence (Layer 4 types, Layer 7 P/T)
- Blood Moon (Layer 4 land types)
- Urborg, Tomb of Yawgmoth (Layer 4 land types)
- Dress Down (Layer 6 abilities, temporary)
- Godhead of Awe (Layer 7 P/T)
- Painter's Servant (Layer 5 colors)

### Replacement Effect Cards → `ZoneReplacement`
- Rest in Peace
- Leyline of the Void
- Grafdigger's Cage
- Yawgmoth's Will
- Underworld Breach

### Trigger-Heavy Cards → May need `StackTiming`
- Panharmonicon
- Yarok, the Desecrated
- Blood Artist / Zulaport Cutthroat
- Korvold, Fae-Cursed King

---

## Abbreviation Dictionary

| Abbreviation | Full Name |
|--------------|-----------|
| RIP | Rest in Peace |
| ETB | Enters the Battlefield |
| LTB | Leaves the Battlefield |
| SBA | State-Based Action |
| P/T | Power/Toughness |
| CR | Comprehensive Rules |

---

## Routing Decision Tree

1. **Does it mention X/X values and blocking/attacking?**
   - Yes → Include `CombatResolution`

2. **Does it mention 2+ keyword abilities?**
   - Yes → Include `KeywordRules`

3. **Does it mention layer cards (Humility, Blood Moon, etc.)?**
   - Yes → Include `CardInteraction`

4. **Does it use stack/timing language (respond, resolve, priority)?**
   - Yes → Include `StackTiming`

5. **Does it involve zone changes with replacement effects?**
   - Yes → Include `ZoneReplacement`

6. **Does it ask about general rules (SBAs, legend rule, turn structure)?**
   - Yes → Include `GeneralRules`

7. **Multiple of the above?**
   - Yes → This is a **compound query**, include all relevant modules

---

*This context is for routing classification only. The actual rules engine handles simulation.*
