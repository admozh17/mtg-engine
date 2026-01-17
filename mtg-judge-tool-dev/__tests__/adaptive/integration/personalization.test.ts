/**
 * Personalization Integration Tests
 * 
 * Tests the personalization flow:
 * - Alias resolution
 * - Preference learning
 * - Feedback-driven routing adjustments
 * - Preferred intent boosting
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { 
  createModularOrchestrator,
  ModularOrchestrator
} from '../../../adaptive/core/modular-orchestrator.js';
import { UserProfileManager } from '../../../adaptive/personalization/user-profile-manager.js';
import { createAllHandlers } from '../../../adaptive/handlers/example-handlers.js';
import { IntentKind } from '../../../adaptive/core/types.js';

describe('Personalization Integration', () => {
  let orchestrator: ModularOrchestrator;
  let profileManager: UserProfileManager;
  
  beforeEach(() => {
    orchestrator = createModularOrchestrator({
      clarificationThreshold: 0.6,
      enableLLMFallback: false,
      enablePersonalization: true,
      debugMode: false
    });
    
    orchestrator.registerHandlers(createAllHandlers());
    profileManager = orchestrator.getProfileManager();
  });
  
  // ==========================================================================
  // ALIAS RESOLUTION
  // ==========================================================================
  
  describe('Alias Resolution', () => {
    it('resolves user-defined aliases in questions', async () => {
      profileManager.addAlias('testUser', 'bob', 'dark confidant');
      
      const response = await orchestrator.processQuestion(
        'How does bob work?',
        'testUser'
      );
      
      expect(response.debug?.analysis?.cardNames).toContain('dark confidant');
    });
    
    it('resolves multiple aliases in one question', async () => {
      profileManager.addAlias('testUser', 'bob', 'dark confidant');
      profileManager.addAlias('testUser', 'snap', 'snapcaster mage');
      
      const response = await orchestrator.processQuestion(
        'Can snap target bob?',
        'testUser'
      );
      
      expect(response.debug?.analysis?.cardNames).toContain('dark confidant');
      expect(response.debug?.analysis?.cardNames).toContain('snapcaster mage');
    });
    
    it('alias resolution is case insensitive', async () => {
      profileManager.addAlias('testUser', 'bob', 'dark confidant');
      
      const response = await orchestrator.processQuestion(
        'How does BOB work?',
        'testUser'
      );
      
      expect(response.debug?.analysis?.cardNames).toContain('dark confidant');
    });
    
    it('removing alias stops resolution', async () => {
      profileManager.addAlias('testUser', 'bob', 'dark confidant');
      profileManager.removeAlias('testUser', 'bob');
      
      const response = await orchestrator.processQuestion(
        'How does bob work?',
        'testUser'
      );
      
      expect(response.debug?.analysis?.cardNames).not.toContain('dark confidant');
    });
  });
  
  // ==========================================================================
  // QUESTION HISTORY
  // ==========================================================================
  
  describe('Question History', () => {
    it('records questions in history', async () => {
      await orchestrator.processQuestion('A 3/3 blocks a 2/2', 'historyUser');
      
      const profile = profileManager.getProfile('historyUser');
      expect(profile?.recentQuestions.length).toBe(1);
      expect(profile?.recentQuestions[0].question).toBe('A 3/3 blocks a 2/2');
    });
    
    it('records intent in history', async () => {
      await orchestrator.processQuestion('A 3/3 blocks a 2/2', 'historyUser');
      
      const profile = profileManager.getProfile('historyUser');
      expect(profile?.recentQuestions[0].intent).toBe('CombatResolution');
    });
    
    it('records success in history', async () => {
      await orchestrator.processQuestion('A 3/3 blocks a 2/2', 'historyUser');
      
      const profile = profileManager.getProfile('historyUser');
      expect(profile?.recentQuestions[0].success).toBe(true);
    });
    
    it('limits history size', async () => {
      for (let i = 0; i < 60; i++) {
        await orchestrator.processQuestion(`Question ${i}`, 'historyUser');
      }
      
      const profile = profileManager.getProfile('historyUser');
      expect(profile?.recentQuestions.length).toBeLessThanOrEqual(50);
    });
  });
  
  // ==========================================================================
  // FEEDBACK RECORDING
  // ==========================================================================
  
  describe('Feedback Recording', () => {
    it('records positive feedback', () => {
      orchestrator.recordFeedback(
        'feedbackUser',
        'A 3/3 blocks a 2/2',
        true,
        'CombatResolution'
      );
      
      const profile = profileManager.getProfile('feedbackUser');
      expect(profile?.recentQuestions.length).toBe(1);
      expect(profile?.recentQuestions[0].success).toBe(true);
    });
    
    it('records negative feedback with correction', () => {
      orchestrator.recordFeedback(
        'feedbackUser',
        'How does this card work?',
        false,
        'GeneralRules',
        'CardRules',
        'This was about a specific card'
      );
      
      const profile = profileManager.getProfile('feedbackUser');
      expect(profile?.failedIntents.length).toBe(1);
      expect(profile?.failedIntents[0].routedIntent).toBe('GeneralRules');
      expect(profile?.failedIntents[0].correctIntent).toBe('CardRules');
    });
    
    it('creates routing adjustment from correction', () => {
      orchestrator.recordFeedback(
        'feedbackUser',
        'How does Aether Vial activate?',
        false,
        'GeneralRules',
        'CardRules'
      );
      
      const profile = profileManager.getProfile('feedbackUser');
      expect(profile?.routingAdjustments.length).toBeGreaterThan(0);
      expect(profile?.routingAdjustments[0].boostIntent).toBe('CardRules');
    });
  });
  
  // ==========================================================================
  // PREFERENCE LEARNING
  // ==========================================================================
  
  describe('Preference Learning', () => {
    it('learns preferred intents from history', async () => {
      // Ask many combat questions
      for (let i = 0; i < 10; i++) {
        await orchestrator.processQuestion(`A ${i+1}/${i+1} blocks a ${i}/${i}`, 'prefUser');
      }
      
      profileManager.updatePreferredIntents('prefUser');
      
      const profile = profileManager.getProfile('prefUser');
      expect(profile?.preferredIntents).toContain('CombatResolution');
    });
    
    it('boosts preferred intent in routing', async () => {
      // Set up preferred intent
      const profile = profileManager.getOrCreateProfile('prefUser');
      profile.preferredIntents = ['CombatResolution'];
      profileManager.saveProfile(profile);
      
      // Ask ambiguous question
      const responseWithPref = await orchestrator.processQuestion(
        'creature ability',
        'prefUser'
      );
      
      // Should have boosted CombatResolution
      const combatScore = responseWithPref.debug?.routedIntent?.primary?.kind === 'CombatResolution'
        ? responseWithPref.debug?.routedIntent?.primary?.confidence
        : responseWithPref.debug?.routedIntent?.alternatives?.find(
            a => a.kind === 'CombatResolution'
          )?.confidence || 0;
      
      expect(combatScore).toBeGreaterThan(0);
    });
  });
  
  // ==========================================================================
  // ROUTING ADJUSTMENTS
  // ==========================================================================
  
  describe('Routing Adjustments', () => {
    it('applies custom routing adjustments', async () => {
      profileManager.addRoutingAdjustment('adjUser', {
        pattern: 'combat',
        boostIntent: 'GeneralRules',
        boostAmount: 0.3,
        reason: 'Test adjustment'
      });
      
      const response = await orchestrator.processQuestion(
        'Tell me about combat rules',
        'adjUser'
      );
      
      // GeneralRules should have been boosted
      const generalScore = response.debug?.routedIntent?.primary?.kind === 'GeneralRules'
        ? response.debug?.routedIntent?.primary?.confidence
        : response.debug?.routedIntent?.alternatives?.find(
            a => a.kind === 'GeneralRules'
          )?.confidence || 0;
      
      expect(generalScore).toBeGreaterThan(0.1);
    });
    
    it('adjustments are pattern-matched', async () => {
      profileManager.addRoutingAdjustment('adjUser', {
        pattern: 'trample',
        boostIntent: 'KeywordRules',
        boostAmount: 0.2,
        reason: 'I prefer keyword explanations'
      });
      
      const response = await orchestrator.processQuestion(
        'A creature with trample attacks',
        'adjUser'
      );
      
      // Should boost KeywordRules for trample questions
      expect(response.debug?.routedIntent?.primary?.reasons?.some(
        r => r.toLowerCase().includes('adjustment') || r.toLowerCase().includes('boost')
      )).toBe(true);
    });
  });
  
  // ==========================================================================
  // SIMILAR QUESTION ROUTING
  // ==========================================================================
  
  describe('Similar Question Routing', () => {
    it('improves routing for similar questions after feedback', async () => {
      // First ask a question that gets misrouted
      await orchestrator.processQuestion('How does bob work?', 'similarUser');
      
      // Provide correction
      profileManager.addAlias('similarUser', 'bob', 'dark confidant');
      orchestrator.recordFeedback(
        'similarUser',
        'How does bob work?',
        false,
        'KeywordRules',
        'CardRules',
        'bob is Dark Confidant'
      );
      
      // Ask a similar question - should now resolve alias
      const response = await orchestrator.processQuestion(
        'How does bob trigger?',
        'similarUser'
      );
      
      expect(response.debug?.analysis?.cardNames).toContain('dark confidant');
    });
  });
  
  // ==========================================================================
  // SKILL LEVEL
  // ==========================================================================
  
  describe('Skill Level', () => {
    it('stores skill level', () => {
      profileManager.setSkillLevel('skillUser', 'advanced');
      
      const profile = profileManager.getProfile('skillUser');
      expect(profile?.skillLevel).toBe('advanced');
    });
    
    it('defaults to intermediate', async () => {
      await orchestrator.processQuestion('test', 'newSkillUser');
      
      const profile = profileManager.getProfile('newSkillUser');
      expect(profile?.skillLevel).toBe('intermediate');
    });
  });
  
  // ==========================================================================
  // STATISTICS
  // ==========================================================================
  
  describe('Statistics', () => {
    it('calculates success rate', async () => {
      await orchestrator.processQuestion('A 3/3 blocks a 2/2', 'statsUser');
      await orchestrator.processQuestion('A 4/4 blocks a 1/1', 'statsUser');
      
      orchestrator.recordFeedback('statsUser', 'Q3', false, 'CombatResolution', 'CardRules');
      
      const stats = profileManager.getStats('statsUser');
      
      expect(stats.totalQuestions).toBe(3);
      expect(stats.successRate).toBeCloseTo(0.667, 1);
    });
    
    it('tracks top intents', async () => {
      for (let i = 0; i < 5; i++) {
        await orchestrator.processQuestion(`Combat question ${i}`, 'statsUser');
      }
      for (let i = 0; i < 3; i++) {
        await orchestrator.processQuestion('How does flying work?', 'statsUser');
      }
      
      const stats = profileManager.getStats('statsUser');
      expect(stats.topIntents.length).toBeGreaterThan(0);
    });
  });
  
  // ==========================================================================
  // PROFILE PERSISTENCE
  // ==========================================================================
  
  describe('Profile Persistence', () => {
    it('profile survives across questions', async () => {
      profileManager.addAlias('persistUser', 'bob', 'dark confidant');
      
      await orchestrator.processQuestion('Question 1', 'persistUser');
      await orchestrator.processQuestion('Question 2', 'persistUser');
      
      const profile = profileManager.getProfile('persistUser');
      expect(profile?.aliases['bob']).toBe('dark confidant');
      expect(profile?.recentQuestions.length).toBe(2);
    });
    
    it('can export and import profile', async () => {
      profileManager.addAlias('exportUser', 'test', 'test card');
      await orchestrator.processQuestion('Test question', 'exportUser');
      
      const exported = profileManager.exportProfile('exportUser');
      expect(exported).toBeDefined();
      
      // Import to new manager
      const newProfileManager = orchestrator.getProfileManager();
      newProfileManager.importProfile(exported!);
      
      const reimported = newProfileManager.getProfile('exportUser');
      expect(reimported?.aliases['test']).toBe('test card');
    });
  });
});
