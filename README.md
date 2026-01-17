# MTG Judge Tool Engine

AI-powered Magic: The Gathering rules judge and card interaction tool.

## Directory Structure

```
engine/
├── src/                    # Main application source code
│   ├── backend/           # Node.js backend with AI intent routing
│   ├── frontend/          # Next.js frontend interface
│   ├── data/              # Application data files
│   ├── README.md          # Application setup and usage
│   └── SETUP.md           # Detailed setup instructions
│
├── archive/               # Historical development versions
│   ├── cd1-timing-fixes/  # Performance timing improvements
│   ├── cd2-speed-fixes/   # Speed optimization experiments
│   ├── cd3-parallel/      # Parallel processing implementations
│   └── dev-version/       # Original development version
│
├── docs/                  # Project documentation and reports
│   ├── Architecture and design docs
│   ├── Performance analysis reports
│   ├── Testing guides
│   └── Implementation notes
│
└── data/                  # Reference data and test files
    ├── scryfall/          # MTG card database
    ├── test_questions.json
    ├── test_results.json
    └── mtg-rules-expert-questions.pdf
```

## Getting Started

See `src/README.md` for application setup and usage instructions.

## Documentation

All project documentation is located in the `docs/` directory, including:
- Architecture overviews
- Performance analysis
- Testing guides
- Implementation reports

## Development

The main application code is in `src/`. Archived experimental versions are preserved in `archive/` for reference.
