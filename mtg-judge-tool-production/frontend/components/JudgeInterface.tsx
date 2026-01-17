'use client'

import { useState, useRef, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Send, Sparkles, BookOpen, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react'
import { CitationCard } from './CitationCard'
import { DebugPanel } from './DebugPanel'
import { EngineResponse, EXAMPLE_QUESTIONS } from '@/types'

// API endpoint - configure based on your backend
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000'

export function JudgeInterface() {
  const [question, setQuestion] = useState('')
  const [response, setResponse] = useState<EngineResponse | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showExamples, setShowExamples] = useState(false)
  const [showDebug, setShowDebug] = useState(false)
  
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const responseRef = useRef<HTMLDivElement>(null)
  
  // Auto-resize textarea
  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.style.height = 'auto'
      inputRef.current.style.height = `${Math.min(inputRef.current.scrollHeight, 200)}px`
    }
  }, [question])
  
  // Scroll to response when it arrives
  useEffect(() => {
    if (response && responseRef.current) {
      responseRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [response])
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (!question.trim() || isLoading) return
    
    setIsLoading(true)
    setError(null)
    setResponse(null)
    
    try {
      // Use relative URL so Next.js proxy handles it
      const res = await fetch('/api/process', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ question: question.trim() }),
      })
      
      if (!res.ok) {
        throw new Error(`Server error: ${res.status}`)
      }
      
      const data: EngineResponse = await res.json()
      setResponse(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setIsLoading(false)
    }
  }
  
  const handleExampleClick = (example: string) => {
    setQuestion(example)
    setShowExamples(false)
    inputRef.current?.focus()
  }
  
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }
  
  return (
    <div className="max-w-4xl mx-auto px-4 pb-12">
      {/* Question Input Section */}
      <section className="card-grimoire p-6 md:p-8 mb-8">
        <form onSubmit={handleSubmit}>
          <div className="flex items-start gap-4">
            <div className="hidden md:flex w-10 h-10 rounded-full bg-grimoire-700 items-center justify-center flex-shrink-0 mt-1">
              <BookOpen className="w-5 h-5 text-mana-gold" />
            </div>
            
            <div className="flex-1">
              <label htmlFor="question" className="sr-only">
                Ask a rules question
              </label>
              <textarea
                ref={inputRef}
                id="question"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask a rules question... (e.g., 'What happens when Humility and Opalescence are both on the battlefield?')"
                className="input-arcane w-full px-4 py-3 min-h-[56px] resize-none"
                rows={1}
                disabled={isLoading}
              />
              
              {/* Example questions toggle */}
              <button
                type="button"
                onClick={() => setShowExamples(!showExamples)}
                className="mt-3 flex items-center gap-2 text-mana-dim hover:text-mana-gold transition-colors text-sm"
              >
                <Sparkles className="w-4 h-4" />
                <span>Example questions</span>
                {showExamples ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
              
              {/* Example questions list */}
              <AnimatePresence>
                {showExamples && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <div className="mt-3 grid gap-2">
                      {EXAMPLE_QUESTIONS.map((example, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleExampleClick(example)}
                          className="text-left px-3 py-2 rounded-md bg-grimoire-800 hover:bg-grimoire-700 
                                     text-parchment-mid hover:text-parchment-light text-sm transition-colors
                                     border border-transparent hover:border-mana-dim/30"
                        >
                          {example}
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            
            {/* Submit button */}
            <button
              type="submit"
              disabled={!question.trim() || isLoading}
              className="btn-arcane flex items-center gap-2 flex-shrink-0"
            >
              {isLoading ? (
                <>
                  <div className="loading-rune w-5 h-5" />
                  <span className="hidden md:inline">Consulting...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span className="hidden md:inline">Ask</span>
                </>
              )}
            </button>
          </div>
        </form>
      </section>
      
      {/* Loading State */}
      <AnimatePresence>
        {isLoading && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="card-grimoire p-8 mb-8 text-center"
          >
            <div className="flex flex-col items-center gap-4">
              <div className="loading-rune" />
              <p className="text-mana-gold font-display tracking-wide">
                Consulting the Comprehensive Rules...
              </p>
              <p className="text-parchment-mid text-sm italic">
                Applying layers, checking SBAs, resolving triggers
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      
      {/* Error State */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="card-grimoire p-6 mb-8 border-mtg-red/50"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-mtg-red flex-shrink-0 mt-0.5" />
              <div>
                <h3 className="font-display text-mtg-red mb-1">Error</h3>
                <p className="text-parchment-mid">{error}</p>
                <button
                  onClick={() => setError(null)}
                  className="mt-3 text-sm text-mana-dim hover:text-mana-gold transition-colors"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      
      {/* Response Section */}
      <AnimatePresence>
        {response && (
          <motion.div
            ref={responseRef}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.4 }}
          >
            <ResponseDisplay 
              response={response} 
              showDebug={showDebug}
              onToggleDebug={() => setShowDebug(!showDebug)}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ============================================================================
// RESPONSE DISPLAY COMPONENT
// ============================================================================

interface ResponseDisplayProps {
  response: EngineResponse
  showDebug: boolean
  onToggleDebug: () => void
}

function ResponseDisplay({ response, showDebug, onToggleDebug }: ResponseDisplayProps) {
  return (
    <div className="space-y-6">
      {/* Main Answer Card */}
      <div className={`card-grimoire p-6 md:p-8 ${response.success ? '' : 'border-mtg-red/30'}`}>
        {/* Success/Failure indicator */}
        <div className="flex items-center gap-2 mb-4">
          <div className={`w-2 h-2 rounded-full ${response.success ? 'bg-mtg-green' : 'bg-mtg-red'}`} />
          <span className={`text-xs font-mono uppercase tracking-wider ${
            response.success ? 'text-mtg-green' : 'text-mtg-red'
          }`}>
            {response.success ? 'Ruling Found' : 'Unable to Rule'}
          </span>
        </div>
        
        {/* Main Answer */}
        <h2 className="font-display text-xl md:text-2xl text-mana-gold mb-4">
          {response.success ? 'Ruling' : 'Issue'}
        </h2>
        
        <p className="text-parchment-light text-lg leading-relaxed mb-6">
          {response.answer}
        </p>
        
        {/* Explanation points */}
        {response.explanation && response.explanation.length > 0 && (
          <div className="mb-6">
            <h3 className="font-display text-mana-dim text-sm uppercase tracking-wider mb-3">
              Explanation
            </h3>
            <ul className="space-y-2">
              {response.explanation.map((point, idx) => (
                <motion.li
                  key={idx}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.1 }}
                  className="flex items-start gap-3 text-parchment-mid"
                >
                  <span className="text-mana-dim mt-1">•</span>
                  <span>{point}</span>
                </motion.li>
              ))}
            </ul>
          </div>
        )}
        
        {/* Suggestions (for failed requests) */}
        {response.suggestions && response.suggestions.length > 0 && (
          <div className="p-4 bg-grimoire-800 rounded-lg border border-mana-dim/20">
            <h3 className="font-display text-mana-gold text-sm uppercase tracking-wider mb-2">
              Suggestions
            </h3>
            <ul className="space-y-1">
              {response.suggestions.map((suggestion, idx) => (
                <li key={idx} className="text-parchment-mid text-sm flex items-start gap-2">
                  <Sparkles className="w-3 h-3 text-mana-dim mt-1 flex-shrink-0" />
                  <span>{suggestion}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      
      {/* Citations Section */}
      {response.citations && response.citations.length > 0 && (
        <div>
          <h3 className="font-display text-mana-dim text-sm uppercase tracking-wider mb-4 px-1">
            Comprehensive Rules Citations
          </h3>
          <div className="grid gap-4 md:grid-cols-2">
            {response.citations.map((citation, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 + idx * 0.1 }}
              >
                <CitationCard citation={citation} />
              </motion.div>
            ))}
          </div>
        </div>
      )}
      
      {/* Trace Section (if available) */}
      {response.trace && response.trace.length > 0 && (
        <div className="card-grimoire p-6">
          <h3 className="font-display text-mana-dim text-sm uppercase tracking-wider mb-3">
            Engine Trace
          </h3>
          <div className="space-y-2 font-mono text-xs">
            {response.trace.map((step, idx) => (
              <div key={idx} className="p-2 bg-grimoire-800 rounded text-parchment-mid">
                {step}
              </div>
            ))}
          </div>
        </div>
      )}
      
      {/* Debug Toggle */}
      {response.debug && (
        <div>
          <button
            onClick={onToggleDebug}
            className="flex items-center gap-2 text-grimoire-500 hover:text-mana-dim transition-colors text-sm"
          >
            <span className="font-mono">{'{ }'}</span>
            <span>Debug Information</span>
            {showDebug ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>
          
          <AnimatePresence>
            {showDebug && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2 }}
                className="mt-4"
              >
                <DebugPanel debug={response.debug} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </div>
  )
}
