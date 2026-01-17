'use client'

import { useState } from 'react'
import { motion } from 'framer-motion'
import { ChevronRight, Code, FileJson, AlertTriangle, Zap } from 'lucide-react'

interface DebugPanelProps {
  debug: {
    nlIntent?: any
    engineRequest?: any
    buildWarnings?: string[]
    rawQuestion?: string
    method?: string
  }
}

export function DebugPanel({ debug }: DebugPanelProps) {
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set())
  
  const toggleSection = (section: string) => {
    const newExpanded = new Set(expandedSections)
    if (newExpanded.has(section)) {
      newExpanded.delete(section)
    } else {
      newExpanded.add(section)
    }
    setExpandedSections(newExpanded)
  }
  
  return (
    <div className="debug-panel p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center gap-2 text-mana-dim">
        <Code className="w-4 h-4" />
        <span className="font-mono text-xs uppercase tracking-wider">Debug Information</span>
      </div>
      
      {/* Method & Raw Question */}
      {(debug.method || debug.rawQuestion) && (
        <div className="grid gap-2 text-xs">
          {debug.method && (
            <div className="flex items-center gap-2">
              <Zap className="w-3 h-3 text-mana-gold" />
              <span className="text-grimoire-500">Method:</span>
              <span className="text-parchment-mid font-mono">{debug.method}</span>
            </div>
          )}
          {debug.rawQuestion && (
            <div className="flex items-start gap-2">
              <span className="text-grimoire-500">Raw:</span>
              <span className="text-parchment-mid italic">"{debug.rawQuestion}"</span>
            </div>
          )}
        </div>
      )}
      
      {/* Build Warnings */}
      {debug.buildWarnings && debug.buildWarnings.length > 0 && (
        <div className="p-3 bg-mtg-red/10 border border-mtg-red/30 rounded">
          <div className="flex items-center gap-2 text-mtg-red text-xs mb-2">
            <AlertTriangle className="w-3 h-3" />
            <span className="font-mono uppercase">Build Warnings</span>
          </div>
          <ul className="space-y-1">
            {debug.buildWarnings.map((warning, idx) => (
              <li key={idx} className="text-parchment-mid text-xs">
                • {warning}
              </li>
            ))}
          </ul>
        </div>
      )}
      
      {/* NL Intent */}
      {debug.nlIntent && (
        <CollapsibleSection
          title="NL Intent"
          icon={<FileJson className="w-3 h-3" />}
          isExpanded={expandedSections.has('nlIntent')}
          onToggle={() => toggleSection('nlIntent')}
        >
          <pre className="text-parchment-mid overflow-x-auto">
            {JSON.stringify(debug.nlIntent, null, 2)}
          </pre>
        </CollapsibleSection>
      )}
      
      {/* Engine Request */}
      {debug.engineRequest && (
        <CollapsibleSection
          title="Engine Request"
          icon={<FileJson className="w-3 h-3" />}
          isExpanded={expandedSections.has('engineRequest')}
          onToggle={() => toggleSection('engineRequest')}
        >
          <pre className="text-parchment-mid overflow-x-auto">
            {JSON.stringify(debug.engineRequest, null, 2)}
          </pre>
        </CollapsibleSection>
      )}
    </div>
  )
}

// ============================================================================
// COLLAPSIBLE SECTION COMPONENT
// ============================================================================

interface CollapsibleSectionProps {
  title: string
  icon: React.ReactNode
  isExpanded: boolean
  onToggle: () => void
  children: React.ReactNode
}

function CollapsibleSection({ 
  title, 
  icon, 
  isExpanded, 
  onToggle, 
  children 
}: CollapsibleSectionProps) {
  return (
    <div className="border border-grimoire-700 rounded overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-2 p-2 bg-grimoire-800 hover:bg-grimoire-700 
                   transition-colors text-left"
      >
        <motion.div
          animate={{ rotate: isExpanded ? 90 : 0 }}
          transition={{ duration: 0.2 }}
        >
          <ChevronRight className="w-3 h-3 text-mana-dim" />
        </motion.div>
        {icon}
        <span className="text-xs font-mono text-mana-dim uppercase tracking-wider">
          {title}
        </span>
      </button>
      
      <motion.div
        initial={false}
        animate={{ 
          height: isExpanded ? 'auto' : 0,
          opacity: isExpanded ? 1 : 0
        }}
        transition={{ duration: 0.2 }}
        className="overflow-hidden"
      >
        <div className="p-3 bg-grimoire-900">
          {children}
        </div>
      </motion.div>
    </div>
  )
}
