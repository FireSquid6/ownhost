import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { ReverseProxyServer } from "./index";
import { MessageType, encodeMessage } from "../shared/protocol";

describe("ReverseProxyServer", () => {
  let server: ReverseProxyServer;
  const CONTROL_PORT = 9100;
  const ALLOWED_PORTS = [9101, 9102, 9103];

  beforeAll(async () => {
    server = new ReverseProxyServer(CONTROL_PORT, ALLOWED_PORTS);
    await server.start();
    await new Promise((resolve) => setTimeout(resolve, 100));
  });

  test("accepts client connections", async () => {
    return new Promise(async (resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Connection timeout"));
      }, 2000);

      try {
        const socket = await Bun.connect({
          hostname: "localhost",
          port: CONTROL_PORT,
          socket: {
            data(socket, data) {},
            open(socket) {
              clearTimeout(timeout);
              socket.end();
              resolve(true);
            },
            close(socket) {},
            error(socket, error) {
              clearTimeout(timeout);
              reject(error);
            },
          },
        });
      } catch (error) {
        clearTimeout(timeout);
        reject(error);
      }
    });
  });

  test("allocates allowed ports", async () => {
    return new Promise(async (resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Test timeout"));
      }, 2000);

      let portAllocated = false;

      try {
        const socket = await Bun.connect({
          hostname: "localhost",
          port: CONTROL_PORT,
          socket: {
            data(socket, data) {
              const view = new DataView(data.buffer, data.byteOffset);
              const length = view.getUint32(0, false);
              const messageBytes = data.slice(4, 4 + length);

              const decoder = new TextDecoder();
              const json = decoder.decode(messageBytes);
              const msg = JSON.parse(json);

              if (msg.type === MessageType.PORT_ALLOCATED) {
                expect(msg.port).toBe(9101);
                portAllocated = true;
                clearTimeout(timeout);
                socket.end();
              }
            },
            open(socket) {
              const registerMsg = encodeMessage({
                type: MessageType.REGISTER_PORTS,
                ports: [9101],
              });
              socket.write(registerMsg);
            },
            close(socket) {
              if (portAllocated) {
                resolve(true);
              } else {
                reject(new Error("Port was not allocated"));
              }
            },
            error(socket, error) {
              clearTimeout(timeout);
              reject(error);
            },
          },
        });
      } catch (error) {
        clearTimeout(timeout);
        reject(error);
      }
    });
  });

  test("denies ports not in allowed list", async () => {
    return new Promise(async (resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Test timeout"));
      }, 2000);

      let portDenied = false;

      try {
        const socket = await Bun.connect({
          hostname: "localhost",
          port: CONTROL_PORT,
          socket: {
            data(socket, data) {
              const view = new DataView(data.buffer, data.byteOffset);
              const length = view.getUint32(0, false);
              const messageBytes = data.slice(4, 4 + length);

              const decoder = new TextDecoder();
              const json = decoder.decode(messageBytes);
              const msg = JSON.parse(json);

              if (msg.type === MessageType.PORT_DENIED) {
                expect(msg.port).toBe(9999);
                expect(msg.reason).toContain("not in allowed list");
                portDenied = true;
                clearTimeout(timeout);
                socket.end();
              }
            },
            open(socket) {
              const registerMsg = encodeMessage({
                type: MessageType.REGISTER_PORTS,
                ports: [9999],
              });
              socket.write(registerMsg);
            },
            close(socket) {
              if (portDenied) {
                resolve(true);
              } else {
                reject(new Error("Port was not denied"));
              }
            },
            error(socket, error) {
              clearTimeout(timeout);
              reject(error);
            },
          },
        });
      } catch (error) {
        clearTimeout(timeout);
        reject(error);
      }
    });
  });

  test("denies already allocated ports", async () => {
    return new Promise(async (resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Test timeout"));
      }, 3000);

      let firstAllocated = false;
      let secondDenied = false;

      // First client allocates port 9102
      const socket1 = await Bun.connect({
        hostname: "localhost",
        port: CONTROL_PORT,
        socket: {
          data(socket, data) {
            const view = new DataView(data.buffer, data.byteOffset);
            const length = view.getUint32(0, false);
            const messageBytes = data.slice(4, 4 + length);

            const decoder = new TextDecoder();
            const json = decoder.decode(messageBytes);
            const msg = JSON.parse(json);

            if (msg.type === MessageType.PORT_ALLOCATED && msg.port === 9102) {
              firstAllocated = true;
            }
          },
          open(socket) {
            const registerMsg = encodeMessage({
              type: MessageType.REGISTER_PORTS,
              ports: [9102],
            });
            socket.write(registerMsg);
          },
          close(socket) {},
          error(socket, error) {},
        },
      });

      // Wait for first allocation
      await new Promise((r) => setTimeout(r, 200));

      // Second client tries to allocate the same port
      const socket2 = await Bun.connect({
        hostname: "localhost",
        port: CONTROL_PORT,
        socket: {
          data(socket, data) {
            const view = new DataView(data.buffer, data.byteOffset);
            const length = view.getUint32(0, false);
            const messageBytes = data.slice(4, 4 + length);

            const decoder = new TextDecoder();
            const json = decoder.decode(messageBytes);
            const msg = JSON.parse(json);

            if (msg.type === MessageType.PORT_DENIED && msg.port === 9102) {
              expect(msg.reason).toContain("already allocated");
              secondDenied = true;
              clearTimeout(timeout);
              socket.end();
              socket1.end();
            }
          },
          open(socket) {
            const registerMsg = encodeMessage({
              type: MessageType.REGISTER_PORTS,
              ports: [9102],
            });
            socket.write(registerMsg);
          },
          close(socket) {
            if (firstAllocated && secondDenied) {
              resolve(true);
            } else {
              reject(
                new Error(
                  `Test failed: firstAllocated=${firstAllocated}, secondDenied=${secondDenied}`
                )
              );
            }
          },
          error(socket, error) {
            clearTimeout(timeout);
            socket1.end();
            reject(error);
          },
        },
      });
    });
  });
});
