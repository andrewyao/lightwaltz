import { defineConfig } from 'vitest/config';

// Agent worktrees under .claude hold other branches' copies of the tests.
export default defineConfig({ test: { dir: 'src' } });
