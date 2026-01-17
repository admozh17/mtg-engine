'use client'

import { JudgeInterface } from '@/components/JudgeInterface'
import { MagicParticles } from '@/components/MagicParticles'

export default function Home() {
  return (
    <main className="grimoire-bg min-h-screen relative">
      {/* Floating magical particles */}
      <MagicParticles />
      
      {/* Main content */}
      <div className="relative z-10">
        {/* Header */}
        <header className="pt-12 pb-8 px-4 text-center">
          <div className="max-w-4xl mx-auto">
            {/* Decorative top border */}
            <div className="flex items-center justify-center gap-4 mb-6">
              <div className="h-px w-16 bg-gradient-to-r from-transparent to-mana-gold" />
              <svg className="w-6 h-6 text-mana-gold" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
              </svg>
              <div className="h-px w-16 bg-gradient-to-l from-transparent to-mana-gold" />
            </div>
            
            <h1 className="heading-arcane text-4xl md:text-5xl font-bold mb-3">
              Arcane Arbiter
            </h1>
            
            <p className="text-parchment-mid text-lg md:text-xl font-body italic">
              Deterministic rulings from the Comprehensive Rules
            </p>
            
            {/* Decorative bottom border */}
            <div className="flex items-center justify-center gap-2 mt-6">
              <div className="h-px w-24 bg-gradient-to-r from-transparent via-mana-dim to-transparent" />
            </div>
          </div>
        </header>
        
        {/* Judge Interface */}
        <JudgeInterface />
        
        {/* Footer */}
        <footer className="py-8 px-4 text-center">
          <div className="max-w-4xl mx-auto">
            <div className="separator-gold mb-6" />
            <p className="text-mana-dim text-sm font-body">
              Powered by a deterministic rules engine • No hallucinations, only CR citations
            </p>
            <p className="text-grimoire-600 text-xs mt-2 font-body">
              This tool provides rules guidance but does not replace official judge rulings
            </p>
          </div>
        </footer>
      </div>
    </main>
  )
}
