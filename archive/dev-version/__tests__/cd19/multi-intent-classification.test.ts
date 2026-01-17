/**
 * CD19 Multi-Intent Classification Test Suite
 * 
 * Comprehensive tests for the CD19 modular + semantic hybrid system.
 * Tests both compound (multi-intent) and single-intent queries.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { createCD12Orchestrator } from '../../adaptive/cd12-orchestrator.js';
import { RulesKernel } from '../../rules-kernel.js';
import { IntentKind } from '../../adaptive/core/types.js';

// ============================================================================
// TEST CONFIGURATION
// ============================================================================

const TEST_TIMEOUT = 30000; // 30 seconds per test (LLM can be slow)

interface TestCase {
  question: string;
  expectedIntents: IntentKind[];
  description: string;
  validate: (result: any) => void;
  why: string;
}

// ============================================================================
// TEST CASES
// ============================================================================

const MULTI_INTENT_TEST_CASES: TestCase[] = [
  {
    question: "A 5/5 with trample is blocked by a 2/2 with deathtouch, and Humility is on the field. What happens?",
    expectedIntents: ['CombatResolution', 'CardInteraction'],
    description: "Combat + Layers: Humility sets P/T to 1/1 → combat applies post-effect values",
    validate: (result) => {
      // Validate routing
      const routedIntent = result.debug?.routedIntent?.primary?.kind;
      expect(['CombatResolution', 'CardInteraction']).toContain(routedIntent);
      
      // Validate answer mentions Humility effect
      expect(result.answer.toLowerCase()).toMatch(/humility|1\/1|lose.*abilit/i);
      
      // Validate modular system was used
      if (result.debug?.modularSystem) {
        expect(result.debug.modularSystem.isCompound).toBe(true);
        expect(result.debug.modularSystem.modulesExecuted.length).toBeGreaterThan(0);
      }
      
      // Validate citations include layer rules
      const citations = result.citations.map((c: any) => typeof c === 'string' ? c : c.rule);
      const hasLayerCitation = citations.some((c: string) => c.includes('613') || c.includes('layer'));
      expect(hasLayerCitation).toBe(true);
    },
    why: "Ensures correct ordering of layer effects before combat"
  },
  
  {
    question: "If I dredge when I would draw a card with Rest in Peace on the field, what happens?",
    expectedIntents: ['ZoneReplacement', 'CardInteraction'],
    description: "Triggers + Replacement: Dredge replaces draw, RIP prevents cards from going to graveyard",
    validate: (result) => {
      const routedIntent = result.debug?.routedIntent?.primary?.kind;
      expect(['ZoneReplacement', 'CardInteraction']).toContain(routedIntent);
      
      // Answer should mention both effects
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/rest in peace|rip|exile/i);
      expect(answerLower).toMatch(/dredge/i);
      
      // Should explain replacement interaction
      expect(result.explanation.some((e: string) => 
        e.toLowerCase().includes('replacement') || e.toLowerCase().includes('instead')
      )).toBe(true);
    },
    why: "Tests interaction of overlapping replacement and triggered effects"
  },
  
  {
    question: "If I respond to Aether Vial's trigger with Lightning Bolt, what resolves first?",
    expectedIntents: ['StackTiming'],
    description: "ETB + Stack Timing: Vial trigger vs. Bolt resolution timing",
    validate: (result) => {
      const routedIntent = result.debug?.routedIntent?.primary?.kind;
      expect(routedIntent).toBe('StackTiming');
      
      // Answer should explain stack order
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/stack|resolve|order|first|last/i);
      
      // Should mention LIFO (last in, first out)
      const explanation = result.explanation.join(' ').toLowerCase();
      expect(explanation).toMatch(/last.*first|lifo|top.*stack/i);
    },
    why: "Tests card effect interactions and order of resolution"
  },
  
  {
    question: "What happens if a creature has both Hexproof and Protection from White and is targeted by a white spell?",
    expectedIntents: ['KeywordRules', 'CardInteraction'],
    description: "Keyword Conflicts: Test how overlapping protections and targeting rules interact",
    validate: (result) => {
      const routedIntent = result.debug?.routedIntent?.primary?.kind;
      expect(['KeywordRules', 'CardInteraction']).toContain(routedIntent);
      
      // Answer should explain protection takes precedence or both apply
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/protection|hexproof|target/i);
      
      // Should cite relevant rules
      const citations = result.citations.map((c: any) => typeof c === 'string' ? c : c.rule);
      const hasProtectionCitation = citations.some((c: string) => c.includes('702') || c.includes('protection'));
      expect(hasProtectionCitation).toBe(true);
    },
    why: "Triggers multiple keyword intent detectors"
  },
  
  {
    question: "What happens when a 3/3 with double strike and flying is blocked by a creature that has lost flying due to Gravity Well?",
    expectedIntents: ['CombatResolution', 'CardInteraction'],
    description: "Static Layer Effects + Combat: Gravity Well static effect applies before combat calculations",
    validate: (result) => {
      const routedIntent = result.debug?.routedIntent?.primary?.kind;
      expect(['CombatResolution', 'CardInteraction']).toContain(routedIntent);
      
      // Answer should mention Gravity Well effect
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/gravity well|lose.*flying/i);
      
      // Should explain combat resolution
      expect(answerLower).toMatch(/block|combat|damage/i);
    },
    why: "Validates interleaved effects and combat resolution logic"
  },
  
  {
    question: "If I copy a creature that has +1/+1 counters, what happens to its power and toughness?",
    expectedIntents: ['CardInteraction', 'GeneralRules'],
    description: "Copy + Layer System: Copy sets base stats, counters apply after",
    validate: (result) => {
      const routedIntent = result.debug?.routedIntent?.primary?.kind;
      expect(['CardInteraction', 'GeneralRules', 'CardRules']).toContain(routedIntent);
      
      // Answer should explain counters don't copy
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/counter|copy|base|power|toughness/i);
      
      // Should mention layer system or CR 613
      const citations = result.citations.map((c: any) => typeof c === 'string' ? c : c.rule);
      const hasLayerCitation = citations.some((c: string) => c.includes('613') || c.includes('layer'));
      expect(hasLayerCitation || answerLower.includes('layer')).toBe(true);
    },
    why: "Layer system test with copying and counters"
  }
];

const SINGLE_INTENT_TEST_CASES: TestCase[] = [
  {
    question: "If my 2/2 blocks a 3/3, what happens?",
    expectedIntents: ['CombatResolution'],
    description: "Pure Combat: One dies, one survives",
    validate: (result) => {
      expect(result.debug?.routedIntent?.primary?.kind).toBe('CombatResolution');
      
      // Answer should explain combat outcome
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/die|destroy|survive|damage/i);
      
      // Should not be compound
      if (result.debug?.modularSystem) {
        expect(result.debug.modularSystem.isCompound).toBe(false);
      }
    },
    why: "Baseline combat routing"
  },
  
  {
    question: "What happens if a card would go to the graveyard while Rest in Peace is on the battlefield?",
    expectedIntents: ['ZoneReplacement'],
    description: "Simple Replacement: Card is exiled",
    validate: (result) => {
      expect(result.debug?.routedIntent?.primary?.kind).toBe('ZoneReplacement');
      
      // Answer should mention exile
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/exile|rest in peace|rip/i);
      
      // Should cite replacement effect rules
      const citations = result.citations.map((c: any) => typeof c === 'string' ? c : c.rule);
      const hasReplacementCitation = citations.some((c: string) => c.includes('614') || c.includes('replacement'));
      expect(hasReplacementCitation).toBe(true);
    },
    why: "Basic replacement detection"
  },
  
  {
    question: "Do creatures with 0 toughness die automatically?",
    expectedIntents: ['GeneralRules'],
    description: "State-Based Actions: Yes",
    validate: (result) => {
      const routedIntent = result.debug?.routedIntent?.primary?.kind;
      expect(['GeneralRules']).toContain(routedIntent);
      
      // Answer should confirm yes
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/yes|die|state.*based|sba/i);
      
      // Should cite CR 704
      const citations = result.citations.map((c: any) => typeof c === 'string' ? c : c.rule);
      const hasSBACitation = citations.some((c: string) => c.includes('704') || c.includes('state'));
      expect(hasSBACitation).toBe(true);
    },
    why: "Core rules check"
  },
  
  {
    question: "How are power and toughness determined with multiple effects?",
    expectedIntents: ['GeneralRules'],
    description: "Layer System: Use CR 613",
    validate: (result) => {
      const routedIntent = result.debug?.routedIntent?.primary?.kind;
      expect(['GeneralRules', 'CardInteraction']).toContain(routedIntent);
      
      // Answer should mention layers
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/layer|613|power|toughness/i);
      
      // Should cite CR 613
      const citations = result.citations.map((c: any) => typeof c === 'string' ? c : c.rule);
      const hasLayerCitation = citations.some((c: string) => c.includes('613'));
      expect(hasLayerCitation).toBe(true);
    },
    why: "Single-intent layer test"
  },
  
  {
    question: "If I control two Blood Artists, how many life triggers happen when a creature dies?",
    expectedIntents: ['StackTiming'],
    description: "Trigger Resolution: Two",
    validate: (result) => {
      const routedIntent = result.debug?.routedIntent?.primary?.kind;
      expect(['StackTiming', 'CardInteraction']).toContain(routedIntent);
      
      // Answer should mention two triggers
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/two|2|both|each/i);
      expect(answerLower).toMatch(/trigger|blood artist/i);
    },
    why: "Baseline trigger test"
  },
  
  {
    question: "Does a clone copy +1/+1 counters?",
    expectedIntents: ['CardRules'],
    description: "Copying: No",
    validate: (result) => {
      const routedIntent = result.debug?.routedIntent?.primary?.kind;
      expect(['CardRules', 'CardInteraction', 'GeneralRules']).toContain(routedIntent);
      
      // Answer should say no
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/no|not|don't|doesn't/i);
      expect(answerLower).toMatch(/counter|clone|copy/i);
    },
    why: "Subtle edge case; common confusion"
  }
];

const STRESS_TEST_CASES: TestCase[] = [
  {
    question: "A 1/1 with deathtouch and trample is blocked by a 3/3 with protection from green, and Humility is on the field. What happens?",
    expectedIntents: ['CombatResolution', 'KeywordRules', 'CardInteraction'],
    description: "Triple Intent (Stress): Humility overrides abilities, protection matters",
    validate: (result) => {
      // Should route to multiple intents
      const routedIntent = result.debug?.routedIntent?.primary?.kind;
      expect(['CombatResolution', 'CardInteraction']).toContain(routedIntent);
      
      // Should be compound
      if (result.debug?.modularSystem) {
        expect(result.debug.modularSystem.isCompound).toBe(true);
        expect(result.debug.modularSystem.modulesExecuted.length).toBeGreaterThanOrEqual(2);
      }
      
      // Answer should mention Humility
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/humility|1\/1|ability/i);
      
      // Should mention protection
      expect(answerLower).toMatch(/protection|green/i);
    },
    why: "Multi-module reasoning challenge"
  },
  
  {
    question: "If a creature dies while Leyline of the Void and Tormod's Crypt are active, do I get a trigger?",
    expectedIntents: ['ZoneReplacement', 'StackTiming', 'CardInteraction'],
    description: "Timing + Zones + Triggers: Leyline exiles → Crypt can't trigger graveyard event",
    validate: (result) => {
      const routedIntent = result.debug?.routedIntent?.primary?.kind;
      expect(['ZoneReplacement', 'StackTiming', 'CardInteraction']).toContain(routedIntent);
      
      // Answer should explain replacement prevents trigger
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/leyline|exile|trigger|no|not/i);
      
      // Should explain why (replacement effect)
      const explanation = result.explanation.join(' ').toLowerCase();
      expect(explanation).toMatch(/replacement|instead|exile/i);
    },
    why: "Multi-replacement and static+trigger check"
  }
];

// ============================================================================
// TEST SUITE
// ============================================================================

describe('CD19 Multi-Intent Classification', () => {
  let orchestrator: ReturnType<typeof createCD12Orchestrator>;
  
  beforeAll(async () => {
    const kernel = new RulesKernel();
    orchestrator = createCD12Orchestrator({
      enableModularSystem: true,
      enableMultiIntentClassifier: true,
      useSemanticRouter: true,
      enableLLMFallback: true
    }, kernel);
  });
  
  // ==========================================================================
  // MULTI-INTENT TESTS
  // ==========================================================================
  
  describe('Multi-Intent (Compound) Test Cases', () => {
    MULTI_INTENT_TEST_CASES.forEach((testCase, index) => {
      it(`Test ${index + 1}: ${testCase.description}`, async () => {
        const result = await orchestrator.processQuestion(testCase.question);
        
        // Log results for debugging
        console.log(`\n=== Test ${index + 1}: ${testCase.description} ===`);
        console.log(`Question: ${testCase.question}`);
        console.log(`Expected Intents: ${testCase.expectedIntents.join(', ')}`);
        console.log(`Routed Intent: ${result.debug?.routedIntent?.primary?.kind}`);
        console.log(`Confidence: ${result.debug?.routedIntent?.primary?.confidence}`);
        console.log(`Answer: ${result.answer.substring(0, 200)}...`);
        console.log(`Why: ${testCase.why}`);
        
        if (result.debug?.modularSystem) {
          console.log(`Modular System:`, {
            isCompound: result.debug.modularSystem.isCompound,
            compoundPattern: result.debug.modularSystem.compoundPattern,
            modulesExecuted: result.debug.modularSystem.modulesExecuted
          });
        }
        
        // Basic validation
        expect(result.success).toBe(true);
        expect(result.answer).toBeTruthy();
        expect(result.answer.length).toBeGreaterThan(0);
        
        // Intent validation
        const routedIntent = result.debug?.routedIntent?.primary?.kind;
        expect(testCase.expectedIntents).toContain(routedIntent);
        
        // Confidence validation
        const confidence = result.debug?.routedIntent?.primary?.confidence;
        expect(confidence).toBeGreaterThan(0.4); // Should have reasonable confidence
        
        // Run custom validation
        testCase.validate(result);
      }, TEST_TIMEOUT);
    });
  });
  
  // ==========================================================================
  // SINGLE-INTENT TESTS
  // ==========================================================================
  
  describe('Single-Intent Control Test Cases', () => {
    SINGLE_INTENT_TEST_CASES.forEach((testCase, index) => {
      it(`Test ${index + 1}: ${testCase.description}`, async () => {
        const result = await orchestrator.processQuestion(testCase.question);
        
        // Log results
        console.log(`\n=== Single-Intent Test ${index + 1}: ${testCase.description} ===`);
        console.log(`Question: ${testCase.question}`);
        console.log(`Expected Intent: ${testCase.expectedIntents[0]}`);
        console.log(`Routed Intent: ${result.debug?.routedIntent?.primary?.kind}`);
        console.log(`Confidence: ${result.debug?.routedIntent?.primary?.confidence}`);
        console.log(`Answer: ${result.answer.substring(0, 200)}...`);
        
        // Basic validation
        expect(result.success).toBe(true);
        expect(result.answer).toBeTruthy();
        
        // Intent validation
        const routedIntent = result.debug?.routedIntent?.primary?.kind;
        expect(testCase.expectedIntents).toContain(routedIntent);
        
        // Should have high confidence for single-intent queries
        const confidence = result.debug?.routedIntent?.primary?.confidence;
        expect(confidence).toBeGreaterThan(0.5);
        
        // Run custom validation
        testCase.validate(result);
      }, TEST_TIMEOUT);
    });
  });
  
  // ==========================================================================
  // STRESS TESTS
  // ==========================================================================
  
  describe('Stress Test Cases (Triple+ Intents)', () => {
    STRESS_TEST_CASES.forEach((testCase, index) => {
      it(`Stress Test ${index + 1}: ${testCase.description}`, async () => {
        const result = await orchestrator.processQuestion(testCase.question);
        
        // Log results
        console.log(`\n=== Stress Test ${index + 1}: ${testCase.description} ===`);
        console.log(`Question: ${testCase.question}`);
        console.log(`Expected Intents: ${testCase.expectedIntents.join(', ')}`);
        console.log(`Routed Intent: ${result.debug?.routedIntent?.primary?.kind}`);
        console.log(`Confidence: ${result.debug?.routedIntent?.primary?.confidence}`);
        console.log(`Answer: ${result.answer.substring(0, 300)}...`);
        
        if (result.debug?.modularSystem) {
          console.log(`Modular System:`, {
            isCompound: result.debug.modularSystem.isCompound,
            compoundPattern: result.debug.modularSystem.compoundPattern,
            modulesExecuted: result.debug.modularSystem.modulesExecuted,
            rulingsCount: result.debug.modularSystem.rulingsCount
          });
        }
        
        // Basic validation
        expect(result.success).toBe(true);
        expect(result.answer).toBeTruthy();
        
        // Intent validation
        const routedIntent = result.debug?.routedIntent?.primary?.kind;
        expect(testCase.expectedIntents).toContain(routedIntent);
        
        // Should be compound for stress tests
        if (result.debug?.modularSystem) {
          expect(result.debug.modularSystem.isCompound).toBe(true);
        }
        
        // Run custom validation
        testCase.validate(result);
      }, TEST_TIMEOUT * 2); // Double timeout for stress tests
    });
  });
  
  // ==========================================================================
  // INTEGRATION VALIDATION
  // ==========================================================================
  
  describe('Integration Validation', () => {
    it('should use modular system for compound queries', async () => {
      const question = "A 5/5 with trample is blocked by a 2/2 with deathtouch, and Humility is on the field. What happens?";
      const result = await orchestrator.processQuestion(question);
      
      expect(result.debug?.modularSystem).toBeDefined();
      expect(result.debug?.modularSystem?.enabled).toBe(true);
      expect(result.debug?.modularSystem?.isCompound).toBe(true);
    });
    
    it('should have proper execution order for compound queries', async () => {
      const question = "A 5/5 with trample is blocked by a 2/2 with deathtouch, and Humility is on the field. What happens?";
      const result = await orchestrator.processQuestion(question);
      
      if (result.debug?.handlerDebug?.executionOrder) {
        const executionOrder = result.debug.handlerDebug.executionOrder;
        expect(executionOrder).toBeInstanceOf(Array);
        expect(executionOrder.length).toBeGreaterThan(0);
        
        // CardInteraction (layers) should come before CombatResolution
        const cardInteractionIndex = executionOrder.indexOf('CardInteraction');
        const combatResolutionIndex = executionOrder.indexOf('CombatResolution');
        
        if (cardInteractionIndex !== -1 && combatResolutionIndex !== -1) {
          expect(cardInteractionIndex).toBeLessThan(combatResolutionIndex);
        }
      }
    });
    
    it('should include trace logs for debugging', async () => {
      const question = "If my 2/2 blocks a 3/3, what happens?";
      const result = await orchestrator.processQuestion(question);
      
      expect(result.debug?.routedIntent?.trace).toBeDefined();
      expect(result.debug.routedIntent.trace.length).toBeGreaterThan(0);
    });
    
    it('should have citations for answers', async () => {
      const question = "Do creatures with 0 toughness die automatically?";
      const result = await orchestrator.processQuestion(question);
      
      expect(result.citations).toBeDefined();
      expect(result.citations.length).toBeGreaterThan(0);
      
      // Citations should be strings or objects with 'rule' property
      result.citations.forEach((citation: any) => {
        if (typeof citation === 'string') {
          expect(citation).toMatch(/CR|704|613|614|702/);
        } else {
          expect(citation.rule).toBeDefined();
        }
      });
    });
  });
});

