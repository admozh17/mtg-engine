#!/usr/bin/env tsx

/**
 * Deployment Verification Script
 * 
 * Checks that all critical files and systems are present and functional.
 * Run this after installing the production package to verify integrity.
 */

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

interface VerificationResult {
  check: string;
  status: '✅ PASS' | '❌ FAIL';
  message: string;
  details?: string;
}

const results: VerificationResult[] = [];

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

function checkFile(path: string, description: string): boolean {
  const fullPath = join(process.cwd(), path);
  const exists = existsSync(fullPath);
  results.push({
    check: description,
    status: exists ? '✅ PASS' : '❌ FAIL',
    message: exists ? `Found: ${path}` : `Missing: ${path}`,
    details: exists ? fullPath : undefined
  });
  return exists;
}

function checkDirectory(path: string, description: string): boolean {
  const fullPath = join(process.cwd(), path);
  const exists = existsSync(fullPath) && require('fs').statSync(fullPath).isDirectory();
  results.push({
    check: description,
    status: exists ? '✅ PASS' : '❌ FAIL',
    message: exists ? `Directory exists: ${path}` : `Missing directory: ${path}`,
    details: exists ? fullPath : undefined
  });
  return exists;
}

function checkFileSize(path: string, minSizeBytes: number, description: string): boolean {
  const fullPath = join(process.cwd(), path);
  if (!existsSync(fullPath)) {
    results.push({
      check: description,
      status: '❌ FAIL',
      message: `File missing: ${path}`
    });
    return false;
  }
  
  const stats = require('fs').statSync(fullPath);
  const sizeMB = (stats.size / (1024 * 1024)).toFixed(2);
  const pass = stats.size >= minSizeBytes;
  
  results.push({
    check: description,
    status: pass ? '✅ PASS' : '❌ FAIL',
    message: pass ? `Size: ${sizeMB} MB` : `Size too small: ${sizeMB} MB (expected at least ${(minSizeBytes / (1024 * 1024)).toFixed(2)} MB)`,
    details: fullPath
  });
  return pass;
}

// ============================================================================
// VERIFICATION CHECKS
// ============================================================================

console.log('🔍 MTG Judge Tool - Deployment Verification');
console.log('=' .repeat(60));
console.log('');

// 1. Core Backend Files
console.log('📦 Checking Core Backend Files...');
checkFile('backend/src/server.ts', 'Main server file');
checkFile('backend/src/types.ts', 'Type definitions');
checkFile('backend/src/index.ts', 'Module exports');
checkFile('backend/package.json', 'Backend package.json');
checkFile('backend/tsconfig.json', 'TypeScript configuration');

// 2. Combat Engine
console.log('\n⚔️  Checking Combat Engine...');
checkFile('backend/src/core/combat-engine.ts', 'Combat engine implementation');
checkFile('backend/src/adaptive/modular/combat-engine-adapter.ts', 'Combat engine adapter');

// 3. Adaptive System
console.log('\n🧠 Checking Adaptive System...');
checkDirectory('backend/src/adaptive', 'Adaptive system directory');
checkFile('backend/src/adaptive/orchestrator/semantic-orchestrator.ts', 'Semantic orchestrator');
checkFile('backend/src/adaptive/modular/intent-composition-orchestrator.ts', 'Intent composition orchestrator');
checkFile('backend/src/adaptive/modular/reasoning-modules.ts', 'Reasoning modules');
checkFile('backend/src/adaptive/core/question-analyzer.ts', 'Question analyzer');

// 4. Semantic Classification
console.log('\n🎯 Checking Semantic Classification...');
checkFile('backend/src/adaptive/semantic/verb-based-detector.ts', 'Verb-based detector');
checkFile('backend/src/adaptive/semantic/multi-intent-classifier.ts', 'Multi-intent classifier');

// 5. Card Detection (CD21)
console.log('\n🃏 Checking Card Detection System...');
checkFile('backend/src/adaptive/core/question-analyzer.ts', 'Question analyzer with CD21');
checkFile('backend/src/constants/common-aliases.ts', 'Common aliases');
checkFile('backend/src/adaptive/semantic/expanded-card-dictionary.ts', 'Expanded card dictionary');

// Verify dictionary is populated
const dictPath = join(process.cwd(), 'backend/src/adaptive/semantic/expanded-card-dictionary.ts');
if (existsSync(dictPath)) {
  try {
    const dictContent = readFileSync(dictPath, 'utf-8');
    const dictMatches = dictContent.match(/EXPANDED_CARD_DICTIONARY.*?\{/s);
    const cardCount = (dictContent.match(/'[^']+':\s*\[/g) || []).length;
    
    results.push({
      check: 'Card dictionary populated',
      status: cardCount > 1000 ? '✅ PASS' : '❌ FAIL',
      message: `Found ${cardCount} card entries in dictionary`,
      details: cardCount > 1000 ? `Dictionary has ${cardCount} cards (exceeds minimum 1000)` : `Dictionary has only ${cardCount} cards (expected 1000+)`
    });
  } catch (error) {
    results.push({
      check: 'Card dictionary readable',
      status: '❌ FAIL',
      message: `Error reading dictionary: ${error}`
    });
  }
}

// 6. Database Files
console.log('\n💾 Checking Database Files...');
checkFile('data/normalized_cards.db', 'Normalized cards database');
checkFileSize('data/normalized_cards.db', 10 * 1024 * 1024, 'Normalized DB size (min 10 MB)');
checkFile('Scryfall/mtg_complete.db', 'Scryfall database');
checkFileSize('Scryfall/mtg_complete.db', 100 * 1024 * 1024, 'Scryfall DB size (min 100 MB)');

// 7. Frontend Files
console.log('\n🎨 Checking Frontend Files...');
checkDirectory('frontend', 'Frontend directory');
checkFile('frontend/app/page.tsx', 'Main page component');
checkFile('frontend/components/JudgeInterface.tsx', 'Judge interface component');
checkFile('frontend/package.json', 'Frontend package.json');
checkFile('frontend/next.config.js', 'Next.js configuration');

// 8. Configuration Files
console.log('\n⚙️  Checking Configuration...');
checkFile('.env.example', 'Environment template');
checkFile('.gitignore', 'Git ignore file');

// 9. Documentation
console.log('\n📚 Checking Documentation...');
checkFile('README.md', 'Main README');
checkFile('SETUP.md', 'Setup guide');

// ============================================================================
// RUNTIME VERIFICATION
// ============================================================================

console.log('\n🚀 Checking Runtime Components...');

// Check if combat engine can be loaded
try {
  const combatEnginePath = join(process.cwd(), 'backend/src/core/combat-engine.ts');
  if (existsSync(combatEnginePath)) {
    // Read file to check for basic structure
    const content = readFileSync(combatEnginePath, 'utf-8');
    const hasCombatEngine = content.includes('class CombatEngine');
    const hasResolveMethod = content.includes('resolve(');
    
    results.push({
      check: 'Combat engine structure',
      status: hasCombatEngine && hasResolveMethod ? '✅ PASS' : '❌ FAIL',
      message: hasCombatEngine && hasResolveMethod 
        ? 'CombatEngine class and resolve() method found'
        : 'Missing CombatEngine class or resolve() method',
      details: hasCombatEngine && hasResolveMethod ? 'Structure looks valid' : 'File may be incomplete'
    });
  }
} catch (error) {
  results.push({
    check: 'Combat engine loadable',
    status: '❌ FAIL',
    message: `Error checking combat engine: ${error}`
  });
}

// Check if card dictionary can be imported (syntax check)
try {
  const dictPath = join(process.cwd(), 'backend/src/adaptive/semantic/expanded-card-dictionary.ts');
  if (existsSync(dictPath)) {
    const content = readFileSync(dictPath, 'utf-8');
    // Basic syntax checks
    const hasExport = content.includes('export const EXPANDED_CARD_DICTIONARY');
    const hasBraceOpen = (content.match(/\{/g) || []).length > 0;
    const hasBraceClose = (content.match(/\}/g) || []).length > 0;
    const bracesBalanced = (content.match(/\{/g) || []).length === (content.match(/\}/g) || []).length;
    
    results.push({
      check: 'Card dictionary syntax',
      status: hasExport && bracesBalanced ? '✅ PASS' : '❌ FAIL',
      message: hasExport && bracesBalanced 
        ? 'Dictionary syntax appears valid'
        : 'Dictionary may have syntax errors',
      details: hasExport && bracesBalanced ? 'Export statement and braces balanced' : 'Check for syntax errors'
    });
  }
} catch (error) {
  results.push({
    check: 'Card dictionary readable',
    status: '❌ FAIL',
    message: `Error reading dictionary: ${error}`
  });
}

// Check if question analyzer has CD21 features
try {
  const analyzerPath = join(process.cwd(), 'backend/src/adaptive/core/question-analyzer.ts');
  if (existsSync(analyzerPath)) {
    const content = readFileSync(analyzerPath, 'utf-8');
    const hasCD21 = content.includes('EXPANDED_CARD_DICTIONARY') && 
                    content.includes('COMMON_ALIASES') &&
                    content.includes('getNormalizedDictionaryCache');
    
    results.push({
      check: 'CD21 card detection features',
      status: hasCD21 ? '✅ PASS' : '❌ FAIL',
      message: hasCD21 
        ? 'CD21 smart card detection features present'
        : 'Missing CD21 features (dictionary, aliases, or cache)',
      details: hasCD21 ? 'All CD21 enhancements found' : 'Question analyzer may be missing CD21 updates'
    });
  }
} catch (error) {
  results.push({
    check: 'Question analyzer readable',
    status: '❌ FAIL',
    message: `Error reading analyzer: ${error}`
  });
}

// ============================================================================
// RESULTS SUMMARY
// ============================================================================

console.log('\n' + '='.repeat(60));
console.log('📊 VERIFICATION RESULTS');
console.log('='.repeat(60));
console.log('');

const passed = results.filter(r => r.status === '✅ PASS').length;
const failed = results.filter(r => r.status === '❌ FAIL').length;
const total = results.length;

results.forEach(result => {
  console.log(`${result.status} ${result.check}`);
  console.log(`   ${result.message}`);
  if (result.details) {
    console.log(`   ${result.details}`);
  }
  console.log('');
});

console.log('='.repeat(60));
console.log(`Total Checks: ${total}`);
console.log(`✅ Passed: ${passed}`);
console.log(`❌ Failed: ${failed}`);
console.log('='.repeat(60));
console.log('');

if (failed === 0) {
  console.log('✅ ALL CHECKS PASSED - System is ready for deployment!');
  process.exit(0);
} else {
  console.log(`⚠️  ${failed} CHECK(S) FAILED - Please review the issues above.`);
  console.log('');
  console.log('Failed checks:');
  results.filter(r => r.status === '❌ FAIL').forEach(result => {
    console.log(`  - ${result.check}: ${result.message}`);
  });
  process.exit(1);
}

