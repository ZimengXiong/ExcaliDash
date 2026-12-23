export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--excalidash-body-font)"],
        display: ["var(--excalidash-display-font)", "sans-serif"],
      },
      boxShadow: {
        "hard-sm": "1.5px 1.5px 0 0 var(--excalidash-shadow)",
        hard: "3px 3px 0 0 var(--excalidash-shadow)",
        "accent-sm": "1.5px 1.5px 0 0 var(--excalidash-shadow-accent)",
        accent: "3px 3px 0 0 var(--excalidash-shadow-accent)",
      },
    },
  },
  plugins: [],
};
