/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        // Deep arcane colors
        grimoire: {
          950: '#0a0908',
          900: '#0f0e0c',
          850: '#141210',
          800: '#1a1714',
          700: '#252118',
          600: '#342d21',
          500: '#4a412f',
        },
        // Magical gold energy
        mana: {
          gold: '#d4a85a',
          amber: '#c9973f',
          bright: '#f0d78c',
          dim: '#8b7a45',
        },
        // MTG mana colors
        mtg: {
          white: '#f8f6d8',
          blue: '#0e68ab',
          black: '#150b00',
          red: '#d3202a',
          green: '#00733e',
        },
        // Parchment tones
        parchment: {
          light: '#e8dcc8',
          mid: '#d4c4a8',
          dark: '#b8a888',
        },
      },
      fontFamily: {
        display: ['Cinzel', 'serif'],
        body: ['Cormorant Garamond', 'serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      backgroundImage: {
        'noise': "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)'/%3E%3C/svg%3E\")",
        'grimoire-gradient': 'radial-gradient(ellipse at top, #1a1714 0%, #0a0908 70%)',
      },
      boxShadow: {
        'glow-gold': '0 0 20px rgba(212, 168, 90, 0.3)',
        'glow-gold-strong': '0 0 40px rgba(212, 168, 90, 0.5)',
        'inner-glow': 'inset 0 0 30px rgba(212, 168, 90, 0.1)',
        'card': '0 4px 20px rgba(0, 0, 0, 0.5), 0 0 1px rgba(212, 168, 90, 0.3)',
      },
      animation: {
        'pulse-slow': 'pulse 4s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'float': 'float 6s ease-in-out infinite',
        'shimmer': 'shimmer 2s linear infinite',
        'fade-in': 'fadeIn 0.5s ease-out',
        'slide-up': 'slideUp 0.5s ease-out',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { opacity: '0', transform: 'translateY(20px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
}
