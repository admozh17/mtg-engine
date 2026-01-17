/**
 * MTG Adaptive Router Server (v3)
 * 
 * Production-ready Express server with:
 * - Telemetry and metrics endpoints
 * - Triage and debugging endpoints
 * - Feedback collection endpoints
 * - Request timeouts
 * - LLM failover handling
 * - Health checks
 */

import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { 
  createSemanticOrchestrator, 
  createAllHandlers,
  SemanticModularOrchestrator 
} from './index';
import { loadConfig, AppConfig } from './config';
import { createTelemetryCollector, TelemetryCollector } from './telemetry/telemetry-collector';
import { createTriageTools, TriageTools } from './triage/triage-tools';
import { createTrainingDataLogger, TrainingDataLogger } from './training/training-data-logger';
import { createTrainingBuffer, TrainingBuffer } from './training/training-buffer';
import { createRoutingAccuracyAuditor, RoutingAccuracyAuditor } from './audit/routing-accuracy-auditor';
import { IntentKind } from './core/types';

// ============================================================================
// TYPES
// ============================================================================

interface ServerState {
  orchestrator: SemanticModularOrchestrator;
  telemetry: TelemetryCollector;
  triageTools: TriageTools;
  trainingLogger: TrainingDataLogger;
  trainingBuffer: TrainingBuffer;
  config: AppConfig;
  startTime: number;
  requestCount: number;
  llmFailures: number;
  lastLLMCheck: number;
  llmAvailable: boolean;
}

// ============================================================================
// TIMEOUT MIDDLEWARE
// ============================================================================

function timeoutMiddleware(timeoutMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const timeout = setTimeout(() => {
      if (!res.headersSent) {
        res.status(504).json({
          success: false,
          error: 'Request timeout',
          timeoutMs
        });
      }
    }, timeoutMs);
    
    // Store timeout for cleanup
    (req as any).timeoutHandle = timeout;
    
    res.on('finish', () => {
      clearTimeout(timeout);
    });
    
    next();
  };
}

// ============================================================================
// ASYNC HANDLER WRAPPER WITH TIMEOUT
// ============================================================================

function asyncHandler(
  fn: (req: Request, res: Response) => Promise<void>,
  timeoutMs: number = 30000
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Create a promise that rejects after timeout
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('Handler timeout')), timeoutMs);
      });
      
      // Race between handler and timeout
      await Promise.race([fn(req, res), timeoutPromise]);
    } catch (error) {
      if (!res.headersSent) {
        const message = error instanceof Error ? error.message : 'Internal server error';
        res.status(500).json({
          success: false,
          error: message
        });
      }
    }
  };
}

// ============================================================================
// LLM FAILOVER HANDLING
// ============================================================================

async function checkLLMAvailability(state: ServerState): Promise<boolean> {
  const now = Date.now();
  
  // Only check every 30 seconds
  if (now - state.lastLLMCheck < 30000) {
    return state.llmAvailable;
  }
  
  state.lastLLMCheck = now;
  
  try {
    const available = await state.orchestrator.isSemanticAvailable();
    
    if (!available && state.llmAvailable) {
      console.warn('⚠️ LLM became unavailable, falling back to scored routing');
      state.llmFailures++;
    } else if (available && !state.llmAvailable) {
      console.log('✅ LLM is available again');
    }
    
    state.llmAvailable = available;
    return available;
  } catch {
    state.llmAvailable = false;
    state.llmFailures++;
    return false;
  }
}

// ============================================================================
// CREATE SERVER
// ============================================================================

export function createServer(customConfig?: Partial<AppConfig>): express.Express {
  const app = express();
  const config = { ...loadConfig(), ...customConfig };
  
  // Initialize state
  const orchestrator = createSemanticOrchestrator({
    useSemanticRouter: true,
    semanticConfidenceThreshold: 0.7,
    blendStrategy: 'semantic-first',
    enableLearning: true,
    enableTracing: true,
    enableLLMFallback: true,
    enablePersonalization: true,
    ollama: config.ollama
  });
  
  orchestrator.registerHandlers(createAllHandlers());
  
  const telemetry = createTelemetryCollector({
    persistToDisk: true,
    storagePath: './data/telemetry'
  });
  
  const triageTools = createTriageTools(
    orchestrator.getRouter().getTraceLogger(),
    orchestrator.getRouter().getFeedbackCollector(),
    telemetry
  );
  
  const trainingLogger = createTrainingDataLogger({
    storagePath: './data/training-logs',
    enabled: true
  });
  
  const trainingBuffer = createTrainingBuffer({
    storagePath: './data/training-buffer'
  });
  
  const state: ServerState = {
    orchestrator,
    telemetry,
    triageTools,
    trainingLogger,
    trainingBuffer,
    config,
    startTime: Date.now(),
    requestCount: 0,
    llmFailures: 0,
    lastLLMCheck: 0,
    llmAvailable: false
  };
  
  // Middleware
  app.use(cors());
  app.use(express.json());
  app.use(timeoutMiddleware(35000)); // Global 35s timeout
  
  // ==========================================================================
  // CORE ENDPOINTS
  // ==========================================================================
  
  /**
   * POST /api/process - Main question processing with timeout
   */
  app.post('/api/process', asyncHandler(async (req: Request, res: Response) => {
    const startTime = Date.now();
    const { question, userId } = req.body;
    
    if (!question || typeof question !== 'string') {
      res.status(400).json({
        success: false,
        error: 'Question is required'
      });
      return;
    }
    
    state.requestCount++;
    
    // Check LLM availability (with caching)
    await checkLLMAvailability(state);
    
    // Process with timeout protection
    const result = await state.orchestrator.processQuestion(question, userId);
    
    const responseTime = Date.now() - startTime;
    
    // Record telemetry
    state.telemetry.recordFromResponse(
      result.debug?.requestId || 'unknown',
      result.debug?.routedIntent,
      result,
      responseTime
    );
    
    // Record to training logs
    state.trainingLogger.logFromResponse(
      question,
      result.debug?.analysis,
      result.debug?.routedIntent,
      result,
      { userId, tag: req.body.tag, sessionId: req.body.sessionId }
    );
    
    res.json(result);
  }, 30000)); // 30s handler timeout
  
  /**
   * POST /api/feedback - Record user feedback
   */
  app.post('/api/feedback', asyncHandler(async (req: Request, res: Response) => {
    const { userId, question, wasCorrect, routedIntent, correctIntent, feedback } = req.body;
    
    if (!question) {
      res.status(400).json({ success: false, error: 'Question is required' });
      return;
    }
    
    state.orchestrator.recordFeedback(
      userId || 'anonymous',
      question,
      wasCorrect ?? false,
      routedIntent,
      correctIntent,
      feedback
    );
    
    // Record in telemetry
    state.telemetry.recordFeedback({
      timestamp: Date.now(),
      userId,
      routedIntent,
      correctIntent: correctIntent || routedIntent,
      wasCorrect: wasCorrect ?? (routedIntent === correctIntent)
    });
    
    res.json({
      success: true,
      message: 'Feedback recorded'
    });
  }));
  
  // ==========================================================================
  // TELEMETRY ENDPOINTS
  // ==========================================================================
  
  /**
   * GET /api/telemetry/dashboard - Get dashboard summary
   */
  app.get('/api/telemetry/dashboard', (req: Request, res: Response) => {
    const dashboard = state.telemetry.getDashboardSummary();
    res.json(dashboard);
  });
  
  /**
   * GET /api/telemetry/current - Get current metrics
   */
  app.get('/api/telemetry/current', (req: Request, res: Response) => {
    const window = req.query.window === 'hour' ? 'hour' : 'minute';
    const snapshot = state.telemetry.getCurrentSnapshot(window as any);
    res.json(snapshot);
  });
  
  /**
   * GET /api/telemetry/history - Get historical metrics
   */
  app.get('/api/telemetry/history', (req: Request, res: Response) => {
    const window = req.query.window === 'hour' ? 'hour' : 'minute';
    const count = parseInt(req.query.count as string) || (window === 'hour' ? 24 : 60);
    
    const snapshots = window === 'hour' 
      ? state.telemetry.getHourSnapshots(count)
      : state.telemetry.getMinuteSnapshots(count);
    
    res.json({
      window,
      count: snapshots.length,
      snapshots
    });
  });
  
  // ==========================================================================
  // TRIAGE ENDPOINTS
  // ==========================================================================
  
  /**
   * GET /api/triage/report - Generate triage report
   */
  app.get('/api/triage/report', (req: Request, res: Response) => {
    const hours = parseInt(req.query.hours as string) || 24;
    const report = state.triageTools.generateTriageReport(hours);
    res.json(report);
  });
  
  /**
   * GET /api/triage/low-confidence - Get low confidence traces
   */
  app.get('/api/triage/low-confidence', (req: Request, res: Response) => {
    const threshold = parseFloat(req.query.threshold as string) || 0.6;
    const limit = parseInt(req.query.limit as string) || 50;
    
    const traces = state.triageTools.getLowConfidenceTraces(threshold, limit);
    res.json({
      threshold,
      count: traces.length,
      traces
    });
  });
  
  /**
   * GET /api/triage/disagreements - Get semantic vs scored disagreements
   */
  app.get('/api/triage/disagreements', (req: Request, res: Response) => {
    const limit = parseInt(req.query.limit as string) || 50;
    const traces = state.triageTools.getDisagreementTraces(limit);
    res.json({
      count: traces.length,
      traces
    });
  });
  
  /**
   * GET /api/triage/errors - Get error traces
   */
  app.get('/api/triage/errors', (req: Request, res: Response) => {
    const limit = parseInt(req.query.limit as string) || 50;
    const traces = state.triageTools.getErrorTraces(limit);
    res.json({
      count: traces.length,
      traces
    });
  });
  
  /**
   * GET /api/triage/patterns - Get misrouted patterns
   */
  app.get('/api/triage/patterns', (req: Request, res: Response) => {
    const patterns = state.triageTools.analyzeMisroutedPatterns();
    res.json({
      count: patterns.length,
      patterns
    });
  });
  
  // ==========================================================================
  // DEBUG ENDPOINTS
  // ==========================================================================
  
  /**
   * POST /api/debug/route - Test routing without handler execution
   */
  app.post('/api/debug/route', asyncHandler(async (req: Request, res: Response) => {
    const { question, userId } = req.body;
    
    if (!question) {
      res.status(400).json({ success: false, error: 'Question is required' });
      return;
    }
    
    const userProfile = userId 
      ? state.orchestrator.getProfileManager().getProfile(userId)
      : undefined;
    
    const routedIntent = await state.orchestrator.getRouter().route(question, userProfile);
    
    res.json({
      question,
      primary: routedIntent.primary,
      alternatives: routedIntent.alternatives,
      needsClarification: routedIntent.needsClarification,
      clarificationPrompt: routedIntent.clarificationPrompt,
      analysis: routedIntent.analysis,
      routingTrace: routedIntent.routingTrace
    });
  }));
  
  /**
   * POST /api/debug/test-batch - Batch test multiple questions
   */
  app.post('/api/debug/test-batch', asyncHandler(async (req: Request, res: Response) => {
    const { questions } = req.body;
    
    if (!Array.isArray(questions)) {
      res.status(400).json({ success: false, error: 'Questions array is required' });
      return;
    }
    
    const results = await state.triageTools.batchTestRouting(
      questions,
      state.orchestrator.getRouter()
    );
    
    res.json({
      count: results.length,
      results
    });
  }, 60000)); // 60s timeout for batch
  
  // ==========================================================================
  // PROFILE ENDPOINTS
  // ==========================================================================
  
  /**
   * GET /api/profile/:userId - Get user profile
   */
  app.get('/api/profile/:userId', (req: Request, res: Response) => {
    const { userId } = req.params;
    const profile = state.orchestrator.getProfileManager().getProfile(userId);
    
    if (!profile) {
      res.status(404).json({ success: false, error: 'Profile not found' });
      return;
    }
    
    res.json(profile);
  });
  
  /**
   * POST /api/profile/:userId/alias - Add alias
   */
  app.post('/api/profile/:userId/alias', (req: Request, res: Response) => {
    const { userId } = req.params;
    const { alias, cardName } = req.body;
    
    state.orchestrator.getProfileManager().addAlias(userId, alias, cardName);
    
    res.json({ success: true, message: `Alias '${alias}' → '${cardName}' added` });
  });
  
  /**
   * DELETE /api/profile/:userId/alias/:alias - Remove alias
   */
  app.delete('/api/profile/:userId/alias/:alias', (req: Request, res: Response) => {
    const { userId, alias } = req.params;
    
    state.orchestrator.getProfileManager().removeAlias(userId, alias);
    
    res.json({ success: true, message: `Alias '${alias}' removed` });
  });
  
  // ==========================================================================
  // CONFIG & HEALTH ENDPOINTS
  // ==========================================================================
  
  /**
   * GET /api/config - Get current configuration
   */
  app.get('/api/config', (req: Request, res: Response) => {
    res.json({
      config: state.orchestrator.getConfig(),
      stats: state.orchestrator.getStats()
    });
  });
  
  /**
   * PUT /api/config - Update configuration
   */
  app.put('/api/config', (req: Request, res: Response) => {
    const updates = req.body;
    state.orchestrator.updateConfig(updates);
    res.json({
      success: true,
      message: 'Configuration updated',
      config: state.orchestrator.getConfig()
    });
  });
  
  /**
   * GET /api/health - Health check with detailed status
   */
  app.get('/api/health', asyncHandler(async (req: Request, res: Response) => {
    const llmAvailable = await checkLLMAvailability(state);
    const uptime = Date.now() - state.startTime;
    const stats = state.orchestrator.getStats();
    const dashboard = state.telemetry.getDashboardSummary();
    
    const health = {
      status: llmAvailable ? 'healthy' : 'degraded',
      uptime,
      uptimeFormatted: formatUptime(uptime),
      requestCount: state.requestCount,
      llm: {
        available: llmAvailable,
        failures: state.llmFailures,
        lastCheck: new Date(state.lastLLMCheck).toISOString()
      },
      routing: {
        handlers: stats.handlers.count,
        semanticEnabled: stats.system.semanticEnabled,
        blendStrategy: stats.system.blendStrategy
      },
      metrics: {
        avgConfidence: dashboard.current.avgConfidence,
        avgResponseTimeMs: dashboard.current.avgResponseTimeMs,
        errorRate: dashboard.current.errorRate,
        llmFallbackRate: dashboard.current.llmFallbackRate
      },
      alerts: dashboard.alerts
    };
    
    const statusCode = llmAvailable ? 200 : 503;
    res.status(statusCode).json(health);
  }));
  
  /**
   * GET /api/health/simple - Simple health check (for load balancers)
   */
  app.get('/api/health/simple', (req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });
  
  // ==========================================================================
  // FEEDBACK UI SUPPORT ENDPOINTS
  // ==========================================================================
  
  /**
   * GET /api/feedback/intents - Get list of valid intents for feedback UI
   */
  app.get('/api/feedback/intents', (req: Request, res: Response) => {
    const intents: IntentKind[] = [
      'CombatResolution',
      'CardInteraction', 
      'KeywordRules',
      'CardRules',
      'StackTiming',
      'ZoneReplacement',
      'GeneralRules',
      'NonRules'
    ];
    
    res.json({
      intents,
      descriptions: {
        CombatResolution: 'Combat damage, blocking, attacking, P/T interactions',
        CardInteraction: 'How multiple cards interact, layer system',
        KeywordRules: 'How a keyword ability works (flying, deathtouch, etc.)',
        CardRules: 'How a single card works',
        StackTiming: 'Timing, priority, responding, stack resolution',
        ZoneReplacement: 'Zone changes, blink, replacement effects',
        GeneralRules: 'General game rules, state-based actions, turn structure',
        NonRules: 'Not a rules question (lore, strategy, prices)'
      }
    });
  });
  
  /**
   * GET /api/feedback/stats - Get feedback statistics
   */
  app.get('/api/feedback/stats', (req: Request, res: Response) => {
    const stats = state.orchestrator.getRouter().getFeedbackCollector().getStats();
    res.json(stats);
  });
  
  /**
   * GET /api/feedback/corrections - Get active learned corrections
   */
  app.get('/api/feedback/corrections', (req: Request, res: Response) => {
    const corrections = state.orchestrator.getRouter().getFeedbackCollector().getActiveCorrections();
    res.json({
      count: corrections.length,
      corrections
    });
  });
  
  // ==========================================================================
  // TRAINING ENDPOINTS
  // ==========================================================================
  
  /**
   * GET /api/training/stats - Get training data statistics
   */
  app.get('/api/training/stats', (req: Request, res: Response) => {
    const logStats = state.trainingLogger.getStats();
    const bufferStats = state.trainingBuffer.getStats();
    
    res.json({
      logs: logStats,
      buffer: bufferStats,
      totalTrainingExamples: bufferStats.correct + bufferStats.misrouted,
      needsReview: bufferStats.ambiguous
    });
  });
  
  /**
   * GET /api/training/logs - Get recent routing logs
   */
  app.get('/api/training/logs', (req: Request, res: Response) => {
    const limit = parseInt(req.query.limit as string) || 100;
    const entries = state.trainingLogger.readEntries({ limit });
    
    res.json({
      count: entries.length,
      entries
    });
  });
  
  /**
   * POST /api/training/categorize - Categorize recent logs into training buffer
   */
  app.post('/api/training/categorize', (req: Request, res: Response) => {
    const days = parseInt(req.body.days as string) || 7;
    const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    
    const results = state.trainingBuffer.categorizeFromLogs(state.trainingLogger, { startDate });
    
    res.json({
      success: true,
      categorized: results,
      message: `Categorized ${results.correct + results.misrouted + results.ambiguous} entries`
    });
  });
  
  /**
   * GET /api/training/examples/:type - Get training examples by type
   */
  app.get('/api/training/examples/:type', (req: Request, res: Response) => {
    const { type } = req.params;
    const limit = parseInt(req.query.limit as string) || 50;
    
    let examples;
    switch (type) {
      case 'correct':
        examples = state.trainingBuffer.readCorrectExamples(limit);
        break;
      case 'misrouted':
        examples = state.trainingBuffer.readMisroutedExamples(limit);
        break;
      case 'ambiguous':
        examples = state.trainingBuffer.readAmbiguousExamples(limit);
        break;
      case 'pairs':
        examples = state.trainingBuffer.readContrastivePairs(limit);
        break;
      default:
        res.status(400).json({ error: 'Invalid type. Use: correct, misrouted, ambiguous, pairs' });
        return;
    }
    
    res.json({
      type,
      count: examples.length,
      examples
    });
  });
  
  /**
   * POST /api/training/promote - Promote ambiguous example
   */
  app.post('/api/training/promote', (req: Request, res: Response) => {
    const { sourceId, correctIntent } = req.body;
    
    if (!sourceId || !correctIntent) {
      res.status(400).json({ error: 'sourceId and correctIntent required' });
      return;
    }
    
    state.trainingBuffer.promoteAmbiguous(sourceId, correctIntent);
    
    res.json({
      success: true,
      message: `Promoted ${sourceId} with intent ${correctIntent}`
    });
  });
  
  /**
   * POST /api/training/export - Export training data
   */
  app.post('/api/training/export', (req: Request, res: Response) => {
    const format = req.body.format || 'jsonl';
    
    try {
      const outFile = state.trainingBuffer.exportForTraining(format);
      const stats = state.trainingBuffer.getStats();
      
      res.json({
        success: true,
        file: outFile,
        stats
      });
    } catch (error) {
      res.status(400).json({ 
        success: false, 
        error: error instanceof Error ? error.message : 'Export failed' 
      });
    }
  });

  // ==========================================================================
  // ACCURACY AUDIT ENDPOINTS
  // ==========================================================================
  
  /**
   * GET /api/audit/accuracy - Get full accuracy comparison report
   */
  app.get('/api/audit/accuracy', (req: Request, res: Response) => {
    const days = parseInt(req.query.days as string) || 7;
    const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    
    const auditor = createRoutingAccuracyAuditor();
    const count = auditor.loadFromLogs(state.trainingLogger, { startDate });
    
    if (count === 0) {
      res.json({
        success: true,
        message: 'No entries to analyze',
        entriesAnalyzed: 0
      });
      return;
    }
    
    const metrics = auditor.calculateMetrics();
    
    res.json({
      success: true,
      entriesAnalyzed: count,
      daysAnalyzed: days,
      metrics
    });
  });
  
  /**
   * GET /api/audit/disagreements - Get LLM vs Symbolic disagreements
   */
  app.get('/api/audit/disagreements', (req: Request, res: Response) => {
    const days = parseInt(req.query.days as string) || 7;
    const limit = parseInt(req.query.limit as string) || 50;
    const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    
    const auditor = createRoutingAccuracyAuditor();
    auditor.loadFromLogs(state.trainingLogger, { startDate });
    
    const disagreements = auditor.getDisagreements(limit);
    const metrics = auditor.calculateMetrics();
    
    res.json({
      success: true,
      daysAnalyzed: days,
      disagreementRate: metrics.disagreement.rate,
      count: disagreements.length,
      disagreements
    });
  });
  
  /**
   * GET /api/audit/wins - Get where each system outperformed
   */
  app.get('/api/audit/wins', (req: Request, res: Response) => {
    const days = parseInt(req.query.days as string) || 30;
    const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    
    const auditor = createRoutingAccuracyAuditor();
    auditor.loadFromLogs(state.trainingLogger, { startDate });
    
    const semanticWins = auditor.getSemanticWins();
    const symbolicWins = auditor.getSymbolicWins();
    const bothWrong = auditor.getBothWrong();
    
    const total = semanticWins.length + symbolicWins.length + bothWrong.length;
    
    res.json({
      success: true,
      daysAnalyzed: days,
      groundTruthCount: total,
      semanticWins: {
        count: semanticWins.length,
        rate: total > 0 ? semanticWins.length / total : 0,
        examples: semanticWins.slice(0, 10)
      },
      symbolicWins: {
        count: symbolicWins.length,
        rate: total > 0 ? symbolicWins.length / total : 0,
        examples: symbolicWins.slice(0, 10)
      },
      bothWrong: {
        count: bothWrong.length,
        rate: total > 0 ? bothWrong.length / total : 0,
        examples: bothWrong.slice(0, 10)
      }
    });
  });
  
  /**
   * GET /api/audit/by-intent/:intent - Get accuracy stats for specific intent
   */
  app.get('/api/audit/by-intent/:intent', (req: Request, res: Response) => {
    const { intent } = req.params;
    const days = parseInt(req.query.days as string) || 30;
    const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    
    const auditor = createRoutingAccuracyAuditor();
    auditor.loadFromLogs(state.trainingLogger, { startDate });
    
    const entries = auditor.getByIntent(intent as any);
    const metrics = auditor.calculateMetrics();
    const intentMetrics = metrics.byIntent[intent as keyof typeof metrics.byIntent];
    
    res.json({
      success: true,
      intent,
      daysAnalyzed: days,
      entryCount: entries.length,
      metrics: intentMetrics,
      recentEntries: entries.slice(0, 20)
    });
  });
  
  /**
   * POST /api/audit/export - Export full audit results
   */
  app.post('/api/audit/export', (req: Request, res: Response) => {
    const days = parseInt(req.body.days as string) || 30;
    const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    
    const auditor = createRoutingAccuracyAuditor();
    auditor.loadFromLogs(state.trainingLogger, { startDate });
    
    const outFile = auditor.exportResults();
    
    res.json({
      success: true,
      file: outFile,
      entriesAnalyzed: auditor.getEntryCount()
    });
  });

  // Error handler
  app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
    console.error('Server error:', err);
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        error: 'Internal server error'
      });
    }
  });
  
  return app;
}

// ============================================================================
// UTILITIES
// ============================================================================

function formatUptime(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  
  if (days > 0) return `${days}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
}

// ============================================================================
// MAIN
// ============================================================================

async function main(): Promise<void> {
  const config = loadConfig();
  const app = createServer();
  const port = config.server?.port || 3000;
  
  const server = app.listen(port, () => {
    console.log(`
╔══════════════════════════════════════════════════════════════╗
║           MTG Adaptive Router Server v3.1.0                  ║
╠══════════════════════════════════════════════════════════════╣
║  Server running on http://localhost:${port}                     ║
║                                                              ║
║  Endpoints:                                                  ║
║    POST /api/process          - Process question             ║
║    POST /api/feedback         - Submit feedback              ║
║    GET  /api/telemetry/*      - Telemetry & metrics          ║
║    GET  /api/triage/*         - Triage & debugging           ║
║    GET  /api/training/*       - Training data & logs         ║
║    GET  /api/audit/*          - LLM vs Symbolic accuracy     ║
║    POST /api/debug/*          - Debug endpoints              ║
║    GET  /api/health           - Health check                 ║
║                                                              ║
║  Features:                                                   ║
║    ✓ Semantic LLM routing                                    ║
║    ✓ Request timeouts (30s)                                  ║
║    ✓ LLM failover to scored routing                          ║
║    ✓ Telemetry & metrics                                     ║
║    ✓ Triage & debugging tools                                ║
║    ✓ Training data logging (JSONL)                           ║
║    ✓ LLM vs Symbolic accuracy audit                          ║
╚══════════════════════════════════════════════════════════════╝
    `);
  });
  
  // Graceful shutdown
  process.on('SIGTERM', () => {
    console.log('Received SIGTERM, shutting down...');
    server.close(() => {
      console.log('Server closed');
      process.exit(0);
    });
  });
}

// Run if executed directly
if (require.main === module) {
  main().catch(console.error);
}

export { createServer };
