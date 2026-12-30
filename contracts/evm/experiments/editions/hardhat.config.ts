// The edition rehearsal never enters the artist factory build.
import '@nomicfoundation/hardhat-viem';
import type { HardhatUserConfig } from 'hardhat/config';
const config: HardhatUserConfig = {
  defaultNetwork: 'hardhat',
  solidity: { version: '0.8.28', settings: { evmVersion: 'cancun', optimizer: { enabled: true, runs: 200 }, viaIR: true } }
};
export default config;
