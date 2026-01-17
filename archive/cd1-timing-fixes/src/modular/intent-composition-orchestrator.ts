/**
 * MTG Adaptive Router - Intent Composition Orchestrator
 * 
 * CD17: Orchestrates multiple reasoning modules in correct dependency order.
 * Handles compound queries that span multiple rule areas.
 */

import {
  ModuleId,
  ModuleInput,
  ModuleOutput,
  ReasoningModule,
  EvaluatedGameState,
  CompositionResult,
  CompositionTraceEntry,
  MultiIntentResult,
  COMPOUND_PATTERNS,
  PREPROCESSOR_CARD_TRIGGERS,
  MODULE_DEPENDENCIES,
  MODULE_PRIORITY,
  createEmptyGameState,
  CompoundPattern
} from './types';
import { AnalyzedQuestion } from '../core/types';

// ============================================================================
// ORCHESTRATOR CONFIGURATION
// ============================================================================

export interface OrchestratorConfig {
  /** Minimum confidence for a module to be included */
  moduleConfidenceThreshold: number;
  
  /** Maximum modules to run per query */
  maxModules: number;
  
  /** Timeout per module (ms) */
  moduleTimeoutMs: number;
  
  /** Enable detailed tracing */
  enableTracing: boolean;
  
  /** Run preprocessor pass for known cards */
  enablePreprocessor: boolean;
}

const DEFAULT_CONFIG: OrchestratorConfig = {
  moduleConfidenceThreshold: 0.35,
  maxModules: 5,
  moduleTimeoutMs: 5000,
  enableTracing: true,
  enablePreprocessor: true
};

// ============================================================================
// INTENT COMPOSITION ORCHESTRATOR
// ============================================================================

export class IntentCompositionOrchestrator {
  private config: OrchestratorConfig;
  private modules: Map<ModuleId, ReasoningModule> = new Map();
  private trace: CompositionTraceEntry[] = [];
  
  constructor(config: Partial<OrchestratorConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }
  
  // --------------------------------------------------------------------------
  // MODULE REGISTRATION
  // --------------------------------------------------------------------------
  
  /**
   * Register a reasoning module
   */
  registerModule(module: ReasoningModule): void {
    this.modules.set(module.id, module);
    this.addTrace(module.id, 'check', `Registered module: ${module.name}`);
  }
  
  /**
   * Register multiple modules
   */
  registerModules(modules: ReasoningModule[]): void {
    for (const module of modules) {
      this.registerModule(module);
    }
  }
  
  /**
   * Get registered module by ID
   */
  getModule(id: ModuleId): ReasoningModule | undefined {
    return this.modules.get(id);
  }
  
  // --------------------------------------------------------------------------
  // ORCHESTRATION
  // --------------------------------------------------------------------------
  
  /**
   * Execute composition for a multi-intent result
   */
  async compose(
    question: string,
    analysis: AnalyzedQuestion,
    multiIntent: MultiIntentResult
  ): Promise<CompositionResult> {
    const startTime = Date.now();
    this.trace = [];
    
    this.addTrace('ContinuousEffects', 'check', 
      `Starting composition for ${multiIntent.intents.length} intent(s)`);
    
    // Step 1: Determine required modules
    const requiredModules = this.determineRequiredModules(analysis, multiIntent);
    this.addTrace('ContinuousEffects', 'check', 
      `Required modules: ${requiredModules.join(', ')}`);
    
    // Step 2: Order modules by dependencies
    const executionOrder = this.orderModulesByDependency(requiredModules);
    this.addTrace('ContinuousEffects', 'check', 
      `Execution order: ${executionOrder.join(' → ')}`);
    
    // Step 3: Initialize game state
    let gameState = createEmptyGameState();
    
    // Step 4: Run preprocessor if enabled
    if (this.config.enablePreprocessor) {
      gameState = await this.runPreprocessor(question, analysis, gameState);
    }
    
    // Step 5: Execute modules in order
    const moduleOutputs: ModuleOutput[] = [];
    const modulesExecuted: ModuleId[] = [];
    let context: Record<string, unknown> = {};
    
    for (const moduleId of executionOrder) {
      const module = this.modules.get(moduleId);
      if (!module) {
        this.addTrace(moduleId, 'check', `Module not registered, skipping`);
        continue;
      }
      
      const input: ModuleInput = {
        question,
        analysis,
        gameState,
        cards: analysis.cardNames,
        keywords: analysis.keywords,
        context
      };
      
      // Check relevance
      if (!module.isRelevant(input)) {
        this.addTrace(moduleId, 'check', `Module not relevant, skipping`);
        continue;
      }
      
      // Execute module
      this.addTrace(moduleId, 'execute', `Executing module: ${module.name}`);
      
      try {
        const output = await this.executeWithTimeout(module, input);
        moduleOutputs.push(output);
        modulesExecuted.push(moduleId);
        
        // Update game state for next module
        gameState = output.gameState;
        
        // Add output to context for next modules
        context[moduleId] = {
          rulings: output.rulings,
          citations: output.citations,
          wasRelevant: output.wasRelevant
        };
        
        this.addTrace(moduleId, 'complete', 
          `Completed with ${output.rulings.length} ruling(s)`,
          { powerToughness: output.gameState.powerToughness }
        );
        
      } catch (error) {
        this.addTrace(moduleId, 'complete', 
          `Error: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }
    
    // Step 6: Aggregate results
    const result = this.aggregateResults(
      question,
      analysis,
      moduleOutputs,
      modulesExecuted,
      gameState,
      startTime
    );
    
    return result;
  }
  
  // --------------------------------------------------------------------------
  // MODULE DETERMINATION
  // --------------------------------------------------------------------------
  
  /**
   * Determine which modules are required for this query
   */
  private determineRequiredModules(
    analysis: AnalyzedQuestion,
    multiIntent: MultiIntentResult
  ): ModuleId[] {
    const required = new Set<ModuleId>();
    
    // 1. Add modules from detected compound pattern
    if (multiIntent.isCompound && multiIntent.compoundPattern) {
      const pattern = COMPOUND_PATTERNS.find(p => p.id === multiIntent.compoundPattern);
      if (pattern) {
        for (const moduleId of pattern.requiredModules) {
          required.add(moduleId);
        }
      }
    }
    
    // 2. Add modules from preprocessor card triggers
    for (const cardName of analysis.cardNames) {
      const lowerCard = cardName.toLowerCase();
      const modules = PREPROCESSOR_CARD_TRIGGERS[lowerCard];
      if (modules) {
        for (const moduleId of modules) {
          required.add(moduleId);
        }
      }
    }
    
    // 3. Add modules from intent mapping
    for (const intent of multiIntent.intents) {
      const moduleId = this.intentToModule(intent.intent);
      if (moduleId) {
        required.add(moduleId);
      }
    }
    
    // 4. Always check ContinuousEffects if any layer cards mentioned
    const layerCards = ['humility', 'opalescence', 'blood moon', 'urborg', 'dress down'];
    if (layerCards.some(c => analysis.normalizedText.includes(c))) {
      required.add('ContinuousEffects');
    }
    
    // 5. Always check StateBasedActions if death/damage mentioned
    if (/\b(dies?|death|lethal|damage|destroy)\b/i.test(analysis.normalizedText)) {
      required.add('StateBasedActions');
    }
    
    return Array.from(required);
  }
  
  /**
   * Map intent to primary module
   */
  private intentToModule(intent: string): ModuleId | null {
    const mapping: Record<string, ModuleId> = {
      'CombatResolution': 'CombatResolution',
      'CardInteraction': 'ContinuousEffects',
      'KeywordRules': 'KeywordProcessor',
      'CardRules': 'ContinuousEffects',
      'StackTiming': 'StackTiming',
      'ZoneReplacement': 'ZoneTransitions'
    };
    return mapping[intent] || null;
  }
  
  // --------------------------------------------------------------------------
  // DEPENDENCY ORDERING
  // --------------------------------------------------------------------------
  
  /**
   * Order modules respecting their dependencies
   */
  private orderModulesByDependency(modules: ModuleId[]): ModuleId[] {
    const ordered: ModuleId[] = [];
    const visited = new Set<ModuleId>();
    const visiting = new Set<ModuleId>();
    
    const visit = (moduleId: ModuleId) => {
      if (visited.has(moduleId)) return;
      if (visiting.has(moduleId)) {
        // Cycle detected, use priority order
        return;
      }
      
      visiting.add(moduleId);
      
      // Visit dependencies first
      const deps = MODULE_DEPENDENCIES[moduleId] || [];
      for (const dep of deps) {
        if (modules.includes(dep)) {
          visit(dep);
        }
      }
      
      visiting.delete(moduleId);
      visited.add(moduleId);
      ordered.push(moduleId);
    };
    
    // Sort by priority first, then do topological sort
    const sortedByPriority = [...modules].sort((a, b) => 
      (MODULE_PRIORITY[a] || 99) - (MODULE_PRIORITY[b] || 99)
    );
    
    for (const moduleId of sortedByPriority) {
      visit(moduleId);
    }
    
    return ordered;
  }
  
  // --------------------------------------------------------------------------
  // PREPROCESSOR
  // --------------------------------------------------------------------------
  
  /**
   * Run preprocessor pass for known cards
   */
  private async runPreprocessor(
    question: string,
    analysis: AnalyzedQuestion,
    gameState: EvaluatedGameState
  ): Promise<EvaluatedGameState> {
    this.addTrace('ContinuousEffects', 'check', 'Running preprocessor pass');
    
    // Check for global effect cards
    const normalizedText = analysis.normalizedText;
    
    // Humility check
    if (normalizedText.includes('humility')) {
      gameState.flags.add('all-creatures-lose-abilities');
      gameState.flags.add('all-creatures-1-1');
      gameState.continuousEffects.push({
        source: 'Humility',
        layer: 6,
        effect: 'Creatures lose all abilities',
        appliesTo: ['all-creatures']
      });
      gameState.continuousEffects.push({
        source: 'Humility',
        layer: 7,
        effect: 'Creatures have base P/T 1/1',
        appliesTo: ['all-creatures']
      });
      this.addTrace('ContinuousEffects', 'check', 
        'Preprocessor: Detected Humility - flagging ability removal and P/T setting');
    }
    
    // Blood Moon check
    if (normalizedText.includes('blood moon')) {
      gameState.flags.add('nonbasic-lands-are-mountains');
      gameState.continuousEffects.push({
        source: 'Blood Moon',
        layer: 4,
        effect: 'Nonbasic lands are Mountains',
        appliesTo: ['nonbasic-lands']
      });
      this.addTrace('ContinuousEffects', 'check', 
        'Preprocessor: Detected Blood Moon - flagging land type change');
    }
    
    // Rest in Peace check
    if (normalizedText.includes('rest in peace') || normalizedText.includes('rip')) {
      gameState.flags.add('graveyard-exiled');
      this.addTrace('ZoneTransitions', 'check', 
        'Preprocessor: Detected Rest in Peace - flagging graveyard replacement');
    }
    
    // Dress Down check
    if (normalizedText.includes('dress down')) {
      gameState.flags.add('creatures-lose-abilities-until-eot');
      this.addTrace('ContinuousEffects', 'check', 
        'Preprocessor: Detected Dress Down - flagging temporary ability removal');
    }
    
    return gameState;
  }
  
  // --------------------------------------------------------------------------
  // EXECUTION
  // --------------------------------------------------------------------------
  
  /**
   * Execute a module with timeout
   */
  private async executeWithTimeout(
    module: ReasoningModule,
    input: ModuleInput
  ): Promise<ModuleOutput> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error(`Module ${module.id} timed out after ${this.config.moduleTimeoutMs}ms`));
      }, this.config.moduleTimeoutMs);
      
      module.execute(input)
        .then(result => {
          clearTimeout(timeout);
          resolve(result);
        })
        .catch(error => {
          clearTimeout(timeout);
          reject(error);
        });
    });
  }
  
  // --------------------------------------------------------------------------
  // RESULT AGGREGATION
  // --------------------------------------------------------------------------
  
  /**
   * Aggregate results from all modules into final answer
   */
  private aggregateResults(
    question: string,
    analysis: AnalyzedQuestion,
    outputs: ModuleOutput[],
    modulesExecuted: ModuleId[],
    finalState: EvaluatedGameState,
    startTime: number
  ): CompositionResult {
    // Collect all rulings
    const allRulings = outputs.flatMap(o => o.rulings);
    
    // Collect all citations (deduplicated)
    const allCitations = [...new Set(outputs.flatMap(o => o.citations))];
    
    // Build explanation from module outputs
    const explanationParts = outputs
      .filter(o => o.wasRelevant && o.explanation)
      .map(o => o.explanation);
    
    const explanation = explanationParts.join('\n\n');
    
    // Calculate overall confidence
    const relevantOutputs = outputs.filter(o => o.wasRelevant);
    const confidence = relevantOutputs.length > 0
      ? relevantOutputs.reduce((sum, o) => {
          const avgRulingConfidence = o.rulings.length > 0
            ? o.rulings.reduce((s, r) => s + r.confidence, 0) / o.rulings.length
            : 0.5;
          return sum + avgRulingConfidence;
        }, 0) / relevantOutputs.length
      : 0.5;
    
    // Build answer summary
    const answer = this.buildAnswerSummary(question, allRulings, finalState);
    
    return {
      answer,
      explanation,
      rulings: allRulings,
      citations: allCitations,
      modulesExecuted,
      finalState,
      confidence,
      trace: this.trace,
      totalExecutionTimeMs: Date.now() - startTime
    };
  }
  
  /**
   * Build a concise answer summary
   */
  private buildAnswerSummary(
    question: string,
    rulings: ModuleOutput['rulings'],
    finalState: EvaluatedGameState
  ): string {
    if (rulings.length === 0) {
      return 'No specific rulings were generated for this question.';
    }
    
    // Group rulings by type
    const byType = new Map<string, typeof rulings>();
    for (const ruling of rulings) {
      const existing = byType.get(ruling.type) || [];
      existing.push(ruling);
      byType.set(ruling.type, existing);
    }
    
    const parts: string[] = [];
    
    // Damage rulings first
    const damageRulings = byType.get('damage') || [];
    if (damageRulings.length > 0) {
      parts.push(damageRulings.map(r => r.ruling).join(' '));
    }
    
    // Death rulings
    const deathRulings = byType.get('death') || [];
    if (deathRulings.length > 0) {
      parts.push(deathRulings.map(r => r.ruling).join(' '));
    }
    
    // State changes
    const stateRulings = byType.get('state-change') || [];
    if (stateRulings.length > 0) {
      parts.push(stateRulings.map(r => r.ruling).join(' '));
    }
    
    // Ability rulings
    const abilityRulings = byType.get('ability') || [];
    if (abilityRulings.length > 0) {
      parts.push(abilityRulings.map(r => r.ruling).join(' '));
    }
    
    // Trigger rulings
    const triggerRulings = byType.get('trigger') || [];
    if (triggerRulings.length > 0) {
      parts.push(triggerRulings.map(r => r.ruling).join(' '));
    }
    
    return parts.join(' ') || 'See detailed explanation below.';
  }
  
  // --------------------------------------------------------------------------
  // TRACING
  // --------------------------------------------------------------------------
  
  /**
   * Add trace entry
   */
  private addTrace(
    moduleId: ModuleId,
    phase: CompositionTraceEntry['phase'],
    message: string,
    gameStateSnapshot?: Partial<EvaluatedGameState>
  ): void {
    if (!this.config.enableTracing) return;
    
    this.trace.push({
      moduleId,
      phase,
      message,
      gameStateSnapshot,
      timestamp: Date.now()
    });
  }
  
  /**
   * Get current trace
   */
  getTrace(): CompositionTraceEntry[] {
    return [...this.trace];
  }
  
  /**
   * Clear trace
   */
  clearTrace(): void {
    this.trace = [];
  }
}

// ============================================================================
// FACTORY
// ============================================================================

export function createIntentCompositionOrchestrator(
  config?: Partial<OrchestratorConfig>
): IntentCompositionOrchestrator {
  return new IntentCompositionOrchestrator(config);
}
