/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#06080d',
        surface: '#0e131d',
        surfaceLight: '#151c2b',
        electric: '#38bdf8',
      },
    },
  },
  plugins: [],
};
