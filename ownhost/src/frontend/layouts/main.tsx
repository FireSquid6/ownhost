import { NavLink, Outlet } from "react-router-dom"
import { Server } from "lucide-react"

export function MainLayout() {
  return (
    <div className="min-h-screen flex flex-col">
      <div className="navbar bg-base-300">
        <div className="flex-1">
          <NavLink to="/" className="btn btn-ghost text-lg sm:text-xl">
            <Server size={20} className="sm:w-6 sm:h-6" />
            <span className="hidden xs:inline">Ownhost</span>
          </NavLink>
        </div>
        <div className="flex-none">
          <ul className="menu menu-horizontal px-1 text-sm sm:text-base">
            <li>
              <NavLink
                to="/"
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                Dashboard
              </NavLink>
            </li>
            <li>
              <NavLink
                to="/runtimes"
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                Runtimes
              </NavLink>
            </li>
            <li>
              <NavLink
                to="/authentication"
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                <span className="hidden sm:inline">Authentication</span>
                <span className="sm:hidden">Auth</span>
              </NavLink>
            </li>
          </ul>
        </div>
      </div>
      <div className="flex-1">
        <Outlet />
      </div>
    </div>
  )
}
