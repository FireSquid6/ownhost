import { useParams } from "react-router-dom";

export function ServerNetworking() {
  const { serverName } = useParams<{ serverName: string }>();

  return (
    <div className="p-4">
      Server networking for {serverName}
    </div>
  );
}
