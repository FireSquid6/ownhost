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
    <div className="p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
        <h1 className="text-2xl sm:text-3xl font-bold">My Servers</h1>
        <button
          className="btn btn-primary btn-sm sm:btn-md w-full sm:w-auto"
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
