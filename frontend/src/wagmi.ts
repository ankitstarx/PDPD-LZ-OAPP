import { getDefaultConfig } from "connectkit";
import { createConfig, http } from "wagmi";
import { fallback } from "viem";
import { mainnet, bsc } from "wagmi/chains";

const ethereumRpc = import.meta.env.VITE_ETHEREUM_RPC_URL as string | undefined;
const bscRpc = import.meta.env.VITE_BSC_RPC_URL as string | undefined;

export const config = createConfig(
  getDefaultConfig({
    // Your dApps chains
    chains: [mainnet, bsc],
    transports: {
      [mainnet.id]: fallback([
        ...(ethereumRpc ? [http(ethereumRpc)] : []),
        http("https://ethereum-rpc.publicnode.com"),
        http("https://rpc.ankr.com/eth"),
        http(),
      ]),
      [bsc.id]: fallback([
        ...(bscRpc ? [http(bscRpc)] : []),
        http("https://bsc-rpc.publicnode.com"),
        http("https://rpc.ankr.com/bsc"),
        http(),
      ]),
    },

    // Required API Keys
    walletConnectProjectId: import.meta.env.VITE_WALLETCONNECT_PROJECT_ID || "075c3f915f074d28437f191b93feda49",

    // Required App Info
    appName: "PDPD OFT Bridge",

    // Optional App Info
    appDescription: "Omnichain bridge for Peggy The DeadPool Dog Coin",
    appUrl: import.meta.env.VITE_APP_URL || "https://pdpd-bridge.xyz",
    appIcon: import.meta.env.VITE_APP_ICON || "https://family.co/logo.png",
  }),
);
