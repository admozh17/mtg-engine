/**
 * End-to-End Tests - Real MTG Scenarios
 * 
 * Tests specific, realistic MTG rules questions that
 * verify the entire system works correctly.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { 
  createModularOrchestrator,
  ModularOrchestrator
} from '../../../adaptive/core/modular-orchestrator.js';
import { createAllHandlers } from '../../../adaptive/handlers/example-handlers.js';

describe('End-to-End MTG Scenarios', () => {
  let orchestrator: ModularOrchestrator;
  
  beforeEach(() => {
    orchestrator = createModularOrchestrator({
      clarificationThreshold: 0.6,
      enableLLMFallback: false,
      enablePersonalization: false,
      debugMode: false
    });
    
    orchestrator.registerHandlers(createAllHandlers());
  });
  
  // ==========================================================================
  // COMBAT SCENARIOS
  // ==========================================================================
  
  describe('Combat Scenarios', () => {
    it('Scenario: Indestructible vs Deathtouch', async () => {
      const response = await orchestrator.processQuestion(
        'Does indestructible beat deathtouch?'
      );
      
      expect(response.success).toBe(true);
      expect(response.debug?.handlerUsed).toBe('KeywordRules');
      // Indestructible survives deathtouch
      expect(response.answer.toLowerCase()).toMatch(/indestructible|survive|not destroy/);
      expect(response.citations.length).toBeGreaterThan(0);
    });
    
    it('Scenario: Elvish Mystic blocks 6/6 Deathtouch', async () => {
      const response = await orchestrator.processQuestion(
        'A 1/1 Elvish Mystic blocks a 6/6 with deathtouch'
      );
      
      expect(response.success).toBe(true);
      expect(response.debug?.handlerUsed).toBe('CombatResolution');
      // Both should die
      expect(response.answer.toLowerCase()).toMatch(/die|destroy|kill/);
    });
    
    it('Scenario: First Strike kills before damage', async () => {
      const response = await orchestrator.processQuestion(
        'My 3/3 with first strike blocks their 4/4'
      );
      
      expect(response.success).toBe(true);
      // 3/3 first strike kills the 4/4 before it deals damage
      expect(response.explanation.length).toBeGreaterThan(0);
    });
    
    it('Scenario: Trample with Deathtouch', async () => {
      const response = await orchestrator.processQuestion(
        'A 5/5 with trample and deathtouch is blocked by a 4/4'
      );
      
      expect(response.success).toBe(true);
      // Only 1 damage needed to kill, 4 tramples through
      expect(response.answer.toLowerCase()).toMatch(/trample|excess/);
    });
    
    it('Scenario: Double Strike deals twice', async () => {
      const response = await orchestrator.processQuestion(
        'How much damage does a 4/4 with double strike deal to the opponent?'
      );
      
      expect(response.success).toBe(true);
      expect(response.answer).toMatch(/8|twice/);
    });
    
    it('Scenario: Lifelink gains life', async () => {
      const response = await orchestrator.processQuestion(
        'My 5/5 lifelink creature attacks and deals combat damage'
      );
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/gain|life/);
    });
    
    it('Scenario: Menace blocking requirements', async () => {
      const response = await orchestrator.processQuestion(
        'Can a single creature block a creature with menace?'
      );
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/two|cannot|menace/);
    });
    
    it('Scenario: Flying can only be blocked by flying/reach', async () => {
      const response = await orchestrator.processQuestion(
        'Can a creature without flying block a flying creature?'
      );
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/cannot|flying|reach/);
    });
  });
  
  // ==========================================================================
  // LAYER INTERACTION SCENARIOS
  // ==========================================================================
  
  describe('Layer Interaction Scenarios', () => {
    it('Scenario: Blood Moon + Urborg', async () => {
      const response = await orchestrator.processQuestion(
        'I have Blood Moon and my opponent has Urborg, Tomb of Yawgmoth. What happens?'
      );
      
      expect(response.success).toBe(true);
      expect(response.debug?.handlerUsed).toBe('CardInteraction');
      expect(response.citations.some(c => c.includes('613'))).toBe(true);
    });
    
    it('Scenario: Humility + Opalescence', async () => {
      const response = await orchestrator.processQuestion(
        'Humility and Opalescence are both on the battlefield. What are their P/T?'
      );
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toContain('1/1');
    });
    
    it('Scenario: Layer system explanation', async () => {
      const response = await orchestrator.processQuestion(
        'How does the layer system determine which effects apply first?'
      );
      
      expect(response.success).toBe(true);
      expect(response.debug?.handlerUsed).toBe('GeneralRules');
      expect(response.answer.toLowerCase()).toMatch(/layer|order/);
    });
  });
  
  // ==========================================================================
  // ZONE/REPLACEMENT SCENARIOS
  // ==========================================================================
  
  describe('Zone/Replacement Scenarios', () => {
    it('Scenario: Rest in Peace vs Dredge', async () => {
      const response = await orchestrator.processQuestion(
        'Can I use dredge if Rest in Peace is on the battlefield?'
      );
      
      expect(response.success).toBe(true);
      expect(response.debug?.handlerUsed).toBe('ZoneReplacement');
      // RIP exiles cards, so dredge doesn't work
      expect(response.answer.toLowerCase()).toMatch(/exile|replace|cannot/);
    });
    
    it('Scenario: Blink a token', async () => {
      const response = await orchestrator.processQuestion(
        'What happens if I flicker a token creature?'
      );
      
      expect(response.success).toBe(true);
      // Token ceases to exist when it leaves
      expect(response.answer.toLowerCase()).toMatch(/cease|disappear|gone|not return/);
    });
    
    it('Scenario: Persist with +1/+1 counters', async () => {
      const response = await orchestrator.processQuestion(
        'A creature with persist has a +1/+1 counter. Does persist trigger when it dies?'
      );
      
      expect(response.success).toBe(true);
      // Counter annihilation means it can persist again
    });
    
    it('Scenario: Undying creature returns', async () => {
      const response = await orchestrator.processQuestion(
        'How does undying work when the creature dies?'
      );
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/return|counter/);
    });
  });
  
  // ==========================================================================
  // STACK/TIMING SCENARIOS
  // ==========================================================================
  
  describe('Stack/Timing Scenarios', () => {
    it('Scenario: Aether Vial during upkeep', async () => {
      const response = await orchestrator.processQuestion(
        'Can I activate Aether Vial during my upkeep?'
      );
      
      expect(response.success).toBe(true);
    });
    
    it('Scenario: Response to removal', async () => {
      const response = await orchestrator.processQuestion(
        'My opponent casts Lightning Bolt on my creature. Can I cast Giant Growth in response?'
      );
      
      expect(response.success).toBe(true);
      expect(response.debug?.handlerUsed).toBe('StackTiming');
    });
    
    it('Scenario: Fizzle on illegal target', async () => {
      const response = await orchestrator.processQuestion(
        'I cast Lightning Bolt targeting a creature, but the creature is sacrificed before it resolves'
      );
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/fizzle|counter|illegal/);
    });
    
    it('Scenario: Split Second restrictions', async () => {
      const response = await orchestrator.processQuestion(
        'My opponent casts a spell with split second. Can I respond with an instant?'
      );
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/cannot|split second/);
    });
    
    it('Scenario: Priority after spell resolves', async () => {
      const response = await orchestrator.processQuestion(
        'After a spell resolves, who gets priority?'
      );
      
      expect(response.success).toBe(true);
    });
  });
  
  // ==========================================================================
  // KEYWORD SCENARIOS
  // ==========================================================================
  
  describe('Keyword Scenarios', () => {
    it('Scenario: Protection from red (DEBT)', async () => {
      const response = await orchestrator.processQuestion(
        'What does protection from red prevent?'
      );
      
      expect(response.success).toBe(true);
      expect(response.debug?.handlerUsed).toBe('KeywordRules');
      // Should mention D.E.B.T. or the components
      expect(response.answer.toLowerCase()).toMatch(/damage|enchant|block|target/);
    });
    
    it('Scenario: Hexproof vs board wipes', async () => {
      const response = await orchestrator.processQuestion(
        'Does hexproof protect from board wipes like Wrath of God?'
      );
      
      expect(response.success).toBe(true);
      // Hexproof only prevents targeting
      expect(response.answer.toLowerCase()).toMatch(/target|does not|no/);
    });
    
    it('Scenario: Vigilance on attacking', async () => {
      const response = await orchestrator.processQuestion(
        'Does a creature with vigilance tap when attacking?'
      );
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/does not|no|untapped/);
    });
    
    it('Scenario: Haste and summoning sickness', async () => {
      const response = await orchestrator.processQuestion(
        'Can a creature with haste attack the turn it enters?'
      );
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/yes|can/);
    });
  });
  
  // ==========================================================================
  // STATE-BASED ACTION SCENARIOS
  // ==========================================================================
  
  describe('State-Based Action Scenarios', () => {
    it('Scenario: Legend rule', async () => {
      const response = await orchestrator.processQuestion(
        'I control two legendary creatures with the same name. What happens?'
      );
      
      expect(response.success).toBe(true);
      expect(response.debug?.handlerUsed).toBe('GeneralRules');
      expect(response.answer.toLowerCase()).toMatch(/legend|choose|graveyard/);
    });
    
    it('Scenario: 0 toughness creature', async () => {
      const response = await orchestrator.processQuestion(
        'What happens to a creature with 0 toughness?'
      );
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/die|graveyard|state-based/);
    });
    
    it('Scenario: Lethal damage marked', async () => {
      const response = await orchestrator.processQuestion(
        'When does a creature with lethal damage actually die?'
      );
      
      expect(response.success).toBe(true);
    });
  });
  
  // ==========================================================================
  // TRACE AND DEBUG VERIFICATION
  // ==========================================================================
  
  describe('Trace and Debug Verification', () => {
    it('all scenarios include routing trace', async () => {
      const response = await orchestrator.processQuestion(
        'A 5/5 with trample and deathtouch attacks'
      );
      
      expect(response.debug?.routedIntent?.routingTrace).toBeDefined();
      expect(response.debug?.routedIntent?.routingTrace?.length).toBeGreaterThan(0);
    });
    
    it('all scenarios include confidence score', async () => {
      const response = await orchestrator.processQuestion(
        'How does flying work?'
      );
      
      expect(response.debug?.routedIntent?.primary?.confidence).toBeGreaterThan(0);
    });
    
    it('all scenarios include route reasons', async () => {
      const response = await orchestrator.processQuestion(
        'Blood Moon and Urborg interaction'
      );
      
      expect(response.debug?.routedIntent?.primary?.reasons?.length).toBeGreaterThan(0);
    });
    
    it('all scenarios include handler debug', async () => {
      const response = await orchestrator.processQuestion(
        'Can I respond to split second?'
      );
      
      expect(response.debug?.handlerDebug).toBeDefined();
      expect(response.debug?.handlerDebug?.handlerName).toBeTruthy();
    });
  });
  
  // ==========================================================================
  // CONFIDENCE REASONABILITY
  // ==========================================================================
  
  describe('Confidence Reasonability', () => {
    it('high confidence for clear combat questions', async () => {
      const response = await orchestrator.processQuestion(
        'A 5/5 blocks a 3/3'
      );
      
      expect(response.debug?.routedIntent?.primary?.confidence).toBeGreaterThan(0.7);
    });
    
    it('high confidence for specific keyword questions', async () => {
      const response = await orchestrator.processQuestion(
        'How does deathtouch work?'
      );
      
      expect(response.debug?.routedIntent?.primary?.confidence).toBeGreaterThan(0.7);
    });
    
    it('high confidence for layer card questions', async () => {
      const response = await orchestrator.processQuestion(
        'Humility and Opalescence together'
      );
      
      expect(response.debug?.routedIntent?.primary?.confidence).toBeGreaterThan(0.6);
    });
  });
});
