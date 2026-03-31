import { useState } from "react";
import { useRuntimes } from "../lib/queries";
import { covenantClient } from "../lib/covenant-client";

interface CreateServerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (serverName: string) => void;
}

export function CreateServerModal({ isOpen, onClose, onSuccess }: CreateServerModalProps) {
  const [serverName, setServerName] = useState("");
  const [selectedRuntime, setSelectedRuntime] = useState("");
  const [error, setError] = useState("");

  const { data: runtimes, loading: runtimesLoading } = useRuntimes();
  const [createServer, { loading: createLoading }] = covenantClient.useMutation("createServer", {
    onSuccess: () => {
      const name = serverName.trim();
      setServerName("");
      setSelectedRuntime("");
      onSuccess(name);
      onClose();
    },
    onError: (err) => setError(err.message || "Failed to create server"),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!serverName.trim()) {
      setError("Server name is required");
      return;
    }

    if (!selectedRuntime) {
      setError("Please select a runtime");
      return;
    }

    createServer({ name: serverName.trim(), runtime: selectedRuntime });
  };

  const handleClose = () => {
    setServerName("");
    setSelectedRuntime("");
    setError("");
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="modal modal-open">
      <div className="modal-box">
        <h3 className="font-bold text-lg">Create New Server</h3>

        <form onSubmit={handleSubmit} className="py-4">
          <div className="form-control w-full">
            <label className="label">
              <span className="label-text">Server Name</span>
            </label>
            <input
              type="text"
              placeholder="my-server"
              className="input input-bordered w-full"
              value={serverName}
              onChange={(e) => setServerName(e.target.value)}
              autoFocus
            />
          </div>

          <div className="form-control w-full mt-4">
            <label className="label">
              <span className="label-text">Runtime</span>
            </label>
            <select
              className="select select-bordered w-full"
              value={selectedRuntime}
              onChange={(e) => setSelectedRuntime(e.target.value)}
              disabled={runtimesLoading}
            >
              <option value="">Select a runtime...</option>
              {runtimes?.map((runtime) => (
                <option key={runtime} value={runtime}>
                  {runtime}
                </option>
              ))}
            </select>
          </div>

          {error && (
            <div className="alert alert-error mt-4">
              <span>{error}</span>
            </div>
          )}

          <div className="modal-action">
            <button
              type="button"
              className="btn"
              onClick={handleClose}
              disabled={createLoading}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={createLoading}
            >
              {createLoading ? "Creating..." : "Create"}
            </button>
          </div>
        </form>
      </div>
      <div className="modal-backdrop" onClick={handleClose}></div>
    </div>
  );
}
