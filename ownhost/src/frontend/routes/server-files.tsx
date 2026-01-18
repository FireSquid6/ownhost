import { useParams } from "react-router-dom";

export function ServerFiles() {
  const { serverName } = useParams<{ serverName: string }>();

  return (
    <div>
      <p>Files page for {serverName}</p>
    </div>
  )
}
