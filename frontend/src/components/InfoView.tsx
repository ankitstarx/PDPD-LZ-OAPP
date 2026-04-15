import { useState } from "react";
import { useAccount, useReadContract, useWriteContract } from "wagmi";
import { parseEther, formatEther, zeroAddress } from "viem";
import { Flame, ExternalLink, ShieldCheck, Database, Loader2 } from "lucide-react";
import { PDPD_ABI, ETHEREUM_ADDRESS, BSC_ADDRESS } from "../constants";

export function InfoView() {
  const { address, chainId } = useAccount();
  const { writeContractAsync } = useWriteContract();
  
  const [burnAmount, setBurnAmount] = useState("");
  const [isPending, setIsPending] = useState(false);
  
  const [checkAddress, setCheckAddress] = useState("");
  const isValidCheckAddress = /^0x[0-9a-fA-F]{40}$/.test(checkAddress);

  const currentContract = chainId === 56 ? BSC_ADDRESS : ETHEREUM_ADDRESS;

  const { data: totalSupply } = useReadContract({
    address: currentContract as `0x${string}`,
    abi: PDPD_ABI,
    functionName: "totalSupply",
  });

  const { data: balanceData } = useReadContract({
    address: currentContract as `0x${string}`,
    abi: PDPD_ABI,
    functionName: "balanceOf",
    args: [address || zeroAddress],
  });

  const { data: isBlacklisted, isLoading: checkingBlacklist } = useReadContract({
    address: currentContract as `0x${string}`,
    abi: PDPD_ABI,
    functionName: "blacklisted",
    args: isValidCheckAddress ? [checkAddress as `0x${string}`] : undefined,
    query: { enabled: isValidCheckAddress },
  });

  const handleBurn = async () => {
    if (!burnAmount || !address) return;
    setIsPending(true);
    try {
      await writeContractAsync({
        address: currentContract as `0x${string}`,
        abi: PDPD_ABI,
        functionName: "burn",
        args: [parseEther(burnAmount)],
      });
      setBurnAmount("");
    } catch (e) {
      console.error("Burn failed", e);
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-2 gap-8 mb-20">
      
      {/* Token Stats */}
      <div className="space-y-6">
        <div className="glass-card p-8">
          <div className="flex items-center gap-3 mb-8">
            <Database className="text-brand-red w-6 h-6" />
            <h2 className="text-xl font-bold uppercase tracking-tight">Tokenomics</h2>
          </div>
          
          <div className="space-y-6">
            <div className="flex justify-between border-b border-white/5 pb-4">
              <span className="text-gray-500 uppercase text-xs font-bold">Token Name</span>
              <span className="text-sm font-bold uppercase tracking-widest text-brand-red">Peggy DeadPool Dog</span>
            </div>
            <div className="flex justify-between border-b border-white/5 pb-4">
              <span className="text-gray-500 uppercase text-xs font-bold">Standard</span>
              <span className="text-sm font-bold uppercase tracking-widest">OFT V2 (EVM)</span>
            </div>
            <div className="flex justify-between border-b border-white/5 pb-4">
              <span className="text-gray-500 uppercase text-xs font-bold">Symbol</span>
              <span className="text-sm font-bold uppercase tracking-widest">PDPDt</span>
            </div>
            <div className="flex justify-between border-b border-white/5 pb-4">
              <span className="text-gray-500 uppercase text-xs font-bold">Total Supply</span>
              <span className="text-sm font-bold">
                {totalSupply ? parseFloat(formatEther(totalSupply as bigint)).toLocaleString() : "0.00"} PDPD
              </span>
            </div>
            <div className="flex justify-between bg-white/5 p-4 rounded-xl">
              <span className="text-gray-400 uppercase text-[10px] font-bold">Explorer</span>
              <a 
                href={chainId === 56 ? "https://bscscan.com/address/" + BSC_ADDRESS : "https://etherscan.io/address/" + ETHEREUM_ADDRESS}
                target="_blank"
                className="text-brand-red transition-all flex items-center gap-1 text-xs hover:gap-2"
              >
                View Contract <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>

        <div className="p-8 bg-brand-red/5 border border-brand-red/10 rounded-2xl flex items-center gap-6">
          <ShieldCheck className="w-12 h-12 text-brand-red flex-shrink-0" />
          <div className="space-y-1">
            <h3 className="font-bold text-sm uppercase">Secure Infrastructure</h3>
            <p className="text-[10px] text-gray-500 leading-relaxed italic">
              Powered by LayerZero. End-to-end encryption of messages and cryptographically secure cross-chain execution.
            </p>
          </div>
        </div>

        {/* Blacklist Checker */}
        <div className="glass-card p-8">
          <div className="flex items-center gap-3 mb-6">
            <ShieldCheck className="text-brand-red w-6 h-6" />
            <h2 className="text-xl font-bold uppercase tracking-tight">Compliance Check</h2>
          </div>
          <p className="text-[10px] text-gray-500 mb-6 leading-relaxed">
            Verify if a wallet address is currently restricted from transferring tokens on this network. Restrictions are synchronized cross-chain.
          </p>
          <div className="space-y-4">
            <input 
              type="text"
              placeholder="Paste Address 0x..."
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-xs outline-none font-mono"
              value={checkAddress}
              onChange={(e) => setCheckAddress(e.target.value)}
            />
            {checkAddress.length > 0 && !isValidCheckAddress && (
              <span className="text-[10px] text-brand-red font-bold uppercase block px-1">Invalid address format</span>
            )}
            
            {isValidCheckAddress && (
              <div className={`p-4 rounded-xl border flex items-center justify-between ${isBlacklisted ? "bg-brand-red/10 border-brand-red/20" : "bg-green-500/10 border-green-500/20"}`}>
                <span className="text-[10px] uppercase font-bold text-gray-400">Status</span>
                {checkingBlacklist ? (
                  <Loader2 className="w-4 h-4 animate-spin text-gray-400" />
                ) : isBlacklisted ? (
                  <span className="text-xs font-bold uppercase tracking-widest text-brand-red">RESTRICTED</span>
                ) : (
                  <span className="text-xs font-bold uppercase tracking-widest text-green-500">ACTIVELY CLEARED</span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Burn Controls */}
      <div className="glass-card p-8 flex flex-col justify-between">
        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <Flame className="text-brand-red w-6 h-6" />
            <h2 className="text-xl font-bold uppercase tracking-tight text-white">Burn Portal</h2>
          </div>
          <p className="text-xs text-gray-400 leading-relaxed">
            Permanently remove PDPDt tokens from circulation on the currently connected network. 
            Burned tokens cannot be recovered and will reduce the total supply.
          </p>
          
          <div className="p-4 bg-white/5 border border-white/5 rounded-xl border-brand-red/10">
            <div className="flex justify-between text-[10px] font-bold text-gray-500 uppercase mb-3">
              <span>Your Tokens</span>
              <span>{balanceData ? parseFloat(formatEther(balanceData as bigint)).toFixed(4) : "0.0000"} PDPDt</span>
            </div>
            <div className="relative">
              <input 
                type="number"
                placeholder="0.00"
                className="w-full bg-transparent border-b border-white/10 py-2 outline-none text-2xl font-bold tracking-tighter"
                value={burnAmount}
                onChange={(e) => setBurnAmount(e.target.value)}
              />
              <button 
                onClick={() => setBurnAmount(balanceData ? formatEther(balanceData as bigint) : "0")}
                className="absolute right-0 top-1/2 -translate-y-1/2 text-[10px] bg-brand-red px-2 py-1 rounded text-white font-bold"
              >
                MAX
              </button>
            </div>
          </div>
        </div>

        <button 
          disabled={isPending || !burnAmount || parseFloat(burnAmount) <= 0}
          onClick={handleBurn}
          className="mt-12 w-full bg-white/5 hover:bg-brand-red/20 border border-white/10 hover:border-brand-red/50 text-xs font-black uppercase py-4 rounded-xl flex items-center justify-center gap-3 transition-all disabled:opacity-50"
        >
          {isPending ? <Loader2 className="w-5 h-5 animate-spin" /> : <>Initiate Destruction <Flame className="w-4 h-4" /></>}
        </button>
      </div>

    </div>
  );
}
