import { useEffect, useState, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowRightLeft, Loader2, Wallet, History, Shield, ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import { parseEther, formatEther, zeroAddress, encodeAbiParameters, parseAbiParameters, isAddress, getAddress } from "viem";
import { useAccount, useReadContract, useWriteContract, useSwitchChain, useBalance } from "wagmi";
import {
  ETHEREUM_ADDRESS,
  BSC_ADDRESS,
  ETHEREUM_EID,
  BSC_EID,
  PDPD_ABI,
} from "../constants";

type ChainOption = {
  id: number;
  name: string;
  eid: number;
  defaultAddress: `0x${string}`;
  badgeClassName: string;
  labelClassName: string;
};

type HistoryEntry = {
  type: string;
  tx: string;
  from: string;
  to: string;
  amt: string;
  date: string;
};


const CHAINS: ChainOption[] = [
  {
    id: 1,
    name: "Ethereum",
    eid: ETHEREUM_EID,
    defaultAddress: ETHEREUM_ADDRESS as `0x${string}`,
    badgeClassName: "bg-sky-500/20 text-sky-100",
    labelClassName: "text-sky-200",
  },
  {
    id: 56,
    name: "BSC Mainnet",
    eid: BSC_EID,
    defaultAddress: BSC_ADDRESS as `0x${string}`,
    badgeClassName: "bg-amber-500/20 text-amber-100",
    labelClassName: "text-amber-200",
  },
];

const LZ_OPTIONS = "0x000301001101000000000000000000000000000186a0";
const HISTORY_STORAGE_KEY = "pdpd_history";

function readHistoryFromStorage() {
  try {
    const saved = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!saved) {
      return [];
    }

    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : [];
  } catch (error) {
    console.error("Failed to read bridge history", error);
    return [];
  }
}

function getErrorMessage(error: unknown, fallback: string) {
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    return error.message;
  }

  return fallback;
}

function resolveTokenAddress(defaultAddress: `0x${string}`, override: string) {
  const trimmed = override.trim();
  if (!trimmed) {
    return { address: defaultAddress, isUsingDefault: true, isValid: true };
  }

  if (!isAddress(trimmed)) {
    return { address: undefined, isUsingDefault: false, isValid: false };
  }

  return { address: getAddress(trimmed), isUsingDefault: false, isValid: true };
}

type Mode = "bridge" | "transfer" | "burn";

export function BridgeView() {
  const [fromChain, setFromChain] = useState<ChainOption>(CHAINS[0]);
  const [toChain, setToChain] = useState<ChainOption>(CHAINS[1]);
  const [mode, setMode] = useState<Mode>("bridge");

  const { address, isConnected, chainId } = useAccount();
  const { writeContractAsync } = useWriteContract();
  const { switchChain } = useSwitchChain();

  const [amount, setAmount] = useState("");
  const [recipient, setRecipient] = useState("");
  const [bridgeRecipient, setBridgeRecipient] = useState("");
  const [tokenAddressOverrides, setTokenAddressOverrides] = useState<Record<number, string>>({});
  const [slippage, setSlippage] = useState(2);
  const [isProcessing, setIsProcessing] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [processError, setProcessError] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    setHistory(readHistoryFromStorage());
  }, []);

  useEffect(() => {
    if (chainId === 56) {
      setFromChain(CHAINS[1]);
      setToChain(CHAINS[0]);
    } else if (chainId === 1) {
      setFromChain(CHAINS[0]);
      setToChain(CHAINS[1]);
    }
  }, [chainId]);

  const fromTokenConfig = useMemo(
    () => resolveTokenAddress(fromChain.defaultAddress, tokenAddressOverrides[fromChain.id] ?? ""),
    [fromChain.defaultAddress, fromChain.id, tokenAddressOverrides]
  );

  const toTokenConfig = useMemo(
    () => resolveTokenAddress(toChain.defaultAddress, tokenAddressOverrides[toChain.id] ?? ""),
    [toChain.defaultAddress, toChain.id, tokenAddressOverrides]
  );

  const fromTokenInput = tokenAddressOverrides[fromChain.id] ?? "";
  const fromTokenAddressError =
    fromTokenInput.trim() && !fromTokenConfig.isValid ? "Enter a valid 20-byte token contract address." : null;
  const bridgeRecipientConfig = useMemo(() => {
    const trimmed = bridgeRecipient.trim();
    if (!trimmed) {
      return {
        address,
        isUsingConnectedWallet: true,
        isValid: !!address,
      };
    }

    if (!isAddress(trimmed)) {
      return {
        address: undefined,
        isUsingConnectedWallet: false,
        isValid: false,
      };
    }

    return {
      address: getAddress(trimmed),
      isUsingConnectedWallet: false,
      isValid: true,
    };
  }, [address, bridgeRecipient]);
  const bridgeRecipientError =
    bridgeRecipient.trim() && !bridgeRecipientConfig.isValid ? "Enter a valid destination wallet address." : null;

  const { data: balanceData, refetch: refetchBalance } = useReadContract({
    address: (fromTokenConfig.address ?? zeroAddress) as `0x${string}`,
    abi: PDPD_ABI,
    functionName: "balanceOf",
    args: [address || zeroAddress],
    query: { enabled: !!address && !!fromTokenConfig.address },
  });

  const { data: nativeBalance } = useBalance({
    address: address,
    query: { enabled: !!address },
  });

  // Build the sendParam for quoteSend — memoized so it only rebuilds when inputs change
  const quoteSendParam = useMemo(() => {
    const bridgeRecipientAddress = bridgeRecipientConfig.address;
    if (!bridgeRecipientAddress || !amount || parseFloat(amount) <= 0) return undefined;
    try {
      const amountWei = parseEther(amount);
      return {
        dstEid: toChain.eid,
        to: encodeAbiParameters(parseAbiParameters("address"), [bridgeRecipientAddress]),
        amountLD: amountWei,
        minAmountLD: (amountWei * BigInt(100 - slippage)) / 100n,
        extraOptions: LZ_OPTIONS as `0x${string}`,
        composeMsg: "0x" as `0x${string}`,
        oftCmd: "0x" as `0x${string}`,
      };
    } catch {
      return undefined;
    }
  }, [bridgeRecipientConfig.address, amount, toChain.eid, slippage]);

  const {
    data: quoteData,
    isLoading: isQuoteLoading,
    error: quoteError,
  } = useReadContract({
    address: (fromTokenConfig.address ?? zeroAddress) as `0x${string}`,
    abi: PDPD_ABI,
    functionName: "quoteSend",
    args: [quoteSendParam!, false],
    query: {
      enabled: mode === "bridge" && !!quoteSendParam && !!fromTokenConfig.address,
      retry: 2,
    },
    chainId: fromChain.id,
  });

  const nativeFee = quoteData
    ? (Array.isArray(quoteData) ? quoteData[0] : (quoteData as any).nativeFee) as bigint
    : null;

  const addHistory = (type: string, tx: string, from: string, to: string, amt: string) => {
    const newEntry: HistoryEntry = { type, tx, from, to, amt, date: new Date().toISOString() };

    setHistory((currentHistory) => {
      const nextHistory = [newEntry, ...currentHistory].slice(0, 5);
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(nextHistory));
      return nextHistory;
    });
  };

  const handleAction = async () => {
    if (!address || !amount) return;

    if (chainId !== fromChain.id) {
      setProcessError(`Please switch your wallet to ${fromChain.name} to continue.`);
      switchChain?.({ chainId: fromChain.id });
      return;
    }

    if (!fromTokenConfig.address) {
      setProcessError("Please paste a valid bridge token address or clear the field to use the default contract.");
      return;
    }

    if (mode === "bridge" && !bridgeRecipientConfig.address) {
      setProcessError("Please enter a valid destination wallet address or leave it blank to use your connected wallet.");
      return;
    }

    const amountWei = parseEther(amount);
    if (balanceData !== undefined && (balanceData as bigint) < amountWei) {
      setProcessError("Insufficient PDPD balance.");
      return;
    }

    setIsProcessing(true);
    setProcessError(null);

    try {
      let tx = "";
      if (mode === "bridge") {
        const bridgeRecipientAddress = bridgeRecipientConfig.address;
        if (nativeFee === null) {
          setProcessError("Fee quote not ready. Please wait a moment and try again.");
          setIsProcessing(false);
          return;
        }
        if (!bridgeRecipientAddress) {
          setProcessError("Please enter a valid destination wallet address or leave it blank to use your connected wallet.");
          setIsProcessing(false);
          return;
        }
        if (nativeBalance && nativeBalance.value < nativeFee) {
          setProcessError(`Insufficient ${nativeBalance.symbol} for LayerZero fees.`);
          setIsProcessing(false);
          return;
        }

        const toAddressBytes32 = encodeAbiParameters(parseAbiParameters("address"), [bridgeRecipientAddress]);
        const sendParam = {
          dstEid: toChain.eid,
          to: toAddressBytes32,
          amountLD: amountWei,
          minAmountLD: (amountWei * BigInt(100 - slippage)) / 100n,
          extraOptions: LZ_OPTIONS as `0x${string}`,
          composeMsg: "0x" as `0x${string}`,
          oftCmd: "0x" as `0x${string}`,
        };

        tx = await writeContractAsync({
          address: fromTokenConfig.address,
          abi: PDPD_ABI,
          functionName: "send",
          args: [sendParam, { nativeFee, lzTokenFee: 0n }, address],
          value: nativeFee,
        });
        addHistory(
          "Bridge",
          tx,
          fromChain.name,
          `${toChain.name} ${bridgeRecipientAddress.slice(0, 6)}...${bridgeRecipientAddress.slice(-4)}`,
          amount
        );
      } else if (mode === "transfer") {
        if (!recipient) {
          setProcessError("Please enter a recipient address.");
          setIsProcessing(false);
          return;
        }
        if (!/^0x[0-9a-fA-F]{40}$/.test(recipient)) {
          setProcessError("Invalid recipient address.");
          setIsProcessing(false);
          return;
        }

        tx = await writeContractAsync({
          address: fromTokenConfig.address,
          abi: PDPD_ABI,
          functionName: "transfer",
          args: [recipient as `0x${string}`, amountWei],
        });
        addHistory("Transfer", tx, "Local", recipient.slice(0, 6) + "...", amount);
      } else if (mode === "burn") {
        tx = await writeContractAsync({
          address: fromTokenConfig.address,
          abi: PDPD_ABI,
          functionName: "burn",
          args: [amountWei],
        });
        addHistory("Burn", tx, "Local", "Dead Address", amount);
      }

      setAmount("");
      setRecipient("");
      void refetchBalance();
    } catch (error: any) {
      const msg = getErrorMessage(error, "Transaction failed.");
      setProcessError(msg);
      console.error("Action failed", error);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSwap = () => {
    setFromChain(toChain);
    setToChain(fromChain);
    setProcessError(null);

    if (switchChain) {
      switchChain({ chainId: toChain.id });
    }
  };

  return (
    <div className="flex flex-col md:flex-row items-center md:items-start gap-8 w-full max-w-4xl justify-center">
      <div className="max-w-md w-full glass-card p-6 shadow-2xl relative overflow-hidden">
        
        {/* Mode Selector */}
        <div className="flex bg-white/5 p-1 rounded-xl mb-8 border border-white/5">
          {(["bridge", "transfer", "burn"] as Mode[]).map((m) => (
            <button
              key={m}
              onClick={() => {
                setMode(m);
                setProcessError(null);
              }}
              className={`flex-1 py-2 text-[10px] font-bold uppercase tracking-wider rounded-lg transition-all ${
                mode === m ? "bg-brand-red text-white shadow-lg" : "text-gray-500 hover:text-white"
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between mb-8">
          <h2 className="text-xl font-bold uppercase tracking-tight">
            {mode === "bridge" ? "Omnichain Bridge" : mode === "transfer" ? "Local Transfer" : "Token Burn"}
          </h2>
          <div className="bg-brand-red text-white px-3 py-1 rounded text-[10px] font-bold">PDPD CORE</div>
        </div>

        <div className="space-y-4 mb-4">
          {/* Amount Input */}
          <div className="space-y-2">
            <div className="flex justify-between text-xs font-bold uppercase text-gray-500">
              <span>Amount</span>
              <span className="flex items-center gap-1 text-gray-400 normal-case font-medium cursor-pointer" onClick={() => setAmount(formatEther(balanceData as bigint || 0n))}>
                <Wallet className="w-3 h-3" />
                {balanceData ? parseFloat(formatEther(balanceData as bigint)).toLocaleString() : "0.00"} PDPD
              </span>
            </div>
            <div className="bg-white/5 border border-white/5 rounded-xl p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs ${fromChain.badgeClassName}`}>
                  {fromChain.name[0]}
                </div>
                <span className="font-medium text-xs">{fromChain.name}</span>
              </div>
              <input
                type="number"
                placeholder="0.00"
                min="0"
                className="bg-transparent text-right outline-none text-xl font-bold w-1/2"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </div>
            <div className="flex gap-2">
              {[25, 50, 75, 100].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    const balance = balanceData ? (balanceData as bigint) : 0n;
                    const pAmount = (balance * BigInt(p)) / 100n;
                    setAmount(formatEther(pAmount));
                  }}
                  className="flex-1 py-1.5 bg-white/5 border border-white/5 hoverline rounded-lg text-[9px] font-bold text-gray-500 hover:text-white transition-all uppercase"
                >
                  {p === 100 ? "MAX" : `${p}%`}
                </button>
              ))}
            </div>
          </div>

          {/* Recipient Input (Transfer Mode) */}
          {mode === "transfer" && (
            <div className="space-y-2 animate-in slide-in-from-top-2 duration-300">
              <div className="flex justify-between text-xs font-bold uppercase text-gray-500">
                <span>Recipient Address</span>
              </div>
              <div className="bg-white/5 border border-white/5 rounded-xl p-4">
                <input
                  type="text"
                  placeholder="0x..."
                  className="bg-transparent outline-none text-xs font-mono w-full"
                  value={recipient}
                  onChange={(event) => setRecipient(event.target.value)}
                />
              </div>
            </div>
          )}

          {/* Destination Chain (Bridge Mode) */}
          {mode === "bridge" && (
            <div className="space-y-4">
              <div className="flex justify-center -my-3 relative z-10">
                <button
                  type="button"
                  onClick={handleSwap}
                  className="bg-[#0f0f0f] border-2 border-brand-red p-2.5 rounded-xl hover:rotate-180 transition-all duration-300 shadow-lg shadow-brand-red/20 group"
                >
                  <ArrowRightLeft className="w-5 h-5 text-brand-red group-hover:scale-110" />
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs font-bold uppercase text-gray-500">
                  <span>Destination Network</span>
                </div>
                <div className="bg-white/5 border border-white/5 rounded-xl p-4 flex items-center">
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs ${toChain.badgeClassName}`}>
                      {toChain.name[0]}
                    </div>
                    <span className={`font-medium text-xs ${toChain.labelClassName}`}>{toChain.name}</span>
                  </div>
                </div>
              </div>

              {/* Advanced Options Toggle */}
              <div className="mt-2">
                <button
                  type="button"
                  onClick={() => setShowAdvanced(!showAdvanced)}
                  className="flex items-center gap-2 text-[10px] font-bold text-gray-500 hover:text-brand-red transition-all uppercase tracking-widest"
                >
                  {showAdvanced ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  {showAdvanced ? "Hide Advanced Settings" : "Configure Advanced Settings"}
                </button>

                <AnimatePresence>
                  {showAdvanced && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden mt-4 space-y-4"
                    >
                      <div className="space-y-2">
                        <div className="flex justify-between text-xs font-bold uppercase text-gray-500">
                          <span>Destination Wallet</span>
                          <button
                            type="button"
                            onClick={() => setBridgeRecipient("")}
                            className="text-[10px] normal-case font-medium text-gray-400 hover:text-white transition-colors"
                          >
                            Use my wallet
                          </button>
                        </div>
                        <div className={`bg-white/5 border rounded-xl p-4 ${bridgeRecipientError ? "border-brand-red/40" : "border-white/5"}`}>
                          <input
                            type="text"
                            placeholder={address ?? "0x..."}
                            className="bg-transparent outline-none text-xs font-mono w-full"
                            value={bridgeRecipient}
                            onChange={(event) => {
                              setBridgeRecipient(event.target.value);
                              setProcessError(null);
                            }}
                          />
                        </div>
                        <div className="flex flex-col gap-1 text-[10px] text-gray-500">
                          <span>
                            {bridgeRecipientConfig.isUsingConnectedWallet ? "Receiving wallet defaults to your connected address" : "Bridging to pasted wallet"}:
                            {" "}
                            <span className="font-mono text-gray-300">{bridgeRecipientConfig.address ?? "Invalid address"}</span>
                          </span>
                          {bridgeRecipientError && <span className="text-brand-red">{bridgeRecipientError}</span>}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex justify-between text-xs font-bold uppercase text-gray-500">
                          <span>Bridge Token Address</span>
                          <button
                            type="button"
                            onClick={() =>
                              setTokenAddressOverrides((current) => ({
                                ...current,
                                [fromChain.id]: "",
                              }))
                            }
                            className="text-[10px] normal-case font-medium text-gray-400 hover:text-white transition-colors"
                          >
                            Use default
                          </button>
                        </div>
                        <div className={`bg-white/5 border rounded-xl p-4 ${fromTokenAddressError ? "border-brand-red/40" : "border-white/5"}`}>
                          <input
                            type="text"
                            placeholder={fromChain.defaultAddress}
                            className="bg-transparent outline-none text-xs font-mono w-full"
                            value={fromTokenInput}
                            onChange={(event) => {
                              setTokenAddressOverrides((current) => ({
                                ...current,
                                [fromChain.id]: event.target.value,
                              }));
                              setProcessError(null);
                            }}
                          />
                        </div>
                        <div className="flex flex-col gap-1 text-[10px] text-gray-500">
                          <span>
                            {fromTokenConfig.isUsingDefault ? "Using default" : "Using pasted"} {fromChain.name} contract:{" "}
                            <span className="font-mono text-gray-300">{fromTokenConfig.address ?? "Invalid address"}</span>
                          </span>
                          <span>
                            Destination {toChain.name} contract:{" "}
                            <span className="font-mono text-gray-300">{toTokenConfig.address}</span>
                          </span>
                          {fromTokenAddressError && <span className="text-brand-red">{fromTokenAddressError}</span>}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          )}
        </div>

        {/* Burn Warning */}
        {mode === "burn" && amount && parseFloat(amount) > 0 && (
          <div className="mb-8 p-4 bg-orange-500/10 border border-orange-500/20 rounded-xl text-[10px] text-orange-200 animate-pulse text-center">
            <Shield className="w-4 h-4 mx-auto mb-2 text-orange-500" />
            <span className="font-bold block uppercase mb-1">Permanent Removal</span>
            Tokens burned are removed from circulation forever. This action cannot be undone.
          </div>
        )}

        {/* Zero balance warning */}
        {isConnected && balanceData !== undefined && (balanceData as bigint) === 0n && (
          <div className="mb-4 p-3 bg-yellow-500/10 border border-yellow-500/20 rounded-xl text-[10px] text-yellow-200 text-center">
            Your wallet has no PDPD tokens. Visit the <span className="font-bold">Admin</span> tab to mint, or receive tokens from the owner wallet.
          </div>
        )}

        {/* Fee Estimation (Bridge Mode) */}
        {mode === "bridge" && amount && parseFloat(amount) > 0 && (
          <div className="space-y-2 mb-8 bg-brand-red/5 p-4 rounded-xl text-[10px] border border-brand-red/10 animate-fade-in">
            {isConnected ? (
              <>
                <div className="flex justify-between">
                  <span className="text-gray-400">LayerZero Native Fee</span>
                  <span className={`font-bold ${quoteError ? "text-brand-red" : ""}`}>
                    {isQuoteLoading
                      ? "Calculating..."
                      : quoteError
                      ? getErrorMessage(quoteError, "Quote failed")
                      : nativeFee !== null
                      ? `${parseFloat(formatEther(nativeFee)).toFixed(6)} ${fromChain.id === 56 ? "BNB" : "ETH"}`
                      : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-white/5">
                  <span className="text-gray-400">Slippage Tolerance</span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 5].map((s) => (
                      <button
                        key={s}
                        onClick={() => setSlippage(s)}
                        className={`px-2 py-0.5 rounded font-bold transition-all ${slippage === s ? "bg-brand-red text-white" : "bg-white/5 text-gray-400 hover:text-white"}`}
                      >
                        {s}%
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <span className="text-brand-red font-bold uppercase tracking-widest">Connect wallet to estimate fees</span>
            )}
          </div>
        )}

        <button
          disabled={
            !isConnected ||
            !amount ||
            parseFloat(amount) <= 0 ||
            isProcessing ||
            (mode === "bridge" && (isQuoteLoading || !fromTokenConfig.address || !bridgeRecipientConfig.address))
          }
          onClick={handleAction}
          className="w-full btn-primary flex items-center justify-center gap-2 group"
        >
          {isProcessing ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : !isConnected ? (
            "Connect Wallet"
          ) : chainId !== fromChain.id ? (
            "Switch Network"
          ) : mode === "bridge" ? (
            <>
              Bridge PDPD
              <ArrowRightLeft className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </>
          ) : mode === "transfer" ? (
            "Transfer Tokens"
          ) : (
            "Confirm Burn"
          )}
        </button>

        {processError && (
          <div className="mt-4 p-4 bg-brand-red/10 border border-brand-red/20 rounded-xl text-xs text-brand-red animate-shake">
            <div className="font-bold uppercase mb-1">Execution Failed</div>
            {processError}
          </div>
        )}
      </div>

      <div className="flex-1 max-w-sm w-full space-y-6">
        <div className="glass-card p-6">
          <div className="flex items-center gap-2 mb-6">
            <History className="w-5 h-5 text-brand-red" />
            <h3 className="font-bold text-sm uppercase tracking-wider">Session Activity</h3>
          </div>

          <div className="space-y-4">
            <AnimatePresence initial={false}>
              {history.length > 0 ? (
                history.map((item) => (
                  <motion.div
                    key={item.tx}
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="bg-white/5 p-3 rounded-xl border border-white/5 text-[10px]"
                  >
                    <div className="flex justify-between mb-1">
                      <span className="font-bold text-brand-red lowercase">{item.type}</span>
                      <span className="text-gray-500">{new Date(item.date).toLocaleTimeString()}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-gray-400">{item.amt} PDPD</span>
                      <div className="flex items-center gap-2">
                        <span className="text-[9px] text-gray-500 italic">
                          {item.type === "Bridge" ? `${item.from} → ${item.to}` : item.type === "Transfer" ? `To ${item.to}` : "Removed"}
                        </span>
                        <a
                          href={item.type === "Bridge" ? `https://layerzeroscan.com/tx/${item.tx}` : `https://${item.from === "Ethereum" ? "etherscan.io" : "bscscan.com"}/tx/${item.tx}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1 hover:bg-brand-red/10 rounded transition-colors"
                          title="View on Explorer"
                        >
                          <ExternalLink className="w-3 h-3 text-brand-red opacity-50 hover:opacity-100" />
                        </a>
                      </div>
                    </div>
                  </motion.div>
                ))
              ) : (
                <div className="text-center py-8 text-gray-600 text-[10px] italic">
                  Waiting for your first transaction...
                </div>
              )}
            </AnimatePresence>
          </div>
        </div>

        <div className="bg-brand-red/10 border border-brand-red/20 rounded-2xl p-6 relative overflow-hidden">
          <div className="relative z-10">
            <h3 className="font-bold text-sm uppercase mb-2">Protocol Stats</h3>
            <div className="space-y-2 mt-4">
              <div className="flex justify-between text-[10px]">
                <span className="text-gray-500">Security Standard</span>
                <span className="text-brand-red font-bold">LayerZero V2</span>
              </div>
              <div className="flex justify-between text-[10px]">
                <span className="text-gray-500">Messaging Hub</span>
                <span className="text-brand-red font-bold">OApp Protocol</span>
              </div>
              <div className="flex justify-between text-[10px]">
                <span className="text-gray-500">Network Status</span>
                <span className="text-green-500 font-bold">Synced</span>
              </div>
            </div>
          </div>
          <div className="absolute top-0 right-0 p-4 opacity-10">
            <Shield className="w-16 h-16 text-brand-red" />
          </div>
        </div>
      </div>
    </div>
  );
}
