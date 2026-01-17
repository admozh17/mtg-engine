# MTG Judge Tool - Development Companion Package

**Purpose**: Development tools, tests, and benchmarks excluded from the production package.

This folder contains:
- Test suites (CD20, CD21, CD22 test files)
- Benchmark scripts
- Dictionary expansion scripts
- Development configuration files

**Note**: This folder is separate from the production package and does not interfere with runtime execution.

---

## Directory Structure

```
mtg-judge-tool-dev/
├── scripts/                    # Development scripts
│   ├── benchmark-classifiers.ts
│   ├── benchmark-card-detection.ts
│   ├── expand-card-dictionary-from-db.ts
│   ├── expand-card-dictionary.ts
│   ├── validate-cd12.ts
│   ├── analyze-failing-tests.ts
│   └── ...
├── __tests__/                  # Test suites
│   ├── cd20/                   # CD20 test suite
│   │   ├── card-detection.test.ts
│   │   ├── compound-query-regression.test.ts
│   │   ├── stress-and-volume.test.ts
│   │   ├── ab-testing.test.ts
│   │   ├── dictionary-integrity.test.ts
│   │   ├── failure-mode.test.ts
│   │   ├── semantic-drift.test.ts
│   │   └── verb-based-classifier.test.ts
│   ├── cd19/                   # CD19 test suite
│   ├── cd12/                   # CD12 test suite
│   └── adaptive/               # Adaptive system tests
├── package.json                # Dev dependencies and scripts
└── README.md                   # This file
```

---

## Usage

### Prerequisites

This dev package requires the production package to be accessible. Tests reference source files from `../mtg-judge-tool-production/backend/src/`.

### Running Tests

From this directory:

```bash
# Install dependencies
npm install

# Run all tests
npm test

# Run CD20 test suite
npm run test:cd20

# Run specific test suite
npm run test:cd20:compound
npm run test:cd20:stress
npm run test:cd20:cards
```

### Running Benchmarks

```bash
# Benchmark classifiers (fast vs LLM)
npm run benchmark

# Benchmark card detection performance
npm run benchmark:cards
```

### Expanding Dictionary

```bash
# Regenerate expanded card dictionary from databases
npm run expand-dictionary
```

**Note**: Requires access to:
- `../mtg-judge-tool-production/data/normalized_cards.db`
- `../mtg-judge-tool-production/Scryfall/mtg_complete.db`

---

## Integration with Production Package

The production package (`mtg-judge-tool-production`) contains runtime code only. To use these dev tools:

1. **Standalone**: Tests can reference production source files relatively
2. **Development**: Use `mtg-judge-tool-complete` for full development environment
3. **CI/CD**: Copy these files temporarily for automated testing

---

## Test Suites

### CD20 Test Suite
- `card-detection.test.ts` - CD21 smart card detection
- `compound-query-regression.test.ts` - Compound query handling
- `stress-and-volume.test.ts` - Performance and volume tests
- `ab-testing.test.ts` - A/B testing framework
- `dictionary-integrity.test.ts` - Dictionary validation
- `failure-mode.test.ts` - Failure mode simulation
- `semantic-drift.test.ts` - Semantic drift detection
- `verb-based-classifier.test.ts` - Verb classifier tests

### CD19 Test Suite
- `chain-of-thought.test.ts` - CoT logging validation
- `multi-intent-classification.test.ts` - Multi-intent tests

### CD12 Test Suite
- Multiple integration and unit tests

### Adaptive System Tests
- Handler tests
- Integration tests
- Router tests

---

## Scripts

### Benchmark Scripts
- `benchmark-classifiers.ts` - Compares fast vs LLM classifiers
- `benchmark-card-detection.ts` - Card detection performance

### Utility Scripts
- `expand-card-dictionary-from-db.ts` - Regenerates card dictionary
- `validate-cd12.ts` - Validates CD12 system integrity
- `analyze-failing-tests.ts` - Test failure analysis

---

**Last Updated**: December 9, 2024
