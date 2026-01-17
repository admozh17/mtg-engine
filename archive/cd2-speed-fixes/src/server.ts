/**
 * MTG Adaptive Router - Server Entry Point
 * 
 * Express server that wires together:
 * - Modular Orchestrator
 * - All handlers
 * - Feedback endpoints
 * - User profile management
 * - Runtime configuration
 */

import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import {
  createModularOrchestrator,
  createAllHandlers,
  ModularOrchestrator,
  UserProfileManager,
  IntentKind,
  EngineResponse
} from './index';
import { loadConfig, AppConfig } from './config';

// ============================================================================
// SERVER SETUP
// ============================================================================

const app = express();
app.use(cors());
app.use(express.json());

// Load configuration
const config: AppConfig = loadConfig();

// Create orchestrator with config
const orchestrator: ModularOrchestrator = createModularOrchestrator({
  clarificationThreshold: config.clarificationThreshold,
  maxAlternatives: config.maxAlternatives,
  enableLLMFallback: config.enableLLMFallback,
  enablePersonalization: config.enablePersonalization,
  ollama: config.ollama,
  debugMode: config.debugMode
});

// Register all handlers
orchestrator.registerHandlers(createAllHandlers());

// Get profile manager for direct access
const profileManager: UserProfileManager = orchestrator.getProfileManager();

console.log('🎴 MTG Adaptive Router initialized');
console.log(`   - Clarification threshold: ${config.clarificationThreshold}`);
console.log(`   - LLM fallback: ${config.enableLLMFallback ? 'enabled' : 'disabled'}`);
console.log(`   - Personalization: ${config.enablePersonalization ? 'enabled' : 'disabled'}`);
console.log(`   - Ollama model: ${config.ollama.model}`);

// ============================================================================
// MAIN PROCESSING ENDPOINT
// ============================================================================

/**
 * POST /api/process
 * 
 * Main question processing endpoint
 * 
 * Body: { question: string, userId?: string }
 * Response: EngineResponse
 */
app.post('/api/process', async (req: Request, res: Response) => {
  const startTime = Date.now();
  
  try {
    const { question, userId } = req.body;
    
    if (!question || typeof question !== 'string') {
      return res.status(400).json({
        success: false,
        answer: 'Missing or invalid question',
        explanation: ['Please provide a question string in the request body.'],
        citations: [],
        debug: { error: 'INVALID_REQUEST' }
      });
    }
    
    console.log(`\n📥 Processing: "${question.substring(0, 50)}${question.length > 50 ? '...' : ''}"`);
    if (userId) console.log(`   User: ${userId}`);
    
    // Process through orchestrator
    const response: EngineResponse = await orchestrator.processQuestion(question, userId);
    
    const processingTime = Date.now() - startTime;
    console.log(`✅ Completed in ${processingTime}ms → ${response.debug?.routedIntent?.primary?.kind}`);
    
    res.json(response);
    
  } catch (error) {
    console.error('❌ Processing error:', error);
    
    res.status(500).json({
      success: false,
      answer: 'Internal server error',
      explanation: ['An error occurred while processing your question.'],
      citations: [],
      debug: {
        error: error instanceof Error ? error.message : 'Unknown error',
        processingTimeMs: Date.now() - startTime
      }
    });
  }
});

// ============================================================================
// FEEDBACK ENDPOINT
// ============================================================================

/**
 * POST /api/feedback
 * 
 * Record user feedback on a response
 * 
 * Body: {
 *   userId: string,
 *   question: string,
 *   wasCorrect: boolean,
 *   routedIntent: IntentKind,
 *   correctIntent?: IntentKind,
 *   feedback?: string
 * }
 */
app.post('/api/feedback', async (req: Request, res: Response) => {
  try {
    const { userId, question, wasCorrect, routedIntent, correctIntent, feedback } = req.body;
    
    if (!userId || !question || wasCorrect === undefined || !routedIntent) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: userId, question, wasCorrect, routedIntent'
      });
    }
    
    // Record feedback through orchestrator
    orchestrator.recordFeedback(
      userId,
      question,
      wasCorrect,
      routedIntent as IntentKind,
      correctIntent as IntentKind | undefined,
      feedback
    );
    
    console.log(`📝 Feedback recorded for ${userId}: ${wasCorrect ? '✓' : '✗'} ${routedIntent}`);
    
    res.json({
      success: true,
      message: 'Feedback recorded',
      profileUpdated: true
    });
    
  } catch (error) {
    console.error('❌ Feedback error:', error);
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// ============================================================================
// USER PROFILE ENDPOINTS
// ============================================================================

/**
 * GET /api/profile/:userId
 * 
 * Get user profile
 */
app.get('/api/profile/:userId', (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const profile = profileManager.getProfile(userId);
    
    if (!profile) {
      return res.status(404).json({
        success: false,
        error: 'Profile not found'
      });
    }
    
    res.json({
      success: true,
      profile
    });
    
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * GET /api/profile/:userId/stats
 * 
 * Get user statistics
 */
app.get('/api/profile/:userId/stats', (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const stats = profileManager.getStats(userId);
    
    res.json({
      success: true,
      stats
    });
    
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * POST /api/profile/:userId/alias
 * 
 * Add a card alias
 * 
 * Body: { alias: string, cardName: string }
 */
app.post('/api/profile/:userId/alias', (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { alias, cardName } = req.body;
    
    if (!alias || !cardName) {
      return res.status(400).json({
        success: false,
        error: 'Missing alias or cardName'
      });
    }
    
    profileManager.addAlias(userId, alias, cardName);
    
    res.json({
      success: true,
      message: `Alias added: "${alias}" → "${cardName}"`
    });
    
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * DELETE /api/profile/:userId/alias/:alias
 * 
 * Remove a card alias
 */
app.delete('/api/profile/:userId/alias/:alias', (req: Request, res: Response) => {
  try {
    const { userId, alias } = req.params;
    const removed = profileManager.removeAlias(userId, alias);
    
    res.json({
      success: true,
      removed
    });
    
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * PUT /api/profile/:userId/skill-level
 * 
 * Set user skill level
 * 
 * Body: { level: 'beginner' | 'intermediate' | 'advanced' | 'judge' }
 */
app.put('/api/profile/:userId/skill-level', (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { level } = req.body;
    
    if (!['beginner', 'intermediate', 'advanced', 'judge'].includes(level)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid skill level'
      });
    }
    
    profileManager.setSkillLevel(userId, level);
    
    res.json({
      success: true,
      message: `Skill level set to ${level}`
    });
    
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// ============================================================================
// ROUTING DEBUG ENDPOINT
// ============================================================================

/**
 * POST /api/debug/route
 * 
 * Debug endpoint to see routing without executing handler
 * 
 * Body: { question: string, userId?: string }
 */
app.post('/api/debug/route', (req: Request, res: Response) => {
  try {
    const { question, userId } = req.body;
    
    if (!question) {
      return res.status(400).json({
        success: false,
        error: 'Missing question'
      });
    }
    
    const userProfile = userId 
      ? profileManager.getOrCreateProfile(userId)
      : undefined;
    
    const router = orchestrator.getRouter();
    const routedIntent = router.route(question, userProfile);
    
    res.json({
      success: true,
      routedIntent
    });
    
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// ============================================================================
// CONFIG ENDPOINT
// ============================================================================

/**
 * GET /api/config
 * 
 * Get current runtime configuration
 */
app.get('/api/config', (req: Request, res: Response) => {
  res.json({
    success: true,
    config: orchestrator.getConfig()
  });
});

/**
 * PUT /api/config
 * 
 * Update runtime configuration
 * 
 * Body: Partial<RouterConfig>
 */
app.put('/api/config', (req: Request, res: Response) => {
  try {
    const updates = req.body;
    orchestrator.updateConfig(updates);
    
    res.json({
      success: true,
      message: 'Configuration updated',
      config: orchestrator.getConfig()
    });
    
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// ============================================================================
// HEALTH CHECK
// ============================================================================

app.get('/api/health', async (req: Request, res: Response) => {
  const ollamaClient = orchestrator.getOllamaClient();
  const ollamaAvailable = await ollamaClient.isAvailable();
  
  res.json({
    status: 'ok',
    version: '1.0.0',
    ollama: ollamaAvailable ? 'available' : 'unavailable',
    config: {
      clarificationThreshold: config.clarificationThreshold,
      llmFallback: config.enableLLMFallback,
      personalization: config.enablePersonalization
    }
  });
});

// ============================================================================
// ERROR HANDLING
// ============================================================================

app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    success: false,
    error: 'Internal server error'
  });
});

// ============================================================================
// START SERVER
// ============================================================================

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
  console.log(`\n🚀 MTG Adaptive Router running on port ${PORT}`);
  console.log(`   Health: http://localhost:${PORT}/api/health`);
  console.log(`   Process: POST http://localhost:${PORT}/api/process`);
  console.log(`   Feedback: POST http://localhost:${PORT}/api/feedback`);
});

export default app;
