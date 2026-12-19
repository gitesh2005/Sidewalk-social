import {defineConfig} from 'vitest/config';
export default defineConfig({test:{environment:'jsdom',include:['unit-tests/**/*.test.jsx'],restoreMocks:true}});
