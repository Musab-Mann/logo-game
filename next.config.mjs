/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false, // the game screens open one live connection each; strict-mode double effects are not needed
  poweredByHeader: false,
  eslint: { ignoreDuringBuilds: true },
  // The /img/[n] route reads the picture files from disk on Vercel, so they must be bundled with that function.
  outputFileTracingIncludes: { '/img/[n]': ['./public/logos/**/*'] },
};
export default nextConfig;
