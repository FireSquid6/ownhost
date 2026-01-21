import { useState } from "react";
import { Outlet, useParams } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { ServerSidebar } from "../components/server-sidebar";
import { TabNav } from "../components/tabs";
import { RamWidget, PlayerCountWidget, DiskWidget, CpuWidget } from "../components/stat-widgets";
import { ServerControlButton } from "../components/console";
import { useServerDetails } from "../lib/queries";

export function ServerLayout() {
  const { serverName } = useParams<{ serverName: string }>();
  const { data: server, isLoading } = useServerDetails(serverName || "");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  if (!serverName) {
    return <div className="p-4">No server selected</div>;
  }

  return (
    <div className="flex h-auto md:h-[calc(100vh-64px)] overflow-hidden">
      {/* Mobile sidebar overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-base-300/50 z-40 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar - hidden on mobile by default, slides in when open */}
      <div
        className={`fixed md:static inset-y-0 left-0 z-50 transform ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        } md:translate-x-0 transition-transform duration-200 ease-in-out h-auto md:h-full`}
      >
        <ServerSidebar />
      </div>

      <div className="flex-1 flex flex-col overflow-auto md:overflow-hidden min-w-0">
        <div className="bg-base-200 p-4 border-b border-base-300 flex-shrink-0">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2 min-w-0">
              {/* Mobile menu button */}
              <button
                className="btn btn-ghost btn-sm md:hidden flex-shrink-0"
                onClick={() => setSidebarOpen(!sidebarOpen)}
              >
                {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
              </button>
              <div className="min-w-0">
                <h1 className="text-xl md:text-2xl font-bold truncate">
                  {serverName}
                  {server && <span className="text-base-content/60 ml-2 text-sm md:text-base">- {server.version}</span>}
                </h1>
              </div>
            </div>
            {server && <ServerControlButton serverName={serverName} status={server.status} />}
          </div>
          <TabNav serverName={serverName} />
        </div>

        {server && (
          <div className="stats stats-vertical md:stats-horizontal shadow bg-base-100 border-b border-base-300 flex-shrink-0">
            <RamWidget
              used={server.ram.used}
              allocated={server.ram.allocated}
              usedBytes={server.ram.usedBytes}
              allocatedBytes={server.ram.allocatedBytes}
            />
            <PlayerCountWidget current={server.players.current} max={server.players.max} />
            <DiskWidget used={server.disk.used} />
            <CpuWidget percent={server.cpu.percent} />
          </div>
        )}

        <div className="flex-1 overflow-auto md:overflow-hidden min-h-0">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
