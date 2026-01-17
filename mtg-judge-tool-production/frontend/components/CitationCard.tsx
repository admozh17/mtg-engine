'use client'

import { motion } from 'framer-motion'
import { BookMarked, ExternalLink } from 'lucide-react'
import { RuleCitation } from '@/types'

interface CitationCardProps {
  citation: RuleCitation
}

export function CitationCard({ citation }: CitationCardProps) {
  // Parse rule number to create sections
  const ruleNumber = citation.rule.replace('CR ', '').replace('cr ', '')
  const majorSection = ruleNumber.split('.')[0]
  
  // Get relevance styling
  const relevanceStyles = {
    primary: {
      border: 'border-mana-gold',
      glow: 'hover:shadow-glow-gold',
      badge: 'bg-mana-gold text-grimoire-950',
    },
    secondary: {
      border: 'border-mana-dim',
      glow: 'hover:shadow-[0_0_15px_rgba(139,122,69,0.3)]',
      badge: 'bg-mana-dim text-grimoire-950',
    },
    context: {
      border: 'border-grimoire-600',
      glow: 'hover:shadow-[0_0_10px_rgba(52,45,33,0.5)]',
      badge: 'bg-grimoire-600 text-parchment-mid',
    },
  }
  
  const styles = relevanceStyles[citation.relevance] || relevanceStyles.secondary
  
  // Build Yawgatog URL for the rule
  const yawgatogUrl = `https://yawgatog.com/resources/magic-rules/#R${ruleNumber.replace(/\./g, '')}`
  
  return (
    <motion.div
      whileHover={{ y: -2 }}
      transition={{ duration: 0.2 }}
      className={`citation-card ${citation.relevance} p-4 ${styles.border} ${styles.glow} transition-all duration-300`}
    >
      {/* Card Header */}
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2">
          <BookMarked className="w-4 h-4 text-mana-gold" />
          <span className={`text-xs font-mono px-2 py-0.5 rounded ${styles.badge}`}>
            {citation.relevance.toUpperCase()}
          </span>
        </div>
        
        {/* External link to Yawgatog */}
        <a
          href={yawgatogUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-grimoire-500 hover:text-mana-gold transition-colors"
          title="View on Yawgatog"
        >
          <ExternalLink className="w-4 h-4" />
        </a>
      </div>
      
      {/* Rule Number (Large) */}
      <div className="mb-2">
        <span className="font-display text-lg text-mana-gold tracking-wide">
          CR {ruleNumber}
        </span>
      </div>
      
      {/* Rule Text */}
      <p className="text-parchment-mid text-sm leading-relaxed">
        {citation.text || <span className="italic text-grimoire-500">No description available</span>}
      </p>
      
      {/* Section indicator */}
      <div className="mt-3 pt-3 border-t border-grimoire-700">
        <span className="text-xs text-grimoire-500 font-mono">
          Section {majorSection}: {getSectionName(majorSection)}
        </span>
      </div>
    </motion.div>
  )
}

// Helper to get section names from CR
function getSectionName(section: string): string {
  const sections: Record<string, string> = {
    '1': 'Game Concepts',
    '100': 'General',
    '101': 'The Golden Rules',
    '102': 'Players',
    '103': 'Starting the Game',
    '104': 'Ending the Game',
    '105': 'Colors',
    '106': 'Mana',
    '107': 'Numbers and Symbols',
    '108': 'Cards',
    '109': 'Objects',
    '110': 'Permanents',
    '111': 'Tokens',
    '112': 'Spells',
    '113': 'Abilities',
    '114': 'Emblems',
    '115': 'Targets',
    '116': 'Special Actions',
    '117': 'Timing and Priority',
    '118': 'Costs',
    '119': 'Life',
    '120': 'Damage',
    '121': 'Drawing a Card',
    '122': 'Counters',
    '2': 'Parts of a Card',
    '3': 'Card Types',
    '4': 'Zones',
    '400': 'General',
    '401': 'Library',
    '402': 'Hand',
    '403': 'Battlefield',
    '404': 'Graveyard',
    '405': 'Stack',
    '406': 'Exile',
    '407': 'Ante',
    '408': 'Command',
    '5': 'Turn Structure',
    '500': 'General',
    '501': 'Beginning Phase',
    '502': 'Untap Step',
    '503': 'Upkeep Step',
    '504': 'Draw Step',
    '505': 'Main Phase',
    '506': 'Combat Phase',
    '507': 'Beginning of Combat Step',
    '508': 'Declare Attackers Step',
    '509': 'Declare Blockers Step',
    '510': 'Combat Damage Step',
    '511': 'End of Combat Step',
    '512': 'Ending Phase',
    '513': 'End Step',
    '514': 'Cleanup Step',
    '6': 'Spells, Abilities, and Effects',
    '601': 'Casting Spells',
    '602': 'Activating Abilities',
    '603': 'Triggered Abilities',
    '604': 'Static Abilities',
    '605': 'Mana Abilities',
    '606': 'Loyalty Abilities',
    '607': 'Linked Abilities',
    '608': 'Resolving Spells and Abilities',
    '609': 'Effects',
    '610': 'One-Shot Effects',
    '611': 'Continuous Effects',
    '612': 'Text-Changing Effects',
    '613': 'Layers',
    '614': 'Replacement Effects',
    '615': 'Prevention Effects',
    '616': 'Interaction of Replacement Effects',
    '7': 'Additional Rules',
    '700': 'General',
    '701': 'Keyword Actions',
    '702': 'Keyword Abilities',
    '703': 'Turn-Based Actions',
    '704': 'State-Based Actions',
    '705': 'Flipping a Coin',
    '706': 'Rolling a Die',
    '707': 'Copying Objects',
    '708': 'Face-Down Spells',
    '709': 'Split Cards',
    '710': 'Flip Cards',
    '711': 'Leveler Cards',
    '712': 'Double-Faced Cards',
    '713': 'Modal Double-Faced Cards',
    '714': 'Saga Cards',
    '715': 'Adventure Cards',
    '716': 'Class Cards',
    '8': 'Multiplayer Rules',
    '9': 'Casual Variants',
  }
  
  // Try exact match first
  if (sections[section]) return sections[section]
  
  // Try major section
  const major = section.charAt(0)
  if (sections[major]) return sections[major]
  
  // Try first three digits
  const three = section.substring(0, 3)
  if (sections[three]) return sections[three]
  
  return 'Rules'
}
