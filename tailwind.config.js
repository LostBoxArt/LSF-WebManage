/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        enterprise: {
          900: '#0A1628', // Dark mode - Deeper background
          800: '#162236', // Dark mode - Navy
          700: '#1E2A3E', // Dark mode - Surface
          600: '#2B3A52', // Dark mode - Hover
          500: '#4B8BF7', // Primary blue
          400: '#7BA7F9', // Light blue
          // Light mode colors
          light: {
            900: '#F3F6FC', // Light mode - Background
            800: '#FFFFFF', // Light mode - Surface
            700: '#E8EEF8', // Light mode - Surface alt
            600: '#C6D2E6', // Light mode - Border / hover
            500: '#4B8BF7', // Light mode - Primary (same)
            400: '#7BA7F9', // Light mode - Secondary (same)
          }
        },
        status: {
          success: '#22C55E',
          warning: '#F59E0B',
          error: '#EF4444',
        }
      },
      fontFamily: {
        sans: ['Inter var', 'system-ui', 'sans-serif'],
        display: ['Cal Sans', 'Inter var', 'system-ui', 'sans-serif'],
      },
      animation: {
        'fade-in': 'fadeIn 0.3s ease-out',
        'slide-in': 'slideIn 0.3s ease-out',
        'slide-up': 'slideUp 0.2s ease-out',
        'scale-in': 'scaleIn 0.2s ease-out',
        'shimmer': 'shimmer 2.5s linear infinite',
        'flow': 'flow 15s linear infinite',
        'pulse-slow': 'pulse 8s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideIn: {
          '0%': { transform: 'translateY(10px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        slideUp: {
          '0%': { transform: 'translateY(4px)' },
          '100%': { transform: 'translateY(0)' },
        },
        scaleIn: {
          '0%': { transform: 'scale(0.95)', opacity: '0' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        shimmer: {
          '0%': { backgroundPosition: '200% 0' },
          '100%': { backgroundPosition: '-200% 0' },
        },
        flow: {
          '0%': { backgroundPosition: '0 50%' },
          '50%': { backgroundPosition: '100% 50%' },
          '100%': { backgroundPosition: '0 50%' },
        },
      },
      backgroundImage: {
        'gradient-enterprise': 'linear-gradient(135deg, var(--tw-gradient-stops))',
        'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
        'gradient-shimmer': 'linear-gradient(90deg, transparent, rgba(75, 139, 247, 0.08), transparent)',
        'gradient-flow': 'linear-gradient(45deg, transparent 0%, rgba(75, 139, 247, 0.2) 25%, transparent 50%, rgba(75, 139, 247, 0.2) 75%, transparent 100%)',
        'gradient-flow-light': 'linear-gradient(45deg, rgba(75, 139, 247, 0.08) 0%, rgba(75, 139, 247, 0.12) 25%, rgba(75, 139, 247, 0.08) 50%, rgba(75, 139, 247, 0.12) 75%, rgba(75, 139, 247, 0.08) 100%)',
        'grid-dark': 'linear-gradient(to right, rgba(75, 139, 247, 0.1) 1px, transparent 1px), linear-gradient(to bottom, rgba(75, 139, 247, 0.1) 1px, transparent 1px)',
        'grid-light': 'linear-gradient(to right, rgba(75, 139, 247, 0.1) 1px, transparent 1px), linear-gradient(to bottom, rgba(75, 139, 247, 0.1) 1px, transparent 1px)',
        'glow-dark': 'radial-gradient(circle at 50% 0%, rgba(75, 139, 247, 0.15), transparent 60%), radial-gradient(circle at 0% 100%, rgba(75, 139, 247, 0.15), transparent 60%)',
        'glow-light': 'radial-gradient(circle at 50% 0%, rgba(75, 139, 247, 0.1), transparent 60%), radial-gradient(circle at 0% 100%, rgba(75, 139, 247, 0.1), transparent 60%)',
      },
      transitionTimingFunction: {
        'bounce-in': 'cubic-bezier(0.68, -0.55, 0.265, 1.55)',
        'smooth': 'cubic-bezier(0.4, 0, 0.2, 1)',
      },
      backdropBlur: {
        xs: '2px',
        sm: '4px',
        DEFAULT: '8px',
        md: '12px',
        lg: '16px',
      },
      boxShadow: {
        'enterprise': '0 4px 20px -2px rgba(75, 139, 247, 0.15)',
        'enterprise-lg': '0 8px 30px -4px rgba(75, 139, 247, 0.2)',
        'enterprise-light': '0 1px 3px 0 rgba(0, 0, 0, 0.1), 0 1px 2px 0 rgba(0, 0, 0, 0.06)',
        'enterprise-light-lg': '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
      },
    },
  },
  plugins: [
    function({ addVariant }) {
      addVariant('light', '.light &');
    }
  ],
};
