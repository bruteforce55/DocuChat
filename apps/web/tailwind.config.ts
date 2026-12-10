import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        surface: {
          DEFAULT: '#ffffff',
          muted: '#f8fafc',
          subtle: '#f1f5f9',
        },
        ink: {
          DEFAULT: '#111827',
          muted: '#4b5563',
          subtle: '#6b7280',
        },
        accent: {
          DEFAULT: '#0f766e',
          hover: '#0d5f59',
          soft: '#f0fdfa',
        },
      },
    },
  },
  plugins: [],
};

export default config;
