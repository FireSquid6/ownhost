
The server manager should be a struct that manages game servers run through a docker image in some directory `directory`. The structure of this directory should look like:

```
directory/
    servers/
        serverA/
            ... (lots of files for the server)
            runfile.json (see ../runfile/runfile.go for what this looks like)
        serverB/
            ...
            runfile.json
        ... (could be many servers)
    templates/
        templateA/
            ...
        templateB/
            ...

```

# Operations

The following operations should be permitted:
- `makeServer(name: string, template: string)`: makes a server of the specified name
- `startServer(name: string)`: starts the server of specified name (if not running) 
- `deleteServer(name: string)`: stops the server (if running)
- `listRunning()`: lists all running servers
- ``



# Starting Servers

Servers are started by using docker. Use the go docker client. When a server is started, it should be run with the specified `image`, and the following environment variables (derived from the runfile):
- `DISABLE_FRP`="true" (this will disable a reverse proxy we aren't ready for yet)
- `COMMAND`=(whatever command is in the runfile)


Additionally, the directory the server is mounted in should be mounted to `/program` in the docker container as a volume and all of the ports listed in the runfile should be exposed.

