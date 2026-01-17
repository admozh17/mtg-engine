import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Test file patterns
    include: [
      'src/**/*.test.ts',
      'src/__tests__/**/*.ts'
    ],
    
    // Exclude patterns
    exclude: [
      'node_modules',
      'dist'
    ],
    
    // Coverage configuration
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json'],
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/__tests__/**/*',
        'src/index.ts'
      ],
      thresholds: {
        lines: 60,
        branches: 50,
        functions: 60,
        statements: 60
      }
    },
    
    // Globals
    globals: true,
    
    // Environment
    environment: 'node',
    
    // Timeout
    testTimeout: 30000,
    
    // Reporters
    reporters: ['verbose'],
    
    // Setup files
    setupFiles: [],
    
    // Parallel execution
    pool: 'threads',
    poolOptions: {
      threads: {
        singleThread: false
      }
    }
  }
});
