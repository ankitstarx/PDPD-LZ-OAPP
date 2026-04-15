import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { LayoutGrid, Shield, Info as InfoIcon, type LucideIcon } from "lucide-react";
import { Navbar } from "./components/Navbar";
import { BridgeView } from "./components/BridgeView";
import { AdminView } from "./components/AdminView";
import { InfoView } from "./components/InfoView";

type TabId = "bridge" | "admin" | "info";

type Tab = {
  id: TabId;
  label: string;
  icon: LucideIcon;
};

const tabs: Tab[] = [
  { id: "bridge", label: "Bridge", icon: LayoutGrid },
  { id: "admin", label: "Admin", icon: Shield },
  { id: "info", label: "Info", icon: InfoIcon },
];

function App() {
  const [activeTab, setActiveTab] = useState<TabId>("bridge");

  return (
    <div className="min-h-screen flex flex-col items-center">
      <Navbar activeTab={activeTab} onTabChange={setActiveTab} tabs={tabs} />
      
      <main className="flex-1 flex flex-col items-center p-4 w-full max-w-7xl">
        {/* Tab Navigation */}
        <div className="flex bg-white/5 p-1 rounded-2xl mb-12 border border-white/5">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold transition-all ${
                activeTab === tab.id 
                  ? "bg-brand-red text-white shadow-lg shadow-brand-red/20" 
                  : "text-gray-400 hover:text-white"
              }`}
            >
              <tab.icon className="w-4 h-4" />
              {tab.label}
            </button>
          ))}
        </div>

        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="w-full flex flex-col items-center"
        >
          <AnimatePresence mode="wait">
            {activeTab === "bridge" && (
              <motion.div
                key="bridge"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                className="w-full flex flex-col items-center"
              >
                <div className="text-center mb-12 space-y-4">
                  <h1 className="text-5xl md:text-6xl font-bold tracking-tighter">
                    Omnichain <span className="text-brand-red">Portal</span>
                  </h1>
                  <p className="text-gray-400 text-lg max-w-2xl mx-auto">
                    Transfer PDPD tokens across chains with LayerZero.
                  </p>
                </div>
                <BridgeView />
              </motion.div>
            )}

            {activeTab === "admin" && (
              <motion.div
                key="admin"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                className="w-full flex flex-col items-center"
              >
                <div className="text-center mb-12 space-y-4">
                  <h1 className="text-5xl md:text-6xl font-bold tracking-tighter">
                    Admin <span className="text-brand-red">Nexus</span>
                  </h1>
                  <p className="text-gray-400 text-lg max-w-2xl mx-auto">
                    Manage the Peggy The DeadPool Dog Coin ecosystem.
                  </p>
                </div>
                <AdminView />
              </motion.div>
            )}

            {activeTab === "info" && (
              <motion.div
                key="info"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                className="w-full flex flex-col items-center"
              >
                <div className="text-center mb-12 space-y-4">
                  <h1 className="text-5xl md:text-6xl font-bold tracking-tighter">
                    Data <span className="text-brand-red">Center</span>
                  </h1>
                  <p className="text-gray-400 text-lg max-w-2xl mx-auto">
                    Tokenomics and project information.
                  </p>
                </div>
                <InfoView />
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </main>

      {/* Footer */}
      <footer className="py-12 text-gray-600 text-xs text-center border-t border-white/5 w-full">
        <p>© 2026 PDPD Labs. Powered by LayerZero V2.</p>
      </footer>
    </div>
  );
}

export default App;
