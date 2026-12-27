/// <reference types="vitest/config" />
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { svelteTesting } from '@testing-library/svelte/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    sveltekit({
      paths: { base: '/dashboard/build' },
      adapter: adapter({ fallback: '200.html' }),
    }),
    svelteTesting(),
  ],
  server: { fs: { allow: ['..'] } },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{js,ts}', 'tests/**/*.test.{js,ts}'],
    setupFiles: ['./tests/setup.js'],
  },
});
