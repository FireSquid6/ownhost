import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { ServerTable } from "../components/server-table";
import { CreateServerModal } from "../components/modals";
import { useAllServerDetails } from "../lib/queries";

export function Home() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const navigate = useNavigate();
  const { data: servers, isLoading } = useAllServerDetails();

  const handleServerCreated = (serverName: string) => {
    navigate(`/servers/${serverName}`);
  };

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-3xl font-bold">Server Dashboard</h1>
        <button
          className="btn btn-primary"
          onClick={() => setIsModalOpen(true)}
        >
          <Plus size={20} />
          Create Server
        </button>
      </div>

      {isLoading ? (
        <div className="text-center p-8">
          <span className="loading loading-spinner loading-lg"></span>
        </div>
      ) : (
        <ServerTable servers={servers || []} />
      )}

      <CreateServerModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSuccess={handleServerCreated}
      />
    </div>
  );
}
