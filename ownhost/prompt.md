
We need to create a frontend in the src/frontend directory for ownhost. Some guidelines for now:

- use react query for fetching
- *don't* actually fetch anything. Use dummy async methods
- Your dummy async methods should have types informed by the api in src/api.ts Some routes you may need don't actually exist yet, so make up what a reasonable interface would be if you need to,
- Use ReactRouter to navigate between pages
- use daisyui when possible
- avoid using tailwind colors--use the colors provided by daisyui (primary, primary-content, secondary, secondary-content, base-100, base-200, etc.)
- generalize everything into reusable components in the components directory. When logical, you may put more than one component in the same file
- use `lucide-react` for icons


Ownhost is a self hosted minecraft server management solution. It allows users to monitor a set of servers

For now, please create several pages:

# Home page - `/`
The home page should show a simple dashboard with a table of all the servers as well as a button to create a new server. The button will be expanded later to open a modal, but don't do that yet. The table should show the following information:
- server name
- the server address (which will either be `localhost:<port>` or in the form of `<localPort> -> <remoteAddress>:<port>`). There could be multiple of these, but in most cases will be just one. In the case of multiple, show the first one and a `+n` after it
- the server status (started, stopped, or pending)
- the server playercount (in some form like `<current>/<max>`)
- the server version (Some sort of string, not necessarily a SEMVER)
- the server RAM (which is in a form `<used>/<allocated>`)
- the server disk usage
- the server CPU usage

Each one of these rows should link to `/servers/<server-name>`. Note that names are unique for each server, and are effectively ids


# Server Console Page - `/servers/<server-name>`

For everything on the `/servers/...` route there should be a sidebar of every server that links to `/servers/<server-name>` as well as tabs for the current server that link to:
- Console: `/servers/<server-name>`
- Files: `/servers/<server-name>/files`
- Networking: `/servers/<server-name>/networking`

The server console page should primarily show a console window in monospace that streams the logs with an input at the bottom that can be used to send a command. Additionally, there should be a button that either starts, stops, or is disabled (in the case of pending) as well as widgets displaying ram use, playercount, disk usage, and cpu usage. The name followed by the version should be the primary title of the page displayed at the top.

There should be no scrolling on this page. It should fit to the screen vertically.

# Server Files Page - `/server/<server-name>/files`
Just display `server files for <name>` in the main body while making sure the layout is the same as `/servers/<server-name>`. We will work on this later

# Server Networking Page - `/server/<server-name>/networking`
Just display `server networking for <name>` in the main body while making sure the layout is the same as `/servers/<server-name>`. We will work on this later



# Coda

Once you're done, update the CLAUDE.md file with information that future agents working on the frontend will need, preferably in some `# Frontend` section.


