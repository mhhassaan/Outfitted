import type { NextConfig } from 'next';
const config: NextConfig = { transpilePackages: ['@outfitted/shared'], output: 'standalone' };
export default config;
