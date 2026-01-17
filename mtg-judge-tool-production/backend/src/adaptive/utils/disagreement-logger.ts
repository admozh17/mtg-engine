/**
 * CD20+ Disagreement Logger
 * 
 * Logs classifier disagreements for analysis and improvement.
 */

import { writeFileSync, appendFileSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';

export interface DisagreementLog {
  timestamp: string;
  query: string;
  fast?: {
    intents: string[];
    confidence: number;
  };
  llm?: {
    intents: string[];
    confidence: number;
  };
  feature?: {
    intents: string[];
    confidence: number;
  };
  decision: string;
  confidenceDelta?: number;
  reason: string;
}

export class DisagreementLogger {
  private logFile: string;
  private enabled: boolean;
  
  constructor(logFile?: string) {
    this.enabled = process.env.LOG_DISAGREEMENTS === 'true';
    this.logFile = logFile || join(process.cwd(), 'logs', 'ab-comparison.json');
    
    if (this.enabled) {
      // Ensure log directory exists
      const logDir = join(process.cwd(), 'logs');
      if (!existsSync(logDir)) {
        mkdirSync(logDir, { recursive: true });
      }
      
      // Initialize log file with array if it doesn't exist
      if (!existsSync(this.logFile)) {
        writeFileSync(this.logFile, '[]\n', 'utf-8');
      }
    }
  }
  
  /**
   * Log a disagreement
   */
  log(disagreement: Omit<DisagreementLog, 'timestamp'>): void {
    if (!this.enabled) return;
    
    const logEntry: DisagreementLog = {
      ...disagreement,
      timestamp: new Date().toISOString()
    };
    
    try {
      // Read existing logs
      const fs = require('fs');
      const existingLogs: DisagreementLog[] = existsSync(this.logFile)
        ? JSON.parse(fs.readFileSync(this.logFile, 'utf-8'))
        : [];
      
      // Append new entry
      existingLogs.push(logEntry);
      
      // Write back
      writeFileSync(this.logFile, JSON.stringify(existingLogs, null, 2) + '\n', 'utf-8');
      
      // Also log to console if debug enabled
      if (process.env.DEBUG_DISAGREEMENTS === 'true') {
        console.log('[Disagreement]', JSON.stringify(logEntry, null, 2));
      }
    } catch (error) {
      console.warn('Failed to log disagreement:', error);
    }
  }
  
  /**
   * Get all disagreements
   */
  getDisagreements(): DisagreementLog[] {
    if (!existsSync(this.logFile)) {
      return [];
    }
    
    try {
      const fs = require('fs');
      return JSON.parse(fs.readFileSync(this.logFile, 'utf-8'));
    } catch (error) {
      console.warn('Failed to read disagreements:', error);
      return [];
    }
  }
  
  /**
   * Clear log file
   */
  clear(): void {
    if (existsSync(this.logFile)) {
      writeFileSync(this.logFile, '[]\n', 'utf-8');
    }
  }
}

export const disagreementLogger = new DisagreementLogger();


