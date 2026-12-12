import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { assertProductionEnvironment } from './src/shared/config/deploymentSafety';
import { assertProductRuntimeProfile } from './scripts/product-runtime-profile.mjs';
import productDeployConfig from './polkadot-app-deploy.config';
import { assertCleanEvidenceBuild, computeBuildConfigDigest, readGitBuildIdentity, resolveEmbeddedBuildIdentity } from './scripts/build-identity.mjs';

function productAppVersion(): string {
  const executable = productDeployConfig.executables.find(item => item.kind === 'app');
  return executable ? `[${executable.appVersion.join(', ')}]` : 'unknown';
}

function cdmRegistry(): string {
  try {
    const cdm = JSON.parse(readFileSync(path.resolve(__dirname, '../contracts/evm/cdm.json'), 'utf8'));
    return typeof cdm.registry === 'string' ? cdm.registry : 'unknown';
  } catch {
    return 'unknown';
  }
}

// Product DevNet keeps Vite's normal multi-file output so `pad` can upload
// changed chunks incrementally on later releases.
export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  if (command === 'build') {
    assertProductionEnvironment(env);
    assertProductRuntimeProfile(env);
  }
  const gitIdentity = readGitBuildIdentity(__dirname);
  assertCleanEvidenceBuild(command, env, gitIdentity);
  const buildIdentity = resolveEmbeddedBuildIdentity(command, env, gitIdentity);
  const appVersion = productAppVersion();
  const registry = cdmRegistry();
  const buildConfigDigest = computeBuildConfigDigest(mode, env, { productAppVersion: appVersion, cdmRegistry: registry });

  return {
    base: './',
    plugins: [react()],
    define: {
      'import.meta.env.VITE_DOTIFY_BUILD_SHA': JSON.stringify(buildIdentity.gitSha),
      'import.meta.env.VITE_DOTIFY_BUILD_CLEAN': JSON.stringify(String(buildIdentity.clean)),
      'import.meta.env.VITE_DOTIFY_BUILD_CONFIG_DIGEST': JSON.stringify(buildConfigDigest),
      'import.meta.env.VITE_DOTIFY_PRODUCT_APP_VERSION': JSON.stringify(appVersion),
      'import.meta.env.VITE_DOTIFY_CDM_REGISTRY': JSON.stringify(registry)
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src')
      }
    },
    build: {
      // Exclude the preview graph before Vite emits its image and font files.
      rollupOptions: { external: env.VITE_DOTIFY_LAGON_PREVIEW === '1' ? [] : ['./app/lagonTheme'] },
      outDir: 'dist-product',
      target: 'esnext'
    },
    optimizeDeps: {
      esbuildOptions: {
        target: 'esnext'
      }
    }
  };
});
