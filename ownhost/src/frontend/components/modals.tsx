import { useState } from "react";
import { useTemplates, useCreateServer } from "../lib/queries";

interface CreateServerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (serverName: string) => void;
}

export function CreateServerModal({ isOpen, onClose, onSuccess }: CreateServerModalProps) {
  const [serverName, setServerName] = useState("");
  const [selectedTemplate, setSelectedTemplate] = useState("");
  const [error, setError] = useState("");

  const { data: templates, isLoading: templatesLoading } = useTemplates();
  const createServerMutation = useCreateServer();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!serverName.trim()) {
      setError("Server name is required");
      return;
    }

    if (!selectedTemplate) {
      setError("Please select a template");
      return;
    }

    try {
      const result = await createServerMutation.mutateAsync({
        name: serverName.trim(),
        template: selectedTemplate,
      });

      if (result.success) {
        setServerName("");
        setSelectedTemplate("");
        onSuccess(serverName.trim());
        onClose();
      } else {
        setError(result.error || "Failed to create server");
      }
    } catch (err) {
      setError("An error occurred while creating the server");
    }
  };

  const handleClose = () => {
    setServerName("");
    setSelectedTemplate("");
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
              <span className="label-text">Template</span>
            </label>
            <select
              className="select select-bordered w-full"
              value={selectedTemplate}
              onChange={(e) => setSelectedTemplate(e.target.value)}
              disabled={templatesLoading}
            >
              <option value="">Select a template...</option>
              {templates?.map((template) => (
                <option key={template} value={template}>
                  {template}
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
              disabled={createServerMutation.isPending}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={createServerMutation.isPending}
            >
              {createServerMutation.isPending ? "Creating..." : "Create"}
            </button>
          </div>
        </form>
      </div>
      <div className="modal-backdrop" onClick={handleClose}></div>
    </div>
  );
}
