#!/usr/bin/env tsx
/**
 * Ollama Health Check Script
 * 
 * Checks if Ollama is running and if the configured model exists.
 * Provides helpful error messages and suggestions for fixing issues.
 */

import * as https from 'https';
import * as http from 'http';

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
const EXPECTED_MODEL = process.env.OLLAMA_MODEL || 'llama3.2';

interface OllamaModel {
  name: string;
  model: string;
  modified_at: string;
  size: number;
  digest: string;
}

interface OllamaModelsResponse {
  models: OllamaModel[];
}

async function checkOllamaConnection(): Promise<boolean> {
  try {
    const url = new URL(`${OLLAMA_BASE_URL}/api/tags`);
    const response = await fetch(url.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(5000)
    });
    
    if (!response.ok) {
      console.error(`❌ Ollama API returned ${response.status}: ${response.statusText}`);
      return false;
    }
    
    return true;
  } catch (error: any) {
    if (error.name === 'AbortError' || error.code === 'ECONNREFUSED') {
      console.error(`❌ Cannot connect to Ollama at ${OLLAMA_BASE_URL}`);
      console.error(`   Error: ${error.message}`);
      return false;
    }
    throw error;
  }
}

async function getAvailableModels(): Promise<OllamaModel[]> {
  try {
    const url = new URL(`${OLLAMA_BASE_URL}/api/tags`);
    const response = await fetch(url.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(5000)
    });
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    
    const data: OllamaModelsResponse = await response.json();
    return data.models || [];
  } catch (error: any) {
    console.error(`❌ Failed to fetch models: ${error.message}`);
    return [];
  }
}

async function testModel(modelName: string): Promise<boolean> {
  try {
    const url = new URL(`${OLLAMA_BASE_URL}/api/generate`);
    const response = await fetch(url.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelName,
        prompt: 'test',
        stream: false
      }),
      signal: AbortSignal.timeout(10000)
    });
    
    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Unknown error' }));
      if (error.error?.includes('not found')) {
        return false;
      }
      throw new Error(`HTTP ${response.status}: ${JSON.stringify(error)}`);
    }
    
    return true;
  } catch (error: any) {
    if (error.message?.includes('not found')) {
      return false;
    }
    throw error;
  }
}

async function main() {
  console.log('🔍 Checking Ollama Configuration...\n');
  console.log(`Base URL: ${OLLAMA_BASE_URL}`);
  console.log(`Expected Model: ${EXPECTED_MODEL}\n`);
  
  // Step 1: Check if Ollama is running
  console.log('Step 1: Checking Ollama connection...');
  const isConnected = await checkOllamaConnection();
  
  if (!isConnected) {
    console.log('\n💡 Fix Suggestions:');
    console.log('   1. Make sure Ollama is running:');
    console.log('      $ ollama serve');
    console.log('   2. Or start it in the background:');
    console.log('      $ ollama serve &');
    console.log('   3. Verify it\'s accessible:');
    console.log(`      $ curl ${OLLAMA_BASE_URL}/api/tags`);
    process.exit(1);
  }
  
  console.log('✅ Ollama is running and accessible\n');
  
  // Step 2: Get available models
  console.log('Step 2: Fetching available models...');
  const models = await getAvailableModels();
  
  if (models.length === 0) {
    console.log('⚠️  No models found. You may need to pull a model first.');
    console.log('\n💡 Fix Suggestions:');
    console.log('   1. Pull a model:');
    console.log('      $ ollama pull llama3.2');
    console.log('   2. Or use an existing model:');
    console.log('      $ ollama list');
    process.exit(1);
  }
  
  console.log(`✅ Found ${models.length} model(s):`);
  models.forEach(m => {
    console.log(`   - ${m.name} (${(m.size / 1024 / 1024 / 1024).toFixed(2)} GB)`);
  });
  console.log();
  
  // Step 3: Check if expected model exists
  console.log(`Step 3: Checking if model '${EXPECTED_MODEL}' exists...`);
  const modelExists = models.some(m => m.name === EXPECTED_MODEL || m.model === EXPECTED_MODEL);
  
  if (!modelExists) {
    console.log(`❌ Model '${EXPECTED_MODEL}' not found`);
    console.log('\n💡 Fix Suggestions:');
    console.log(`   1. Install the model:`);
    console.log(`      $ ollama pull ${EXPECTED_MODEL}`);
    console.log(`   2. Or update your config to use an available model:`);
    console.log(`      Available models: ${models.map(m => m.name).join(', ')}`);
    console.log(`   3. Set environment variable:`);
    console.log(`      $ export OLLAMA_MODEL=${models[0].name}`);
    console.log(`   4. Or update config.ts:`);
    console.log(`      ollama: { model: '${models[0].name}' }`);
    process.exit(1);
  }
  
  console.log(`✅ Model '${EXPECTED_MODEL}' exists\n`);
  
  // Step 4: Test the model
  console.log(`Step 4: Testing model '${EXPECTED_MODEL}'...`);
  const modelWorks = await testModel(EXPECTED_MODEL);
  
  if (!modelWorks) {
    console.log(`❌ Model '${EXPECTED_MODEL}' exists but failed to respond`);
    console.log('\n💡 Fix Suggestions:');
    console.log('   1. Try pulling the model again:');
    console.log(`      $ ollama pull ${EXPECTED_MODEL}`);
    console.log('   2. Check Ollama logs for errors');
    console.log('   3. Restart Ollama:');
    console.log('      $ pkill ollama && ollama serve');
    process.exit(1);
  }
  
  console.log(`✅ Model '${EXPECTED_MODEL}' is working correctly\n`);
  
  console.log('🎉 All checks passed! Ollama is configured correctly.\n');
  console.log('Configuration Summary:');
  console.log(`   Base URL: ${OLLAMA_BASE_URL}`);
  console.log(`   Model: ${EXPECTED_MODEL}`);
  console.log(`   Available Models: ${models.length}`);
}

main().catch(error => {
  console.error('\n❌ Unexpected error:', error);
  process.exit(1);
});


