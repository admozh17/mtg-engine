/**
 * MTG Rules Judge Backend Server
 * 
 * Express API that exposes:
 * - POST /api/process - Main question processing endpoint
 * - GET /api/health - Health check
 * - GET /api/status - Status with Ollama connectivity
 * 
 * Flow:
 * 1. Try direct regex parse (fast path for combat)
 * 2. If fails, use full orchestrator pipeline (Ollama → Kernel)
 */

import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { orchestrator, MTGHybridOrchestrator } from './hybrid-orchestrator.js';
import { EngineResponse, CombatScenario } from './types.js';
import { parseKeywordsFromString } from './conversion-utils.js';
import { createCD12Orchestrator, CD12Orchestrator } from './adaptive/cd12-orchestrator.js';
import { RulesKernel } from './rules-kernel.js';
import { createRoutingAccuracyAuditor } from './adaptive/audit/routing-accuracy-auditor.js';

// ============================================================================
// CONFIGURATION
// ============================================================================

const PORT = parseInt(process.env.PORT || '3001');
const HOST = process.env.HOST || '0.0.0.0';
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
const OLLAMA_ENABLED = process.env.OLLAMA_ENABLED !== 'false';
// Enable CD12 semantic orchestrator by default (includes verb-based classifier)
const USE_CD12_SEMANTIC = process.env.USE_CD12_SEMANTIC !== 'false';

// ============================================================================
// EXPRESS APP SETUP
// ============================================================================

const app = express();

// Middleware
app.use(cors({
  origin: CORS_ORIGIN,
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json({ limit: '10kb' }));

// Request logging
app.use((req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`${req.method} ${req.path} ${res.statusCode} ${duration}ms`);
  });
  next();
});

// ============================================================================
// ORCHESTRATOR INITIALIZATION
// ============================================================================

// Initialize CD12 orchestrator if enabled
let cd12Orchestrator: CD12Orchestrator | undefined;
if (USE_CD12_SEMANTIC) {
  console.log('🔮 CD12 Semantic Orchestrator enabled');
  const kernel = new RulesKernel();
  cd12Orchestrator = createCD12Orchestrator({
    useSemanticRouter: true,
    semanticConfidenceThreshold: 0.7,
    blendStrategy: 'semantic-first',
    enableLLMFallback: true,
    enablePersonalization: true,
    enableLearning: true,
    enableTracing: true,
    // CD20: Enable verb-based classifier as primary
    enableVerbBasedClassifier: true,
    verbBasedClassifierPrimary: true,
    // CD19: Enable multi-intent classifier
    enableMultiIntentClassifier: true,
    enableModularSystem: true
  }, kernel);
  
  // Check LLM availability
  cd12Orchestrator.isSemanticAvailable().then(available => {
    if (available) {
      console.log('✅ LLM (Ollama) is available for semantic routing');
    } else {
      console.log('⚠️  LLM (Ollama) is not available - will fallback to feature-based routing');
    }
  });
} else {
  console.log('📊 Using standard orchestrator');
}

// ============================================================================
// API ENDPOINTS
// ============================================================================

/**
 * Health check endpoint
 */
app.get('/api/health', (req: Request, res: Response) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

/**
 * Status endpoint (includes Ollama connectivity)
 */
app.get('/api/status', async (req: Request, res: Response) => {
  let ollamaStatus = 'disabled';
  let semanticAvailable = false;
  
  if (OLLAMA_ENABLED || USE_CD12_SEMANTIC) {
    try {
      const ollamaUrl = process.env.OLLAMA_URL || 'http://localhost:11434';
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      
      const response = await fetch(`${ollamaUrl}/api/tags`, {
        signal: controller.signal
      });
      
      clearTimeout(timeout);
      ollamaStatus = response.ok ? 'connected' : 'error';
      
      // Check semantic availability if CD12 is enabled
      if (USE_CD12_SEMANTIC && cd12Orchestrator) {
        semanticAvailable = await cd12Orchestrator.isSemanticAvailable();
      }
    } catch (e) {
      ollamaStatus = 'unreachable';
    }
  }
  
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    orchestrator: USE_CD12_SEMANTIC ? 'cd12-semantic' : 'standard',
    ollama: {
      enabled: OLLAMA_ENABLED || USE_CD12_SEMANTIC,
      status: ollamaStatus
    },
    semantic: USE_CD12_SEMANTIC ? {
      enabled: true,
      available: semanticAvailable
    } : undefined
  });
});

/**
 * Main processing endpoint
 */
app.post('/api/process', async (req: Request, res: Response) => {
  try {
    const { question } = req.body;
    
    // Validate input
    if (!question || typeof question !== 'string') {
      return res.status(400).json({
        success: false,
        answer: 'Please provide a question.',
        explanation: ['Missing or invalid "question" field in request body.'],
        citations: []
      } as EngineResponse);
    }
    
    const trimmedQuestion = question.trim();
    
    if (trimmedQuestion.length === 0) {
      return res.status(400).json({
        success: false,
        answer: 'Please provide a question.',
        explanation: ['Question cannot be empty.'],
        citations: []
      } as EngineResponse);
    }
    
    if (trimmedQuestion.length > 2000) {
      return res.status(400).json({
        success: false,
        answer: 'Question too long.',
        explanation: ['Please keep questions under 2000 characters.'],
        citations: []
      } as EngineResponse);
    }
    
    console.log(`Processing: "${trimmedQuestion.substring(0, 100)}${trimmedQuestion.length > 100 ? '...' : ''}"`);
    
    // Use CD12 semantic orchestrator if enabled
    if (USE_CD12_SEMANTIC && cd12Orchestrator) {
      console.log('Using CD12 semantic orchestrator');
      const userId = req.body.userId; // Optional user ID for personalization
      const result = await cd12Orchestrator.processQuestion(trimmedQuestion, userId);
      return res.json(result);
    }
    
    // Try direct combat parse first (fast path)
    const directScenario = tryDirectCombatParse(trimmedQuestion);
    
    if (directScenario) {
      console.log('Using direct regex parse (fast path)');
      const result = orchestrator.processDirectCombat(directScenario);
      return res.json(result);
    }
    
    // Use full orchestrator pipeline
    console.log('Using orchestrator pipeline');
    const result = await orchestrator.processQuestion(trimmedQuestion);
    
    return res.json(result);
    
  } catch (error) {
    console.error('Error processing question:', error);
    
    return res.status(500).json({
      success: false,
      answer: 'An internal error occurred.',
      explanation: [error instanceof Error ? error.message : 'Unknown error'],
      citations: [],
      debug: {
        error: error instanceof Error ? error.message : String(error)
      }
    } as EngineResponse);
  }
});

// ============================================================================
// TRAINING ENDPOINTS (CD13)
// ============================================================================

/**
 * GET /api/training/stats - Get training data statistics
 */
app.get('/api/training/stats', (req: Request, res: Response) => {
  if (!cd12Orchestrator) {
    res.status(503).json({ error: 'CD12 orchestrator not enabled' });
    return;
  }
  
  const logStats = cd12Orchestrator.getTrainingLogger().getStats();
  const bufferStats = cd12Orchestrator.getTrainingBuffer().getStats();
  
  res.json({
    logs: logStats,
    buffer: bufferStats,
    totalTrainingExamples: bufferStats.correct + bufferStats.misrouted,
    lastUpdated: bufferStats.lastUpdated
  });
});

/**
 * GET /api/training/logs - Get recent routing logs
 */
app.get('/api/training/logs', (req: Request, res: Response) => {
  if (!cd12Orchestrator) {
    res.status(503).json({ error: 'CD12 orchestrator not enabled' });
    return;
  }
  
  const limit = parseInt(req.query.limit as string) || 100;
  const entries = cd12Orchestrator.getTrainingLogger().readEntries({ limit });
  
  res.json({
    entries,
    count: entries.length
  });
});

/**
 * POST /api/training/categorize - Categorize recent logs into training buffer
 */
app.post('/api/training/categorize', (req: Request, res: Response) => {
  if (!cd12Orchestrator) {
    res.status(503).json({ error: 'CD12 orchestrator not enabled' });
    return;
  }
  
  const daysBack = parseInt(req.body.days || '7');
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - daysBack);
  
  const results = cd12Orchestrator.categorizeTrainingLogs({ startDate });
  
  res.json({
    success: true,
    categorized: results,
    message: `Categorized ${results.correct + results.misrouted + results.ambiguous} examples`
  });
});

/**
 * GET /api/training/examples/:type - Get training examples by type
 */
app.get('/api/training/examples/:type', (req: Request, res: Response) => {
  if (!cd12Orchestrator) {
    res.status(503).json({ error: 'CD12 orchestrator not enabled' });
    return;
  }
  
  const type = req.params.type;
  const limit = parseInt(req.query.limit as string) || 100;
  let examples: any[] = [];
  
  switch (type) {
    case 'correct':
      examples = cd12Orchestrator.getTrainingBuffer().readCorrectExamples(limit);
      break;
    case 'misrouted':
      examples = cd12Orchestrator.getTrainingBuffer().readMisroutedExamples(limit);
      break;
    case 'ambiguous':
      examples = cd12Orchestrator.getTrainingBuffer().readAmbiguousExamples(limit);
      break;
    case 'contrastive':
      examples = cd12Orchestrator.getTrainingBuffer().readContrastivePairs(limit);
      break;
    default:
      res.status(400).json({ error: `Unknown type: ${type}` });
      return;
  }
  
  res.json({
    type,
    examples,
    count: examples.length
  });
});

/**
 * POST /api/training/promote - Promote ambiguous example
 */
app.post('/api/training/promote', (req: Request, res: Response) => {
  if (!cd12Orchestrator) {
    res.status(503).json({ error: 'CD12 orchestrator not enabled' });
    return;
  }
  
  const { sourceId, correctIntent } = req.body;
  
  if (!sourceId || !correctIntent) {
    res.status(400).json({ error: 'sourceId and correctIntent required' });
    return;
  }
  
  cd12Orchestrator.getTrainingBuffer().promoteAmbiguous(sourceId, correctIntent);
  
  res.json({
    success: true,
    message: 'Ambiguous example promoted'
  });
});

// ============================================================================
// AUDIT ENDPOINTS (CD14)
// ============================================================================

/**
 * GET /api/audit/accuracy - Get full accuracy comparison report
 */
app.get('/api/audit/accuracy', (req: Request, res: Response) => {
  if (!cd12Orchestrator) {
    res.status(503).json({ error: 'CD12 orchestrator not enabled' });
    return;
  }
  
  const days = parseInt(req.query.days as string) || 7;
  const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  
  const auditor = createRoutingAccuracyAuditor();
  const count = auditor.loadFromLogs(cd12Orchestrator.getTrainingLogger(), { startDate });
  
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
  if (!cd12Orchestrator) {
    res.status(503).json({ error: 'CD12 orchestrator not enabled' });
    return;
  }
  
  const days = parseInt(req.query.days as string) || 7;
  const limit = parseInt(req.query.limit as string) || 50;
  const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  
  const auditor = createRoutingAccuracyAuditor();
  auditor.loadFromLogs(cd12Orchestrator.getTrainingLogger(), { startDate });
  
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
  if (!cd12Orchestrator) {
    res.status(503).json({ error: 'CD12 orchestrator not enabled' });
    return;
  }
  
  const days = parseInt(req.query.days as string) || 30;
  const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  
  const auditor = createRoutingAccuracyAuditor();
  auditor.loadFromLogs(cd12Orchestrator.getTrainingLogger(), { startDate });
  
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
  if (!cd12Orchestrator) {
    res.status(503).json({ error: 'CD12 orchestrator not enabled' });
    return;
  }
  
  const intent = req.params.intent;
  const days = parseInt(req.query.days as string) || 7;
  const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  
  const auditor = createRoutingAccuracyAuditor();
  auditor.loadFromLogs(cd12Orchestrator.getTrainingLogger(), { startDate });
  
  const entries = auditor.getByIntent(intent as any);
  const metrics = auditor.calculateMetrics();
  
  res.json({
    success: true,
    intent,
    daysAnalyzed: days,
    entries: entries.length,
    metrics: metrics.byIntent[intent as any] || null,
    overallMetrics: metrics
  });
});

/**
 * POST /api/audit/export - Export full audit results
 */
app.post('/api/audit/export', (req: Request, res: Response) => {
  if (!cd12Orchestrator) {
    res.status(503).json({ error: 'CD12 orchestrator not enabled' });
    return;
  }
  
  const days = parseInt(req.body.days as string) || 7;
  const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  
  const auditor = createRoutingAccuracyAuditor();
  auditor.loadFromLogs(cd12Orchestrator.getTrainingLogger(), { startDate });
  
  try {
    const outFile = auditor.exportResults();
    
    res.json({
      success: true,
      file: outFile,
      entriesAnalyzed: auditor.getEntryCount(),
      message: 'Audit results exported'
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================================================
// TRAINING ENDPOINTS (CD13)
// ============================================================================

/**
 * POST /api/training/export - Export training data
 */
app.post('/api/training/export', (req: Request, res: Response) => {
  if (!cd12Orchestrator) {
    res.status(503).json({ error: 'CD12 orchestrator not enabled' });
    return;
  }
  
  const format = req.body.format || 'jsonl';
  
  if (!['jsonl', 'csv', 'pairs'].includes(format)) {
    res.status(400).json({ error: 'Format must be jsonl, csv, or pairs' });
    return;
  }
  
  try {
    const outFile = cd12Orchestrator.getTrainingBuffer().exportForTraining(format as any);
    const stats = cd12Orchestrator.getTrainingBuffer().getStats();
    
    res.json({
      success: true,
      file: outFile,
      stats,
      message: `Exported ${format} training data`
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================================================
// KEYWORD ENDPOINT
// ============================================================================

/**
 * Keyword lookup endpoint
 */
app.get('/api/keyword/:keyword', (req: Request, res: Response) => {
  const keyword = req.params.keyword.toLowerCase();
  
  // Use kernel for keyword lookup
  const result = orchestrator.processQuestion(`What is ${keyword}?`);
  
  // Since processQuestion is async, handle properly
  result.then(response => {
    res.json(response);
  }).catch(error => {
    res.status(500).json({
      success: false,
      answer: 'Error looking up keyword',
      explanation: [error instanceof Error ? error.message : String(error)],
      citations: []
    });
  });
});

// ============================================================================
// DIRECT REGEX PARSING (Fast Path)
// ============================================================================

/**
 * Try to parse common combat patterns with regex
 */
function tryDirectCombatParse(question: string): CombatScenario | null {
  const cleanQuestion = question.toLowerCase().trim();
  
  // Pattern 1: "X/Y blocks A/B"
  const blocksPattern = /(\d+)\/(\d+)(?:\s+(?:creature\s+)?(?:with\s+)?([\w\s,and]+?))?\s+blocks\s+(?:a\s+)?(\d+)\/(\d+)(?:\s+(?:creature\s+)?(?:with\s+)?(.+?))?(?:\.|$)/i;
  
  let match = cleanQuestion.match(blocksPattern);
  if (match) {
    return {
      attackers: [{
        power: parseInt(match[4]),
        toughness: parseInt(match[5]),
        keywords: parseKeywordsFromString(match[6] || ''),
        controller: 'active',
        damage: 0,
        tapped: true
      }],
      blockers: [{
        attackerIndex: 0,
        blockedBy: [{
          power: parseInt(match[1]),
          toughness: parseInt(match[2]),
          keywords: parseKeywordsFromString(match[3] || ''),
          controller: 'opponent',
          damage: 0,
          tapped: false
        }]
      }],
      question: 'what_happens',
      phase: 'damage'
    };
  }
  
  // Pattern 2: "A/B attacks and is blocked by X/Y"
  const attacksBlockedPattern = /(\d+)\/(\d+)(?:\s+(?:creature\s+)?(?:with\s+)?([\w\s,and]+?))?\s+attacks\s+(?:and\s+)?(?:is\s+)?blocked\s+by\s+(?:a\s+)?(\d+)\/(\d+)(?:\s+(?:creature\s+)?(?:with\s+)?(.+?))?(?:\.|$)/i;
  
  match = cleanQuestion.match(attacksBlockedPattern);
  if (match) {
    return {
      attackers: [{
        power: parseInt(match[1]),
        toughness: parseInt(match[2]),
        keywords: parseKeywordsFromString(match[3] || ''),
        controller: 'active',
        damage: 0,
        tapped: true
      }],
      blockers: [{
        attackerIndex: 0,
        blockedBy: [{
          power: parseInt(match[4]),
          toughness: parseInt(match[5]),
          keywords: parseKeywordsFromString(match[6] || ''),
          controller: 'opponent',
          damage: 0,
          tapped: false
        }]
      }],
      question: 'what_happens',
      phase: 'damage'
    };
  }
  
  return null;
}

// ============================================================================
// ROOT ROUTE
// ============================================================================

/**
 * GET / - API information and available endpoints
 */
app.get('/', (req: Request, res: Response) => {
  res.json({
    service: 'MTG Rules Judge Backend API',
    version: '1.0.0',
    status: 'running',
    message: 'This is an API server. Use the frontend at http://localhost:3000',
    endpoints: {
      'POST /api/process': 'Process a rules question',
      'GET /api/health': 'Health check',
      'GET /api/status': 'Status with Ollama info',
      'GET /api/keyword/:keyword': 'Lookup keyword rules',
      'GET /api/training/stats': 'Training data statistics',
      'GET /api/training/logs': 'Training logs',
      'GET /api/audit/accuracy': 'Accuracy audit data'
    },
    frontend: 'http://localhost:3000'
  });
});

// ============================================================================
// ERROR HANDLING
// ============================================================================

// 404 handler
app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    answer: 'Endpoint not found',
    explanation: [`${req.method} ${req.path} is not a valid endpoint`],
    citations: []
  });
});

// Global error handler
app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  console.error('Unhandled error:', err);
  
  res.status(500).json({
    success: false,
    answer: 'An internal error occurred',
    explanation: [err.message || 'Unknown error'],
    citations: []
  });
});

// ============================================================================
// SERVER STARTUP
// ============================================================================

// Configure orchestrator
orchestrator.setUseOllama(OLLAMA_ENABLED);

// Start server
app.listen(PORT, HOST, () => {
  console.log(`
╔════════════════════════════════════════════════════════╗
║          MTG Rules Judge Backend Server                ║
╠════════════════════════════════════════════════════════╣
║  URL:     http://${HOST}:${PORT}                           
║  Ollama:  ${OLLAMA_ENABLED ? 'Enabled' : 'Disabled'}                                   
║  CORS:    ${CORS_ORIGIN}                                 
╠════════════════════════════════════════════════════════╣
║  Endpoints:                                            ║
║    POST /api/process   - Process rules question        ║
║    GET  /api/health    - Health check                  ║
║    GET  /api/status    - Status with Ollama info       ║
║    GET  /api/keyword/X - Lookup keyword X              ║
║    GET  /api/training/* - Training data & logs (CD13)   ║
║    GET  /api/audit/* - LLM vs Symbolic accuracy (CD14) ║
╚════════════════════════════════════════════════════════╝
  `);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down...');
  process.exit(0);
});

export { app };
