/**
 * User Profile Manager Tests
 * 
 * Tests for personalization features
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { createInMemoryProfileManager } from '../personalization/user-profile-manager';

describe('UserProfileManager', () => {
  let profileManager: ReturnType<typeof createInMemoryProfileManager>;
  
  beforeEach(() => {
    profileManager = createInMemoryProfileManager();
  });
  
  describe('Profile Creation', () => {
    it('creates a new profile', () => {
      const profile = profileManager.getOrCreateProfile('testUser');
      
      expect(profile).toBeDefined();
      expect(profile.userId).toBe('testUser');
      expect(profile.aliases).toEqual({});
      expect(profile.preferredIntents).toEqual([]);
    });
    
    it('returns existing profile', () => {
      const profile1 = profileManager.getOrCreateProfile('testUser');
      const profile2 = profileManager.getOrCreateProfile('testUser');
      
      expect(profile1).toBe(profile2);
    });
  });
  
  describe('Alias Management', () => {
    it('adds an alias', () => {
      profileManager.addAlias('testUser', 'bob', 'dark confidant');
      
      const profile = profileManager.getProfile('testUser');
      expect(profile?.aliases['bob']).toBe('dark confidant');
    });
    
    it('resolves an alias', () => {
      profileManager.addAlias('testUser', 'bob', 'dark confidant');
      
      const resolved = profileManager.resolveAlias('testUser', 'bob');
      expect(resolved).toBe('dark confidant');
    });
    
    it('returns original if no alias', () => {
      const resolved = profileManager.resolveAlias('testUser', 'lightning bolt');
      expect(resolved).toBe('lightning bolt');
    });
    
    it('removes an alias', () => {
      profileManager.addAlias('testUser', 'bob', 'dark confidant');
      profileManager.removeAlias('testUser', 'bob');
      
      const profile = profileManager.getProfile('testUser');
      expect(profile?.aliases['bob']).toBeUndefined();
    });
    
    it('gets all aliases', () => {
      profileManager.addAlias('testUser', 'bob', 'dark confidant');
      profileManager.addAlias('testUser', 'snek', 'ophidian');
      
      const aliases = profileManager.getAliases('testUser');
      expect(aliases).toEqual({
        'bob': 'dark confidant',
        'snek': 'ophidian'
      });
    });
  });
  
  describe('Success Recording', () => {
    it('records successful question', () => {
      profileManager.recordSuccess('testUser', 'A 3/3 blocks a 2/2', 'CombatResolution');
      
      const profile = profileManager.getProfile('testUser');
      expect(profile?.recentQuestions.length).toBe(1);
      expect(profile?.recentQuestions[0].question).toBe('A 3/3 blocks a 2/2');
      expect(profile?.recentQuestions[0].success).toBe(true);
    });
    
    it('limits recent questions to 50', () => {
      for (let i = 0; i < 60; i++) {
        profileManager.recordSuccess('testUser', `Question ${i}`, 'CombatResolution');
      }
      
      const profile = profileManager.getProfile('testUser');
      expect(profile?.recentQuestions.length).toBeLessThanOrEqual(50);
    });
    
    it('updates preferred intents from history', () => {
      // Record multiple combat questions
      for (let i = 0; i < 10; i++) {
        profileManager.recordSuccess('testUser', `Combat question ${i}`, 'CombatResolution');
      }
      
      profileManager.updatePreferredIntents('testUser');
      
      const profile = profileManager.getProfile('testUser');
      expect(profile?.preferredIntents).toContain('CombatResolution');
    });
  });
  
  describe('Failed Intent Recording', () => {
    it('records failed intent', () => {
      profileManager.recordFailedIntent(
        'testUser',
        'How does X work?',
        'GeneralRules',
        'CardRules',
        'This was about a specific card'
      );
      
      const profile = profileManager.getProfile('testUser');
      expect(profile?.failedIntents.length).toBe(1);
      expect(profile?.failedIntents[0].routedIntent).toBe('GeneralRules');
      expect(profile?.failedIntents[0].correctIntent).toBe('CardRules');
    });
    
    it('creates routing adjustment from failure', () => {
      profileManager.recordFailedIntent(
        'testUser',
        'How does Aether Vial work?',
        'GeneralRules',
        'CardRules'
      );
      
      const profile = profileManager.getProfile('testUser');
      expect(profile?.routingAdjustments.length).toBeGreaterThan(0);
    });
    
    it('limits failed intents to 100', () => {
      for (let i = 0; i < 120; i++) {
        profileManager.recordFailedIntent(
          'testUser',
          `Question ${i}`,
          'GeneralRules',
          'CardRules'
        );
      }
      
      const profile = profileManager.getProfile('testUser');
      expect(profile?.failedIntents.length).toBeLessThanOrEqual(100);
    });
  });
  
  describe('Routing Adjustments', () => {
    it('adds custom routing adjustment', () => {
      profileManager.addRoutingAdjustment('testUser', {
        pattern: 'combat',
        boostIntent: 'GeneralRules',
        boostAmount: 0.2,
        reason: 'Test adjustment'
      });
      
      const profile = profileManager.getProfile('testUser');
      expect(profile?.routingAdjustments.length).toBe(1);
      expect(profile?.routingAdjustments[0].boostIntent).toBe('GeneralRules');
    });
    
    it('clamps boost amount to 0-0.5', () => {
      profileManager.addRoutingAdjustment('testUser', {
        pattern: 'test',
        boostIntent: 'CombatResolution',
        boostAmount: 1.0, // Too high
        reason: 'Test'
      });
      
      const profile = profileManager.getProfile('testUser');
      expect(profile?.routingAdjustments[0].boostAmount).toBeLessThanOrEqual(0.5);
    });
    
    it('limits adjustments to 20', () => {
      for (let i = 0; i < 25; i++) {
        profileManager.addRoutingAdjustment('testUser', {
          pattern: `pattern${i}`,
          boostIntent: 'CombatResolution',
          boostAmount: 0.1,
          reason: 'Test'
        });
      }
      
      const profile = profileManager.getProfile('testUser');
      expect(profile?.routingAdjustments.length).toBeLessThanOrEqual(20);
    });
  });
  
  describe('Skill Level', () => {
    it('sets skill level', () => {
      profileManager.setSkillLevel('testUser', 'advanced');
      
      const profile = profileManager.getProfile('testUser');
      expect(profile?.skillLevel).toBe('advanced');
    });
    
    it('defaults to intermediate', () => {
      const profile = profileManager.getOrCreateProfile('testUser');
      expect(profile.skillLevel).toBe('intermediate');
    });
  });
  
  describe('Statistics', () => {
    it('calculates success rate', () => {
      profileManager.recordSuccess('testUser', 'Q1', 'CombatResolution');
      profileManager.recordSuccess('testUser', 'Q2', 'CombatResolution');
      profileManager.recordFailedIntent('testUser', 'Q3', 'CombatResolution', 'CardRules');
      
      const stats = profileManager.getStats('testUser');
      expect(stats.totalQuestions).toBe(3);
      // 2 successes out of 3 = 66.7%
      expect(stats.successRate).toBeCloseTo(0.667, 1);
    });
    
    it('tracks top intents', () => {
      for (let i = 0; i < 5; i++) {
        profileManager.recordSuccess('testUser', `Q${i}`, 'CombatResolution');
      }
      for (let i = 0; i < 3; i++) {
        profileManager.recordSuccess('testUser', `Q${i + 5}`, 'CardInteraction');
      }
      
      const stats = profileManager.getStats('testUser');
      expect(stats.topIntents[0]).toBe('CombatResolution');
    });
  });
  
  describe('Export/Import', () => {
    it('exports profile to JSON', () => {
      profileManager.addAlias('testUser', 'bob', 'dark confidant');
      profileManager.recordSuccess('testUser', 'Test question', 'CombatResolution');
      
      const exported = profileManager.exportProfile('testUser');
      expect(exported).toBeDefined();
      
      const parsed = JSON.parse(exported!);
      expect(parsed.userId).toBe('testUser');
      expect(parsed.aliases['bob']).toBe('dark confidant');
    });
    
    it('imports profile from JSON', () => {
      const profileData = {
        userId: 'importedUser',
        aliases: { 'test': 'card name' },
        preferredIntents: ['CombatResolution'],
        frequentTopics: [],
        failedIntents: [],
        routingAdjustments: [],
        recentQuestions: [],
        skillLevel: 'advanced',
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      
      profileManager.importProfile(JSON.stringify(profileData));
      
      const profile = profileManager.getProfile('importedUser');
      expect(profile).toBeDefined();
      expect(profile?.aliases['test']).toBe('card name');
      expect(profile?.skillLevel).toBe('advanced');
    });
  });
  
  describe('Profile Deletion', () => {
    it('deletes profile', () => {
      profileManager.getOrCreateProfile('testUser');
      const deleted = profileManager.deleteProfile('testUser');
      
      expect(deleted).toBe(true);
      expect(profileManager.getProfile('testUser')).toBeUndefined();
    });
    
    it('returns false for non-existent profile', () => {
      const deleted = profileManager.deleteProfile('nonexistent');
      expect(deleted).toBe(false);
    });
  });
});
