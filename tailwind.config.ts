import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        // TPP — Masters green + pink azalea (matches the Muse prototype logo)
        masters: {
          50: "#eef7f1",
          100: "#d7ecdf",
          200: "#b0d9c1",
          300: "#7fbfa0",
          400: "#4da27e",
          500: "#2b8663",
          600: "#006747", // Masters green
          700: "#00543a",
          800: "#00422e",
          900: "#003322",
        },
        azalea: {
          100: "#fdeef3",
          200: "#fbd9e5",
          300: "#f7b8cf",
          400: "#f19bb5",
          500: "#e989a6", // pink azalea accent
          600: "#d96a8d",
          700: "#b84f70",
          800: "#8f3a56", // dark azalea — for readable text on pale pink
        },
        gold: {
          DEFAULT: "#c9a227",
          bright: "#f2c94c", // prototype gold-bright — hero caps, gold buttons
          soft: "#fef3c7", // prototype gold-soft — Paid / waiting pills
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-system", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        display: ["var(--font-display)", "Georgia", "serif"],
      },
    },
  },
  plugins: [],
};
export default config;
