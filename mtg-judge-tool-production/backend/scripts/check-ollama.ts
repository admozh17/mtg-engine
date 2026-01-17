#!/usr/bin/env tsx

/**
 * Ollama Health Check Script
 * 
 * Checks if Ollama service is available and configured correctly.
 * This is a lightweight utility script for deployment verification.
 */

import { existsSync } from 'fs';
import { join } from 'path';

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';

async function checkOllama(): Promise<boolean> {
  try {
    const response = await fetch(`${OLLAMA_URL}/api/tags`);
    if (response.ok) {
      const data = await response.json();
      console.log('✅ Ollama is available');
      console.log(`   URL: ${OLLAMA_URL}`);
      console.log(`   Models: ${(data.models || []).length} installed`);
      return true;
    } else {
      console.log('❌ Ollama responded with error:', response.status);
      return false;
    }
  } catch (error) {
    console.log('❌ Ollama is not available');
    console.log(`   URL: ${OLLAMA_URL}`);
    console.log(`   Error: ${error instanceof Error ? error.message : String(error)}`);
    console.log('');
    console.log('⚠️  Note: The system will work without Ollama using verb-based classification.');
    return false;
  }
}

async function main() {
  console.log('🔍 Checking Ollama Availability...');
  console.log('');
  
  const available = await checkOllama();
  
  console.log('');
  if (available) {
    console.log('✅ Ollama check passed');
    process.exit(0);
  } else {
    console.log('⚠️  Ollama check failed (non-critical)');
    process.exit(0); // Exit 0 because Ollama is optional
  }
}

main().catch(error => {
  console.error('Error:', error);
  process.exit(1);
});

