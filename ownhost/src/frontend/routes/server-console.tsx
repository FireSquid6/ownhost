import { useParams } from "react-router-dom";

export function ServerConsole() {
  const { serverName } = useParams<{ serverName: string }>();

  return (
    <div>
      <p>Console page for {serverName}</p>
    </div>
  )
}
