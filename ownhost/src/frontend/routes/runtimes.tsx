import { Trash2 } from "lucide-react";
import { useRuntimeDetails, useDeleteRuntime } from "../lib/queries";

export function Runtimes() {
  const { data: runtimes, loading } = useRuntimeDetails();
  const [deleteRuntime, { loading: deleteLoading }] = useDeleteRuntime();

  return (
    <div className="p-4 sm:p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl sm:text-3xl font-bold">Runtimes</h1>
      </div>

      {loading ? (
        <div className="text-center p-8">
          <span className="loading loading-spinner loading-lg"></span>
        </div>
      ) : !runtimes || runtimes.length === 0 ? (
        <div className="text-center p-8 text-base-content/60">
          No runtimes configured. Add a JAR file to the runtimes directory to get started.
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
    </div>
  );
}
