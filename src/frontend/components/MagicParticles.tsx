'use client'

import { useMemo } from 'react'

interface Particle {
  id: number
  x: number
  delay: number
  duration: number
  size: number
}

function generateParticles(count: number): Particle[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i,
    x: Math.random() * 100,
    delay: Math.random() * 8,
    duration: 6 + Math.random() * 4,
    size: 2 + Math.random() * 4,
  }))
}

export function MagicParticles() {
  const particles = useMemo(() => generateParticles(20), [])
  
  return (
    <div 
      className="fixed inset-0 pointer-events-none overflow-hidden z-0"
      aria-hidden="true"
    >
      {particles.map((particle) => (
        <div
          key={particle.id}
          className="absolute bottom-0 rounded-full opacity-0"
          style={{
            left: `${particle.x}%`,
            width: `${particle.size}px`,
            height: `${particle.size}px`,
            background: `radial-gradient(circle, rgba(212, 168, 90, 0.8) 0%, rgba(212, 168, 90, 0) 70%)`,
            boxShadow: `0 0 ${particle.size * 2}px rgba(212, 168, 90, 0.5)`,
            animation: `particle-float ${particle.duration}s ease-in-out infinite`,
            animationDelay: `${particle.delay}s`,
          }}
        />
      ))}
      
      {/* Additional larger, slower particles */}
      {[...Array(5)].map((_, i) => (
        <div
          key={`large-${i}`}
          className="absolute bottom-0 rounded-full opacity-0"
          style={{
            left: `${20 + i * 15}%`,
            width: '8px',
            height: '8px',
            background: `radial-gradient(circle, rgba(240, 215, 140, 0.6) 0%, rgba(212, 168, 90, 0) 70%)`,
            boxShadow: '0 0 20px rgba(212, 168, 90, 0.4)',
            animation: `particle-float ${12 + i * 2}s ease-in-out infinite`,
            animationDelay: `${i * 3}s`,
          }}
        />
      ))}
    </div>
  )
}
