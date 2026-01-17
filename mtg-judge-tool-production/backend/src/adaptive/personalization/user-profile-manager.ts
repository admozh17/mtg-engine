/**
 * MTG Adaptive Router - User Profile Manager
 * 
 * Manages user profiles for personalization including:
 * - Card name aliases
 * - Preferred intents
 * - Question history
 * - Failed intent tracking
 * - Custom routing adjustments
 */

import {
  UserProfile,
  IntentKind,
  RuleTopic,
  FailedIntentRecord,
  RoutingAdjustment,
  QuestionHistoryEntry
} from '../core/types';

// ============================================================================
// USER PROFILE MANAGER CLASS
// ============================================================================

export class UserProfileManager {
  private profiles: Map<string, UserProfile> = new Map();
  private storagePath: string;
  private autoSave: boolean;
  
  constructor(options: {
    storagePath?: string;
    autoSave?: boolean;
  } = {}) {
    this.storagePath = options.storagePath || './user-profiles';
    this.autoSave = options.autoSave ?? true;
  }
  
  // --------------------------------------------------------------------------
  // PROFILE MANAGEMENT
  // --------------------------------------------------------------------------
  
  /**
   * Get or create a user profile
   */
  public getOrCreateProfile(userId: string): UserProfile {
    let profile = this.profiles.get(userId);
    
    if (!profile) {
      // Create new profile
      profile = this.createDefaultProfile(userId);
      this.profiles.set(userId, profile);
    }
    
    return profile;
  }
  
  /**
   * Get profile if it exists, otherwise undefined
   */
  public getProfile(userId: string): UserProfile | undefined {
    return this.profiles.get(userId);
  }
  
  /**
   * Create a new default profile
   */
  private createDefaultProfile(userId: string): UserProfile {
    return {
      userId,
      aliases: {},
      preferredIntents: [],
      frequentTopics: [],
      failedIntents: [],
      routingAdjustments: [],
      recentQuestions: [],
      skillLevel: 'intermediate',
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
  }
  
  /**
   * Save a profile
   */
  public saveProfile(profile: UserProfile): void {
    profile.updatedAt = Date.now();
    this.profiles.set(profile.userId, profile);
  }
  
  /**
   * Delete a profile
   */
  public deleteProfile(userId: string): boolean {
    return this.profiles.delete(userId);
  }
  
  // --------------------------------------------------------------------------
  // ALIAS MANAGEMENT
  // --------------------------------------------------------------------------
  
  /**
   * Add an alias for a card name
   */
  public addAlias(
    userId: string,
    alias: string,
    cardName: string
  ): void {
    const profile = this.getOrCreateProfile(userId);
    profile.aliases[alias.toLowerCase()] = cardName.toLowerCase();
    this.saveProfile(profile);
  }
  
  /**
   * Remove an alias
   */
  public removeAlias(userId: string, alias: string): boolean {
    const profile = this.getOrCreateProfile(userId);
    const existed = alias.toLowerCase() in profile.aliases;
    delete profile.aliases[alias.toLowerCase()];
    
    if (existed) {
      this.saveProfile(profile);
    }
    
    return existed;
  }
  
  /**
   * Resolve an alias to a card name
   */
  public resolveAlias(userId: string, text: string): string {
    const profile = this.profiles.get(userId);
    if (!profile) return text;
    
    let resolved = text.toLowerCase();
    for (const [alias, cardName] of Object.entries(profile.aliases)) {
      resolved = resolved.replace(new RegExp(alias, 'gi'), cardName);
    }
    
    return resolved;
  }
  
  /**
   * Get all aliases for a user
   */
  public getAliases(userId: string): Record<string, string> {
    const profile = this.profiles.get(userId);
    return profile?.aliases || {};
  }
  
  // --------------------------------------------------------------------------
  // INTENT TRACKING
  // --------------------------------------------------------------------------
  
  /**
   * Record a failed intent for learning
   */
  public recordFailedIntent(
    userId: string,
    question: string,
    routedIntent: IntentKind,
    correctIntent?: IntentKind,
    feedback?: string
  ): void {
    const profile = this.getOrCreateProfile(userId);
    
    profile.failedIntents.push({
      question,
      routedIntent,
      correctIntent,
      timestamp: Date.now(),
      feedback
    });
    
    // Keep only last 100 failed intents
    if (profile.failedIntents.length > 100) {
      profile.failedIntents = profile.failedIntents.slice(-100);
    }
    
    // If correct intent provided, add routing adjustment
    if (correctIntent && correctIntent !== routedIntent) {
      this.addRoutingAdjustmentFromFailure(profile, question, correctIntent);
    }
    
    this.saveProfile(profile);
  }
  
  /**
   * Record a successful question
   */
  public recordSuccess(
    userId: string,
    question: string,
    intentUsed: IntentKind
  ): void {
    const profile = this.getOrCreateProfile(userId);
    
    profile.recentQuestions.push({
      question,
      intentUsed,
      success: true,
      timestamp: Date.now()
    });
    
    // Keep only last 50 questions
    if (profile.recentQuestions.length > 50) {
      profile.recentQuestions = profile.recentQuestions.slice(-50);
    }
    
    // Update preferred intents based on success
    this.updatePreferredIntents(profile);
    
    this.saveProfile(profile);
  }
  
  /**
   * Update preferred intents based on usage patterns
   */
  private updatePreferredIntents(profile: UserProfile): void {
    // Ensure recentQuestions is initialized
    if (!profile.recentQuestions) {
      profile.recentQuestions = [];
    }
    
    // Count successful intents in last 30 days
    const recentCutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const recentSuccesses = profile.recentQuestions.filter(
      q => q.success && q.timestamp > recentCutoff
    );
    
    const intentCounts = new Map<IntentKind, number>();
    for (const q of recentSuccesses) {
      intentCounts.set(q.intentUsed, (intentCounts.get(q.intentUsed) || 0) + 1);
    }
    
    // Top 3 intents become preferred
    const sorted = Array.from(intentCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
    
    profile.preferredIntents = sorted.map(([intent]) => intent);
  }
  
  /**
   * Add routing adjustment from a failed intent
   */
  private addRoutingAdjustmentFromFailure(
    profile: UserProfile,
    question: string,
    correctIntent: IntentKind
  ): void {
    // Extract key phrases from the question
    const words = question.toLowerCase().split(/\s+/);
    const keyPhrases = words.filter(w => w.length > 4).slice(0, 2);
    
    if (keyPhrases.length > 0) {
      const pattern = keyPhrases.join(' ');
      
      // Check if adjustment already exists
      const existing = profile.routingAdjustments.find(
        a => a.pattern === pattern && a.boostIntent === correctIntent
      );
      
      if (!existing) {
        profile.routingAdjustments.push({
          pattern,
          boostIntent: correctIntent,
          boostAmount: 0.15,
          reason: 'Learned from feedback'
        });
        
        // Keep only last 20 adjustments
        if (profile.routingAdjustments.length > 20) {
          profile.routingAdjustments = profile.routingAdjustments.slice(-20);
        }
      }
    }
  }
  
  // --------------------------------------------------------------------------
  // ROUTING ADJUSTMENTS
  // --------------------------------------------------------------------------
  
  /**
   * Add a custom routing adjustment
   */
  public addRoutingAdjustment(
    userId: string,
    pattern: string,
    boostIntent: IntentKind,
    boostAmount: number,
    reason: string
  ): void {
    const profile = this.getOrCreateProfile(userId);
    
    // Ensure pattern is a string and not null/undefined
    const patternStr = (pattern || '').toString().toLowerCase();
    if (!patternStr) {
      throw new Error('Pattern cannot be empty');
    }
    
    profile.routingAdjustments.push({
      pattern: patternStr,
      boostIntent,
      boostAmount: Math.max(0, Math.min(0.5, boostAmount)), // Clamp 0-0.5
      reason
    });
    
    this.saveProfile(profile);
  }
  
  /**
   * Remove a routing adjustment
   */
  public removeRoutingAdjustment(
    userId: string,
    pattern: string
  ): boolean {
    const profile = this.getOrCreateProfile(userId);
    const before = profile.routingAdjustments.length;
    
    profile.routingAdjustments = profile.routingAdjustments.filter(
      a => a.pattern !== pattern.toLowerCase()
    );
    
    if (profile.routingAdjustments.length < before) {
      this.saveProfile(profile);
      return true;
    }
    
    return false;
  }
  
  // --------------------------------------------------------------------------
  // SKILL LEVEL
  // --------------------------------------------------------------------------
  
  /**
   * Set user's skill level
   */
  public setSkillLevel(
    userId: string,
    level: 'beginner' | 'intermediate' | 'advanced' | 'judge'
  ): void {
    const profile = this.getOrCreateProfile(userId);
    profile.skillLevel = level;
    this.saveProfile(profile);
  }
  
  // --------------------------------------------------------------------------
  // STATISTICS
  // --------------------------------------------------------------------------
  
  /**
   * Get statistics for a user
   */
  public getStats(userId: string): {
    totalQuestions: number;
    successRate: number;
    topIntents: Array<{ intent: IntentKind; count: number }>;
    topTopics: RuleTopic[];
  } {
    const profile = this.profiles.get(userId);
    
    if (!profile) {
      return {
        totalQuestions: 0,
        successRate: 0,
        topIntents: [],
        topTopics: []
      };
    }
    
    const total = profile.recentQuestions.length;
    const successes = profile.recentQuestions.filter(q => q.success).length;
    
    const intentCounts = new Map<IntentKind, number>();
    for (const q of profile.recentQuestions) {
      intentCounts.set(q.intentUsed, (intentCounts.get(q.intentUsed) || 0) + 1);
    }
    
    const topIntents = Array.from(intentCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([intent, count]) => ({ intent, count }));
    
    return {
      totalQuestions: total,
      successRate: total > 0 ? successes / total : 0,
      topIntents,
      topTopics: profile.frequentTopics.slice(0, 5)
    };
  }
  
  /**
   * Export profile to JSON
   */
  public exportProfile(userId: string): string | null {
    const profile = this.profiles.get(userId);
    if (!profile) return null;
    return JSON.stringify(profile, null, 2);
  }
  
  /**
   * Import profile from JSON
   */
  public importProfile(json: string): UserProfile | null {
    try {
      const profile = JSON.parse(json) as UserProfile;
      if (profile.userId) {
        this.profiles.set(profile.userId, profile);
        return profile;
      }
    } catch (e) {
      console.error('Failed to import profile:', e);
    }
    return null;
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createUserProfileManager(options?: {
  storagePath?: string;
  autoSave?: boolean;
}): UserProfileManager {
  return new UserProfileManager(options);
}

// ============================================================================
// IN-MEMORY PROFILE MANAGER (for testing/sessions)
// ============================================================================

export function createInMemoryProfileManager(): UserProfileManager {
  return new UserProfileManager({ autoSave: false });
}
