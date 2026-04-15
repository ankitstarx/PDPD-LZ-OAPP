import { ConnectKitButton } from "connectkit";
import { Dog } from "lucide-react";

type NavbarProps = {
  activeTab: "bridge" | "admin" | "info";
  onTabChange: (tabId: "bridge" | "admin" | "info") => void;
  tabs: Array<{ id: "bridge" | "admin" | "info"; label: string }>;
};

export function Navbar({ activeTab, onTabChange, tabs }: NavbarProps) {
  return (
    <nav className="flex w-full max-w-7xl flex-col gap-4 px-4 py-6 md:flex-row md:items-center md:justify-between md:px-8">
      <div className="flex items-center gap-3">
        <div className="bg-brand-red p-2 rounded-lg">
          <Dog className="text-white w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold tracking-tight">PDPD <span className="text-brand-red">Bridge</span></h1>
      </div>

      <div className="flex flex-col gap-4 md:flex-row md:items-center md:gap-6">
        <div className="flex items-center gap-2 overflow-x-auto rounded-2xl border border-white/5 bg-white/5 p-1 text-sm font-medium text-gray-400">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`rounded-xl px-4 py-2 transition-colors ${
                activeTab === tab.id ? "bg-brand-red text-white" : "hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <ConnectKitButton />
      </div>
    </nav>
  );
}
