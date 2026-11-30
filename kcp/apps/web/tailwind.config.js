/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Deep navy scale for structure, restrained teal for accents.
        navy: {
          50: '#f1f5f9',
          100: '#e2e8f0',
          600: '#1e3a5f',
          700: '#172f4e',
          800: '#10233d',
          900: '#0b1a2e',
        },
        accent: {
          50: '#effbfa',
          500: '#0d9488',
          600: '#0f766e',
          700: '#115e59',
        },
      },
      keyframes: { fade: { from: { opacity: '0', transform: 'translateY(8px)' }, to: { opacity: '1', transform: 'none' } }, float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-6px)' } } },
      animation: { float: 'float 6s ease-in-out infinite', fade: 'fade .45s ease both' },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
