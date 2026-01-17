import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'MTG Rules Judge | Arcane Arbiter',
  description: 'A deterministic Magic: The Gathering rules engine with judge-quality answers and CR citations',
  keywords: ['MTG', 'Magic', 'rules', 'judge', 'comprehensive rules', 'layers'],
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className="antialiased">
        {/* Noise texture overlay for that aged grimoire feel */}
        <div className="noise-overlay" aria-hidden="true" />
        
        {/* Main content */}
        {children}
      </body>
    </html>
  )
}
