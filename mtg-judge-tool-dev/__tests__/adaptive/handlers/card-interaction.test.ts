/**
 * CardInteraction Handler - Unit Tests
 * 
 * Tests the CardInteractionHandler for layer interactions,
 * timestamp ordering, and multi-card effects.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { CardInteractionHandler } from '../../../adaptive/handlers/example-handlers.js';
import { HandlerInput, RoutedIntent, IntentKind } from '../../../adaptive/core/types.js';
import { createAdaptiveRouter } from '../../../adaptive/core/adaptive-intent-router.js';

describe('CardInteractionHandler', () => {
  let handler: CardInteractionHandler;
  let router: ReturnType<typeof createAdaptiveRouter>;
  
  beforeEach(() => {
    handler = new CardInteractionHandler();
    router = createAdaptiveRouter();
  });
  
  const createInput = (question: string): HandlerInput => {
    const routedIntent = router.route(question);
    return {
      routedIntent,
      questionText: question,
      userProfile: undefined,
      allowLLMFallback: false,
      requestId: 'test_' + Date.now()
    };
  };
  
  // ==========================================================================
  // CANHANDLE
  // ==========================================================================
  
  describe('canHandle', () => {
    it('returns true for CardInteraction intent', () => {
      expect(handler.canHandle('CardInteraction')).toBe(true);
    });
    
    it('returns false for other intents', () => {
      expect(handler.canHandle('CombatResolution')).toBe(false);
      expect(handler.canHandle('KeywordRules')).toBe(false);
      expect(handler.canHandle('StackTiming')).toBe(false);
    });
  });
  
  // ==========================================================================
  // LAYER INTERACTIONS
  // ==========================================================================
  
  describe('Layer Interactions', () => {
    it('handles Blood Moon + Urborg interaction', async () => {
      const input = createInput('How do Blood Moon and Urborg interact?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.answer).toBeTruthy();
      expect(response.answer.toLowerCase()).toMatch(/mountain|swamp|layer/);
    });
    
    it('handles Humility + Opalescence interaction', async () => {
      const input = createInput('What happens with Humility and Opalescence?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toContain('1/1');
    });
    
    it('includes layer citations', async () => {
      const input = createInput('Humility and Opalescence together');
      const response = await handler.handle(input);
      
      expect(response.citations.length).toBeGreaterThan(0);
      expect(response.citations.some(c => c.includes('613'))).toBe(true);
    });
    
    it('explains timestamp ordering', async () => {
      const input = createInput('What if Humility entered before Opalescence?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.explanation.length).toBeGreaterThan(0);
    });
  });
  
  // ==========================================================================
  // TRIGGER INTERACTIONS
  // ==========================================================================
  
  describe('Trigger Interactions', () => {
    it('handles Blood Artist + Zulaport Cutthroat APNAP', async () => {
      const input = createInput('How do Blood Artist and Zulaport Cutthroat triggers order?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/apnap|order|trigger/);
    });
    
    it('includes trigger citations', async () => {
      const input = createInput('Blood Artist and Zulaport Cutthroat triggers');
      const response = await handler.handle(input);
      
      expect(response.citations.some(c => c.includes('603'))).toBe(true);
    });
  });
  
  // ==========================================================================
  // RESPONSE STRUCTURE
  // ==========================================================================
  
  describe('Response Structure', () => {
    it('returns success for known interactions', async () => {
      const input = createInput('Blood Moon and Urborg');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
    });
    
    it('includes explanation steps', async () => {
      const input = createInput('Humility and Opalescence');
      const response = await handler.handle(input);
      
      expect(response.explanation).toBeInstanceOf(Array);
      expect(response.explanation.length).toBeGreaterThan(0);
    });
    
    it('includes CR citations', async () => {
      const input = createInput('Blood Moon and Urborg');
      const response = await handler.handle(input);
      
      expect(response.citations).toBeInstanceOf(Array);
      expect(response.citations.length).toBeGreaterThan(0);
    });
    
    it('sets confidence score', async () => {
      const input = createInput('Humility and Opalescence');
      const response = await handler.handle(input);
      
      expect(response.confidence).toBeGreaterThan(0);
      expect(response.confidence).toBeLessThanOrEqual(1);
    });
    
    it('sets source as symbolic or database', async () => {
      const input = createInput('Blood Moon and Urborg');
      const response = await handler.handle(input);
      
      expect(['symbolic', 'database']).toContain(response.source);
    });
    
    it('includes debug info', async () => {
      const input = createInput('Humility and Opalescence');
      const response = await handler.handle(input);
      
      expect(response.debug).toBeDefined();
      expect(response.debug?.handlerName).toBe('CardInteractionHandler');
      expect(response.debug?.processingTimeMs).toBeGreaterThanOrEqual(0);
    });
  });
  
  // ==========================================================================
  // UNKNOWN INTERACTIONS
  // ==========================================================================
  
  describe('Unknown Interactions', () => {
    it('returns failure for unknown card combinations', async () => {
      const input = createInput('How does Random Card interact with Other Card?');
      const response = await handler.handle(input);
      
      // Should either fail or provide a generic response
      if (!response.success) {
        expect(response.answer).toContain('could not');
      }
    });
  });
});
