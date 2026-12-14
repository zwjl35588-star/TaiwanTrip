module.exports = {
  content: ['./index.html', './app.js'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'PingFang SC', 'Noto Sans SC', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
      },
      colors: {
        notionBg: '#F7F7F5',
        notionBorder: '#E6E6E2',
        notionText: '#37352F',
        notionMuted: '#787774',
      },
    },
  },
};
