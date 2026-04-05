import { useState, useRef } from "react";
import { Trash2, Upload } from "lucide-react";
import { useRuntimeDetails, useDeleteRuntime } from "../lib/queries";
import { covenantClient } from "../lib/covenant-client";

const JAVA_VERSIONS = [8, 16, 17, 21, 25] as const;

function UploadRuntimeModal({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [javaVersion, setJavaVersion] = useState<number>(21);
  const [defaultRam, setDefaultRam] = useState("4G");
  const [jarFile, setJarFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!name.trim()) { setError("Name is required"); return; }
    if (!jarFile) { setError("JAR file is required"); return; }
    if (!defaultRam.trim()) { setError("Default RAM is required"); return; }

    const formData = new FormData();
    formData.set("name", name.trim());
    formData.set("javaVersion", String(javaVersion));
    formData.set("defaultRam", defaultRam.trim());
    formData.set("jar", jarFile);

    setUploading(true);
    try {
      const res = await fetch("/api/upload-runtime", { method: "POST", body: formData });
      const json = await res.json() as { success?: boolean; error?: string };
      if (!res.ok) {
        setError(json.error ?? "Upload failed");
        return;
      }
      covenantClient.invalidateCache("getRuntimeDetails", null);
      covenantClient.invalidateCache("getRuntimes", null);
      onClose();
    } catch (e) {
      setError("An error occurred during upload");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="modal modal-open">
      <div className="modal-box">
        <h3 className="font-bold text-lg">Upload Runtime</h3>
        <form onSubmit={handleSubmit} className="py-4 flex flex-col gap-4">
          <div className="form-control w-full">
            <label className="label"><span className="label-text">Name</span></label>
            <input
              type="text"
              placeholder="fabric-1.21"
              className="input input-bordered w-full"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </div>

          <div className="form-control w-full">
            <label className="label"><span className="label-text">Java Version</span></label>
            <select
              className="select select-bordered w-full"
              value={javaVersion}
              onChange={(e) => setJavaVersion(Number(e.target.value))}
            >
              {JAVA_VERSIONS.map((v) => (
                <option key={v} value={v}>Java {v}</option>
              ))}
            </select>
          </div>

          <div className="form-control w-full">
            <label className="label"><span className="label-text">Default RAM</span></label>
            <input
              type="text"
              placeholder="4G"
              className="input input-bordered w-full"
              value={defaultRam}
              onChange={(e) => setDefaultRam(e.target.value)}
            />
          </div>

          <div className="form-control w-full">
            <label className="label"><span className="label-text">JAR File</span></label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".jar"
              className="file-input file-input-bordered w-full"
              onChange={(e) => setJarFile(e.target.files?.[0] ?? null)}
            />
          </div>

          {error && (
            <div className="alert alert-error"><span>{error}</span></div>
          )}

          <div className="modal-action mt-0">
            <button type="button" className="btn" onClick={onClose} disabled={uploading}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={uploading}>
              {uploading ? <span className="loading loading-spinner loading-sm" /> : <Upload size={16} />}
              {uploading ? "Uploading..." : "Upload"}
            </button>
          </div>
        </form>
      </div>
      <div className="modal-backdrop" onClick={onClose} />
    </div>
  );
}

export function Runtimes() {
  const { data: runtimes, loading } = useRuntimeDetails();
  const [deleteRuntime, { loading: deleteLoading }] = useDeleteRuntime();
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <div className="p-4 sm:p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl sm:text-3xl font-bold">Runtimes</h1>
        <button className="btn btn-primary btn-sm sm:btn-md" onClick={() => setModalOpen(true)}>
          <Upload size={16} />
          Upload Runtime
        </button>
      </div>

      {loading ? (
        <div className="text-center p-8">
          <span className="loading loading-spinner loading-lg"></span>
        </div>
      ) : !runtimes || runtimes.length === 0 ? (
        <div className="text-center p-8 text-base-content/60">
          No runtimes configured. Upload a JAR file to get started.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="table table-zebra w-full">
            <thead>
              <tr>
                <th>Name</th>
                <th>JAR File</th>
                <th>Java Version</th>
                <th>Default RAM</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {runtimes.map((runtime) => (
                <tr key={runtime.name}>
                  <td className="font-mono">{runtime.name}</td>
                  <td className="font-mono text-sm text-base-content/70">{runtime.jarFileName}</td>
                  <td>Java {runtime.javaVersion}</td>
                  <td>{runtime.defaultRam}</td>
                  <td className="text-right">
                    <button
                      className="btn btn-ghost btn-sm text-error"
                      onClick={() => deleteRuntime({ name: runtime.name })}
                      disabled={deleteLoading}
                    >
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen && <UploadRuntimeModal onClose={() => setModalOpen(false)} />}
    </div>
  );
}
