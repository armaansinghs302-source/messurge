/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#07070B',
        charcoal: '#11131A',
        panel: '#181B25',
        accentPurple: '#8B5CF6',
        accentBlue: '#3B82F6',
      },
    },
  },
  plugins: [],
};
