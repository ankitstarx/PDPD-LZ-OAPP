import { useState } from "react";
import { useAccount, usePublicClient, useReadContract, useWriteContract, useBalance } from "wagmi";
import { formatEther, parseEther } from "viem";
import {
  Shield, Pause, Play, Loader2, Coins, Download, Lock, Globe,
  AlertCircle, CheckCircle2, Activity
} from "lucide-react";
import { PDPD_ABI, ETHEREUM_ADDRESS, BSC_ADDRESS } from "../constants";

function isValidAddress(addr: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(addr);
}

/** Human-readable labels for each custom Solidity error in the contract. */
const CONTRACT_ERROR_LABELS: Record<string, string> = {
  NoPeers:                    "No peer chains are registered. Wire peers first.",
  TooManyPeers:               "Max peer limit (5) already reached.",
  AlreadyBlacklisted:         "This address is already restricted.",
  NotBlacklisted:             "This address is not currently restricted.",
  OwnerCannotBeBlacklisted:   "The contract owner cannot be restricted.",
  ZeroAddress:                "Address cannot be the zero address (0x000...000).",
  ZeroAmount:                 "Amount / fee must be greater than zero.",
  InsufficientFee:            "The sent ETH/BNB is less than the LayerZero fee required.",
  UntrustedSource:            "Message received from an unknown / untrusted peer.",
  ReplayedMessage:            "This admin message has already been executed.",
  BadAdminMsg:                "Malformed admin message payload.",
  SenderBlacklisted:          "The sender address is currently restricted.",
  RecipientBlacklisted:       "The recipient address is currently restricted.",
  MessageNotFound:            "Message not found.",
};

/**
 * Extracts a human-readable error message from a viem / wagmi contract error.
 *
 * Viem wraps custom Solidity errors in a 3-level chain:
 *   TransactionExecutionError
 *     └─ cause: ContractFunctionExecutionError
 *          └─ cause: ContractFunctionRevertedError
 *                 └─ data.errorName  ("NoPeers", "AlreadyBlacklisted", …)
 */
function parseContractError(e: unknown): string {
  if (!e) return "Unknown error";
  const err = e as any;

  // Walk the cause chain up to 4 levels deep looking for a revert error name.
  let cursor = err;
  for (let i = 0; i < 4; i++) {
    const name: string | undefined =
      cursor?.data?.errorName ??        // ContractFunctionRevertedError
      cursor?.cause?.data?.errorName;   // one level up
    if (name) {
      return CONTRACT_ERROR_LABELS[name] ?? `Contract error: ${name}`;
    }
    // require()-style reverts surface a plain "reason" string
    if (cursor?.reason) return cursor.reason;
    cursor = cursor?.cause;
    if (!cursor) break;
  }

  // Fallback: viem's pre-formatted short message is usually the best human text
  return (
    err?.shortMessage ??
    err?.cause?.shortMessage ??
    err?.message ??
    "Transaction failed."
  );
}

type FeeState = { value: bigint | null; loading: boolean; error: string | null };
const emptyFee = (): FeeState => ({ value: null, loading: false, error: null });

export function AdminView() {
  const { address, chainId } = useAccount();
  const { writeContractAsync } = useWriteContract();
  const publicClient = usePublicClient();
  const { data: balance } = useBalance({ address });

  const isSupportedChain = chainId === 56 || chainId === 1;

  // ── form states ─────────────────────────────────────────────────────────────
  const [mintAddress, setMintAddress]       = useState("");
  const [mintAmount, setMintAmount]         = useState("");
  const [blacklistAddress, setBlacklistAddress] = useState("");
  const [peerEid, setPeerEid]               = useState("");
  const [peerAddress, setPeerAddress]       = useState("");
  const [enforcedOptionsEid, setEnforcedOptionsEid]         = useState("");
  const [enforcedOptionsMsgType, setEnforcedOptionsMsgType] = useState("1");
  const [enforcedOptionsBytes, setEnforcedOptionsBytes]     = useState("");
  const [newOwnerAddress, setNewOwnerAddress] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [isPending, setIsPending]           = useState(false);
  const [isGlobal, setIsGlobal]             = useState(true);
  const [txError, setTxError]               = useState<string | null>(null);
  const [lzTxHash, setLzTxHash]             = useState<string | null>(null);

  // ── on-demand fee states (fetch-on-click) ───────────────────────────────────
  const [pauseFeeState, setPauseFeeState]           = useState<FeeState>(emptyFee());
  const [unpauseFeeState, setUnpauseFeeState]       = useState<FeeState>(emptyFee());
  const [blacklistFeeState, setBlacklistFeeState]   = useState<FeeState>(emptyFee());
  const [unblacklistFeeState, setUnblacklistFeeState] = useState<FeeState>(emptyFee());

  const currentContract = (chainId === 56 ? BSC_ADDRESS : ETHEREUM_ADDRESS) as `0x${string}`;

  const { data: owner, isLoading: isOwnerLoading } = useReadContract({ address: currentContract, abi: PDPD_ABI, functionName: "owner" });
  const { data: isPaused, refetch: refetchPaused } = useReadContract({ address: currentContract, abi: PDPD_ABI, functionName: "paused" });
  const { data: peers }    = useReadContract({ address: currentContract, abi: PDPD_ABI, functionName: "getPeers" });
  const { data: isTargetBlacklisted, refetch: refetchBlacklisted } = useReadContract({
    address: currentContract,
    abi: PDPD_ABI,
    functionName: "blacklisted",
    args: isValidAddress(blacklistAddress) ? [blacklistAddress as `0x${string}`] : undefined,
    query: { enabled: isValidAddress(blacklistAddress) }
  });

  const isOwner = address && owner && address.toLowerCase() === (owner as string).toLowerCase();
  const peerCount = Array.isArray(peers) ? peers.length : 0;

  // ── handlers ─────────────────────────────────────────────────────────────────
  const handlePause = async (pauseAction: boolean) => {
    setTxError(null);
    setIsPending(true);
    try {
      if (isGlobal) {
        // Auto-fetch the fee right now — no pre-click required
        const feeSetterFn = pauseAction ? setPauseFeeState : setUnpauseFeeState;
        const feeGetter   = pauseAction ? "getPauseFee" : "getUnpauseFee";
        feeSetterFn({ value: null, loading: true, error: null });

        let liveFee: bigint;
        try {
          liveFee = await publicClient!.readContract({
            address: currentContract,
            abi: PDPD_ABI,
            functionName: feeGetter,
          }) as bigint;
          feeSetterFn({ value: liveFee, loading: false, error: null });
        } catch (feeErr: any) {
          const msg = feeErr?.shortMessage || feeErr?.message || "Fee fetch failed";
          feeSetterFn({ value: null, loading: false, error: msg });
          setTxError(`Failed to fetch fee from ${feeGetter}(): ${msg}`);
          setIsPending(false);
          return;
        }

        const value = liveFee * 150n / 100n; // 50 % buffer — excess refunded by contract

        // Check balance before sending
        if (balance && balance.value < value) {
          setIsPending(false);
          setTxError(`Insufficient balance. You need approx ${formatEther(value)} ${balance.symbol} (including LZ fee buffer), but have ${formatEther(balance.value)} ${balance.symbol}.`);
          return;
        }

        // Guard: fee === 0 means no peers are registered → contract will revert NoPeers()
        if (liveFee === 0n || peerCount === 0) {
          feeSetterFn({ value: null, loading: false, error: "Fee is 0 — no peer chains registered." });
          setTxError("No peer chains are registered on this contract. Switch to LOCAL mode or add a peer first.");
          setIsPending(false);
          return;
        }

        // pause() / unpause() take NO function arguments — only msg.value.
        // Gas is capped at 5M: each _lzSend() per peer costs ~200k–300k,
        // so 5 peers ≈ 1.5M max — well under the 16,777,216 block gas cap.
        // The estimator overshoots to ~21M without this cap.
        const txHash = await writeContractAsync({
          address: currentContract,
          abi: PDPD_ABI,
          functionName: pauseAction ? "pause" : "unpause",
          args: [],
          value,
          gas: BigInt(5_000_000),
        });
        setLzTxHash(txHash);
      } else {
        // LOCAL — no fee required
        setLzTxHash(null);
        await writeContractAsync({
          address: currentContract,
          abi: PDPD_ABI,
          functionName: pauseAction ? "emergencyPause" : "emergencyUnpause",
        });
      }
      await refetchPaused();
      setPauseFeeState(emptyFee());
      setUnpauseFeeState(emptyFee());
    } catch (e) {
      console.error(e);
      setTxError(parseContractError(e));
    } finally {
      setIsPending(false);
    }
  };

  const handleBlacklist = async (add: boolean) => {
    if (!blacklistAddress || !isValidAddress(blacklistAddress)) {
      setTxError("Invalid address: must be a 20-byte hex address (0x...).");
      return;
    }
    setTxError(null);
    setIsPending(true);
    try {
      // Auto-fetch the fee on click
      const feeGetter   = add ? "getBlacklistFee" : "getUnblacklistFee";
      const feeSetterFn = add ? setBlacklistFeeState : setUnblacklistFeeState;
      feeSetterFn({ value: null, loading: true, error: null });

      let liveFee: bigint;
      try {
        liveFee = await publicClient!.readContract({
          address: currentContract,
          abi: PDPD_ABI,
          functionName: feeGetter,
          args: [blacklistAddress as `0x${string}`],
        }) as bigint;
        feeSetterFn({ value: liveFee, loading: false, error: null });
      } catch (feeErr: any) {
        const msg = feeErr?.shortMessage || feeErr?.message || "Fee fetch failed";
        feeSetterFn({ value: null, loading: false, error: msg });
        setTxError(`Failed to fetch fee from ${feeGetter}(): ${msg}`);
        setIsPending(false);
        return;
      }

      // Guard: fee === 0 means no peers → contract reverts NoPeers()
      if (liveFee === 0n) {
        const setter = add ? setBlacklistFeeState : setUnblacklistFeeState;
        setter({ value: null, loading: false, error: "Fee is 0 — no peer chains registered." });
        setTxError("No peer chains are registered. Add peers first before using the global blacklist.");
        setIsPending(false);
        return;
      }

      const value = liveFee * 150n / 100n; // 50% buffer

      if (balance && balance.value < value) {
        setIsPending(false);
        setTxError(`Insufficient balance. Approx ${formatEther(value)} ${balance.symbol} required.`);
        return;
      }

      // blacklist(address) / unblacklist(address) — one address arg + msg.value
      // gas is intentionally NOT set — let the wallet estimate it.
      const txHash = await writeContractAsync({
        address: currentContract,
        abi: PDPD_ABI,
        functionName: add ? "blacklist" : "unblacklist",
        args: [blacklistAddress as `0x${string}`],
        value,
      });
      setLzTxHash(txHash);
      setBlacklistAddress("");
      await refetchBlacklisted();
      setBlacklistFeeState(emptyFee());
      setUnblacklistFeeState(emptyFee());
    } catch (e) {
      console.error(e);
      setTxError(parseContractError(e));
    } finally {
      setIsPending(false);
    }
  };

  const handleSetPeer = async () => {
    if (!peerEid || !peerAddress) return;
    const eid = Number(peerEid);
    if (!Number.isInteger(eid) || eid <= 0) { setTxError("Invalid EID."); return; }
    const isAddr  = isValidAddress(peerAddress);
    const isBytes = /^0x[0-9a-fA-F]{64}$/.test(peerAddress);
    if (!isAddr && !isBytes) { setTxError("Peer address must be 20 or 32-byte hex."); return; }
    setTxError(null); setIsPending(true);
    try {
      const padded = isAddr
        ? ("0x000000000000000000000000" + peerAddress.slice(2)) as `0x${string}`
        : peerAddress as `0x${string}`;
      await writeContractAsync({ address: currentContract, abi: PDPD_ABI, functionName: "setPeer", args: [eid, padded] });
      setPeerEid(""); setPeerAddress("");
    } catch (e) {
      setTxError(e instanceof Error ? e.message : "Transaction failed.");
    } finally { setIsPending(false); }
  };

  const handleMint = async () => {
    if (!mintAddress || !mintAmount) return;
    if (!isValidAddress(mintAddress)) { setTxError("Invalid recipient address."); return; }
    if (isNaN(parseFloat(mintAmount)) || parseFloat(mintAmount) <= 0) { setTxError("Invalid amount."); return; }
    setTxError(null); setIsPending(true);
    try {
      await writeContractAsync({ address: currentContract, abi: PDPD_ABI, functionName: "mint", args: [mintAddress as `0x${string}`, parseEther(mintAmount)] });
      setMintAddress(""); setMintAmount("");
    } catch (e) {
      setTxError(e instanceof Error ? e.message : "Transaction failed.");
    } finally { setIsPending(false); }
  };

  const handleWithdraw = async () => {
    if (!withdrawAmount || isNaN(parseFloat(withdrawAmount)) || parseFloat(withdrawAmount) <= 0) {
      setTxError("Invalid withdraw amount."); return;
    }
    setTxError(null); setIsPending(true);
    try {
      await writeContractAsync({ address: currentContract, abi: PDPD_ABI, functionName: "withdrawNative", args: [address as `0x${string}`, parseEther(withdrawAmount)] });
      setWithdrawAmount("");
    } catch (e) {
      setTxError(e instanceof Error ? e.message : "Transaction failed.");
    } finally { setIsPending(false); }
  };

  const handleSetEnforcedOptions = async () => {
    if (!enforcedOptionsEid || !enforcedOptionsBytes) return;
    setTxError(null); setIsPending(true);
    try {
      await writeContractAsync({
        address: currentContract, abi: PDPD_ABI, functionName: "setEnforcedOptions",
        args: [[{ eid: Number(enforcedOptionsEid), msgType: Number(enforcedOptionsMsgType), options: enforcedOptionsBytes as `0x${string}` }]],
      });
      setEnforcedOptionsBytes("");
    } catch (e) {
      setTxError(e instanceof Error ? e.message : "Transaction failed.");
    } finally { setIsPending(false); }
  };

  const handleTransferOwnership = async () => {
    if (!newOwnerAddress || !isValidAddress(newOwnerAddress)) { setTxError("Invalid new owner address."); return; }
    setTxError(null); setIsPending(true);
    try {
      await writeContractAsync({ address: currentContract, abi: PDPD_ABI, functionName: "transferOwnership", args: [newOwnerAddress as `0x${string}`] });
      setNewOwnerAddress("");
    } catch (e) {
      setTxError(e instanceof Error ? e.message : "Transaction failed.");
    } finally { setIsPending(false); }
  };

  // ── helpers ──────────────────────────────────────────────────────────────────
  const FeeDisplay = ({ state, label }: { state: FeeState; label: string }) => {
    if (state.loading) return <span className="text-[9px] text-gray-400 flex items-center gap-1"><Loader2 className="w-2.5 h-2.5 animate-spin" /> Fetching…</span>;
    if (state.error)   return <span className="text-[9px] text-brand-red flex items-center gap-1"><AlertCircle className="w-2.5 h-2.5" /> {state.error}</span>;
    if (state.value !== null) return <span className="text-[9px] text-green-400 flex items-center gap-1"><CheckCircle2 className="w-2.5 h-2.5" /> {label}: {formatEther(state.value)} {chainId === 56 ? "BNB" : "ETH"} (+50% buffer, excess refunded)</span>;
    return null;
  };

  // ── loading / access denied ──────────────────────────────────────────────────
  if (isOwnerLoading) {
    return (
      <div className="max-w-md w-full glass-card p-12 flex flex-col items-center justify-center space-y-4">
        <Loader2 className="w-12 h-12 text-brand-red animate-spin" />
        <p className="text-gray-500 text-sm animate-pulse">Verifying Admin Identity...</p>
      </div>
    );
  }

  if (!isOwner) {
    return (
      <div className="max-w-md w-full glass-card p-12 flex flex-col items-center text-center space-y-6 border-brand-red/10">
        <div className="bg-brand-red/10 p-6 rounded-full"><Lock className="w-12 h-12 text-brand-red" /></div>
        <div className="space-y-2">
          <h2 className="text-2xl font-bold uppercase tracking-widest text-brand-red">Access Denied</h2>
          <p className="text-gray-500 text-sm">Only the contract owner can access the PDPD Governance tools. Connect with the registered owner wallet.</p>
        </div>
        <div className="space-y-2 w-full">
          <div className="p-3 bg-white/5 rounded-xl border border-white/5 w-full text-[10px] font-mono text-gray-400 break-all text-left">
            <span className="text-brand-red font-bold uppercase block mb-1">Contract Owner:</span>
            {owner ? (owner as string) : "Unable to fetch owner"}
          </div>
          <div className="p-3 bg-white/5 rounded-xl border border-white/5 w-full text-[10px] font-mono text-gray-400 break-all text-left">
            <span className="text-gray-500 font-bold uppercase block mb-1">Your Address:</span>
            {address ? address : "Wallet not connected"}
          </div>
        </div>
      </div>
    );
  }

  // ── main admin UI ────────────────────────────────────────────────────────────
  return (
    <div className="max-w-5xl w-full grid grid-cols-1 md:grid-cols-3 gap-6 mb-20 animate-fade-in">

      {/* Network Warning */}
      {!isSupportedChain && (
        <div className="md:col-span-3 p-4 bg-brand-red/10 border border-brand-red/20 rounded-xl text-xs text-brand-red flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            <span><span className="font-bold">Wrong Network:</span> Please switch your wallet to Ethereum or BSC Mainnet.</span>
          </div>
        </div>
      )}

      {/* Error Banner */}
      {txError && (
        <div className="md:col-span-3 p-4 bg-brand-red/10 border border-brand-red/20 rounded-xl text-xs text-brand-red flex items-start justify-between gap-4">
          <div><span className="font-bold uppercase block mb-1">Error</span>{txError}</div>
          <button onClick={() => setTxError(null)} className="text-brand-red/60 hover:text-brand-red font-bold shrink-0">✕</button>
        </div>
      )}

      {/* LZ Propagation Notice */}
      {lzTxHash && (
        <div className="md:col-span-3 p-4 bg-blue-500/10 border border-blue-500/20 rounded-xl text-xs text-blue-300 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <span className="font-bold uppercase block">Cross-Chain Message Sent</span>
            <p className="text-blue-400/80 leading-relaxed">
              This chain was updated instantly. Peer chains will be updated once the LayerZero message is verified and executed — typically <span className="font-semibold text-blue-300">2–5 min on mainnet</span>. Do not retry.
            </p>
            <a
              href={`https://layerzeroscan.com/tx/${lzTxHash}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block mt-1 text-[10px] font-mono text-blue-400 underline underline-offset-2 hover:text-blue-200 break-all"
            >
              Track on LayerZero Scan ↗
            </a>
          </div>
          <button onClick={() => setLzTxHash(null)} className="text-blue-400/60 hover:text-blue-300 font-bold shrink-0">✕</button>
        </div>
      )}

      {/* Contract info bar */}
      <div className="md:col-span-3 glass-card p-3 flex items-center justify-between text-[9px] font-mono text-gray-500 border-white/5">
        <span>Contract: <span className="text-gray-300">{currentContract}</span></span>
        <span className="flex items-center gap-2">
          Peers: <span className="text-brand-red font-bold">{peerCount}</span>
          <span className={`px-2 py-0.5 rounded text-[8px] font-bold uppercase ${isPaused ? "bg-brand-red/20 text-brand-red" : "bg-green-500/20 text-green-400"}`}>
            {isPaused ? "PAUSED" : "ACTIVE"}
          </span>
        </span>
      </div>

      {/* Broadcast Mode Toggle */}
      <div className="md:col-span-3 glass-card p-4 flex items-center justify-between border-brand-red/30">
        <div className="flex items-center gap-3">
          <Globe className="w-4 h-4 text-brand-red" />
          <span className="text-[10px] font-bold uppercase tracking-widest">Broadcast Mode</span>
          <span className="text-[9px] text-gray-500">
            {isGlobal ? `Broadcasts to all ${peerCount} peer chain(s)` : "Local chain only — no LZ fee required"}
          </span>
        </div>
        <div className="flex bg-white/5 p-1 rounded-xl">
          <button onClick={() => setIsGlobal(true)}  className={`px-4 py-1.5 rounded-lg text-[10px] font-bold transition-all ${isGlobal  ? "bg-brand-red text-white" : "text-gray-500"}`}>GLOBAL</button>
          <button onClick={() => setIsGlobal(false)} className={`px-4 py-1.5 rounded-lg text-[10px] font-bold transition-all ${!isGlobal ? "bg-brand-red text-white" : "text-gray-500"}`}>LOCAL</button>
        </div>
      </div>

      {/* ── System Freeze ─────────────────────────────────────────────────────── */}
      <div className="glass-card p-6 flex flex-col justify-between border-blue-500/10">
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            {isPaused ? <Play className="text-green-400 w-5 h-5" /> : <Pause className="text-brand-red w-5 h-5" />}
            <h3 className="font-bold uppercase text-xs">System Freeze</h3>
          </div>
          <p className="text-[10px] text-gray-500 leading-relaxed">
            {isGlobal ? `Halt transfers on this chain + all ${peerCount} peer(s). Requires LZ fee.` : "Halt this chain only. No fee required."}
          </p>

          {/* Auto-fee info strip — shown in GLOBAL mode */}
          {isGlobal && (
            <div className="bg-white/3 border border-white/5 rounded-xl p-3 space-y-1.5">
              <p className="text-[9px] text-gray-500 flex items-center gap-1.5">
                <Activity className="w-2.5 h-2.5 text-brand-red shrink-0" />
                LZ fee is estimated automatically when you click PAUSE or UNPAUSE — no manual step needed.
              </p>

              {/* Live fee feedback while tx is in progress */}
              {(pauseFeeState.loading || pauseFeeState.value !== null || pauseFeeState.error) && (
                <div className="pt-1 border-t border-white/5">
                  <span className="text-[9px] text-gray-500 uppercase tracking-wide block mb-1">Pause Fee</span>
                  <FeeDisplay state={pauseFeeState} label="Pause fee" />
                </div>
              )}
              {(unpauseFeeState.loading || unpauseFeeState.value !== null || unpauseFeeState.error) && (
                <div className="pt-1 border-t border-white/5">
                  <span className="text-[9px] text-gray-500 uppercase tracking-wide block mb-1">Unpause Fee</span>
                  <FeeDisplay state={unpauseFeeState} label="Unpause fee" />
                </div>
              )}

              {peerCount === 0 && (
                <p className="text-[9px] text-yellow-400 flex items-center gap-1 pt-1 border-t border-white/5">
                  <AlertCircle className="w-2.5 h-2.5" /> No peers registered — use LOCAL mode instead.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="mt-6 flex gap-2">
          <button
            onClick={() => handlePause(true)}
            disabled={isPending || !!isPaused || (isGlobal && peerCount === 0)}
            title={isGlobal && peerCount === 0 ? "No peer chains registered — switch to LOCAL mode" : undefined}
            className="flex-1 bg-brand-red text-white text-[10px] font-bold py-3 rounded-xl hover:opacity-90 transition-all disabled:opacity-30 flex items-center justify-center gap-2"
          >
            {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Pause className="w-3.5 h-3.5" /> PAUSE</>}
          </button>
          <button
            onClick={() => handlePause(false)}
            disabled={isPending || !isPaused || (isGlobal && peerCount === 0)}
            title={isGlobal && peerCount === 0 ? "No peer chains registered — switch to LOCAL mode" : undefined}
            className="flex-1 bg-green-500/10 border border-green-500/20 text-green-400 text-[10px] font-bold py-3 rounded-xl hover:bg-green-500/20 transition-all disabled:opacity-30 flex items-center justify-center gap-2"
          >
            {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Play className="w-3.5 h-3.5" /> UNPAUSE</>}
          </button>
        </div>
      </div>

      {/* ── Governance Shield (Blacklist) ─────────────────────────────────────── */}
      <div className="glass-card p-6 border-brand-red/10">
        <div className="flex items-center gap-3 mb-4 font-bold uppercase text-xs">
          <Shield className="text-brand-red w-5 h-5" />
          Governance Shield
        </div>

        <div className="space-y-3">
          <p className="text-[10px] text-gray-500">Always broadcast to all peers. Paste target address, fetch fee, then restrict/restore.</p>

          {/* Address input + inline fetch buttons */}
          <div className="space-y-1">
            <span className="text-[9px] font-bold text-gray-500 uppercase">Target Address</span>
            <input
              value={blacklistAddress}
              onChange={(e) => {
                setBlacklistAddress(e.target.value);
                setBlacklistFeeState(emptyFee());
                setUnblacklistFeeState(emptyFee());
              }}
              placeholder="0x..."
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-[10px] outline-none font-mono"
            />
          </div>

          {/* Auto-fee info strip — shown once a valid address is entered */}
          {isValidAddress(blacklistAddress) && (
            <div className="bg-white/3 border border-white/5 rounded-xl p-3 space-y-1.5 animate-in fade-in duration-200">
              <p className="text-[9px] text-gray-500 flex items-center gap-1.5">
                <Activity className="w-2.5 h-2.5 text-brand-red shrink-0" />
                LZ fee is estimated automatically when you click RESTRICT or RESTORE — no manual step needed.
              </p>

              <div className="pt-2 border-t border-white/5 flex items-center justify-between">
                <span className="text-[9px] text-gray-500 uppercase tracking-wide">Current Status</span>
                <span className={`text-[9px] font-bold uppercase ${isTargetBlacklisted ? "text-brand-red" : "text-green-400"}`}>
                  {isTargetBlacklisted ? "RESTRICTED" : "UNRESTRICTED"}
                </span>
              </div>

              {/* Live fee feedback while tx is in progress */}
              {(blacklistFeeState.loading || blacklistFeeState.value !== null || blacklistFeeState.error) && (
                <div className="pt-1 border-t border-white/5">
                  <span className="text-[9px] text-gray-500 uppercase tracking-wide block mb-1">Restrict Fee</span>
                  <FeeDisplay state={blacklistFeeState} label="Restrict fee" />
                </div>
              )}
              {(unblacklistFeeState.loading || unblacklistFeeState.value !== null || unblacklistFeeState.error) && (
                <div className="pt-1 border-t border-white/5">
                  <span className="text-[9px] text-gray-500 uppercase tracking-wide block mb-1">Restore Fee</span>
                  <FeeDisplay state={unblacklistFeeState} label="Restore fee" />
                </div>
              )}
            </div>
          )}

          {peerCount === 0 && (
            <p className="text-[9px] text-yellow-400 flex items-center gap-1">
              <AlertCircle className="w-2.5 h-2.5 shrink-0" />
              Blacklist requires at least 1 peer chain to be registered. Wire peers first.
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <button
              onClick={() => handleBlacklist(true)}
              disabled={isPending || !isValidAddress(blacklistAddress) || peerCount === 0}
              title={peerCount === 0 ? "No peer chains registered — wire peers first" : undefined}
              className="flex-1 bg-brand-red text-white text-[10px] font-bold py-3 rounded-xl hover:opacity-90 transition-all disabled:opacity-30"
            >
              RESTRICT
            </button>
            <button
              onClick={() => handleBlacklist(false)}
              disabled={isPending || !isValidAddress(blacklistAddress) || peerCount === 0}
              title={peerCount === 0 ? "No peer chains registered — wire peers first" : undefined}
              className="flex-1 bg-white/5 text-gray-400 text-[10px] font-bold py-3 rounded-xl border border-white/10 hover:border-brand-red/50 transition-all disabled:opacity-30"
            >
              RESTORE
            </button>
          </div>
        </div>
      </div>

      {/* ── Mint Tokens ───────────────────────────────────────────────────────── */}
      <div className="glass-card p-6">
        <div className="flex items-center gap-3 mb-6 font-bold uppercase text-xs">
          <Coins className="text-brand-red w-5 h-5" />
          Mint Currency
        </div>
        <div className="space-y-4">
          <input value={mintAddress} onChange={(e) => setMintAddress(e.target.value)} placeholder="Recipient 0x..." className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-[10px] outline-none font-mono" />
          <input value={mintAmount}  onChange={(e) => setMintAmount(e.target.value)}  placeholder="Amount (e.g. 1000)" className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-[10px] outline-none" />
          <button disabled={isPending || !mintAddress || !mintAmount} onClick={handleMint} className="w-full bg-white/5 hover:bg-brand-red/10 border border-white/10 hover:border-brand-red/50 text-[10px] font-bold py-3 rounded-xl transition-all disabled:opacity-30">
            {isPending ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : "EXECUTE MINT"}
          </button>
        </div>
      </div>

      {/* ── Chain Mesh (Peer Config) ───────────────────────────────────────────── */}
      <div className="glass-card p-6">
        <div className="flex items-center gap-3 mb-4 font-bold uppercase text-xs">
          <Globe className="text-brand-red w-5 h-5" />
          Chain Mesh
        </div>
        <p className="text-[9px] text-gray-500 mb-4">Registered peers: <span className="text-brand-red font-bold">{peerCount}</span> — {Array.isArray(peers) ? (peers as number[]).join(", ") || "none" : "…"}</p>
        <div className="space-y-4">
          <input value={peerEid}     onChange={(e) => setPeerEid(e.target.value)}     placeholder="Dest EID (e.g. 40102)" className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-[10px] outline-none" />
          <input value={peerAddress} onChange={(e) => setPeerAddress(e.target.value)} placeholder="Peer address / bytes32" className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-[10px] outline-none font-mono" />
          <button disabled={isPending || !peerEid || !peerAddress} onClick={handleSetPeer} className="w-full bg-white/5 hover:bg-brand-red/10 border border-white/10 hover:border-brand-red/50 text-[10px] font-bold py-3 rounded-xl transition-all disabled:opacity-30">
            {isPending ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : "LINK NETWORK"}
          </button>
        </div>
      </div>

      {/* ── Enforced Gas Options ─────────────────────────────────────────────── */}
      <div className="glass-card p-6">
        <div className="flex items-center gap-3 mb-6 font-bold uppercase text-xs">
          <Shield className="text-brand-red w-5 h-5" />
          Enforced Gas
        </div>
        <div className="space-y-4">
          <input value={enforcedOptionsEid}   onChange={(e) => setEnforcedOptionsEid(e.target.value)}   placeholder="Dest EID" className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-[10px] outline-none font-mono" />
          <select value={enforcedOptionsMsgType} onChange={(e) => setEnforcedOptionsMsgType(e.target.value)} className="w-full bg-[#111] border border-white/10 rounded-xl px-4 py-2.5 text-[10px] outline-none text-gray-400">
            <option value="1">SEND (Type 1)</option>
            <option value="2">SEND_AND_CALL (Type 2)</option>
          </select>
          <input value={enforcedOptionsBytes} onChange={(e) => setEnforcedOptionsBytes(e.target.value)} placeholder="Options bytes (0x…)" className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-[10px] outline-none font-mono" />
          <button disabled={isPending || !enforcedOptionsEid || !enforcedOptionsBytes} onClick={handleSetEnforcedOptions} className="w-full bg-white/5 hover:bg-brand-red/10 border border-white/10 hover:border-brand-red/50 text-[10px] font-bold py-3 rounded-xl transition-all disabled:opacity-30">
            SET ENFORCED
          </button>
        </div>
      </div>

      {/* ── Native Liquidator ─────────────────────────────────────────────────── */}
      <div className="glass-card p-6 border-brand-red/5">
        <div className="flex items-center gap-3 mb-6 font-bold uppercase text-xs">
          <Download className="text-brand-red w-5 h-5" />
          Native Liquidator
        </div>
        <div className="space-y-4">
          <input value={withdrawAmount} onChange={(e) => setWithdrawAmount(e.target.value)} placeholder="Amount (ETH/BNB)" className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-[10px] outline-none" />
          <button onClick={handleWithdraw} disabled={isPending || !withdrawAmount} className="w-full bg-brand-red/10 border border-brand-red/20 text-brand-red text-[10px] font-bold py-3 rounded-xl hover:bg-brand-red/20 transition-all disabled:opacity-30">
            WITHDRAW NATIVE
          </button>
        </div>
      </div>

      {/* ── Governance Exit (Ownership Transfer) ─────────────────────────────── */}
      <div className="glass-card p-6 border-brand-red/10">
        <div className="flex items-center gap-3 mb-6 font-bold uppercase text-xs">
          <Lock className="text-brand-red w-5 h-5" />
          Governance Exit
        </div>
        <div className="space-y-4">
          <input value={newOwnerAddress} onChange={(e) => setNewOwnerAddress(e.target.value)} placeholder="New Owner Address 0x…" className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-[10px] outline-none font-mono" />
          <button onClick={handleTransferOwnership} disabled={isPending || !newOwnerAddress} className="w-full bg-brand-red text-white text-[10px] font-bold py-3 rounded-xl hover:opacity-90 transition-all disabled:opacity-30">
            TRANSFER OWNERSHIP
          </button>
          <p className="text-[8px] text-gray-500 text-center uppercase tracking-tighter">⚠ Warning: This action is irreversible.</p>
        </div>
      </div>

    </div>
  );
}
